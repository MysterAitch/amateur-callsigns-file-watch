// @ts-check
// v1 SITE SHELL (issue #921): the two chrome renderers shared by every v1
// page — the header (the site's name and the lookup, the menu, and the pages of
// the section the reader is in) and the footer. The deploy writes both into every page
// (src/ci/build-v1-shell.ts), and no script draws them in the browser. The
// breadcrumb is in page-parts.js. Dependency-free of any third party;
// all wording comes from the copy registry (site/v1/copy.js), and the DOM is
// built with the same el() idiom as the shared page modules.
//
// The v1 surface is self-contained: it links only to pages the v1 surface
// itself serves. A journey that has not been migrated simply does not appear —
// the honest state for something not here yet — rather than pointing off the
// surface.

import { V1_COPY } from './copy.js';
import { RECORD_FACTS } from './record-facts.js';
import { neutraliseDisallowedScheme } from './safe-url.js';
import * as chip from './chip.js';
import { el } from './el.js';

// ---------------------------------------------------------------------------
// SHARED-MODULE DEPLOY BASE, in one place.
//
// The v1 callsign page resolves in the browser by dynamically importing a
// handful of pure data modules that are shared with the legacy tree. So the v1
// surface stays self-contained, those modules are deployed at the site ROOT
// beside the v1 pages (see src/ci/build-v1-shared-modules.ts), the same base the
// v1 pages sit at. This constant is that base ('' = the page's own directory);
// the tests override it to point at a fixture tree.
export const SHARED_MODULE_BASE = '';

// The menu: sections in the order shown, and in each the pages of its second
// row. A section's own link opens the first of them. Every one is a page v1
// serves at the root; unmigrated destinations are deliberately absent. A page
// says which place it is in the marker its header is written at, by one of the
// ids here (src/ci/build-v1-shell.ts).
/**
 * @typedef {object} MenuPage
 * @property {string} id
 * @property {string} label
 * @property {string} href
 */
/**
 * @typedef {object} MenuSection
 * @property {string} label
 * @property {MenuPage[]} pages
 * @property {string} unlisted  the place of pages that are in this section and have no link of their own in the menu, or ''
 */

const HOME = 'home';

/** @returns {MenuSection[]} */
function sections() {
  const j = V1_COPY.journeys;
  return [
    {
      label: j.callsigns,
      pages: [
        { id: 'lookup', label: j.lookup, href: 'callsign.html' },
        { id: 'anatomy', label: j.anatomy, href: 'anatomy.html' },
        { id: 'contest', label: j.contest, href: 'contest-callsigns.html' },
        { id: 'withheld', label: j.withheld, href: 'withheld-suffixes.html' },
        { id: 'glossary', label: j.glossary, href: 'glossary.html' },
      ],
      unlisted: '',
    },
    {
      label: j.data,
      pages: [
        { id: 'files', label: j.openData, href: 'ofcom-open-data.html' },
        { id: 'foi', label: j.foi, href: 'ofcom-foi-responses.html' },
        { id: 'reference', label: j.reference, href: 'reference-tables.html' },
        { id: 'using', label: j.using, href: 'using-the-data.html' },
      ],
      // One release, reached from the lists of them. A page's old address,
      // which sends a reader on, is here too: it is no page of the menu.
      unlisted: 'release',
    },
    {
      label: j.summaries,
      pages: [
        { id: 'series', label: j.series, href: 'callsign-series.html' },
        { id: 'clubs', label: j.clubs, href: 'club-callsigns.html' },
        { id: 'timeline', label: j.timeline, href: 'timeline.html' },
        { id: 'onThisDay', label: j.onThisDay, href: 'on-this-day.html' },
      ],
      unlisted: '',
    },
  ];
}

/**
 * The section a place is in, if it is in one.
 * @param {string} place
 * @returns {MenuSection | undefined}
 */
const sectionOf = (place) => (place === '' ? undefined
  : sections().find((section) => section.unlisted === place || section.pages.some((page) => page.id === place)));

/**
 * Whether the menu knows a place: the front page, or one in a section.
 * @param {string} place
 * @returns {boolean}
 */
export const isPlace = (place) => place === HOME || sectionOf(place) !== undefined;

// The header offers the lookup as a form as well as in the menu, so that an
// answer is one step away from anywhere. The front page and the
// lookup page each hold a lookup form of their own, so the header leaves it to
// them; two on one page would be two boxes asking the same question.
const PAGES_WITH_THEIR_OWN_LOOKUP = [HOME, 'lookup'];

// The box's id is the header's own: the pages' forms use `csq`, and a label
// names one box.
const BAR_LOOKUP_ID = 'csq-bar';

/** @returns {HTMLElement} */
function renderBarLookup() {
  const copy = V1_COPY.barLookup;
  const form = el('form', { class: 'bar-lookup' });
  form.setAttribute('role', 'search');
  form.setAttribute('aria-label', copy.name);
  form.setAttribute('action', 'callsign.html');
  form.setAttribute('method', 'get');
  const label = el('label', null, copy.label);
  label.setAttribute('for', BAR_LOOKUP_ID);
  form.appendChild(label);
  const input = el('input');
  input.setAttribute('id', BAR_LOOKUP_ID);
  // The lookup page reads ?c=, as the front page's form sends it.
  input.setAttribute('name', 'c');
  input.setAttribute('type', 'text');
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('spellcheck', 'false');
  form.appendChild(input);
  const go = el('button', null, copy.button);
  go.setAttribute('type', 'submit');
  form.appendChild(go);
  return form;
}

// ---------------------------------------------------------------------------
// renderSiteBar — the full-width header: a row of the site's name and the
// lookup, the menu, and the pages of the section the reader is in.

/**
 * A link of the header. `current` is 'page' for the page being read, 'true' for
 * the section it is in, and null for any other.
 * @param {string} href
 * @param {string} label
 * @param {'page' | 'true' | null} current
 * @returns {HTMLElement}
 */
function barLink(href, label, current) {
  const a = el('a', null, label);
  a.setAttribute('href', neutraliseDisallowedScheme(href));
  if (current !== null) a.setAttribute('aria-current', current);
  return a;
}

/**
 * A row of the menu. It holds links and nothing else, so nothing decorative is
 * read out between them. A screen reader says the name and then "navigation".
 * @param {string} row
 * @param {string} nav
 * @param {string} name
 * @param {HTMLElement[]} links
 * @returns {HTMLElement}
 */
function menuRow(row, nav, name, links) {
  return el('div', { class: row }, el('div', { class: 'wrap' }, el('nav', { class: nav, 'aria-label': name }, ...links)));
}

/**
 * Build the header. `place` is where the page belongs in the menu; any word the
 * menu does not know (isPlace) marks nothing and has no second row.
 * @param {string} place
 * @returns {HTMLElement}
 */
export function renderSiteBar(place) {
  const bar = el('header', { class: 'sitebar' });
  bar.setAttribute('role', 'banner');

  const top = el('div', { class: 'wrap' });
  const brand = barLink('index.html', V1_COPY.brand.name, place === HOME ? 'page' : null);
  brand.className = 'brand';
  top.appendChild(brand);
  if (!PAGES_WITH_THEIR_OWN_LOOKUP.includes(place)) top.appendChild(renderBarLookup());
  bar.appendChild(el('div', { class: 'bar-top' }, top));

  const here = sectionOf(place);
  bar.appendChild(menuRow('bar-menu', 'journeys', 'Main',
    sections().map((section) => barLink(section.pages[0].href, section.label, section.label === here?.label ? 'true' : null))));
  if (here !== undefined) {
    bar.appendChild(menuRow('bar-section', 'section-pages', here.label,
      here.pages.map((page) => barLink(page.href, page.label, page.id === place ? 'page' : null))));
  }
  return bar;
}

// ---------------------------------------------------------------------------
// renderFooter — the white full-width footer bar, which holds the dated-fact
// chip (site/v1/chip.js).

const REPORT_FORM = 'https://github.com/MysterAitch/amateur-callsigns-file-watch/issues/new?template=data-report.yml';

/**
 * Build the footer. `facts` fills the dated-fact chip and defaults to the
 * committed figures (record-facts.js); pass `null` to omit the chip entirely.
 * @param {{ date: string, count: number | string } | null} [facts]
 * @returns {HTMLElement}
 */
export function renderFooter(facts = RECORD_FACTS) {
  const foot = el('footer', { class: 'sitefoot' });
  foot.setAttribute('role', 'contentinfo');
  const wrap = el('div', { class: 'wrap' });
  if (facts !== null) wrap.appendChild(chip.renderStatic(facts));
  wrap.appendChild(el('p', { class: 'foot-prov' }, V1_COPY.footer.line));
  // Ofcom's terms ask whoever copies its files to say whose copyright they are.
  const owner = el('p', { class: 'foot-prov' }, `${V1_COPY.footer.owner} `);
  owner.appendChild(el('a', { href: 'using-the-data.html' }, V1_COPY.footer.reuse));
  wrap.appendChild(owner);
  wrap.appendChild(el('p', { class: 'foot-prov' }, el('a', { href: REPORT_FORM }, V1_COPY.footer.report)));
  foot.appendChild(wrap);
  return foot;
}

// ---------------------------------------------------------------------------
// Mount helper: replace what an element (by id) holds with a rendered node, as
// the callsign page's breadcrumb gains the callsign looked up. Not for the
// header or the footer: the page is served with both, and drawing them again
// takes away what a reader has already typed there, and the cursor
// (typed-early.test.ts).

/**
 * @param {string} id
 * @param {HTMLElement} node
 */
export function mountInto(id, node) {
  const host = document.getElementById(id);
  if (host === null) return;
  host.replaceChildren(node);
}
