/**
 * What changed in a new list since the last whole one (issue #1091): the counts
 * a person needs in order to decide whether to merge it, and the one change that
 * stops it.
 *
 * It counts and compares, and gives no cause. It reads the files as published,
 * because a new list is committed without any file derived from it (ADR 0021).
 *
 * It is compared with the last list that is declared whole and not recorded as
 * leaving anything out. Against a list with a gap, every callsign the gap had
 * hidden would be reported as new, and a gap that stays would not be reported.
 */

import * as fs from 'fs';
import * as path from 'path';
import { parse } from 'csv-parse/sync';
import { DIRS } from '../shared/constants.ts';
import { listArchiveKeys, parseSourceFileName } from '../shared/archive.ts';
import { parseJsonObject } from '../shared/json-shape.ts';
import { mdCode } from '../shared/markdown.ts';
import { readSourceText } from '../shared/source-text.ts';
import type { ArchiveMeta } from '../shared/utils.ts';
import { observeEntryHeader } from '../sources/ofcom-amateur/detect-variant.ts';
import { mappingForVariant, rawColumnForCanonical } from '../sources/ofcom-amateur/normalise.ts';

type ListMeta = ArchiveMeta & { converter?: { variant?: string }; normalised?: { headerVariant?: string } };
type Counts = Map<string, number>;

const COMPARED = ['status', 'product', 'type'] as const;
type Compared = (typeof COMPARED)[number];

interface ListRead {
  key: string;
  has: ReadonlySet<Compared>;
  rows: Record<Compared, string>[];
  // The first row of each callsign: some lists repeat a couple of hundred.
  byCallsign: Map<string, Record<Compared, string>>;
}

export interface ColumnChange {
  column: Compared;
  // Whether each list has the column at all. The rest is empty unless both do.
  present: { before: boolean; after: boolean };
  blank: { before: number; after: number };
  arrived: [value: string, rows: number][];
  left: [value: string, rows: number][];
}

export interface ListChanges {
  before: { key: string; callsigns: number };
  after: { callsigns: number };
  added: Counts;
  gone: Counts;
  moved: Counts;
  // Of the callsigns in the list before, the share that are not in this one.
  goneShare: number;
  columns: ColumnChange[];
}

// The share of callsigns that may go from one whole list to the next before the
// list is stopped. Of the eight lists to December 2026 that can be compared, the
// four that left something out had lost 2.9% to 28.7%, and the other four at most
// 0.53%, over seven months.
const GONE_SHARE_ALLOWED = 0.01;

function readMeta(key: string): ListMeta {
  const file = path.join(DIRS.archive, key, 'meta.json');
  return parseJsonObject(fs.readFileSync(file, 'utf8'), file) as ListMeta;
}

const isWhole = (meta: ListMeta): boolean => meta.intendedCoverage?.complete === true;
const leavesSomeOut = (meta: ListMeta): boolean => (meta.qualityObservations ?? []).some(o => o.coverageAffecting === true);

function readList(key: string, meta: ListMeta): ListRead | undefined {
  const dir = path.join(DIRS.archive, key);
  const variant = meta.converter?.variant ?? meta.normalised?.headerVariant ?? observeEntryHeader(dir, { files: meta.files }).variant;
  const mapping = variant === undefined ? undefined : mappingForVariant(variant);
  const callsignColumn = mapping === undefined ? undefined : rawColumnForCanonical(mapping, 'callsign');
  // Columns nobody has described are refused where the list is projected.
  if (mapping === undefined || callsignColumn === undefined) return undefined;

  const from = new Map(COMPARED.map(column => [column, rawColumnForCanonical(mapping, column)]));
  const records = parse(readSourceText(path.join(dir, parseSourceFileName(meta))), { columns: true, skip_empty_lines: true, bom: true }) as Record<string, string | undefined>[];
  const rows: ListRead['rows'] = [];
  const byCallsign: ListRead['byCallsign'] = new Map();
  for (const record of records) {
    const value = (column: Compared): string => (record[from.get(column) ?? ''] ?? '').trim();
    const row = { status: value('status'), product: value('product'), type: value('type') };
    rows.push(row);
    const callsign = (record[callsignColumn] ?? '').trim();
    if (callsign !== '' && !byCallsign.has(callsign)) byCallsign.set(callsign, row);
  }
  return { key, has: new Set(COMPARED.filter(column => from.get(column) !== undefined)), rows, byCallsign };
}

function count(values: Iterable<string>): Counts {
  const counts: Counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

// The most first, and in code point order where equal.
const ranked = (counts: Counts): [string, number][] =>
  [...counts].sort(([a, m], [b, n]) => n - m || (a < b ? -1 : a > b ? 1 : 0));

const named = (status: string): string => (status === '' ? '(blank)' : status);

function columnChange(column: Compared, before: ListRead, after: ListRead): ColumnChange {
  const present = { before: before.has.has(column), after: after.has.has(column) };
  if (!present.before || !present.after) return { column, present, blank: { before: 0, after: 0 }, arrived: [], left: [] };
  const was = count(before.rows.map(row => row[column]));
  const is = count(after.rows.map(row => row[column]));
  return {
    column,
    present,
    blank: { before: was.get('') ?? 0, after: is.get('') ?? 0 },
    arrived: ranked(is).filter(([value]) => value !== '' && !was.has(value)),
    left: ranked(was).filter(([value]) => value !== '' && !is.has(value)),
  };
}

/**
 * Compare a list with the last whole one before it. Undefined where the list is
 * itself declared partial, where there is no whole one before it, or where the
 * columns of either are not known.
 */
export function compareWithLastWholeList(key: string): ListChanges | undefined {
  const meta = readMeta(key);
  if (!isWhole(meta)) return undefined;
  const last = listArchiveKeys().sort().filter(k => k < key).map(k => ({ key: k, meta: readMeta(k) }))
    .filter(list => isWhole(list.meta) && !leavesSomeOut(list.meta)).at(-1);
  if (last === undefined) return undefined;
  const before = readList(last.key, last.meta);
  const after = readList(key, meta);
  if (before === undefined || after === undefined || before.byCallsign.size === 0) return undefined;

  const added: string[] = [];
  const gone: string[] = [];
  const moved: string[] = [];
  for (const [callsign, row] of after.byCallsign) {
    const was = before.byCallsign.get(callsign);
    if (was === undefined) added.push(named(row.status));
    else if (was.status !== row.status) moved.push(`${named(was.status)} to ${named(row.status)}`);
  }
  for (const [callsign, row] of before.byCallsign) if (!after.byCallsign.has(callsign)) gone.push(named(row.status));
  return {
    before: { key: last.key, callsigns: before.byCallsign.size },
    after: { callsigns: after.byCallsign.size },
    added: count(added),
    gone: count(gone),
    moved: count(moved),
    goneShare: gone.length / before.byCallsign.size,
    columns: COMPARED.map(column => columnChange(column, before, after)),
  };
}

const figure = (n: number): string => n.toLocaleString('en-GB');
const total = (counts: Counts): number => [...counts.values()].reduce((sum, n) => sum + n, 0);

/**
 * Why a list may not be merged as it stands, or undefined. The caller asks only
 * about a list with no gap recorded: recording one is the answer to this.
 */
export function vanishedCallsignsProblem(changes: ListChanges): string | undefined {
  if (changes.goneShare <= GONE_SHARE_ALLOWED) return undefined;
  return `${figure(total(changes.gone))} of the ${figure(changes.before.callsigns)} callsigns (${(changes.goneShare * 100).toFixed(1)}%) in the list of ${changes.before.key} are not in this one: `
    + `${ranked(changes.gone).map(([status, n]) => `${figure(n)} ${status}`).join(', ')}. `
    + 'So many have gone at once only where Ofcom left some out. Find out which, and record it as a qualityObservation in its meta.json, with coverageAffecting true and leavesOut saying which';
}

/** The problem with a list as it stands: none once its gap is recorded. */
export function unrecordedGapProblem(key: string): string | undefined {
  if (leavesSomeOut(readMeta(key))) return undefined;
  const changes = compareWithLastWholeList(key);
  return changes === undefined ? undefined : vanishedCallsignsProblem(changes);
}

// A status is a value out of the file, so in the table it is kept to what cannot
// end a cell or start a link; a column's values are shown as code.
const plain = (text: string): string => text.replace(/[^\p{L}\p{N} ()-]/gu, '?').slice(0, 80);
const values = (list: [string, number][]): string => {
  const shown = list.slice(0, 10).map(([value, n]) => `${mdCode(value.slice(0, 80))} (${figure(n)})`).join(', ');
  return list.length > 10 ? `${shown}, and ${figure(list.length - 10)} more` : shown;
};

function columnLines({ column, present, blank, arrived, left }: ColumnChange): string[] {
  if (present.before !== present.after) {
    return [present.after
      ? `- There is a **${column}** column in this list, and there was not in that one.`
      : `- There is no **${column}** column in this list, and there was in that one.`];
  }
  return [
    ...(arrived.length > 0 ? [`- **${column}** has ${arrived.length === 1 ? 'a value' : 'values'} not seen in that list: ${values(arrived)}.`] : []),
    ...(left.length > 0 ? [`- **${column}** no longer has: ${values(left)}.`] : []),
    ...(blank.before !== blank.after ? [`- **${column}** is blank in ${figure(blank.after)} ${blank.after === 1 ? 'row' : 'rows'}, and was in ${figure(blank.before)}.`] : []),
  ];
}

/** The changes as a person reads them, on the page of the build that checked the list. */
export function renderListChanges(key: string, changes: ListChanges): string {
  const line = (what: string, counts: Counts): string =>
    `| ${what} | ${figure(total(counts))} | ${ranked(counts).map(([name, n]) => `${plain(name)} ${figure(n)}`).join(', ') || '-'} |`;
  const columns = changes.columns.flatMap(columnLines);
  return [
    `## What changed in the list of ${key}`,
    '',
    `Compared with the list of ${changes.before.key}, the last whole one that is not recorded as leaving callsigns out. It had ${figure(changes.before.callsigns)} callsigns, and this one has ${figure(changes.after.callsigns)}.`,
    '',
    '| Callsigns | How many | By status |',
    '| --- | ---: | --- |',
    line('Added', changes.added),
    line('Gone', changes.gone),
    line('Changed status', changes.moved),
    '',
    ...(columns.length > 0 ? columns : ['No column gained or lost a value, and none is blank more or less often.']),
    '',
    'These are counts of what the files say. They do not say why.',
    '',
  ].join('\n');
}
