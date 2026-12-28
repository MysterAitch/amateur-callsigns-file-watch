import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { foldEventTimeProjection, datasetIndexOf } from './event-time-projection.ts';
import type { ResolvedLedgerSource } from '../v2/collectors/types.ts';
import type { SourceObservationSet } from '../v2/claim.ts';

// The in-process event-time projection (issue #726): the S1 emit path run over
// synthetic sources through the SAME emitEventDateClaims the ledger uses, so
// these fixtures exercise the real extraction, aggregation and ordering rules.
// Test names follow Subject_Scenario_Outcome.

interface FixtureSourceSpec {
  sourceFile: string; // '<lane>/<dataset>/<file>'
  vintage: string;
  rows: { callsign: string; start?: string; cancel?: string }[];
}

// A synthetic register-shaped source: a callsign column plus two attested
// day-first date columns bound to the version-start and cancellation kinds.
function fixtureSource(spec: FixtureSourceSpec): ResolvedLedgerSource {
  const columns = ['Call Sign', 'Original Start Date', 'Licence Cancel Date'];
  const set: SourceObservationSet = {
    sourceFile: spec.sourceFile,
    vintage: spec.vintage,
    columns,
    subjectColumn: 'Call Sign',
    rows: spec.rows.map(row => ({
      'Call Sign': row.callsign,
      'Original Start Date': row.start ?? '',
      'Licence Cancel Date': row.cancel ?? '',
    })),
    columnInterpretations: [
      { type: 'callsign-token' },
      { type: 'date', format: 'DD/MM/YYYY' },
      { type: 'date', format: 'DD/MM/YYYY' },
    ],
    eventDateColumns: [
      { source: 'Original Start Date', kind: 'licence-version-original-start' },
      { source: 'Licence Cancel Date', kind: 'licence-cancelled' },
    ],
  };
  const [lane, dataset] = spec.sourceFile.split('/');
  return {
    family: 'foi-register',
    subjectKind: 'callsign',
    entry: dataset,
    sourceFile: spec.sourceFile,
    jsonlStem: `${lane}-${dataset}`,
    load: () => set,
  };
}

describe('event-time projection (issue #726)', { tags: ['unit'] }, () => {
  it('Projection_ARowWhoseCallsignIsASpreadsheetDate_DatesTheCallsignItWas', () => {
    const file = 'foi/ofcom-2023-01-25--call-sign-list-with-status--all-callsigns/raw-extract-sheet-1-report1674642037414.csv';
    const projection = foldEventTimeProjection({
      sources: [fixtureSource({ sourceFile: file, vintage: '2023-01-25', rows: [{ callsign: '2023-04-20', start: '20/12/2018' }] })],
    });
    expect([...projection.rows.keys()]).toEqual(['20APR']);
  });

  it('Projection_ADateReviewedAndLeftAlone_StaysUnderItsOwnDigits', () => {
    const file = 'foi/ofcom-2020-10-23--reserved-callsigns/raw-extract-sheet-1-reserved-callsigns-23-10-2020.csv';
    const projection = foldEventTimeProjection({
      sources: [fixtureSource({ sourceFile: file, vintage: '2020-10-23', rows: [{ callsign: '2020-02-20', start: '20/12/2018' }] })],
    });
    expect([...projection.rows.keys()]).toEqual(['20200220']);
  });

  it('Projection_ADamagedCellNobodyHasReviewed_StopsTheBuild', () => {
    expect(() => foldEventTimeProjection({
      sources: [fixtureSource({ sourceFile: 'foi/entry-a/reg.csv', vintage: '2023-01-25', rows: [{ callsign: '2023-04-20', start: '20/12/2018' }] })],
    })).toThrow(/entry-a\/reg\.csv.*2023-04-20/);
  });

  it('Projection_TwoVintagesAssertTheSameStart_YieldsOneRowPerVintageOnTheSharedDay', () => {
    const projection = foldEventTimeProjection({
      sources: [
        fixtureSource({ sourceFile: 'foi/entry-a/reg.csv', vintage: '2020-05-01', rows: [{ callsign: 'M7TEE', start: '20/12/2018' }] }),
        fixtureSource({ sourceFile: 'foi/entry-b/reg.csv', vintage: '2021-06-01', rows: [{ callsign: 'M7TEE', start: '20/12/2018' }] }),
      ],
    });
    const rows = projection.rows.get('M7TEE');
    expect(rows).toEqual([
      { kind: 'licence-version-original-start', lane: 'foi', dataset: 'entry-a', vintage: '2020-05-01', day: '2018-12-20', nrows: 1 },
      { kind: 'licence-version-original-start', lane: 'foi', dataset: 'entry-b', vintage: '2021-06-01', day: '2018-12-20', nrows: 1 },
    ]);
    expect(projection.datasets.map(d => d.dataset)).toEqual(['entry-a', 'entry-b']);
    expect(projection.asAt).toBe('2021-06-01');
  });

  it('Projection_FoiDatasetWithNoArchivedMetadata_TitleFallsBackToTheRawEntryKeyHonestly', () => {
    // 'entry-a' is a synthetic fixture key with no meta.json on disk (issue
    // #954): a lookup miss must render the raw key honestly rather than throw
    // or fabricate a name.
    const projection = foldEventTimeProjection({
      sources: [
        fixtureSource({ sourceFile: 'foi/entry-a/reg.csv', vintage: '2020-05-01', rows: [{ callsign: 'M7TEE', start: '20/12/2018' }] }),
      ],
    });
    expect(projection.datasets[0].title).toBe('entry-a');
  });

  it('Projection_FoiDatasetWithArchivedMetadata_TitleIsTheFriendlyPublicationNameNotTheRawEntryKey', () => {
    // A real archive entry (issue #954): the projection must name the
    // publication readers recognise, e.g. "Radio amateur licence breakdown by
    // duration held and age", never the raw
    // "wdtk-1180568--licence-breakdown-duration-age" directory key. The raw
    // key stays available as the `dataset` field (the traceable identifier).
    const projection = foldEventTimeProjection({
      sources: [
        fixtureSource({ sourceFile: 'foi/wdtk-1180568--licence-breakdown-duration-age/reg.csv', vintage: '2024-10-01', rows: [{ callsign: 'M7TEE', start: '20/12/2018' }] }),
      ],
    });
    expect(projection.datasets[0].dataset).toBe('wdtk-1180568--licence-breakdown-duration-age');
    expect(projection.datasets[0].title).toBe('Radio amateur licence breakdown by duration held and age');
  });

  describe('malformed meta.json title (issue #954)', () => {
    let tmpRoot: string | undefined;

    afterEach(() => {
      if (tmpRoot) fs.rmSync(tmpRoot, { recursive: true, force: true });
      tmpRoot = undefined;
    });

    // A real meta.json on disk (unlike the "genuinely no meta.json" case
    // above, which the raw-key fallback covers) with a controllable `title`,
    // so datasetTitle reaches the real readFoiEntryMeta path.
    function makeFoiDirWithTitle(entry: string, title: unknown): string {
      tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'event-projection-foi-title-'));
      const entryDir = path.join(tmpRoot, entry);
      fs.mkdirSync(entryDir, { recursive: true });
      const meta: Record<string, unknown> = {
        schemaVersion: 1,
        sourceKey: 'wdtk-foi',
        requestId: 1,
        ofcomReference: null,
        requestUrl: 'https://www.whatdotheyknow.com/request/example',
        requester: 'A. Requester',
        requestedAt: '2024-01-01',
        respondedAt: '2024-02-01',
        outcome: 'successful',
        dataVintage: '2024-01',
        datasetClasses: ['register-snapshot'],
        converter: null,
        files: {},
      };
      if (title !== undefined) meta.title = title;
      fs.writeFileSync(path.join(entryDir, 'meta.json'), JSON.stringify(meta), 'utf8');
      return tmpRoot;
    }

    it('Projection_FoiDatasetWithBlankStringTitleOnARealMetaJson_FailsLoudRatherThanRenderingAnEmptyLabel', () => {
      const foiDir = makeFoiDirWithTitle('wdtk-9999999-test-entry', '');
      expect(() => foldEventTimeProjection({
        foiDir,
        sources: [fixtureSource({ sourceFile: 'foi/wdtk-9999999-test-entry/reg.csv', vintage: '2024-01-01', rows: [{ callsign: 'M7TEE', start: '20/12/2018' }] })],
      })).toThrowError(/wdtk-9999999-test-entry.*meta\.json.*title is missing or blank/);
    });

    it('Projection_FoiDatasetWithNoTitleFieldOnARealMetaJson_FailsLoudRatherThanRenderingAnEmptyLabel', () => {
      const foiDir = makeFoiDirWithTitle('wdtk-9999999-test-entry', undefined);
      expect(() => foldEventTimeProjection({
        foiDir,
        sources: [fixtureSource({ sourceFile: 'foi/wdtk-9999999-test-entry/reg.csv', vintage: '2024-01-01', rows: [{ callsign: 'M7TEE', start: '20/12/2018' }] })],
      })).toThrowError(/wdtk-9999999-test-entry.*meta\.json.*title is missing or blank/);
    });

    it('Projection_FoiDatasetWithAGenuineTitleOnARealMetaJson_ResolvesItRatherThanFailing', () => {
      const foiDir = makeFoiDirWithTitle('wdtk-9999999-test-entry', 'A test entry');
      const projection = foldEventTimeProjection({
        foiDir,
        sources: [fixtureSource({ sourceFile: 'foi/wdtk-9999999-test-entry/reg.csv', vintage: '2024-01-01', rows: [{ callsign: 'M7TEE', start: '20/12/2018' }] })],
      });
      expect(projection.datasets[0].title).toBe('A test entry');
    });
  });

  it('Projection_MultipleRowsOfOneSubjectOnOneDay_AggregatesNrowsInsteadOfDuplicating', () => {
    const projection = foldEventTimeProjection({
      sources: [
        fixtureSource({
          sourceFile: 'foi/entry-a/reg.csv',
          vintage: '2020-05-01',
          rows: [
            { callsign: 'G3ATI', start: '10/10/1952' },
            { callsign: 'G3ATI', start: '10/10/1952' },
          ],
        }),
      ],
    });
    expect(projection.rows.get('G3ATI')).toEqual([
      { kind: 'licence-version-original-start', lane: 'foi', dataset: 'entry-a', vintage: '2020-05-01', day: '1952-10-10', nrows: 2 },
    ]);
  });

  it('Projection_SubjectCellCleansToNothing_IsCountedUnkeyableNeverSilentlyDropped', () => {
    const projection = foldEventTimeProjection({
      sources: [
        fixtureSource({ sourceFile: 'foi/entry-a/reg.csv', vintage: '2020-05-01', rows: [{ callsign: ',,', start: '01/02/2003' }] }),
      ],
    });
    expect(projection.unkeyableEventClaims).toBe(1);
    expect(projection.rows.size).toBe(0);
  });

  it('Projection_MonthKeyedVintage_IsAcceptedAndBoundsAsAtByItsMonthEnd', () => {
    const projection = foldEventTimeProjection({
      sources: [
        fixtureSource({ sourceFile: 'foi/entry-a/reg.csv', vintage: '2016-09', rows: [{ callsign: 'G0AAA', start: '01/02/2003' }] }),
      ],
    });
    expect(projection.asAt).toBe('2016-09-30');
  });

  it('Projection_SourceWithVintageOutsideTheAuthoredGrammar_FailsLoud', () => {
    expect(() => foldEventTimeProjection({
      sources: [
        fixtureSource({ sourceFile: 'foi/entry-a/reg.csv', vintage: 'unknown', rows: [{ callsign: 'M7TEE', start: '20/12/2018' }] }),
      ],
    })).toThrow(/neither day-keyed .* nor month-keyed/);
  });

  it('Projection_SourceWithNoDatedCells_ContributesNoDatasetReference', () => {
    const projection = foldEventTimeProjection({
      sources: [
        fixtureSource({ sourceFile: 'foi/entry-a/reg.csv', vintage: '2020-05-01', rows: [{ callsign: 'M7TEE' }] }),
      ],
    });
    expect(projection.datasets).toEqual([]);
    expect(projection.rows.size).toBe(0);
    expect(projection.asAt).toBe('');
  });

  it('Projection_DaySignals_TallyEveryClaimPerDatasetKindAndDay', () => {
    const projection = foldEventTimeProjection({
      sources: [
        fixtureSource({
          sourceFile: 'foi/entry-a/reg.csv',
          vintage: '2020-05-01',
          rows: [
            { callsign: 'M7AAA', start: '20/12/2018' },
            { callsign: 'M7AAB', start: '20/12/2018', cancel: '01/01/2019' },
          ],
        }),
      ],
    });
    expect(projection.daySignals).toEqual([
      { lane: 'foi', dataset: 'entry-a', vintage: '2020-05-01', kind: 'licence-cancelled', day: '2019-01-01', n: 1 },
      { lane: 'foi', dataset: 'entry-a', vintage: '2020-05-01', kind: 'licence-version-original-start', day: '2018-12-20', n: 2 },
    ]);
  });

  it('Projection_SubjectRows_AreOrderedLikeTheLedgerFold', () => {
    // foldSubjectEvents orders by (kind, day, lane, dataset, vintage); the
    // in-process projection must agree so the engine sees identical input.
    const projection = foldEventTimeProjection({
      sources: [
        fixtureSource({ sourceFile: 'foi/entry-b/reg.csv', vintage: '2021-06-01', rows: [{ callsign: 'M7TEE', start: '05/05/2019', cancel: '06/06/2020' }] }),
        fixtureSource({ sourceFile: 'foi/entry-a/reg.csv', vintage: '2020-05-01', rows: [{ callsign: 'M7TEE', start: '20/12/2018' }] }),
      ],
    });
    const rows = projection.rows.get('M7TEE');
    expect(rows?.map(r => `${r.kind}|${r.day}|${r.dataset}`)).toEqual([
      'licence-cancelled|2020-06-06|entry-b',
      'licence-version-original-start|2018-12-20|entry-a',
      'licence-version-original-start|2019-05-05|entry-b',
    ]);
  });

  it('DatasetIndex_AssertionCitingAnUnlistedDataset_FailsLoud', () => {
    expect(() => datasetIndexOf([], 'foi', 'entry-a')).toThrow(/no dataset reference/);
  });
});
