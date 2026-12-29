import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { comparisonToShow } from './publication-comparison.ts';

// Which comparison a publication's page shows: the summary stored at intake,
// or, for a summary stored before column changes were counted apart on an
// entry whose header is not its predecessor's, one recomputed from the two raw
// files. Each temporary archive carries its known answer beside it.

const PREVIOUS = '2026-06-23';
const CURRENT = '2026-09-22';

// The four-record publication every scenario compares against.
const PREVIOUS_CSV = ['Callsign,Product__c,Status', 'G0AAA,Full,Allocated', 'G0BBB,Full,Allocated', 'G0CCC,Full,Allocated', 'G0DDD,Full,Allocated', ''].join('\r\n');
// Known answer against it: G0AAA and G0BBB only gain the column, G0CCC
// changes status, G0DDD is gone, and G0EEE is new.
const WITH_A_COLUMN_ADDED = ['Callsign,Product__c,Status,Issued', 'G0AAA,Full,Allocated,01/02/2020', 'G0BBB,Full,Allocated,', 'G0CCC,Full,Revoked,03/04/2021', 'G0EEE,Full,Allocated,05/06/2022', ''].join('\r\n');
const RECOMPUTED = { previousArchiveKey: PREVIOUS, previousRecordCount: 4, unchanged: 0, columnSetChangedOnly: 2, fieldChanged: 1, added: 1, removed: 1, columnsAdded: ['Issued'], columnsRemoved: [] };

// What intake stored for that publication before column changes were counted
// apart: every record both files hold read as changed.
const STORED_BEFORE = { currentRecordCount: 4, previousArchiveKey: PREVIOUS, previousRecordCount: 4, unchanged: 0, fieldChanged: 3, added: 1, removed: 1 };

describe('the comparison a publication page shows', { tags: ['unit'] }, () => {
  let archive: string;

  beforeEach(() => {
    archive = fs.mkdtempSync(path.join(os.tmpdir(), 'callsigns-comparison-'));
  });

  afterEach(() => {
    fs.rmSync(archive, { recursive: true, force: true });
  });

  // An entry as the archive holds it: meta.json recording the raw file's
  // header, and the raw file itself unless `csv` is null.
  function entry(key: string, csv: string | null, header: string[] | undefined): void {
    fs.mkdirSync(path.join(archive, key), { recursive: true });
    if (csv !== null) fs.writeFileSync(path.join(archive, key, 'raw.csv'), csv);
    fs.writeFileSync(path.join(archive, key, 'meta.json'), JSON.stringify({ files: header === undefined ? {} : { 'raw.csv': { columnNames: header } } }));
  }
  const headerOf = (csv: string): string[] => csv.split('\r\n')[0].split(',');

  it('Comparison_WhenTheStoredSummaryPredatesTheColumnCountsAndTheHeaderChanged_IsRecomputedFromTheTwoRawFiles', () => {
    entry(PREVIOUS, PREVIOUS_CSV, headerOf(PREVIOUS_CSV));
    entry(CURRENT, WITH_A_COLUMN_ADDED, headerOf(WITH_A_COLUMN_ADDED));
    expect(comparisonToShow(archive, CURRENT, STORED_BEFORE)).toEqual({ diff: RECOMPUTED, recomputed: true, storedChanged: 3 });
  });

  it('Comparison_WhenOnlyAByteOrderMarkSeparatesTheTwoHeaders_IsRecomputedAndFindsNothingChanged', () => {
    // The earlier comparison read the marked and unmarked spellings of the
    // first header as two columns, so its figures for such a pair are wrong
    // too. Known answer: the same four records.
    entry(PREVIOUS, `\uFEFF${PREVIOUS_CSV}`, ['\uFEFFCallsign', 'Product__c', 'Status']);
    entry(CURRENT, PREVIOUS_CSV, headerOf(PREVIOUS_CSV));
    expect(comparisonToShow(archive, CURRENT, { ...STORED_BEFORE, fieldChanged: 4, added: 0, removed: 0 })).toEqual({
      diff: { previousArchiveKey: PREVIOUS, previousRecordCount: 4, unchanged: 4, columnSetChangedOnly: 0, fieldChanged: 0, added: 0, removed: 0, columnsAdded: [], columnsRemoved: [] },
      recomputed: true,
      storedChanged: 4,
    });
  });

  it('Comparison_WhenAColumnIsAddedAndANoBreakSpaceIsNowStoredAsOneByte_CountsTheRecordAsOnlyGainingTheColumn', () => {
    // Known answer: G0DDD keeps its space and only gains the column.
    const nbsp = String.fromCharCode(0xa0);
    const before = PREVIOUS_CSV.replace('G0DDD', `G0DDD${nbsp}`);
    const after = WITH_A_COLUMN_ADDED.replace('G0EEE', `G0DDD${nbsp}`);
    entry(PREVIOUS, before, headerOf(before));
    entry(CURRENT, after, headerOf(after));
    fs.writeFileSync(path.join(archive, CURRENT, 'raw.csv'), Buffer.from(after, 'latin1'));
    expect(comparisonToShow(archive, CURRENT, STORED_BEFORE)?.diff).toMatchObject({ columnSetChangedOnly: 3, fieldChanged: 1, added: 0, removed: 0 });
  });

  it('Comparison_WhenTheStoredSummaryPredatesTheColumnCountsAndTheHeaderIsThePreviousOnes_IsShownAsStoredWithoutReadingARawFile', () => {
    // With the same columns on both sides the earlier count is right, and the
    // build does not pay for two raw files: neither exists here to be read.
    entry(PREVIOUS, null, headerOf(PREVIOUS_CSV));
    entry(CURRENT, null, headerOf(PREVIOUS_CSV));
    const stored = { ...STORED_BEFORE, unchanged: 2, fieldChanged: 1 };
    expect(comparisonToShow(archive, CURRENT, stored)).toEqual({ diff: stored, recomputed: false });
  });

  it('Comparison_WhenTheStoredSummaryAlreadyCountsColumnChangesApart_IsShownAsStored', () => {
    entry(PREVIOUS, null, headerOf(PREVIOUS_CSV));
    entry(CURRENT, null, headerOf(WITH_A_COLUMN_ADDED));
    const stored = { currentRecordCount: 4, ...RECOMPUTED };
    expect(comparisonToShow(archive, CURRENT, stored)).toEqual({ diff: stored, recomputed: false });
  });

  it('Comparison_WhenTheSummaryOnlyCountsRecords_IsNotShown', () => {
    // What intake stores for a first publication, with nothing to compare
    // against. Rendering it as a comparison once threw.
    entry(CURRENT, null, headerOf(PREVIOUS_CSV));
    expect(comparisonToShow(archive, CURRENT, { currentRecordCount: 4 })).toBeUndefined();
    expect(comparisonToShow(archive, CURRENT, undefined)).toBeUndefined();
  });

  it('Comparison_WhenTheSummaryRefersToItsOwnEntry_IsShownAsStored', () => {
    // A re-fetch of the same publication: fetch lineage, not a comparison of
    // two publications, and the page says so in its own words.
    entry(CURRENT, null, headerOf(PREVIOUS_CSV));
    const stored = { ...STORED_BEFORE, previousArchiveKey: CURRENT, unchanged: 4, fieldChanged: 0, added: 0, removed: 0 };
    expect(comparisonToShow(archive, CURRENT, stored)).toEqual({ diff: stored, recomputed: false });
  });

  it('Comparison_WhenEitherHeaderIsNotRecorded_IsShownAsStored', () => {
    // An entry kept as a workbook records no raw.csv header. Whether the
    // columns changed is then not known here, and nothing is recomputed.
    entry(PREVIOUS, null, undefined);
    entry(CURRENT, null, headerOf(WITH_A_COLUMN_ADDED));
    expect(comparisonToShow(archive, CURRENT, STORED_BEFORE)).toEqual({ diff: STORED_BEFORE, recomputed: false });
  });

  it('Comparison_WhenItMustBeRecomputedAndARawFileIsMissing_FailsTheBuild', () => {
    entry(PREVIOUS, null, headerOf(PREVIOUS_CSV));
    entry(CURRENT, WITH_A_COLUMN_ADDED, headerOf(WITH_A_COLUMN_ADDED));
    expect(() => comparisonToShow(archive, CURRENT, STORED_BEFORE)).toThrow(/raw\.csv/);
  });
});
