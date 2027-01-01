import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { textCells, workbookOf } from '../testing/workbook-fixture.ts';
import { callsignsOnlyExtract, callsignsOnlyHeader, extractFileNotKept } from './callsigns-only-extract.ts';
import { extractWorkbook, type ExtractedSheet } from './xlsx-extract.ts';

// A file that holds names and home addresses is read where it lies and only its
// callsigns are written down. What matters is what does NOT come out of it, so
// each case puts a word in a column that must not be taken, and looks for it.

const NAME = 'A Person';
const RECORD = { columns: ['Name', 'Prefix', 'Characters'], columnsTaken: ['Prefix', 'Characters'] };
const sheet = (rows: string[][] | null, position = 1): ExtractedSheet => ({ position, title: `Sheet${position}`, rows });
const csvOf = (rows: string[][]): string => callsignsOnlyExtract([sheet([RECORD.columns, ...rows])], RECORD).toString('utf8');

describe('taking only the callsigns from a file we do not keep', { tags: ['unit'] }, () => {
  it('CallsignsOnlyExtract_FromAListOfPeople_WritesEachCallsignAndNothingElse', () => {
    const csv = csvOf([[NAME, 'MM7', 'TEE'], ['', 'M7', 'TEE']]);
    expect(csv).toBe('Prefix + Characters\nM7TEE\nMM7TEE\n');
  });

  it('CallsignsOnlyExtract_WhenTheListIsInOrderOfName_PutsItInOrderOfCallsign', () => {
    // The order of the rows would say whose name comes before whose.
    expect(csvOf([['A', 'M7', 'TEE'], ['B', 'M0', 'TQQ'], ['C', 'M3', 'TQQ']])).toBe('Prefix + Characters\nM0TQQ\nM3TQQ\nM7TEE\n');
  });

  it('CallsignsOnlyExtract_WhenACallsignIsThereTwice_KeepsBoth', () => {
    expect(csvOf([['A', 'M7', 'TEE'], ['B', 'M7', 'TEE']])).toBe('Prefix + Characters\nM7TEE\nM7TEE\n');
  });

  it('CallsignsOnlyExtract_WhenCellsHaveSmallLettersOrSpaces_KeepsThem', () => {
    expect(csvOf([['A', 'm7', 'tee '], ['B', '9AA', '9AAA']])).toBe('Prefix + Characters\n9AA9AAA\nm7tee \n');
  });

  it('CallsignsOnlyExtract_WhenAColumnHasMoved_RefusesWithoutQuotingACell', () => {
    // A column one place out would put a name where a callsign is taken from.
    const moved = [sheet([['Prefix', 'Name', 'Characters'], ['M7', NAME, 'TEE']])];
    expect(() => callsignsOnlyExtract(moved, RECORD)).toThrow(/columns are not the ones/);
    expect(() => callsignsOnlyExtract(moved, RECORD)).not.toThrow(new RegExp(NAME));
  });

  it('CallsignsOnlyExtract_WhenACellCouldNotBePartOfACallsign_RefusesWithoutQuotingIt', () => {
    for (const cell of [NAME, '12 A Street', 'SMITH-JONES', 'LONGNAME']) {
      const rows = [sheet([RECORD.columns, ['', 'M7', cell]])];
      expect(() => callsignsOnlyExtract(rows, RECORD), cell).toThrow(/row 2 .*not the length or shape/);
      expect(() => callsignsOnlyExtract(rows, RECORD), cell).not.toThrow(new RegExp(cell));
    }
  });

  it('CallsignsOnlyExtract_WhenThereIsASecondSheet_Refuses', () => {
    expect(() => callsignsOnlyExtract([sheet([RECORD.columns]), sheet([['More']], 2)], RECORD)).toThrow(/one sheet/);
    expect(callsignsOnlyExtract([sheet([RECORD.columns, ['', 'M7', 'TEE']]), sheet(null, 2)], RECORD).toString()).toContain('M7TEE');
  });

  it('CallsignsOnlyExtract_WhenTheRecordTakesAColumnTheFileDoesNotHave_Refuses', () => {
    expect(() => callsignsOnlyExtract([sheet([RECORD.columns])], { ...RECORD, columnsTaken: ['Callsign'] })).toThrow(/"Callsign"/);
    expect(() => callsignsOnlyExtract([sheet([RECORD.columns])], { ...RECORD, columnsTaken: [] })).toThrow(/no column/);
  });

  it('CallsignsOnlyHeader_ForTheColumnsTaken_NamesThem', () => {
    expect(callsignsOnlyHeader(['Prefix', 'Call-Sign Characters'])).toBe('Prefix + Call-Sign Characters');
  });
});

describe('finding which file it is', { tags: ['unit'] }, () => {
  const metaFor = (bytes: Buffer) => ({
    filesNotKept: { 'a list.xlsx': { ...RECORD, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), reason: 'it holds names' } },
  });
  const workbook = workbookOf([{ name: 'People', cells: textCells([RECORD.columns, [NAME, 'M7', 'TEE']]) }]);

  it('ExtractFileNotKept_ForTheFileOnRecord_GivesItsCallsigns', () => {
    const { name, outputName, csv } = extractFileNotKept(workbook, metaFor(workbook));
    expect([name, outputName, csv.toString('utf8')]).toEqual(['a list.xlsx', 'raw-extract-sheet-1-people.csv', 'Prefix + Characters\nM7TEE\n']);
  });

  it('ExtractFileNotKept_ForAnyOtherFile_Refuses', () => {
    const edited = workbookOf([{ name: 'People', cells: textCells([RECORD.columns, [NAME, 'M7', 'TQQ']]) }]);
    expect(() => extractFileNotKept(edited, metaFor(workbook))).toThrow(/is not a file this entry records/);
    expect(() => extractFileNotKept(workbook, {})).toThrow(/is not a file this entry records/);
  });

  it('ExtractFileNotKept_WhenTheReaderStopsAtACell_DoesNotQuoteIt', () => {
    // The workbook reader says what it could not read, which here is a person's.
    const unreadable = workbookOf([{ name: 'People', cells: '<row r="1"><c r="A1"><v>A Person</v></c></row>' }]);
    expect(() => extractWorkbook(unreadable)).toThrow(/A Person/);
    expect(() => extractFileNotKept(unreadable, metaFor(unreadable))).toThrow(/could not be read/);
    expect(() => extractFileNotKept(unreadable, metaFor(unreadable))).not.toThrow(/A Person/);
  });
});
