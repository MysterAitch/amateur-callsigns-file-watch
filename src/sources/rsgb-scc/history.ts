/**
 * What earlier copies of the RSGB Special Contest Calls table said.
 *
 * The page gives one date, the day the whole table was updated, and none for
 * any callsign. What can be dated is therefore only which copy first says
 * something else of a callsign, and that needs the earlier copies. They are
 * kept as changes: every row of the first copy, then for each later one only
 * the rows that differ from the copy before. Any copy can be read back whole
 * (tableAsOf), so nothing is lost by it.
 *
 * A copy is known by the day it was fetched, not by the table's own date: the
 * table is edited by hand and can change without its date being changed.
 */

import { parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';
import { parseJsonObject } from '../../shared/json-shape.ts';
import { codepointCompare } from '../../shared/normalise.ts';
import { classifyStatus } from './parse-scc.ts';

export const HISTORY_CSV_HEADER = ['fetched', 'scc_code', 'base_callsign', 'status', 'held_by'] as const;

export interface TableRow {
  scc_code: string;
  base_callsign: string;
  // The table's own word, exactly as it spells it. Blank beside a callsign in
  // the tables up to 2017, which gave no status where one was held.
  status: string;
  // What those tables said there instead: the word "Individual", or the name of
  // a club or group, as spelt. Absent wherever a status is given.
  held_by?: string;
}

// A row with neither a callsign nor a status says that this copy, unlike the
// one before it, does not list the code.
export interface HistoryRow extends TableRow {
  fetched: string;
}

export interface TableCopy {
  // The day this copy was fetched, and the day the table says it was updated.
  fetched: string;
  updated: string;
  // Where this copy was fetched from. For one saved by the Internet Archive,
  // that is the saved page, and `fetched` the day the archive saved it.
  url: string;
  // The digest the archive lists for a page it saved, so that anybody can
  // check the page they are shown is the one that was read.
  digest?: string;
  // For a copy we fetched, the address of one the archive saved of the same
  // table, found to agree with it in every row.
  archived?: string;
  // This copy lists only the callsigns that were held, so one missing from it
  // was not known to be. It gives no date, and `updated` is the day it was saved.
  heldOnly?: true;
  rows: TableRow[];
}

export type HistoryTable = Omit<TableCopy, 'rows'> & { rowCount: number };

export interface SccHistory {
  // Oldest first, as are the rows.
  tables: HistoryTable[];
  rows: HistoryRow[];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const notListed = (row: TableRow): boolean => row.base_callsign === '' && row.status === '';

const plainRow = ({ scc_code, base_callsign, status, held_by }: TableRow): TableRow => ({ scc_code, base_callsign, status, ...(held_by === undefined || held_by === '' ? {} : { held_by }) });

const sameRow = (a: TableRow | undefined, b: TableRow): boolean => a !== undefined && a.base_callsign === b.base_callsign && a.status === b.status && (a.held_by ?? '') === (b.held_by ?? '');

// What some copies have and others do not.
const extras = ({ digest, archived, heldOnly }: { digest?: unknown; archived?: unknown; heldOnly?: unknown }): Pick<TableCopy, 'digest' | 'archived' | 'heldOnly'> => ({
  ...(typeof digest === 'string' ? { digest } : {}),
  ...(typeof archived === 'string' ? { archived } : {}),
  ...(heldOnly === true ? { heldOnly } : {}),
});

/** One copy of the table as it stood, each code once. */
export function tableAsOf(history: SccHistory, fetched: string): Map<string, TableRow> {
  const table = new Map<string, TableRow>();
  for (const row of history.rows) {
    if (row.fetched > fetched) continue;
    if (notListed(row)) table.delete(row.scc_code);
    else table.set(row.scc_code, plainRow(row));
  }
  return table;
}

/**
 * The history with one more copy at its end. Refuses a copy that is not later
 * than the last, by the day fetched or by the table's own date: the order is
 * what the history is for, and a stale copy served late would record changes
 * that ran the other way.
 */
export function appendTable(history: SccHistory, copy: TableCopy): SccHistory {
  if (!DAY.test(copy.fetched) || !DAY.test(copy.updated)) throw new Error(`appendTable: a copy needs the day it was fetched and the day it was updated, got ${JSON.stringify([copy.fetched, copy.updated])}`);
  const last = history.tables.at(-1);
  if (last !== undefined && copy.fetched <= last.fetched) throw new Error(`appendTable: the copy fetched ${copy.fetched} is not later than the last one held, fetched ${last.fetched}`);
  if (last !== undefined && copy.updated < last.updated) throw new Error(`appendTable: the copy fetched ${copy.fetched} says it was updated ${copy.updated}, before the last one held, updated ${last.updated}`);

  const before = last === undefined ? new Map<string, TableRow>() : tableAsOf(history, last.fetched);
  const listed = new Set(copy.rows.map((row) => row.scc_code));
  const changed: HistoryRow[] = [];
  for (const row of copy.rows) {
    if (sameRow(before.get(row.scc_code), row)) continue;
    changed.push({ fetched: copy.fetched, ...plainRow(row) });
  }
  for (const code of before.keys()) {
    if (!listed.has(code)) changed.push({ fetched: copy.fetched, scc_code: code, base_callsign: '', status: '' });
  }
  changed.sort((a, b) => codepointCompare(a.scc_code, b.scc_code));
  return {
    tables: [...history.tables, { fetched: copy.fetched, updated: copy.updated, url: copy.url, ...extras(copy), rowCount: copy.rows.length }],
    rows: [...history.rows, ...changed],
  };
}

/**
 * The history with further copies put in at their places. A table already held
 * is not added again, and is instead a check: two copies of a table with one
 * date have to say the same, or one of them was misread.
 */
export function insertCopies(history: SccHistory, copies: TableCopy[]): SccHistory {
  const held: TableCopy[] = history.tables.map((table) => ({ fetched: table.fetched, updated: table.updated, url: table.url, ...extras(table), rows: [...tableAsOf(history, table.fetched).values()] }));
  const added = copies.filter((copy) => {
    const same = held.find((table) => table.updated === copy.updated);
    if (same === undefined) return true;
    const said = new Map(same.rows.map((row) => [row.scc_code, row]));
    const differs = copy.rows.filter((row) => !sameRow(said.get(row.scc_code), row));
    if (differs.length > 0 || said.size !== copy.rows.length) {
      throw new Error(`insertCopies: the copies fetched ${same.fetched} and ${copy.fetched} both say they were updated ${copy.updated} and differ: ${differs.slice(0, 5).map((row) => row.scc_code).join(', ') || 'in their number of rows'}`);
    }
    if (copy.digest !== undefined && same.digest === undefined) same.archived ??= copy.url;
    return false;
  });
  return [...held, ...added]
    .sort((a, b) => codepointCompare(a.fetched, b.fetched))
    .reduce<SccHistory>((all, copy) => appendTable(all, copy), { tables: [], rows: [] });
}

/**
 * What a row says of a code's status, for telling whether one table says
 * something else than another. A callsign with no status counts as issued: of
 * the 172 codes listed so in the table of 28 July 2017, the next one held, of
 * 18 February 2021, has 139 as Issued, 33 as Withdrawn, and none as Available.
 * This is for comparing only; no page says such a code was "Issued". A status
 * with a day in it is its own.
 */
export function statusMeaning(row: Pick<TableRow, 'base_callsign' | 'status'>): string {
  if (row.status === '') return row.base_callsign === '' ? '' : 'Issued';
  if (row.status === 'Availablel') return 'Available';
  if (row.status.startsWith('Withdrawn until ')) return row.status.replace(/l$/, '');
  return classifyStatus(row.status).canonical ?? row.status;
}

export function toHistoryCsv(rows: HistoryRow[]): string {
  return stringify(rows, { header: true, columns: [...HISTORY_CSV_HEADER], record_delimiter: '\n' });
}

export function parseHistoryCsv(text: string, name: string): HistoryRow[] {
  const header = text.slice(0, text.search(/\r?\n|$/));
  if (header !== HISTORY_CSV_HEADER.join(',')) throw new Error(`${name}: expected the columns ${HISTORY_CSV_HEADER.join(',')}, found ${header === '' ? 'none' : header}`);
  let body: HistoryRow[];
  try {
    body = parse<HistoryRow>(text, { columns: true, skip_empty_lines: true });
  } catch (cause) {
    throw new Error(`${name}: not readable as a table: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
  }
  return body.map((row) => {
    const { fetched, scc_code } = row;
    if (!DAY.test(fetched) || scc_code === '') throw new Error(`${name}: a row has no day or no code: ${JSON.stringify([fetched, scc_code])}`);
    return { fetched, ...plainRow(row) };
  });
}

export function toHistoryMetaJson(tables: HistoryTable[]): string {
  return `${JSON.stringify({ schemaVersion: 1, tables }, null, 2)}\n`;
}

export function parseHistoryMeta(text: string, name: string): HistoryTable[] {
  const { tables } = parseJsonObject(text, name) as { tables?: unknown };
  if (!Array.isArray(tables)) throw new Error(`${name}: no list of tables`);
  return tables.map((entry: unknown) => {
    const t = entry as Partial<HistoryTable> | null;
    if (t === null || typeof t !== 'object' || typeof t.fetched !== 'string' || !DAY.test(t.fetched) || typeof t.updated !== 'string' || !DAY.test(t.updated) || typeof t.url !== 'string' || typeof t.rowCount !== 'number') {
      throw new Error(`${name}: a table lacks its days, its address, or its row count: ${JSON.stringify(entry)}`);
    }
    return { fetched: t.fetched, updated: t.updated, url: t.url, ...extras(t), rowCount: t.rowCount };
  });
}
