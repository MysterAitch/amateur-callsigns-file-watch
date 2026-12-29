import * as fs from 'fs/promises';
import * as fsSync from 'fs';
import * as path from 'path';
import { parse } from 'csv-parse/sync';
import {
  type ArchiveMeta,
  type ArchivedFileMeta,
  type DiffSummary,
  calculateFileHash,
  logger,
  saveJsonFile,
  loadJsonFile,
} from './utils.ts';
import { DIRS } from './constants.ts';
import { scopeArchiveKeys } from './derived-entries.ts';
import { readSourceText } from './source-text.ts';

const ARCHIVE_DIR = DIRS.archive;

// Directory name for one publication. Prefers Ofcom's own publication date
// (human-meaningful, sorts chronologically); falls back to a supplied string
// when Ofcom-date is unavailable (reconstructed historical entries).
export function archiveKeyForDate(ofcomDateIso: string | undefined, fallback: string): string {
  return (ofcomDateIso && ofcomDateIso.trim()) || fallback;
}

// Parse Ofcom's human date (e.g. "23 June 2026", "4 June 2025") to ISO YYYY-MM-DD.
// Returns undefined for unparseable input rather than guessing.
export function parseOfcomHumanDate(input: string | undefined | null): string | undefined {
  if (!input) return undefined;
  const trimmed = input.trim();
  // e.g. "23 June 2026" or "4 June 2025"
  const m = trimmed.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (!m) return undefined;
  const day = parseInt(m[1], 10);
  const monthName = m[2].toLowerCase();
  const year = parseInt(m[3], 10);
  const months: Record<string, number> = {
    january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
    july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  };
  const month = months[monthName];
  if (!month || day < 1 || day > 31) return undefined;
  return `${year.toString().padStart(4, '0')}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
}

// Extract "Ofcom updated: 23 June 2026" from a commit message body.
export function extractOfcomDateFromCommitMessage(commitMsg: string): string | undefined {
  const m = commitMsg.match(/Ofcom updated:\s*([^,)]+)/i);
  if (!m) return undefined;
  return parseOfcomHumanDate(m[1]);
}

export interface CsvShape {
  columnCount: number;
  columnNames: string[];
  recordCount: number;
}

// Read a CSV file's shape (columns and record count) without loading the full
// dataset into memory more than once. Used both by live processing and by the
// historical migration script.
export function inspectCsvShape(filePath: string): CsvShape {
  const csvContent = readSourceText(filePath);
  const parsed = parse(csvContent, {
    columns: true,
    skip_empty_lines: true,
  }) as Array<Record<string, string>>;
  const columnNames = parsed.length > 0 ? Object.keys(parsed[0]) : [];
  return {
    columnCount: columnNames.length,
    columnNames,
    recordCount: parsed.length,
  };
}

export function computeCsvFileMeta(filePath: string, sortedBy?: string): ArchivedFileMeta {
  const bytes = fsSync.statSync(filePath).size;
  const sha256 = calculateFileHash(filePath);
  const shape = inspectCsvShape(filePath);
  const meta: ArchivedFileMeta = {
    bytes,
    sha256,
    format: 'csv',
    columnCount: shape.columnCount,
    columnNames: shape.columnNames,
    recordCount: shape.recordCount,
  };
  if (sortedBy) meta.sortedBy = sortedBy;
  return meta;
}

// The file the normaliser/validator/collector actually PARSE for an entry:
// the declared extract when one exists (a workbook's mechanical sheet
// extract, or a shape-only header fill of a CSV whose duplicate empty header
// names would collapse under parsing), else raw.csv. The verbatim publication
// (raw.csv or raw.xlsx) is always archived untouched; the extract is a
// hash-pinned mechanical projection of it, so parsing the extract never
// weakens the raw record. Several extracts are refused: nothing declares which
// sheet of a workbook holds the list, and the first may be a cover note.
export function parseSourceFileName(meta: Pick<ArchiveMeta, 'files'>): string {
  const extracts = Object.entries(meta.files ?? {}).filter(([, f]) => f.role === 'extract').map(([name]) => name);
  const [extract = 'raw.csv', ...others] = extracts;
  if (others.length > 0) throw new Error(`an entry declares several extracts and none as the one to read: ${extracts.join(', ')}`);
  return extract;
}

export function computeJsonFileMeta(filePath: string): ArchivedFileMeta {
  return {
    bytes: fsSync.statSync(filePath).size,
    sha256: calculateFileHash(filePath),
    format: 'json',
  };
}

// Materialise one archive entry: create archive/{key}/, write files, write meta.json.
// If an entry already exists at that key, its contents are overwritten - the caller
// is responsible for collision handling if that matters (see resolveArchiveKey).
export async function writeArchiveEntry(
  key: string,
  files: Record<string, string | Buffer>,
  meta: ArchiveMeta,
): Promise<string> {
  const dir = path.join(ARCHIVE_DIR, key);
  await fs.mkdir(dir, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    await fs.writeFile(path.join(dir, name), content);
  }
  await saveJsonFile(path.join(dir, 'meta.json'), meta);
  logger.info(`Wrote archive entry: ${dir}`);
  return dir;
}

// Handle the case where two publications end up wanting the same archive key
// (e.g. Ofcom re-publishes on the same date with different content). Appends a
// short content-hash suffix so both are preserved.
export function resolveArchiveKey(preferredKey: string, contentHash: string): string {
  const dir = path.join(ARCHIVE_DIR, preferredKey);
  if (!fsSync.existsSync(dir)) return preferredKey;
  const existingRawPath = path.join(dir, 'raw.csv');
  if (fsSync.existsSync(existingRawPath)) {
    const existingHash = calculateFileHash(existingRawPath);
    if (existingHash === contentHash) return preferredKey; // same content, safe to overwrite/no-op
  }
  return `${preferredKey}--${contentHash.slice(0, 8)}`;
}

export async function readArchiveMeta(key: string): Promise<ArchiveMeta | null> {
  const metaPath = path.join(ARCHIVE_DIR, key, 'meta.json');
  return loadJsonFile<ArchiveMeta>(metaPath);
}

// Open-data lane keys are publication dates, optionally content-hash
// suffixed on same-date collisions (2025-06-04--0a1b2c). Anything else
// under archive/ belongs to another lane (ADR 0004: archive/foi/) and must
// never surface here - a non-date key would hijack newest-entry logic
// (latest pointers, sweep coverage).
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}(--[0-9a-f]+)?$/;

// Returns archive keys in chronological order (lexicographic works because keys are
// ISO dates, optionally with content-hash suffix which orders stably within a date).
export function listArchiveKeys(): string[] {
  if (!fsSync.existsSync(ARCHIVE_DIR)) return [];
  return scopeArchiveKeys(fsSync.readdirSync(ARCHIVE_DIR)
    .filter(name => DATE_KEY_RE.test(name) && fsSync.statSync(path.join(ARCHIVE_DIR, name)).isDirectory())
    .sort());
}

// Copy the newest archive entry's raw.csv into the repo-root `latest-raw.csv`
// pointer file, and write `latest-meta.json` mirroring its meta. Sort/JSON
// derivatives are NOT copied - they are regenerated by process-csv.ts from the
// parsed records (which it has in memory anyway) and written directly to root.
//
// Rationale: per-publication sort derivatives inside archive/{key}/ have zero
// git-diff value because each archive entry is a brand-new directory on commit
// (there's nothing to diff against). All the git-diff readability of "what
// changed between publications" lives at latest-raw-sorted.csv, which IS
// modified on each publication. So we don't waste ~11 MB per publication
// archiving a sort variant that no consumer benefits from.
//
// Normalisation output (future) is a different case - normalisation logic
// evolves, so archive/{key}/normalised.csv preserves point-in-time output.
// Sort logic is stable, so the sort variant doesn't need archiving.
//
// The pointer filenames are supplied by the caller rather than read from a
// global, so this shared helper stays ignorant of any one source's paths - the
// owning source family passes its own pointer locations (see
// src/sources/ofcom-amateur/constants.ts).
export interface LatestPointerTargets {
  latestRawCsv: string;
  latestMeta: string;
}

export async function writeLatestPointers(key: string, pointers: LatestPointerTargets): Promise<void> {
  const src = path.join(ARCHIVE_DIR, key);
  const meta = await readArchiveMeta(key);
  if (!meta) {
    throw new Error(`Cannot write latest pointers: no meta.json at ${src}`);
  }

  await fs.copyFile(path.join(src, 'raw.csv'), pointers.latestRawCsv);
  await saveJsonFile(pointers.latestMeta, meta);
  logger.info(`Updated latest-raw.csv and latest-meta.json from archive/${key}`);
}

interface CsvRecord {
  [key: string]: string;
}

export interface DiffSummaryOptions {
  // Finds the callsign column of one publication and returns it as that
  // publication spells it; undefined (or a throw of its own) when it cannot
  // be determined. Supplied by the source family that owns the header names
  // and the shape of a callsign, so this module knows no publisher's. It is
  // given the records as well as the headers, for a finder that reads values.
  callsignColumnFor: (headers: readonly string[], records: CsvRecord[]) => string | undefined;
  // How many added and removed callsigns to keep as examples.
  sampleSize?: number;
}

// A parse that keeps the byte-order mark leaves it on the first header, so the
// same column can be spelt two ways in two publications. Names are compared
// without it; values are still read through the header as the file has it.
const columnName = (header: string): string => header.replace(/^\uFEFF/, '');

interface KeyedPublication {
  headers: string[];
  rowsByCallsign: Map<string, CsvRecord[]>;
}

// One publication's records grouped by callsign. Every row is kept, because a
// publication can list a callsign more than once (one archived file does so for
// 213 of them) and keeping only the last row seen would compare an arbitrary
// one of them.
//
// The callsign column is whatever the caller's finder determines, and there is
// no fallback to position.
// Matching on the first column took the licence class for the callsign when
// the first two columns of a real publication were swapped: 158,318 records
// reported as removed and 6 as added, with nothing to stop the run because the
// row count was unchanged. A file whose callsign column is not recognised
// cannot be matched to another at all, and a wrong figure that reads as
// licensing activity is worse than none.
function keyPublication(records: CsvRecord[], which: string, callsignColumnFor: DiffSummaryOptions['callsignColumnFor']): KeyedPublication {
  const rowsByCallsign = new Map<string, CsvRecord[]>();
  // No records means no header was seen, and there is nothing to key.
  if (records.length === 0) return { headers: [], rowsByCallsign };
  const headers = Object.keys(records[0]);
  const callsignColumn = callsignColumnFor(headers, records);
  if (callsignColumn === undefined) {
    throw new Error(
      `Cannot compare publications: no recognised callsign column in the ${which} among [${headers.map(columnName).join(', ')}]. ` +
      'Records are matched on the callsign column found by name, never by position.',
    );
  }
  for (const record of records) {
    const callsign = String(record[callsignColumn] ?? '');
    const rows = rowsByCallsign.get(callsign);
    if (rows === undefined) rowsByCallsign.set(callsign, [record]);
    else rows.push(record);
  }
  return { headers, rowsByCallsign };
}

// Compare the newest publication with the previous one, callsign by callsign.
// What each count means is stated once, on DiffSummary. Row order and column
// order are not differences: records are matched on the callsign column, found
// by name in each publication separately, and compared column by column by name.
export function buildDiffSummary(
  currentRecords: CsvRecord[],
  previousRecords: CsvRecord[] | null,
  previousArchiveKey: string | undefined,
  options: DiffSummaryOptions,
): DiffSummary {
  const sampleSize = options.sampleSize ?? 5;
  const summary: DiffSummary = {
    currentRecordCount: currentRecords.length,
  };
  if (previousArchiveKey) summary.previousArchiveKey = previousArchiveKey;
  if (!previousRecords) return summary;

  summary.previousRecordCount = previousRecords.length;

  const current = keyPublication(currentRecords, 'current publication', options.callsignColumnFor);
  const previous = keyPublication(
    previousRecords,
    previousArchiveKey ? `previous publication (${previousArchiveKey})` : 'previous publication',
    options.callsignColumnFor,
  );

  // The columns both publications have, each as the two files spell it.
  const previousHeaderByName = new Map(previous.headers.map(header => [columnName(header), header]));
  const currentNames = new Set(current.headers.map(columnName));
  const shared: Array<{ current: string; previous: string }> = [];
  const columnsAdded: string[] = [];
  for (const header of current.headers) {
    const previousHeader = previousHeaderByName.get(columnName(header));
    if (previousHeader === undefined) columnsAdded.push(columnName(header));
    else shared.push({ current: header, previous: previousHeader });
  }
  const columnsRemoved = previous.headers.map(columnName).filter(name => !currentNames.has(name));
  const columnSetDiffers = columnsAdded.length > 0 || columnsRemoved.length > 0;

  const sharedValues = (record: CsvRecord, side: 'current' | 'previous'): string =>
    JSON.stringify(shared.map(column => record[column[side]] ?? ''));
  // All of a callsign's rows, in an order that does not depend on the file's.
  const allRows = (rows: CsvRecord[], side: 'current' | 'previous'): string =>
    rows.map(record => sharedValues(record, side)).sort().join('\n');
  const sameSharedValues = (currentRows: CsvRecord[], previousRows: CsvRecord[]): boolean => {
    if (currentRows.length !== previousRows.length) return false;
    if (currentRows.length === 1) {
      return shared.every(column => (currentRows[0][column.current] ?? '') === (previousRows[0][column.previous] ?? ''));
    }
    return allRows(currentRows, 'current') === allRows(previousRows, 'previous');
  };

  let unchanged = 0;
  let columnSetChangedOnly = 0;
  let fieldChanged = 0;
  const added: string[] = [];
  const removed: string[] = [];

  for (const [callsign, currentRows] of current.rowsByCallsign) {
    const previousRows = previous.rowsByCallsign.get(callsign);
    if (previousRows === undefined) {
      added.push(callsign);
      continue;
    }
    if (!sameSharedValues(currentRows, previousRows)) fieldChanged++;
    else if (columnSetDiffers) columnSetChangedOnly++;
    else unchanged++;
  }
  for (const callsign of previous.rowsByCallsign.keys()) {
    if (!current.rowsByCallsign.has(callsign)) removed.push(callsign);
  }

  summary.unchanged = unchanged;
  summary.columnSetChangedOnly = columnSetChangedOnly;
  summary.fieldChanged = fieldChanged;
  summary.added = added.length;
  summary.removed = removed.length;
  // A publication with no records shows no header, so which columns it has is
  // not known and nothing is claimed about them.
  if (currentRecords.length > 0 && previousRecords.length > 0) {
    summary.columnsAdded = columnsAdded;
    summary.columnsRemoved = columnsRemoved;
  }
  if (added.length > 0) summary.sampleAdded = added.slice(0, sampleSize);
  if (removed.length > 0) summary.sampleRemoved = removed.slice(0, sampleSize);
  return summary;
}

// Read the previous archive entry's raw.csv (if any) as parsed records, for diffing.
// Returns { records, key } or null if there is no prior entry.
export function readPreviousArchiveRecords(excludingKey: string): { records: CsvRecord[]; key: string } | null {
  const keys = listArchiveKeys().filter(k => k !== excludingKey);
  if (keys.length === 0) return null;
  const previousKey = keys[keys.length - 1];
  const rawPath = path.join(ARCHIVE_DIR, previousKey, 'raw.csv');
  if (!fsSync.existsSync(rawPath)) return null;
  const content = readSourceText(rawPath);
  const records = parse(content, {
    columns: true,
    skip_empty_lines: true,
  }) as CsvRecord[];
  return { records, key: previousKey };
}
