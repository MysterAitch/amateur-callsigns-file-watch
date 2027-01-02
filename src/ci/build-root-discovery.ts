#!/usr/bin/env node

/**
 * What the deploy root tells a crawler (issues #921, #1038): a slim sitemap.xml
 * of the v1 pages, a robots.txt that points at it, and the robots meta of each
 * page. All three follow from PAGE_INDEXABILITY and SITE_INDEXABLE below.
 * It also refuses a tree in which a page below the root is offered to crawlers.
 *
 * The preserved previous version keeps its own, fuller sitemap at
 * /v0/sitemap.xml (built by build-dataset-pages.ts and left untouched); this
 * root sitemap is deliberately v1 pages only, so a crawler that reads the root
 * discovers the new front door rather than every old deep link.
 *
 * Deterministic: the output is a function of the pages, the base URL and the
 * flag, with no build clock, and a second run over its own output is a no-op.
 *
 * Usage: node src/ci/build-root-discovery.ts <siteDir> [baseUrl]
 *   siteDir  the deploy root (e.g. _site), already holding the v1 pages
 *   baseUrl  the absolute site root (default the production Pages root)
 */

import * as fs from 'fs';
import * as path from 'path';
import { parse } from 'parse5';
import { listFilesRelative } from './internal-link-crawl.ts';
import { expectedFilePages } from './build-v1-file-pages.ts';
import { readDatasets } from './build-v1-files.ts';

const DEFAULT_BASE_URL = 'https://mysteraitch.github.io/amateur-callsigns-file-watch';

// Whether the site has launched to crawlers. The first web-archive capture is a
// deliberate launch-milestone event (issue #462): flip this one constant to true
// at that point, and robots.txt and the robots meta of every page withheld only
// for launch switch together. Which pages those are is PAGE_INDEXABILITY's
// question, not this flag's.
export const SITE_INDEXABLE = false;

// Why a page is, or is not, offered to crawlers:
//   always-noindex        never a destination in its own right, whatever it holds
//   no-indexable-content  the served HTML holds nothing worth indexing; moving a
//                         page out of here is a deliberate reclassification, made
//                         when it gains real static content
//   withheld-pre-launch   real content, held back only until SITE_INDEXABLE
export type IndexabilityIntent = 'always-noindex' | 'no-indexable-content' | 'withheld-pre-launch';

// Every page at the deploy root, in sitemap order. A page is judged as SERVED:
// the committed history pages are placeholders, and carry their content only
// once build-v1-history-static.ts has stamped it.
const PAGE_INDEXABILITY: ReadonlyMap<string, IndexabilityIntent> = new Map([
  ['index.html', 'withheld-pre-launch'],
  // Placeholders as committed; each carries its list once build-v1-file-lists.ts has stamped it.
  ['ofcom-open-data.html', 'withheld-pre-launch'],
  ['ofcom-foi-responses.html', 'withheld-pre-launch'],
  // Likewise, stamped by build-v1-reference-tables.ts.
  ['reference-tables.html', 'withheld-pre-launch'],
  // Likewise, stamped by build-v1-club-callsigns.ts.
  ['club-callsigns.html', 'withheld-pre-launch'],
  // Likewise, stamped by build-v1-contest-tables.ts.
  ['contest-callsigns.html', 'withheld-pre-launch'],
  // Likewise, stamped by build-v1-withheld-suffixes.ts.
  ['withheld-suffixes.html', 'withheld-pre-launch'],
  // Query-driven: without ?c= it is a form, and one static file answers every ?c=.
  ['callsign.html', 'no-indexable-content'],
  ['on-this-day.html', 'withheld-pre-launch'],
  ['timeline.html', 'withheld-pre-launch'],
  ['using-the-data.html', 'withheld-pre-launch'],
  ['glossary.html', 'withheld-pre-launch'],
  ['anatomy.html', 'withheld-pre-launch'],
  // A placeholder as committed, stamped by build-v1-series.ts.
  ['callsign-series.html', 'withheld-pre-launch'],
  // Old addresses of two pages above. Each only sends a reader on.
  ['files.html', 'always-noindex'],
  ['how-to-get-the-raw-data.html', 'always-noindex'],
  ['404.html', 'always-noindex'],
]);

function isIndexable(intent: IndexabilityIntent, siteIndexable: boolean): boolean {
  return siteIndexable && intent === 'withheld-pre-launch';
}

// The absolute URLs the root sitemap advertises, for a given site base: the
// pages that are indexable at launch. It is the same list before launch, when
// robots.txt does not advertise it. The home page is listed as the directory
// root (a clean canonical URL), the others by filename.
export function rootDiscoveryUrls(baseUrl: string, releasePages: readonly string[] = []): string[] {
  const root = baseUrl.replace(/\/+$/, '');
  return [...PAGE_INDEXABILITY, ...releasePages.map(page => [page, RELEASE_PAGE_INTENT] as const)]
    .filter(([, intent]) => isIndexable(intent, true))
    .map(([page]) => (page === 'index.html' ? `${root}/` : `${root}/${page}`));
}

// The page of one release (build-v1-file-pages.ts) is real content, like the
// files page that lists them, and is held back only until launch.
const RELEASE_PAGE_INTENT: IndexabilityIntent = 'withheld-pre-launch';

// The release pages this deploy root must hold: one for each release in the
// dataset list at the root, and no others. They are not listed by hand because
// a new publication adds one. A root with no dataset list is owed none, so any
// page named like one is then undeclared; the files page's own step refuses
// such a root before this one runs.
function releasePagesOwed(siteDir: string): string[] {
  if (!fs.existsSync(path.join(siteDir, 'callsign', 'data', 'datasets.json'))) return [];
  return expectedFilePages(readDatasets(siteDir));
}

export function renderRootSitemap(baseUrl: string, releasePages: readonly string[] = []): string {
  const urls = rootDiscoveryUrls(baseUrl, releasePages)
    .map(loc => `  <url><loc>${loc}</loc></url>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

// This file does not withhold anything where the site is served today. A
// crawler reads robots.txt at the root of the host only (RFC 9309), and on a
// GitHub project site that root belongs to the account, not to this deploy. It
// would take effect under a domain of the site's own. What withholds a page is
// its robots meta.
export function renderRobots(baseUrl: string, indexable: boolean = SITE_INDEXABLE): string {
  const root = baseUrl.replace(/\/+$/, '');
  if (!indexable) {
    // Pre-launch: withhold the whole site. sitemap.xml is still written (below),
    // but deliberately not advertised here until the flag flips.
    return 'User-agent: *\nDisallow: /\n';
  }
  return `User-agent: *\nAllow: /\nSitemap: ${root}/sitemap.xml\n`;
}

// The declaration and the deploy root must name the same pages: an undeclared
// page would ship with whatever meta it happened to carry, and a declared page
// that is absent would put a dead URL in the sitemap.
function assertEveryPageDeclared(siteDir: string, releasePages: readonly string[]): void {
  const served = fs.readdirSync(siteDir).filter(name => name.endsWith('.html'));
  const undeclared = served.filter(page => !PAGE_INDEXABILITY.has(page) && !releasePages.includes(page));
  if (undeclared.length > 0) {
    throw new Error(`build-root-discovery: no indexability intent declared for ${undeclared.join(', ')} - add each to PAGE_INDEXABILITY (a release's page is declared by the dataset list, and is none of these)`);
  }
  const missing = [...PAGE_INDEXABILITY.keys()].filter(page => !served.includes(page));
  if (missing.length > 0) {
    throw new Error(`build-root-discovery: PAGE_INDEXABILITY declares ${missing.join(', ')}, not found in ${siteDir}`);
  }
  const unwritten = releasePages.filter(page => !served.includes(page));
  if (unwritten.length > 0) {
    throw new Error(`build-root-discovery: the dataset list holds ${releasePages.length} release(s) and ${unwritten.length} have no page in ${siteDir}: ${unwritten.join(', ')} - the files page links to each`);
  }
}

const ROBOTS_META_RE = /<meta name="robots" content="([^"]*)">/g;

// The committed pages all carry noindex, so a page this step never reached is
// withheld rather than exposed.
function stampRobotsMeta(page: string, html: string, indexable: boolean): string {
  const directives = [...html.matchAll(ROBOTS_META_RE)].map(([, directive]) => directive);
  if (directives.length !== 1 || !['noindex', 'index'].includes(directives[0])) {
    throw new Error(`build-root-discovery: ${page} must carry exactly one robots meta, saying noindex or index; found [${directives.join(' | ')}]`);
  }
  return html.replace(ROBOTS_META_RE, `<meta name="robots" content="${indexable ? 'index' : 'noindex'}">`);
}

interface ParsedNode {
  nodeName: string;
  attrs?: { name: string; value: string }[];
  childNodes?: ParsedNode[];
}

// Every directive the parsed page gives a crawler: a meta named robots, or named
// for one crawler (googlebot and the like). The page is parsed, not searched,
// because the text of a meta inside a comment or a template is not a directive,
// and a second meta spelt another way is one. A template's content is not among
// its child nodes, so it is not walked.
function crawlerDirectives(html: string): { name: string; content: string; inHead: boolean }[] {
  const found: { name: string; content: string; inHead: boolean }[] = [];
  const walk = (node: ParsedNode, inHead: boolean): void => {
    for (const child of node.childNodes ?? []) {
      if (child.nodeName === 'meta') {
        const attribute = (wanted: string): string => (child.attrs?.find(({ name }) => name === wanted)?.value ?? '').trim().toLowerCase();
        const name = attribute('name');
        if (name === 'robots' || name.endsWith('bot')) found.push({ name, content: attribute('content'), inHead });
      }
      walk(child, inHead || child.nodeName === 'head');
    }
  };
  walk(parse(html) as unknown as ParsedNode, false);
  return found;
}

const HTML_PAGE_RE = /\.(?:html?|xhtml)$/i;

// Every page below the deploy root is withheld from crawlers, before launch and
// after it. Today those are the preserved previous version (/v0/): the root
// sitemap sends a crawler to the new front door, not to every old deep link.
// Those pages carry noindex as written, by their source file or their template,
// and nothing here stamps them; this only refuses a tree where one does not.
// It reads the assembled tree because the builders that write pages there are
// many, and a list of them would vouch only for the ones it names (issue #1185:
// none of those pages carried a robots meta, and nothing noticed).
// Not seen: a page reached only through a symbolic link, which the walk does
// not follow, and a document that is not HTML, which cannot carry a meta.
function assertPagesBelowTheRootAreWithheld(siteDir: string): number {
  const below = listFilesRelative(siteDir).filter(rel => rel.includes('/') && HTML_PAGE_RE.test(rel)).sort();
  const exposed = below.filter(rel => {
    const directives = crawlerDirectives(fs.readFileSync(path.join(siteDir, rel), 'utf8'));
    return directives.length !== 1 || directives[0].name !== 'robots' || directives[0].content !== 'noindex' || !directives[0].inHead;
  });
  if (exposed.length > 0) {
    throw new Error(`build-root-discovery: ${exposed.length} page(s) below the deploy root do not give a crawler exactly one directive, a robots meta in the head saying noindex:\n${exposed.map(rel => `  ${rel}`).join('\n')}`);
  }
  return below.length;
}

// Nothing is written until every page has been checked, so a refusal never
// leaves a half-switched root behind. Returns how many pages below the root
// were checked; the deploy asks for at least one, so that a step pointed at the
// wrong tree does not report an unchecked site as withheld.
export function buildRootDiscovery(
  siteDir: string,
  baseUrl: string = DEFAULT_BASE_URL,
  siteIndexable: boolean = SITE_INDEXABLE,
  { expectPagesBelowRoot = false }: { expectPagesBelowRoot?: boolean } = {},
): number {
  const releasePages = releasePagesOwed(siteDir);
  assertEveryPageDeclared(siteDir, releasePages);
  const withheldBelow = assertPagesBelowTheRootAreWithheld(siteDir);
  if (expectPagesBelowRoot && withheldBelow === 0) {
    throw new Error(`build-root-discovery: no pages below the root of ${siteDir} - refusing to report a tree it did not check as withheld`);
  }
  const pages = [...PAGE_INDEXABILITY, ...releasePages.map(page => [page, RELEASE_PAGE_INTENT] as const)].map(([page, intent]) => {
    const file = path.join(siteDir, page);
    return { file, html: stampRobotsMeta(page, fs.readFileSync(file, 'utf8'), isIndexable(intent, siteIndexable)) };
  });
  for (const { file, html } of pages) fs.writeFileSync(file, html);
  fs.writeFileSync(path.join(siteDir, 'sitemap.xml'), renderRootSitemap(baseUrl, releasePages));
  fs.writeFileSync(path.join(siteDir, 'robots.txt'), renderRobots(baseUrl, siteIndexable));
  console.log(`root discovery: wrote sitemap.xml (${rootDiscoveryUrls(baseUrl, releasePages).length} URLs), robots.txt and the robots meta of ${pages.length} pages into ${siteDir}; ${withheldBelow} pages below the root all say noindex`);
  return withheldBelow;
}

if (import.meta.main) {
  const args = process.argv.slice(2).filter(a => a.trim().length > 0);
  const [siteDir, baseUrl] = args;
  if (siteDir === undefined) {
    console.error('usage: build-root-discovery.ts <siteDir> [baseUrl]');
    process.exit(1);
  }
  buildRootDiscovery(siteDir, baseUrl ?? DEFAULT_BASE_URL, SITE_INDEXABLE, { expectPagesBelowRoot: true });
}
