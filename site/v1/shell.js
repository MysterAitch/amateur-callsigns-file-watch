// @ts-check
// v1 SITE SHELL (issue #921): the three chrome renderers shared by every v1
// page — the header (the site's name and the other pages in one row, then the
// dated-fact chip), the breadcrumb, and the footer. No script draws the header
// or footer in the browser: they are what each page's own copy is held to
// (shell-structure.test.ts). Dependency-free of any third party;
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

// The journeys the v1 surface offers, in order — every one a page v1 serves at
// the root. Unmigrated destinations are deliberately absent.
/**
 * @typedef {object} JourneyDef
 * @property {string} id
 * @property {string} label
 * @property {string} href
 */

/** @returns {JourneyDef[]} */
function journeys() {
  const j = V1_COPY.journeys;
  return [
    { id: 'home', label: V1_COPY.brand.name, href: 'index.html' },
    { id: 'files', label: j.files, href: 'files.html' },
    { id: 'onThisDay', label: j.onThisDay, href: 'on-this-day.html' },
    { id: 'timeline', label: j.timeline, href: 'timeline.html' },
    { id: 'raw', label: j.raw, href: 'how-to-get-the-raw-data.html' },
    { id: 'glossary', label: j.glossary, href: 'glossary.html' },
    { id: 'anatomy', label: j.anatomy, href: 'anatomy.html' },
  ];
}

// The lookup is offered in the header as a form, not as a link to a page that
// holds a form: one step to an answer from anywhere. The front page and the
// lookup page each hold a lookup form of their own, so the header leaves it to
// them; two on one page would be two boxes asking the same question.
const PAGES_WITH_THEIR_OWN_LOOKUP = ['home', 'lookup'];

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
// renderSiteBar — the white full-width header bar. The dated-fact chip itself
// is the shared component (site/v1/chip.js, ADR 0022): the same renderStatic
// the build stamp serialises into the static baselines renders it here.

/**
 * Build the header bar. `currentJourney` is the id of the active journey (or ''
 * / unknown for pages outside the nav, e.g. the raw-data guide when it is not
 * the current journey). `facts` fills the dated-fact chip and defaults to the
 * single build-injected source (record-facts.js, issues #965/#966), so no page
 * re-authors the value; pass `null` to omit the chip entirely.
 * @param {string} currentJourney
 * @param {{ date: string, count: number | string } | null} [facts]
 * @returns {HTMLElement}
 */
export function renderSiteBar(currentJourney, facts = RECORD_FACTS) {
  const bar = el('header', { class: 'sitebar' });
  bar.setAttribute('role', 'banner');
  const wrap = el('div', { class: 'wrap' });

  // One row: the site's name, which is the link to the front page, then the
  // other pages. The nav holds links and nothing else, so nothing decorative is
  // read out between them.
  const nav = el('nav', { class: 'journeys' });
  nav.setAttribute('aria-label', 'Journeys');
  for (const jr of journeys()) {
    const a = el('a', jr.id === 'home' ? { class: 'brand' } : null, jr.label);
    a.setAttribute('href', neutraliseDisallowedScheme(jr.href));
    if (jr.id === currentJourney) a.setAttribute('aria-current', 'page');
    nav.appendChild(a);
  }
  wrap.appendChild(nav);

  if (!PAGES_WITH_THEIR_OWN_LOOKUP.includes(currentJourney)) wrap.appendChild(renderBarLookup());

  if (facts !== null) {
    wrap.appendChild(chip.renderStatic(facts));
  }

  bar.appendChild(wrap);
  return bar;
}

// ---------------------------------------------------------------------------
// renderBreadcrumb — the depth trail.

/**
 * @param {{ label: string, href?: string }[]} crumbs  last entry is the current page
 * @returns {HTMLElement}
 */
export function renderBreadcrumb(crumbs) {
  const nav = el('nav', { class: 'crumbs' });
  nav.setAttribute('aria-label', 'Breadcrumb');
  crumbs.forEach((crumb, i) => {
    if (i > 0) nav.appendChild(el('span', { class: 'arw' }, '→'));
    const last = i === crumbs.length - 1;
    if (crumb.href !== undefined && !last) {
      const a = el('a', null, crumb.label);
      a.setAttribute('href', neutraliseDisallowedScheme(crumb.href));
      nav.appendChild(a);
    } else {
      nav.appendChild(el('b', null, crumb.label));
    }
  });
  return nav;
}

// ---------------------------------------------------------------------------
// renderFooter — the white full-width footer bar.

/** @returns {HTMLElement} */
export function renderFooter() {
  const foot = el('footer', { class: 'sitefoot' });
  foot.setAttribute('role', 'contentinfo');
  const wrap = el('div', { class: 'wrap' });
  wrap.appendChild(el('p', { class: 'foot-prov' }, V1_COPY.footer.line));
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
