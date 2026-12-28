#!/usr/bin/env node

/**
 * Put copies of the Special Contest Calls page saved by the Internet Archive
 * into the committed history. Run by hand; it fetches nothing.
 *
 * Usage: node src/sources/rsgb-scc/backfill-history.ts <index file> <folder>
 *
 * The index file has a line for each saved page, "<timestamp> <address>
 * <digest>", as the archive's own index gives them. The folder has the pages
 * as `<timestamp>.html`. The pages carry the publisher's prose and people's
 * names, so they are kept off the repository; the digest committed with each
 * copy is how a page fetched again is known to be the one read here.
 */

import * as fs from 'fs';
import * as path from 'path';
import { archivedCopy, type ArchiveEntry } from './archived-page.ts';
import { SCC_CSV_PATH, historyPathsFor } from './fetch-scc.ts';
import { insertCopies, parseHistoryCsv, parseHistoryMeta, toHistoryCsv, toHistoryMetaJson } from './history.ts';

export function readArchiveIndex(text: string): ArchiveEntry[] {
  return text.split(/\r?\n/).filter((line) => line.trim() !== '').map((line) => {
    const m = /^(\d{14}) (https?:\/\/\S+) ([A-Z2-7]{32})$/.exec(line.trim());
    if (m === null) throw new Error(`the index has a line that is not a saved page: ${JSON.stringify(line)}`);
    return { timestamp: m[1], original: m[2], digest: m[3] };
  });
}

export function backfillHistory(indexFile: string, folder: string, csvPath: string = SCC_CSV_PATH): void {
  const paths = historyPathsFor(csvPath);
  const copies = readArchiveIndex(fs.readFileSync(indexFile, 'utf8')).map((entry) => archivedCopy(fs.readFileSync(path.join(folder, `${entry.timestamp}.html`)), entry));
  const history = insertCopies({
    rows: parseHistoryCsv(fs.readFileSync(paths.csv, 'utf8'), paths.csv),
    tables: parseHistoryMeta(fs.readFileSync(paths.meta, 'utf8'), paths.meta),
  }, copies);
  fs.writeFileSync(paths.csv, toHistoryCsv(history.rows));
  fs.writeFileSync(paths.meta, toHistoryMetaJson(history.tables));
  console.log(`${copies.length} saved pages read; the history now has ${history.tables.length} tables and ${history.rows.length} rows`);
}

if (import.meta.main) {
  const [indexFile, folder] = process.argv.slice(2);
  if (indexFile === undefined || folder === undefined) {
    console.error('Usage: node src/sources/rsgb-scc/backfill-history.ts <index file> <folder>');
    process.exitCode = 1;
  } else backfillHistory(indexFile, folder);
}
