#!/usr/bin/env node

/**
 * The page that offers each held copy of the RSGB Contest Committee's table of
 * special contest callsigns, and the CSV files it offers.
 *
 * Every copy is written out whole, from the history that keeps only what
 * changed (src/sources/rsgb-scc/history.ts), with one more file holding all of
 * them. The page is written at deploy through one render function
 * (site/v1/contest-tables-sections.js); no list is committed in it.
 *
 * WHAT IS OFFERED AS THE ORIGINAL. Only a page the Internet Archive saved. The
 * committee's own page shows one table, the present one, so a link to it from
 * a dated row would soon lead to a different table.
 *
 * WHAT IT REFUSES. A history with no table, and a table whose rows are not the
 * number recorded for it.
 *
 * Usage: node src/ci/build-v1-contest-tables.ts <site-root>
 *   reads    reference-data/rsgb-special-contest-calls-history.*
 *   writes   <site-root>/contest-tables/*.csv
 *   rewrites the marked region of <site-root>/contest-callsigns.html
 */

import * as fs from 'fs';
import * as path from 'path';
import { stringify } from 'csv-stringify/sync';
import { JSDOM } from 'jsdom';
import { codepointCompare } from '../shared/normalise.ts';
import { SCC_CSV_PATH, historyPathsFor } from '../sources/rsgb-scc/fetch-scc.ts';
import { parseHistoryCsv, parseHistoryMeta, tableAsOf, type SccHistory, type TableRow } from '../sources/rsgb-scc/history.ts';
import { serialise, setBuildDocument } from '../../site/v1/el.js';
import { renderStatic } from '../../site/v1/contest-tables-sections.js';
import { contestCallsignHistory } from './build-callsign-shards.ts';
import { assertBalancedRegions, assertReparsesIdentically, stampMarkedRegion } from './static-region.ts';

setBuildDocument(new JSDOM('').window.document);

export const CONTEST_REGION_START = '<!-- v1-contest-tables-static -->';
export const CONTEST_REGION_END = '<!-- /v1-contest-tables-static -->';
export const TABLES_FOLDER = 'contest-tables';
export const ALL_TABLES_FILE = 'contest-callsigns-all-tables.csv';

const PAGE = 'contest-callsigns.html';
const ROW_HEADER = ['contest_callsign', 'licensee_or_club_callsign', 'status', 'individual_or_club_name'];
const ALL_HEADER = ['table_updated', 'copy_saved', ...ROW_HEADER];

export function committedContestHistory(): SccHistory {
  const paths = historyPathsFor(SCC_CSV_PATH);
  return {
    rows: parseHistoryCsv(fs.readFileSync(paths.csv, 'utf8'), paths.csv),
    tables: parseHistoryMeta(fs.readFileSync(paths.meta, 'utf8'), paths.meta),
  };
}

const toCsv = (header: string[], rows: string[][]): string => stringify([header, ...rows], { record_delimiter: '\n' });
const cells = (row: TableRow): string[] => [row.scc_code, row.base_callsign, row.status, row.held_by ?? ''];
const isArchived = (url: string): boolean => url.startsWith('https://web.archive.org/web/');

export function buildV1ContestTables(siteRoot: string, history: SccHistory = committedContestHistory()): { tables: number } {
  if (history.tables.length === 0) throw new Error('build-v1-contest-tables: the history holds no table to offer');
  const target = path.join(siteRoot, PAGE);
  if (!fs.existsSync(target)) throw new Error(`build-v1-contest-tables: ${target} not found - the v1 pages must be deployed before this one is stamped`);
  const page = fs.readFileSync(target, 'utf8');
  assertBalancedRegions(page, new Map([['contest-tables', CONTEST_REGION_START]]), CONTEST_REGION_END, `build-v1-contest-tables: ${target}`);

  const folder = path.join(siteRoot, TABLES_FOLDER);
  fs.mkdirSync(folder, { recursive: true });
  const write = (name: string, text: string): { href: string; bytes: number } => {
    fs.writeFileSync(path.join(folder, name), text);
    return { href: `${TABLES_FOLDER}/${name}`, bytes: Buffer.byteLength(text) };
  };

  // The day each table goes by is the one the callsign pages give it.
  const { tables: days } = contestCallsignHistory(history);
  const everyRow: string[][] = [];
  const tables = history.tables.map((table, i) => {
    const rows = [...tableAsOf(history, table.fetched).values()].sort((a, b) => codepointCompare(a.scc_code, b.scc_code));
    if (rows.length !== table.rowCount) throw new Error(`build-v1-contest-tables: the copy saved ${table.fetched} is recorded as having ${table.rowCount} rows and reads back with ${rows.length}`);
    // A list of held callsigns only does not say when it was updated.
    for (const row of rows) everyRow.push([table.heldOnly === true ? '' : table.updated, table.fetched, ...cells(row)]);
    const { day, fetched, heldOnly } = days[i];
    return {
      day,
      fetched: fetched === true,
      heldOnly: heldOnly === true,
      original: isArchived(table.url) ? table.url : table.archived ?? null,
      file: write(`contest-callsigns-${day}.csv`, toCsv(ROW_HEADER, rows.map(cells))),
    };
  });

  const rendered = renderStatic({ tables: tables.reverse(), all: write(ALL_TABLES_FILE, toCsv(ALL_HEADER, everyRow)) });
  const html = serialise(rendered);
  assertReparsesIdentically(rendered, html, 'build-v1-contest-tables: the list of tables');
  const stamped = stampMarkedRegion(page, CONTEST_REGION_START, CONTEST_REGION_END, html);
  if (stamped.replaced !== 1) throw new Error(`build-v1-contest-tables: expected exactly one region in ${target}, rewrote ${stamped.replaced}`);
  fs.writeFileSync(target, stamped.html);
  return { tables: tables.length };
}

if (import.meta.main) {
  const siteRoot = process.argv.slice(2).filter(a => a.trim().length > 0)[0] ?? '_site';
  const { tables } = buildV1ContestTables(siteRoot);
  console.log(`stamped the contest callsign tables page: ${tables} tables, each with its CSV`);
}
