#!/usr/bin/env node

/**
 * The Anatomy page's diagram, and the table that names its parts.
 *
 * It is drawn by the one renderer every callsign diagram uses
 * (render/v1-anatomy.ts), and written into the served anatomy.html at deploy.
 * None is committed in the page.
 *
 * WHAT IT REFUSES. A page that is missing, or that does not mark the one place
 * the diagram goes.
 *
 * Usage: node src/ci/build-v1-anatomy.ts <site-root>
 *   rewrites the marked region of <site-root>/anatomy.html
 */

import * as fs from 'fs';
import * as path from 'path';
import { v1CallsignAnatomyFigure } from './render/v1-anatomy.ts';
import { assertBalancedRegions, stampMarkedRegion } from './static-region.ts';

export const ANATOMY_REGION_START = '<!-- v1-anatomy-figure -->';
export const ANATOMY_REGION_END = '<!-- /v1-anatomy-figure -->';

/** The page with its diagram written in: what a reader is served. */
export function anatomyPage(page: string, where: string): string {
  assertBalancedRegions(page, new Map([['anatomy figure', ANATOMY_REGION_START]]), ANATOMY_REGION_END, `build-v1-anatomy: ${where}`);
  return stampMarkedRegion(page, ANATOMY_REGION_START, ANATOMY_REGION_END, v1CallsignAnatomyFigure()).html;
}

export function buildV1Anatomy(siteRoot: string): void {
  const target = path.join(siteRoot, 'anatomy.html');
  if (!fs.existsSync(target)) throw new Error(`build-v1-anatomy: ${target} not found - the v1 pages must be deployed before this one is stamped`);
  fs.writeFileSync(target, anatomyPage(fs.readFileSync(target, 'utf8'), target));
}

if (import.meta.main) {
  const siteRoot = process.argv.slice(2).filter(a => a.trim().length > 0)[0] ?? '_site';
  buildV1Anatomy(siteRoot);
  console.log('stamped the Anatomy page: its diagram, and the table of its parts');
}
