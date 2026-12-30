import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { foldEventTimeProjection, type EventTimeProjection } from './event-time-projection.ts';
import { buildCallsignEventShards, type EventShardBuildSummary } from './build-callsign-event-shards.ts';
import { computeOnThisDayEntries, type OnThisDayEntry } from './build-on-this-day.ts';
import { startsBySeries } from './build-v1-history.ts';
import { computeTimeline, timelineJson, type Timeline } from './build-timeline.ts';
import { foldSubjectEvents, foldSubjectUniverse, type SubjectEventRow } from './state-at-t.ts';
import { cleanedCallsign } from '../sources/ofcom-amateur/components.ts';
import { spreadsheetCellRows } from '../sources/ofcom-amateur/spreadsheet-cells.ts';
import { shardNameFor } from './build-callsign-shards.ts';
import { acquireClaimsSource, type ClaimsSourceHandle } from './event-time-coherency.ts';
import { duckDbAvailable } from '../v2/report-fold.ts';
import { parseJsonObject } from '../shared/json-shape.ts';
import { assertNonEmpty } from '../testing/non-vacuity.ts';

// The issue #726 surfaces over the REAL corpus. The load-bearing assertion is
// PARITY: the in-process projection (collectLedgerSources +
// emitEventDateClaims, the S1 emit path run at site-build time) must yield
// exactly the evidence rows the ledger fold (foldSubjectEvents) yields for the
// same subjects — the site surfaces and the committed state-at-t report must
// never disagree about what the corpus asserts. The one allowed difference is
// whose rows they are, where a spreadsheet made a date of a callsign: the
// ledger keeps the date, and the projection the callsign. Exemplars are issue #800's
// recorded ground truth (G3ATI mechanism A, G3SDS mechanism B) plus the
// reservation exemplar GB0SNB. Test names follow Subject_Scenario_Outcome.

interface EventsMeta {
  asAt: string;
  counts: { subjects: number };
  datasets: { lane: string; key: string; vintage: string }[];
  kinds: { id: string }[];
  episodes: { start: string; end: string }[];
  shards: string[];
}

type EventRecord = {
  e: [number, string, [number, number][], number?][];
  f: [number, string, number[], number[]][];
  g?: [number, [string, number[]][]][];
  w?: number;
};

let projection: EventTimeProjection;
let outDir: string;
let summary: EventShardBuildSummary;
let meta: EventsMeta;
let entries: OnThisDayEntry[];
let timeline: Timeline;

function readRecord(cleaned: string): EventRecord | undefined {
  const shard = shardNameFor(cleaned, new Set(meta.shards));
  const parsed = parseJsonObject(fs.readFileSync(path.join(outDir, `${shard}.json`), 'utf8'), `${shard}.json`) as { callsigns: Record<string, EventRecord> };
  return parsed.callsigns[cleaned];
}

describe('event-time surfaces over the real corpus (issue #726)', { tags: ['data-validity'] }, () => {
  beforeAll(() => {
    // One projection for the whole suite: the corpus parse is the expensive
    // step, and byte-determinism of the emit stage is pinned separately below
    // (the fixture suite pins the fold's own ordering rules).
    projection = foldEventTimeProjection();
    outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'event-surfaces-corpus-'));
    summary = buildCallsignEventShards(projection, outDir);
    meta = parseJsonObject(fs.readFileSync(path.join(outDir, 'meta.json'), 'utf8'), 'meta.json') as EventsMeta;
    entries = computeOnThisDayEntries(projection);
    timeline = computeTimeline(projection);
  }, 600_000);

  it('EventShards_RebuiltFromTheSameProjection_AreByteIdentical', () => {
    const again = fs.mkdtempSync(path.join(os.tmpdir(), 'event-surfaces-corpus-b-'));
    buildCallsignEventShards(projection, again);
    const files = assertNonEmpty(fs.readdirSync(outDir).sort(), 'event shard files');
    expect(fs.readdirSync(again).sort()).toEqual(files);
    for (const file of files) {
      expect(fs.readFileSync(path.join(outDir, file)).equals(fs.readFileSync(path.join(again, file))), `${file} should be byte-identical`).toBe(true);
    }
  }, 600_000);

  it('EpisodeWindows_DetectedFromTheInProcessHistogram_AreTheTwoRecordedEpisodes', () => {
    expect(meta.episodes.map(e => `${e.start}..${e.end}`)).toEqual([
      '2016-07-23..2016-08-12',
      '2025-10-11..2025-10-30',
    ]);
  });

  it('AsAt_IsTheLatestProvenAssertionDayOfTheCorpus_NeverTheBuildClock', () => {
    expect(meta.asAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const latest = projection.datasets.map(d => d.vintage).sort().at(-1) ?? '';
    expect(meta.asAt >= latest.slice(0, 10)).toBe(true);
  });

  it('SpecialEventCallsigns_InEveryFileHeld_HaveNoStartOrCancellationDateAsTheHistoryPagesSay', () => {
    // Both history pages tell a reader this is why no GB callsign is on them.
    // It is a statement about the files, so a new one can make it untrue.
    assertNonEmpty([...projection.rows.keys()].filter(subject => subject.startsWith('GB')), 'GB callsigns with a dated event');
    expect(
      entries.filter(entry => entry.series === 'GB'),
      'a held file now dates a GB callsign: reword explainerUnparsedSeries in site/v1/copy.js',
    ).toEqual([]);
  });

  it('G3SDS_MechanismBExemplar_CarriesTheBothCampsDisagreement', () => {
    // Issue #800's recorded ground truth: four vintages assert 1977-07-09 and
    // the 2026-06-23 vintage asserts 2026-02-23 (a sole-row replacement).
    const record = readRecord('G3SDS');
    expect(record?.g).toBeDefined();
    const startKindIdx = meta.kinds.findIndex(k => k.id === 'licence-version-original-start');
    const disagreement = (record?.g ?? []).find(([kindIdx]) => kindIdx === startKindIdx);
    expect(disagreement).toBeDefined();
    const camps = disagreement === undefined ? [] : disagreement[1];
    expect(camps.map(([day]) => day)).toContain('1977-07-09');
    expect(camps.map(([day]) => day)).toContain('2026-02-23');
  });

  it('G3ATI_MechanismAExemplar_CarriesTheMultiRowWindowSignal', () => {
    const record = readRecord('G3ATI');
    expect(record?.w).toBe(1);
    expect(record?.g).toBeDefined();
  });

  it('StableRecord_WithSingleCorroboratedHistory_CarriesNoReissueSignals', () => {
    // M7TEE (the maintainer's own callsign, present since 2018 with one
    // consistent start date): the majority shape - the explainer stays folded.
    const record = readRecord('M7TEE');
    expect(record).toBeDefined();
    expect(record?.g).toBeUndefined();
    expect(record?.w).toBeUndefined();
  });

  it('EveryFindingInTheExemplarShards_ShipsStatementPlusResolvableCaveats', () => {
    const findings = ['G3ATI', 'G3SDS', 'GB0SNB', 'M7TEE'].flatMap(subject => {
      const record = readRecord(subject);
      expect(record, subject).toBeDefined();
      return (record?.f ?? []).map(finding => ({ subject, finding }));
    });
    expect(findings.length, 'no findings across the exemplar shards').toBeGreaterThan(0);
    for (const { subject, finding: [, statement, caveatIdxs] } of findings) {
      expect(statement.trim().length, `${subject}: statement (issue #861 item 4)`).toBeGreaterThan(0);
      for (const idx of caveatIdxs) expect(idx).toBeGreaterThanOrEqual(0);
    }
  });

  it('OnThisDay_RealCorpus_YieldsEntriesWithCitationsAndCaveats', () => {
    expect(entries.length).toBeGreaterThan(0);
    const m7 = entries.find(e => e.series === 'M7' && e.event === 'first-start');
    expect(m7).toBeDefined();
    expect(m7?.datasetIdxs.length).toBeGreaterThan(0);
    expect(m7?.caveats).toContain('earliest-surviving');
    for (const entry of entries) {
      expect(entry.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(entry.callsigns.length).toBeGreaterThan(0);
      expect(entry.datasetIdxs.length, `${entry.series}/${entry.event} must cite its asserting datasets`).toBeGreaterThan(0);
    }
  });

  it('StartsBySeries_RealCorpus_AddUpToTheCountsGivenInWordsAndToTheTimelinesOwn', () => {
    const charts = startsBySeries(entries);
    expect(charts.map(c => c.series)).toEqual(expect.arrayContaining(['M7', 'M8', 'M9']));
    const toDate = new Map(timeline.buckets.at(-1)?.topSeries.map(s => [s.series, s.startsToDate]));
    for (const { series, count, dated, years } of charts) {
      expect(years.reduce((sum, { before }) => sum + before, 0), series).toBe(count);
      expect(years.reduce((sum, { before, after }) => sum + before + after, 0), series).toBe(dated);
      // The timeline counts each series apart, and names only the largest few.
      if (toDate.has(series)) expect(toDate.get(series), series).toBe(dated);
    }
    expect(toDate.has('M7')).toBe(true);
  });

  it('Timeline_RealCorpus_HasHistogramsAndMonotonicCumulativeStarts', () => {
    expect(timeline.kinds.length).toBeGreaterThan(0);
    expect(timeline.buckets.length).toBeGreaterThan(0);
    // Cumulative starts-to-date never decrease as event time advances.
    const starts = timeline.buckets.map(b => b.startsToDate);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
    // The version-scoped starts pin the earliest-surviving caveat on the final
    // cumulative figure (cross-surface parity with the strip and the calendar).
    const last = timeline.buckets[timeline.buckets.length - 1];
    expect(last.caveats).toContain('earliest-surviving');
    // The "as at" instant is the corpus's latest proven assertion day.
    expect(timeline.asAt).toBe(meta.asAt);
  }, 600_000);

  it('TimelineJson_RebuiltFromTheSameProjection_IsByteIdentical', () => {
    const a = timelineJson(computeTimeline(projection), projection.datasets);
    const b = timelineJson(computeTimeline(projection), projection.datasets);
    expect(a).toBe(b);
  }, 600_000);

  describe.skipIf(!duckDbAvailable())('parity against the claim ledger', () => {
    let handle: ClaimsSourceHandle;
    beforeAll(() => { handle = acquireClaimsSource(); }, 600_000);
    afterAll(() => { handle.dispose(); });

    it('Projection_ForTheRecordedExemplars_MatchesTheLedgerFoldRowForRow', () => {
      for (const subject of ['G3ATI', 'G3SDS', 'GB0SNB', 'M7TEE']) {
        const ledgerRows = foldSubjectEvents(handle.source, subject)
          .map(row => ({ ...row, nrows: Number(row.nrows) }));
        const projectionRows = projection.rows.get(subject) ?? [];
        expect(projectionRows, subject).toEqual(ledgerRows);
      }
    }, 600_000);

    // The dates a spreadsheet made of callsigns: each callsign the reviewed
    // table names, with the dates' own keys in the ledger.
    const dateKeysByCallsign = (): Map<string, Set<string>> => {
      const keys = new Map<string, Set<string>>();
      for (const { asRead, callsign } of spreadsheetCellRows()) {
        if (callsign === '') continue;
        const own = keys.get(callsign) ?? new Set<string>();
        keys.set(callsign, own.add(cleanedCallsign(asRead)));
      }
      return keys;
    };

    it('Projection_ForCallsignsASpreadsheetMadeDates_HoldsTheLedgerRowsOfBothAndLosesNone', () => {
      // One row per file and date. Where a file has both, their counts add up.
      const tally = (rows: readonly SubjectEventRow[]): Record<string, number> => {
        const counts: Record<string, number> = {};
        for (const { kind, lane, dataset, vintage, day, nrows } of rows) {
          const key = [kind, lane, dataset, vintage, day].join(' ');
          counts[key] = (counts[key] ?? 0) + Number(nrows);
        }
        return counts;
      };
      const joined = assertNonEmpty([...dateKeysByCallsign()], 'callsigns a spreadsheet made dates');
      for (const [callsign, dateKeys] of joined) {
        const ledgerRows = [callsign, ...dateKeys].flatMap(key => foldSubjectEvents(handle.source, key));
        expect(tally(projection.rows.get(callsign) ?? []), callsign).toEqual(tally(ledgerRows));
        for (const key of dateKeys) expect(projection.rows.has(key), key).toBe(false);
      }
    }, 600_000);

    it('ProjectionSubjectCount_MatchesTheLedgerSubjectUniverse_LessTheDatesJoinedToACallsign', () => {
      const universe = foldSubjectUniverse(handle.source);
      const dateKeys = new Set([...dateKeysByCallsign().values()].flatMap(keys => [...keys]));
      const datedInTheLedger = [...dateKeys].filter(key => foldSubjectEvents(handle.source, key).length > 0);
      assertNonEmpty(datedInTheLedger, 'joined dates the ledger holds as subjects');
      expect(projection.rows.size).toBe(universe.eventSubjects - datedInTheLedger.length);
      expect(summary.subjects).toBe(projection.rows.size);
    }, 600_000);
  });
});
