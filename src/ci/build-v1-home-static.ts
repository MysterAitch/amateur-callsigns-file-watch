#!/usr/bin/env node

/**
 * Static no-script baseline for the v1 HOME page (ADR 0022).
 *
 * The home page's files section states figures that change with every
 * publication: how many files are held by each route, over which years, and
 * the newest list's callsign total. The page's script redraws them from the
 * holdings manifest, but the markup a crawler, a web archive or a reader
 * without scripts receives was once written by hand, and after the 22
 * September 2026 publication it went on saying 158,318 callsigns and naming 23
 * June 2026 as the newest publication held.
 *
 * This step writes that section into the served index.html from the same
 * manifest (holdings.json) and the same mount function the script uses
 * (site/v1/home-sections.js), so the baseline cannot say anything the script
 * would not. It runs after build-home-holdings.ts, outside the golden-master
 * closure, as the chip and history stamps do.
 *
 * WHAT IT REFUSES is stated once, at staticHomeModel below, where it is enforced.
 *
 * DETERMINISM. The output is a pure function of the manifest; stamping twice
 * from one manifest gives the same bytes.
 *
 * Usage: node src/ci/build-v1-home-static.ts <site-root>
 *   reads    <site-root>/holdings.json
 *   rewrites the marked regions of <site-root>/index.html
 */

import * as fs from 'fs';
import * as path from 'path';
import { JSDOM } from 'jsdom';
import { parseJsonObject } from '../shared/json-shape.ts';
import { serialise, setBuildDocument, renderDocument } from '../../site/v1/el.js';
import {
  defaultHomeModel,
  enhanceHomeModel,
  humaniseIsoDate,
  humaniseIsoMonth,
  parseHoldings,
  HOME_SECTION_REGISTRY,
  MANIFEST_DERIVED_SECTIONS,
} from '../../site/v1/home-sections.js';
import { assertBalancedRegions, assertReparsesIdentically, stampMarkedRegion } from './static-region.ts';

// The el() foundation's Node build backend (ADR 0022): one jsdom document,
// supplied once, used only where no browser document exists.
setBuildDocument(new JSDOM('').window.document);

type HomeModel = ReturnType<typeof defaultHomeModel>;
type HomeHoldings = NonNullable<ReturnType<typeof parseHoldings>>;

// The region of the home page each stamped section occupies, delimited by
// comment markers so the boundary is explicit in the committed page. The section
// id inside the opening marker says which render fills it.
export const HOME_REGION_START = (id: string): string => `<!-- v1-home-static: ${id} -->`;
export const HOME_REGION_END = '<!-- /v1-home-static -->';

// Exactly the sections the script re-mounts when the manifest arrives: a section
// whose content the manifest changes is a section whose baseline goes stale.
export const STAMPED_HOME_SECTIONS: readonly string[] = MANIFEST_DERIVED_SECTIONS;

/**
 * The model the baseline is stamped from: the script's enhancement of its
 * defaults by the manifest (enhanceHomeModel).
 *
 * THE REFUSAL RULE (the one statement of it; other files point here). Where the
 * manifest cannot supply part of the files section, the script draws the
 * section without that part: no table where the files are not counted by
 * route, no newest-list line where no register is named. That is tolerable for
 * a reader holding an older cached manifest, and not for the baseline the
 * build itself writes - a served page silently missing its table is a lesser
 * page nobody was told about, and the build that wrote the manifest is the
 * place that can still say why. Each check asks the question the section's own
 * fallback asks, never a stricter or looser one:
 *   - no register snapshot named: there is no newest list to state;
 *   - the register's date cannot be put in words to the day or the month: the
 *     page would state it as written, whatever it was;
 *   - files not counted by route: there is no table to draw.
 * One refusal was retired with the sections it guarded (a held run with no
 * years): the page no longer states a span of its own, and a gate left asking
 * a question its page does not is a build that fails for nothing a reader
 * would see.
 */
export function staticHomeModel(holdings: HomeHoldings, where: string): HomeModel {
  if (holdings.latestRegister === null || holdings.latestRegister === undefined) {
    throw new Error(`build-v1-home-static: ${where} names no register snapshot, so the page could not state its newest list - refusing to stamp it`);
  }
  const registerDate = holdings.latestRegister.vintage;
  if (humaniseIsoDate(registerDate) === null && humaniseIsoMonth(registerDate) === null) {
    throw new Error(`build-v1-home-static: ${where} dates its newest register "${registerDate}", which the page cannot put in words - refusing to stamp it as written`);
  }
  const model = enhanceHomeModel(defaultHomeModel(), holdings);
  if (model.files.lanes === null) {
    throw new Error(`build-v1-home-static: ${where} does not count the files by the route they came by, so the page would be served without its table of files - refusing to stamp it`);
  }
  return model;
}

/** One home section rendered by the script's own mount, serialised, and proven to reparse to the same tree. */
export function homeSectionHtml(model: HomeModel, id: string): string {
  const entry = HOME_SECTION_REGISTRY[id];
  if (entry === undefined) {
    throw new Error(`build-v1-home-static: no registered home section "${id}"`);
  }
  const section = renderDocument().createElement('section');
  section.setAttribute('data-section', id);
  entry.mount(section, model);
  const html = serialise(section);
  assertReparsesIdentically(section, html, `build-v1-home-static: the "${id}" section`);
  return html;
}

function readHoldings(siteRoot: string): HomeHoldings {
  const manifestPath = path.join(siteRoot, 'holdings.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`build-v1-home-static: ${manifestPath} not found - the holdings manifest must be built before the home baseline is stamped`);
  }
  const holdings = parseHoldings(parseJsonObject(fs.readFileSync(manifestPath, 'utf8'), manifestPath));
  if (holdings === null) {
    throw new Error(`build-v1-home-static: ${manifestPath} is not the shape the home page reads - refusing to stamp the page from it`);
  }
  return holdings;
}

export function buildV1HomeStatic(siteRoot: string): { sections: string[]; newest: string } {
  const manifestPath = path.join(siteRoot, 'holdings.json');
  const holdings = readHoldings(siteRoot);
  const model = staticHomeModel(holdings, manifestPath);

  const target = path.join(siteRoot, 'index.html');
  if (!fs.existsSync(target)) {
    throw new Error(`build-v1-home-static: ${target} not found - the v1 shell must be deployed before the home baseline is stamped`);
  }
  let html = fs.readFileSync(target, 'utf8');
  assertBalancedRegions(html, new Map(STAMPED_HOME_SECTIONS.map(id => [id, HOME_REGION_START(id)])), HOME_REGION_END, `build-v1-home-static: ${target}`);
  for (const id of STAMPED_HOME_SECTIONS) {
    const stamped = stampMarkedRegion(html, HOME_REGION_START(id), HOME_REGION_END, homeSectionHtml(model, id));
    if (stamped.replaced !== 1) {
      throw new Error(`build-v1-home-static: expected exactly one "${id}" region in ${target}, rewrote ${stamped.replaced} - the page's markers are the contract between the page and this stamp`);
    }
    html = stamped.html;
  }
  fs.writeFileSync(target, html);
  return { sections: [...STAMPED_HOME_SECTIONS], newest: model.files.newest?.date ?? '(none named)' };
}

if (import.meta.main) {
  const siteRoot = process.argv.slice(2).filter(a => a.trim().length > 0)[0] ?? '_site';
  const { sections, newest } = buildV1HomeStatic(siteRoot);
  console.log(`stamped the home page's no-script baseline, newest list ${newest}: ${sections.join(', ')}`);
}
