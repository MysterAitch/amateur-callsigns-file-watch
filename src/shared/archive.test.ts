import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  parseOfcomHumanDate,
  extractOfcomDateFromCommitMessage,
  archiveKeyForDate,
  buildDiffSummary,
  listArchiveKeys,
  parseSourceFileName,
  writeLatestPointers,
} from './archive.ts';

describe('parseSourceFileName', { tags: ['unit'] }, () => {
  const file = { bytes: 1, sha256: 'x', format: 'csv' as const };
  const sheet = { ...file, role: 'extract' as const };

  it('ParseSource_WhenTheListIsACsvOrAWorkbookOfOneSheet_IsThatFile', () => {
    expect(parseSourceFileName({ files: { 'raw.csv': file } })).toBe('raw.csv');
    expect(parseSourceFileName({ files: { 'raw.xlsx': file, 'raw-extract-sheet-1-a.csv': sheet } })).toBe('raw-extract-sheet-1-a.csv');
  });

  it('ParseSource_WhenAWorkbookHasTwoSheets_IsRefusedRatherThanTheFirstTaken', () => {
    const files = { 'raw.xlsx': file, 'raw-extract-sheet-1-notes.csv': sheet, 'raw-extract-sheet-2-callsigns.csv': sheet };
    expect(() => parseSourceFileName({ files })).toThrow(/raw-extract-sheet-1-notes\.csv.*raw-extract-sheet-2-callsigns\.csv/);
  });
});

describe('listArchiveKeys', { tags: ['unit'] }, () => {
  let tmpRoot: string | undefined;
  const originalCwd = process.cwd();

  afterEach(() => {
    process.chdir(originalCwd);
    if (tmpRoot) fs.rmSync(tmpRoot, { recursive: true, force: true });
    tmpRoot = undefined;
  });

  it('ListArchiveKeys_WhenNonDateDirectoriesPresent_OnlyDateShapedKeysReturned', () => {
    // ADR 0004: the open-data lane's keys are publication dates. The FOI
    // lane lives at archive/foi/ - it must never surface as a key, or it
    // would hijack newest-entry logic (latest pointers, sweep coverage).
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'callsigns-keys-'));
    process.chdir(tmpRoot);
    for (const dir of ['archive/2022-05-30', 'archive/2026-06-23', 'archive/foi', 'archive/foi/wdtk-596532--issued-and-available', 'archive/notes']) {
      fs.mkdirSync(dir, { recursive: true });
    }

    expect(listArchiveKeys()).toEqual(['2022-05-30', '2026-06-23']);
  });

  it('ListArchiveKeys_WhenDateKeyCarriesContentHashSuffix_StillIncluded', () => {
    // The archive contract allows content-hash suffixes on same-date
    // collisions (e.g. 2025-06-04--0a1b2c) - those are date-shaped keys.
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'callsigns-keys-'));
    process.chdir(tmpRoot);
    fs.mkdirSync('archive/2025-06-04--0a1b2c', { recursive: true });

    expect(listArchiveKeys()).toEqual(['2025-06-04--0a1b2c']);
  });
});

describe('writeLatestPointers', { tags: ['unit'] }, () => {
  let tmpRoot: string | undefined;
  const originalCwd = process.cwd();

  afterEach(() => {
    process.chdir(originalCwd);
    if (tmpRoot) fs.rmSync(tmpRoot, { recursive: true, force: true });
    tmpRoot = undefined;
  });

  it('WriteLatestPointers_WhenGivenCallerPointerTargets_WritesToThoseLocations', async () => {
    // The pointer filenames are the source family's own, passed in rather than
    // read from a shared global: the helper must honour whatever the caller
    // supplies, so a source picking its own pointer names lands its files there.
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'callsigns-pointers-'));
    process.chdir(tmpRoot);
    const key = '2026-01-01';
    const entryDir = path.join('archive', key);
    fs.mkdirSync(entryDir, { recursive: true });
    fs.writeFileSync(path.join(entryDir, 'raw.csv'), 'CALL,STATUS\nM7TEE,Live\n');
    fs.writeFileSync(path.join(entryDir, 'meta.json'), JSON.stringify({ schemaVersion: 1, sourceKey: 'demo', files: {} }));

    await writeLatestPointers(key, { latestRawCsv: 'chosen-latest.csv', latestMeta: 'chosen-meta.json' });

    expect(fs.readFileSync('chosen-latest.csv', 'utf8')).toBe('CALL,STATUS\nM7TEE,Live\n');
    expect(JSON.parse(fs.readFileSync('chosen-meta.json', 'utf8'))).toMatchObject({ sourceKey: 'demo' });
  });

  it('WriteLatestPointers_WhenArchiveEntryHasNoMeta_ThrowsAndWritesNothing', async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'callsigns-pointers-'));
    process.chdir(tmpRoot);
    const key = '2026-01-01';
    fs.mkdirSync(path.join('archive', key), { recursive: true });

    await expect(writeLatestPointers(key, { latestRawCsv: 'chosen-latest.csv', latestMeta: 'chosen-meta.json' }))
      .rejects.toThrow(/no meta\.json/);
    expect(fs.existsSync('chosen-latest.csv')).toBe(false);
  });
});

describe('parseOfcomHumanDate', { tags: ['unit'] }, () => {
  it('ParseOfcomHumanDate_WhenGivenTypicalOfcomDate_ReturnsIsoDate', () => {
    expect(parseOfcomHumanDate('23 June 2026')).toBe('2026-06-23');
  });

  it('ParseOfcomHumanDate_WhenGivenSingleDigitDay_ReturnsZeroPaddedIsoDate', () => {
    expect(parseOfcomHumanDate('4 June 2025')).toBe('2025-06-04');
  });

  it('ParseOfcomHumanDate_WhenGivenAnyMonthName_ParsesCorrectly', () => {
    expect(parseOfcomHumanDate('1 January 2020')).toBe('2020-01-01');
    expect(parseOfcomHumanDate('31 December 2025')).toBe('2025-12-31');
  });

  it('ParseOfcomHumanDate_WhenGivenMixedCaseMonth_ParsesCorrectly', () => {
    expect(parseOfcomHumanDate('15 MARCH 2024')).toBe('2024-03-15');
    expect(parseOfcomHumanDate('15 march 2024')).toBe('2024-03-15');
  });

  it('ParseOfcomHumanDate_WhenGivenEmptyOrUndefined_ReturnsUndefined', () => {
    expect(parseOfcomHumanDate(undefined)).toBeUndefined();
    expect(parseOfcomHumanDate(null)).toBeUndefined();
    expect(parseOfcomHumanDate('')).toBeUndefined();
  });

  it('ParseOfcomHumanDate_WhenGivenUnrecognisedFormat_ReturnsUndefined', () => {
    // We refuse to guess - unparseable input is honestly returned as unknown.
    expect(parseOfcomHumanDate('June 23, 2026')).toBeUndefined();
    expect(parseOfcomHumanDate('23/06/2026')).toBeUndefined();
    expect(parseOfcomHumanDate('2026-06-23')).toBeUndefined();
  });

  it('ParseOfcomHumanDate_WhenGivenInvalidMonthName_ReturnsUndefined', () => {
    expect(parseOfcomHumanDate('23 Junuary 2026')).toBeUndefined();
  });

  it('ParseOfcomHumanDate_WhenGivenOutOfRangeDay_ReturnsUndefined', () => {
    expect(parseOfcomHumanDate('0 June 2026')).toBeUndefined();
    expect(parseOfcomHumanDate('32 June 2026')).toBeUndefined();
  });

  it('ParseOfcomHumanDate_WhenGivenSurroundingWhitespace_StillParses', () => {
    expect(parseOfcomHumanDate('  23 June 2026  ')).toBe('2026-06-23');
  });
});

describe('extractOfcomDateFromCommitMessage', { tags: ['unit'] }, () => {
  it('ExtractOfcomDate_WhenCommitMessageMatchesLiveCommitFormat_ReturnsIsoDate', () => {
    const msg = 'Update amateur callsigns CSV (Ofcom updated: 23 June 2026), size: 11.27MB';
    expect(extractOfcomDateFromCommitMessage(msg)).toBe('2026-06-23');
  });

  it('ExtractOfcomDate_WhenCommitMessageHasNoDateMarker_ReturnsUndefined', () => {
    expect(extractOfcomDateFromCommitMessage('Update amateur callsigns CSV file')).toBeUndefined();
  });

  it('ExtractOfcomDate_WhenCommitMessageIsEmpty_ReturnsUndefined', () => {
    expect(extractOfcomDateFromCommitMessage('')).toBeUndefined();
  });

  it('ExtractOfcomDate_WhenMarkerPresentButDateIsUnparseable_ReturnsUndefined', () => {
    const msg = 'Update amateur callsigns CSV (Ofcom updated: gibberish), size: whatever';
    expect(extractOfcomDateFromCommitMessage(msg)).toBeUndefined();
  });
});

describe('archiveKeyForDate', { tags: ['unit'] }, () => {
  it('ArchiveKey_WhenOfcomDateKnown_PrefersOfcomDate', () => {
    expect(archiveKeyForDate('2026-06-23', '2026-07-04')).toBe('2026-06-23');
  });

  it('ArchiveKey_WhenOfcomDateUndefined_FallsBackToProvidedDate', () => {
    expect(archiveKeyForDate(undefined, '2026-07-04')).toBe('2026-07-04');
  });

  it('ArchiveKey_WhenOfcomDateEmptyString_FallsBackToProvidedDate', () => {
    // Empty string is treated as "no Ofcom date" - avoids "" as a directory name.
    expect(archiveKeyForDate('', '2026-07-04')).toBe('2026-07-04');
    expect(archiveKeyForDate('   ', '2026-07-04')).toBe('2026-07-04');
  });
});

// Stands in for a source family's callsign-column lookup: the comparison is
// handed one rather than knowing any publisher's header names. It matches
// through a leading byte-order mark and returns the header as the file has it.
const BOM = '\uFEFF';
const CALLSIGN_NAMES = new Set(['Callsign', 'Value__c']);
const byName = { callsignColumnFor: (headers: readonly string[]): string | undefined => headers.find(h => CALLSIGN_NAMES.has(h.replace(BOM, ''))) };

describe('buildDiffSummary', { tags: ['unit'] }, () => {
  const currentRecords = [
    { Callsign: 'M0AAA', Product: 'A', Status: 'Active' },
    { Callsign: 'M0BBB', Product: 'A', Status: 'Active' },
    { Callsign: 'M0CCC', Product: 'A', Status: 'Active' },
  ];

  it('BuildDiff_WhenNoPreviousArchiveExists_ReturnsCountOnlySummary', () => {
    const diff = buildDiffSummary(currentRecords, null, undefined, byName);
    expect(diff.currentRecordCount).toBe(3);
    expect(diff.previousRecordCount).toBeUndefined();
    expect(diff.added).toBeUndefined();
    expect(diff.removed).toBeUndefined();
    expect(diff.previousArchiveKey).toBeUndefined();
  });

  it('BuildDiff_WhenIdenticalRecords_ReportsAllUnchanged', () => {
    const diff = buildDiffSummary(currentRecords, currentRecords, '2025-01-01', byName);
    expect(diff.unchanged).toBe(3);
    expect(diff.fieldChanged).toBe(0);
    expect(diff.added).toBe(0);
    expect(diff.removed).toBe(0);
    expect(diff.previousArchiveKey).toBe('2025-01-01');
  });

  it('BuildDiff_WhenRecordFieldsChanged_ReportsFieldChangedCount', () => {
    const previous = [
      { Callsign: 'M0AAA', Product: 'A', Status: 'Active' },
      { Callsign: 'M0BBB', Product: 'A', Status: 'Suspended' }, // status differs
      { Callsign: 'M0CCC', Product: 'A', Status: 'Active' },
    ];
    const diff = buildDiffSummary(currentRecords, previous, 'prev', byName);
    expect(diff.unchanged).toBe(2);
    expect(diff.fieldChanged).toBe(1);
    expect(diff.added).toBe(0);
    expect(diff.removed).toBe(0);
  });

  it('BuildDiff_WhenNewCallsignsAppear_ReportsAddedCountAndSamples', () => {
    const previous = [
      { Callsign: 'M0AAA', Product: 'A', Status: 'Active' },
    ];
    const diff = buildDiffSummary(currentRecords, previous, 'prev', byName);
    expect(diff.added).toBe(2);
    expect(diff.removed).toBe(0);
    expect(diff.sampleAdded).toEqual(['M0BBB', 'M0CCC']);
  });

  it('BuildDiff_WhenCallsignsRemoved_ReportsRemovedCountAndSamples', () => {
    const previous = [
      { Callsign: 'M0AAA', Product: 'A', Status: 'Active' },
      { Callsign: 'M0BBB', Product: 'A', Status: 'Active' },
      { Callsign: 'M0CCC', Product: 'A', Status: 'Active' },
      { Callsign: 'M0DDD', Product: 'A', Status: 'Active' }, // gone
      { Callsign: 'M0EEE', Product: 'A', Status: 'Active' }, // gone
    ];
    const diff = buildDiffSummary(currentRecords, previous, 'prev', byName);
    expect(diff.added).toBe(0);
    expect(diff.removed).toBe(2);
    expect(diff.sampleRemoved).toEqual(['M0DDD', 'M0EEE']);
  });

  it('BuildDiff_WhenSampleCountExceedsCap_TruncatesSampleArray', () => {
    const previous = [{ Callsign: 'M0AAA', Product: 'A', Status: 'Active' }];
    const manyAdded = [
      { Callsign: 'A', Product: 'X', Status: 'Y' },
      { Callsign: 'B', Product: 'X', Status: 'Y' },
      { Callsign: 'C', Product: 'X', Status: 'Y' },
      { Callsign: 'D', Product: 'X', Status: 'Y' },
      { Callsign: 'E', Product: 'X', Status: 'Y' },
      { Callsign: 'F', Product: 'X', Status: 'Y' },
      { Callsign: 'G', Product: 'X', Status: 'Y' },
    ];
    const diff = buildDiffSummary(manyAdded, previous, 'prev', { ...byName, sampleSize: 3 });
    expect(diff.added).toBe(7); // total count is accurate
    expect(diff.sampleAdded).toHaveLength(3); // samples are capped
  });

  it('BuildDiff_WhenRowsAreReorderedButOtherwiseIdentical_ReportsAllUnchanged', () => {
    // Ofcom's row order is not stable across publications. The semantic diff
    // must NOT report churn just because rows moved.
    const reordered = [
      { Callsign: 'M0CCC', Product: 'A', Status: 'Active' },
      { Callsign: 'M0AAA', Product: 'A', Status: 'Active' },
      { Callsign: 'M0BBB', Product: 'A', Status: 'Active' },
    ];
    const diff = buildDiffSummary(reordered, currentRecords, 'prev', byName);
    expect(diff.unchanged).toBe(3);
    expect(diff.added).toBe(0);
    expect(diff.removed).toBe(0);
    expect(diff.fieldChanged).toBe(0);
  });
});

// Each scenario is a constructed pair of publications whose answer was decided
// before the input was written, and is recorded beside it. A callsign present in
// both publications falls into exactly one of three counts:
//   unchanged            - same columns, same values
//   columnSetChangedOnly - the publications' columns differ, and every value
//                          in the columns both have is the same
//   fieldChanged         - a value differs in a column both have
describe('publication comparison when the columns differ', { tags: ['unit'] }, () => {
  const matched = (diff: ReturnType<typeof buildDiffSummary>): number =>
    (diff.unchanged ?? 0) + (diff.columnSetChangedOnly ?? 0) + (diff.fieldChanged ?? 0);

  it('PublicationComparison_WhenColumnsAreReordered_EveryRecordIsUnchanged', () => {
    // Known answer: the same three records, so 3 unchanged and nothing else.
    // Matching on the first column reported 0 unchanged, 2 added, and 3 removed
    // here, taking the licence class for the callsign.
    const previous = [
      { Callsign: 'G0AAA', Product: 'Full', Status: 'Allocated' },
      { Callsign: 'G0BBB', Product: 'Full', Status: 'Allocated' },
      { Callsign: 'G0CCC', Product: 'Club', Status: 'Allocated' },
    ];
    const current = previous.map(r => ({ Product: r.Product, Callsign: r.Callsign, Status: r.Status }));
    const diff = buildDiffSummary(current, previous, 'prev', byName);
    expect(diff).toMatchObject({ unchanged: 3, columnSetChangedOnly: 0, fieldChanged: 0, added: 0, removed: 0, columnsAdded: [], columnsRemoved: [] });
    expect(diff.sampleAdded).toBeUndefined();
    expect(diff.sampleRemoved).toBeUndefined();
  });

  it('PublicationComparison_WhenAColumnIsAdded_SeparatesRecordsThatOnlyGainedItFromThoseWhoseValuesChanged', () => {
    // Known answer, of the four callsigns in both: G0AAA and G0BBB carry the
    // same values and only gain the column (G0BBB with nothing in it - the
    // column still exists for that record), G0CCC changes status, and G0DDD
    // changes licence class. G0EEE is new; G0FFF is gone.
    const previous = [
      { Callsign: 'G0AAA', Product: 'Full', Status: 'Allocated' },
      { Callsign: 'G0BBB', Product: 'Full', Status: 'Available' },
      { Callsign: 'G0CCC', Product: 'Full', Status: 'Allocated' },
      { Callsign: 'G0DDD', Product: 'Foundation', Status: 'Allocated' },
      { Callsign: 'G0FFF', Product: 'Full', Status: 'Allocated' },
    ];
    const current = [
      { Callsign: 'G0AAA', Product: 'Full', Status: 'Allocated', Issued: '01/02/2020' },
      { Callsign: 'G0BBB', Product: 'Full', Status: 'Available', Issued: '' },
      { Callsign: 'G0CCC', Product: 'Full', Status: 'Revoked', Issued: '03/04/2021' },
      { Callsign: 'G0DDD', Product: 'Full', Status: 'Allocated', Issued: '05/06/2022' },
      { Callsign: 'G0EEE', Product: 'Full', Status: 'Allocated', Issued: '07/08/2023' },
    ];
    const diff = buildDiffSummary(current, previous, 'prev', byName);
    expect(diff).toMatchObject({
      unchanged: 0, columnSetChangedOnly: 2, fieldChanged: 2, added: 1, removed: 1,
      columnsAdded: ['Issued'], columnsRemoved: [],
      sampleAdded: ['G0EEE'], sampleRemoved: ['G0FFF'],
    });
    expect(matched(diff)).toBe(4);
  });

  it('PublicationComparison_WhenAColumnIsRemoved_SeparatesRecordsThatOnlyLostItFromThoseWhoseValuesChanged', () => {
    // Known answer: G0AAA only loses the column; G0BBB also changes status.
    const previous = [
      { Callsign: 'G0AAA', Product: 'Full', Status: 'Allocated', Type: 'Amateur' },
      { Callsign: 'G0BBB', Product: 'Full', Status: 'Allocated', Type: 'Amateur' },
    ];
    const current = [
      { Callsign: 'G0AAA', Product: 'Full', Status: 'Allocated' },
      { Callsign: 'G0BBB', Product: 'Full', Status: 'Revoked' },
    ];
    const diff = buildDiffSummary(current, previous, 'prev', byName);
    expect(diff).toMatchObject({ unchanged: 0, columnSetChangedOnly: 1, fieldChanged: 1, added: 0, removed: 0, columnsAdded: [], columnsRemoved: ['Type'] });
    expect(matched(diff)).toBe(2);
  });

  it('PublicationComparison_WhenAColumnIsRenamed_ReportsOneRemovedAndOneAddedAndDoesNotCompareAcrossTheRename', () => {
    // A rename is reported as what the files show: one name gone, one arrived.
    // Nothing is inferred from the values, so G0BBB's status change under the
    // renamed column is NOT seen as a value change - that is the stated limit.
    // Known answer: G0AAA and G0BBB differ only by the column set; G0CCC
    // changes licence class, a column both have.
    const previous = [
      { Callsign: 'G0AAA', Product: 'Full', Status__c: 'Allocated' },
      { Callsign: 'G0BBB', Product: 'Full', Status__c: 'Allocated' },
      { Callsign: 'G0CCC', Product: 'Foundation', Status__c: 'Allocated' },
    ];
    const current = [
      { Callsign: 'G0AAA', Product: 'Full', Status: 'Allocated' },
      { Callsign: 'G0BBB', Product: 'Full', Status: 'Revoked' },
      { Callsign: 'G0CCC', Product: 'Full', Status: 'Allocated' },
    ];
    const diff = buildDiffSummary(current, previous, 'prev', byName);
    expect(diff).toMatchObject({ unchanged: 0, columnSetChangedOnly: 2, fieldChanged: 1, added: 0, removed: 0, columnsAdded: ['Status'], columnsRemoved: ['Status__c'] });
  });

  it('PublicationComparison_WhenTheCallsignColumnIsRenamed_StillMatchesRecordsAndReportsTheRename', () => {
    // The callsign column is found in each publication separately, so records
    // still pair up. Known answer: both callsigns matched, none added or removed.
    const previous = [
      { Value__c: 'G0AAA', Product: 'Full' },
      { Value__c: 'G0BBB', Product: 'Full' },
    ];
    const current = [
      { Callsign: 'G0AAA', Product: 'Full' },
      { Callsign: 'G0BBB', Product: 'Foundation' },
    ];
    const diff = buildDiffSummary(current, previous, 'prev', byName);
    expect(diff).toMatchObject({ unchanged: 0, columnSetChangedOnly: 1, fieldChanged: 1, added: 0, removed: 0, columnsAdded: ['Callsign'], columnsRemoved: ['Value__c'] });
  });

  it('PublicationComparison_WhenOnlyOneFileCarriesAByteOrderMark_DoesNotReadItAsAColumnChange', () => {
    // A parse that keeps the byte-order mark puts it on the first header. The
    // real pair this guards: one publication's first header carried the mark
    // and the next one's did not. Known answer: 2 unchanged, no column change.
    const previous = [
      { [`${BOM}Callsign`]: 'G0AAA', Product: 'Full' },
      { [`${BOM}Callsign`]: 'G0BBB', Product: 'Full' },
    ];
    const current = [
      { Callsign: 'G0AAA', Product: 'Full' },
      { Callsign: 'G0BBB', Product: 'Full' },
    ];
    const diff = buildDiffSummary(current, previous, 'prev', byName);
    expect(diff).toMatchObject({ unchanged: 2, columnSetChangedOnly: 0, fieldChanged: 0, added: 0, removed: 0, columnsAdded: [], columnsRemoved: [] });
  });

  it('PublicationComparison_WhenTheMarkedFirstColumnIsNotTheCallsign_StillComparesItsValues', () => {
    // The mark lands on whichever column comes first. Known answer: the marked
    // column is the same column as the unmarked one, and G0BBB's value in it
    // changed.
    const previous = [
      { [`${BOM}Product`]: 'Full', Callsign: 'G0AAA' },
      { [`${BOM}Product`]: 'Full', Callsign: 'G0BBB' },
    ];
    const current = [
      { Callsign: 'G0AAA', Product: 'Full' },
      { Callsign: 'G0BBB', Product: 'Foundation' },
    ];
    const diff = buildDiffSummary(current, previous, 'prev', byName);
    expect(diff).toMatchObject({ unchanged: 1, columnSetChangedOnly: 0, fieldChanged: 1, added: 0, removed: 0, columnsAdded: [], columnsRemoved: [] });
  });

  it('PublicationComparison_WhenAValueDiffersOnlyInCaseOrSpacing_CountsItAsChanged', () => {
    // Values are compared as published. Known answer: both differ.
    const previous = [
      { Callsign: 'G0AAA', Product: 'Full' },
      { Callsign: 'G0BBB', Product: 'Full' },
    ];
    const current = [
      { Callsign: 'G0AAA', Product: 'full' },
      { Callsign: 'G0BBB', Product: 'Full ' },
    ];
    const diff = buildDiffSummary(current, previous, 'prev', byName);
    expect(diff).toMatchObject({ unchanged: 0, columnSetChangedOnly: 0, fieldChanged: 2 });
  });

  it('PublicationComparison_WhenACallsignIsListedMoreThanOnce_ComparesAllOfItsRowsAndCountsTheCallsignOnce', () => {
    // One archived publication lists 213 callsigns twice. Counts are of
    // callsigns, so they sum to the distinct callsigns, not to the rows.
    // Known answer:
    //   G0AAA - the same two rows in the other order            -> unchanged
    //   G0BBB - two rows before, one of them now                -> changed
    //   G0CCC - listed once before, twice now with a second row -> changed
    //   G0DDD - one row, the same                                -> unchanged
    // Keeping only the last row seen per callsign would call G0BBB unchanged.
    const previous = [
      { Callsign: 'G0AAA', Product: 'Full', Status: 'Allocated' },
      { Callsign: 'G0AAA', Product: 'Club', Status: 'Allocated' },
      { Callsign: 'G0BBB', Product: 'Foundation', Status: 'Revoked' },
      { Callsign: 'G0BBB', Product: 'Full', Status: 'Allocated' },
      { Callsign: 'G0CCC', Product: 'Full', Status: 'Allocated' },
      { Callsign: 'G0DDD', Product: 'Full', Status: 'Allocated' },
    ];
    const current = [
      { Callsign: 'G0AAA', Product: 'Club', Status: 'Allocated' },
      { Callsign: 'G0AAA', Product: 'Full', Status: 'Allocated' },
      { Callsign: 'G0BBB', Product: 'Full', Status: 'Allocated' },
      { Callsign: 'G0CCC', Product: 'Full', Status: 'Allocated' },
      { Callsign: 'G0CCC', Product: 'Club', Status: 'Allocated' },
      { Callsign: 'G0DDD', Product: 'Full', Status: 'Allocated' },
    ];
    const diff = buildDiffSummary(current, previous, 'prev', byName);
    expect(diff).toMatchObject({
      currentRecordCount: 6, previousRecordCount: 6,
      unchanged: 2, columnSetChangedOnly: 0, fieldChanged: 2, added: 0, removed: 0,
    });
    expect(matched(diff)).toBe(4);
  });

  it('PublicationComparison_WhenThePreviousPublicationIsEmpty_CountsEveryCallsignAsAddedAndClaimsNothingAboutColumns', () => {
    // A publication with no records shows no header, so its columns are not
    // known: nothing is said to have been added or removed.
    const current = [
      { Callsign: 'G0AAA', Product: 'Full' },
      { Callsign: 'G0BBB', Product: 'Full' },
    ];
    const diff = buildDiffSummary(current, [], 'prev', byName);
    expect(diff).toMatchObject({ currentRecordCount: 2, previousRecordCount: 0, unchanged: 0, columnSetChangedOnly: 0, fieldChanged: 0, added: 2, removed: 0 });
    expect(diff.columnsAdded).toBeUndefined();
    expect(diff.columnsRemoved).toBeUndefined();
  });

  it('PublicationComparison_WhenTheCurrentPublicationIsEmpty_CountsEveryCallsignAsRemoved', () => {
    const previous = [
      { Callsign: 'G0AAA', Product: 'Full' },
      { Callsign: 'G0BBB', Product: 'Full' },
    ];
    const diff = buildDiffSummary([], previous, 'prev', byName);
    expect(diff).toMatchObject({ currentRecordCount: 0, previousRecordCount: 2, unchanged: 0, columnSetChangedOnly: 0, fieldChanged: 0, added: 0, removed: 2 });
    expect(diff.columnsAdded).toBeUndefined();
  });

  it('PublicationComparison_WhenBothPublicationsAreEmpty_ReportsNothingChanged', () => {
    const diff = buildDiffSummary([], [], 'prev', byName);
    expect(diff).toMatchObject({ currentRecordCount: 0, previousRecordCount: 0, unchanged: 0, columnSetChangedOnly: 0, fieldChanged: 0, added: 0, removed: 0 });
  });

  it('PublicationComparison_WhenTheCurrentPublicationHasNoRecognisedCallsignColumn_RefusesRatherThanMatchingOnTheFirstColumn', () => {
    // The first column holds the callsigns here, under a name nobody has
    // recognised: matching on position would look right until it did not.
    const previous = [{ Callsign: 'G0AAA', Product: 'Full' }];
    const current = [{ SomethingNew: 'G0AAA', Product: 'Full' }];
    expect(() => buildDiffSummary(current, previous, 'prev', byName))
      .toThrow(/no recognised callsign column in the current publication.*SomethingNew, Product/s);
  });

  it('PublicationComparison_WhenThePreviousPublicationHasNoRecognisedCallsignColumn_RefusesAndNamesIt', () => {
    const previous = [{ SomethingOld: 'G0AAA', Product: 'Full' }];
    const current = [{ Callsign: 'G0AAA', Product: 'Full' }];
    expect(() => buildDiffSummary(current, previous, '2020-01-01', byName))
      .toThrow(/no recognised callsign column in the previous publication \(2020-01-01\).*SomethingOld, Product/s);
  });

  it('PublicationComparison_WhenThereIsNoPreviousPublication_DoesNotNeedACallsignColumn', () => {
    // Nothing is matched, so nothing can be mismatched: a first publication
    // under an unrecognised header still gets its record count.
    const diff = buildDiffSummary([{ SomethingNew: 'G0AAA' }], null, undefined, byName);
    expect(diff).toEqual({ currentRecordCount: 1 });
  });
});
