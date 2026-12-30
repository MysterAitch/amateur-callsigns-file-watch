#!/usr/bin/env node

/**
 * The page of the callsign series: each one under its level of licence, with how
 * many of its callsigns the newest whole list that Ofcom published shows as
 * allocated and as reserved; and then every entry of that list again, by how its
 * callsign is written.
 *
 * The level, the opening month, and whether a series is still issued come from
 * our table of prefixes (reference-data/prefix-formats.csv), whose source is
 * Ofcom's guidance. The counts come from the list itself, read from the archive.
 *
 * WHAT IT REFUSES. A list with no callsign in it; a status or a level nobody has
 * described, which would otherwise go uncounted and unsaid; and a site without
 * the list's own page, which this one links to.
 *
 * Usage: node src/ci/build-v1-series.ts <site-root>
 *   reads    <site-root>/callsign/data/datasets.json, and the archive
 *   rewrites the marked region of <site-root>/callsign-series.html
 */

import * as fs from 'fs';
import * as path from 'path';
import { parse } from 'csv-parse/sync';
import { JSDOM } from 'jsdom';
import { serialise, setBuildDocument } from '../../site/v1/el.js';
import { filePageName } from '../../site/v1/file-page-name.js';
import { renderStatic } from '../../site/v1/series-sections.js';
import { parseSourceFileName } from '../shared/archive.ts';
import { parseJsonObject } from '../shared/json-shape.ts';
import { readSourceText } from '../shared/source-text.ts';
import type { ArchiveMeta } from '../shared/utils.ts';
import { loadReferenceData, parseCallsign } from '../sources/ofcom-amateur/components.ts';
import { observeEntryHeader } from '../sources/ofcom-amateur/detect-variant.ts';
import { mappingForVariant, rawColumnForCanonical } from '../sources/ofcom-amateur/normalise.ts';
import { regionalLetterTable } from './build-callsign-shards.ts';
import { newestWholeRegister } from './build-home-holdings.ts';
import { readDatasets } from './build-v1-files.ts';
import { assertBalancedRegions, assertReparsesIdentically, stampMarkedRegion } from './static-region.ts';

setBuildDocument(new JSDOM('').window.document);

export const SERIES_REGION_START = '<!-- v1-callsign-series-static -->';
export const SERIES_REGION_END = '<!-- /v1-callsign-series-static -->';

const PAGE = 'callsign-series.html';
const LEVELS = ['Foundation', 'Intermediate', 'Full'] as const;

export interface SeriesList {
  entry: string;
  date: string;
  /** What the list is known to leave out, in words, or null. */
  leavesOut: string | null;
  /** The letter in every callsign it leaves out, where they have one in common. */
  leavesOutLetter: string | null;
  rows: { callsign: string; status: string }[];
}

type Model = Parameters<typeof renderStatic>[0];
type Series = Model['levels'][number]['series'][number];

/** Every row of one of Ofcom's published lists, as the file has it. */
export function readOpenDataRows(entry: string): SeriesList['rows'] {
  const dir = path.join('archive', entry);
  const metaPath = path.join(dir, 'meta.json');
  const meta = parseJsonObject(fs.readFileSync(metaPath, 'utf8'), metaPath) as ArchiveMeta;
  const { variant } = observeEntryHeader(dir, { files: meta.files });
  const mapping = variant === undefined ? undefined : mappingForVariant(variant);
  const callsign = mapping === undefined ? undefined : rawColumnForCanonical(mapping, 'callsign');
  const status = mapping === undefined ? undefined : rawColumnForCanonical(mapping, 'status');
  if (callsign === undefined || status === undefined) throw new Error(`build-v1-series: ${entry} has no callsign or status column that we can name`);
  const records = parse(readSourceText(path.join(dir, parseSourceFileName(meta))), { columns: true, skip_empty_lines: true, bom: true }) as Record<string, string>[];
  return records.map((r) => ({ callsign: r[callsign], status: r[status].trim() }));
}

function newestList(siteRoot: string): SeriesList {
  // Of the lists Ofcom publishes: one released on request has other columns, and
  // a newer one must not stop the build.
  const published = readDatasets(siteRoot).filter((d) => d.lane === 'open-data');
  const newest = newestWholeRegister(published);
  const found = published.find((d) => d === newest);
  if (found === undefined || found.vintage === null) throw new Error('build-v1-series: the dataset list has no whole list that Ofcom published');
  const omits = (found.coverageNote ?? '') === '' ? null : found.leavesOut?.what ?? 'some callsigns';
  return { entry: found.entry, date: found.vintage, leavesOut: omits, leavesOutLetter: omits === null ? null : found.leavesOut?.letter ?? null, rows: readOpenDataRows(found.entry) };
}

/**
 * The series whose callsigns Ofcom keeps for whoever holds the matching one in
 * another: M8 for a 2#0, and M9 for a 2#1 ("Implementing Phase 2 and 3 of the
 * Amateur Review", 14 October 2025). The list does not show them as reserved.
 */
const KEPT_FOR_HOLDERS_OF: Readonly<Record<string, string>> = { M8: '20', M9: '21' };

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

/**
 * Every three-letter ending that a list can be asked about, or null where it
 * leaves callsigns out and nobody knows which: each one missing would be counted
 * as not taken, and the figure would be too high.
 */
function endingsToCount(list: SeriesList): string[] | null {
  if (list.leavesOut !== null && list.leavesOutLetter === null) return null;
  const letters = LETTERS.filter((letter) => letter !== list.leavesOutLetter);
  return letters.flatMap((a) => letters.flatMap((b) => letters.map((c) => a + b + c)));
}

/** How a callsign is written. The parser decides, so this and the counts by series agree on what can be read. */
function formOf(parts: ReturnType<typeof parseCallsign>, letters: ReturnType<typeof regionalLetterTable>): keyof Model['forms'] {
  if (parts.parseStatus === 'visitor') return 'visitor';
  if (parts.parseStatus === 'special-event') return 'special';
  if (parts.parseStatus !== 'parsed') return 'unread';
  if (parts.rsl !== '') {
    if (!Object.hasOwn(letters, parts.rsl)) return 'other';
    return letters[parts.rsl].scope === 'full-club-only' ? 'club' : 'regional';
  }
  return parts.suffix.length === 3 ? 'three' : parts.suffix.length === 2 ? 'two' : 'other';
}

function modelOf(list: SeriesList, page: string): Model {
  const ref = loadReferenceData();
  const letters = regionalLetterTable();
  const forms: Model['forms'] = { three: 0, two: 0, regional: 0, club: 0, special: 0, visitor: 0, other: 0, unread: 0 };
  const counts = new Map<string, { allocated: number; reserved: number }>([...ref.prefixSeries.keys()].map((key) => [key, { allocated: 0, reserved: 0 }]));
  // The endings in each series that the list gives any status but Available. One
  // with no status is among them: that is not a sign that anybody can have it.
  const taken = new Map<string, Set<string>>();
  const held = new Map<string, Set<string>>();
  const uncounted = { otherStatus: 0, visitors: 0, unread: 0 };
  for (const { callsign, status } of list.rows) {
    if (!['Allocated', 'Reserved', 'Available', ''].includes(status)) throw new Error(`build-v1-series: ${list.entry} gives ${callsign} the status "${status}", which this page has no word for`);
    const parts = parseCallsign(callsign, '', ref);
    forms[formOf(parts, letters)] += 1;
    if (parts.parseStatus === 'visitor') uncounted.visitors += 1;
    else if (parts.parseStatus !== 'parsed' || parts.prefixSeries === '') uncounted.unread += 1;
    else {
      const count = counts.get(parts.prefixSeries) ?? { allocated: 0, reserved: 0 };
      counts.set(parts.prefixSeries, count);
      if (status !== 'Available') taken.set(parts.prefixSeries, (taken.get(parts.prefixSeries) ?? new Set()).add(parts.suffix));
      if (status === 'Allocated') held.set(parts.prefixSeries, (held.get(parts.prefixSeries) ?? new Set()).add(parts.suffix));
      if (status === 'Allocated') count.allocated += 1;
      else if (status === 'Reserved') count.reserved += 1;
      else uncounted.otherStatus += 1;
    }
  }

  const endings = endingsToCount(list);
  const notWithheld = endings?.filter((ending) => !ref.forbiddenSuffixes.has(ending)) ?? [];
  const notTaken = (key: string): number => {
    const kept = held.get(KEPT_FOR_HOLDERS_OF[key] ?? '');
    return notWithheld.filter((ending) => taken.get(key)?.has(ending) !== true && kept?.has(ending) !== true).length;
  };

  const series = [...counts].map(([key, count]): { level: string | null; of: Series } => {
    const info = ref.prefixSeries.get(key);
    if (info !== undefined && !LEVELS.some((level) => level === info.stationLevel)) throw new Error(`build-v1-series: our table of prefixes gives ${key} the level "${info.stationLevel}", which this page has no place for`);
    const issued = info?.issuingStatus === 'currently-issuing';
    return { level: info?.stationLevel ?? null, of: { key, opened: info?.introduced ?? '', former: info?.issuingStatus === 'formerly-issued', notTaken: issued ? notTaken(key) : null, ...count } };
  }).sort(({ of: a }, { of: b }) => Number(a.former) - Number(b.former) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  const levels = [...LEVELS, null]
    .map((level) => ({ level, series: series.filter((s) => s.level === level).map((s) => s.of) }))
    .filter((group) => group.series.length > 0);
  return { list: { date: list.date, page, leavesOut: list.leavesOut }, endings: endings === null ? null : { count: endings.length, without: list.leavesOutLetter, withheld: ref.forbiddenSuffixes.size }, levels, uncounted, forms, clubLetters: Object.keys(letters).filter((letter) => letters[letter].scope === 'full-club-only') };
}

export function buildV1Series(siteRoot: string, list: SeriesList = newestList(siteRoot)): { series: number } {
  if (list.rows.length === 0) throw new Error(`build-v1-series: ${list.entry} has no callsign in it`);
  const target = path.join(siteRoot, PAGE);
  if (!fs.existsSync(target)) throw new Error(`build-v1-series: ${target} not found - the v1 pages must be deployed before this one is stamped`);
  const page = fs.readFileSync(target, 'utf8');
  assertBalancedRegions(page, new Map([['callsign-series', SERIES_REGION_START]]), SERIES_REGION_END, `build-v1-series: ${target}`);
  const release = filePageName('open-data', list.entry);
  if (!fs.existsSync(path.join(siteRoot, release))) throw new Error(`build-v1-series: ${release} is not in ${siteRoot} - the page of the list must be written before this one`);

  const model = modelOf(list, release);
  const rendered = renderStatic(model);
  const html = serialise(rendered);
  assertReparsesIdentically(rendered, html, 'build-v1-series: the tables of series');
  const stamped = stampMarkedRegion(page, SERIES_REGION_START, SERIES_REGION_END, html);
  if (stamped.replaced !== 1) throw new Error(`build-v1-series: expected exactly one region in ${target}, rewrote ${stamped.replaced}`);
  fs.writeFileSync(target, stamped.html);
  return { series: model.levels.reduce((n, level) => n + level.series.length, 0) };
}

if (import.meta.main) {
  const siteRoot = process.argv.slice(2).filter(a => a.trim().length > 0)[0] ?? '_site';
  const { series } = buildV1Series(siteRoot);
  console.log(`stamped the callsign series page: ${series} series`);
}
