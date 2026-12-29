import * as fs from 'fs';
import * as path from 'path';
import { calculateFileHash, serialiseJson } from '../../shared/utils.ts';

// A publication that was downloaded and refused: kept, and not processed.
//
// The staged download is the only copy of a refused publication, and the next
// download overwrites it. So a publication the rules do not fit (KeptReason)
// is copied, byte for byte and with its hash, to a directory the run then
// sends to GitHub on a branch of its own (scheduled-run.ts). Nothing reads
// either place back: a kept publication waits for a person, and for
// processing rules that fit it.

// On the fetch host. Ignored by git, so that the copy is neither an
// unexpected local change nor part of the next publication's commit.
export const KEPT_LOCAL_DIR = '.kept-publications';

// On the branch that carries it to GitHub. Deliberately outside archive/ and
// not one of the publication files: the data sweep enables auto-merge only for
// a branch that changes nothing but those (data-sweep.yml), so a branch adding
// a file here is opened for a person and is never merged by itself; and the
// archive's readers list archive/ alone, so nothing takes it for an entry.
export const KEPT_BRANCH_DIR = 'kept-publications';

export const KEPT_RAW_NAME = 'raw.csv';
export const KEPT_RECORD_NAME = 'refusal.json';

// 'none': no callsign column could be determined. 'several': more than one
// could. 'unreadable': its bytes are not text the mirror can read
// (SourceTextUnreadable), so nothing in it was looked at.
export type KeptReason = 'none' | 'several' | 'unreadable';

// What refusal.json holds beside the bytes.
export interface KeptPublicationRecord {
  schemaVersion: 1;
  sha256: string;
  sizeBytes: number;
  reason: KeptReason;
  // In counts and positions, with none of the publisher's text.
  detail: string;
  keptAt: string;
  // This and the header are absent where the file could not be read.
  recordCount?: number;
  // The header as published, for whoever writes the rules for it.
  columnNames?: string[];
  sourceUrl?: string;
  sourceVersionParam?: string;
  ofcomReportedUpdate?: string;
}

// The name a kept publication goes by, in its directory and its branch: the
// start of its hash, so the same bytes are always the same name.
export function keptName(sha256: string): string {
  return sha256.slice(0, 12);
}

// Thrown in place of processing. It is an outcome and not a failure of the
// run: the caller sends the kept copy on, says so once, and treats the window
// as done, where a failure would be tried again on every tick.
export class PublicationKept extends Error {
  readonly record: KeptPublicationRecord;
  // Where the copy and its record are, relative to the checkout.
  readonly directory: string;

  constructor(record: KeptPublicationRecord, directory: string) {
    super(`The publication was kept and not processed. ${record.detail}`);
    this.name = 'PublicationKept';
    this.record = record;
    this.directory = directory;
  }
}

// Copies the staged bytes to the kept directory, with their record, and throws
// PublicationKept. The copy is hashed after it is written and must match: a
// copy that differs is not the publication, and saying it was kept would be
// false.
export function keepRefusedPublication(
  stagedPath: string,
  refusal: { reason: KeptReason; message: string },
  facts: Pick<KeptPublicationRecord, 'recordCount' | 'columnNames' | 'sourceUrl' | 'sourceVersionParam' | 'ofcomReportedUpdate'>,
): never {
  const sha256 = calculateFileHash(stagedPath);
  const directory = path.join(KEPT_LOCAL_DIR, keptName(sha256));
  fs.mkdirSync(directory, { recursive: true });
  const copy = path.join(directory, KEPT_RAW_NAME);
  fs.copyFileSync(stagedPath, copy);
  const copied = calculateFileHash(copy);
  if (copied !== sha256) {
    throw new Error(`A refused publication could not be kept: the copy's sha256 is ${copied}, and the download's is ${sha256}.`);
  }
  const record: KeptPublicationRecord = {
    schemaVersion: 1,
    sha256,
    sizeBytes: fs.statSync(copy).size,
    reason: refusal.reason,
    detail: refusal.message,
    keptAt: new Date().toISOString(),
    ...facts,
  };
  fs.writeFileSync(path.join(directory, KEPT_RECORD_NAME), serialiseJson(record));
  throw new PublicationKept(record, directory);
}
