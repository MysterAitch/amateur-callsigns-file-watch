/**
 * The issued date that Ofcom's lists give for each licence version, as a small
 * table of its own (issue #1089). It has no column in register_history, because
 * the canonical columns are frozen (ADR 0021), so the query databases carry it
 * beside that table, joined on dataset and callsign.
 *
 * Both databases take the date from the dated events, so the column is read and
 * its dates interpreted in one place.
 */

import * as fs from 'fs';
import * as path from 'path';
import { type DatabaseSync } from 'node:sqlite';
import { eventDatePredicate, type Claim } from './claim.ts';
import { emitEventDateClaims } from './event-time-emit.ts';
import { collectOpenDataRegisterSources, defaultArchiveDir } from './collectors/open-data-register.ts';
import { observeEntryHeader } from '../sources/ofcom-amateur/detect-variant.ts';
import { DATE_OUTPUT_BY_RAW_HEADER } from '../sources/ofcom-amateur/normalise.ts';
import { cleanedCallsign } from '../sources/ofcom-amateur/components.ts';
import { parseJsonObject } from '../shared/json-shape.ts';
import { codepointCompare } from '../shared/normalise.ts';
import { type ArchiveMeta } from '../shared/utils.ts';

const ISSUED_DATE_PREDICATE = eventDatePredicate('licence-version-issued');
const ISSUED_DATE_OUTPUT = 'licence_version_issued_date';

export interface IssuedDate {
  // As the list gives it, damage included: the same spelling as
  // register_history's callsign.
  callsign: string;
  issuedDate: string;
}

export interface ListIssuedDates {
  key: string;
  issuedDates: readonly IssuedDate[];
}

// The issued dates among one list's claims, in callsign order.
export function issuedDatesIn(claims: readonly Claim[]): IssuedDate[] {
  return claims
    .filter(claim => claim.predicate === ISSUED_DATE_PREDICATE)
    .map(claim => ({ callsign: claim.rawSubject, issuedDate: claim.object }))
    .sort((a, b) => codepointCompare(a.callsign, b.callsign) || codepointCompare(a.issuedDate, b.issuedDate));
}

// Whether a list has the column at all, from its header row, so that the lists
// without it are not parsed to find that out. A header row that cannot be read
// counts as having it: loading the list then says what is wrong.
function givesIssuedDates(archiveDir: string, key: string): boolean {
  const entryDir = path.join(archiveDir, key);
  const metaPath = path.join(entryDir, 'meta.json');
  const meta = parseJsonObject(fs.readFileSync(metaPath, 'utf8'), metaPath) as { files?: ArchiveMeta['files'] };
  const { headers } = observeEntryHeader(entryDir, { files: meta.files });
  return headers === undefined || headers.some(header => DATE_OUTPUT_BY_RAW_HEADER.get(header) === ISSUED_DATE_OUTPUT);
}

// The issued dates of the named lists, read from the published files.
export function issuedDatesFromArchive(keys: readonly string[], archiveDir: string = defaultArchiveDir()): ListIssuedDates[] {
  const sources = new Map(collectOpenDataRegisterSources(archiveDir).map(source => [source.entry, source]));
  return keys.map((key) => {
    const source = sources.get(key);
    if (source === undefined) throw new Error(`archive/${key}: not one of the open-data lists, so its issued dates cannot be read`);
    return { key, issuedDates: givesIssuedDates(archiveDir, key) ? issuedDatesIn(emitEventDateClaims(source.load())) : [] };
  });
}

// Create and fill the table. Returns the number of rows.
export function fillIssuedDates(db: DatabaseSync, lists: readonly ListIssuedDates[]): number {
  db.exec(`CREATE TABLE licence_version_issued_dates (dataset TEXT, callsign TEXT, cleaned TEXT, ${ISSUED_DATE_OUTPUT} TEXT)`);
  const insert = db.prepare('INSERT INTO licence_version_issued_dates VALUES (?, ?, ?, ?)');
  let rows = 0;
  db.exec('BEGIN');
  for (const { key, issuedDates } of lists) {
    for (const { callsign, issuedDate } of issuedDates) {
      insert.run(key, callsign, cleanedCallsign(callsign), issuedDate);
      rows += 1;
    }
  }
  db.exec('COMMIT');
  db.exec('CREATE INDEX idx_issued_dates_callsign ON licence_version_issued_dates("callsign")');
  db.exec('CREATE INDEX idx_issued_dates_cleaned ON licence_version_issued_dates("cleaned")');
  db.exec(`CREATE INDEX idx_issued_dates_day ON licence_version_issued_dates("${ISSUED_DATE_OUTPUT}")`);
  return rows;
}
