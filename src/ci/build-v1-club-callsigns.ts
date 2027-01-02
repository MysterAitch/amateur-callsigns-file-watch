#!/usr/bin/env node

/**
 * The page of what Ofcom's lists say of club callsigns, and what they leave
 * out; and a CSV of every callsign that any of them marks as a club's.
 *
 * A LIST THAT CANNOT TELL IS NEVER GIVEN A COUNT OF NONE. Many lists have no
 * licence type, and others give one and never say Club, though callsigns that
 * are clubs' in the next list are in them. Each is shown with the reason.
 *
 * A callsign is counted once for each status a list gives it, spelt as it is
 * looked up on the site. Where a release has several files, those that mark no
 * club add nothing to its count.
 *
 * WHAT IT REFUSES. An archive without the list of clubs alone, or the release
 * whose club names are not in our copy, as the page has a sentence on each; one
 * in which no whole list marks clubs; a list with no date; and a site without
 * one of these releases' own pages, as the links would then miss it.
 *
 * Usage: node src/ci/build-v1-club-callsigns.ts <site-root>
 *   reads    the archive, and reference-data/rsl.csv
 *   writes   <site-root>/club-lists/
 *   rewrites the marked region of <site-root>/club-callsigns.html
 */

import * as fs from 'fs';
import * as path from 'path';
import { stringify } from 'csv-stringify/sync';
import { JSDOM } from 'jsdom';
import { renderStatic } from '../../site/v1/club-callsigns-sections.js';
import { serialise, setBuildDocument } from '../../site/v1/el.js';
import { filePageName } from '../../site/v1/file-page-name.js';
import { incompleteNote } from '../../site/v1/file-ref.js';
import { codepointCompare } from '../shared/normalise.ts';
import { cleanedCallsign } from '../sources/ofcom-amateur/components.ts';
import { foiSources, openDataSources, regionalLetterTable } from './build-callsign-shards.ts';
import { readOpenDataLicences, type LicenceRow } from './published-list.ts';
import { assertBalancedRegions, assertReparsesIdentically, stampMarkedRegion } from './static-region.ts';

setBuildDocument(new JSDOM('').window.document);

export const CLUB_REGION_START = '<!-- v1-club-callsigns-static -->';
export const CLUB_REGION_END = '<!-- /v1-club-callsigns-static -->';
const FOLDER = 'club-lists';
export const CLUB_FILE = `${FOLDER}/club-callsigns.csv`;
const PAGE = 'club-callsigns.html';

/** The one release of club licences and nothing else. */
export const CLUB_ONLY_ENTRY = 'ofcom-2020-04-23--club-call-signs';
/** Its original has a column of club names. Our copy has its callsigns alone, for the sake of the people named beside them. */
export const CALLBOOK_ENTRY = 'ofcom-307858793--callbook-callsigns';

const LISTS_CALLSIGNS = ['register-snapshot', 'available-pool'];
// The order a reader meets them in; any other status follows.
const STATUS_ORDER = ['Allocated', 'Live', 'Reserved', 'Available'];

/** One file of callsigns. A release can have several. */
export interface RegisterList {
  lane: 'open-data' | 'foi';
  entry: string;
  date: string;
  /** False where it was published or released as a part of the list. */
  whole: boolean;
  /** How it is known to be incomplete, as the list of files says it. A whole list can have a note too. */
  note: string | null;
  rows: LicenceRow[];
}

export function committedRegisterLists(): RegisterList[] {
  const published = openDataSources('archive').map(({ dataset }): RegisterList => ({
    lane: 'open-data',
    entry: dataset.entry,
    date: dataset.entry,
    whole: dataset.intendedComplete !== false,
    note: incompleteNote(dataset),
    rows: readOpenDataLicences(dataset.entry),
  }));
  const onRequest = foiSources(path.join('archive', 'foi'))
    .filter(({ dataset }) => dataset.entry === CLUB_ONLY_ENTRY || dataset.classes.some((c) => LISTS_CALLSIGNS.includes(c)))
    .map(({ dataset, loadRows }): RegisterList => {
      if (dataset.vintage === null) throw new Error(`build-v1-club-callsigns: ${dataset.entry} has no date`);
      return {
        lane: 'foi',
        entry: dataset.entry,
        date: dataset.vintage,
        whole: dataset.intendedComplete !== false,
        note: incompleteNote(dataset),
        rows: loadRows().map(({ callsign, status, product }) => ({ callsign, status, licence: product })),
      };
    });
  return [...published, ...onRequest];
}

const isClub = (licence: string | null): boolean => /\bclub\b/i.test(licence ?? '');
const typed = (licence: string | null): boolean => (licence ?? '').trim() !== '';

interface Release {
  lane: string;
  entry: string;
  date: string;
  whole: boolean;
  note: string | null;
  rows: LicenceRow[];
  /** Each club callsign, and the statuses the release gives it. */
  clubs: Map<string, Set<string>>;
}

function clubsIn(entry: string, rows: readonly LicenceRow[]): Map<string, Set<string>> {
  const clubs = new Map<string, Set<string>>();
  for (const { callsign, status, licence } of rows) {
    const cleaned = cleanedCallsign(callsign);
    if (cleaned === '' || (entry !== CLUB_ONLY_ENTRY && !isClub(licence))) continue;
    clubs.set(cleaned, (clubs.get(cleaned) ?? new Set()).add((status ?? '').trim()));
  }
  return clubs;
}

/** The releases, newest first. */
function releasesOf(lists: readonly RegisterList[]): Release[] {
  const files = new Map<string, RegisterList[]>();
  for (const l of lists) files.set(`${l.lane}/${l.entry}`, [...(files.get(`${l.lane}/${l.entry}`) ?? []), l]);
  return [...files.values()].map((of) => {
    // One note for a release: the list of files refuses one whose files differ.
    const [{ lane, entry, date, note }] = of;
    const marking = of.filter((l) => clubsIn(entry, l.rows).size > 0);
    const rows = (marking.length > 0 ? marking : of).flatMap((l) => l.rows);
    return { lane, entry, date, whole: of.every((l) => l.whole), note, rows, clubs: clubsIn(entry, rows) };
  }).sort((a, b) => codepointCompare(b.date, a.date) || codepointCompare(a.entry, b.entry));
}

function byStatus(clubs: ReadonlyMap<string, ReadonlySet<string>>): { status: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const statuses of clubs.values()) for (const s of statuses) counts.set(s, (counts.get(s) ?? 0) + 1);
  const place = (s: string): number => (STATUS_ORDER.includes(s) ? STATUS_ORDER.indexOf(s) : STATUS_ORDER.length);
  return [...counts].map(([status, count]) => ({ status, count }))
    .sort((a, b) => place(a.status) - place(b.status) || codepointCompare(a.status, b.status));
}

function whyUnmarked({ entry, rows }: Release): 'names-left-out' | 'no-type' | 'never-club' {
  if (entry === CALLBOOK_ENTRY) return 'names-left-out';
  return rows.some((r) => typed(r.licence)) ? 'never-club' : 'no-type';
}

export function buildV1ClubCallsigns(siteRoot: string, lists: readonly RegisterList[] = committedRegisterLists()): { clubs: number; marking: number; unmarked: number } {
  const target = path.join(siteRoot, PAGE);
  if (!fs.existsSync(target)) throw new Error(`build-v1-club-callsigns: ${target} not found - the v1 pages must be deployed before this one is stamped`);
  const page = fs.readFileSync(target, 'utf8');
  assertBalancedRegions(page, new Map([['club-callsigns', CLUB_REGION_START]]), CLUB_REGION_END, `build-v1-club-callsigns: ${target}`);

  const releases = releasesOf(lists);
  const marking = releases.filter((r) => r.clubs.size > 0);
  const newest = marking.find((r) => r.whole && r.entry !== CLUB_ONLY_ENTRY);
  if (newest === undefined) throw new Error('build-v1-club-callsigns: no whole list marks clubs');
  const clubsOnly = releases.find((r) => r.entry === CLUB_ONLY_ENTRY);
  if (clubsOnly === undefined) throw new Error(`build-v1-club-callsigns: ${CLUB_ONLY_ENTRY} is not among the lists, and the page has a sentence on it`);
  const pageOf = ({ lane, entry }: Release): string => {
    const name = filePageName(lane, entry);
    if (!fs.existsSync(path.join(siteRoot, name))) throw new Error(`build-v1-club-callsigns: ${name} is not in ${siteRoot} - the releases' pages must be written before this one`);
    return name;
  };

  const clubLetters = Object.entries(regionalLetterTable()).filter(([, { scope }]) => scope === 'full-club-only').map(([letter, { region }]) => ({ letter, region }));
  const withLetter = new RegExp(`^[GM][${clubLetters.map((l) => l.letter).join('')}]\\d[A-Z]+$`);
  // Not one that the list gives to something else: a special event station can
  // have a callsign of the same shape.
  const couldBeClub = (licence: string | null): boolean => !typed(licence) || isClub(licence);
  const lettered = releases
    .map((r) => ({ date: r.date, page: pageOf(r), count: new Set(r.rows.filter((row) => couldBeClub(row.licence)).map((row) => cleanedCallsign(row.callsign)).filter((c) => withLetter.test(c))).size }))
    .filter((r) => r.count > 0);

  const oldestFirst = [...marking].reverse();
  const callsigns = [...new Set(marking.flatMap((r) => [...r.clubs.keys()]))].sort(codepointCompare);
  const csv = stringify([
    ['callsign', ...oldestFirst.map((r) => `status_${r.date}`)],
    ...callsigns.map((c) => [c, ...oldestFirst.map((r) => [...(r.clubs.get(c) ?? [])].sort(codepointCompare).join('; '))]),
  ], { record_delimiter: '\n' });

  const untyped = newest.rows.filter((r) => !typed(r.licence));
  const callbook = releases.find((r) => r.entry === CALLBOOK_ENTRY);
  const rendered = renderStatic({
    newest: { date: newest.date, page: pageOf(newest), note: newest.note, byStatus: byStatus(newest.clubs), untyped: untyped.length, untypedAllocated: untyped.filter((r) => (r.status ?? '').trim() === 'Allocated').length },
    clubsOnly: { date: clubsOnly.date, page: pageOf(clubsOnly) },
    callbook: callbook === undefined ? null : { date: callbook.date, page: pageOf(callbook) },
    letters: clubLetters,
    lettered,
    marking: marking.map((r) => ({ date: r.date, page: pageOf(r), note: r.note, clubsOnly: r.entry === CLUB_ONLY_ENTRY, count: r.clubs.size, byStatus: byStatus(r.clubs) })),
    unmarked: releases.filter((r) => r.clubs.size === 0).map((r) => ({ date: r.date, page: pageOf(r), why: whyUnmarked(r) })),
    file: { href: CLUB_FILE, bytes: Buffer.byteLength(csv), count: callsigns.length },
  });
  const html = serialise(rendered);
  assertReparsesIdentically(rendered, html, 'build-v1-club-callsigns: the page');
  const stamped = stampMarkedRegion(page, CLUB_REGION_START, CLUB_REGION_END, html);
  if (stamped.replaced !== 1) throw new Error(`build-v1-club-callsigns: expected exactly one region in ${target}, rewrote ${stamped.replaced}`);
  fs.mkdirSync(path.join(siteRoot, FOLDER), { recursive: true });
  fs.writeFileSync(path.join(siteRoot, CLUB_FILE), csv);
  fs.writeFileSync(target, stamped.html);
  return { clubs: callsigns.length, marking: marking.length, unmarked: releases.length - marking.length };
}

if (import.meta.main) {
  const siteRoot = process.argv.slice(2).filter(a => a.trim().length > 0)[0] ?? '_site';
  const { clubs, marking, unmarked } = buildV1ClubCallsigns(siteRoot);
  console.log(`stamped the club callsigns page: ${clubs} callsigns from ${marking} releases that mark clubs; ${unmarked} do not`);
}
