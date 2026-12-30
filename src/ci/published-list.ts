/**
 * One of the lists of callsigns that Ofcom publishes, read from the archive for
 * a page that counts or names what is in it.
 *
 * WHAT IT REFUSES. A list whose callsign, status, or start-date column we cannot
 * name; a start date that does not read as a date, which would otherwise pass as
 * no date at all; and a dataset list with no whole list that Ofcom published.
 */

import * as fs from 'fs';
import * as path from 'path';
import { parse } from 'csv-parse/sync';
import { parseSourceFileName } from '../shared/archive.ts';
import { parseJsonObject } from '../shared/json-shape.ts';
import { readSourceText } from '../shared/source-text.ts';
import { errorMessage, type ArchiveMeta } from '../shared/utils.ts';
import { observeEntryHeader } from '../sources/ofcom-amateur/detect-variant.ts';
import { mappingForVariant, parseOpenDataDate, rawColumnForCanonical } from '../sources/ofcom-amateur/normalise.ts';
import { newestWholeRegister } from './build-home-holdings.ts';
import { readDatasets } from './build-v1-files.ts';

export interface PublishedRow {
  callsign: string;
  status: string;
  /** The licence version's original start date as yyyy-mm-dd, or empty where the list gives none. */
  start: string;
}

export interface PublishedList<Row = PublishedRow> {
  entry: string;
  date: string;
  /** What the list is known to leave out, in words, or null. */
  leavesOut: string | null;
  /** The letter in every callsign it leaves out, where they have one in common. */
  leavesOutLetter: string | null;
  rows: Row[];
}

/** Every row of one of Ofcom's published lists, with its callsign as the file has it. */
export function readOpenDataRows(entry: string, archive = 'archive'): PublishedRow[] {
  const dir = path.join(archive, entry);
  const metaPath = path.join(dir, 'meta.json');
  const meta = parseJsonObject(fs.readFileSync(metaPath, 'utf8'), metaPath) as ArchiveMeta;
  const { variant } = observeEntryHeader(dir, { files: meta.files });
  const mapping = variant === undefined ? undefined : mappingForVariant(variant);
  if (variant === undefined || mapping === undefined) throw new Error(`published-list: ${entry} has columns that we do not know`);
  const callsign = rawColumnForCanonical(mapping, 'callsign');
  const status = rawColumnForCanonical(mapping, 'status');
  const start = rawColumnForCanonical(mapping, 'licence_version_original_start_date');
  if (callsign === undefined || status === undefined || start === undefined) throw new Error(`published-list: ${entry} has no callsign, status, or start date column that we can name`);
  const records = parse(readSourceText(path.join(dir, parseSourceFileName(meta))), { columns: true, skip_empty_lines: true, bom: true }) as Record<string, string>[];
  return records.map((r) => {
    try {
      const day = r[start].trim() === '' ? '' : parseOpenDataDate(r[start], variant).iso.slice(0, 10);
      return { callsign: r[callsign], status: r[status].trim(), start: day };
    } catch (err) {
      throw new Error(`published-list: ${entry}: the start date of ${r[callsign]}: ${errorMessage(err)}`, { cause: err });
    }
  });
}

/** The newest whole list Ofcom published, of those the built site has. */
export function newestPublishedList(siteRoot: string): PublishedList {
  // Of the lists Ofcom publishes: one released on request has other columns, and
  // a newer one must not stop the build.
  const published = readDatasets(siteRoot).filter((d) => d.lane === 'open-data');
  const newest = newestWholeRegister(published);
  const found = published.find((d) => d === newest);
  if (found === undefined || found.vintage === null) throw new Error('published-list: the dataset list has no whole list that Ofcom published');
  const omits = (found.coverageNote ?? '') === '' ? null : found.leavesOut?.what ?? 'some callsigns';
  return { entry: found.entry, date: found.vintage, leavesOut: omits, leavesOutLetter: omits === null ? null : found.leavesOut?.letter ?? null, rows: readOpenDataRows(found.entry) };
}
