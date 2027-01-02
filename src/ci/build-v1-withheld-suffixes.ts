#!/usr/bin/env node

/**
 * The page of the suffixes Ofcom withholds from new callsigns, and the CSV files
 * it offers: one for each list, and one of every suffix on any of them. Each is
 * our reading, and stands beside a link to the original.
 *
 * Then the callsigns that end in one of them and are Allocated in the newest
 * whole list that Ofcom published, in a CSV; the page names those that start
 * later than their suffix's earliest date. Whether one does is the parser's flag,
 * which is what the callsign pages go by. The other statuses are left out: a list
 * may be known to lack some of those callsigns, and a count of them would be low.
 *
 * The lists are read from the archive's own releases (forbidden-suffix-history.ts)
 * and the page is written at deploy through one render function
 * (site/v1/withheld-suffixes-sections.js); no list is committed in it.
 *
 * WHAT IT REFUSES. A table of withheld suffixes that differs from the one the
 * callsign pages go by (reference-data/forbidden-suffixes.csv), as the two would
 * then tell a reader different things; a list whose original the archive does not
 * record, or records under a channel this page has no word for; a list of
 * callsigns with none in it; and a site with none of these releases' own pages, or
 * without that of the list of callsigns, as the links would then miss them.
 *
 * Usage: node src/ci/build-v1-withheld-suffixes.ts <site-root>
 *   reads    <site-root>/callsign/data/datasets.json, and the archive
 *   writes   <site-root>/withheld-lists/
 *   rewrites the marked region of <site-root>/withheld-suffixes.html
 */

import * as fs from 'fs';
import * as path from 'path';
import { parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';
import { JSDOM } from 'jsdom';
import { OFCOM_RESPONSES } from '../../site/v1/copy.js';
import { serialise, setBuildDocument } from '../../site/v1/el.js';
import { filePageName } from '../../site/v1/file-page-name.js';
import { renderStatic } from '../../site/v1/withheld-suffixes-sections.js';
import { ofcomLetterOf } from '../shared/foi-archive.ts';
import { parseJsonObject } from '../shared/json-shape.ts';
import { codepointCompare } from '../shared/normalise.ts';
import { cleanedCallsign, loadReferenceData, parseCallsign } from '../sources/ofcom-amateur/components.ts';
import { originalOf, type ArchiveFile } from './build-v1-file-pages.ts';
import { buildForbiddenSuffixHistory, type ForbiddenSuffixHistory } from './forbidden-suffix-history.ts';
import { categoriseSuffix, type RationaleCategory } from './forbidden-suffix-rationale.ts';
import { newestPublishedList, type PublishedList } from './published-list.ts';
import { assertBalancedRegions, assertReparsesIdentically, stampMarkedRegion } from './static-region.ts';

setBuildDocument(new JSDOM('').window.document);

export const WITHHELD_REGION_START = '<!-- v1-withheld-suffixes-static -->';
export const WITHHELD_REGION_END = '<!-- /v1-withheld-suffixes-static -->';
const FOLDER = 'withheld-lists';
export const WITHHELD_FILE = `${FOLDER}/withheld-suffixes-all-lists.csv`;
export const ENDING_FILE = `${FOLDER}/callsigns-ending-in-a-withheld-suffix.csv`;

const PAGE = 'withheld-suffixes.html';
const KNOWN_CSV = path.join('reference-data', 'forbidden-suffixes.csv');

/** Where a list can be had other than from here, as the archive records it. */
export interface Original {
  channel: string;
  href: string;
}

export interface WithheldSuffixes {
  history: ForbiddenSuffixHistory;
  /** Each suffix the callsign pages call withheld, and its earliest date. */
  known: Map<string, string>;
  kinds: Map<string, RationaleCategory>;
  /** By release. */
  originals: Map<string, Original[]>;
  /** Where the callsigns that end in one of the suffixes are looked for. */
  list: PublishedList;
}

// What the CSV calls each kind, and whose word it is. Ofcom's letter of 2016
// names the Q codes and SOS. It names no other abbreviation: those are matched
// here with the ITU document it points to.
const KIND: Record<RationaleCategory, [kind: string, from: string]> = {
  'itu-q-code': ['Q code', 'Ofcom letter'],
  'itu-signal-confusion': ['signal', 'Ofcom letter'],
  'itu-operational-abbreviation': ['operating abbreviation', 'our match with ITU-R M.1172'],
};

const ORIGINAL_KIND: ReadonlyMap<string, 'request' | 'archived' | 'ofcom' | 'letter' | 'responses'> = new Map([
  ['wdtk', 'request'],
  ['ukgwa', 'archived'],
  ['wayback', 'archived'],
  ['ofcom-disclosure-log', 'ofcom'],
  ['letter', 'letter'],
  ['responses', 'responses'],
]);

interface ReleaseRecord {
  requestUrl?: string | null;
  letterUrl?: string;
  files: Record<string, Omit<ArchiveFile, 'witnesses'> & { witnesses?: { channel: string; url: string }[] }>;
}

// The places the archive records for the file a list was read from: back from
// our tidied copy, through any sheet taken out of a workbook, to what Ofcom
// released. A request is given by its page, which has Ofcom's letter too. Where
// Ofcom published the letter, it and Ofcom's list of responses follow the file,
// so a reader can see what was asked and what else was answered.
function originalsOf(entry: string, sourceFile: string): Original[] {
  const metaPath = path.join('archive', 'foi', entry, 'meta.json');
  const record = parseJsonObject(fs.readFileSync(metaPath, 'utf8'), metaPath) as ReleaseRecord;
  const released = originalOf(sourceFile, record.files, `foi/${entry}`);
  const found = (record.files[released].witnesses ?? []).map((w) => ({ channel: w.channel, href: w.channel === 'wdtk' ? record.requestUrl ?? w.url : w.url }));
  const letter = ofcomLetterOf(record, `build-v1-withheld-suffixes: foi/${entry}`);
  return [
    ...(typeof record.requestUrl === 'string' && !found.some(({ channel }) => channel === 'wdtk') ? [{ channel: 'wdtk', href: record.requestUrl }] : []),
    ...found.filter(({ channel }) => channel === 'ofcom-disclosure-log'),
    ...(letter === null ? [] : [{ channel: 'letter', href: letter }, { channel: 'responses', href: OFCOM_RESPONSES }]),
    ...found.filter(({ channel }) => channel !== 'ofcom-disclosure-log'),
  ];
}

export function committedWithheldSuffixes(list: PublishedList): WithheldSuffixes {
  const history = buildForbiddenSuffixHistory();
  const rows = parse(fs.readFileSync(KNOWN_CSV, 'utf8'), { columns: true }) as { suffix: string; first_known_forbidden: string }[];
  const kinds = new Map<string, RationaleCategory>();
  for (const suffix of history.everForbiddenUnion) {
    const reason = categoriseSuffix(suffix);
    if (reason !== undefined) kinds.set(suffix, reason.category);
  }
  const originals = new Map(history.disclosures.map((d) => [d.entry, originalsOf(d.entry, path.basename(d.sourceFile))]));
  return { history, known: new Map(rows.map((r) => [r.suffix, r.first_known_forbidden])), kinds, originals, list };
}

interface Ending {
  callsign: string;
  suffix: string;
  start: string;
  later: boolean;
}

/** The Allocated callsigns of a list that end in one of the suffixes, in order. */
function endingsOf({ list, known }: WithheldSuffixes): Ending[] {
  const ref = { ...loadReferenceData(), forbiddenSuffixes: new Set(known.keys()), forbiddenSuffixFirstKnown: known };
  return list.rows.filter((row) => row.status === 'Allocated').flatMap(({ callsign: asWritten, start }) => {
    // As it is looked up on the site, so its link leads somewhere: the lists
    // have callsigns with spaces after them that cannot be seen.
    const callsign = cleanedCallsign(asWritten);
    const { flags, suffix } = parseCallsign(callsign, '', ref, start);
    return flags.includes('forbidden-suffix') ? [{ callsign, suffix, start, later: flags.includes('forbidden-suffix-issued-after-first-known-list') }] : [];
  }).sort((a, b) => codepointCompare(a.callsign, b.callsign));
}

function assertAgrees({ history, known }: WithheldSuffixes): void {
  const differ = [
    ...history.everForbiddenUnion.filter((s) => known.get(s) !== history.firstKnownForbidden[s].dateKey),
    ...[...known.keys()].filter((s) => history.firstKnownForbidden[s] === undefined),
  ];
  if (differ.length > 0) throw new Error(`build-v1-withheld-suffixes: the lists in the archive and ${KNOWN_CSV} differ on ${differ.length} suffixes or their dates: ${differ.slice(0, 10).join(', ')}`);
}

export function buildV1WithheldSuffixes(siteRoot: string, input: WithheldSuffixes = committedWithheldSuffixes(newestPublishedList(siteRoot))): { suffixes: number; lists: number; endings: number } {
  const { history, kinds, list } = input;
  const { disclosures, everForbiddenUnion: union } = history;
  if (disclosures.length === 0) throw new Error('build-v1-withheld-suffixes: the archive holds no list of withheld suffixes');
  assertAgrees(input);
  const target = path.join(siteRoot, PAGE);
  if (!fs.existsSync(target)) throw new Error(`build-v1-withheld-suffixes: ${target} not found - the v1 pages must be deployed before this one is stamped`);
  const page = fs.readFileSync(target, 'utf8');
  assertBalancedRegions(page, new Map([['withheld-suffixes', WITHHELD_REGION_START]]), WITHHELD_REGION_END, `build-v1-withheld-suffixes: ${target}`);

  const kindOf = (suffix: string): [string, string] => {
    const kind = kinds.get(suffix);
    return kind === undefined ? ['', ''] : KIND[kind];
  };
  const files = new Map<string, string>();
  const lists = disclosures.map((d, i) => {
    const release = filePageName('foi', d.entry);
    const page = fs.existsSync(path.join(siteRoot, release)) ? release : null;
    const originals = (input.originals.get(d.entry) ?? []).map(({ channel, href }) => {
      const kind = ORIGINAL_KIND.get(channel);
      if (kind === undefined) throw new Error(`build-v1-withheld-suffixes: ${d.entry} came by "${channel}", which this page has no word for`);
      return { kind, href };
    });
    if (originals.length === 0) throw new Error(`build-v1-withheld-suffixes: ${d.entry}: the archive records nowhere to find the original of this list`);
    const csv = `${FOLDER}/withheld-suffixes-${d.vintage}.csv`;
    if (files.has(csv)) throw new Error(`build-v1-withheld-suffixes: two lists are dated ${d.vintage}, so their files would have one name`);
    const changed = new Map(d.lastModified.flatMap((b) => b.suffixes.map((s) => [s, b.value] as const)));
    files.set(csv, stringify([['suffix', 'entry_last_changed', 'kind', 'kind_from'], ...d.distinctSuffixes.map((s) => [s, changed.get(s) ?? '', ...kindOf(s)])], { record_delimiter: '\n' }));
    return { date: d.vintage, count: d.distinctCount, earliest: i === 0, added: d.added, removed: d.removed, page, originals, csv };
  });
  if (lists.every((l) => l.page === null)) throw new Error(`build-v1-withheld-suffixes: none of these lists' release pages is in ${siteRoot} - they must be written before this page is`);
  if (list.rows.length === 0) throw new Error(`build-v1-withheld-suffixes: ${list.entry} has no callsign in it`);
  const listPage = filePageName('open-data', list.entry);
  if (!fs.existsSync(path.join(siteRoot, listPage))) throw new Error(`build-v1-withheld-suffixes: ${listPage} is not in ${siteRoot} - the page of the list of callsigns must be written before this one`);

  const datedBy = (suffix: string): string => (history.firstKnownForbidden[suffix].basis.endsWith('(LastModifiedDate)') ? 'entry last changed' : 'date of list');
  const members = disclosures.map((d) => new Set(d.distinctSuffixes));
  const header = ['suffix', 'earliest_date', 'earliest_date_is', 'kind', 'kind_from', ...disclosures.map((d) => `in_list_${d.vintage}`)];
  const csv = stringify([header, ...union.map((suffix) => {
    return [
      suffix,
      history.firstKnownForbidden[suffix].dateKey,
      datedBy(suffix),
      ...kindOf(suffix),
      ...members.map((m) => (m.has(suffix) ? 'yes' : 'no')),
    ];
  })], { record_delimiter: '\n' });
  files.set(WITHHELD_FILE, csv);

  const last = disclosures[disclosures.length - 1];
  const inLast = new Set(last.distinctSuffixes);
  const endings = endingsOf(input);
  const endingsCsv = stringify([
    ['callsign', 'suffix', 'start_date', 'suffix_earliest_date', 'suffix_earliest_date_is', 'start_in_a_later_month', `suffix_in_list_${last.vintage}`],
    ...endings.map(({ callsign, suffix, start, later }) => [
      callsign, suffix, start, history.firstKnownForbidden[suffix].dateKey, datedBy(suffix),
      start === '' ? '' : later ? 'yes' : 'no',
      inLast.has(suffix) ? 'yes' : 'no',
    ]),
  ], { record_delimiter: '\n' });
  files.set(ENDING_FILE, endingsCsv);
  fs.mkdirSync(path.join(siteRoot, FOLDER), { recursive: true });
  for (const [name, text] of files) fs.writeFileSync(path.join(siteRoot, name), text);

  const ofKind = (kind: RationaleCategory | undefined): string[] => union.filter((s) => kinds.get(s) === kind);
  const rendered = renderStatic({
    count: union.length,
    lists: lists.reverse(),
    file: { href: WITHHELD_FILE, bytes: Buffer.byteLength(csv) },
    qCodes: ofKind('itu-q-code'),
    signals: ofKind('itu-signal-confusion'),
    abbreviations: ofKind('itu-operational-abbreviation'),
    zs: ofKind(undefined).filter((s) => s.startsWith('Z')),
    others: ofKind(undefined).filter((s) => !s.startsWith('Z')),
    endings: {
      list: { date: list.date, page: listPage, leavesOut: list.leavesOut },
      count: endings.length,
      file: { href: ENDING_FILE, bytes: Buffer.byteLength(endingsCsv) },
      later: endings.filter((e) => e.later)
        .map(({ callsign, suffix, start }) => ({ callsign, start, suffixDate: history.firstKnownForbidden[suffix].dateKey, inLast: inLast.has(suffix) }))
        .sort((a, b) => codepointCompare(b.start, a.start) || codepointCompare(a.callsign, b.callsign)),
    },
  });
  const html = serialise(rendered);
  assertReparsesIdentically(rendered, html, 'build-v1-withheld-suffixes: the list of suffixes');
  const stamped = stampMarkedRegion(page, WITHHELD_REGION_START, WITHHELD_REGION_END, html);
  if (stamped.replaced !== 1) throw new Error(`build-v1-withheld-suffixes: expected exactly one region in ${target}, rewrote ${stamped.replaced}`);
  fs.writeFileSync(target, stamped.html);
  return { suffixes: union.length, lists: lists.length, endings: endings.length };
}

if (import.meta.main) {
  const siteRoot = process.argv.slice(2).filter(a => a.trim().length > 0)[0] ?? '_site';
  const { suffixes, lists, endings } = buildV1WithheldSuffixes(siteRoot);
  console.log(`stamped the withheld suffixes page: ${suffixes} suffixes from ${lists} lists, and ${endings} callsigns that end in one`);
}
