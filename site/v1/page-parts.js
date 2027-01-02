// @ts-check
// THE SMALL PIECES every page is put together from, each written once. A test
// refuses a second copy (page-parts.test.ts).
//
// Nothing here needs the wording, the data, or another page's sections, so a
// page can use these without loading any of them.

import { el } from './el.js';

/**
 * Put values into a sentence's {blanks}. The sentence is read once, so a
 * value that itself holds a {blank} is shown as it was given. A blank with no
 * value stays in sight, where a gap in the sentence would be missed.
 * @param {string} template
 * @param {Readonly<Record<string, string | number | undefined>>} values
 * @returns {string}
 */
export function fill(template, values) {
  return template.replace(/\{(\w+)\}/g, (/** @type {string} */ blank, /** @type {string} */ name) => {
    const value = Object.hasOwn(values, name) ? values[name] : undefined;
    return value === undefined ? blank : String(value);
  });
}

/** @param {number} n @returns {string} the number with a comma between thousands */
export const inFigures = (n) => n.toLocaleString('en-GB');

/**
 * A link. The destination goes to el() with the element, never onto the
 * element afterwards: el() puts what it is handed through the scheme
 * allowlist, and nothing guards a setAttribute on the node it returns.
 * @param {string} href
 * @param {string} label
 * @param {string | null} [cls]   an empty or absent class leaves no attribute
 * @param {string} [name]         what a screen reader calls it, starting with the label
 * @returns {HTMLElement}
 */
export const link = (href, label, cls, name) => el('a', { class: cls || null, href, 'aria-label': name }, label);

/**
 * A sentence with one phrase of it made a link, for a sentence that names its
 * source. Refuses a phrase that is not there exactly once, so that rewording
 * the sentence cannot quietly drop the link.
 * @param {string} sentence
 * @param {string} phrase
 * @param {string} href
 * @returns {Array<string | HTMLElement>}  what to put in the paragraph, in order
 */
export function withLink(sentence, phrase, href) {
  const parts = sentence.split(phrase);
  const [before, after] = parts;
  if (phrase === '' || parts.length !== 2 || before === undefined || after === undefined) {
    throw new Error(`the sentence to link should have "${phrase}" in it once: ${sentence}`);
  }
  return [before, link(href, phrase), after];
}

/** @param {string} series @returns {string} the id of its row on the page of callsign series */
export const seriesAnchor = (series) => `series-${series}`;

/**
 * A series as Ofcom's guidance writes it. Those starting with 2 always have a
 * regional letter, whose place the # marks.
 * @param {string} series @returns {string}
 */
export const seriesName = (series) => series.replace(/^2(?=\d$)/, '2#');

/** @param {string} series  as our table of prefixes has it (M7, 20) @returns {string} */
export const seriesHref = (series) => `callsign-series.html#${encodeURIComponent(seriesAnchor(series))}`;

/** @param {string} callsign @returns {string} the address of what the site says about it */
export const callsignHref = (callsign) => `callsign.html?c=${encodeURIComponent(callsign)}`;

/**
 * A callsign as a link to its page, which says so where no file has it. One
 * made up or quoted to explain something stays as plain text.
 * @param {string} callsign
 * @returns {HTMLElement}
 */
export const callsignLink = (callsign) => link(callsignHref(callsign), callsign, 'cs');

/**
 * One step of the way down to a page: a page above it, or, with no address,
 * where the reader is.
 * @typedef {{ label: string, href?: string }} Crumb
 */

/**
 * Items as a list in a sentence: "a", "a and b", or "a, b, and c".
 * @param {string[]} items
 * @returns {string}
 */
export const inAList = (items) => (items.length < 3 ? items.join(' and ') : `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`);

/**
 * The way down to a page from the front page, as a trail of links.
 * @param {Crumb[]} trail
 * @returns {HTMLElement}
 */
export function renderBreadcrumb(trail) {
  return el('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' },
    ...trail.flatMap((step, i) => {
      const shown = step.href === undefined ? el('b', null, step.label) : link(step.href, step.label);
      return i === 0 ? [shown] : [el('span', { class: 'arw' }, '→'), shown];
    }));
}

/**
 * The top of a page: its title, and above it the way down to it where the menu
 * does not already mark the page.
 * @param {string} title
 * @param {Crumb[]} [trail]
 * @returns {HTMLElement}
 */
export function pageHead(title, trail = []) {
  return el('header', { class: 'head' }, trail.length === 0 ? null : renderBreadcrumb(trail), el('h1', null, title));
}

/**
 * One part of a page's side column.
 * @param {string} heading
 * @param {...(string | HTMLElement)} body
 * @returns {HTMLElement}
 */
export function sideSection(heading, ...body) {
  return el('section', null, el('h2', null, heading), el('p', null, ...body));
}

/**
 * A lane's name for comparing. The event data writes 'opendata' where the
 * list of files held writes 'open-data'.
 * @param {string} lane
 * @returns {string}
 */
export const withoutHyphens = (lane) => lane.replace(/-/g, '');
