/**
 * The callsigns, and nothing else, from a workbook this archive does not keep.
 *
 * Ofcom has released lists with a licensee's name and home address beside each
 * callsign. Such a file is not put in the archive. Its entry records that it was
 * seen, by size and checksum, and why it is not kept (`filesNotKept` in
 * meta.json), and this tool makes the list of its callsigns from a copy of it
 * that lies somewhere else. Anyone who fetches that file can run it again and
 * get the same bytes.
 *
 * What must not come out of the file decides how it works:
 *  - only the file whose checksum is on record is read, and only if its columns
 *    are the recorded ones, in their order;
 *  - a taken cell has to have the length and shape of part of a callsign;
 *  - the rows are put in order of callsign, because their own order may be that
 *    of the names beside them;
 *  - no message quotes a cell, and no output holds one but the callsign's.
 *
 * Each callsign is written as the file has it, regional letter, small letters,
 * and repeats included.
 *
 *   node src/shared/callsigns-only-extract.ts archive/foi/<entry-key> <path to the workbook>
 */

import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { FileNotKept } from './foi-archive.ts';
import { readFoiEntryMeta } from './foi-archive.ts';
import { codepointCompare } from './normalise.ts';
import { extractFileNameFor, extractWorkbook, toCsvBytes, type ExtractedSheet } from './xlsx-extract.ts';

/** What an extract made by this tool says made it. */
export const CALLSIGNS_ONLY_EXTRACTOR = 'src/shared/callsigns-only-extract.ts';

// The longest part of a callsign any list has put in one cell is four. A
// trailing space is the file's own, and is kept.
const PART_OF_A_CALLSIGN = /^[0-9A-Za-z]{1,4} ?$/;

/** The one heading of the extract: the columns whose cells are written together. */
export const callsignsOnlyHeader = (columnsTaken: readonly string[]): string => columnsTaken.join(' + ');

/**
 * Whether a committed extract holds the callsigns and nothing else. Asked of the
 * file itself, so that one made by hand, or edited since, is not taken on trust.
 */
export function holdsOnlyCallsigns(csv: string, columnsTaken: readonly string[]): boolean {
  const [header, ...rows] = csv.split('\n');
  const callsign = new RegExp(`^(?:[0-9A-Za-z]{1,4} ?){${columnsTaken.length}}$`);
  return header === callsignsOnlyHeader(columnsTaken) && rows.pop() === '' && rows.every((row) => callsign.test(row));
}

/** The sheet of a workbook that has anything on it, where only one does. */
function onlySheet(sheets: readonly ExtractedSheet[]): { sheet: ExtractedSheet; rows: string[][] } {
  const filled = sheets.flatMap((sheet) => (sheet.rows === null ? [] : [{ sheet, rows: sheet.rows }]));
  if (filled.length !== 1) throw new Error(`callsigns-only-extract: expected one sheet with anything on it, found ${filled.length}`);
  return filled[0];
}

export function callsignsOnlyExtract(sheets: readonly ExtractedSheet[], { columns, columnsTaken }: Pick<FileNotKept, 'columns' | 'columnsTaken'>): Buffer {
  const { rows } = onlySheet(sheets);
  const [header, ...records] = rows;
  // The headings found are not quoted: in a file with none, they are a person's row.
  if (header.length !== columns.length || header.some((name, i) => name !== columns[i])) {
    throw new Error('callsigns-only-extract: the file\'s columns are not the ones its entry records, in that order');
  }
  if (columnsTaken.length === 0) throw new Error('callsigns-only-extract: the entry names no column to take');
  const at = columnsTaken.map((name) => {
    const i = columns.indexOf(name);
    if (i === -1) throw new Error(`callsigns-only-extract: the entry takes "${name}", which is not one of the columns it records`);
    return i;
  });
  const callsigns = records.map((row, r) => at.map((i) => {
    if (!PART_OF_A_CALLSIGN.test(row[i])) {
      throw new Error(`callsigns-only-extract: row ${r + 2} has something in "${columns[i]}" that is not the length or shape of part of a callsign`);
    }
    return row[i];
  }).join(''));
  return toCsvBytes([[callsignsOnlyHeader(columnsTaken)], ...callsigns.sort(codepointCompare).map((callsign) => [callsign])]);
}

/** The callsigns of a file, where its entry records it as one that is not kept. */
export function extractFileNotKept(bytes: Buffer, meta: { filesNotKept?: Record<string, FileNotKept> }): { name: string; outputName: string; csv: Buffer } {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const found = Object.entries(meta.filesNotKept ?? {}).find(([, record]) => record.sha256 === sha256);
  if (found === undefined) throw new Error('callsigns-only-extract: this is not a file this entry records as seen and not kept');
  let sheets: ExtractedSheet[];
  try {
    sheets = extractWorkbook(bytes);
  } catch {
    // The reader's messages quote the cell they stopped at.
    throw new Error('callsigns-only-extract: the workbook could not be read; the reason is left out because it could quote a cell');
  }
  const [name, record] = found;
  return { name, outputName: extractFileNameFor(onlySheet(sheets).sheet), csv: callsignsOnlyExtract(sheets, record) };
}

function main(): void {
  const [entryDir, workbook] = process.argv.slice(2);
  if (entryDir === undefined || workbook === undefined) {
    console.error('usage: node src/shared/callsigns-only-extract.ts archive/foi/<entry-key> <path to the workbook>');
    process.exitCode = 1;
    return;
  }
  const meta = readFoiEntryMeta(path.dirname(path.resolve(entryDir)), path.basename(path.resolve(entryDir)));
  const { name, outputName, csv } = extractFileNotKept(fs.readFileSync(workbook), meta);
  fs.writeFileSync(path.join(entryDir, outputName), csv);
  console.log(`${outputName}, from ${name}: ${csv.toString('utf8').split('\n').length - 2} callsigns, ${csv.length} bytes, sha256 ${createHash('sha256').update(csv).digest('hex')}`);
}

if (import.meta.main) main();
