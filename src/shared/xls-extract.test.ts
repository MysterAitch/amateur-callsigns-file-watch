import { describe, it, expect } from 'vitest';
import { extractOldWorkbook } from './xls-extract.ts';

// The reader for workbooks in Excel's format of 1997 to 2003. The workbooks here
// are made by this file, record by record, so what each should give is known.
// The archived one is read again, and compared with the committed tables, by
// src/ci/foi-verification.test.ts.

type Cell =
  | { at: [number, number]; text: number }
  | { at: [number, number]; number: number; style?: number }
  | { at: [number, number]; small: number; style?: number }
  | { at: [number, number]; run: number[] }
  | { at: [number, number]; formula: true };

interface Sheet { name: string; cells: Cell[]; kind?: number }

const record = (id: number, body: Buffer): Buffer => {
  const head = Buffer.alloc(4);
  head.writeUInt16LE(id, 0);
  head.writeUInt16LE(body.length, 2);
  return Buffer.concat([head, body]);
};
const u16 = (...values: number[]): Buffer => {
  const b = Buffer.alloc(values.length * 2);
  values.forEach((v, i) => b.writeUInt16LE(v, i * 2));
  return b;
};
const u32 = (...values: number[]): Buffer => {
  const b = Buffer.alloc(values.length * 4);
  values.forEach((v, i) => b.writeUInt32LE(v >>> 0, i * 4));
  return b;
};
const double = (value: number): Buffer => {
  const b = Buffer.alloc(8);
  b.writeDoubleLE(value);
  return b;
};
const BOF = record(0x809, u16(0x600, 5, 0, 0, 0, 0, 0, 0));
const EOF = record(0x0a, Buffer.alloc(0));

// A whole number as the format's four-byte form.
const small = (value: number): Buffer => u32((value << 2) | 2);

function cellRecord(cell: Cell): Buffer {
  const at = u16(...cell.at);
  if ('text' in cell) return record(0xfd, Buffer.concat([at, u16(0), u32(cell.text)]));
  if ('number' in cell) return record(0x203, Buffer.concat([at, u16(cell.style ?? 0), double(cell.number)]));
  if ('small' in cell) return record(0x27e, Buffer.concat([at, u16(cell.style ?? 0), small(cell.small)]));
  if ('run' in cell) return record(0xbd, Buffer.concat([at, ...cell.run.flatMap(v => [u16(0), small(v)]), u16(cell.at[1] + cell.run.length - 1)]));
  return record(0x06, Buffer.concat([at, Buffer.alloc(18)]));
}

const plain = (text: string): Buffer => Buffer.concat([u16(text.length), Buffer.from([0]), Buffer.from(text, 'latin1')]);

// A workbook file: its records in one stream, held in 512-byte sectors.
function constructedXls(sheets: Sheet[], strings: string[], extra: { globals?: Buffer[]; table?: Buffer[] } = {}): Buffer {
  const table = extra.table ?? [record(0xfc, Buffer.concat([u32(strings.length, strings.length), ...strings.map(plain)]))];
  // Style 0 is plain, style 1 is a built-in date, style 2 is a format written out.
  const styles = [0, 14, 164].map(format => record(0xe0, Buffer.concat([u16(0, format), Buffer.alloc(16)])));
  const formats = [record(0x41e, Buffer.concat([u16(164), plain('dd/mm/yyyy')]))];
  const bodies = sheets.map(s => Buffer.concat([BOF, ...s.cells.map(cellRecord), EOF]));
  const build = (offsets: number[]): Buffer => Buffer.concat([
    BOF, ...(extra.globals ?? []), ...formats, ...styles,
    ...sheets.map((s, i) => record(0x85, Buffer.concat([u32(offsets[i]), Buffer.from([0, s.kind ?? 0, s.name.length, 0]), Buffer.from(s.name, 'latin1')]))),
    ...table, EOF,
  ]);
  const globalsLength = build(sheets.map(() => 0)).length;
  const offsets = bodies.map((_, i) => globalsLength + bodies.slice(0, i).reduce((n, b) => n + b.length, 0));
  const book = Buffer.concat([build(offsets), ...bodies]);

  const length = Math.max(book.length, 4096);
  const sectors = Math.ceil(length / 512);
  const stream = Buffer.concat([book, Buffer.alloc(sectors * 512 - book.length)]);
  const header = Buffer.alloc(512);
  Buffer.from('d0cf11e0a1b11ae1', 'hex').copy(header);
  header.writeUInt16LE(9, 30);
  header.writeUInt32LE(1, 44);
  header.writeUInt32LE(1, 48);
  header.writeUInt32LE(4096, 56);
  header.fill(0xff, 76);
  header.writeUInt32LE(0, 76);
  header.writeUInt32LE(0xfffffffe, 68);
  const fat = Buffer.alloc(512, 0xff);
  fat.writeUInt32LE(0xfffffffd, 0);
  fat.writeUInt32LE(0xfffffffe, 4);
  for (let i = 0; i < sectors; i++) fat.writeUInt32LE(i === sectors - 1 ? 0xfffffffe : i + 3, (i + 2) * 4);
  const directory = Buffer.alloc(512);
  const entry = directory.subarray(128, 256);
  entry.write('Workbook', 0, 'utf16le');
  entry.writeUInt16LE(18, 64);
  entry[66] = 2;
  entry.writeUInt32LE(2, 116);
  entry.writeUInt32LE(length, 120);
  return Buffer.concat([header, fat, directory, stream]);
}

describe('Old-format workbook reader', { tags: ['unit'] }, () => {
  it('OldWorkbook_WithTextAndNumbers_GivesEachSheetAsRowsOfText', () => {
    const bytes = constructedXls([
      { name: 'Foundation', cells: [{ at: [0, 0], text: 0 }, { at: [0, 1], text: 1 }, { at: [1, 0], text: 2 }, { at: [1, 1], small: 6 }] },
      { name: 'Full', cells: [{ at: [0, 0], text: 2 }, { at: [0, 1], number: 1234567890 }] },
    ], ['Country', 'Series', 'M']);
    expect(extractOldWorkbook(bytes)).toEqual([
      { position: 1, title: 'Foundation', rows: [['Country', 'Series'], ['M', '6']] },
      { position: 2, title: 'Full', rows: [['M', '1234567890']] },
    ]);
  });

  it('OldWorkbook_WithARunOfNumbersInOneRecord_GivesEachItsOwnCell', () => {
    const bytes = constructedXls([{ name: 'S', cells: [{ at: [0, 1], run: [7, 8, 9] }] }], []);
    expect(extractOldWorkbook(bytes)[0].rows).toEqual([['', '7', '8', '9']]);
  });

  it('OldWorkbook_WithACallsignTheSpreadsheetTurnedIntoADate_GivesTheDateAndNotAGuess', () => {
    // 20 June 2015 is day 42175, by a built-in date format and by one written out.
    const bytes = constructedXls([{ name: 'S', cells: [{ at: [0, 0], small: 42175, style: 1 }, { at: [1, 0], number: 42175, style: 2 }] }], []);
    expect(extractOldWorkbook(bytes)[0].rows).toEqual([['2015-06-20'], ['2015-06-20']]);
  });

  it('OldWorkbook_WithATextCutAcrossTwoRecords_JoinsItEvenWhereTheSecondHalfIsStoredWider', () => {
    const first = Buffer.concat([u32(2, 2), u16(6), Buffer.from([0]), Buffer.from('M0Q', 'latin1')]);
    const rest = Buffer.concat([Buffer.from([1]), Buffer.from('QQZ', 'utf16le'), plain('after')]);
    const bytes = constructedXls([{ name: 'S', cells: [{ at: [0, 0], text: 0 }, { at: [0, 1], text: 1 }] }], [], { table: [record(0xfc, first), record(0x3c, rest)] });
    expect(extractOldWorkbook(bytes)[0].rows).toEqual([['M0QQQZ', 'after']]);
  });

  it('OldWorkbook_WithBlankRowsAndAnEmptySheet_KeepsTheGapsAndReportsTheSheetEmpty', () => {
    const bytes = constructedXls([{ name: 'Gaps', cells: [{ at: [2, 1], text: 0 }] }, { name: 'None', cells: [] }], ['x']);
    expect(extractOldWorkbook(bytes)).toEqual([
      { position: 1, title: 'Gaps', rows: [['', ''], ['', ''], ['', 'x']] },
      { position: 2, title: 'None', rows: null },
    ]);
  });

  it.each([
    ['a number that is not whole', { at: [0, 0], number: 1.5 } as Cell, /non-integer/],
    ['a formula', { at: [0, 0], formula: true } as Cell, /record 0x6\b/],
    ['a text that is not in the table', { at: [0, 0], text: 9 } as Cell, /text 9/],
  ])('OldWorkbook_With%s_IsRefused', (_what, cell, message) => {
    expect(() => extractOldWorkbook(constructedXls([{ name: 'S', cells: [cell] }], ['x']))).toThrow(message);
  });

  it('OldWorkbook_LockedWithAPasswordOrCountingDaysFrom1904_IsRefused', () => {
    const sheet: Sheet[] = [{ name: 'S', cells: [] }];
    expect(() => extractOldWorkbook(constructedXls(sheet, [], { globals: [record(0x2f, Buffer.alloc(6))] }))).toThrow(/password/);
    expect(() => extractOldWorkbook(constructedXls(sheet, [], { globals: [record(0x22, u16(1))] }))).toThrow(/1904/);
  });

  it('OldWorkbook_WithAChartForASheet_IsRefused', () => {
    expect(() => extractOldWorkbook(constructedXls([{ name: 'Chart', cells: [], kind: 2 }], []))).toThrow(/Chart.*not a worksheet/);
  });

  it('OldWorkbook_WhoseSectorsFormALoop_IsRefusedRatherThanReadForEver', () => {
    const bytes = constructedXls([{ name: 'S', cells: [] }], []);
    bytes.writeUInt32LE(2, 512 + 3 * 4);
    expect(() => extractOldWorkbook(bytes)).toThrow(/loop/);
  });

  // Each of these is small, and would otherwise cost far more to read than its
  // size suggests.
  it('OldWorkbook_WithALoneCellFarOut_IsRefusedBeforeTheGridIsMade', () => {
    const far = (at: [number, number]) => constructedXls([{ name: 'S', cells: [{ at, text: 0 }] }], ['x']);
    expect(() => extractOldWorkbook(far([0, 256]))).toThrow(/column 257.*past the last/);
    expect(() => extractOldWorkbook(far([999, 9]), 9_999)).toThrow(/10000 cells/);
    expect(extractOldWorkbook(far([999, 9]), 10_000)[0].rows).toHaveLength(1000);
  });

  it('OldWorkbook_WhoseSheetsTogetherAreTooLarge_IsRefusedThoughNoOneSheetIs', () => {
    const cells: Cell[] = [{ at: [9, 9], text: 0 }];
    const bytes = constructedXls([{ name: 'A', cells }, { name: 'B', cells }], ['x']);
    expect(() => extractOldWorkbook(bytes, 199)).toThrow(/200 cells/);
    expect(extractOldWorkbook(bytes, 200)).toHaveLength(2);
  });

  it('OldWorkbook_WithTwoSheetsReadFromOnePlace_IsRefused', () => {
    const bytes = constructedXls([{ name: 'A', cells: [] }, { name: 'B', cells: [] }], []);
    const first = bytes.indexOf(Buffer.from([0, 0, 1, 0, 65]));
    const second = bytes.indexOf(Buffer.from([0, 0, 1, 0, 66]));
    bytes.copy(bytes, second - 4, first - 4, first);
    expect(() => extractOldWorkbook(bytes)).toThrow(/two sheets/);
  });

  it('OldWorkbook_WhoseTableOfSectorsNamesOneTwice_IsRefused', () => {
    const bytes = constructedXls([{ name: 'S', cells: [] }], []);
    bytes.writeUInt32LE(0, 80);
    expect(() => extractOldWorkbook(bytes)).toThrow(/sector 0 twice/);
  });

  it('OldWorkbook_WithASectorSizeTheFormatDoesNotHave_IsRefused', () => {
    for (const power of [0, 2, 31]) {
      const bytes = constructedXls([{ name: 'S', cells: [] }], []);
      bytes.writeUInt16LE(power, 30);
      expect(() => extractOldWorkbook(bytes), String(power)).toThrow(/size of sector/);
    }
  });

  it('OldWorkbook_ThatIsAnotherKindOfFile_IsRefused', () => {
    expect(() => extractOldWorkbook(Buffer.from('PK\u0003\u0004 a newer workbook'.padEnd(600), 'latin1'))).toThrow(/not an old-format workbook/);
  });
});
