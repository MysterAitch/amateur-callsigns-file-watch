#!/usr/bin/env node

/**
 * The trust-rating safety net (issue #155, tracked on #398): automated,
 * fail-loud checks that a surfaced trust rating never exceeds what provenance
 * warrants. Trust must only DEGRADE through derivation, never inflate.
 *
 * Three checks, over the two canonical axes (site/glossary.html #axes):
 *
 *  1. Authority totality/consistency — every archive entry (open-data and FOI)
 *     resolves to exactly one valid authority rung via deriveSourceAuthority,
 *     and the labels the dataset overview surfaces agree with that canonical
 *     derivation. Nothing is unclassified; nothing surfaces a contradicting rung.
 *
 *  2. No-inflation invariant on claims — over the raw-keyed claim ledger (#361):
 *     a raw claim carries no rule and reads out As-published; a derived claim
 *     names a rule and reads out Computed/Looked-up (NEVER As-published); every
 *     derived OBSERVATION claim traces to a raw basis for the SAME subject in the
 *     SAME source (no invented subjects); a derived FILE-LEVEL claim (an attested
 *     @interpretation, a @column-flag — issue #435) grounds instead in the raw
 *     @column basis for the SAME file (never an invented column); and a derived
 *     licence-category tier appears only for a subject whose source disclosed a
 *     product (never invented).
 *
 * The checks are pure over their inputs (archive metas / Claim[]), so the same
 * functions gate a representative sample in CI and could stream the whole corpus
 * unchanged. They RETURN violations; assertTrustRating throws on any, so a CI
 * step (or the committed tests) fails loud.
 */

import * as fs from 'fs';
import * as path from 'path';
import { type ArchiveMeta } from '../shared/utils.ts';
import { DIRS } from '../shared/constants.ts';
import { listArchiveKeys } from '../shared/archive.ts';
import { listFoiEntryKeys, readFoiEntryMeta, defaultFoiDir } from '../shared/foi-archive.ts';
import { parseJsonObject } from '../shared/json-shape.ts';
import {
  deriveSourceAuthority,
  type SourceAuthority,
  type SourceProvenance,
} from '../shared/source-authority.ts';
import {
  claimConfidence,
  isFileLevelClaim,
  columnIndexOf,
  interpretationIndexOf,
  LISTED_PREDICATE,
  NORMALISES_TO_PREDICATE,
  LICENCE_CATEGORY_PREDICATE,
  LICENCE_CATEGORY_RULE,
  type Claim,
} from '../v2/claim.ts';
import { columnFlagIndexOf } from '../v2/within-table.ts';
import { buildOpenDataRows, buildFoiRows } from './build-data-status.ts';

// One violated expectation, with enough context to locate the offending entry
// or claim. `where` is a stable identifier (an archive key, or a claim's
// source+subject); `detail` says what is wrong.
export interface TrustViolation {
  check: 'authority-totality' | 'authority-consistency' | 'claim-no-inflation';
  where: string;
  detail: string;
}

function nothingRead(check: TrustViolation['check'], where: string, entries: number): TrustViolation[] {
  return entries > 0 ? [] : [{ check, where, detail: 'no entries were found, so nothing was checked' }];
}

// ---- Authority totality -----------------------------------------------------

function readArchiveMetaSync(archiveDir: string, key: string): ArchiveMeta {
  const metaPath = path.join(archiveDir, key, 'meta.json');
  return parseJsonObject(fs.readFileSync(metaPath, 'utf8'), metaPath) as ArchiveMeta;
}

// The provenance descriptor for one open-data archive entry: its bare date key
// as the location, plus the declared sourceKey so the inflation cross-check
// (a foreign source in the open-data lane) can fire.
export function openDataProvenance(key: string, meta: Pick<ArchiveMeta, 'sourceKey'>): SourceProvenance {
  return { location: key, sourceKey: meta.sourceKey };
}

// The provenance descriptor for one FOI archive entry: the foi/<entry> lane
// location plus its declared sourceKey (ofcom-foi / wdtk-*).
export function foiProvenance(key: string, meta: { sourceKey: string }): SourceProvenance {
  return { location: `foi/${key}`, sourceKey: meta.sourceKey };
}

// Every archive entry resolves to exactly one valid authority rung. An entry
// that fails to classify (unknown lane, or a lane/sourceKey mismatch that would
// inflate) is a violation — nothing is left unclassified, nothing guesses up.
// Nor is a lane with no entries in order: that is a folder that was not read.
export function checkAuthorityTotality(foiDir: string = defaultFoiDir()): TrustViolation[] {
  const openDataKeys = listArchiveKeys();
  const foiKeys = listFoiEntryKeys(foiDir);
  const violations = [
    ...nothingRead('authority-totality', 'archive', openDataKeys.length),
    ...nothingRead('authority-totality', 'archive/foi', foiKeys.length),
  ];

  for (const key of openDataKeys) {
    const meta = readArchiveMetaSync(DIRS.archive, key);
    const resolution = deriveSourceAuthority(openDataProvenance(key, meta));
    if (!resolution.ok) {
      violations.push({ check: 'authority-totality', where: `archive/${key}`, detail: resolution.reason });
    }
  }

  for (const key of foiKeys) {
    const meta = readFoiEntryMeta(foiDir, key);
    const resolution = deriveSourceAuthority(foiProvenance(key, meta));
    if (!resolution.ok) {
      violations.push({ check: 'authority-totality', where: `archive/foi/${key}`, detail: resolution.reason });
    }
  }

  return violations;
}

// ---- Authority consistency --------------------------------------------------

// No surface may show an authority rung that contradicts the canonical
// derivation. The dataset overview (build-data-status) is the one generated
// surface that labels authority today; this reconciles its label for every row
// against deriveSourceAuthority for the same entry. A mismatch — a surface
// quietly rating a dataset higher (or lower) than its lane warrants — is a
// violation.
export function checkAuthorityConsistency(foiDir: string = defaultFoiDir()): TrustViolation[] {
  const openDataRows = buildOpenDataRows();
  const foiRows = buildFoiRows(foiDir);
  const violations = [
    ...nothingRead('authority-consistency', 'data-status', openDataRows.length),
    ...nothingRead('authority-consistency', 'data-status:foi', foiRows.length),
  ];

  const reconcile = (where: string, provenance: SourceProvenance, surfacedLabel: string): void => {
    const resolution = deriveSourceAuthority(provenance);
    if (!resolution.ok) {
      violations.push({ check: 'authority-consistency', where, detail: `surface shows "${surfacedLabel}" but canonical derivation flags it: ${resolution.reason}` });
      return;
    }
    if ((resolution.authority as string) !== surfacedLabel) {
      violations.push({ check: 'authority-consistency', where, detail: `surface shows "${surfacedLabel}", canonical derivation says "${resolution.authority}"` });
    }
  };

  for (const row of openDataRows) {
    reconcile(`data-status:${row.key}`, { location: row.key }, row.authority.label);
  }
  for (const row of foiRows) {
    reconcile(`data-status:foi/${row.key}`, { location: `foi/${row.key}` }, row.authority.label);
  }

  return violations;
}

// ---- No-inflation invariant on claims ---------------------------------------

// A claim's basis identity: the (source, subject) pair a derived claim must
// share with a raw claim to be traceable. Uses a NUL separator so the two
// fields cannot collide.
function basisKey(sourceFile: string, rawSubject: string): string {
  return `${sourceFile}\u0000${rawSubject}`;
}

// The no-inflation invariant over a set of claims (a source's ledger, or the
// whole corpus). Every violation means a claim would be surfaced at a trust
// rating higher than its provenance × production-method warrants.
export function checkNoInflationClaims(claims: readonly Claim[]): TrustViolation[] {
  const violations: TrustViolation[] = [];

  // Subjects that carry a raw basis in a given source, and those that carry a
  // raw ATTRIBUTE (a non-existence) claim — the latter is what a disclosed
  // product looks like, so a licence-category tier can only ride a subject in
  // this second set.
  const rawBasis = new Set<string>();
  const rawAttributeBasis = new Set<string>();
  // The file-level RAW column basis: `${sourceFile}#${index}` for every raw
  // @column/<index> manifest claim. A file-level DERIVED claim (an attested
  // @interpretation, a @column-flag) grounds not in an observation subject but in
  // the existence of the raw header it positions against (issue #435) - the
  // file-level analogue of the observation no-inflation trace.
  const fileLevelColumnBasis = new Set<string>();
  for (const claim of claims) {
    if (claim.layer !== 'raw') continue;
    if (isFileLevelClaim(claim)) {
      const columnIndex = columnIndexOf(claim.predicate);
      if (columnIndex !== undefined) fileLevelColumnBasis.add(`${claim.provenance.sourceFile}#${columnIndex}`);
      continue;
    }
    const key = basisKey(claim.provenance.sourceFile, claim.rawSubject);
    rawBasis.add(key);
    if (claim.predicate !== LISTED_PREDICATE) rawAttributeBasis.add(key);
  }

  // A derived claim traces to a raw basis if its subject is REACHABLE from a raw
  // subject through the normalisation edges. The normalisation chain legitimately
  // introduces intermediate subjects (raw token -> cleaned -> placeholder): the
  // placeholder edge's subject is the cleaned entity, itself the object of the
  // cleaned edge whose subject IS a raw token. So the grounded set is the raw
  // subjects plus every entity an edge produces FROM an already-grounded subject,
  // taken to a fixpoint — a subject reachable this way is grounded; one that is
  // not is a genuinely invented subject.
  const grounded = new Set<string>(rawBasis);
  const edges = claims.filter(c => c.layer === 'derived' && c.predicate === NORMALISES_TO_PREDICATE);
  for (let changed = true; changed;) {
    changed = false;
    for (const edge of edges) {
      const subjectKey = basisKey(edge.provenance.sourceFile, edge.rawSubject);
      const objectKey = basisKey(edge.provenance.sourceFile, edge.object);
      if (grounded.has(subjectKey) && !grounded.has(objectKey)) {
        grounded.add(objectKey);
        changed = true;
      }
    }
  }

  for (const claim of claims) {
    const where = `${claim.provenance.sourceFile}#${claim.provenance.ordinal}:${claim.predicate}(${claim.rawSubject})`;
    const confidence = claimConfidence(claim);

    if (claim.layer === 'raw') {
      // A verbatim source assertion must carry NO rule and read out
      // As-published; a rule on a raw claim would dress a computed value as
      // source-of-record (inflation).
      if (claim.rule !== undefined) {
        violations.push({ check: 'claim-no-inflation', where, detail: `raw claim carries a rule "${claim.rule}" — a computed value dressed as As-published` });
      }
      if (confidence !== 'As-published') {
        violations.push({ check: 'claim-no-inflation', where, detail: `raw claim reads out "${confidence}", expected As-published` });
      }
      continue;
    }

    // Derived claim.
    if (claim.rule === undefined || claim.rule === '') {
      violations.push({ check: 'claim-no-inflation', where, detail: 'derived claim carries no named rule — its production method is unattributable' });
    }
    if (confidence === 'As-published') {
      violations.push({ check: 'claim-no-inflation', where, detail: 'derived claim reads out As-published — derivation must degrade confidence, never preserve it' });
    } else if (confidence !== 'Computed' && confidence !== 'Looked-up') {
      violations.push({ check: 'claim-no-inflation', where, detail: `derived claim reads out "${confidence}", expected Computed or Looked-up` });
    }

    // A file-level derived claim (an @interpretation attestation, a @column-flag)
    // grounds in its file's raw @column basis, not in an observation subject: its
    // rawSubject is '' and it rides the sentinel ordinal, so the observation trace
    // below does not apply to it (issue #435). It must still name a column-
    // positioned predicate whose raw header exists in the same file.
    if (isFileLevelClaim(claim)) {
      const columnIndex = interpretationIndexOf(claim.predicate) ?? columnFlagIndexOf(claim.predicate);
      if (columnIndex === undefined) {
        violations.push({ check: 'claim-no-inflation', where, detail: 'file-level derived claim carries no column-positioned predicate (@interpretation/<i> or @column-flag/<i>)' });
      } else if (!fileLevelColumnBasis.has(`${claim.provenance.sourceFile}#${columnIndex}`)) {
        violations.push({ check: 'claim-no-inflation', where, detail: `file-level derived claim has no raw @column/${columnIndex} basis in the same file (invented column)` });
      }
      continue;
    }

    // A derived claim must trace to a raw basis for its subject in the SAME
    // source — directly, or through the normalisation chain — never an invented
    // subject, and never a rung borrowed from another source.
    const key = basisKey(claim.provenance.sourceFile, claim.rawSubject);
    if (!grounded.has(key)) {
      violations.push({ check: 'claim-no-inflation', where, detail: 'derived claim has no raw basis for its subject in the same source (invented subject)' });
    }

    // The licence-category tier is present ONLY when the source disclosed a
    // product: it must ride a subject that carries a raw attribute claim (the
    // product cell), never a listed-only subject (which would invent a category).
    if (claim.predicate === LICENCE_CATEGORY_PREDICATE) {
      if (claim.rule !== LICENCE_CATEGORY_RULE) {
        violations.push({ check: 'claim-no-inflation', where, detail: `licence-category claim carries rule "${claim.rule ?? '(none)'}", expected "${LICENCE_CATEGORY_RULE}"` });
      }
      if (!rawAttributeBasis.has(key)) {
        violations.push({ check: 'claim-no-inflation', where, detail: 'licence-category tier on a subject with no disclosed product (invented category)' });
      }
    }
  }

  return violations;
}

// ---- Aggregate gate ---------------------------------------------------------

function formatViolations(violations: readonly TrustViolation[]): string {
  const lines = violations.map(v => `  [${v.check}] ${v.where}: ${v.detail}`);
  return `${violations.length} trust-rating violation(s):\n${lines.join('\n')}`;
}

// Fail loud: throw if any archive-authority or claim-inflation check fails.
// `claims` is the ledger (or a representative sample) to run the no-inflation
// invariant over; omit to gate the archive-authority axis only.
export function assertTrustRating(claims: readonly Claim[] = []): void {
  const violations = [
    ...checkAuthorityTotality(),
    ...checkAuthorityConsistency(),
    ...checkNoInflationClaims(claims),
  ];
  if (violations.length > 0) {
    throw new Error(formatViolations(violations));
  }
}

// Re-exported for callers that surface an authority label from provenance.
export { deriveSourceAuthority };
export type { SourceAuthority };

if (import.meta.main) {
  // The archive-authority axis is cheap and covers every entry; run it as the
  // default CLI gate. The claim no-inflation axis runs against the ledger in the
  // committed tests (which build a representative corpus), so it is not re-built
  // here.
  const violations = [...checkAuthorityTotality(), ...checkAuthorityConsistency()];
  if (violations.length > 0) {
    console.error(formatViolations(violations));
    process.exit(1);
  }
  console.log(`trust-rating: archive authority totality + consistency OK (${listArchiveKeys().length} open-data + ${listFoiEntryKeys().length} FOI entries)`);
}
