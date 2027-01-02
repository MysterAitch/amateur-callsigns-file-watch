import { describe, it, expect, beforeAll } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { buildCallsignShards, shardNameFor, MARKERS, type ShardBuildSummary, type ShardDataset } from './build-callsign-shards.ts';
import { canonicalCallsign } from '../../site/browser-query.js';
import { answeringRecord } from '../../site/callsign.js';
import { STATUS_TERMS } from '../../site/v1/callsign-sections.js';
import { DIRS } from '../shared/constants.ts';
import { listArchiveKeys } from '../shared/archive.ts';
import { buildFoiObservations } from '../shared/foi-observations.ts';
import { defaultFoiDir } from '../shared/foi-archive.ts';
import { parseCsvCached } from '../shared/parse-cache.ts';
import { allocatedOverTime } from './allocated-over-time.ts';
import type { ArchiveMeta } from '../shared/utils.ts';
import { cleanedCallsign, loadReferenceData, parseCallsign } from '../sources/ofcom-amateur/components.ts';
import { parseJsonObject } from '../shared/json-shape.ts';
import { assertNonEmpty } from '../testing/non-vacuity.ts';
import { pinArchiveToFrozenBaseline } from '../testing/frozen-baseline-archive.ts';

// Reads committed derived files, which stop at the frozen baseline.
pinArchiveToFrozenBaseline();

// The instant per-callsign projection built over the REAL archive (issue
// #594): the self-check the proposal committed to - the shards are a
// deterministic projection of the same canonical inputs the databases fold,
// so this suite asserts byte-determinism, count parity against an
// independently-recomputed derivation-source union, structural integrity of
// every record, and known spot rows (a plain callsign, the month-suffix
// Intermediate oddity, an RSL form, a stripped-collision twin).

interface Manifest {
  schemaVersion: number;
  counts: { datasets: number; callsigns: number; shards: number; unkeyableRows: number };
  legend: { statuses: Record<string, string>; markers: Record<string, string> };
  vocab: { product: string[]; type: string[]; impliedClass: string[] };
  shards: string[];
  datasets: ShardDataset[];
  regionalLetters?: Record<string, { region: string; scope: string }>;
  temporaryLetters?: Record<string, { occasion: string; period: string; notice: string; recordedBy: string }[]>;
  temporarySuffixes?: Record<string, { reason: string; period: string; notice: string; recordedBy: string }[]>;
  prefixSeries?: Record<string, { level: string; status: string }>;
  withheldSuffixes?: string[];
  contestCallsigns?: { updated: string; byStatus: Record<string, string[]>; history?: { tables: { day: string }[] } };
}

interface Record594 {
  h: string;
  l?: { d: number; s?: string[]; p?: number[]; t?: number[] };
  d?: { c?: string; m?: string; o?: string };
  a?: { ps?: string; pre?: string; rsl?: string; sfx?: string; ph?: string; hc?: string; ic?: number };
  f?: string[];
  v?: string[];
  w?: string[];
  tw?: { r: string; s?: string; m?: string; p?: number }[];
  m?: number[];
  j?: string;
  n?: string;
  i?: [number, string][];
}

let outA: string;
let outB: string;
let summary: ShardBuildSummary;
let manifest: Manifest;
const shardRecords = new Map<string, Record<string, Record594>>();

function readJson<T>(dir: string, name: string): T {
  const filePath = path.join(dir, name);
  return parseJsonObject(fs.readFileSync(filePath, 'utf8'), filePath) as T;
}

function findRecord(cleaned: string): Record594 | undefined {
  const shard = shardNameFor(cleaned, new Set(manifest.shards));
  return shardRecords.get(shard)?.[cleaned];
}

beforeAll(() => {
  outA = fs.mkdtempSync(path.join(os.tmpdir(), 'callsign-shards-a-'));
  outB = fs.mkdtempSync(path.join(os.tmpdir(), 'callsign-shards-b-'));
  summary = buildCallsignShards(outA);
  buildCallsignShards(outB);
  manifest = readJson<Manifest>(outA, 'datasets.json');
  for (const shard of manifest.shards) {
    shardRecords.set(shard, readJson<{ shard: string; callsigns: Record<string, Record594> }>(outA, `${shard}.json`).callsigns);
  }
});

describe('callsign shards over the real archive', { tags: ['data-validity'] }, () => {
  it('ShardBuild_RunTwiceOverTheSameArchive_IsByteIdentical', () => {
    const filesA = assertNonEmpty(fs.readdirSync(outA).sort(), 'callsign shard files');
    const filesB = fs.readdirSync(outB).sort();
    expect(filesA).toEqual(filesB);
    for (const file of filesA) {
      const a = fs.readFileSync(path.join(outA, file));
      const b = fs.readFileSync(path.join(outB, file));
      expect(a.equals(b), `${file} should be byte-identical across builds`).toBe(true);
    }
  });

  it('ShardBuild_WholeCorpus_CallsignCountMatchesTheDerivationSourceUnion', () => {
    // Recompute the expected entity universe straight from the derivation
    // sources: every archived open-data normalised.csv plus every
    // callsign-bearing FOI normalised file, keyed by the cleaned form (the
    // exact inputs the builder folds - count parity, per the issue's
    // committed self-check).
    const expected = new Set<string>();
    for (const key of listArchiveKeys()) {
      const rows = parseCsvCached(path.join(DIRS.archive, key, 'normalised.csv'), { columns: true, skip_empty_lines: true });
      for (const row of rows) {
        const cleaned = cleanedCallsign(row.callsign ?? '');
        if (cleaned !== '') expected.add(cleaned);
      }
    }
    for (const row of buildFoiObservations(defaultFoiDir())) {
      const cleaned = cleanedCallsign(row.callsign);
      if (cleaned !== '') expected.add(cleaned);
    }
    expect(manifest.counts.callsigns).toBe(expected.size);

    let total = 0;
    for (const records of shardRecords.values()) total += Object.keys(records).length;
    expect(total).toBe(expected.size);
  });

  it('Manifest_EveryStatusItNames_HasAnEntryInTheGlossary', () => {
    const statuses = assertNonEmpty(Object.values(manifest.legend.statuses), 'statuses');
    expect(statuses.filter(status => !STATUS_TERMS.has(status))).toEqual([]);
  });

  it('Manifest_AsBuilt_CarriesTheRegionalLetterTableTheLookupPageReads', () => {
    // The lookup page names a callsign's second letter from this table and,
    // without it, falls back to saying nothing of regions - so a build that
    // stopped sending it would not fail anywhere a reader or a page test
    // could see. This is the check that it is sent.
    const table = manifest.regionalLetters ?? {};
    expect(Object.keys(table).join('')).toBe('CDEHIJMNPSTUWX');
    expect(table.W).toEqual({ region: 'Wales', scope: 'all' });
    expect(table.X).toEqual({ region: 'England', scope: 'full-club-only' });
    // Likewise the letters used for a time: unsent, the page falls back to
    // saying only that the letter is not in the table.
    // Which rows the tables hold is pinned beside their loaders; here, only
    // that both are sent, with a row known to be in each.
    expect(manifest.temporaryLetters?.R.at(-1)).toEqual({ occasion: 'the Coronation', period: 'May and June 2023', notice: 'required', recordedBy: 'The RSGB' });
    expect(manifest.temporarySuffixes?.['23C']).toEqual([{ reason: 'for the Coronation', period: 'May and June 2023', notice: 'not-required', recordedBy: 'The RSGB' }]);
  });

  it('Manifest_AsBuilt_CarriesThePrefixSeriesAndTheWithheldSuffixes', () => {
    // As for the letters: without these the page notes nothing from them and
    // fails nowhere, so their being sent is checked here.
    expect(Object.keys(manifest.prefixSeries ?? {}).length).toBe(19);
    expect(manifest.prefixSeries?.M7).toEqual({ level: 'Foundation', status: 'currently-issuing' });
    expect(manifest.withheldSuffixes?.length).toBe(1466);
    expect(manifest.withheldSuffixes).toContain('CFM');
    expect(manifest.withheldSuffixes).not.toContain('TEE');
    expect(Object.values(manifest.contestCallsigns?.byStatus ?? {}).flat().length).toBe(520);
    expect(manifest.contestCallsigns?.updated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(manifest.contestCallsigns?.history?.tables.at(-1)?.day).toBe(manifest.contestCallsigns?.updated);
  });

  it('ShardBuild_AsBuilt_WritesTheInternationalTableBesideTheManifestAndNotInIt', () => {
    // The lookup page fetches this file by name; were it not written, a
    // prefix before a slash would be given no holder and nothing would fail.
    const table = readJson<{ series: { series: string; allocated_to: string }[] }>(outA, 'itu-series.json');
    expect(table.series.length).toBeGreaterThan(900);
    expect(table.series).toContainEqual({ series: 'FAA - FAZ', allocated_to: 'France' });
    expect(JSON.stringify(manifest)).not.toContain('FAA - FAZ');
    // It is not a shard, so no lookup is sent to it for a callsign.
    expect(manifest.shards).not.toContain('itu-series');
  });

  it('Manifest_AsBuilt_SaysWhatEachListLeavesOutInWordsForAReader', () => {
    // Every list the pages mark as leaving records out can say which.
    const short = manifest.datasets.filter(d => d.coverageNote !== '');
    expect(short.filter(d => d.leavesOut === undefined).map(d => d.key)).toEqual([]);
    expect(short.find(d => d.key === 'open-data--2026-06-23')?.leavesOut).toEqual({ what: 'callsigns with a Z in them, except Allocated ones', letter: 'Z', everyAllocated: true });
    expect(manifest.datasets.filter(d => d.coverageNote === '' && d.leavesOut !== undefined)).toEqual([]);
  });

  it('Manifest_AListThatLacksWhatTheListsAroundItAgreeOn_SaysItIsIncomplete', () => {
    // A callsign that the whole lists on either side both give one status was
    // very probably in Ofcom's records in between. A list without more than 1%
    // as many of those as it has rows leaves something out, and has to say so:
    // three released on request in 2023 and 2024 were each some 44,700 short,
    // and every page showed those callsigns as simply not listed.
    //
    // One such file is let through. The second sheet of this release lists live
    // licences only, so it lacks every Reserved callsign and its pages do not
    // say so. What is recorded is recorded for a release, and this one's first
    // sheet lists them all.
    const NOT_A_LIST_OF_CALLSIGNS = 'foi--wdtk-1180568--licence-breakdown-duration-age/normalised--foi-1900117-radio-amateur-licence-breakdown-by-duration-held-and-age-sheet-2.csv';
    expect(manifest.datasets.map(d => d.key)).toContain(NOT_A_LIST_OF_CALLSIGNS);
    const whole = manifest.datasets.map((d, i) => ({ d, i }))
      .filter(({ d }) => d.classes.includes('register-snapshot') && d.key !== NOT_A_LIST_OF_CALLSIGNS && d.intendedComplete !== false && d.coverageNote === '');
    const histories = [...shardRecords.values()].flatMap(records => Object.values(records).map(r => r.h));
    // Two lists away as well as one: a pair of short lists in a row, as in 2023,
    // would each have the other beside it and look whole.
    const between = [1, 2].flatMap(away => whole.slice(away, -away).map(({ d, i }, n) => {
      const [before, after] = [whole[n].i, whole[n + 2 * away].i];
      return { key: d.key, away, rows: d.rows, missing: histories.filter(h => h[i] === '.' && h[before] !== '.' && h[before] === h[after]).length };
    }));
    expect(between.length).toBeGreaterThan(30);
    expect(between.filter(({ rows, missing }) => missing > rows / 100).map(({ key, missing }) => `${key} lacks ${missing} callsigns that the whole lists around it agree on: find out which, and record it in its meta.json as a qualityObservation with coverageAffecting and leavesOut, or as intendedCoverage where it was only ever a part`)).toEqual([]);
  });

  it('AllocatedOverTime_OverEveryListHeld_GivesTheFiguresCountedApartFromIt', () => {
    const lists = allocatedOverTime(manifest.datasets);
    // Counted on 30 December 2026 by another script: Foundation, Intermediate,
    // and Full by today's table of prefixes.
    const levels = loadReferenceData().prefixSeries;
    const at = (counts: Map<string, number>, level: string): number => [...counts].reduce((n, [key, count]) => n + (levels.get(key)?.stationLevel === level ? count : 0), 0);
    expect(lists.map(({ date, counts }) => [date, at(counts, 'Foundation'), at(counts, 'Intermediate'), at(counts, 'Full')])).toEqual([
      ['2016-09', 21456, 9222, 53993],
      ['2016-09-20', 21456, 9222, 53993],
      ['2017-07-13', 22463, 9685, 53512],
      ['2019-08-12', 25304, 11047, 54582],
      ['2019-09-12', 25304, 11047, 54582],
      ['2020-03-26', 26021, 11298, 54961],
      ['2021-01', 28426, 11982, 55481],
      ['2021-01-29', 28599, 12049, 55531],
      ['2021-04-21', 29250, 12284, 55357],
      ['2022-03-07', 30520, 12639, 55312],
      ['2022-03-14', 30557, 12648, 55320],
      ['2022-05-30', 31096, 12847, 55459],
      ['2023-01-25', 31681, 12981, 55624],
      ['2023-02-20', 31681, 12981, 55624],
      ['2023-08-18', 32340, 13172, 55809],
      ['2024-01', 32757, 13255, 55874],
      ['2024-04-30', 33277, 13236, 56002],
      ['2024-06-14', 33491, 13307, 56064],
      ['2024-09', 33868, 13363, 56094],
      ['2024-10', 34014, 13374, 56111],
      ['2024-10-21', 34044, 13394, 56113],
      ['2025-03-13', 34634, 13457, 56247],
      ['2025-04-08', 34777, 13478, 56268],
      ['2025-09-11', 35481, 13644, 56407],
      ['2025-11-11', 35631, 13496, 56351],
      ['2026-06-23', 35161, 13457, 56707],
    ]);
  }, 120_000);

  it('Manifest_AListSaidToHaveEveryAllocatedCallsign_LacksHardlyAnyThatTheListsAroundItAgreeOn', () => {
    // Said by hand in a list's meta.json, so checked against its neighbours.
    const said = manifest.datasets.map((d, i) => ({ d, i })).filter(({ d }) => {
      const metaPath = path.join(DIRS.archive, ...(d.lane === 'foi' ? ['foi'] : []), d.entry, 'meta.json');
      const meta = parseJsonObject(fs.readFileSync(metaPath, 'utf8'), metaPath) as ArchiveMeta;
      return meta.intendedCoverage?.everyAllocated === true || d.leavesOut?.everyAllocated === true;
    });
    // The list of 24 December 2026 is outside the archive this file reads.
    expect(said.map(({ d }) => d.entry)).toEqual(['ofcom-2020-03-26--allocated-callsigns', 'ofcom-2024-04-30--copy-all-callsigns--all-callsigns', '2026-06-23']);
    const allocated = Object.entries(manifest.legend.statuses).find(([, status]) => status === 'Allocated')?.[0] ?? '';
    // Read as the counts read them: with and without a regional letter is one
    // callsign, and one in no series (a visitor's) is not counted.
    const ref = loadReferenceData();
    const historiesOf = new Map<string, string[]>();
    for (const records of shardRecords.values()) {
      for (const [key, { h }] of Object.entries(records)) {
        const { parseStatus, prefixSeries, suffix } = parseCallsign(key, '', ref);
        if (parseStatus !== 'parsed' || prefixSeries === '') continue;
        const callsign = `${prefixSeries} ${suffix}`;
        historiesOf.set(callsign, [...(historiesOf.get(callsign) ?? []), h]);
      }
    }
    const callsigns = [...historiesOf.values()];
    const at = (vintage: string): number => manifest.datasets.findIndex(d => d.vintage === vintage);
    const isAllocated = (forms: readonly string[], i: number): boolean => forms.some(h => h[i] === allocated);
    const lacking = (i: number, before: number, after: number): number => callsigns.filter(forms => isAllocated(forms, before) && isAllocated(forms, after) && forms.every(h => h[i] === '.')).length;
    expect(lacking(said[0].i, at('2019-09-12'), at('2021-01-29'))).toBeLessThan(10);
    expect(lacking(said[1].i, at('2024-01'), at('2024-06-14'))).toBe(2);
    // No later whole list is in the archive this file reads, so these are the two
    // before, and what they agree on may since have stopped being allocated.
    expect(lacking(said[2].i, at('2025-09-11'), at('2025-11-11'))).toBeLessThan(300);
    // The same count finds a list that does lack them.
    expect(lacking(at('2025-06-04'), at('2025-04-08'), at('2025-09-11'))).toBeGreaterThan(2000);
  });

  it('Manifest_AReleaseOnRequestOfPartOfTheRegister_SaysItIsAPart', () => {
    expect(manifest.datasets.filter(d => d.lane === 'foi' && d.intendedComplete === false).map(d => [d.entry, d.scopeNotes])).toEqual([
      ['ofcom-268766677--available-m0-callsigns', 'Available M0 callsigns only'],
      ['ofcom-307858793--callbook-callsigns', 'Callsigns in Ofcom callbook data only'],
      ['ofcom-2020-03-26--allocated-callsigns', 'Allocated callsigns only'],
      ['ofcom-2020-10-23--reserved-callsigns', 'Reserved callsigns only, apart from 264 rows marked Available'],
      ['wdtk-718728--issued-callsigns', 'Issued callsigns only'],
      ['ofcom-01453612--available-callsigns', 'Available callsigns only, and not quite all of them'],
      // One for each sheet of its workbook.
      ...Array<[string, string]>(2).fill(['ofcom-01775298--available-and-reserved-m7-callsigns', 'Available M7 callsigns and some Reserved ones only']),
      ['ofcom-01785150--available-intermediate-callsigns', 'Available Intermediate callsigns only'],
      ['ofcom-01805917--available-callsigns', 'Available callsigns only, and not all of them'],
      ...Array<[string, string]>(3).fill(['ofcom-01803575--available-callsigns-by-level', 'Available Foundation, Intermediate, and Full callsigns only, and not all of them']),
      ['ofcom-01823725--available-full-callsigns', 'Available Full callsigns only'],
      ['ofcom-01919044--m7-foundation-callsigns', 'M7 Foundation callsigns only, without about 90 that have no licence type'],
    ]);
  });

  it('Manifest_DatasetList_IsVintageOrderedAndAccountsForEveryRow', () => {
    expect(manifest.datasets.length).toBe(manifest.counts.datasets);
    for (let i = 1; i < manifest.datasets.length; i += 1) {
      const previous = manifest.datasets[i - 1].vintage ?? '';
      const current = manifest.datasets[i].vintage ?? '';
      expect(previous <= current, `datasets must be vintage-ordered (${previous} then ${current})`).toBe(true);
    }
    for (const dataset of manifest.datasets) {
      // The callsign page counts these as Ofcom's files. A file from anyone
      // else needs that heading (copy.js, files.heading) changed first.
      expect(['open-data', 'foi'], `${dataset.key} is from neither Ofcom's open data nor a request made to Ofcom`).toContain(dataset.lane);
      if (dataset.lane === 'foi') expect(fs.readFileSync(path.join(defaultFoiDir(), dataset.entry, 'correspondence.md'), 'utf8'), `the record of ${dataset.entry} does not name Ofcom`).toMatch(/\bOfcom\b/);
      expect(dataset.rows + dataset.unkeyable, `${dataset.key} should have folded at least one row`).toBeGreaterThan(0);
    }
    const unkeyable = manifest.datasets.reduce((sum, d) => sum + d.unkeyable, 0);
    expect(manifest.counts.unkeyableRows).toBe(unkeyable);
    // The archive is known to carry unaddressable callsign cells (e.g. a ','
    // token); they must be counted, never silently dropped.
    expect(unkeyable).toBeGreaterThan(0);
  });

  it('ShardRecords_EveryRecord_IsStructurallySoundAndIndexable', () => {
    const legalChars = new Set([...Object.keys(manifest.legend.statuses), ...Object.keys(MARKERS)]);
    const shardNames = new Set(manifest.shards);
    expect(shardRecords.size, 'shard records').toBeGreaterThan(0);
    for (const [shard, records] of shardRecords) {
      for (const [key, record] of Object.entries(records)) {
        expect(shardNameFor(key, shardNames), `${key} must live in the shard the resolution rule picks`).toBe(shard);
        expect(record.h.length, `${key} history length`).toBe(manifest.counts.datasets);
        for (const ch of record.h) {
          expect(legalChars.has(ch), `${key} history character '${ch}' must be in the legend`).toBe(true);
        }
        if (record.l !== undefined) {
          const dataset = manifest.datasets[record.l.d];
          expect(dataset, `${key} latest dataset index`).toBeDefined();
          expect(dataset.classes, `${key} latest must be a register snapshot`).toContain('register-snapshot');
          expect(record.h[record.l.d], `${key} must be present in its latest dataset`).not.toBe('.');
          for (const p of record.l.p ?? []) expect(manifest.vocab.product[p], `${key} product index ${p}`).toBeDefined();
          for (const t of record.l.t ?? []) expect(manifest.vocab.type[t], `${key} type index ${t}`).toBeDefined();
          for (const s of record.l.s ?? []) expect(manifest.legend.statuses[s], `${key} status letter ${s}`).toBeDefined();
        }
        const ic = record.a?.ic;
        if (ic !== undefined) expect(manifest.vocab.impliedClass[ic], `${key} implied-class index ${ic}`).toBeDefined();
        for (const index of record.m ?? []) {
          expect(record.h[index], `${key} multi-listing index ${index} must mark a present dataset`).not.toBe('.');
        }
      }
    }
  });

  it('Lookup_OfEveryFormHeldWithARegionalLetter_GivesAStatusWhereverTheCallsignHasOne', async () => {
    // The October 2015 list has no statuses and writes some 19,700 callsigns
    // with a letter that every other list leaves out. Each gained a record of
    // its own, and a look-up that had said "Allocated" said no status was held.
    const gives = (history: string) => [...history].some((mark) => mark === '!' || Object.hasOwn(manifest.legend.statuses, mark));
    const unanswered: string[] = [];
    let answeredByTheMainRecord = 0;
    for (const records of shardRecords.values()) {
      for (const form of Object.keys(records)) {
        const core = canonicalCallsign(form);
        if (core === null || core === form) continue;
        const main = findRecord(core);
        if (main === undefined || !gives(main.h)) continue;
        const { record, viaRendering } = await answeringRecord(form, (held) => Promise.resolve(findRecord(held) ?? null));
        if (viaRendering) answeredByTheMainRecord += 1;
        if (record === null || !gives(record.h)) unanswered.push(form);
      }
    }
    expect(unanswered.length, 'forms whose look-up says no status is held').toBe(0);
    expect(answeredByTheMainRecord, 'forms the main record answers for').toBeGreaterThan(19_000);
  });

  it('Manifest_AListWithNoStatusForAnyCallsign_IsMarkedSoAndNoOtherIs', () => {
    const withAStatusColumn = new Set<number>();
    for (const records of shardRecords.values()) {
      for (const { h } of Object.values(records)) [...h].forEach((mark, i) => { if (mark !== '.' && mark !== '?') withAStatusColumn.add(i); });
    }
    const marked = manifest.datasets.flatMap((dataset, i) => (dataset.noStatuses === true ? [i] : []));
    expect(marked).toEqual(manifest.datasets.flatMap((_, i) => (withAStatusColumn.has(i) ? [] : [i])));
    expect(marked.map((i) => manifest.datasets[i].entry)).toContain('ofcom-307858793--callbook-callsigns');
  });

  it('Lookup_PlainFoundationCallsign_RoundTripsWithParsedComponentsAndLatestState', () => {
    const record = findRecord('M7TEE');
    expect(record).toBeDefined();
    if (record === undefined) return;
    expect(record.a?.pre).toBe('M7');
    expect(record.a?.sfx).toBe('TEE');
    expect(record.a?.ph).toBe('M#7TEE');
    expect(record.a?.ps).toBeUndefined(); // 'parsed' is the omitted default
    const ic = record.a?.ic;
    expect(ic).toBeDefined();
    if (ic !== undefined) expect(manifest.vocab.impliedClass[ic]).toBe('Foundation');
    expect(record.l).toBeDefined();
    const statuses = (record.l?.s ?? []).map(s => manifest.legend.statuses[s]);
    expect(statuses).toContain('Allocated');
    // The latest register observation must come from the newest register
    // dataset the callsign is present in.
    const latestIndex = record.l?.d ?? -1;
    for (let i = latestIndex + 1; i < record.h.length; i += 1) {
      if (manifest.datasets[i].classes.includes('register-snapshot')) {
        expect(record.h[i], `a register sighting after the declared latest (${manifest.datasets[i].key})`).toBe('.');
      }
    }
  });

  it('Lookup_MonthSuffixIntermediateOddity_KeepsTheSpreadsheetRenderedVariantVisible', () => {
    // 20APR is the known month-suffix Intermediate: spreadsheets have
    // published it re-rendered as the date "20-Apr". The projection keys the
    // canonical form and keeps the damaged rendering visible as a variant.
    const record = findRecord('20APR');
    expect(record).toBeDefined();
    if (record === undefined) return;
    expect(record.a?.pre).toBe('20');
    expect(record.a?.sfx).toBe('APR');
    expect(record.a?.ph).toBe('2#0APR');
    const ic = record.a?.ic;
    if (ic !== undefined) expect(manifest.vocab.impliedClass[ic]).toBe('Intermediate');
    expect(record.v).toContain('20-Apr');
    // Said of the written form, not of the callsign, which is well formed.
    expect(record.w).toEqual(['excel-date-shape']);
    expect(record.f).toBeUndefined();
  });

  it('Lookup_EntriesWrittenAsAFullSpreadsheetDate_AllSaySo', () => {
    // Counted from the callsign cells of the workbooks themselves: 43 dates in
    // the ten FOI files loaded, every one a real date cell.
    const dates = [...shardRecords.values()].flatMap((records) => Object.entries(records))
      .filter(([, record]) => record.v?.some((form) => /^\d{4}-\d{2}-\d{2}$/.test(form)) === true);
    // Under their own digits, and again among the forms of the callsign each was.
    const own = dates.filter(([key]) => /^\d{8}$/.test(key));
    expect(own).toHaveLength(43);
    for (const [key, record] of own) {
      expect(record.w, key).toEqual(['excel-date-shape']);
      expect(record.a?.ps, key).toBe('unparseable');
    }
  });

  it('Lookup_ADateACallsignWasTurnedInto_IsFoundUnderBothAndSaysWhichCallsignItWas', () => {
    const at = manifest.datasets.findIndex((d) => d.entry === 'ofcom-2023-01-25--call-sign-list-with-status--all-callsigns');
    const date = findRecord('20230420');
    const callsign = findRecord('20APR');
    expect(date?.j).toBe('20APR');
    expect(date?.i).toBeUndefined();
    // The file is on both pages, with what its one row says.
    expect(date?.h[at]).not.toBe('.');
    expect(callsign?.h[at]).toBe(date?.h[at]);
    expect(callsign?.i).toContainEqual([at, '2023-04-20']);
    // A row read from a date is one row of the callsign, never a second.
    expect(callsign?.m).toBeUndefined();
  });

  it('Lookup_EveryDateInFull_IsJoinedOrSaysWhyNot', () => {
    const own = [...shardRecords.values()].flatMap((records) => Object.entries(records))
      // Not every eight digits are a spreadsheet's: 22032024 is text in the files.
      .filter(([key, record]) => /^\d{8}$/.test(key) && record.w?.includes('excel-date-shape') === true);
    const joined = own.filter(([, record]) => record.j !== undefined);
    expect(joined).toHaveLength(42);
    for (const [key, record] of joined) {
      const callsign = findRecord(record.j ?? '');
      [...record.h].forEach((mark, i) => {
        if (mark !== '.') expect(callsign?.h[i], `${key} in ${manifest.datasets[i].key}`).toBe(mark);
      });
    }
    expect(own.filter(([, record]) => record.j === undefined).map(([key, record]) => [key, record.n])).toEqual([
      ['20200220', 'Its day and month give 20FEB, but its status and the date it was last changed are the ones other files give for 21FEB.'],
    ]);
    // Neither callsign the date could be is given its row.
    const at = manifest.datasets.findIndex((d) => d.entry === 'ofcom-2020-10-23--reserved-callsigns');
    expect([findRecord('20FEB')?.h[at], findRecord('21FEB')?.h[at]]).toEqual(['.', '.']);
    expect(findRecord('REF')?.n).toBe('Nothing is left of the callsign.');
  });

  it('Lookup_ACallsignSomeFilesGiveAsADayAndMonth_MarksThoseFilesAndNoOthers', () => {
    const record = findRecord('20APR');
    const read = new Map(record?.i);
    expect([...read.values()].filter((form) => form === '20-Apr').length).toBeGreaterThan(0);
    const itself = manifest.datasets.findIndex((d) => d.entry === 'ofcom-2023-08-18--call-sign-list--all-callsigns');
    expect(itself).toBeGreaterThanOrEqual(0);
    expect(record?.h[itself]).not.toBe('.');
    expect(read.has(itself)).toBe(false);
  });

  it('Lookup_EntriesWorkedFromATidiedForm_AllKeepTheWrittenFormAndOnlyTheKnownOnesHaveNothingMoreToSay', () => {
    const unexplained = [...shardRecords.values()].flatMap((records) => Object.entries(records))
      .filter(([, record]) => record.v !== undefined && record.w === undefined)
      .map(([key, record]) => `${key} <= ${record.v?.join(' | ')}`);
    // Each is odd only in a stray "#" or hyphen, which no flag names. A new
    // one here is a kind of writing nobody has looked at yet - in a file this
    // suite reads, which leaves out open data after the frozen baseline.
    expect(unexplained.sort()).toEqual(['20MVL <= 2#0MVL', 'M/EI8DJ <= M/EI-8-DJ', 'M/MKG4BZB <= M/M#KG4BZB']);
  });

  it('Lookup_OneEntryOfEachKindOfWriting_CarriesExactlyItsOwnFlags', () => {
    const written = Object.fromEntries(['G0TQK', 'G6FMU', 'G0JRK', 'M/PT2FM', 'REF'].map((key) => [key, findRecord(key)?.w]));
    expect(written).toEqual({
      G0TQK: ['whitespace'],
      G6FMU: ['whitespace'],
      G0JRK: ['lowercase'],
      'M/PT2FM': ['hash-in-register'],
      REF: ['spreadsheet-error-token'],
    });
  });

  it('Lookup_RslCarryingForm_KeepsTheLocatorComponentAndItsFlag', () => {
    // 2E0ADR: an Intermediate form published WITH its Regional Secondary
    // Locator (the register normally stores the RSL-less core), so the parse
    // carries rsl=E on series 20 and the rsl-in-register flag.
    const record = findRecord('2E0ADR');
    expect(record).toBeDefined();
    if (record === undefined) return;
    expect(record.a?.rsl).toBe('E');
    expect(record.a?.pre).toBe('20');
    expect(record.f).toContain('rsl-in-register');
  });

  it('Lookup_StrippedCollisionTwin_SurfacesVariantsAndMultiplicity', () => {
    // G6FMU coexists with its 'G6 FMU' twin row in real publications; both
    // clean to one key, and the projection surfaces the variant form and the
    // datasets that list the form more than once - never silently one winner.
    const record = findRecord('G6FMU');
    expect(record).toBeDefined();
    if (record === undefined) return;
    expect(record.v ?? []).toContain('G6 FMU');
    expect((record.m ?? []).length).toBeGreaterThan(0);
  });

  it('Lookup_RowWithAStatusBesideOneWithNone_IsMarkedAsNotGivingTheSameStatus', () => {
    // The register of 11 November 2025 lists 20MVL as Reserved and, in another
    // spelling, with no status. Showing "Reserved" alone would drop the blank row.
    const record = findRecord('20MVL');
    const index = manifest.datasets.findIndex((d) => d.key === 'open-data--2025-11-11');
    expect(index).toBeGreaterThanOrEqual(0);
    expect(record?.h[index]).toBe('!');
    expect(record?.m ?? []).toContain(index);
  });

  it('Lookup_StrippedCollisionTwin_CarriesTheLatestSnapshotConflictBreakdown', () => {
    // The twin breakdown (issue #633) records the latest register snapshot's
    // per-variant rows so the page can annotate the conflict: the abnormal
    // 'G6 FMU' spelling holds an Allocated Full licence with a modified date,
    // while the canonical form sits in the pool (Available) and is undated.
    const record = findRecord('G6FMU');
    expect(record).toBeDefined();
    if (record === undefined) return;
    const tw = record.tw ?? [];
    expect(tw.length).toBe(2);
    const abnormal = tw.find(t => t.r === 'G6 FMU');
    const normal = tw.find(t => t.r === 'G6FMU');
    expect(abnormal).toBeDefined();
    expect(normal).toBeDefined();
    if (abnormal === undefined || normal === undefined) return;
    // The abnormal twin is the Allocated, dated, Full-licence-bearing row.
    expect(abnormal.s !== undefined && manifest.legend.statuses[abnormal.s]).toBe('Allocated');
    expect(abnormal.m).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(abnormal.p !== undefined && manifest.vocab.product[abnormal.p]).toBe('Amateur Full Radio Licence');
    // The canonical form is the pool row: Available, undated (no `m`).
    expect(normal.s !== undefined && manifest.legend.statuses[normal.s]).toBe('Available');
    expect(normal.m).toBeUndefined();
  });

  it('Lookup_SecondLiveDisagreeingTwin_SurfacesTheSameInversion', () => {
    // G7IWE is the second currently-disagreeing group: the trailing-space
    // spelling holds the Allocated licence (dated) while the canonical form is
    // Reserved (a pool status, undated) - the same abnormal-holds-the-licence
    // shape as G6FMU.
    const record = findRecord('G7IWE');
    expect(record).toBeDefined();
    if (record === undefined) return;
    const tw = record.tw ?? [];
    const abnormal = tw.find(t => t.r !== 'G7IWE');
    const normal = tw.find(t => t.r === 'G7IWE');
    expect(abnormal).toBeDefined();
    expect(normal).toBeDefined();
    if (abnormal === undefined || normal === undefined) return;
    expect(abnormal.s !== undefined && manifest.legend.statuses[abnormal.s]).toBe('Allocated');
    expect(abnormal.m).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(normal.s !== undefined && manifest.legend.statuses[normal.s]).toBe('Reserved');
  });

  it('Lookup_AgreeingTwin_CarriesTheBreakdownButNoStatusDisagreement', () => {
    // G0TQK lists its cleaned form twice but both rows agree (Reserved): the
    // breakdown is present, yet the page must read no conflict from it (no
    // manufactured doubt).
    const record = findRecord('G0TQK');
    expect(record).toBeDefined();
    if (record === undefined) return;
    const tw = record.tw ?? [];
    expect(tw.length).toBeGreaterThan(1);
    const statuses = new Set(tw.map(t => (t.s !== undefined ? manifest.legend.statuses[t.s] : '')));
    expect([...statuses]).toEqual(['Reserved']);
  });

  it('Lookup_SingleMemberCallsign_HasNoTwinBreakdown', () => {
    // A callsign listed once in its latest snapshot carries no twin breakdown -
    // there is nothing to annotate.
    const record = findRecord('M7TEE');
    expect(record).toBeDefined();
    if (record === undefined) return;
    expect(record.tw).toBeUndefined();
  });

  it('ShardSizing_LargestShard_StaysFetchSized', () => {
    // The reason this page exists: one fetch must stay small. The largest
    // shard is bounded well under a megabyte raw (a few tens of KB gzipped).
    expect(summary.largestShard.bytes).toBeLessThan(1_000_000);
    expect(summary.shards).toBe(manifest.counts.shards);
  });
});
