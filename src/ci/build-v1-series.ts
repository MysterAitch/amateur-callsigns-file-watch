#!/usr/bin/env node

/**
 * The page of the callsign series: each one under its level of licence, with how
 * many of its callsigns the newest whole list that Ofcom published shows as
 * allocated and as reserved; then every entry of that list again, by how its
 * callsign is written; its visitors' callsigns by country; and then how many were
 * allocated at each level in every list held, with a file of the same for each
 * series.
 *
 * The level, the opening month, and whether a series is still issued come from
 * our table of prefixes (reference-data/prefix-formats.csv), whose source is
 * Ofcom's guidance. The counts come from the list itself, read from the archive.
 *
 * WHAT IT REFUSES. A list with no callsign in it; a status or a level nobody has
 * described, which would otherwise go uncounted and unsaid; a site without a page
 * for each list, which this one links to; and two answers for one list, which is
 * counted once for the tables by level and once beside the older lists.
 *
 * Usage: node src/ci/build-v1-series.ts <site-root>
 *   reads    <site-root>/callsign/data/datasets.json, and the archive
 *   writes   <site-root>/callsign-series/allocated-by-series.csv
 *   rewrites the marked region of <site-root>/callsign-series.html
 */

import * as fs from 'fs';
import * as path from 'path';
import { stringify } from 'csv-stringify/sync';
import { JSDOM } from 'jsdom';
import { holderOfPrefix } from '../../site/prefix-country.js';
import { serialise, setBuildDocument } from '../../site/v1/el.js';
import { filePageName } from '../../site/v1/file-page-name.js';
import { renderStatic } from '../../site/v1/series-sections.js';
import { codepointCompare } from '../shared/normalise.ts';
import { loadReferenceData, parseCallsign } from '../sources/ofcom-amateur/components.ts';
import { allocatedOverTime, type AllocatedList } from './allocated-over-time.ts';
import { internationalSeriesTable, regionalLetterTable } from './build-callsign-shards.ts';
import { readDatasets } from './build-v1-files.ts';
import { newestPublishedList, type PublishedList, type PublishedRow } from './published-list.ts';
import { assertBalancedRegions, assertReparsesIdentically, stampMarkedRegion } from './static-region.ts';

setBuildDocument(new JSDOM('').window.document);

export const SERIES_REGION_START = '<!-- v1-callsign-series-static -->';
export const SERIES_REGION_END = '<!-- /v1-callsign-series-static -->';

/** Every series in every list counted, for a reader who wants more than the levels. */
export const OVER_TIME_FILE = 'callsign-series/allocated-by-series.csv';

const PAGE = 'callsign-series.html';
const LEVELS = ['Foundation', 'Intermediate', 'Full'] as const;

/** A published list, of which this page needs only the callsign and the status. */
export type SeriesList = PublishedList<Pick<PublishedRow, 'callsign' | 'status'>>;

type Model = Parameters<typeof renderStatic>[0];
type Series = Model['levels'][number]['series'][number];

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

/** The page of a list's release, which the site must already have. */
function pageOf(siteRoot: string, lane: string, entry: string): string {
  const page = filePageName(lane, entry);
  if (!fs.existsSync(path.join(siteRoot, page))) throw new Error(`build-v1-series: ${page} is not in ${siteRoot} - the page of the list must be written before this one`);
  return page;
}

/**
 * Throws where the newest list has one number of callsigns by the reading behind
 * the tables by level and another beside the older lists. The figures shown can
 * differ: those tables count a repeated callsign each time.
 */
function assertAgree(list: SeriesList, held: ReadonlyMap<string, ReadonlySet<string>>, overTime: readonly AllocatedList[]): void {
  const again = overTime.find(({ lane, entry }) => lane === 'open-data' && entry === list.entry);
  if (again === undefined) {
    if (list.leavesOut === null) throw new Error(`build-v1-series: ${list.entry} is a whole list, and is not among the lists counted over time`);
    return;
  }
  for (const key of new Set([...held.keys(), ...again.counts.keys()])) {
    const [one, other] = [held.get(key)?.size ?? 0, again.counts.get(key) ?? 0];
    if (one !== other) throw new Error(`build-v1-series: ${list.entry} has ${one} callsigns allocated in ${key} by one count and ${other} by the other`);
  }
}

/** The lists as the page shows them, newest first, and the file of every series in each. */
function overTimeOf(overTime: readonly AllocatedList[], siteRoot: string): { model: Model['overTime']; csv: string } {
  const known = loadReferenceData().prefixSeries;
  const keys = [...new Set([...known.keys(), ...overTime.flatMap(({ counts }) => [...counts.keys()])])].sort();
  // Ofcom has released one register more than once, under two dates: the earlier
  // is kept, unless it is only a month and the other is a day in that month.
  const kept: AllocatedList[] = [];
  for (const list of overTime) {
    const last = kept.at(-1);
    if (last === undefined || keys.some((key) => list.counts.get(key) !== last.counts.get(key))) kept.push(list);
    else if (last.date.length < list.date.length && list.date.startsWith(last.date)) kept[kept.length - 1] = list;
  }
  const model = kept.map(({ date, lane, entry, counts }) => ({
    date,
    page: pageOf(siteRoot, lane, entry),
    allocated: LEVELS.map((level) => keys.reduce((n, key) => n + (known.get(key)?.stationLevel === level ? counts.get(key) ?? 0 : 0), 0)),
  })).reverse();
  const csv = stringify([
    ['list_date', 'release', 'series', 'level', 'allocated'],
    ...kept.flatMap(({ date, entry, counts }) => keys.map((key) => [date, entry, key, known.get(key)?.stationLevel ?? '', counts.get(key) ?? 0])),
  ], { record_delimiter: '\n' });
  return { model: model.length === 0 ? null : { levels: LEVELS, lists: model, inNoSeries: Math.max(...kept.map((list) => list.inNoSeries)), file: { href: OVER_TIME_FILE, bytes: Buffer.byteLength(csv) } }, csv };
}

/**
 * The country whose callsigns start like a visitor's own one, or null where that
 * is not a callsign or no one country has it. Read by its first two characters
 * at most, as the callsign's own page does (site/v1/callsign-page.js), so that
 * the two never name different countries.
 */
function visitorsCountry({ homeCallsign, flags }: ReturnType<typeof parseCallsign>, table: ReturnType<typeof internationalSeriesTable>): string | null {
  return flags.includes('malformed-home-callsign') ? null : holderOfPrefix(homeCallsign.slice(0, 2), table)?.holder ?? null;
}

function modelOf(list: SeriesList, page: string): { model: Omit<Model, 'overTime'>; held: Map<string, Set<string>> } {
  const ref = loadReferenceData();
  const letters = regionalLetterTable();
  const forms: Model['forms'] = { three: 0, two: 0, regional: 0, club: 0, special: 0, visitor: 0, other: 0, unread: 0 };
  const counts = new Map<string, { allocated: number; reserved: number }>([...ref.prefixSeries.keys()].map((key) => [key, { allocated: 0, reserved: 0 }]));
  // The endings in each series that the list gives any status but Available. One
  // with no status is among them: that is not a sign that anybody can have it.
  const taken = new Map<string, Set<string>>();
  const held = new Map<string, Set<string>>();
  const uncounted = { otherStatus: 0, visitors: 0, unread: 0 };
  const table = internationalSeriesTable();
  const countries = new Map<string, number>();
  const visitors = { unplaced: 0, allocated: 0 };
  for (const { callsign, status } of list.rows) {
    if (!['Allocated', 'Reserved', 'Available', ''].includes(status)) throw new Error(`build-v1-series: ${list.entry} gives ${callsign} the status "${status}", which this page has no word for`);
    const parts = parseCallsign(callsign, '', ref);
    forms[formOf(parts, letters)] += 1;
    if (parts.parseStatus === 'visitor') {
      uncounted.visitors += 1;
      if (status === 'Allocated') visitors.allocated += 1;
      const country = visitorsCountry(parts, table);
      if (country === null) visitors.unplaced += 1;
      else countries.set(country, (countries.get(country) ?? 0) + 1);
    } else if (parts.parseStatus !== 'parsed' || parts.prefixSeries === '') uncounted.unread += 1;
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
  const byCountry = [...countries].map(([country, entries]) => ({ country, entries }))
    .sort((a, b) => b.entries - a.entries || codepointCompare(a.country, b.country));
  const model = { list: { date: list.date, page, leavesOut: list.leavesOut }, endings: endings === null ? null : { count: endings.length, without: list.leavesOutLetter, withheld: ref.forbiddenSuffixes.size }, levels, uncounted, forms, visitors: { ...visitors, countries: byCountry }, clubLetters: Object.keys(letters).filter((letter) => letters[letter].scope === 'full-club-only') };
  return { model, held };
}

/** What the page is made from: the list it counts, and every list counted over time, oldest first. */
export interface SeriesInput { list: SeriesList; overTime: AllocatedList[] }

const readInput = (siteRoot: string): SeriesInput => ({ list: newestPublishedList(siteRoot), overTime: allocatedOverTime(readDatasets(siteRoot)) });

export function buildV1Series(siteRoot: string, { list, overTime }: SeriesInput = readInput(siteRoot)): { series: number } {
  if (list.rows.length === 0) throw new Error(`build-v1-series: ${list.entry} has no callsign in it`);
  const target = path.join(siteRoot, PAGE);
  if (!fs.existsSync(target)) throw new Error(`build-v1-series: ${target} not found - the v1 pages must be deployed before this one is stamped`);
  const page = fs.readFileSync(target, 'utf8');
  assertBalancedRegions(page, new Map([['callsign-series', SERIES_REGION_START]]), SERIES_REGION_END, `build-v1-series: ${target}`);

  const counted = modelOf(list, pageOf(siteRoot, 'open-data', list.entry));
  assertAgree(list, counted.held, overTime);
  const time = overTimeOf(overTime, siteRoot);
  const model: Model = { ...counted.model, overTime: time.model };
  if (time.model !== null) {
    fs.mkdirSync(path.dirname(path.join(siteRoot, OVER_TIME_FILE)), { recursive: true });
    fs.writeFileSync(path.join(siteRoot, OVER_TIME_FILE), time.csv);
  }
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
