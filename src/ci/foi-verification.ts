/**
 * FOI-lane derivation verification (issue #149 item 1; converted from the
 * daily sweep by #447): for every FOI entry this re-executes the full
 * derivation chain from the committed bytes and verifies it reproduces the
 * committed derivatives byte-for-byte:
 *
 *   - workbook extracts (those `extractedBy` a tool in WORKBOOK_EXTRACTORS) are
 *     re-derived from their `extractOf` workbook;
 *   - normalised files are re-derived by the entry's authored converter
 *     binding ({script, variant} in meta.json).
 *
 * This is VERIFY ONLY - no writeback: in the FOI lane a converter change
 * must regenerate its outputs in the same reviewed PR, so drift here can
 * only mean environment divergence or archive corruption. The whole-lane
 * verification runs as a CI test on EVERY pull request and push
 * (foi-verification.test.ts) - a strictly tighter cadence than the retired
 * daily schedule, since the committed bytes it polices can only change via a
 * merge, and every merge runs it. Entries that legitimately have nothing to
 * derive are reported honestly rather than omitted: `record-only` (no
 * dataset - not-held/referral responses), `raw-only` (dataset present, no
 * converter yet), and transcription-backed extracts (attested, not
 * mechanically re-derivable).
 */

import * as fs from 'fs';
import * as path from 'path';
import { convertFoiEntry } from '../shared/foi-normalise.ts';
import { extractOldWorkbook } from '../shared/xls-extract.ts';
import { extractWorkbook, toCsvBytes, extractFileNameFor, type ExtractedSheet } from '../shared/xlsx-extract.ts';
import { errorMessage } from '../shared/utils.ts';
import { type FoiFileDeclaration, readFoiEntryMeta } from '../shared/foi-archive.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
export const FOI_ARCHIVE_DIR = path.join(REPO_ROOT, 'archive', 'foi');

// The tool an extract says made it, and how to run that tool again.
const WORKBOOK_EXTRACTORS: ReadonlyMap<string, (workbook: Buffer) => ExtractedSheet[]> = new Map([
  ['src/shared/xlsx-extract.ts', (workbook: Buffer) => extractWorkbook(workbook)],
  ['src/shared/xls-extract.ts', extractOldWorkbook],
]);

export interface FoiEntryReport {
  entryKey: string;
  classes: string[];
  // 'verified' | 'record-only' | 'raw-only' | 'drift' | 'failed'
  state: string;
  note: string;
}

export interface FoiVerificationReport {
  entries: FoiEntryReport[];
  failed: FoiEntryReport[];
}

// Re-derives every mechanically-extracted file in the entry and returns the
// list of drifted file names (committed bytes differ from re-derivation).
function verifyExtracts(entryDir: string, files: Record<string, FoiFileDeclaration>): { drifted: string[]; verified: number } {
  const byWorkbook = new Map<string, { names: Set<string>; extract: (workbook: Buffer) => ExtractedSheet[] }>();
  for (const [name, decl] of Object.entries(files)) {
    const extract = decl.role === 'extract' ? WORKBOOK_EXTRACTORS.get(decl.extractedBy ?? '') : undefined;
    if (extract === undefined) continue;
    if (decl.extractOf === undefined) throw new Error(`${name}: mechanical extract with no extractOf`);
    const workbook = byWorkbook.get(decl.extractOf) ?? { names: new Set<string>(), extract };
    byWorkbook.set(decl.extractOf, workbook);
    workbook.names.add(name);
  }

  const drifted: string[] = [];
  let verified = 0;
  for (const [workbook, { names: declaredNames, extract }] of byWorkbook) {
    const produced = new Set<string>();
    for (const sheet of extract(fs.readFileSync(path.join(entryDir, workbook)))) {
      if (sheet.rows === null) continue;
      const name = extractFileNameFor(sheet);
      produced.add(name);
      if (!declaredNames.has(name)) {
        drifted.push(`${name} (extracted but not declared in meta)`);
        continue;
      }
      const committed = fs.readFileSync(path.join(entryDir, name));
      if (toCsvBytes(sheet.rows).equals(committed)) verified += 1;
      else drifted.push(name);
    }
    for (const name of declaredNames) {
      if (!produced.has(name)) drifted.push(`${name} (declared but no longer extractable)`);
    }
  }
  return { drifted, verified };
}

// Re-runs the entry's authored converter and returns drifted output names.
function verifyConversions(entryDir: string, variant: string, files: Record<string, FoiFileDeclaration>): { drifted: string[]; verified: number } {
  const drifted: string[] = [];
  let verified = 0;
  const produced = new Set<string>();
  for (const result of convertFoiEntry(entryDir, variant)) {
    produced.add(result.outputFileName);
    if (files[result.outputFileName] === undefined) {
      drifted.push(`${result.outputFileName} (derived but not declared in meta)`);
      continue;
    }
    const committed = fs.readFileSync(path.join(entryDir, result.outputFileName), 'utf8');
    if (result.csv !== committed) {
      drifted.push(result.outputFileName);
      continue;
    }
    // A byte-identical re-derivation already implies matching row counts (the
    // rendered CSV is a pure function of the row array), so this can only
    // trip on a stale hand-edit of recordCount alone - still worth catching
    // explicitly and naming (#683: the persisted count this now guards).
    const declaredCount = files[result.outputFileName]?.recordCount;
    if (declaredCount !== undefined && declaredCount !== result.recordCount) {
      drifted.push(`${result.outputFileName} (recordCount: meta declares ${declaredCount}, converter produced ${result.recordCount})`);
      continue;
    }
    verified += 1;
  }
  for (const [name, decl] of Object.entries(files)) {
    if (decl.role === 'normalised' && !produced.has(name)) {
      drifted.push(`${name} (declared normalised but not produced by the converter)`);
    }
  }
  return { drifted, verified };
}

function verifyEntry(archiveDir: string, entryKey: string): FoiEntryReport {
  const entryDir = path.join(archiveDir, entryKey);
  const meta = readFoiEntryMeta(archiveDir, entryKey);
  const classes = meta.datasetClasses ?? [];
  const files = meta.files ?? {};

  try {
    const extracts = verifyExtracts(entryDir, files);
    const transcriptions = Object.values(files)
      .filter(decl => decl.role === 'extract' && decl.extractedBy === undefined).length;
    const notes: string[] = [];
    if (extracts.verified > 0) notes.push(`${extracts.verified} extract(s) re-derived byte-identical`);
    if (transcriptions > 0) notes.push(`${transcriptions} transcription extract(s) (attested, not re-derivable)`);
    const ofFilesNotKept = Object.values(files)
      .filter(decl => decl.extractOf !== undefined && Object.hasOwn(meta.filesNotKept ?? {}, decl.extractOf)).length;
    if (ofFilesNotKept > 0) notes.push(`${ofFilesNotKept} extract(s) not re-derived: made from a file the archive does not keep`);

    const variant = meta.converter?.variant;
    if (typeof variant === 'string') {
      const conversions = verifyConversions(entryDir, variant, files);
      const drifted = [...extracts.drifted, ...conversions.drifted];
      if (drifted.length > 0) {
        return { entryKey, classes, state: 'drift', note: `DRIFT: ${drifted.join('; ')}` };
      }
      notes.unshift(`${conversions.verified} normalised file(s) re-derived byte-identical (variant ${variant})`);
      return { entryKey, classes, state: 'verified', note: notes.join('; ') };
    }

    if (extracts.drifted.length > 0) {
      return { entryKey, classes, state: 'drift', note: `DRIFT: ${extracts.drifted.join('; ')}` };
    }
    const hasDataFiles = Object.values(files).some(decl => decl.role === 'data' || decl.role === 'data-container');
    if (!hasDataFiles) {
      const flavour = meta.outcome === 'not held' ? 'not held' : 'no dataset bytes recovered';
      return { entryKey, classes, state: 'record-only', note: [flavour, ...notes].join('; ') };
    }
    return { entryKey, classes, state: 'raw-only', note: ['dataset present, no converter authored', ...notes].join('; ') };
  } catch (err) {
    return { entryKey, classes, state: 'failed', note: errorMessage(err) };
  }
}

// Parameterised for tests (tamper checks run against a scratch archive);
// production use is always the repo's archive/foi.
export function verifyFoiLaneAt(archiveDir: string): FoiVerificationReport {
  const entryKeys = fs.readdirSync(archiveDir)
    .filter(name => fs.statSync(path.join(archiveDir, name)).isDirectory())
    .sort();
  if (entryKeys.length === 0) throw new Error('no FOI archive entries found');

  const entries = entryKeys.map(entryKey => verifyEntry(archiveDir, entryKey));
  const failed = entries.filter(e => e.state === 'failed' || e.state === 'drift');
  return { entries, failed };
}

export function verifyFoiLane(): FoiVerificationReport {
  return verifyFoiLaneAt(FOI_ARCHIVE_DIR);
}
