#!/usr/bin/env node

/**
 * The glossary page: every term this site defines, with its definition.
 *
 * The definitions are the ones the pop-ups on other pages open
 * (V1_COPY.glossary in site/v1/copy.js). They are written into the served
 * glossary.html at deploy, through one render function
 * (site/v1/glossary-sections.js), and none is committed in the page.
 *
 * WHAT IT REFUSES. A page that is missing, or that does not mark the one place
 * the definitions go. A term that is in no group, or in two, stops the import
 * (assertGroupsCoverRegistry in the render module).
 *
 * Usage: node src/ci/build-v1-glossary.ts <site-root>
 *   rewrites the marked region of <site-root>/glossary.html
 */

import * as fs from 'fs';
import * as path from 'path';
import { JSDOM } from 'jsdom';
import { serialise, setBuildDocument } from '../../site/v1/el.js';
import { GLOSSARY_GROUPED_KEYS, renderStatic } from '../../site/v1/glossary-sections.js';
import { assertBalancedRegions, assertReparsesIdentically, stampMarkedRegion } from './static-region.ts';

setBuildDocument(new JSDOM('').window.document);

export const GLOSSARY_REGION_START = '<!-- v1-glossary-static -->';
export const GLOSSARY_REGION_END = '<!-- /v1-glossary-static -->';

/** The page with its definitions written in: what a reader is served. */
export function glossaryPage(page: string, where: string): string {
  assertBalancedRegions(page, new Map([['glossary', GLOSSARY_REGION_START]]), GLOSSARY_REGION_END, `build-v1-glossary: ${where}`);
  const rendered = renderStatic();
  const html = serialise(rendered);
  assertReparsesIdentically(rendered, html, 'build-v1-glossary: the definitions');
  return stampMarkedRegion(page, GLOSSARY_REGION_START, GLOSSARY_REGION_END, html).html;
}

export function buildV1Glossary(siteRoot: string): { terms: number } {
  const target = path.join(siteRoot, 'glossary.html');
  if (!fs.existsSync(target)) throw new Error(`build-v1-glossary: ${target} not found - the v1 pages must be deployed before this one is stamped`);
  fs.writeFileSync(target, glossaryPage(fs.readFileSync(target, 'utf8'), target));
  return { terms: GLOSSARY_GROUPED_KEYS.length };
}

if (import.meta.main) {
  const siteRoot = process.argv.slice(2).filter(a => a.trim().length > 0)[0] ?? '_site';
  const { terms } = buildV1Glossary(siteRoot);
  console.log(`stamped the glossary page: ${terms} terms`);
}
