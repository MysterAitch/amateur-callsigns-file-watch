import * as fsSync from 'fs';
import * as fs from 'fs/promises';
import * as crypto from 'crypto';
import * as util from 'util';
import './load-env.ts';
import type { DivergenceRecord } from './witness-agreement.ts';
import { parseJsonObject } from './json-shape.ts';

export interface FileMetadata {
  name: string;
  size: number;
  lastModified: string;
}

export interface CsvDownloadMetadata {
  url: string;
  // Absent where no date could be read from Ofcom's page. Never filled in from
  // the clock: it is recorded as what Ofcom said.
  ofcomReportedLastUpdate?: string;
  linkText: string;
}

export interface ProcessingMetadata {
  originalCsvSize: number;
  originalCsvHash: string;
  sortedCsvSize: number;
  sortedCsvHash: string;
  originalJsonSize: number;
  originalJsonHash: string;
  sortedJsonSize: number;
  sortedJsonHash: string;
  recordCount?: number;
  url?: string;
  ofcomLastUpdate?: string;
  linkText?: string;
}

// Per-file record inside an archive entry's meta.json.
export interface ArchivedFileMeta {
  // Declared byte length, cross-checked against fs.statSync(...).size by
  // validateArchiveEntry. Named to match the FOI lane's FoiFileDeclaration.bytes
  // (src/shared/foi-archive.ts) - the two schemas assert the identical concept
  // and had drifted to different names with no lane-semantic reason (#683).
  bytes: number;
  sha256: string;
  format?: 'csv' | 'json' | 'sqlite' | 'xlsx' | 'other';
  columnCount?: number;
  columnNames?: string[];
  recordCount?: number;
  // For sorted derivatives: name of the column the data is sorted on.
  sortedBy?: string;
  // Derivation role, mirroring the FOI lane's vocabulary: 'extract' marks a
  // mechanical, hash-pinned projection of a raw file that the normaliser
  // parses in its stead - a sheet extract of a raw workbook, or a shape-only
  // header fill of a CSV whose duplicate empty header names would otherwise
  // collapse under parsing. Absent on ordinary files.
  role?: 'extract';
  // For role 'extract': the raw file this was mechanically derived from.
  extractOf?: string;
  // For role 'extract': the tool that produced it (e.g. src/shared/xlsx-extract.ts).
  extractedBy?: string;
}

// Semantic diff of this publication vs the archive entry immediately preceding
// it in archive-key order AT THE MOMENT THIS META WAS WRITTEN.
//
// SNAPSHOT SEMANTICS - important caveat: this is a point-in-time snapshot, not
// a live view. If entries are later inserted between this one and its previous
// (e.g. a retroactively-discovered publication is dropped into archive/), the
// `previousArchiveKey` referenced here becomes stale relative to current
// archive chronology, but this meta.json is NOT rewritten. Consumers that need
// an authoritative up-to-date diff should re-derive it from the raw CSVs at
// read time, using whichever chronological definition they prefer (there are
// multiple: Ofcom publication date, our fetch date, git-commit date; they do
// not always agree). The persisted diff here is a convenience for notification
// bodies and casual inspection - not a source of truth.
//
// Because of the above ambiguity, diff summaries are NOT computed for
// reconstructed-from-git-history entries: their "previous" is inferred from a
// mixed axis (Ofcom-date and commit-date) that can misorder relative to
// real-world chronology, and the resulting numbers may actively mislead.
// Historical entries get their record counts recorded but no diff.
//
// Sample arrays are capped for readability; the two archive entries themselves
// are the authoritative record.
//
// WHAT THE COUNTS COUNT. `added` and `removed` are callsigns in one publication
// and not the other. A callsign in both falls into exactly one of three, which
// therefore sum to the callsigns the publications share:
//   unchanged            - the same columns, and the same values in them
//   columnSetChangedOnly - the two publications' columns differ, and every
//                          value in the columns both have is the same
//   fieldChanged         - a value differs in a column both have, whether or
//                          not the columns differ as well
// The three are kept apart because a publication that adds a column changes
// every record, and one figure cannot say both that and how many records had a
// value altered. The counts are of callsigns, so where a publication lists a
// callsign more than once they sum to fewer than its record count.
//
// TWO GENERATIONS ARE STORED, told apart by `columnSetChangedOnly`. A summary
// without it was written when any difference at all, a column the other file
// lacked included, counted as `fieldChanged`: the entry of 22 September 2026,
// the first after a column was added, stores 0 unchanged and 158,054
// fieldChanged where 6,259 records had a value altered. A summary with it uses
// the definitions above. `unchanged` is "nothing differs" in both, with two
// things the earlier generation got wrong besides: it read a header spelt with
// a byte-order mark in one file and without in the other as two columns (the
// June 2026 file's first header carries the mark and September's does not),
// and for a callsign listed more than once it compared only the last row of
// each file.
//
// `columnsAdded` and `columnsRemoved` name the columns the current publication
// has and the previous lacks, and the reverse, without any byte-order mark. A
// renamed column appears once in each: no rename is inferred from the values.
// Both are absent where either publication has no records, because a file with
// no records shows no header to compare.
export interface DiffSummary {
  previousArchiveKey?: string;
  previousRecordCount?: number;
  currentRecordCount: number;
  unchanged?: number;
  columnSetChangedOnly?: number;
  fieldChanged?: number;
  added?: number;
  removed?: number;
  columnsAdded?: string[];
  columnsRemoved?: string[];
  sampleAdded?: string[];
  sampleRemoved?: string[];
}

// Options fed to runScrape by the scheduled orchestrator to enable the
// courtesy ?v= fast-path: if the CSV URL's version parameter hasn't changed
// since we last successfully downloaded, and our last verification was
// recent, we skip the ~11 MB download entirely (just fetch the small HTML
// index).
//
// If all three lastKnown* fields are undefined, runScrape treats the state as
// fresh (first run) and does a normal download. That's the migration-safe
// default - existing invocations that don't pass options behave exactly as
// they did before this feature was added.
export interface ScrapeOptions {
  lastKnownV?: string;
  lastKnownVContentHash?: string;
  lastKnownVVerifiedAt?: string; // ISO
  verificationIntervalDays?: number; // default 7
  // The file last downloaded under lastKnownV was refused, not accepted. What
  // that changes is on decideVerifiedDownload.
  lastKnownVWasRefused?: boolean;
}

// Outcome of runScrape - describes which of the four possible paths it took
// so the orchestrator can update state and decide whether to run process.
//
// downloaded         - v changed (or first-run) -> fresh CSV promoted into staging path
// fast-path-skipped  - v unchanged, verification is fresh -> no download; staging path unchanged
// verified-unchanged - v unchanged, verification stale -> downloaded, hash still matches state
// anomaly-detected   - v unchanged but downloaded content differs from state hash. Staging
//                      path is NOT overwritten in this case; the previous good CSV is preserved.
export interface ScrapeResult {
  action: 'downloaded' | 'fast-path-skipped' | 'verified-unchanged' | 'anomaly-detected';
  currentV?: string;
  contentHash?: string; // sha256 of the raw CSV; present for downloaded/verified/anomaly
  anomalyMessage?: string; // present only for anomaly-detected
}

// Outcome of running the process step - what the caller (scheduled-run
// orchestrator) needs to know to compose git commits and ntfy notifications.
export interface ProcessResult {
  // The archive key that now corresponds to the current raw CSV, whether newly
  // created or matched from a prior entry.
  archiveKey: string;
  // True iff processing created a new archive/{key}/ directory; false if the
  // raw content was already archived and only latest-* pointers were refreshed.
  wasNewArchiveEntry: boolean;
  recordCount: number;
  diffSummary?: DiffSummary;
  ofcomReportedUpdate?: string;
  // How the callsign column was found, where this run read the publication.
  callsignColumnIdentifiedBy?: 'title' | 'values';
}

// meta.json for one archive/{key}/ entry. schemaVersion lets us evolve the shape
// without a big-bang migration - readers check the version and adapt.
export interface ArchiveMeta {
  schemaVersion: 1;
  sourceKey: string;
  // 'live' entries were fetched by the current codebase; 'reconstructed-from-git-history'
  // entries were materialised retroactively from prior git blobs;
  // 'reconstructed-from-prior-download' entries were imported from downloads the
  // maintainer retained outside this repository; 'recovered-from-web-archive'
  // entries were retrieved verbatim from a public web archive's capture of the
  // publication (Internet Archive Wayback, UK Government Web Archive) - the
  // capture and replay coordinates live in witnesses[]. Non-live entries may be
  // missing fields (sourceUrl, ?v= value, etc.) that only live fetches capture,
  // and their fetchedAt records the import/retrieval time - reconstructionNotes
  // carries what is known about when and how the bytes were originally obtained.
  provenance: 'live' | 'reconstructed-from-git-history' | 'reconstructed-from-prior-download' | 'recovered-from-web-archive';
  // INTENDED scope of the raw record as published: complete=true means the
  // publisher presented it as the full dataset (e.g. Ofcom's opendata
  // export), complete=false means it is knowingly partial (e.g. an FOI
  // response scoped to a subset of licences, or a visibly truncated
  // publication). Consumers aggregating or diffing across entries must not
  // read missing rows in a partial entry as revocations - they are scope,
  // not change; scopeNotes says what a partial view covers.
  //
  // Deliberately about intent, NOT verified quality (the field name says so):
  // an intended-complete export can still carry data-quality defects (blank
  // fields, suspected missing records) - those are a separate observation
  // axis, not a reason to mark coverage incomplete. Supplied at intake:
  // automatically for opendata exports, at ratification for holding-pen
  // material.
  intendedCoverage?: IntendedCoverage;
  sourceUrl?: string;
  sourceVersionParam?: string;
  ofcomReportedUpdate?: string;
  ofcomReportedUpdateIso?: string;
  fetchedAt: string;
  linkText?: string;
  // For reconstructed entries only: the commit these files were extracted from.
  gitCommitSha?: string;
  reconstructionNotes?: string;
  // Optional explicit converter binding (the FOI lane's model): the default is
  // the lane's registered converter with header auto-detection; an entry whose
  // shape auto-detection cannot distinguish (identical headers, different date
  // rendering) binds its variant here. Verified against the actual headers at
  // conversion time - a wrong binding fails as loudly as an unknown shape.
  converter?: { script?: string; variant?: string };
  // Present only where intake recognised no column title and found the
  // callsign column by its values instead (callsign-column.ts): the header it
  // took, as published. The shape of such a publication is new, so the entry
  // says how it was read.
  callsignColumn?: { name: string; identifiedBy: 'values' };
  // The publication's own URL on the publisher's site (the FOI lane's
  // vocabulary): for recovered-from-web-archive entries this is the ORIGINAL
  // Ofcom URL the archive captured, while witnesses[] carries the capture.
  publicationUrl?: string;
  // Independent copies of this publication and where each was obtained -
  // channel (e.g. 'wayback', 'ukgwa', 'live'), the retrieval/replay URL, and
  // when it was fetched. The FOI lane records these per file; the open-data
  // lane's entry is a single publication, so they sit at entry level.
  //
  // sha256 is the hash of the bytes THAT witness served (#618 increment 3):
  // present where the copy's bytes are verifiable from what the mirror holds,
  // absent where the witness is a location only (citation-grade). Agreement is
  // DERIVED ON READ (src/shared/witness-agreement.ts), never stored.
  // originalFilename records the name the copy carried at its source (#619) -
  // provenance the held filename may have sanitised away.
  witnesses?: { channel: string; url: string; fetchedAt: string; sha256?: string; originalFilename?: string; note?: string }[];
  // Structured records of copies claiming to be this publication that DIFFER
  // from the held copy (#618 increment 4 / #619). A divergent witness (its
  // sha256 matches no held copy) must be paired here, else validation fails.
  // Empty/absent when every witnessed copy is byte-identical to a held one.
  divergences?: DivergenceRecord[];
  files: Record<string, ArchivedFileMeta>;
  diffSummary?: DiffSummary;
  // The verbatim header line(s) of raw.csv (terminators excluded) - makes
  // the line accounting fully explicit: every physical raw line is exactly
  // one of header / data row / ignored line. An array so a future source
  // with multi-row headers (title rows, the FOI-lane preamble pattern)
  // fits without a schema change; today's exports always have exactly one.
  // Written by the retired derivation lane (frozen baseline entries); byte-verified by validate:data, so
  // header drift in a re-fetch is loudly visible. (columnNames records the
  // PARSED header; this records the bytes.)
  headerLines?: { line: number; content: string }[];
  // Raw lines excluded from normalisation as non-data (blank separators,
  // export footers, generated-by stamps) - enumerated against the immutable
  // raw.csv so nothing is dropped silently and the count invariant
  // (raw lines = 1 header + normalised rows + ignored lines) is exact.
  // Written by the retired derivation lane, curated by hand since; absent when the export is clean; every
  // entry re-verified by validate:data (byte match + must-not-be-data).
  ignoredLines?: IgnoredRawLine[];
  // VERIFIED-QUALITY observations - the axis intendedCoverage always
  // promised to keep separate. intendedCoverage records the publisher's
  // INTENT (never retro-edited); this records what we have since found
  // about the data's actual quality. Hand-curated and cited, reviewed like
  // reference data. A coverageAffecting observation means the publication
  // silently omits records it claims to include (the confirmed 2025-06-04
  // blank-product filter) - consumers must then treat its absences like a
  // declared-partial's: not evidence.
  qualityObservations?: QualityObservation[];
}

export interface IntendedCoverage {
  complete: boolean;
  scopeNotes?: string;
  // Of a list that set out to be a part: that the part has every Allocated
  // callsign in it, so it can be counted beside whole lists for that.
  everyAllocated?: true;
}

export interface QualityObservation {
  // ISO date the observation was made (not the data's vintage).
  observedAt: string;
  // One-sentence finding about the data's actual quality.
  statement: string;
  // How it was established: the arithmetic, a link, or an issue reference.
  evidence: string;
  // True when the observation means the publication omits records it
  // claims to include - such absences are not evidence (as for a
  // declared-partial). Absent/false = a quality note that does not affect
  // how absence should be read.
  coverageAffecting?: boolean;
  // What is left out, for a reader. The statement is for whoever keeps the
  // archive, and is too long for a page's note.
  leavesOut?: LeavesOut;
}

export interface LeavesOut {
  // Completes "leaves out ...", with no full stop.
  what: string;
  // The letter that every callsign left out has in it, where one letter is what
  // they share: a callsign's own page can then say why it is missing.
  letter?: string;
  // Set where no Allocated callsign is known to be missing, bar a handful, so
  // that the list can still be counted beside whole ones for that. Visitors'
  // do not count against it: they are in no series, and that is what is counted
  // (src/ci/allocated-over-time.ts). Never false:
  // where more are missing, or nobody has looked, it is left out.
  everyAllocated?: true;
}

export interface IgnoredRawLine {
  // 1-based physical line number in raw.csv.
  line: number;
  // The verbatim line without its terminator (CR/LF are serialisation).
  content: string;
  reason: string;
}

// A column a converter deliberately does not carry into a normalised
// projection, VERIFIED against the actual raw values rather than merely
// declared present (issue #577 - mirrors ignoredLines' byte verification
// against raw.csv, so an ignored column gets the same non-negotiable
// transparency guarantee an ignored LINE already has):
//  - 'empty' asserts blank on every row - the converter fails loudly if any
//    row carries a value, so a future export that starts populating the
//    column cannot be silently dropped.
//  - 'constant' asserts one fixed discriminator value on every row - fails
//    loudly if the column varies (a "constant" that starts varying is a
//    genuinely new assertion, not still the same ignorable furniture).
//  - 'content-bearing' declares the column carries genuine, varying per-row
//    data that is deliberately not projected (e.g. positional PDF-layout
//    provenance) - never value-verified, since by definition there is no
//    fixed shape to check, but the human-authored `note` puts the decision
//    to drop it on the record rather than leaving it merely implied by its
//    absence from the output.
//  - 'event-date' declares a column of dates that has no output column but is
//    carried as a dated event under `output`, the name that decides its event
//    kind. Not checked here: the reader of the dates parses every cell and
//    fails on one it cannot read.
export type IgnoredColumnVerification =
  | { kind: 'empty' }
  | { kind: 'constant'; value: string }
  | { kind: 'content-bearing'; note: string }
  | { kind: 'event-date'; output: string; note: string };

export interface IgnoredColumnSpec {
  // Exact raw header name (matched like every other column, by NAME).
  column: string;
  verification: IgnoredColumnVerification;
}

// Checks one declared ignored-column verification against the records a
// converter actually parsed, throwing on the first row that contradicts it.
// Shared by the FOI lane (src/shared/foi-normalise.ts) and the open-data lane
// (src/sources/ofcom-amateur/normalise.ts) so both get the identical
// fail-loud guarantee from one implementation. `sourceLabel` names the file
// or variant being checked, for the error message only.
export function verifyIgnoredColumn(spec: IgnoredColumnSpec, records: readonly Record<string, string>[], sourceLabel: string): void {
  const { column, verification } = spec;
  if (verification.kind === 'content-bearing' || verification.kind === 'event-date') return;
  for (let i = 0; i < records.length; i++) {
    const value = records[i][column] ?? '';
    if (verification.kind === 'empty') {
      if (value !== '') {
        throw new Error(`${sourceLabel}: ignored column "${column}" is declared empty but data row ${i + 1} carries ${JSON.stringify(value)} - a column that has started carrying data must not be silently dropped (re-declare it "constant" or "content-bearing" after review)`);
      }
    } else if (value !== verification.value) {
      throw new Error(`${sourceLabel}: ignored column "${column}" is declared constant ${JSON.stringify(verification.value)} but data row ${i + 1} carries ${JSON.stringify(value)} - a "constant" column that has started varying must not be silently dropped (re-declare it "content-bearing" after review)`);
    }
  }
}

export const logger = {
  debug: (message: string, ...args: unknown[]): void => {
    if (process.env.DEBUG) {
      console.debug(`[${new Date().toISOString()}] [DEBUG] ${message}`, ...args);
    }
  },
  info: (message: string, ...args: unknown[]): void => {
    console.log(`[${new Date().toISOString()}] [INFO] ${message}`, ...args);
  },
  warn: (message: string, ...args: unknown[]): void => {
    console.warn(`[${new Date().toISOString()}] [WARNING] ${message}`, ...args);
  },
  // error accepts unknown because caught values are unknown - callers pass
  // whatever they caught without narrowing ceremony.
  error: (message: string, error: unknown = null, ...args: unknown[]): void => {
    console.error(`[${new Date().toISOString()}] [ERROR] ${message}`, ...args);
    if (error !== null && error !== undefined && process.env.DEBUG) {
      console.error(util.inspect(error, { depth: null, colors: true }));
    }
  }
};

export function calculateFileHash(filePath: string): string {
  try {
    const fileBuffer = fsSync.readFileSync(filePath);
    const hashSum = crypto.createHash('sha256');
    hashSum.update(fileBuffer);
    return hashSum.digest('hex');
  } catch (error) {
    logger.error(`Failed to calculate hash for ${filePath}`, error);
    throw new Error(`Hash calculation failed: ${errorMessage(error)}`);
  }
}

export function getFileMetadata(pattern: string | RegExp | null = null): FileMetadata[] {
  try {
    const matchPattern = pattern || /amateur-callsigns|metadata/;

    const files = fsSync.readdirSync('.')
      .filter(file => file.match(matchPattern))
      .map(file => {
        const stats = fsSync.statSync(file);
        return {
          name: file,
          size: stats.size,
          lastModified: stats.mtime.toISOString()
        };
      });
    return files;
  } catch (error) {
    logger.error('Error getting file information', error);
    return [];
  }
}

export async function loadJsonFile<T>(filePath: string): Promise<T | null> {
  try {
    if (!fsSync.existsSync(filePath)) {
      logger.warn(`File does not exist: ${filePath}`);
      return null;
    }
    const content = await fs.readFile(filePath, 'utf8');
    return parseJsonObject(content, filePath) as T;
  } catch (error) {
    logger.error(`Error loading JSON file ${filePath}`, error);
    return null;
  }
}

// Caught values are unknown (anything can be thrown); this is the single
// sanctioned way to get a printable message out of one.
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// Single serialisation convention for every JSON file this project writes:
// 2-space indent, trailing newline. Byte-level agreement between writers is
// load-bearing - validateLatestPointers compares latest-meta.json against the
// newest entry's meta.json by hash, so two writers with different conventions
// would produce spurious mismatches and diff churn.
export function serialiseJson<T>(data: T): string {
  return JSON.stringify(data, null, 2) + '\n';
}

export async function saveJsonFile<T>(filePath: string, data: T): Promise<boolean> {
  try {
    await fs.writeFile(filePath, serialiseJson(data));
    logger.debug(`Successfully saved JSON to ${filePath}`);
    return true;
  } catch (error) {
    logger.error(`Error saving JSON file ${filePath}`, error);
    return false;
  }
}

// Sync sibling for callers in synchronous pipelines.
// Throws on failure rather than returning false - sweep callers convert the
// throw into a per-entry failure report.
export function saveJsonFileSync<T>(filePath: string, data: T): void {
  fsSync.writeFileSync(filePath, serialiseJson(data));
}

// sha256 of in-memory content - the sibling of calculateFileHash for content
// that is already in memory (avoids re-reading a file just written).
export function calculateContentHash(content: string | Buffer): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

export function fileExistsAndNotEmpty(filePath: string): boolean {
  try {
    if (!fsSync.existsSync(filePath)) {
      return false;
    }
    const stats = fsSync.statSync(filePath);
    return stats.size > 0;
  } catch (error) {
    logger.error(`Error checking file ${filePath}`, error);
    return false;
  }
}

export function formatFileSize(bytes: number, decimals: number = 2): string {
  if (bytes === 0) return '0 Bytes';

  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];

  const i = Math.floor(Math.log(bytes) / Math.log(k));

  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}
