#!/usr/bin/env node

/**
 * The page of the suffixes Ofcom withholds from new callsigns, and the CSV file
 * it offers.
 *
 * The lists are read from the archive's own releases (forbidden-suffix-history.ts)
 * and the page is written at deploy through one render function
 * (site/v1/withheld-suffixes-sections.js); no list is committed in it.
 *
 * WHAT IT REFUSES. A table of withheld suffixes that differs from the one the
 * callsign pages go by (reference-data/forbidden-suffixes.csv), as the two would
 * then tell a reader different things; and a site with none of these releases'
 * own pages, as every link would then miss them.
 *
 * Usage: node src/ci/build-v1-withheld-suffixes.ts <site-root>
 *   writes   <site-root>/withheld-suffixes.csv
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
import { buildForbiddenSuffixHistory, type ForbiddenSuffixHistory } from './forbidden-suffix-history.ts';
import { categoriseSuffix, type RationaleCategory } from './forbidden-suffix-rationale.ts';
import { assertBalancedRegions, assertReparsesIdentically, stampMarkedRegion } from './static-region.ts';

setBuildDocument(new JSDOM('').window.document);

export const WITHHELD_REGION_START = '<!-- v1-withheld-suffixes-static -->';
export const WITHHELD_REGION_END = '<!-- /v1-withheld-suffixes-static -->';
export const WITHHELD_FILE = 'withheld-suffixes.csv';

const PAGE = 'withheld-suffixes.html';
const KNOWN_CSV = path.join('reference-data', 'forbidden-suffixes.csv');
const ARCHIVE_ON_GITHUB = 'https://github.com/MysterAitch/amateur-callsigns-file-watch/tree/main/archive/foi';

export interface WithheldSuffixes {
  history: ForbiddenSuffixHistory;
  /** Each suffix the callsign pages call withheld, and its earliest date. */
  known: Map<string, string>;
  kinds: Map<string, RationaleCategory>;
}

// What the CSV calls each kind, and whose word it is. Ofcom's letter of 2016
// names the Q codes and SOS. It names no other abbreviation: those are matched
// here with the ITU document it points to.
const KIND: Record<RationaleCategory, [kind: string, from: string]> = {
  'itu-q-code': ['Q code', 'Ofcom letter'],
  'itu-signal-confusion': ['signal', 'Ofcom letter'],
  'itu-operational-abbreviation': ['operating abbreviation', 'our match with ITU-R M.1172'],
};

export function committedWithheldSuffixes(): WithheldSuffixes {
  const history = buildForbiddenSuffixHistory();
  const rows = parse(fs.readFileSync(KNOWN_CSV, 'utf8'), { columns: true }) as { suffix: string; first_known_forbidden: string }[];
  const kinds = new Map<string, RationaleCategory>();
  for (const suffix of history.everForbiddenUnion) {
    const reason = categoriseSuffix(suffix);
    if (reason !== undefined) kinds.set(suffix, reason.category);
  }
  return { history, known: new Map(rows.map((r) => [r.suffix, r.first_known_forbidden])), kinds };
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

  const lists = disclosures.map((d, i) => {
    const release = filePageName('foi', d.entry);
    const page = fs.existsSync(path.join(siteRoot, release)) ? release : null;
    return { date: d.vintage, count: d.distinctCount, earliest: i === 0, added: d.added, removed: d.removed, page, archive: `${ARCHIVE_ON_GITHUB}/${d.entry}` };
  });
  if (lists.every((l) => l.page === null)) throw new Error(`build-v1-withheld-suffixes: none of these lists' release pages is in ${siteRoot} - they must be written before this page is`);

  const members = disclosures.map((d) => new Set(d.distinctSuffixes));
  const header = ['suffix', 'earliest_date', 'earliest_date_is', 'kind', 'kind_from', ...disclosures.map((d) => `in_list_${d.vintage}`)];
  const csv = stringify([header, ...union.map((suffix) => {
    const first = history.firstKnownForbidden[suffix];
    const kind = kinds.get(suffix);
    return [
      suffix,
      first.dateKey,
      first.basis.endsWith('(LastModifiedDate)') ? 'entry last changed' : 'date of list',
      ...(kind === undefined ? ['', ''] : KIND[kind]),
      ...members.map((m) => (m.has(suffix) ? 'yes' : 'no')),
    ];
  })], { record_delimiter: '\n' });
  fs.writeFileSync(path.join(siteRoot, WITHHELD_FILE), csv);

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
