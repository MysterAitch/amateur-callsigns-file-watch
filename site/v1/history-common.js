// @ts-check
// v1 HISTORY — shared render helpers (issue #932). The two event-first history
// surfaces (the on-this-day calendar and the event-time timeline) share one
// assertion-time fold, one caveat vocabulary and one mechanism-explainer idiom,
// so they read as one instrument. Everything data-derived is written with
// textContent, never innerHTML; the v1 surface links only to itself, so dataset
// names render as plain text (the raw archive key rides as a native tooltip),
// exactly as the callsign page's assertedByFold does (post-#956 conventions).

import { inlineTerm, termCue } from './glossary.js';
import { V1_COPY, CAVEAT_GLOSSARY_TERMS } from './copy.js';
import { el } from './el.js';
import { bracketedDate } from './publication-name.js';

/**
 * A link. The destination goes through el() as an attribute, so it meets the
 * foundation's scheme allowlist rather than landing verbatim; an empty or
 * absent class leaves no class attribute behind.
 * @param {string} href @param {string} label @param {string | null} [cls]
 */
export const link = (href, label, cls) => el('a', { class: cls || null, href }, label);

/**
 * Fill {placeholder} tokens in a copy template. Every value is coerced to a
 * string; an unfilled token is left verbatim (visible, never silently dropped).
 * @param {string} template
 * @param {Record<string, string | number>} values
 * @returns {string}
 */
export function fill(template, values) {
  let out = template;
  for (const [k, v] of Object.entries(values)) out = out.replaceAll(`{${k}}`, String(v));
  return out;
}

/**
 * @typedef {object} HistoryDataset
 * @property {string} key
 * @property {string} vintage
 * @property {string} title
 */

/**
 * @typedef {object} HistoryCaveat
 * @property {string} id
 * @property {string} label
 * @property {string} gloss
 */

/**
 * The page lede, carrying its event-time glossary cue via the live glossary
 * machinery (the same popover the callsign dial opens) so the coined vocabulary
 * is one click from its definition. The lede text already carries the event-time
 * gloss verbatim; the cue links out to the fuller glossary definition.
 * @param {string} ledeText
 * @returns {HTMLElement}
 */
export function ledeWithCue(ledeText) {
  // A <div>, not a <p>: the cue is a <details>, whose start tag would implicitly
  // END an open paragraph — so as static HTML the cue and everything after it
  // would reparse as siblings of the lede rather than as part of it.
  const p = el('div', { class: 'note hx-lede' });
  p.append(ledeText);
  const ax = el('span', { class: 'ax hx-ax' });
  ax.append('event-time');
  ax.appendChild(termCue('eventTime'));
  p.append(' ');
  p.appendChild(ax);
  return p;
}

/**
 * The assertion-time fold for a dated claim: a compact expandable list of the
 * publications that assert it, the friendly title leading and the raw archive
 * key riding as a native tooltip. Dataset names are plain text — the v1 surface
 * links only to itself. `nrows`, where a source carries a per-claim row count,
 * rides after the title.
 * @param {HistoryDataset[]} datasets  the sources asserting this claim
 * @param {string} foldLabelTemplate   copy template with {count} and {publication}
 * @returns {HTMLElement}
 */
export function assertedByFold(datasets, foldLabelTemplate) {
  const details = el('details', { class: 'evt-assert' });
  const n = datasets.length;
  const label = fill(foldLabelTemplate, { count: n, publication: n === 1 ? 'publication' : 'publications' });
  details.appendChild(el('summary', null, label));
  const ul = el('ul');
  for (const d of datasets) {
    const li = el('li');
    if (d.key !== '') li.setAttribute('title', d.key);
    if (d.vintage === '') {
      li.append(d.title);
    } else {
      const { before, after } = bracketedDate(d.title);
      li.append(`${before}vintage `, inlineTerm('vintage', d.vintage), after);
    }
    ul.appendChild(li);
  }
  details.appendChild(ul);
  return details;
}

/**
 * Resolve a list of caveat ids to the small linked labels that ride beside a
 * dated figure: each links to the page's folded explainer and carries its full
 * gloss as a tooltip, so a caveat id never renders bare (issue #861). An id with
 * no legend entry falls back to a humanised label and flags the gap in the
 * tooltip rather than showing a machine id.
 * @param {string[]} caveatIds
 * @param {Map<string, HistoryCaveat>} legend
 * @param {string} explainerHref
 * @param {string} caveatsLabel  the "Caveats: " lead, from the copy registry
 *                               (V1_COPY.history.timeline.readoutCaveats) —
 *                               never hardcoded here, so the claims-bar wording
 *                               gate actually covers it.
 * @returns {HTMLElement | null}  a `.hx-caveats` span, or null when there are none
 */
export function caveatLinks(caveatIds, legend, explainerHref, caveatsLabel) {
  if (caveatIds.length === 0) return null;
  const span = el('span', { class: 'hx-caveats' });
  span.append(caveatsLabel);
  caveatIds.forEach((id, i) => {
    if (i > 0) span.append('; ');
    const caveat = legend.get(id);
    // To the caveat's own note (explainer() gives each one this id), so the
    // reader lands on it. A caveat the page does not explain has no note, and
    // leads to the fold the notes are in.
    const a = link(caveat === undefined ? explainerHref : `${explainerHref}-${id}`, caveat === undefined ? id.replace(/-/g, ' ') : caveat.label);
    a.setAttribute('title', caveat === undefined ? 'This caveat is not in the page legend; see the explainer.' : caveat.gloss);
    span.appendChild(a);
  });
  span.append('.');
  return span;
}

/**
 * The glossary cue for a caveat whose reading has a published definition, or null
 * where it has none. A caveat's gloss states the caveat; the term behind it — what
 * "earliest surviving" or a "mass-update episode" actually means — is a published
 * explainer, so the bullet offers that definition inline and links to its
 * permanent anchor. A caveat with no mapped term renders its gloss alone; a
 * mapping naming a term the registry does not carry renders nothing rather than a
 * popover with no definition in it (the drift guard in
 * src/ci/render/v1-sections.test.ts is what catches the mapping itself).
 * @param {string} caveatId
 * @returns {HTMLElement | null}
 */
export function caveatTermCue(caveatId) {
  const key = CAVEAT_GLOSSARY_TERMS[caveatId];
  if (key === undefined || !Object.hasOwn(V1_COPY.glossary, key)) return null;
  return termCue(key);
}

/**
 * The folded mechanism explainer, built from the manifest's caveat legend, whose
 * words are the copy registry's (V1_COPY.history.caveats says why they are not
 * the engine's). Each caveat's stable id becomes the `<li>` id, so the caveat links can
 * target it, and a caveat whose reading has a published glossary term carries
 * that definition as a cue (see caveatTermCue). `backgroundBullets` carries
 * always-applicable background text that no caveat id covers (e.g. the
 * carried-licence-history sourcing, the unparsed-series note) — copy-registry
 * strings, appended after the caveats in their own plain `<li>`s.
 * @param {string} explainerId
 * @param {string} labelText
 * @param {string} leadText
 * @param {HistoryCaveat[]} caveats
 * @param {string[]} [backgroundBullets]
 * @returns {HTMLElement}
 */
export function explainer(explainerId, labelText, leadText, caveats, backgroundBullets = []) {
  const details = el('details', { class: 'hx-explainer' });
  details.id = explainerId;
  details.appendChild(el('summary', null, labelText));
  const body = el('div', { class: 'b' });
  body.appendChild(el('p', { class: 'note' }, leadText));
  const ul = el('ul');
  for (const c of caveats) {
    const li = el('li');
    li.id = `${explainerId}-${c.id}`;
    li.appendChild(el('b', null, c.label));
    li.append(` – ${c.gloss}`);
    const cue = caveatTermCue(c.id);
    if (cue !== null) {
      li.append(' ');
      li.appendChild(cue);
    }
    ul.appendChild(li);
  }
  for (const text of backgroundBullets) ul.appendChild(el('li', null, text));
  body.appendChild(ul);
  details.appendChild(body);
  return details;
}

/**
 * Make a link to something inside a closed fold open that fold. A link whose
 * target sits in a shut `<details>` otherwise lands on the fold's summary, or
 * nowhere, and the reader is left to guess that the answer is inside. Covers a
 * link followed on the page, a page opened at such an address, and an address
 * changed afterwards (the back button, a typed fragment). Without script it is
 * the browser's own doing: some open the fold themselves, and in the rest the
 * link leads to the fold, which the reader opens.
 * @param {HTMLElement} root  the component root; only targets inside it are opened
 * @returns {void}
 */
export function wireFoldLinks(root) {
  /**
   * @param {string} hash  a fragment, with its leading '#'
   * @returns {HTMLElement | null}  the target, when a fold had to be opened to show it
   */
  const reveal = (hash) => {
    if (hash.length < 2) return null;
    let id;
    try {
      id = decodeURIComponent(hash.slice(1));
    } catch {
      return null;
    }
    const target = root.ownerDocument.getElementById(id);
    if (target === null || !root.contains(target)) return null;
    let opened = false;
    for (let fold = target.closest('details'); fold !== null; fold = fold.parentElement?.closest('details') ?? null) {
      if (!fold.open) opened = true;
      fold.open = true;
    }
    return opened ? target : null;
  };
  root.addEventListener('click', (event) => {
    const a = event.target instanceof Element ? event.target.closest('a[href^="#"]') : null;
    // Opened before the browser follows the link, so it scrolls to the note itself.
    if (a !== null) reveal(a.getAttribute('href') ?? '');
  });
  const view = root.ownerDocument.defaultView;
  if (view === null) return;
  // The browser looked for the target while its fold was shut, so look again -
  // and only then: a target that was in view all along is the browser's to
  // place, a reader's restored scroll position included.
  const follow = () => {
    const shown = reveal(view.location.hash);
    if (shown !== null && typeof shown.scrollIntoView === 'function') shown.scrollIntoView();
  };
  view.addEventListener('hashchange', follow);
  follow();
}

/**
 * The honest no-JS / load-failure note: a calm `.note` line, never a dead
 * control or an empty shell.
 * @param {string} text
 * @returns {HTMLElement}
 */
export function calmNote(text) {
  return el('p', { class: 'note hx-note' }, text);
}
