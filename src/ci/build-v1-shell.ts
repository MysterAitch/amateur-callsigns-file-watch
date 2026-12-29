#!/usr/bin/env node

/**
 * The header and the footer of every page at the site's root (ADR 0022, issues
 * #965 and #966).
 *
 * Both are the same on every page but for three things: which place in the
 * header is marked as the current one, whether the look-up form is there, and
 * whether the page says how many files are held. They were once written by hand
 * in each page, and one change to the header was a change to twelve files.
 *
 * Each page now says where it belongs in the site, in the marker the header is
 * written at (`v1-header: files`), and this step writes both, through the
 * functions in site/v1/shell.js. No script draws them again in the browser.
 *
 * The figures come from the holdings manifest (holdings.json) and are HANDED to
 * the header. Left to itself the header reads site/v1/record-facts.js, which
 * here is the committed file with the figures of the day it was committed. The
 * deployed copy of that file is rewritten too, so the site does not serve two
 * different counts.
 *
 * WHAT IT REFUSES. Every page at the root must have one place for a header and
 * one for a footer: a page without them ships with no way off it.
 *
 * It runs after the pages of the releases are written, and outside the
 * golden-master closure. Running it twice gives the same bytes.
 *
 * Usage: node src/ci/build-v1-shell.ts <site-root>
 *   reads    <site-root>/holdings.json
 *   rewrites <site-root>/record-facts.js and each <site-root>/*.html
 */

import * as fs from 'fs';
import * as path from 'path';
import { JSDOM } from 'jsdom';
import { parseJsonObject } from '../shared/json-shape.ts';
import { serialise, setBuildDocument } from '../../site/v1/el.js';
import { renderSiteBar, renderFooter } from '../../site/v1/shell.js';
import { assertBalancedRegions, assertReparsesIdentically, stampMarkedRegion } from './static-region.ts';

export interface RecordFacts {
  date: string;
  count: number;
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

// "23 June 2026" from a full ISO date; null for anything that is not a full date,
// so a month-only value never implies a day.
export function humaniseIsoDate(iso: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (m === null) return null;
  const month = MONTHS[Number(m[2]) - 1];
  return month === undefined ? null : `${Number(m[3])} ${month} ${m[1]}`;
}

// The part of the holdings manifest that the header states.
export interface HeldFiles {
  count: number;
  latestDateIso: string | null;
  latestYear: number | null;
}

// The newest full date leads; when the newest vintage is month-only the year
// stands in (never a fabricated day), and an empty record degrades to an honest
// blank rather than a bare dash.
export function datedFactsFromHoldings(h: HeldFiles): RecordFacts {
  const full = h.latestDateIso !== null ? humaniseIsoDate(h.latestDateIso) : null;
  const date = full ?? (h.latestYear !== null ? String(h.latestYear) : '(date not recorded)');
  return { date, count: h.count };
}

// The el() foundation's Node build backend (ADR 0022): one jsdom document,
// supplied once, used only where no browser document exists.
setBuildDocument(new JSDOM('').window.document);

// The single RECORD_FACTS literal in record-facts.js. The object has no nested
// braces, so `\{[^}]*\}` matches its whole body.
const RECORD_FACTS_RE = /export const RECORD_FACTS = \{[^}]*\};/;

export function stampRecordFacts(js: string, facts: RecordFacts): { js: string; replaced: number } {
  let replaced = 0;
  const out = js.replace(RECORD_FACTS_RE, () => {
    replaced += 1;
    return `export const RECORD_FACTS = { date: ${JSON.stringify(facts.date)}, count: ${facts.count} };`;
  });
  return { js: out, replaced };
}

// Only the fields the header needs, so a malformed manifest fails loud rather
// than stamping a silent NaN.
function readHeldFiles(siteRoot: string): HeldFiles {
  const manifestPath = path.join(siteRoot, 'holdings.json');
  const o = parseJsonObject(fs.readFileSync(manifestPath, 'utf8'), manifestPath) as Record<string, unknown>;
  if (typeof o.count !== 'number' || !Number.isFinite(o.count)) {
    throw new Error(`build-v1-shell: ${manifestPath} has no finite count`);
  }
  const latestDateIso = typeof o.latestDateIso === 'string' ? o.latestDateIso : null;
  const latestYear = typeof o.latestYear === 'number' && Number.isFinite(o.latestYear) ? o.latestYear : null;
  return { count: o.count, latestDateIso, latestYear };
}

const HEADER_START = /<!-- v1-header: ([A-Za-z-]+) -->/g;
const HEADER_END = '<!-- /v1-header -->';
const FOOTER_START = '<!-- v1-footer -->';
const FOOTER_END = '<!-- /v1-footer -->';

// The places a page can have that the header does not list.
const LOOKUP = 'lookup';
const NOT_FOUND = 'not-found';

function headerFor(place: string, facts: RecordFacts, where: string): HTMLElement {
  // The not-found page is met by accident and says nothing of what is held.
  const header = renderSiteBar(place, place === NOT_FOUND ? null : facts);
  if (place !== LOOKUP && place !== NOT_FOUND && header.querySelector('[aria-current="page"]') === null) {
    throw new Error(`${where}: "${place}" is not a place in the site: it is none of the header's pages, nor "${LOOKUP}", nor "${NOT_FOUND}"`);
  }
  return header;
}

function writeRegion(page: string, name: string, start: string, end: string, rendered: HTMLElement, where: string): string {
  assertBalancedRegions(page, new Map([[name, start]]), end, where);
  const html = serialise(rendered);
  assertReparsesIdentically(rendered, html, `${where}: the ${name}`);
  return stampMarkedRegion(page, start, end, html).html;
}

/** The page with its header and footer written in: what a reader is served. */
export function shellPage(page: string, facts: RecordFacts, where: string): string {
  const what = `build-v1-shell: ${where}`;
  const [marker, ...more] = [...page.matchAll(HEADER_START)];
  if (marker === undefined || more.length > 0) {
    throw new Error(`${what}: expected one place for the header (<!-- v1-header: ... -->), found ${marker === undefined ? 0 : more.length + 1}`);
  }
  const header = headerFor(marker[1] ?? '', facts, what);
  return writeRegion(
    writeRegion(page, 'header', marker[0], HEADER_END, header, what),
    'footer', FOOTER_START, FOOTER_END, renderFooter(), what,
  );
}

export function buildV1Shell(siteRoot: string): { facts: RecordFacts; pages: string[] } {
  const facts = datedFactsFromHoldings(readHeldFiles(siteRoot));

  const factsPath = path.join(siteRoot, 'record-facts.js');
  if (!fs.existsSync(factsPath)) {
    throw new Error(`build-v1-shell: ${factsPath} not found - the v1 pages and scripts must reach the root before this step`);
  }
  const stampedJs = stampRecordFacts(fs.readFileSync(factsPath, 'utf8'), facts);
  if (stampedJs.replaced !== 1) {
    throw new Error(`build-v1-shell: expected exactly one RECORD_FACTS literal in ${factsPath}, rewrote ${stampedJs.replaced}`);
  }

  // Every page is made before any is written, so a refusal changes nothing.
  const pages = fs.readdirSync(siteRoot).filter((name) => name.endsWith('.html')).sort();
  if (pages.length === 0) throw new Error(`build-v1-shell: no pages in ${siteRoot}`);
  const written = pages.map((name) => {
    const file = path.join(siteRoot, name);
    return { file, html: shellPage(fs.readFileSync(file, 'utf8'), facts, name) };
  });
  fs.writeFileSync(factsPath, stampedJs.js);
  for (const { file, html } of written) fs.writeFileSync(file, html);
  return { facts, pages };
}

if (import.meta.main) {
  const siteRoot = process.argv.slice(2).filter(a => a.trim().length > 0)[0] ?? '_site';
  const { facts, pages } = buildV1Shell(siteRoot);
  console.log(`wrote the header and footer into ${pages.length} pages: ${facts.count} files, up to ${facts.date}`);
}
