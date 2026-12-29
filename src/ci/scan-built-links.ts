/**
 * The deploy's check that no link on the site leads nowhere: every page about to
 * be published is parsed as a browser parses it, and each link, script,
 * stylesheet, and image within the site must be a file in the tree, with the
 * named place on it where the link names one.
 *
 * The test over the dataset pages (build-dataset-pages.test.ts) asks the same of
 * one builder's output, for the lists held at the frozen baseline. It cannot see
 * the pages at the root of the site, a page of a later list, or a link that a
 * later build step writes. This reads the finished tree, whichever step wrote it.
 *
 * It reads the pages as published. A link that a script writes in the browser is
 * not seen.
 *
 * Usage: node src/ci/scan-built-links.ts <siteDir> <siteUrl>
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse } from 'parse5';
import { listFilesRelative, resolveEmittedFile } from './internal-link-crawl.ts';

export interface BuiltLinkScan {
  pagesScanned: number;
  linksChecked: number;
  // One line for each place that is not there, and who links to it.
  dead: string[];
}

interface PageNode {
  tagName?: string;
  attrs?: { name: string; value: string }[];
  childNodes?: PageNode[];
  // What a <template> holds is kept apart from its children.
  content?: PageNode;
}

interface PageRead {
  base: string | undefined;
  links: string[];
  places: Set<string>;
}

const LINKING = new Set(['href', 'src']);

function readPage(html: string): PageRead {
  const read: PageRead = { base: undefined, links: [], places: new Set() };
  // Scripting off, so that what a page shows without scripts is read as markup.
  const waiting: PageNode[] = [parse(html, { scriptingEnabled: false }) as PageNode];
  for (let node = waiting.pop(); node !== undefined; node = waiting.pop()) {
    for (const { name, value } of node.attrs ?? []) {
      if (name === 'id' || (name === 'name' && node.tagName === 'a')) read.places.add(value);
      if (!LINKING.has(name)) continue;
      if (node.tagName === 'base') read.base ??= value;
      else if (value.trim() !== '') read.links.push(value.trim());
    }
    waiting.push(...(node.childNodes ?? []));
    if (node.content !== undefined) waiting.push(node.content);
  }
  return read;
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Each page is read, parsed, and let go before the next: only its links and places are kept. */
export function scanBuiltLinks(siteDir: string, siteUrl: string): BuiltLinkScan {
  const files = new Set(listFilesRelative(siteDir));
  const pages = [...files].filter(rel => rel.endsWith('.html')).sort();
  if (pages.length === 0) throw new Error(`scan-built-links: no pages found under ${siteDir} - refusing to report an empty tree as clean`);
  const root = new URL(siteUrl);
  const placesOn = new Map<string, Set<string>>();
  // Each address linked to, and the pages that link to it.
  const linkedFrom = new Map<string, Set<string>>();
  let linksChecked = 0;

  const note = (target: string, page: string): void => {
    const from = linkedFrom.get(target) ?? new Set<string>();
    linkedFrom.set(target, from.add(page));
  };
  const dead = new Map<string, Set<string>>();

  for (const page of pages) {
    const { base, links, places } = readPage(fs.readFileSync(path.join(siteDir, page), 'utf8'));
    placesOn.set(page, places);
    const address = new URL(page.split('/').map(encodeURIComponent).join('/'), root);
    const from = base === undefined ? address : new URL(base, address);
    for (const link of links) {
      if (!URL.canParse(link, from)) {
        linksChecked += 1;
        const unreadable = `"${link}" is not an address`;
        dead.set(unreadable, (dead.get(unreadable) ?? new Set<string>()).add(page));
        continue;
      }
      const to = new URL(link, from);
      if (to.origin !== root.origin) continue;
      linksChecked += 1;
      to.search = '';
      note(to.href, page);
    }
  }

  if (linksChecked === 0) throw new Error(`scan-built-links: no links within ${siteUrl} found on ${pages.length} pages - refusing to report them as checked`);

  for (const [href, from] of linkedFrom) {
    const to = new URL(href);
    if (!to.pathname.startsWith(root.pathname)) {
      dead.set(`${href} is outside the site`, from);
      continue;
    }
    const asked = to.pathname.slice(root.pathname.length);
    const file = resolveEmittedFile(asked, files);
    if (file === null) {
      const missing = `${decoded(asked)} is not there`;
      dead.set(missing, new Set([...(dead.get(missing) ?? []), ...from]));
      continue;
    }
    const place = to.hash.slice(1);
    const places = placesOn.get(file);
    if (place === '' || place === 'top' || places === undefined) continue;
    if (!places.has(place) && !places.has(decoded(place))) dead.set(`${file}#${decoded(place)} has no such place on it`, from);
  }

  return {
    pagesScanned: pages.length,
    linksChecked,
    dead: [...dead].map(([what, from]) => {
      const [first, ...others] = [...from].sort();
      const more = others.length === 0 ? '' : ` and ${others.length} more ${others.length === 1 ? 'page' : 'pages'}`;
      return `${what}: linked from ${first}${more}`;
    }),
  };
}

const counted = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

if (import.meta.main) {
  const [siteDir, siteUrl] = process.argv.slice(2).filter(a => a.trim().length > 0);
  if (siteDir === undefined || siteUrl === undefined) {
    console.error('usage: scan-built-links.ts <siteDir> <siteUrl>');
    process.exit(1);
  }
  const started = performance.now();
  const { pagesScanned, linksChecked, dead } = scanBuiltLinks(siteDir, siteUrl);
  const read = `${counted(linksChecked, 'link')} on ${counted(pagesScanned, 'page')} (${((performance.now() - started) / 1000).toFixed(1)}s)`;
  if (dead.length > 0) {
    console.error(`scan-built-links: ${counted(dead.length, 'place')} linked to and not there, of ${read}:`);
    for (const line of dead) console.error(`  ${line}`);
    process.exit(1);
  }
  console.log(`scan-built-links: ${read}, and each leads somewhere`);
}
