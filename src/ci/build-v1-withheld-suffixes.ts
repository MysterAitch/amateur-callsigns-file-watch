#!/usr/bin/env node

/**
 * The page of the suffixes Ofcom withholds from new callsigns, and the CSV files
 * it offers: one for each list, and one of every suffix on any of them. Each is
 * our reading, and stands beside a link to the original.
 *
 * The lists are read from the archive's own releases (forbidden-suffix-history.ts)
 * and the page is written at deploy through one render function
 * (site/v1/withheld-suffixes-sections.js); no list is committed in it.
 *
 * WHAT IT REFUSES. A table of withheld suffixes that differs from the one the
 * callsign pages go by (reference-data/forbidden-suffixes.csv), as the two would
 * then tell a reader different things; a list whose original the archive does not
 * record, or records under a channel this page has no word for; and a site with
 * none of these releases' own pages, as every link would then miss them.
 *
 * Usage: node src/ci/build-v1-withheld-suffixes.ts <site-root>
 *   writes   <site-root>/withheld-lists/
 *   rewrites the marked region of <site-root>/withheld-suffixes.html
 */

import * as fs from 'fs';
import * as path from 'path';
import { parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';
import { JSDOM } from 'jsdom';
import { serialise, setBuildDocument } from '../../site/v1/el.js';
import { filePageName } from '../../site/v1/file-page-name.js';
import { renderStatic } from '../../site/v1/withheld-suffixes-sections.js';
import { parseJsonObject } from '../shared/json-shape.ts';
import { originalOf, type ArchiveFile } from './build-v1-file-pages.ts';
import { buildForbiddenSuffixHistory, type ForbiddenSuffixHistory } from './forbidden-suffix-history.ts';
import { categoriseSuffix, type RationaleCategory } from './forbidden-suffix-rationale.ts';
import { assertBalancedRegions, assertReparsesIdentically, stampMarkedRegion } from './static-region.ts';

setBuildDocument(new JSDOM('').window.document);

export const WITHHELD_REGION_START = '<!-- v1-withheld-suffixes-static -->';
export const WITHHELD_REGION_END = '<!-- /v1-withheld-suffixes-static -->';
const FOLDER = 'withheld-lists';
export const WITHHELD_FILE = `${FOLDER}/withheld-suffixes-all-lists.csv`;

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
}

// What the CSV calls each kind, and whose word it is. Ofcom's letter of 2016
// names the Q codes and SOS. It names no other abbreviation: those are matched
// here with the ITU document it points to.
const KIND: Record<RationaleCategory, [kind: string, from: string]> = {
  'itu-q-code': ['Q code', 'Ofcom letter'],
  'itu-signal-confusion': ['signal', 'Ofcom letter'],
  'itu-operational-abbreviation': ['operating abbreviation', 'our match with ITU-R M.1172'],
};

const ORIGINAL_KIND: ReadonlyMap<string, 'request' | 'archived' | 'ofcom'> = new Map([
  ['wdtk', 'request'],
  ['ukgwa', 'archived'],
  ['wayback', 'archived'],
  ['ofcom-disclosure-log', 'ofcom'],
]);

interface ReleaseRecord {
  requestUrl?: string | null;
  files: Record<string, ArchiveFile & { witnesses?: { channel: string; url: string }[] }>;
}

// The places the archive records for the file a list was read from: back from
// our tidied copy, through any sheet taken out of a workbook, to what Ofcom
// released. A request is given by its page, which has Ofcom's letter too.
function originalsOf(entry: string, sourceFile: string): Original[] {
  const metaPath = path.join('archive', 'foi', entry, 'meta.json');
  const record = parseJsonObject(fs.readFileSync(metaPath, 'utf8'), metaPath) as ReleaseRecord;
  const released = originalOf(sourceFile, record.files, `foi/${entry}`);
  return (record.files[released].witnesses ?? []).map((w) => ({ channel: w.channel, href: w.channel === 'wdtk' ? record.requestUrl ?? w.url : w.url }));
}

export function committedWithheldSuffixes(): WithheldSuffixes {
  const history = buildForbiddenSuffixHistory();
  const rows = parse(fs.readFileSync(KNOWN_CSV, 'utf8'), { columns: true }) as { suffix: string; first_known_forbidden: string }[];
  const kinds = new Map<string, RationaleCategory>();
  for (const suffix of history.everForbiddenUnion) {
    const reason = categoriseSuffix(suffix);
    if (reason !== undefined) kinds.set(suffix, reason.category);
  }
  const originals = new Map(history.disclosures.map((d) => [d.entry, originalsOf(d.entry, path.basename(d.sourceFile))]));
  return { history, known: new Map(rows.map((r) => [r.suffix, r.first_known_forbidden])), kinds, originals };
}

function assertAgrees({ history, known }: WithheldSuffixes): void {
  const differ = [
    ...history.everForbiddenUnion.filter((s) => known.get(s) !== history.firstKnownForbidden[s].dateKey),
    ...[...known.keys()].filter((s) => history.firstKnownForbidden[s] === undefined),
  ];
  if (differ.length > 0) throw new Error(`build-v1-withheld-suffixes: the lists in the archive and ${KNOWN_CSV} differ on ${differ.length} suffixes or their dates: ${differ.slice(0, 10).join(', ')}`);
}

export function buildV1WithheldSuffixes(siteRoot: string, input: WithheldSuffixes = committedWithheldSuffixes()): { suffixes: number; lists: number } {
  const { history, kinds } = input;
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

  const members = disclosures.map((d) => new Set(d.distinctSuffixes));
  const header = ['suffix', 'earliest_date', 'earliest_date_is', 'kind', 'kind_from', ...disclosures.map((d) => `in_list_${d.vintage}`)];
  const csv = stringify([header, ...union.map((suffix) => {
    const first = history.firstKnownForbidden[suffix];
    return [
      suffix,
      first.dateKey,
      first.basis.endsWith('(LastModifiedDate)') ? 'entry last changed' : 'date of list',
      ...kindOf(suffix),
      ...members.map((m) => (m.has(suffix) ? 'yes' : 'no')),
    ];
  })], { record_delimiter: '\n' });
  files.set(WITHHELD_FILE, csv);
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
    others: ofKind(undefined),
  });
  const html = serialise(rendered);
  assertReparsesIdentically(rendered, html, 'build-v1-withheld-suffixes: the list of suffixes');
  const stamped = stampMarkedRegion(page, WITHHELD_REGION_START, WITHHELD_REGION_END, html);
  if (stamped.replaced !== 1) throw new Error(`build-v1-withheld-suffixes: expected exactly one region in ${target}, rewrote ${stamped.replaced}`);
  fs.writeFileSync(target, stamped.html);
  return { suffixes: union.length, lists: lists.length };
}

if (import.meta.main) {
  const siteRoot = process.argv.slice(2).filter(a => a.trim().length > 0)[0] ?? '_site';
  const { suffixes, lists } = buildV1WithheldSuffixes(siteRoot);
  console.log(`stamped the withheld suffixes page: ${suffixes} suffixes from ${lists} lists`);
}
