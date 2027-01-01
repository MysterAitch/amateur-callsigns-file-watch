/**
 * Which callsign a cell was, where a spreadsheet turned it into something else.
 *
 * A spreadsheet can store 20APR as a date, and a broken formula leaves an
 * error code in place of a value. The files are kept as they were given to us,
 * and nothing here changes what is read from them: cleanedCallsign, the claim
 * ledger, the databases, and the reports all still see the date. This is the
 * one place that says what such a cell stands for. Two builders ask it, the
 * lookup's records and the dated events (which the timeline and on-this-day
 * pages share), through the same function so they cannot come to disagree.
 *
 * The answer is a reviewed table, reference-data/spreadsheet-cells.csv, and
 * not a rule. The day and month name a callsign, but not always the right one:
 * of the two dates that could be 20FEB, one has the status and last-changed
 * date of 21FEB. A damaged cell with no row in the table stops the build, so a
 * new one is looked at once by a person.
 *
 * The text form, 20-Apr, needs no row: the ordinary cleaning rule already
 * makes 20APR of it.
 */

import * as path from 'path';
import { EXCEL_DATE_RE } from '../../shared/stats.ts';
import { parseCsvCached } from '../../shared/parse-cache.ts';
import { cleanedCallsign, SPREADSHEET_ERROR_TOKENS } from './components.ts';

const SPREADSHEET_CELLS_FILE = path.resolve(import.meta.dirname, '..', '..', '..', 'reference-data', 'spreadsheet-cells.csv');

const BASES = ['suffix-column', 'same-row-elsewhere', 'place-in-order', 'not-joined'] as const;
type Basis = (typeof BASES)[number];

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** One reviewed cell (one row can stand for several cells holding the same error code). */
export interface SpreadsheetCellRow {
  entry: string;
  file: string;
  // The cell as our normalised file has it. For a date the workbook itself
  // shows only the day and month.
  asRead: string;
  // Empty where the cell is left alone.
  callsign: string;
  basis: Basis;
  comparedWith: string;
  reason: string;
}

/** What a damaged cell stands for: the callsign, or why none is named. */
export type SpreadsheetCell = { callsign: string } | { reason: string };

const isFullDate = (value: string): boolean => /^\d{4}-/.test(value) && EXCEL_DATE_RE.test(value);
const isErrorCode = (value: string): boolean => SPREADSHEET_ERROR_TOKENS.has(value.trim().toUpperCase());

function isBasis(value: string): value is Basis {
  return (BASES as readonly string[]).includes(value);
}

// The callsign a date's day and month spell: 2023-04-20 is 20APR.
function namedByDate(value: string): string {
  const [, month, day] = value.split('-');
  return `${day}${MONTHS[Number(month) - 1]}`;
}

// The records are built from a release's normalised file and the dates from
// its raw extract. Both are of the same sheet, and named for it. An open-data
// release is one file, keyed by its date, whatever each builder calls it.
const isOpenData = (entry: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(entry);
const sheetOf = (entry: string, file: string): string => (isOpenData(entry) ? '' : file.replace(/^(?:normalised--|raw-extract-)/, ''));

const cellKey = (entry: string, file: string, asRead: string): string => JSON.stringify([entry, sheetOf(entry, file), asRead]);

export function spreadsheetCellRows(file: string = SPREADSHEET_CELLS_FILE): SpreadsheetCellRow[] {
  const seen = new Set<string>();
  return (parseCsvCached(file, { columns: true, skip_empty_lines: true }) as Record<string, string>[]).map((row) => {
    const { entry = '', file: sheet = '', as_read: asRead = '', callsign = '', basis = '', compared_with: comparedWith = '', reason = '' } = row;
    const refuse = (why: string): never => { throw new Error(`spreadsheetCellRows: ${file}, ${entry}/${sheet} ${JSON.stringify(asRead)}: ${why}`); };
    if (entry === '' || sheet === '') return refuse('names no file');
    if (!isFullDate(asRead) && !isErrorCode(asRead)) return refuse('is not a spreadsheet date in full or an error code');
    if (!isBasis(basis)) return refuse(`has a basis with no meaning here: ${JSON.stringify(basis)}`);
    if (basis === 'not-joined') {
      if (callsign !== '') return refuse(`is not-joined and also names ${callsign}`);
      if (reason === '') return refuse('is left alone and gives no reason');
    } else {
      if (!isFullDate(asRead)) return refuse('is an error code, which names no callsign');
      if (callsign !== namedByDate(asRead)) return refuse(`names ${JSON.stringify(callsign)}, which is not what its day and month spell`);
      if ((basis === 'same-row-elsewhere') !== (comparedWith !== '')) return refuse('must fill compared_with for same-row-elsewhere, and only for that');
    }
    const key = cellKey(entry, sheet, asRead);
    if (seen.has(key)) return refuse('is listed twice');
    seen.add(key);
    return { entry, file: sheet, asRead, callsign, basis, comparedWith, reason };
  });
}

/**
 * Reads a cell of a file's callsign column: null for one no spreadsheet
 * damaged (and for 20-Apr, see above). Throws on a damaged cell nobody has
 * reviewed, naming it.
 */
export function spreadsheetCellReader(rows: readonly SpreadsheetCellRow[] = spreadsheetCellRows()): (entry: string, file: string | null, value: string) => SpreadsheetCell | null {
  const cells = new Map(rows.map((row) => [cellKey(row.entry, row.file, row.asRead), row]));
  return (entry, file, value) => {
    if (!isFullDate(value) && !isErrorCode(value)) return null;
    const row = cells.get(cellKey(entry, file ?? '', value));
    if (row === undefined) {
      throw new Error(`${entry}/${file ?? '(open data)'}: the callsign column has ${JSON.stringify(value)}, which a spreadsheet put there, and reference-data/spreadsheet-cells.csv has no row for it. Add one: the callsign it was and how that is known, or not-joined and why.`);
    }
    return row.callsign !== '' ? { callsign: row.callsign } : { reason: row.reason };
  };
}

/**
 * The date a callsign's entry was read from, in either form, or null where the
 * file gives the callsign itself. Null too for a date held under its own
 * digits, which is no reading of it.
 */
export function inferredFrom(key: string, asRead: string): string | null {
  if (!EXCEL_DATE_RE.test(asRead)) return null;
  return isFullDate(asRead) && cleanedCallsign(asRead) === key ? null : asRead;
}
