// @ts-check
// v1 GLOSSARY POPOVERS (issue #921, B1): the one interaction grammar for coined
// vocabulary — a jargon term (or a provenance chip) opens a click-toggled
// popover carrying its definition inline, never a whole-page navigation out of
// the prose.
//
// The popover is a plain <details class="term"> so it works with NO script and
// no popover-API support: the <summary> is the affordance, the .pop is the
// definition, and shell.css shows the definition purely on the [open] state.
// The script here is progressive enhancement only: it makes the popovers behave
// as a well-mannered set (one open at a time, dismissed on outside-click or
// Escape) and keeps a popover inside the viewport (positionPopover). Because the
// definition lives inside the inline term it scrolls WITH the prose and stays
// anchored to its word.
//
// All wording comes from the copy registry (site/v1/copy.js); no term text is
// authored here.

import { V1_COPY } from './copy.js';
import { renderDocument } from './el.js';

/**
 * The render document comes from the el() foundation rather than the global
 * `document`, so a popover built into build-time static HTML and one built in
 * the browser are the same construction. This helper folds into el() under
 * issue #966.
 * @param {string} tag @param {string | null} [cls] @param {string | null} [txt]
 */
const el = (tag, cls, txt) => {
  const node = renderDocument().createElement(tag);
  if (cls) node.className = cls;
  if (txt != null) node.textContent = txt;
  return node;
};

/** @typedef {keyof typeof V1_COPY.glossary} GlossaryKey */

/**
 * The stable page-anchor id for a glossary term (issue #930): a deterministic
 * kebab-case of the registry key, shared by the popover link-out below and the
 * glossary page that renders the full definition — so a popover and its page
 * entry cannot drift to different anchors.
 * @param {GlossaryKey} key
 * @returns {string}
 */
export function glossaryAnchorId(key) {
  return `def-${String(key).replace(/[A-Z]/g, (/** @type {string} */ m) => `-${m.toLowerCase()}`)}`;
}

/**
 * The definition body of a popover: the term name as a label, its plain
 * definition, then a link out to the full definition's permanent anchor on the
 * glossary page (issue #930) — so the popover carries the answer inline AND is
 * never a dead end. Built with textContent throughout (never innerHTML).
 * @param {GlossaryKey} key
 * @returns {HTMLElement}
 */
function buildPop(key) {
  const entry = V1_COPY.glossary[key];
  const pop = el('div', 'pop');
  pop.setAttribute('role', 'tooltip');
  pop.appendChild(el('span', 'pl', entry.term));
  pop.append(entry.def);
  const more = el('a', 'pop-more', V1_COPY.glossaryPage.popMore);
  more.setAttribute('href', `glossary.html#${glossaryAnchorId(key)}`);
  more.setAttribute('aria-label', `${V1_COPY.glossaryPage.popMore} of ${entry.term}, on the glossary page`);
  pop.appendChild(more);
  return pop;
}

/**
 * An inline coined term rendered as a popover: the word carries a dashed
 * underline and opens its definition on click. `label` overrides the visible
 * word (e.g. a plural or a mid-sentence casing) while the definition stays keyed
 * to the registry entry.
 * @param {GlossaryKey} key
 * @param {string} [label]
 * @returns {HTMLDetailsElement}
 */
export function inlineTerm(key, label) {
  const entry = V1_COPY.glossary[key];
  const details = /** @type {HTMLDetailsElement} */ (el('details', 'term'));
  const summary = el('summary', null, label ?? entry.term);
  summary.setAttribute('aria-label', `${label ?? entry.term} – glossary definition`);
  details.appendChild(summary);
  details.appendChild(buildPop(key));
  return details;
}

/**
 * A standalone "?" cue popover, for where the term is already written out in the
 * surrounding prose (e.g. the dial's track labels carry their one-line gloss
 * verbatim) and only a click-through to the fuller definition is wanted. Keeps
 * the prose text intact and appends the cue after it.
 * @param {GlossaryKey} key
 * @returns {HTMLDetailsElement}
 */
export function termCue(key) {
  const entry = V1_COPY.glossary[key];
  const details = /** @type {HTMLDetailsElement} */ (el('details', 'term cue'));
  const summary = el('summary', null, '?');
  summary.setAttribute('aria-label', `${entry.term} – glossary definition`);
  details.appendChild(summary);
  details.appendChild(buildPop(key));
  return details;
}

/**
 * A provenance/derivation chip (the small monospace `.tb` marker) rendered as a
 * popover: the chip stays visible and keeps its exact label text (so the marker
 * still reads "derived"/"inferred"/"context"), and clicking it opens the
 * definition of what that mechanism means. This is the deferred glossary
 * popover the chip's styling comment always pointed at (issue #921, B1).
 * @param {'derived' | 'inferred' | 'context'} kind
 * @returns {HTMLDetailsElement}
 */
export function provenanceChip(kind) {
  const details = /** @type {HTMLDetailsElement} */ (el('details', 'term prov-term'));
  const summary = el('summary', 'prov-summary');
  summary.setAttribute('aria-label', `${kind} – glossary definition`);
  summary.appendChild(el('span', 'tb', kind));
  details.appendChild(summary);
  details.appendChild(buildPop(kind));
  return details;
}

// The space an open popover keeps from each side of the viewport.
const VIEWPORT_GAP_PX = 8;

/**
 * Keep an open popover inside the viewport: slide it back by however far it
 * spills past the right edge, but never so far that its start leaves the left
 * one. Hanging it from the term's right edge instead is not enough: a popover
 * nearly as wide as a phone then spills off the left, where it cannot be
 * scrolled to. No-op where layout metrics are unavailable (jsdom reports none),
 * so it never throws.
 * @param {HTMLDetailsElement} term
 */
function positionPopover(term) {
  const pop = term.querySelector('.pop');
  if (!(pop instanceof HTMLElement)) return;
  pop.style.marginLeft = '';
  const vw = term.ownerDocument.documentElement.clientWidth;
  if (vw === 0) return;
  const { left, right } = pop.getBoundingClientRect();
  const back = Math.max(right - (vw - VIEWPORT_GAP_PX), 0);
  const shift = Math.max(-back, VIEWPORT_GAP_PX - left);
  if (shift === 0) return;
  pop.style.marginLeft = `${shift}px`;
  // WebKit goes on counting where the popover first opened as page content, so
  // the page stays scrollable sideways into nothing until the popover is laid
  // out afresh (measured in Playwright WebKit 26.5: 195px at 768 wide).
  pop.style.display = 'none';
  pop.getBoundingClientRect();
  pop.style.display = '';
}

/**
 * Wire the glossary popovers of the document `root` belongs to into a
 * well-mannered set: one open at a time, dismissed on an outside click or
 * Escape, and positioned inside the viewport. Every listener is the document's,
 * so a popover built after this ran (the timeline rebuilds its citations at each
 * scrub) is covered too, and wiring a document twice changes nothing.
 * @param {HTMLElement | Document} root
 */
export function wireTermPopovers(root) {
  const doc = root instanceof Document ? root : (root.ownerDocument ?? document);
  /** @returns {HTMLDetailsElement[]} */
  const openTerms = () => [...doc.querySelectorAll('details.term[open]')].filter((t) => t instanceof HTMLDetailsElement);
  if (doc instanceof Document && doc.documentElement.dataset.termPopoversWired !== '1') {
    doc.documentElement.dataset.termPopoversWired = '1';
    // Captured, because a toggle event does not bubble.
    doc.addEventListener('toggle', (event) => {
      const term = event.target;
      if (!(term instanceof HTMLDetailsElement) || !term.open || !term.classList.contains('term')) return;
      for (const other of openTerms()) if (other !== term) other.open = false;
      positionPopover(term);
    }, true);
    // A position worked out for one width is wrong at another: turning a phone
    // with a definition open left it off the left of the screen.
    doc.defaultView?.addEventListener('resize', () => { for (const term of openTerms()) positionPopover(term); });
    doc.addEventListener('click', (event) => {
      const target = event.target;
      for (const term of openTerms()) {
        if (target instanceof Node && term.contains(target)) continue;
        term.open = false;
      }
    });
    doc.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      for (const term of openTerms()) {
        // Closing hides the definition; if focus was inside it (on its "full
        // definition" link), the browser drops focus to the body and the next
        // Tab restarts from the top of the page. Hand focus back to the term's
        // own trigger first, so the reader stays where they were.
        const active = doc.activeElement;
        const summary = term.querySelector('summary');
        if (active !== null && term.contains(active) && active !== summary && summary instanceof HTMLElement) summary.focus();
        term.open = false;
      }
    });
  }
}
