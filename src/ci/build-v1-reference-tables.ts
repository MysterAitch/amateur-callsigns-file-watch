#!/usr/bin/env node

/**
 * The page of the small tables this site uses to read callsigns and Ofcom's
 * lists. It is written at deploy through site/v1/files-sections.js: how many
 * rows a table has, and how large its file is, are counted then, so neither is
 * committed where it could fall behind the table.
 *
 * WHAT IT REFUSES. A table that is neither listed nor left out by name, so that
 * a new one is not missed; a listed table that is gone or has no rows; a page
 * that has lost its markers.
 *
 * Usage: node src/ci/build-v1-reference-tables.ts <site-root> [tables-dir]
 *   reads    the tables (default: reference-data)
 *   rewrites the marked region of <site-root>/reference-tables.html
 */

import * as fs from 'fs';
import * as path from 'path';
import { parse } from 'csv-parse/sync';
import { JSDOM } from 'jsdom';
import { serialise, setBuildDocument } from '../../site/v1/el.js';
import { renderReferenceTables } from '../../site/v1/files-sections.js';
import { assertBalancedRegions, assertReparsesIdentically, stampMarkedRegion } from './static-region.ts';

setBuildDocument(new JSDOM('').window.document);

export const REFERENCE_REGION_START = '<!-- v1-reference-tables-static -->';
export const REFERENCE_REGION_END = '<!-- /v1-reference-tables-static -->';

const PAGE = 'reference-tables.html';
const HELD_TABLES = 'https://github.com/MysterAitch/amateur-callsigns-file-watch/raw/main/reference-data';

type Table = Parameters<typeof renderReferenceTables>[0][number];

/** The tables the page lists, in the order shown. */
export const REFERENCE_TABLES: readonly { id: Table['id']; file: string }[] = [
  { id: 'prefixes', file: 'prefix-formats.csv' },
  { id: 'regional-letters', file: 'rsl.csv' },
  { id: 'temporary-letters', file: 'temporary-letters.csv' },
  { id: 'temporary-suffixes', file: 'temporary-suffixes.csv' },
  { id: 'licence-types', file: 'licence-category.csv' },
  { id: 'countries', file: 'itu-call-sign-series.csv' },
  { id: 'damaged-entries', file: 'spreadsheet-cells.csv' },
];

/** The tables it does not. */
export const NOT_LISTED: readonly string[] = [
  // On the withheld suffixes page, which offers them by list and together.
  'forbidden-suffixes.csv',
  'forbidden-suffix-rationale.csv',
  // On the contest callsigns page, which offers every copy.
  'rsgb-special-contest-calls.csv',
  'rsgb-special-contest-calls-history.csv',
  // Working parts of the code, which say nothing to a reader by themselves: the
  // shapes a callsign is matched against, and a flag for each country.
  'pattern-formats.csv',
  'special-formats.csv',
  'itu-entity-iso.csv',
];

function readTables(tablesDir: string): Table[] {
  const known = new Set([...REFERENCE_TABLES.map(({ file }) => file), ...NOT_LISTED]);
  const unplaced = fs.readdirSync(tablesDir).filter(file => file.endsWith('.csv') && !known.has(file));
  if (unplaced.length > 0) throw new Error(`build-v1-reference-tables: ${unplaced.join(', ')}: neither on the page nor left out of it by name - add it to one or the other`);
  return REFERENCE_TABLES.map(({ id, file }) => {
    const at = path.join(tablesDir, file);
    if (!fs.existsSync(at)) throw new Error(`build-v1-reference-tables: ${at} not found - the page lists it`);
    const held = fs.readFileSync(at);
    const rows = (parse(held, { bom: true }) as string[][]).length - 1;
    if (rows < 1) throw new Error(`build-v1-reference-tables: ${at} has no rows`);
    return { id, rows, bytes: held.length, href: `${HELD_TABLES}/${file}` };
  });
}

export function buildV1ReferenceTables(siteRoot: string, tablesDir: string = 'reference-data'): number {
  const tables = readTables(tablesDir);
  const target = path.join(siteRoot, PAGE);
  if (!fs.existsSync(target)) throw new Error(`build-v1-reference-tables: ${target} not found - the v1 shell must be deployed before this page is stamped`);
  const page = fs.readFileSync(target, 'utf8');
  assertBalancedRegions(page, new Map([['tables', REFERENCE_REGION_START]]), REFERENCE_REGION_END, `build-v1-reference-tables: ${target}`);
  const rendered = renderReferenceTables(tables);
  const html = serialise(rendered);
  assertReparsesIdentically(rendered, html, `build-v1-reference-tables: ${target}`);
  const stamped = stampMarkedRegion(page, REFERENCE_REGION_START, REFERENCE_REGION_END, html);
  if (stamped.replaced !== 1) throw new Error(`build-v1-reference-tables: expected exactly one region in ${target}, rewrote ${stamped.replaced}`);
  fs.writeFileSync(target, stamped.html);
  return tables.length;
}

if (import.meta.main) {
  const args = process.argv.slice(2).filter(a => a.trim().length > 0);
  console.log(`stamped the page of reference tables: ${buildV1ReferenceTables(args[0] ?? '_site', args[1] ?? 'reference-data')} tables`);
}
