/**
 * Reads workbooks in Excel's format of 1997 to 2003 (.xls), for the releases
 * that Ofcom made in it. The counterpart of xlsx-extract.ts, and written out by
 * the same rules: every sheet in full, text untouched, whole numbers as digits,
 * and a number formatted as a date as that date, which is how a callsign such as
 * 20JUN comes out where Ofcom's spreadsheet had already turned it into one.
 *
 * The file is a small filing system of fixed-size sectors holding a stream of
 * records, each with a number for its kind and a length. Only the kinds that
 * these exports use are read. One that could hold a value, and is not among
 * them, is refused and not skipped.
 *
 * Run as a CLI to (re-)extract an entry's workbooks:
 *   node src/shared/xls-extract.ts archive/foi/<entry-key>
 */

import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';
import {
  BUILTIN_DATE_FORMAT_IDS, DEFAULT_XLSX_LIMITS, excelSerialToIso, extractFileNameFor, isDateFormatCode, rowsOfGrid, toCsvBytes,
  type ExtractedSheet,
} from './xlsx-extract.ts';

const SIGNATURE = 'd0cf11e0a1b11ae1';
// At or above this, a sector number marks an end or a gap and not a sector.
const FIRST_MARKER = 0xfffffffa;
const FORMAT_COLUMNS = 256;

const RECORD = {
  formula: 0x06, end: 0x0a, epoch: 0x22, password: 0x2f, continued: 0x3c, sheet: 0x85,
  numberRun: 0xbd, blankRun: 0xbe, richText: 0xd6, style: 0xe0, texts: 0xfc, text: 0xfd,
  blank: 0x201, number: 0x203, ownText: 0x204, truth: 0x205, smallNumber: 0x27e, format: 0x41e, begin: 0x809,
} as const;
const UNREAD_VALUES: ReadonlySet<number> = new Set([RECORD.formula, RECORD.richText, RECORD.ownText, RECORD.truth]);

interface BookRecord { id: number; at: number; body: Buffer }

// The stream that holds the workbook, out of the file's sectors.
function workbookStream(file: Buffer): Buffer {
  if (file.subarray(0, 8).toString('hex') !== SIGNATURE) throw new Error('not an old-format workbook');
  const power = file.readUInt16LE(30);
  if (power !== 9 && power !== 12) throw new Error(`2 to the ${power} is not a size of sector the format has`);
  const size = 1 << power;
  const sector = (n: number): Buffer => {
    const start = (n + 1) * size;
    if (start + size > file.length) throw new Error(`sector ${n} is past the end of the file`);
    return file.subarray(start, start + size);
  };
  const numbersIn = (block: Buffer): number[] => Array.from({ length: Math.floor(block.length / 4) }, (_, i) => block.readUInt32LE(i * 4));
  const isSector = (n: number): boolean => n < FIRST_MARKER;

  // Which sectors hold the table of what follows what: the first 109 are named
  // in the header, and any more in a chain of their own.
  // None is there twice, so the table is never larger than the file.
  const tableSectors = new Set<number>();
  const addTableSectors = (named: number[]): void => {
    for (const n of named.filter(isSector)) {
      if (tableSectors.has(n)) throw new Error(`the file's table names sector ${n} twice`);
      tableSectors.add(n);
    }
  };
  addTableSectors(numbersIn(file.subarray(76, 512)));
  const seen = new Set<number>();
  for (let n = file.readUInt32LE(68); isSector(n);) {
    if (seen.has(n)) throw new Error('the sectors of the file form a loop');
    seen.add(n);
    const block = numbersIn(sector(n));
    addTableSectors(block.slice(0, -1));
    n = block[block.length - 1];
  }
  const next = [...tableSectors].flatMap(n => numbersIn(sector(n)));
  const chain = (first: number): Buffer => {
    const parts: Buffer[] = [];
    const visited = new Set<number>();
    for (let n = first; isSector(n); n = next[n]) {
      if (visited.has(n)) throw new Error('the sectors of the file form a loop');
      if (n >= next.length) throw new Error(`sector ${n} is not in the file's table`);
      visited.add(n);
      parts.push(sector(n));
    }
    return Buffer.concat(parts);
  };

  const directory = chain(file.readUInt32LE(48));
  for (let at = 0; at + 128 <= directory.length; at += 128) {
    const entry = directory.subarray(at, at + 128);
    const name = entry.subarray(0, Math.max(entry.readUInt16LE(64) - 2, 0)).toString('utf16le');
    if (name !== 'Workbook') continue;
    const length = entry.readUInt32LE(120);
    // A short stream is kept elsewhere, in smaller sectors.
    if (length < file.readUInt32LE(56)) throw new Error('the workbook is too short to be held in whole sectors - extend the reader (with review)');
    const stream = chain(entry.readUInt32LE(116));
    if (stream.length < length) throw new Error('the workbook is cut short');
    return stream.subarray(0, length);
  }
  throw new Error('the file holds no workbook');
}

// The records from one beginning to its own end, leaving out any part with a
// beginning and end of its own, such as a chart set into a sheet.
function recordsFrom(book: Buffer, start: number): BookRecord[] {
  const out: BookRecord[] = [];
  let depth = 0;
  for (let at = start; at + 4 <= book.length;) {
    const id = book.readUInt16LE(at);
    const length = book.readUInt16LE(at + 2);
    if (at === start && id !== RECORD.begin) throw new Error(`no sheet begins at ${start}`);
    if (id === RECORD.begin) depth += 1;
    else if (id === RECORD.end) {
      depth -= 1;
      if (depth === 0) return out;
    } else if (depth === 1) out.push({ id, at, body: book.subarray(at + 4, at + 4 + length) });
    at += 4 + length;
  }
  throw new Error(`the part that begins at ${start} has no end`);
}

// A text of a stated length, stored one or two bytes a character.
const textAt = (body: Buffer, at: number, length: number, wide: boolean): string =>
  body.subarray(at, at + length * (wide ? 2 : 1)).toString(wide ? 'utf16le' : 'latin1');

// The table of texts that cells point into. It runs on into further records
// where it is long, and a text cut by that starts again with a note of its width.
function textTable(records: BookRecord[]): string[] {
  const first = records.findIndex(r => r.id === RECORD.texts);
  if (first === -1) return [];
  const total = records[first].body.readUInt32LE(4);
  const parts = [records[first].body.subarray(8)];
  for (let i = first + 1; i < records.length && records[i].id === RECORD.continued; i++) parts.push(records[i].body);

  let part = 0;
  let at = 0;
  const texts: string[] = [];
  while (texts.length < total) {
    if (at >= parts[part].length) { part += 1; at = 0; }
    if (part >= parts.length) throw new Error(`the table states ${total} texts and holds ${texts.length}`);
    let left = parts[part].readUInt16LE(at);
    const flags = parts[part][at + 2];
    at += 3;
    let wide = (flags & 1) === 1;
    let styling = 0;
    if ((flags & 8) !== 0) { styling += parts[part].readUInt16LE(at) * 4; at += 2; }
    if ((flags & 4) !== 0) { styling += parts[part].readUInt32LE(at); at += 4; }
    let text = '';
    while (left > 0) {
      if (at >= parts[part].length) {
        part += 1;
        if (part >= parts.length) throw new Error(`text ${texts.length} of the table is cut short`);
        wide = (parts[part][0] & 1) === 1;
        at = 1;
      }
      const take = Math.min(left, Math.floor((parts[part].length - at) / (wide ? 2 : 1)));
      if (take === 0) throw new Error(`text ${texts.length} of the table is cut within a character`);
      text += textAt(parts[part], at, take, wide);
      at += take * (wide ? 2 : 1);
      left -= take;
    }
    // Notes on a text's styling follow it, and may run into the next record.
    at += styling;
    while (part < parts.length - 1 && at > parts[part].length) { at -= parts[part].length; part += 1; }
    texts.push(text);
  }
  return texts;
}

// Which styles show a number as a date.
function dateStyles(records: BookRecord[]): Set<number> {
  const written = new Map<number, string>();
  for (const { body } of records.filter(r => r.id === RECORD.format)) {
    written.set(body.readUInt16LE(0), textAt(body, 5, body.readUInt16LE(2), (body[4] & 1) === 1));
  }
  const dates = new Set<number>();
  records.filter(r => r.id === RECORD.style).forEach(({ body }, style) => {
    const format = body.readUInt16LE(2);
    const code = written.get(format);
    if (code === undefined ? BUILTIN_DATE_FORMAT_IDS.has(format) : isDateFormatCode(code)) dates.add(style);
  });
  return dates;
}

// A number in the format's four-byte form: a whole number or the top half of a
// full one, either of them perhaps to be divided by 100.
function smallNumber(body: Buffer, at: number): number {
  const stored = body.readInt32LE(at);
  let value = stored >> 2;
  if ((stored & 2) === 0) {
    const whole = Buffer.alloc(8);
    whole.writeInt32LE(stored & ~3, 4);
    value = whole.readDoubleLE(0);
  }
  return (stored & 1) === 1 ? value / 100 : value;
}

/**
 * Every sheet of a workbook. `maxGridCells` bounds all its sheets together, blank
 * cells included: each is written out in full, so one cell far out costs as much
 * as a full sheet.
 */
export function extractOldWorkbook(file: Buffer, maxGridCells = DEFAULT_XLSX_LIMITS.maxGridCells): ExtractedSheet[] {
  const book = workbookStream(file);
  const globals = recordsFrom(book, 0);
  if (globals.some(r => r.id === RECORD.password)) throw new Error('the workbook is locked with a password');
  if (globals.some(r => r.id === RECORD.epoch && r.body.readUInt16LE(0) === 1)) throw new Error('1904-epoch workbook - extend the reader (with review)');
  const texts = textTable(globals);
  const dates = dateStyles(globals);
  const sheets = globals.filter(r => r.id === RECORD.sheet);
  if (sheets.length === 0) throw new Error('workbook declares no sheets');
  if (new Set(sheets.map(({ body }) => body.readUInt32LE(0))).size < sheets.length) throw new Error('two sheets are read from one place in the workbook');
  let gridCells = 0;

  return sheets.map(({ body: sheet }, index) => {
    const title = textAt(sheet, 8, sheet[6], (sheet[7] & 1) === 1);
    if (sheet[5] !== 0) throw new Error(`sheet ${JSON.stringify(title)} is not a worksheet - extend the reader (with review)`);
    const grid = new Map<number, Map<number, string>>();
    let maxRow = 0;
    let maxColumn = 0;
    const put = (row: number, column: number, value: string): void => {
      if (column >= FORMAT_COLUMNS) throw new Error(`${where(row, column)}: past the last column the format has`);
      const cells = grid.get(row + 1) ?? new Map<number, string>();
      grid.set(row + 1, cells.set(column + 1, value));
      maxRow = Math.max(maxRow, row + 1);
      maxColumn = Math.max(maxColumn, column + 1);
    };
    const where = (row: number, column: number): string => `sheet ${JSON.stringify(title)}, row ${row + 1}, column ${column + 1}`;
    const putNumber = (row: number, column: number, style: number, value: number): void => {
      if (!dates.has(style) && !Number.isSafeInteger(value)) throw new Error(`${where(row, column)}: non-integer number ${value} - extend the rendering rules (with review)`);
      put(row, column, dates.has(style) ? excelSerialToIso(value) : String(value));
    };

    for (const { id, body } of recordsFrom(book, sheet.readUInt32LE(0))) {
      if (UNREAD_VALUES.has(id)) throw new Error(`${where(body.readUInt16LE(0), body.readUInt16LE(2))}: a value in record 0x${id.toString(16)} - extend the reader (with review)`);
      if (id === RECORD.text) {
        const text = texts[body.readUInt32LE(6)];
        if (text === undefined) throw new Error(`${where(body.readUInt16LE(0), body.readUInt16LE(2))}: text ${body.readUInt32LE(6)} is not in the table`);
        put(body.readUInt16LE(0), body.readUInt16LE(2), text);
      } else if (id === RECORD.number) {
        putNumber(body.readUInt16LE(0), body.readUInt16LE(2), body.readUInt16LE(4), body.readDoubleLE(6));
      } else if (id === RECORD.smallNumber) {
        putNumber(body.readUInt16LE(0), body.readUInt16LE(2), body.readUInt16LE(4), smallNumber(body, 6));
      } else if (id === RECORD.numberRun) {
        for (let at = 4, column = body.readUInt16LE(2); at + 6 <= body.length - 2; at += 6, column += 1) {
          putNumber(body.readUInt16LE(0), column, body.readUInt16LE(at), smallNumber(body, at + 2));
        }
      }
    }
    gridCells += maxRow * maxColumn;
    if (gridCells > maxGridCells) throw new Error(`the sheets come to ${gridCells} cells by the end of ${JSON.stringify(title)}, over the limit of ${maxGridCells}`);
    return { position: index + 1, title, rows: rowsOfGrid(grid, maxRow, maxColumn) };
  });
}

// --- CLI -----------------------------------------------------------------

function main(): void {
  const [entryDir] = process.argv.slice(2);
  if (entryDir === undefined) {
    console.error('usage: node src/shared/xls-extract.ts <entry-dir>');
    process.exitCode = 1;
    return;
  }
  const workbooks = fs.readdirSync(entryDir).filter(f => f.endsWith('.xls')).sort();
  if (workbooks.length === 0) throw new Error(`${entryDir}: no .xls files found`);
  for (const workbook of workbooks) {
    for (const sheet of extractOldWorkbook(fs.readFileSync(path.join(entryDir, workbook)))) {
      if (sheet.rows === null) {
        console.log(`sheet ${sheet.position} (${JSON.stringify(sheet.title)}): empty - skipped`);
        continue;
      }
      const payload = toCsvBytes(sheet.rows);
      fs.writeFileSync(path.join(entryDir, extractFileNameFor(sheet)), payload);
      console.log(`${extractFileNameFor(sheet)}\n  rows: ${sheet.rows.length}, bytes: ${payload.length}, sha256: ${createHash('sha256').update(payload).digest('hex')}`);
    }
  }
}

if (import.meta.main) {
  main();
}
