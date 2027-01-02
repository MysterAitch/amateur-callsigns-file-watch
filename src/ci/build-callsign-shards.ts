#!/usr/bin/env node

/**
 * Prefix-sharded static JSON for the instant per-callsign page (issue #594).
 *
 * Resolving ONE callsign is the most common entry intent, yet every existing
 * path rides the in-browser SQLite worker (cold opens measured ~20-30s on
 * Pages, #475). A single callsign's data is a few hundred bytes, so this build
 * emits it as static JSON the page answers from in ONE small fetch - no
 * database, no worker, no wasm on that path.
 *
 * Derivation (the ledger-canonical direction, #361/#572): a deterministic,
 * purpose-shaped projection of the SAME canonical inputs the published
 * databases fold - every archived open-data publication's normalised.csv
 * (listArchiveKeys) plus every callsign-bearing FOI normalised file
 * (buildFoiObservations, the union the combined database's observations table
 * ships). Nothing is asserted here that those inputs do not carry; the claim
 * ledger remains the deep-provenance surface and the page links out to it.
 *
 * Output shape, under <outputDir>:
 *   datasets.json      - the once-fetched manifest: every folded dataset in
 *                        vintage order (the history string's positions), the
 *                        status-letter legend, the product/type/implied-class
 *                        vocabularies records index into, and the shard list.
 *   <SHARD>.json       - one file per shard, `{ shard, callsigns: {...} }`,
 *                        keyed by the cleaned callsign form.
 *   itu-series.json    - the international table of call-sign series (see
 *                        internationalSeriesTable); not a shard.
 *
 * SHARDING. The shard key is the first two characters of the cleaned form
 * (cleanedCallsign: upper-case, A-Z 0-9 / only), with an `irregular` fallback
 * bucket for forms whose first two characters are not both [A-Z0-9] (visitor
 * `M/...` renderings, one-character tokens). Real callsigns concentrate into a
 * handful of hot two-character buckets (M7, M0, G0, ...), each far too big for
 * an instant fetch, so a bucket exceeding SHARD_SPLIT_THRESHOLD callsigns is
 * subdivided by its third character ([A-Z0-9] only), and a child still over it
 * by its fourth: the October 2015 callbook writes Intermediate callsigns with
 * the E, so 6,205 of them begin 2E0. The residue (forms with no further
 * character, or one that is not alphanumeric) stays in the parent shard. The
 * client resolves a callsign by testing its 4-, 3-, then 2-character prefix
 * against the manifest's shard list, then the fallback - so the rule lives here
 * ONCE and the page just does a longest-prefix match.
 *
 * DETERMINISM. The output is a pure function of the archive bytes: datasets
 * are ordered by (vintage, key); callsigns are emitted in sorted order; the
 * vocabularies are sorted; status letters are assigned on first encounter in
 * that fixed processing order. No timestamps or environment values are
 * written. The self-check test builds twice and asserts byte-identity.
 *
 * PER-CALLSIGN RECORD (compact keys, mirrored by the JSDoc typedef in
 * site/callsign.js - the two must be kept in step):
 *   h  presence/status history: one character per manifest dataset, in order.
 *      A status letter (legend.statuses), or a marker (legend.markers):
 *      '.' absent · '?' listed but the file carries no status column ·
 *      '-' listed with a blank status · '!' listed more than once, the
 *      rows not giving the SAME status - two statuses, or one and a blank
 *      (surfaced, never resolved - the ledger shows both).
 *   l  latest register-snapshot observation: { d: dataset index,
 *      s: status letters, p: product vocab indices, t: type vocab indices }
 *      (arrays because one snapshot can carry more than one row for a cleaned
 *      form; empty arrays are omitted). Absent for callsigns never seen in a
 *      register-snapshot dataset (e.g. availability-list-only sightings).
 *   d  dates from the latest open-data row, verbatim as published:
 *      { c: created, m: last modified, o: original start } (blanks omitted;
 *      whole block omitted when the callsign is not in any open-data
 *      publication, or that publication lists it more than once).
 *   a  parsed components of the cleaned form (parseCallsign, the same
 *      build-time parser the archive derivatives use): { ps: parse status
 *      (omitted when 'parsed'), pre: prefix series, rsl, sfx: suffix,
 *      ph: placeholder form, hc: home callsign, ic: implied-class vocab
 *      index }; blank components are omitted.
 *   f  data-quality flags from that parse (reference-data/flags.md
 *      vocabulary); omitted when none.
 *   v  raw published forms that differ from the cleaned key (verbatim, so
 *      whitespace/case artefacts stay visible); omitted when none.
 *   w  flags about how those forms are written (writtenFlags). The parse
 *      behind f sees only the cleaned form, so what is odd about the writing
 *      never reaches it; omitted when none.
 *   tw the latest register snapshot's per-variant rows, present ONLY when that
 *      snapshot lists the cleaned form more than once: [{ r: raw form verbatim,
 *      s: status letter, m: source-intrinsic last-modified date, p: product
 *      vocab index }] (blank s/m/p omitted). Lets the page annotate a
 *      cleaned-key conflict with format-normality and recency context (#633) -
 *      surfaced, never adjudicated. Rows are in file order.
 *   m  dataset indices where this cleaned form appears MORE THAN ONCE
 *      (e.g. a clean row beside a stripped-collision twin); omitted when none.
 *   j  on an entry a spreadsheet damaged, the callsign it was (see
 *      src/sources/ofcom-amateur/spreadsheet-cells.ts). Its row is in that
 *      callsign's record too, so counting both records counts the row twice.
 *   n  on such an entry left alone, why no callsign is named.
 *   i  on a callsign, the files that give a date in its place:
 *      [[dataset index, the date as read]]; omitted when none.
 *   o  the files that do not list this callsign and do list it with, without,
 *      or with another regional letter (listedOtherwise): each other form, with
 *      the dataset indices of those files; omitted when none.
 *
 * Like the SQLite artefacts this is BUILT AT DEPLOY, never committed - though
 * unlike them it IS byte-deterministic, which is what the self-check asserts.
 *
 * Usage: node src/ci/build-callsign-shards.ts [output-dir]
 */

import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';
import { canonicalCallsign } from '../../site/browser-query.js';
import { codepointCompare } from '../shared/normalise.ts';
import { DIRS } from '../shared/constants.ts';
import { listArchiveKeys } from '../shared/archive.ts';
import { derivedEntryFile } from '../shared/derived-entries.ts';
import { buildFoiObservations, type FoiObservationRow } from '../shared/foi-observations.ts';
import { defaultFoiDir, readFoiEntryMeta } from '../shared/foi-archive.ts';
import { parseCsvCached } from '../shared/parse-cache.ts';
import { cleanedCallsign, parseCallsign, loadReferenceData, type ReferenceData } from '../sources/ofcom-amateur/components.ts';
import { inferredFrom, spreadsheetCellReader } from '../sources/ofcom-amateur/spreadsheet-cells.ts';
import { parseJsonObject } from '../shared/json-shape.ts';
import { recordedGap } from '../shared/quality-observations.ts';
import type { LeavesOut, QualityObservation } from '../shared/utils.ts';
import { parseHistoryCsv, parseHistoryMeta, statusMeaning, type HistoryRow, type SccHistory } from '../sources/rsgb-scc/history.ts';

// A two-character bucket larger than this is subdivided by third character so
// no shard fetch is ever more than a few tens of KB gzipped. Chosen so a full
// child shard stays around a few hundred KB raw (~tens of KB over the wire).
export const SHARD_SPLIT_THRESHOLD = 2000;

// History-string marker characters (everything that is NOT a status letter).
// Kept out of the status-letter alphabet by the assigner below.
export const MARKERS = {
  '.': 'not present in this dataset',
  '?': 'listed, but this dataset carries no status column',
  '-': 'listed, with a blank status',
  '!': 'listed more than once, and the rows do not give the same status (one may be blank)',
} as const;

const RESERVED_CHARS = new Set(Object.keys(MARKERS));

// One folded observation row, normalised across the two lanes.
interface SourceRow {
  callsign: string;
  status: string | null; // null = the file carries no status column
  product: string | null;
  type: string | null;
  created: string | null;
  modified: string | null;
  // The licence-version's own last-modified stamp (2026-schema
  // `licence_version_last_modified_date`), which populates for allocated rows
  // where the plain `modified` column is blank; the source-intrinsic timestamp
  // the twin-conflict recency annotation reads (#633).
  versionModified: string | null;
  originalStart: string | null;
}

// One dataset as the manifest publishes it (`rows`/`unkeyable` are filled in
// during the fold).
export interface ShardDataset {
  key: string;
  lane: 'open-data' | 'foi';
  entry: string;
  file: string | null;
  vintage: string | null;
  title: string;
  classes: string[];
  href: string;
  rows: number;
  // Rows whose cleaned form is empty (no A-Z/0-9// characters at all, e.g. a
  // ",," token) - unaddressable by callsign, so they cannot join a shard.
  // Counted here rather than silently dropped.
  unkeyable: number;
  // Coverage intent as published (intendedCoverage in meta.json); null =
  // undeclared, as for most releases on request. Absence is only ever evidence
  // in a declared-complete dataset, and even then only as a lead (see
  // coverageNote).
  intendedComplete: boolean | null;
  scopeNotes: string;
  // Verified-quality observations that mean the list omits records it should
  // hold - absence there is NOT evidence, even where intent said complete.
  coverageNote: string;
  // The same in a reader's words, where the observation gives them.
  leavesOut?: LeavesOut;
  // The list has no column for a status, so it gives none for any callsign.
  noStatuses?: true;
}

interface DatasetSource {
  dataset: ShardDataset;
  loadRows: () => SourceRow[];
}

interface OpenDataMeta {
  intendedCoverage?: { complete: boolean; scopeNotes?: string };
  qualityObservations?: QualityObservation[];
}

// Latest register-snapshot observation for one entity (arrays: one snapshot
// can list a cleaned form more than once).
interface LatestObservation {
  d: number;
  statuses: string[];
  products: string[];
  types: string[];
}

// One conflicting twin row of the latest register snapshot: the raw token
// verbatim (so an abnormal spelling stays visible), its status and product, and
// its source-intrinsic last-modified stamp. Surfaced so the page can annotate a
// cleaned-key conflict with normality and recency context (#633) - never to
// pick a winner.
interface TwinVariant {
  raw: string;
  status: string;
  product: string;
  modified: string;
}

interface EntityAcc {
  h: string; // grows dataset by dataset; padded to full length at emit
  forms: Set<string> | null;
  latest: LatestObservation | null;
  dates: { c: string; m: string; o: string } | null;
  // The latest register snapshot's per-variant rows, ONLY when that snapshot
  // lists the cleaned form more than once (else null). Refreshed each register
  // snapshot so it always tracks `latest`.
  twins: TwinVariant[] | null;
  multi: number[];
  // Of an entry a spreadsheet damaged: the callsign it was, or why none is named.
  joinedTo: string | null;
  leftAlone: string | null;
  // Of a callsign: the files that give a date in its place, each with the date.
  inferred: [number, string][];
}

// Per-dataset aggregation for one cleaned form, discarded once the dataset's
// column of the history string is written.
interface CellAgg {
  count: number;
  statuses: Set<string>;
  products: Set<string>;
  types: Set<string>;
  onlyRow: SourceRow | null; // the row, only while count === 1
  rows: SourceRow[]; // every row of this cleaned form, for the twin breakdown
}

export interface ShardBuildSummary {
  outputDir: string;
  datasets: number;
  callsigns: number;
  unkeyableRows: number;
  shards: number;
  totalBytes: number;
  manifestBytes: number;
  largestShard: { name: string; bytes: number; callsigns: number };
}

// ---------------------------------------------------------------------------
// Dataset enumeration: both lanes resolved to the same SourceRow shape, in
// deterministic (vintage, key) order.

export function openDataSources(archiveDir: string): DatasetSource[] {
  return listArchiveKeys().sort().map(key => {
    const metaPath = path.join(archiveDir, key, 'meta.json');
    const meta: OpenDataMeta = fs.existsSync(metaPath)
      ? parseJsonObject(fs.readFileSync(metaPath, 'utf8'), metaPath) as OpenDataMeta
      : {};
    const dataset: ShardDataset = {
      key: `open-data--${key}`,
      lane: 'open-data',
      entry: key,
      file: null,
      vintage: key,
      title: `Ofcom open data, ${key}`,
      classes: ['register-snapshot'],
      href: `datasets/open-data/${key}/index.html`,
      rows: 0,
      unkeyable: 0,
      intendedComplete: meta.intendedCoverage === undefined ? null : meta.intendedCoverage.complete,
      scopeNotes: meta.intendedCoverage?.scopeNotes ?? '',
      ...recordedGap(meta.qualityObservations),
    };
    return {
      dataset,
      loadRows: (): SourceRow[] => {
        const records = parseCsvCached(derivedEntryFile(key, 'normalised.csv', archiveDir), { columns: true, skip_empty_lines: true });
        const hasStatus = records.length > 0 && Object.hasOwn(records[0], 'status');
        return records.map(r => ({
          callsign: r.callsign ?? '',
          status: hasStatus ? (r.status ?? '') : null,
          product: r.product ?? null,
          type: r.type ?? null,
          created: r.created_date ?? null,
          modified: r.last_modified_date ?? null,
          versionModified: r.licence_version_last_modified_date ?? null,
          originalStart: r.licence_version_original_start_date ?? null,
        }));
      },
    };
  });
}

export function foiSources(foiDir: string): DatasetSource[] {
  // buildFoiObservations already folds every callsign-bearing normalised FOI
  // file (and only those) into one union; group its rows back into per-file
  // datasets so each file is one history-string position.
  const rows = buildFoiObservations(foiDir);
  const groups = new Map<string, FoiObservationRow[]>();
  for (const row of rows) {
    const groupKey = `${row.entry}/${row.sourceFile}`;
    const group = groups.get(groupKey);
    if (group) group.push(row);
    else groups.set(groupKey, [row]);
  }
  // The archive entry's own declared title (meta.json, a mandatory field) -
  // the friendly publication name, never the raw entry key (issue #954: a
  // disagreement narrative or provenance fold naming this dataset must read
  // "Radio amateur licence breakdown by duration held and age", not
  // "wdtk-1180568--licence-breakdown-duration-age"). Cached per entry: several
  // groups (one per declared file/sheet) commonly share one FOI entry.
  const titleCache = new Map<string, string>();
  const titleOf = (entry: string): string => {
    const cached = titleCache.get(entry);
    if (cached !== undefined) return cached;
    const title = readFoiEntryMeta(foiDir, entry).title;
    // A present-but-blank (or missing, despite the declared type) title is a
    // data-integrity defect on the archive entry itself (every FOI meta.json
    // must declare a non-empty title) - fail loud and locatable rather than
    // silently shipping an empty label (issue #954). Every entry reaching
    // here was just enumerated from this same foiDir by buildFoiObservations,
    // so this is never the "genuinely no meta.json" case a test fixture could
    // hit; typeof-checked rather than trusting the readFoiEntryMeta cast.
    if (typeof title !== 'string' || title.trim() === '') {
      throw new Error(`${path.join(foiDir, entry, 'meta.json')}: title is missing or blank - every FOI entry must declare a non-empty title`);
    }
    titleCache.set(entry, title);
    return title;
  };
  const sources: DatasetSource[] = [];
  for (const [groupKey, group] of [...groups.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const first = group[0];
    const { intendedCoverage, qualityObservations } = readFoiEntryMeta(foiDir, first.entry);
    const dataset: ShardDataset = {
      key: `foi--${groupKey}`,
      lane: 'foi',
      entry: first.entry,
      file: first.sourceFile,
      vintage: first.vintage,
      title: titleOf(first.entry),
      classes: first.datasetClasses.split(',').filter(c => c !== ''),
      href: `datasets/foi/${first.entry}/index.html`,
      rows: 0,
      unkeyable: 0,
      intendedComplete: intendedCoverage?.complete ?? null,
      scopeNotes: intendedCoverage?.scopeNotes ?? '',
      ...recordedGap(qualityObservations),
    };
    sources.push({
      dataset,
      loadRows: (): SourceRow[] => group.map(r => ({
        callsign: r.callsign,
        status: r.values['status'] ?? null,
        product: r.values['licence_class'] ?? null,
        type: null,
        created: null,
        modified: null,
        versionModified: null,
        originalStart: null,
      })),
    });
  }
  return sources;
}

// Vintage-major dataset order: the history string reads oldest to newest.
// String comparison is enough for the ISO-ordered vintages the archive uses
// ('2016-09' sorts before '2016-09-20'); a null vintage sorts first, honestly
// unknown rather than guessed.
function datasetOrder(a: DatasetSource, b: DatasetSource): number {
  const av = a.dataset.vintage ?? '';
  const bv = b.dataset.vintage ?? '';
  if (av !== bv) return av < bv ? -1 : 1;
  return a.dataset.key < b.dataset.key ? -1 : a.dataset.key > b.dataset.key ? 1 : 0;
}

// ---------------------------------------------------------------------------
// Status letters: assigned on first encounter in the fixed processing order
// (deterministic for a given archive). Prefers a letter from the status's own
// text so the legend stays humanly guessable (Allocated -> A, Reserved -> R).
class StatusLetters {
  private readonly byStatus = new Map<string, string>();
  private readonly used = new Set<string>(RESERVED_CHARS);

  letterFor(status: string): string {
    const existing = this.byStatus.get(status);
    if (existing !== undefined) return existing;
    const candidates = `${status.toUpperCase().replace(/[^A-Z0-9]/g, '')}ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789`;
    for (const ch of candidates) {
      if (!this.used.has(ch)) {
        this.used.add(ch);
        this.byStatus.set(status, ch);
        return ch;
      }
    }
    throw new Error(`status-letter alphabet exhausted assigning "${status}" - more distinct status values than letters`);
  }

  legend(): Record<string, string> {
    const legend: Record<string, string> = {};
    for (const [status, letter] of [...this.byStatus.entries()].sort(([, a], [, b]) => (a < b ? -1 : 1))) {
      legend[letter] = status;
    }
    return legend;
  }
}

// The history-string character for one dataset's aggregated sightings of one
// cleaned form. Rows that differ are surfaced as '!' - never resolved to a winner.
function cellChar(cell: CellAgg, letters: StatusLetters): string {
  const statuses = [...cell.statuses];
  if (statuses.length === 0) return '?'; // no status column in this file
  if (statuses.length > 1) return '!';
  const only = statuses[0].trim();
  return only === '' ? '-' : letters.letterFor(only);
}

// ---------------------------------------------------------------------------
// Sharding.

// The two-character shard bucket for a cleaned form ('irregular' when the
// first two characters are not both plain [A-Z0-9], e.g. visitor M/ forms).
export function shardBucketOf(cleaned: string): string {
  const two = cleaned.slice(0, 2);
  return /^[A-Z0-9]{2}$/.test(two) ? two : 'irregular';
}

// The most characters a shard's name can have: see SHARDING above.
const LONGEST_SHARD_NAME = 4;

// The first `length` characters of a cleaned form, where all are [A-Z0-9].
function plainPrefix(cleaned: string, length: number): string | null {
  const prefix = cleaned.slice(0, length);
  return prefix.length === length && /^[A-Z0-9]+$/.test(prefix) ? prefix : null;
}

// The shard file a cleaned form lands in, given the final shard-name set: the
// longest [A-Z0-9] prefix among the names, then the fallback. The client
// mirrors this against the manifest's shard list.
export function shardNameFor(cleaned: string, shardNames: ReadonlySet<string>): string {
  for (let length = LONGEST_SHARD_NAME; length >= 2; length -= 1) {
    const prefix = plainPrefix(cleaned, length);
    if (prefix !== null && shardNames.has(prefix)) return prefix;
  }
  return 'irregular';
}

// Put one group of keys in the map: whole where it is small enough or its name
// can grow no longer, else divided by its next character, the residue (keys
// with no plain next character) keeping the group's own name.
function addShards(shards: Map<string, string[]>, name: string, keys: string[], threshold: number): void {
  if (name === 'irregular' || keys.length <= threshold || name.length >= LONGEST_SHARD_NAME) {
    shards.set(name, keys);
    return;
  }
  const residue: string[] = [];
  const children = new Map<string, string[]>();
  for (const key of keys) {
    const longer = plainPrefix(key, name.length + 1);
    if (longer === null) {
      residue.push(key);
      continue;
    }
    const child = children.get(longer);
    if (child) child.push(key);
    else children.set(longer, [key]);
  }
  if (residue.length > 0) shards.set(name, residue);
  for (const [child, childKeys] of [...children.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    addShards(shards, child, childKeys, threshold);
  }
}

// Partition sorted entity keys into the final shard map: two-character
// buckets, any over the threshold divided as SHARDING above describes.
export function partitionShards(sortedKeys: readonly string[], threshold: number = SHARD_SPLIT_THRESHOLD): Map<string, string[]> {
  const buckets = new Map<string, string[]>();
  for (const key of sortedKeys) {
    const bucket = shardBucketOf(key);
    const list = buckets.get(bucket);
    if (list) list.push(key);
    else buckets.set(bucket, [key]);
  }
  const shards = new Map<string, string[]>();
  for (const [bucket, keys] of [...buckets.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    addShards(shards, bucket, keys, threshold);
  }
  return shards;
}

// ---------------------------------------------------------------------------
// The regional letters, for the lookup page.

const RSL_TABLE_FILE = path.resolve(import.meta.dirname, '..', '..', 'reference-data', 'rsl.csv');

/**
 * Each regional letter's place and who uses it, as reference-data/rsl.csv has
 * them. Sent in the manifest, which the lookup page reads on every lookup, so
 * the page can say what the letter in a typed callsign means - of a callsign
 * with no record too, where there is no record to carry it. Fails if the file
 * gives a letter twice or leaves one without a place: a table that guessed
 * would have the page state a place it does not know.
 */
export function regionalLetterTable(file: string = RSL_TABLE_FILE): Record<string, { region: string; scope: string }> {
  const rows = parseCsvCached(file, { columns: true, skip_empty_lines: true }) as Record<string, string>[];
  const table: Record<string, { region: string; scope: string }> = {};
  for (const row of rows) {
    const letter = row.rsl ?? '';
    const region = row.region ?? '';
    const scope = row.scope ?? '';
    if (!/^[A-Z]$/.test(letter)) throw new Error(`regionalLetterTable: ${file} has a regional letter that is not one capital letter: ${JSON.stringify(letter)}`);
    if (region === '') throw new Error(`regionalLetterTable: ${file} gives no place for the letter ${letter}`);
    // The page has words for these two and no others; a third would be shown
    // in the words for the first.
    if (scope !== 'all' && scope !== 'full-club-only') throw new Error(`regionalLetterTable: ${file} gives the letter ${letter} a scope the lookup page has no words for: ${JSON.stringify(scope)}`);
    if (Object.hasOwn(table, letter)) throw new Error(`regionalLetterTable: ${file} lists the letter ${letter} twice`);
    table[letter] = { region, scope };
  }
  return Object.fromEntries(Object.entries(table).sort(([a], [b]) => (a < b ? -1 : 1)));
}

const TEMPORARY_LETTER_FILE = path.resolve(import.meta.dirname, '..', '..', 'reference-data', 'temporary-letters.csv');

/**
 * The letters that could be used for a time in a regional letter's place,
 * for the lookup page to say of such a letter more than that it is unlisted.
 * One row is one occasion: a letter may have several, kept in the file's
 * order, each with its period, whether a Notice of Variation was needed, and
 * the body whose pages record it. Kept apart from the regional letters
 * because these stand for no place. Fails on a row without a source, and on a
 * letter the regional table also lists: the page would then say of one letter
 * both that it stands for a place and that it does not.
 */
export function temporaryLetterTable(
  file: string = TEMPORARY_LETTER_FILE,
  regional: Record<string, unknown> = regionalLetterTable(),
): Record<string, TemporaryLetterUse[]> {
  const table: Record<string, TemporaryLetterUse[]> = {};
  for (const row of temporaryLetterRows(file, regional)) {
    const use: TemporaryLetterUse = { occasion: row.occasion, period: row.period, notice: row.notice, recordedBy: row.recordedBy };
    // Named only where a source limits who could use the letter.
    if (row.scope !== '') use.scope = row.scope;
    table[row.letter] = [...(Object.hasOwn(table, row.letter) ? table[row.letter] : []), use];
  }
  return Object.fromEntries(Object.entries(table).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/**
 * Every row of the file as it stands, in the file's order and with what the
 * lookup page is not sent: its sources, and the example callsign a source
 * gives. The Anatomy page's table of these letters is bound to this by test,
 * so the page and the lookup cannot come to disagree. The refusals are here,
 * once, for both.
 */
export function temporaryLetterRows(
  file: string = TEMPORARY_LETTER_FILE,
  regional: Record<string, unknown> = regionalLetterTable(),
): TemporaryLetterRow[] {
  const rows = parseCsvCached(file, { columns: true, skip_empty_lines: true }) as Record<string, string>[];
  const table: Record<string, TemporaryLetterUse[]> = {};
  const out: TemporaryLetterRow[] = [];
  for (const row of rows) {
    const letter = row.letter ?? '';
    const occasion = row.occasion ?? '';
    const period = row.period ?? '';
    const notice = row.notice_of_variation ?? '';
    const recordedBy = row.recorded_by ?? '';
    const sources = (row.sources ?? '').split(' ').filter((s) => s !== '');
    if (!/^[A-Z]$/.test(letter)) throw new Error(`temporaryLetterTable: ${file} has a letter that is not one capital letter: ${JSON.stringify(letter)}`);
    if (Object.hasOwn(regional, letter)) throw new Error(`temporaryLetterTable: ${file} lists the letter ${letter}, which the table of regional letters gives a place: it is a regional letter or it is not`);
    if (occasion === '') throw new Error(`temporaryLetterTable: ${file} gives no occasion for the letter ${letter}`);
    if (period === '') throw new Error(`temporaryLetterTable: ${file} gives no period for the letter ${letter}`);
    // The page has words for these three and no others; a fourth would be
    // shown in the words for one of them.
    if (!TEMPORARY_LETTER_NOTICES.includes(notice)) throw new Error(`temporaryLetterTable: ${file} gives the letter ${letter} a notice of variation the lookup page has no words for: ${JSON.stringify(notice)}`);
    if (recordedBy === '') throw new Error(`temporaryLetterTable: ${file} does not say who records the use of the letter ${letter}`);
    if (sources.length === 0 || sources.some((s) => !/^https:\/\/\S+$/.test(s))) throw new Error(`temporaryLetterTable: ${file} gives no source for the letter ${letter}, or one that is not an https address`);
    const scope = row.scope ?? '';
    const example = row.example ?? '';
    // Words to follow "in callsigns": a space at either end would double up or run on.
    if (scope !== scope.trim()) throw new Error(`temporaryLetterTable: ${file} gives a scope for the letter ${letter} with a space at one end: ${JSON.stringify(scope)}`);
    // An example shows the letter where it goes, second, in a callsign's own characters.
    if (example !== '' && (!/^[A-Z0-9]{4,7}$/.test(example) || example[1] !== letter)) throw new Error(`temporaryLetterTable: ${file} gives an example for the letter ${letter} that is not a callsign with that letter second: ${JSON.stringify(example)}`);
    const uses = Object.hasOwn(table, letter) ? table[letter] : [];
    if (uses.some((u) => u.occasion === occasion && u.period === period)) throw new Error(`temporaryLetterTable: ${file} lists the letter ${letter} for ${occasion} in ${period} twice`);
    table[letter] = [...uses, { occasion, period, notice, recordedBy }];
    // Pages that add to the row without being what it rests on.
    const further = (row.further ?? '').split(' ').filter((s) => s !== '');
    if (further.some((s) => !/^https:\/\/\S+$/.test(s))) throw new Error(`temporaryLetterTable: ${file} gives a further link for the letter ${letter} that is not an https address`);
    if (further.some((s) => sources.includes(s))) throw new Error(`temporaryLetterTable: ${file} gives a further link for the letter ${letter} that is already a source of the row`);
    out.push({ letter, occasion, period, notice, recordedBy, scope, example, sources, further });
  }
  return out;
}

const TEMPORARY_SUFFIX_FILE = path.resolve(import.meta.dirname, '..', '..', 'reference-data', 'temporary-suffixes.csv');

/**
 * The suffixes that could be added after a slash for a time (/23C), for the
 * lookup page to say of a callsign typed with one what is recorded of the
 * suffix. The same shape and the same refusals as the letters above; `reason`
 * carries its own lead-in ("for the Coronation", "in recognition of ..."),
 * because the sources do not all give an occasion.
 */
export function temporarySuffixTable(file: string = TEMPORARY_SUFFIX_FILE): Record<string, TemporarySuffixUse[]> {
  const table: Record<string, TemporarySuffixUse[]> = {};
  for (const { suffix, reason, period, notice, recordedBy } of temporarySuffixRows(file)) {
    table[suffix] = [...(Object.hasOwn(table, suffix) ? table[suffix] : []), { reason, period, notice, recordedBy }];
  }
  return Object.fromEntries(Object.entries(table).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/**
 * Every row of the suffix file, in its order and with its sources, for the
 * Anatomy page's table to be held to by test. The refusals are here, once,
 * for both, as they are for the letters.
 */
export function temporarySuffixRows(file: string = TEMPORARY_SUFFIX_FILE): TemporarySuffixRow[] {
  const rows = parseCsvCached(file, { columns: true, skip_empty_lines: true }) as Record<string, string>[];
  const out: TemporarySuffixRow[] = [];
  for (const row of rows) {
    const suffix = row.suffix ?? '';
    const reason = row.reason ?? '';
    const period = row.period ?? '';
    const notice = row.notice_of_variation ?? '';
    const recordedBy = row.recorded_by ?? '';
    const sources = (row.sources ?? '').split(' ').filter((s) => s !== '');
    // As the lookup cleans what is typed: upper case, letters and digits.
    if (!/^[A-Z0-9]{1,6}$/.test(suffix)) throw new Error(`temporarySuffixTable: ${file} has a suffix that is not one to six capital letters or digits: ${JSON.stringify(suffix)}`);
    if (reason === '') throw new Error(`temporarySuffixTable: ${file} gives no reason for the suffix ${suffix}`);
    if (period === '') throw new Error(`temporarySuffixTable: ${file} gives no period for the suffix ${suffix}`);
    if (!TEMPORARY_LETTER_NOTICES.includes(notice)) throw new Error(`temporarySuffixTable: ${file} gives the suffix ${suffix} a notice of variation the lookup page has no words for: ${JSON.stringify(notice)}`);
    if (recordedBy === '') throw new Error(`temporarySuffixTable: ${file} does not say who records the use of the suffix ${suffix}`);
    if (sources.length === 0 || sources.some((s) => !/^https:\/\/\S+$/.test(s))) throw new Error(`temporarySuffixTable: ${file} gives no source for the suffix ${suffix}, or one that is not an https address`);
    if (out.some((u) => u.suffix === suffix && u.reason === reason && u.period === period)) throw new Error(`temporarySuffixTable: ${file} lists the suffix ${suffix} ${reason} in ${period} twice`);
    out.push({ suffix, reason, period, notice, recordedBy, sources });
  }
  return out;
}

/** One occasion on which a suffix could be added, as the lookup page is sent it. */
export interface TemporarySuffixUse { reason: string; period: string; notice: string; recordedBy: string }

/** One occasion on which a letter could be used, as the lookup page is sent it. */
export interface TemporaryLetterUse { occasion: string; period: string; notice: string; recordedBy: string; scope?: string }
export interface TemporaryLetterRow { letter: string; occasion: string; period: string; notice: string; recordedBy: string; scope: string; example: string; sources: string[]; further: string[] }

/** A row of the suffix file, with the sources the lookup page is not sent. */
export interface TemporarySuffixRow extends TemporarySuffixUse { suffix: string; sources: string[] }

/** What a row may say of a Notice of Variation: the three the lookup page has words for. */
const TEMPORARY_LETTER_NOTICES: readonly string[] = ['required', 'not-required', 'not-stated'];

const CONTEST_TABLE_FILE = path.resolve(import.meta.dirname, '..', '..', 'reference-data', 'rsgb-special-contest-calls.csv');
const CONTEST_META_FILE = path.resolve(import.meta.dirname, '..', '..', 'reference-data', 'rsgb-special-contest-calls.meta.json');
const CONTEST_HISTORY_FILE = path.resolve(import.meta.dirname, '..', '..', 'reference-data', 'rsgb-special-contest-calls-history.csv');
const CONTEST_HISTORY_META_FILE = path.resolve(import.meta.dirname, '..', '..', 'reference-data', 'rsgb-special-contest-calls-history.meta.json');

// What one copy of the table is the first to say of a code: `t` is the copy's
// place among the tables, `s` its status as spelt there (empty where that copy
// gives none), `c` the callsign it is listed against where one is given, and
// `other` that the status stands and only that callsign changed. With neither
// a status nor a callsign, that copy no longer lists it. `b` is the status in
// the copy just before, where that is not the `s` of the change before this
// one: a status can be spelt another way, or first given, without a change.
// `h` is who a copy that gives no status says holds it: "Individual", or a club.
// Where the copy before gives another name, `b` is that name.
export interface ContestChange { t: number; s: string; c?: string; h?: string; other?: true; b?: string }
export interface ContestHistory {
  // Oldest first. A table's day is the one it says it was updated; where that
  // is no later than the day given for the table before, it is the day we
  // fetched it, and says so. `saved` is when the Internet Archive saved a page
  // with that table, as its addresses write it, where we know of one.
  // `heldOnly` marks one that lists only the callsigns that were held and gives
  // no date, so its day is the one the archive saved it.
  tables: { day: string; fetched?: true; saved?: string; heldOnly?: true }[];
  // Only codes with something to add: one listed throughout with one status,
  // spelt one way, and against no callsign is left out, and the table's status
  // stands for it.
  changes: Record<string, ContestChange[]>;
}

/**
 * When each special contest callsign's status changed, as the copies of the
 * published table show it, and the callsign it is listed against each time. A
 * status only spelt another way is not a change.
 */
export function contestCallsignHistory(history: SccHistory = {
  rows: parseHistoryCsv(fs.readFileSync(CONTEST_HISTORY_FILE, 'utf8'), CONTEST_HISTORY_FILE),
  tables: parseHistoryMeta(fs.readFileSync(CONTEST_HISTORY_META_FILE, 'utf8'), CONTEST_HISTORY_META_FILE),
}): ContestHistory {
  const place = new Map(history.tables.map((table, i) => [table.fetched, i]));
  const firstFull = history.tables.findIndex((table) => table.heldOnly !== true);
  if (firstFull === -1 && history.tables.length > 0) throw new Error('contestCallsignHistory: there is a list of held callsigns only and no full table after it');
  // The page tells such a list only as the earliest thing held.
  if (history.tables.some((table, i) => table.heldOnly === true && i > 0)) throw new Error('contestCallsignHistory: a list of held callsigns only comes after another table, and there are no words for that');
  const all = new Map<string, { changes: ContestChange[]; last: HistoryRow }>();
  for (const row of history.rows) {
    const t = place.get(row.fetched);
    if (t === undefined) throw new Error(`contestCallsignHistory: a row for ${row.scc_code} is from a copy fetched ${row.fetched}, which is not among the tables`);
    // The callsign becomes a link on the page, so it has to look like one.
    if (row.base_callsign !== '' && !/^[A-Z0-9]+$/.test(row.base_callsign)) throw new Error(`contestCallsignHistory: ${row.scc_code} is listed against ${JSON.stringify(row.base_callsign)}, which is not letters and digits alone`);
    // Who holds it is said exactly where a callsign is given and a status is
    // not. The page has no words for any other row.
    if ((row.held_by !== undefined && row.held_by.trim() !== '') !== (row.base_callsign !== '' && row.status === '')) throw new Error(`contestCallsignHistory: ${row.scc_code} has a callsign, status, and holder that do not go together in the copy fetched ${row.fetched}`);
    if (row.held_by === undefined && history.tables[t].heldOnly === true) throw new Error(`contestCallsignHistory: ${row.scc_code} is not held in the copy fetched ${row.fetched}, which is marked as listing only held callsigns`);
    const change: ContestChange = { t, s: row.status, ...(row.base_callsign === '' ? {} : { c: row.base_callsign }), ...(row.held_by === undefined ? {} : { h: row.held_by }) };
    const said = all.get(row.scc_code);
    if (said === undefined) {
      all.set(row.scc_code, { changes: [change], last: row });
      continue;
    }
    const { status: before } = said.last;
    if (before !== said.changes[said.changes.length - 1].s) change.b = before;
    if (statusMeaning(said.last) !== statusMeaning(row)) said.changes.push(change);
    else {
      // Whether another name is another club or the same one respelt is not for
      // this to say, so it gives both; other capitals are the same name.
      const renamed = said.last.held_by !== undefined && row.held_by !== undefined && said.last.held_by.toLowerCase() !== row.held_by.toLowerCase();
      const other = said.last.base_callsign !== row.base_callsign;
      if (other || renamed) said.changes.push({ ...change, ...(other ? { other: true } : {}), ...(renamed ? { b: said.last.held_by } : {}) });
    }
    said.last = row;
  }
  const changes: Record<string, ContestChange[]> = {};
  for (const [code, said] of [...all].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const [first] = said.changes;
    if (said.changes.length > 1 || first.t !== firstFull || first.c !== undefined || first.s !== said.last.status) changes[code] = said.changes;
  }
  const tables: ContestHistory['tables'] = [];
  for (const table of history.tables) {
    const before = tables.at(-1);
    const undated = before !== undefined && table.updated <= before.day;
    const savedAt = (url: string | undefined): string | undefined => /^https:\/\/web\.archive\.org\/web\/(\d{14})\//.exec(url ?? '')?.[1];
    const saved = savedAt(table.url) ?? savedAt(table.archived);
    // The page would say that we fetched it that day, which we did not.
    if (undated && savedAt(table.url) !== undefined) throw new Error(`contestCallsignHistory: the copy the archive saved on ${table.fetched} has no later date than the one before it, and there are no words for that`);
    tables.push(undated ? { day: table.fetched, fetched: true } : { day: table.updated, ...(saved === undefined ? {} : { saved }), ...(table.heldOnly === true ? { heldOnly: true } : {}) });
  }
  return { tables, changes };
}

/**
 * The special contest callsigns under each status the published table gives,
 * and the day that table says it was updated, for the lookup page to say of a
 * contest-shaped callsign what the table lists it as. A status is carried as
 * the table spells it (it has misspelt one and varied the case of another):
 * the page shows the table's word, and correcting it here would put words in
 * the publisher's mouth. The callsign each is listed against goes with the
 * history (contestCallsignHistory). Refuses a code that is
 * not a letter G or M, a digit, and a letter; a code given twice; a row with
 * no status; and a table with no day of update.
 */
export function contestCallsignTable(file: string = CONTEST_TABLE_FILE, metaFile: string = CONTEST_META_FILE): { updated: string; byStatus: Record<string, string[]> } {
  const meta = parseJsonObject(fs.readFileSync(metaFile, 'utf8'), metaFile) as { upstreamUpdated?: { iso?: unknown } };
  const iso = meta.upstreamUpdated?.iso;
  const updated = typeof iso === 'string' ? iso : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(updated)) throw new Error(`contestCallsignTable: ${metaFile} gives no day the table was updated (upstreamUpdated.iso): ${JSON.stringify(updated)}`);
  const rows = parseCsvCached(file, { columns: true, skip_empty_lines: true }) as Record<string, string>[];
  const seen = new Set<string>();
  const byStatus: Record<string, string[]> = {};
  for (const row of rows) {
    const code = row.scc_code ?? '';
    const status = row.status ?? '';
    if (!/^[GM]\d[A-Z]$/.test(code)) throw new Error(`contestCallsignTable: ${file} has a code that is not G or M, a digit, and a letter: ${JSON.stringify(code)}`);
    if (seen.has(code)) throw new Error(`contestCallsignTable: ${file} lists the code ${code} twice`);
    if (status === '') throw new Error(`contestCallsignTable: ${file} gives no status for the code ${code}`);
    seen.add(code);
    (byStatus[status] ??= []).push(code);
  }
  const sorted: Record<string, string[]> = {};
  for (const status of Object.keys(byStatus).sort()) sorted[status] = byStatus[status].sort();
  return { updated, byStatus: sorted };
}

const INTERNATIONAL_SERIES_FILE = path.resolve(import.meta.dirname, '..', '..', 'reference-data', 'itu-call-sign-series.csv');

/**
 * The international table of call-sign series, row for row, for the lookup
 * page to say who the series a prefix opens with are allocated to. It is
 * written as a file of its own (itu-series.json) and not into the manifest:
 * the page asks for it only when a lookup has a prefix to place (see the
 * fetch in site/v1/callsign-page.js), so no other lookup pays for it. A
 * series given to more than one holder is carried as the table has it.
 * Refuses a series that is not two three-character codes or that runs
 * backwards, a row naming no holder, and an empty table - the
 * page's reader passes over a series it cannot read, so each would drop a
 * holder from an answer without anything failing.
 */
export function internationalSeriesTable(file: string = INTERNATIONAL_SERIES_FILE): { series: string; allocated_to: string }[] {
  const rows = parseCsvCached(file, { columns: true, skip_empty_lines: true }) as Record<string, string>[];
  if (rows.length === 0) throw new Error(`internationalSeriesTable: ${file} has no rows`);
  return rows.map((row) => {
    const series = row.series ?? '';
    const holder = row.allocated_to ?? '';
    const m = /^([A-Z0-9]{3}) - ([A-Z0-9]{3})$/.exec(series);
    if (m === null) throw new Error(`internationalSeriesTable: ${file} has a series that is not two three-character codes: ${JSON.stringify(series)}`);
    if (m[1] > m[2]) throw new Error(`internationalSeriesTable: ${file} has a series that runs backwards: ${JSON.stringify(series)}`);
    if (holder === '') throw new Error(`internationalSeriesTable: ${file} names no holder for the series ${series}`);
    return { series, allocated_to: holder };
  });
}

const SERIES_LEVELS = new Set(['Foundation', 'Intermediate', 'Full']);
const SERIES_STATUSES = new Set(['currently-issuing', 'formerly-issued']);

/**
 * The prefix series and the withheld suffixes, from the same reference data
 * the build's parser reads, for the lookup page to say of a callsign with no
 * record what the parser would have noted from its text alone. Refuses a
 * series whose level or issuing status the page has no words for.
 */
export function lookupTables(ref: ReferenceData): { prefixSeries: Record<string, { level: string; status: string }>; withheldSuffixes: string[] } {
  const prefixSeries: Record<string, { level: string; status: string }> = {};
  for (const [series, info] of [...ref.prefixSeries].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (!SERIES_LEVELS.has(info.stationLevel)) throw new Error(`lookupTables: the series ${series} has a station level the lookup page has no words for: ${JSON.stringify(info.stationLevel)}`);
    if (!SERIES_STATUSES.has(info.issuingStatus)) throw new Error(`lookupTables: the series ${series} has an issuing status the lookup page has no words for: ${JSON.stringify(info.issuingStatus)}`);
    prefixSeries[series] = { level: info.stationLevel, status: info.issuingStatus };
  }
  return { prefixSeries, withheldSuffixes: [...ref.forbiddenSuffixes].sort() };
}

// ---------------------------------------------------------------------------
// The fold + emit.

// The flags about how a value is written. The rest are about the callsign it
// names, and reading an untidied form can raise those wrongly: the hyphens in
// M/EI-8-DJ make an ordinary home callsign look malformed. The callsign page has
// words of its own for each, and a test holds it to having them.
export const WRITING_FLAGS: ReadonlySet<string> = new Set([
  'encoding-failure', 'excel-date-shape', 'hash-in-register', 'lowercase', 'spreadsheet-error-token', 'whitespace',
]);

/**
 * What is noted about how a callsign's written forms are written. A form that
 * is a date is only that: the lower-case letters of its month are the date's,
 * and saying they were read the same either way would be untrue.
 */
export function writtenFlags(forms: Iterable<string>, parseFlags: (form: string) => readonly string[]): string[] {
  const found = new Set<string>();
  for (const form of forms) {
    const flags = parseFlags(form);
    for (const flag of flags.includes('excel-date-shape') ? ['excel-date-shape'] : flags) {
      if (WRITING_FLAGS.has(flag)) found.add(flag);
    }
  }
  return [...found].sort();
}

/**
 * For each callsign, the files that do not list it and do list the same one
 * with, without, or with another regional letter: by that other form, the
 * positions of those files. From each form's history string, all of one length.
 * A file with both forms is not here, as it lists the callsign.
 */
export function listedOtherwise(histories: ReadonlyMap<string, string>): Map<string, Record<string, number[]>> {
  const sameCallsign = new Map<string, string[]>();
  for (const key of histories.keys()) {
    const core = canonicalCallsign(key);
    if (core === null) continue;
    const forms = sameCallsign.get(core);
    if (forms === undefined) sameCallsign.set(core, [key]);
    else forms.push(key);
  }
  const out = new Map<string, Record<string, number[]>>();
  for (const forms of sameCallsign.values()) {
    if (forms.length < 2) continue;
    for (const key of forms) {
      const own = histories.get(key) ?? '';
      const found = forms.filter((form) => form !== key).sort(codepointCompare).flatMap((form): [string, number[]][] => {
        const at = [...(histories.get(form) ?? '')].flatMap((mark, i) => (mark !== '.' && own[i] === '.' ? [i] : []));
        return at.length === 0 ? [] : [[form, at]];
      });
      if (found.length > 0) out.set(key, Object.fromEntries(found));
    }
  }
  return out;
}

export function buildCallsignShards(
  outputDir: string,
  options: { archiveDir?: string; foiDir?: string; ref?: ReferenceData } = {},
): ShardBuildSummary {
  const archiveDir = options.archiveDir ?? DIRS.archive;
  const foiDir = options.foiDir ?? defaultFoiDir();
  const ref = options.ref ?? loadReferenceData();

  const sources = [...openDataSources(archiveDir), ...foiSources(foiDir)].sort(datasetOrder);
  if (sources.length === 0) throw new Error('no datasets found to fold - archive missing?');

  const letters = new StatusLetters();
  const entities = new Map<string, EntityAcc>();
  const readCell = spreadsheetCellReader();

  sources.forEach((source, index) => {
    const { dataset } = source;
    const isRegister = dataset.classes.includes('register-snapshot');
    const cells = new Map<string, CellAgg>();
    const rows = source.loadRows();
    if (rows.every((row) => row.status === null)) dataset.noStatuses = true;
    for (const row of rows) {
      const cleaned = cleanedCallsign(row.callsign);
      if (cleaned === '') {
        dataset.unkeyable += 1;
        continue;
      }
      dataset.rows += 1;
      // An entry a spreadsheet damaged keeps its own record, so what the file
      // has can still be looked up, and its row also counts for the callsign
      // it was, where that is known.
      const damaged = readCell(dataset.entry, dataset.file, row.callsign);
      const joined = damaged !== null && 'callsign' in damaged ? damaged.callsign : null;
      for (const key of joined === null ? [cleaned] : [cleaned, joined]) {
        let cell = cells.get(key);
        if (cell === undefined) {
          cell = { count: 0, statuses: new Set(), products: new Set(), types: new Set(), onlyRow: null, rows: [] };
          cells.set(key, cell);
        }
        cell.count += 1;
        cell.onlyRow = cell.count === 1 ? row : null;
        cell.rows.push(row);
        if (row.status !== null) cell.statuses.add(row.status.trim());
        if (row.product !== null && row.product.trim() !== '') cell.products.add(row.product.trim());
        if (row.type !== null && row.type.trim() !== '') cell.types.add(row.type.trim());

        let entity = entities.get(key);
        if (entity === undefined) {
          entity = { h: '', forms: null, latest: null, dates: null, twins: null, multi: [], joinedTo: null, leftAlone: null, inferred: [] };
          entities.set(key, entity);
        }
        if (row.callsign !== key) {
          entity.forms ??= new Set();
          entity.forms.add(row.callsign);
        }
        if (key === cleaned && damaged !== null) {
          if ('callsign' in damaged) entity.joinedTo = damaged.callsign;
          else entity.leftAlone = damaged.reason;
        }
      }
    }

    // Close this dataset's column of every present entity's history string.
    for (const [cleaned, cell] of cells) {
      const entity = entities.get(cleaned);
      if (entity === undefined) continue; // unreachable: every cell created its entity
      entity.h = entity.h.padEnd(index, '.') + cellChar(cell, letters);
      if (cell.count > 1) entity.multi.push(index);
      // Inferred only where every row is: a file that also gives the callsign
      // itself does list it.
      const readFrom = cell.rows.map((row) => inferredFrom(cleaned, row.callsign));
      const [form] = readFrom;
      if (form !== null && !readFrom.includes(null)) entity.inferred.push([index, form]);
      if (isRegister) {
        entity.latest = {
          d: index,
          statuses: [...cell.statuses].map(s => s.trim()).filter(s => s !== '').sort(),
          products: [...cell.products].sort(),
          types: [...cell.types].sort(),
        };
        // The twin breakdown tracks the latest register snapshot: refreshed
        // whenever a register snapshot lists this form more than once, and
        // cleared to null when a later snapshot lists it exactly once (so the
        // annotation never shows a stale conflict). Rows are kept in file order
        // - the page orders the format-normal form first for presentation.
        entity.twins = cell.count > 1
          ? cell.rows.map(r => ({
              raw: r.callsign,
              status: (r.status ?? '').trim(),
              product: (r.product ?? '').trim(),
              modified: (r.versionModified ?? '').trim() || (r.modified ?? '').trim(),
            }))
          : null;
      }
      if (dataset.lane === 'open-data') {
        // Dates travel only when the publication lists the form exactly once -
        // two rows would make any single set of dates an arbitrary pick.
        entity.dates = cell.count === 1 && cell.onlyRow !== null
          ? {
              c: (cell.onlyRow.created ?? '').trim(),
              m: (cell.onlyRow.modified ?? '').trim(),
              o: (cell.onlyRow.originalStart ?? '').trim(),
            }
          : null;
      }
    }
  });

  // Pad every history string to the full dataset count.
  const datasetCount = sources.length;
  for (const entity of entities.values()) entity.h = entity.h.padEnd(datasetCount, '.');
  const otherwise = listedOtherwise(new Map([...entities].map(([cleaned, { h }]) => [cleaned, h])));

  // Parse the cleaned form once per entity with the same build-time parser the
  // archive derivatives use, anchored on the latest register product and the
  // latest open-data original-start date (so e.g. the forbidden-suffix
  // temporal flag has its inputs). Collect the vocabularies as we go.
  const productSet = new Set<string>();
  const typeSet = new Set<string>();
  const classSet = new Set<string>();
  const parsed = new Map<string, ReturnType<typeof parseCallsign>>();
  for (const [cleaned, entity] of entities) {
    const latestProduct = entity.latest?.products[0] ?? '';
    const components = parseCallsign(cleaned, latestProduct, ref, entity.dates?.o ?? '');
    parsed.set(cleaned, components);
    if (components.impliedClass !== '') classSet.add(components.impliedClass);
    if (entity.latest !== null) {
      for (const p of entity.latest.products) productSet.add(p);
      for (const t of entity.latest.types) typeSet.add(t);
    }
  }
  const productVocab = [...productSet].sort();
  const typeVocab = [...typeSet].sort();
  const classVocab = [...classSet].sort();
  const productIndex = new Map(productVocab.map((v, i) => [v, i]));
  const typeIndex = new Map(typeVocab.map((v, i) => [v, i]));
  const classIndex = new Map(classVocab.map((v, i) => [v, i]));

  // Emit one compact record per entity (see the module header for the shape).
  const recordFor = (cleaned: string, entity: EntityAcc): Record<string, unknown> => {
    const record: Record<string, unknown> = { h: entity.h };
    if (entity.latest !== null) {
      const l: Record<string, unknown> = { d: entity.latest.d };
      if (entity.latest.statuses.length > 0) l.s = entity.latest.statuses.map(s => letters.letterFor(s));
      if (entity.latest.products.length > 0) l.p = entity.latest.products.map(p => productIndex.get(p) ?? -1);
      if (entity.latest.types.length > 0) l.t = entity.latest.types.map(t => typeIndex.get(t) ?? -1);
      record.l = l;
    }
    if (entity.dates !== null) {
      const d: Record<string, string> = {};
      if (entity.dates.c !== '') d.c = entity.dates.c;
      if (entity.dates.m !== '') d.m = entity.dates.m;
      if (entity.dates.o !== '') d.o = entity.dates.o;
      if (Object.keys(d).length > 0) record.d = d;
    }
    const components = parsed.get(cleaned);
    if (components !== undefined) {
      const a: Record<string, unknown> = {};
      if (components.parseStatus !== 'parsed') a.ps = components.parseStatus;
      if (components.prefixSeries !== '') a.pre = components.prefixSeries;
      if (components.rsl !== '') a.rsl = components.rsl;
      if (components.suffix !== '') a.sfx = components.suffix;
      if (components.placeholderForm !== '') a.ph = components.placeholderForm;
      if (components.homeCallsign !== '') a.hc = components.homeCallsign;
      const ic = classIndex.get(components.impliedClass);
      if (ic !== undefined) a.ic = ic;
      record.a = a;
      if (components.flags.length > 0) record.f = components.flags;
    }
    if (entity.forms !== null) {
      record.v = [...entity.forms].sort();
      const written = writtenFlags(entity.forms, (form) => parseCallsign(form, '', ref).flags);
      if (written.length > 0) record.w = written;
    }
    // The latest register snapshot's per-variant conflict breakdown (#633).
    // Every status here is already in `l.s` (same snapshot), so letterFor is a
    // no-op assignment and the legend cannot shift; every non-blank product is
    // already in that snapshot's product set, so its index resolves.
    if (entity.twins !== null) {
      record.tw = entity.twins.map(t => {
        const tw: Record<string, unknown> = { r: t.raw };
        if (t.status !== '') tw.s = letters.letterFor(t.status);
        if (t.modified !== '') tw.m = t.modified;
        const pi = productIndex.get(t.product);
        if (pi !== undefined) tw.p = pi;
        return tw;
      });
    }
    if (entity.multi.length > 0) record.m = entity.multi;
    if (entity.joinedTo !== null) record.j = entity.joinedTo;
    if (entity.leftAlone !== null) record.n = entity.leftAlone;
    if (entity.inferred.length > 0) record.i = entity.inferred;
    const forms = otherwise.get(cleaned);
    if (forms !== undefined) record.o = forms;
    return record;
  };

  const sortedKeys = [...entities.keys()].sort();
  const shards = partitionShards(sortedKeys);

  fs.mkdirSync(outputDir, { recursive: true });
  let totalBytes = 0;
  let unkeyableRows = 0;
  const largestShard = { name: '', bytes: 0, callsigns: 0 };
  for (const [name, keys] of shards) {
    const callsigns: Record<string, unknown> = {};
    for (const key of keys) {
      const entity = entities.get(key);
      if (entity === undefined) continue; // unreachable: keys come from the entity map
      callsigns[key] = recordFor(key, entity);
    }
    const json = JSON.stringify({ shard: name, callsigns });
    const filePath = path.join(outputDir, `${name}.json`);
    fs.writeFileSync(filePath, json);
    totalBytes += Buffer.byteLength(json);
    if (Buffer.byteLength(json) > largestShard.bytes) {
      largestShard.name = name;
      largestShard.bytes = Buffer.byteLength(json);
      largestShard.callsigns = keys.length;
    }
  }
  for (const source of sources) unkeyableRows += source.dataset.unkeyable;

  const manifest = {
    schemaVersion: 1,
    generator: 'src/ci/build-callsign-shards.ts (issue #594)',
    regionalLetters: regionalLetterTable(),
    temporaryLetters: temporaryLetterTable(),
    temporarySuffixes: temporarySuffixTable(),
    ...lookupTables(ref),
    contestCallsigns: { ...contestCallsignTable(), history: contestCallsignHistory() },
    counts: { datasets: datasetCount, callsigns: entities.size, shards: shards.size, unkeyableRows },
    legend: { statuses: letters.legend(), markers: MARKERS },
    vocab: { product: productVocab, type: typeVocab, impliedClass: classVocab },
    shards: [...shards.keys()],
    datasets: sources.map(s => s.dataset),
  };
  const manifestJson = JSON.stringify(manifest);
  fs.writeFileSync(path.join(outputDir, 'datasets.json'), manifestJson);
  fs.writeFileSync(path.join(outputDir, 'itu-series.json'), JSON.stringify({ series: internationalSeriesTable() }));

  return {
    outputDir,
    datasets: datasetCount,
    callsigns: entities.size,
    unkeyableRows,
    shards: shards.size,
    totalBytes,
    manifestBytes: Buffer.byteLength(manifestJson),
    largestShard,
  };
}

if (import.meta.main) {
  const args = process.argv.slice(2).filter(a => a.trim().length > 0);
  const outputDir = args[0] ?? path.join('_site', 'callsign', 'data');
  const summary = buildCallsignShards(outputDir);
  console.log(`built callsign shards in ${summary.outputDir}`);
  console.log(`  datasets: ${summary.datasets}, callsigns: ${summary.callsigns}, unkeyable rows: ${summary.unkeyableRows}`);
  console.log(`  shards: ${summary.shards}, total ${(summary.totalBytes / 1024 / 1024).toFixed(1)} MB (manifest ${(summary.manifestBytes / 1024).toFixed(1)} KB)`);
  console.log(`  largest shard: ${summary.largestShard.name}.json - ${(summary.largestShard.bytes / 1024).toFixed(1)} KB, ${summary.largestShard.callsigns} callsigns`);
  const largest = fs.readFileSync(path.join(outputDir, `${summary.largestShard.name}.json`));
  console.log(`  largest shard gzipped: ${(zlib.gzipSync(largest, { level: 9 }).length / 1024).toFixed(1)} KB`);
}
