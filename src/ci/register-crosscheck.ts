#!/usr/bin/env node

/**
 * Source-register staleness check (issue #149 Phase A; hardened #673): flags
 * docs/source-register.md rows still marked `pending-ingest`/`pending-fetch`
 * whose dataset already exists as an FOI archive entry - the register is
 * hand-maintained and drifts as entries land.
 *
 * Matching is deliberately conservative (heuristic tooling, not a gate):
 * a pending row is flagged when its FIRST table cell mentions an ingested
 * entry's identifier (the `wdtk-{id}` / `ofcom-{ref}` key segment) or its
 * `ofcomReference`, or when the row anywhere names one of an ingested
 * entry's declared data files. Prose mentions of an id in later cells ("9
 * days before the 356636 response") deliberately do not match - context is
 * not ingestion. A row keyed only by a human-readable title plus an Ofcom
 * FOI reference (no `wdtk-{id}`/`ofcom-{ref}`-shaped identifier anywhere in
 * it) escaped every axis before the `ofcomReference` addition - issue #673,
 * the club-callsigns row that stayed `pending-ingest` unflagged through the
 * disclosure's actual ingestion (#668).
 *
 * A second, complementary check (also #673) runs over the FOI-titled
 * sections of the register: a row claiming the `ingested` status is expected
 * to match one of the same entries by one of the same axes (checked across
 * the whole row this time, since a confirmed-ingested row's own notes
 * conventionally cite its `archive/foi/{key}` pointer directly) - a row that
 * claims `ingested` but matches nothing is exactly as loud a signal as a
 * `pending` row that matches something: both mean the register's claimed
 * status disagrees with the archive.
 *
 * A third check (#1121) asks whether the second one looked at every section
 * it should have: see EXPECTED_FOI_SECTIONS.
 *
 * All of those start from a row whose status is one of the defined words. A
 * row saying "in landing" was none of them, so nothing read it, and four rows
 * went on saying that, or something like it, of entries long in the archive.
 * So findUndefinedStatuses refuses any other status, and findEntriesNotNamed
 * starts from the archive and finds an entry that no row names.
 *
 * Output drives register-tidying commits; run via
 * `node src/ci/register-crosscheck.ts` (exit code 1 when any check finds
 * something). CI does not run this script; it runs the same checks over the
 * live register through register-crosscheck.test.ts.
 */

import * as fs from 'fs';
import * as path from 'path';
import { listFoiEntryKeys, readFoiEntryMeta } from '../shared/foi-archive.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const FOI_ARCHIVE_DIR = path.join(REPO_ROOT, 'archive', 'foi');
export const REGISTER_FILE = path.join(REPO_ROOT, 'docs', 'source-register.md');

export interface StaleRegisterRow {
  line: number;
  firstCell: string;
  matchedEntry: string;
  matchedBy: 'identifier' | 'data-file' | 'ofcom-reference';
}

// A row claiming the `ingested` status inside an FOI-titled section that
// matches no known entry by any axis - the register asserts an ingestion the
// archive cannot corroborate (issue #673).
export interface UnmatchedIngestedRow {
  line: number;
  firstCell: string;
}

interface IngestedEntry {
  key: string;
  // The key segment between the lane prefix and the slug: '356636',
  // '2017-07-03', 'Callsign-database-20-Sep', ...
  identifier: string;
  // meta.ofcomReference, split on '/' - some entries cite several Ofcom case
  // references in one string (e.g. "1-273972981 / 1-274238044 / ...").
  ofcomReferences: string[];
  dataFileNames: string[];
}

function ingestedEntries(foiDir: string): IngestedEntry[] {
  return listFoiEntryKeys(foiDir).map(key => {
    const identifier = /^(?:wdtk|ofcom)-(.+?)--/.exec(key)?.[1] ?? key;
    const meta = readFoiEntryMeta(foiDir, key);
    const dataFileNames = Object.entries(meta.files)
      .filter(([, decl]) => decl.role === 'data' || decl.role === 'data-container')
      .map(([name]) => name);
    const ofcomReferences = typeof meta.ofcomReference === 'string'
      ? meta.ofcomReference.split('/').map(part => part.trim()).filter(part => part !== '')
      : [];
    return { key, identifier, ofcomReferences, dataFileNames };
  });
}

// --- Markdown-table plumbing (issue #977) -----------------------------------
// Both checks read particular table cells, so both derive their column indices
// from each table's own header row rather than assuming a fixed layout — a
// register table that gains, loses or reorders a column must either still
// resolve correctly by name or fail loud, never silently read the wrong cell.

// The cells of one `|`-delimited table row, in physical order (the leading and
// trailing pipe bookends stripped, every cell trimmed).
function tableRowCells(line: string): string[] {
  const parts = line.split('|').map(part => part.trim());
  if (parts.length > 0 && parts[0] === '') parts.shift();
  if (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
  return parts;
}

// A table separator row (`|---|:---:|…`) — the line that marks the row above
// it as the table's header.
function isSeparatorRow(line: string): boolean {
  if (!line.startsWith('|')) return false;
  const cells = tableRowCells(line);
  return cells.length > 0 && cells.every(cell => /^:?-+:?$/.test(cell));
}

export function findStaleRegisterRows(registerMarkdown: string, foiDir: string = FOI_ARCHIVE_DIR): StaleRegisterRow[] {
  const entries = ingestedEntries(foiDir);
  const stale: StaleRegisterRow[] = [];
  // Split tolerant of CRLF: a Windows checkout would otherwise leave a trailing
  // \r on every line, and the heading/section matching below (a line terminator
  // \r stops `.` and defeats an end-anchored regex) would silently no-op — the
  // very silent-break class this hardening targets.
  const lines = registerMarkdown.split(/\r?\n/);
  // The current table's lower-cased header cells, tracked so the key cell can
  // be resolved by column NAME; reset whenever the table ends.
  let header: string[] | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.startsWith('|')) { header = undefined; continue; }
    if (isSeparatorRow(lines[i + 1] ?? '')) {
      header = tableRowCells(line).map(cell => cell.toLowerCase());
      continue;
    }
    if (isSeparatorRow(line) || !/pending-(ingest|fetch)/.test(line)) continue;
    // The row's KEY (title) cell: the `source`-named column when the table's
    // header declares one — so an added leading column cannot silently shift
    // the match target — else the physical first cell (the shape of a
    // headerless fragment, and of tables keyed by a differently-named title
    // column).
    const cells = tableRowCells(line);
    const sourceIndex = header?.indexOf('source') ?? -1;
    const firstCell = cells[sourceIndex >= 0 ? sourceIndex : 0] ?? '';
    // Identifier-or-ofcomReference-in-first-cell is the strong signal and
    // wins outright; a data-file name anywhere in the row is a weaker
    // fallback candidate (rows often cite ingested entries' files as related
    // material).
    const byIdentifier = entries.find(entry => firstCell.includes(entry.identifier));
    if (byIdentifier !== undefined) {
      stale.push({ line: i + 1, firstCell, matchedEntry: byIdentifier.key, matchedBy: 'identifier' });
      continue;
    }
    const byOfcomReference = entries.find(entry => entry.ofcomReferences.some(ref => firstCell.includes(ref)));
    if (byOfcomReference !== undefined) {
      stale.push({ line: i + 1, firstCell, matchedEntry: byOfcomReference.key, matchedBy: 'ofcom-reference' });
      continue;
    }
    const byDataFile = entries.find(entry => entry.dataFileNames.some(name => line.includes(name)));
    if (byDataFile !== undefined) {
      stale.push({ line: i + 1, firstCell, matchedEntry: byDataFile.key, matchedBy: 'data-file' });
    }
  }
  return stale;
}

// The register sections whose rows are expected to correspond 1:1 with
// `archive/foi/{key}` entries - the sections this tool's matching axes
// (identifier, ofcomReference, data-file, all drawn from the FOI archive)
// can actually speak to. The open-data-lane table, the context-documents
// table and the reference/documentation table use the same status
// vocabulary (including the bare word `ingested`) for entries this tool has
// no way to corroborate, so they are deliberately out of scope for the
// unmatched-row check below - only heading text is used to decide scope, no
// column-position assumption.
const FOI_SECTION_HEADING = /^##\s+.*FOI.*$/i;

// The FOI sections the register is expected to hold, by exact heading text.
// Choosing sections by a word in the heading means a reworded heading takes
// its rows out of the check with nothing left to flag, so the sections are
// also expected by name. Rewording, adding or retiring one is an edit here.
export const EXPECTED_FOI_SECTIONS = [
  'FOI datasets — register snapshots',
  'FOI datasets — attribute addenda (join by callsign/prefix/suffix)',
  'FOI responses that are records, not datasets',
] as const;

export interface FoiSectionGap {
  section: string;
  // not-found: no heading reads exactly this. no-rows: the heading is there
  // with no table row under it. not-expected: an FOI heading missing from
  // EXPECTED_FOI_SECTIONS, whose later loss nothing would notice.
  gap: 'not-found' | 'no-rows' | 'not-expected';
}

// Where findUnmatchedIngestedRows would check less than the whole register.
// Separate from it because that function also takes fragments of a register,
// for which missing sections are not a fault.
export function findFoiSectionGaps(registerMarkdown: string): FoiSectionGap[] {
  const rowsBySection = new Map<string, number>();
  const lines = registerMarkdown.split(/\r?\n/);
  let section: string | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^##\s+/.test(line)) {
      section = FOI_SECTION_HEADING.test(line) ? line.replace(/^##\s+/, '').trim() : undefined;
      if (section !== undefined) rowsBySection.set(section, rowsBySection.get(section) ?? 0);
      continue;
    }
    const isDataRow = line.startsWith('|') && !isSeparatorRow(line) && !isSeparatorRow(lines[i + 1] ?? '');
    if (section !== undefined && isDataRow) rowsBySection.set(section, (rowsBySection.get(section) ?? 0) + 1);
  }
  const gaps: FoiSectionGap[] = [];
  for (const expected of EXPECTED_FOI_SECTIONS) {
    const rows = rowsBySection.get(expected);
    if (rows === undefined) gaps.push({ section: expected, gap: 'not-found' });
    else if (rows === 0) gaps.push({ section: expected, gap: 'no-rows' });
  }
  const expectedSections = new Set<string>(EXPECTED_FOI_SECTIONS);
  for (const found of rowsBySection.keys()) {
    if (!expectedSections.has(found)) gaps.push({ section: found, gap: 'not-expected' });
  }
  return gaps;
}

export function findUnmatchedIngestedRows(registerMarkdown: string, foiDir: string = FOI_ARCHIVE_DIR): UnmatchedIngestedRow[] {
  const entries = ingestedEntries(foiDir);
  const unmatched: UnmatchedIngestedRow[] = [];
  // Split tolerant of CRLF (see findStaleRegisterRows): the FOI-section heading
  // regex below is end-anchored, so a trailing \r on a Windows checkout would
  // stop it matching and silently disable the whole check.
  const lines = registerMarkdown.split(/\r?\n/);
  let inFoiSection = false;
  // The current table's lower-cased header cells; the status column is
  // resolved from these by NAME (issue #977) — a fixed-position read would
  // silently look at the wrong cell the day a column is added or reordered.
  // The header is held for the whole section, not just an unbroken run of
  // table rows: a section's table may be split by an intervening prose
  // paragraph (the register's mid-table "Discovery coverage note" does exactly
  // this), and the rows below it are the same table and legitimately inherit
  // its header. It is reset only at a section boundary, so a data row that
  // precedes any header in its section still fails loud below.
  let header: string[] | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^##\s+/.test(line)) {
      inFoiSection = FOI_SECTION_HEADING.test(line);
      header = undefined;
      continue;
    }
    // A non-table line (blank or prose) does NOT reset the header — the table
    // may resume below an intervening paragraph within the same section.
    if (!line.startsWith('|')) continue;
    if (isSeparatorRow(lines[i + 1] ?? '')) {
      header = tableRowCells(line).map(cell => cell.toLowerCase());
      continue;
    }
    if (isSeparatorRow(line) || !inFoiSection) continue;
    // A data row inside an FOI section: the layout this check reads must be
    // derivable from the table's own header, or the check fails loud rather
    // than guessing a column and silently missing every claim.
    if (header === undefined) {
      throw new Error(`source-register.md line ${i + 1}: table row inside an FOI section with no preceding header row — cannot locate the status column, refusing to guess`);
    }
    const statusIndex = header.indexOf('status');
    if (statusIndex === -1) {
      throw new Error(`source-register.md line ${i + 1}: FOI-section table header [${header.join(' | ')}] has no "status" column — the layout this check reads has drifted, refusing to guess`);
    }
    const cells = tableRowCells(line);
    // The status column is located by name in the header but read by position
    // from the row, so the row must carry exactly as many cells as the header
    // declares. A ragged row (a stray/escaped pipe, a dropped cell) would shift
    // the status read onto the wrong cell — or off the end to `''` — and let an
    // `ingested` claim slip past this gate unseen, the exact silent miss #673
    // exists to close. Fail loud instead, matching the header throws above.
    if (cells.length !== header.length) {
      throw new Error(`source-register.md line ${i + 1}: FOI-section table row has ${cells.length} cell(s) but its header declares ${header.length} — a ragged row would shift the positional status read onto the wrong cell, refusing to guess`);
    }
    if ((cells[statusIndex] ?? '') !== 'ingested') continue;
    const sourceIndex = header.indexOf('source');
    const firstCell = cells[sourceIndex >= 0 ? sourceIndex : 0] ?? '';
    // Deliberately checked across the WHOLE row, not just the first cell: a
    // confirmed-ingested row conventionally cites its own `archive/foi/{key}`
    // pointer in the notes column, and this check's job is to confirm that
    // citation is real, not to hunt for it under the first-cell-only
    // discipline the stale-pending check above uses to avoid false positives.
    const matches = entries.some(entry =>
      line.includes(entry.identifier) ||
      entry.ofcomReferences.some(ref => line.includes(ref)) ||
      entry.dataFileNames.some(name => line.includes(name)),
    );
    if (!matches) {
      unmatched.push({ line: i + 1, firstCell });
    }
  }
  return unmatched;
}

// Archive entries whose whole key appears nowhere in the register.
export function findEntriesNotNamed(registerMarkdown: string, foiDir: string = FOI_ARCHIVE_DIR): string[] {
  return listFoiEntryKeys(foiDir).filter(key => !registerMarkdown.includes(key));
}

export interface UndefinedStatus {
  line: number;
  status: string;
}

// Rows of the FOI sections whose status is not one the register defines at
// its top. A defined status may be followed by a note in brackets.
export function findUndefinedStatuses(registerMarkdown: string): UndefinedStatus[] {
  const lines = registerMarkdown.split(/\r?\n/);
  const start = lines.findIndex(line => line.startsWith('**Statuses**'));
  const end = lines.indexOf('', start);
  const definitions = start === -1 ? '' : lines.slice(start, end === -1 ? undefined : end).join(' ');
  const defined = new Set([...definitions.matchAll(/`([^`]+)` \(/g)].map(match => match[1]));
  if (defined.size === 0) throw new Error('source-register.md defines no statuses, so no row can be checked against them');
  const found: UndefinedStatus[] = [];
  let statusIndex = -1;
  let inFoiSection = false;
  lines.forEach((line, i) => {
    if (/^##\s+/.test(line)) {
      inFoiSection = FOI_SECTION_HEADING.test(line);
      statusIndex = -1;
      return;
    }
    if (!inFoiSection || !line.startsWith('|') || isSeparatorRow(line)) return;
    if (isSeparatorRow(lines[i + 1] ?? '')) {
      statusIndex = tableRowCells(line).map(cell => cell.toLowerCase()).indexOf('status');
      return;
    }
    const status = tableRowCells(line)[statusIndex] ?? '';
    if (!defined.has(status.replace(/ \([^()]*\)$/, ''))) found.push({ line: i + 1, status });
  });
  return found;
}

function main(): void {
  const registerMarkdown = fs.readFileSync(REGISTER_FILE, 'utf8');
  const stale = findStaleRegisterRows(registerMarkdown);
  const gaps = findFoiSectionGaps(registerMarkdown);
  const unmatched = findUnmatchedIngestedRows(registerMarkdown);
  const notNamed = findEntriesNotNamed(registerMarkdown);
  const undefinedStatuses = findUndefinedStatuses(registerMarkdown);

  for (const key of notNamed) console.log(`source-register.md: no row names archive/foi/${key}`);
  for (const { line, status } of undefinedStatuses) console.log(`source-register.md line ${line}: "${status}" is not a status the register defines`);

  if (stale.length === 0) {
    console.log('source-register.md: no pending rows reference ingested entries.');
  } else {
    console.log(`source-register.md: ${stale.length} pending row(s) reference ingested entries - flip to ingested with a pointer:`);
    for (const row of stale) {
      console.log(`  line ${row.line}: "${row.firstCell}" -> archive/foi/${row.matchedEntry} (matched by ${row.matchedBy})`);
    }
  }

  if (gaps.length > 0) {
    console.log(`source-register.md: ${gaps.length} FOI section(s) differ from the expected list, so the ingested check does not cover what it should:`);
    for (const { section, gap } of gaps) {
      console.log(`  ${gap}: "${section}"`);
    }
  }

  if (unmatched.length === 0) {
    console.log('source-register.md: every ingested row in the FOI sections found matches a known archive entry.');
  } else {
    console.log(`source-register.md: ${unmatched.length} row(s) claim ingested but match no archive entry by any axis:`);
    for (const row of unmatched) {
      console.log(`  line ${row.line}: "${row.firstCell}"`);
    }
  }

  if ([stale, gaps, unmatched, notNamed, undefinedStatuses].some(found => found.length > 0)) {
    process.exitCode = 1;
  }
}

if (import.meta.main) {
  main();
}
