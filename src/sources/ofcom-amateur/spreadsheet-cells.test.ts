import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { inferredFrom, spreadsheetCellReader, spreadsheetCellRows } from './spreadsheet-cells.ts';
import { loadReferenceData, parseCallsign } from './components.ts';
import { defaultFoiDir } from '../../shared/foi-archive.ts';
import { DIRS } from '../../shared/constants.ts';
import { codepointCompare } from '../../shared/normalise.ts';
import { parseCsvCached } from '../../shared/parse-cache.ts';

// Entries a spreadsheet damaged, and the reviewed table that says which
// callsign each was. Test names follow Subject_Scenario_Outcome.

const HEADER = 'entry,file,as_read,callsign,basis,compared_with,reason';
const dirs: string[] = [];

function table(...rows: string[]): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spreadsheet-cells-'));
  dirs.push(dir);
  const file = path.join(dir, 'spreadsheet-cells.csv');
  fs.writeFileSync(file, `${[HEADER, ...rows].join('\n')}\n`);
  return file;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('Entries a spreadsheet turned into something else', { tags: ['unit'] }, () => {
  const JOINED = 'release-a,normalised--sheet-1-list.csv,2023-04-20,20APR,suffix-column,,';
  const NOT_JOINED = 'release-a,normalised--sheet-1-list.csv,2020-02-20,,not-joined,,Two callsigns fit.';

  it('DateCell_WithAReviewedRow_IsReadAsThatCallsignInThatFileOnly', () => {
    const read = spreadsheetCellReader(spreadsheetCellRows(table(JOINED)));
    expect(read('release-a', 'normalised--sheet-1-list.csv', '2023-04-20')).toEqual({ callsign: '20APR' });
    // Another file's cell with the same date is another cell, with its own evidence.
    expect(() => read('release-b', 'normalised--sheet-1-list.csv', '2023-04-20')).toThrow(/release-b.*2023-04-20/);
  });

  it('DateCell_ReadThroughTheRawExtractOfTheSameSheet_IsTheSameCell', () => {
    // The dates are built from the raw extract and the records from the normalised file.
    const read = spreadsheetCellReader(spreadsheetCellRows(table(JOINED)));
    expect(read('release-a', 'raw-extract-sheet-1-list.csv', '2023-04-20')).toEqual({ callsign: '20APR' });
  });

  it('DateCell_InOpenData_IsFoundWhateverTheBuilderCallsItsOneFile', () => {
    // The records builder gives no file for open data, and the dates builder
    // the raw one. A row must be able to answer both, or the build could not
    // be mended by adding one.
    const read = spreadsheetCellReader(spreadsheetCellRows(table('2027-01-26,normalised.csv,2027-04-20,20APR,suffix-column,,')));
    for (const file of [null, 'raw.csv', 'raw-extract.csv']) expect(read('2027-01-26', file, '2027-04-20')).toEqual({ callsign: '20APR' });
  });

  it('DateCell_ReviewedAndLeftAlone_GivesTheReasonAndNoCallsign', () => {
    const read = spreadsheetCellReader(spreadsheetCellRows(table(NOT_JOINED)));
    expect(read('release-a', 'normalised--sheet-1-list.csv', '2020-02-20')).toEqual({ reason: 'Two callsigns fit.' });
  });

  it('DamagedCell_NobodyHasReviewed_StopsTheBuildNamingIt', () => {
    const read = spreadsheetCellReader([]);
    expect(() => read('release-a', 'f.csv', '2024-06-20')).toThrow(/release-a\/f\.csv.*2024-06-20/);
    expect(() => read('release-a', 'f.csv', '#REF!')).toThrow(/#REF!/);
  });

  it('OrdinaryEntry_AndADayAndMonthInText_NeedNoRow', () => {
    // 20-Apr tidies to 20APR by the ordinary cleaning rule. A row for each
    // would have every monthly file wait on fifteen of them.
    const read = spreadsheetCellReader([]);
    expect(read('release-a', 'f.csv', 'M7TEE')).toBeNull();
    expect(read('release-a', 'f.csv', '20-Apr')).toBeNull();
    expect(read('2023-02-20', null, 'M7TEE')).toBeNull();
  });

  it('InferredMark_ForEitherFormOfDate_ShowsWhatWasReadAndForACallsignNothing', () => {
    expect(inferredFrom('20APR', '20-Apr')).toBe('20-Apr');
    expect(inferredFrom('20APR', '2023-04-20')).toBe('2023-04-20');
    expect(inferredFrom('20APR', '20APR')).toBeNull();
    expect(inferredFrom('M7TEE', 'm7 tee')).toBeNull();
    // Under its own digits the date is what the entry says, not a reading of it.
    expect(inferredFrom('20230420', '2023-04-20')).toBeNull();
  });

  it.each([
    ['a callsign the date does not name', 'a,normalised--f.csv,2023-04-20,20MAY,suffix-column,,', /20MAY/],
    ['a basis with no meaning here', 'a,normalised--f.csv,2023-04-20,20APR,looks-right,,', /looks-right/],
    ['a comparison naming no file', 'a,normalised--f.csv,2023-04-20,20APR,same-row-elsewhere,,', /compared_with/],
    ['a place in order that also names a file', 'a,normalised--f.csv,2023-04-20,20APR,place-in-order,2023-02-20,', /compared_with/],
    ['a cell left alone with no reason', 'a,normalised--f.csv,2023-04-20,,not-joined,,', /reason/],
    ['a cell left alone that also names a callsign', 'a,normalised--f.csv,2023-04-20,20APR,not-joined,,Why.', /not-joined/],
    ['an error code read as a callsign', 'a,normalised--f.csv,#REF!,20APR,suffix-column,,', /#REF!/],
    ['an entry that is not damaged', 'a,normalised--f.csv,M7TEE,M7TEE,suffix-column,,', /M7TEE/],
  ])('Table_With_%s_IsRefused', (_what, row, message) => {
    expect(() => spreadsheetCellRows(table(row))).toThrow(message);
  });

  it('Table_ListingOneCellTwice_IsRefused', () => {
    expect(() => spreadsheetCellRows(table(JOINED, JOINED))).toThrow(/twice/);
  });
});

describe('The table of damaged entries against the files', { tags: ['data-validity'] }, () => {
  const rows = spreadsheetCellRows();
  const foi = defaultFoiDir();
  const cellsOf = (row: { entry: string; file: string }) =>
    parseCsvCached(path.join(foi, row.entry, row.file), { columns: true, skip_empty_lines: true });

  it('Table_AsHeld_HasFiftyEightJoinedAndTwoLeftAlone', () => {
    expect(rows.filter((row) => row.callsign !== '')).toHaveLength(58);
    expect(rows.filter((row) => row.callsign === '').map((row) => row.asRead).sort()).toEqual(['#REF!', '2020-02-20']);
  });

  it('Table_EveryRow_NamesACellTheFileHas', () => {
    for (const row of rows) {
      const held = cellsOf(row).filter((cell) => cell.callsign === row.asRead);
      expect(held.length, `${row.entry} ${row.asRead}`).toBe(row.asRead === '#REF!' ? 14 : 1);
    }
  });

  it('JoinedRow_InItsOwnFile_StandsForACallsignThatFileDoesNotOtherwiseList', () => {
    const ref = loadReferenceData();
    for (const row of rows.filter((r) => r.callsign !== '')) {
      expect(cellsOf(row).some((cell) => (cell.callsign ?? '').toUpperCase() === row.callsign), `${row.entry} ${row.callsign}`).toBe(false);
      const parsed = parseCallsign(row.callsign, '', ref);
      expect(parsed.parseStatus, row.callsign).toBe('parsed');
      expect(parsed.flags, row.callsign).toEqual([]);
    }
  });

  it('JoinedRow_WhateverItsBasis_HasThatEvidenceInTheFiles', () => {
    const byBasis = { 'suffix-column': 0, 'same-row-elsewhere': 0, 'place-in-order': 0 };
    for (const row of rows) {
      if (row.basis === 'not-joined') continue;
      byBasis[row.basis] += 1;
      const cell = cellsOf(row).find((c) => c.callsign === row.asRead) ?? {};
      if (row.basis === 'suffix-column') {
        expect(cell.suffix, `${row.entry} ${row.asRead}`).toBe(row.callsign.slice(2));
        continue;
      }
      if (row.basis === 'place-in-order') {
        // The list has nothing but callsigns, in order: this one fits between
        // the two that the date is between.
        const list = cellsOf(row).map((c) => c.callsign ?? '');
        const at = list.indexOf(row.asRead);
        const [before = '', after = ''] = [list[at - 1], list[at + 1]];
        expect([before, row.callsign, after], `${row.entry} ${row.asRead}`).toEqual([before, row.callsign, after].sort(codepointCompare));
        for (const neighbour of [before, after]) expect(neighbour, `${row.entry} ${row.asRead}`).toMatch(/^2[01][A-Z]{3}$/);
        continue;
      }
      // The row for the callsign in the file compared with: the same status,
      // last changed on the same day.
      const other = parseCsvCached(path.join(DIRS.archive, row.comparedWith, 'normalised.csv'), { columns: true, skip_empty_lines: true })
        .find((c) => (c.callsign ?? '').replace('-', '').toUpperCase() === row.callsign) ?? {};
      expect(cell.status, row.asRead).not.toBe('');
      expect([other.status, other.last_modified_date], `${row.entry} ${row.asRead}`).toEqual([cell.status, cell.last_modified_date]);
    }
    expect(byBasis).toEqual({ 'suffix-column': 29, 'same-row-elsewhere': 17, 'place-in-order': 12 });
  });

  it('CallsignReadFromItsPlaceInOrder_InTheListsEitherSideOfIt_IsAllocatedInBoth', () => {
    // A second witness, from other files: the list is of issued callsigns, so
    // each was one in January and in April 2021. The months it has no date for
    // are the callsigns that were not.
    const placed = rows.filter((row) => row.basis === 'place-in-order').map((row) => row.callsign).sort(codepointCompare);
    for (const entry of ['ofcom-2021-01--all-callsigns', 'ofcom-2021-04--all-callsigns']) {
      const [file = ''] = fs.readdirSync(path.join(foi, entry)).filter((name) => name.startsWith('normalised--'));
      const allocated = cellsOf({ entry, file }).filter((c) => c.status === 'Allocated').map((c) => c.callsign ?? '');
      expect(allocated.filter((c) => /^2[01](?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)$/.test(c)).sort(codepointCompare), entry).toEqual(placed);
    }
  });

  it('DateLeftAlone_InTheReservedList_FitsOneCallsignByItsDateAndAnotherByItsRow', () => {
    // The reason the table gives, checked: were this to change, so would the row.
    const row = rows.find((r) => r.asRead === '2020-02-20');
    if (row === undefined) throw new Error('the row is missing');
    const cell = cellsOf(row).find((c) => c.callsign === row.asRead) ?? {};
    const later = parseCsvCached(path.join(DIRS.archive, '2023-02-20', 'normalised.csv'), { columns: true, skip_empty_lines: true });
    const said = (form: string) => {
      const other = later.find((c) => c.callsign === form) ?? {};
      return [other.status, other.last_modified_date];
    };
    expect([cell.status, cell.last_modified_date]).toEqual(said('21-Feb'));
    expect(said('20-Feb')[0]).toBe('Allocated');
  });
});
