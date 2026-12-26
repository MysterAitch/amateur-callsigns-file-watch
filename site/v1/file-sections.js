// @ts-check
// v1 RELEASE PAGE: one page for each release held - one of Ofcom's published
// lists, or one release made on request. Each is rendered once, at deploy, by
// src/ci/build-v1-file-pages.ts, which stamps what renderStatic returns into a
// copy of file.html. Nothing here runs in the browser.
//
// WHERE A RELEASE'S PAGE LIVES is decided here and nowhere else: filePageName.
// The dataset list carries links of its own, and they lead to the previous
// site, so nothing on this site may follow them.

import { V1_COPY } from './copy.js';
import { el } from './el.js';
import { neutraliseDisallowedScheme } from './safe-url.js';

/**
 * A file as its publisher made it, held byte for byte.
 * @typedef {object} OriginalFile
 * @property {string} name
 * @property {string} format   the file extension, in capitals
 * @property {number} bytes
 * @property {string} href     where the held bytes can be fetched
 */
/**
 * A neighbouring release of the same kind.
 * @typedef {{ page: string, label: string }} Neighbour
 */
/**
 * @typedef {object} FilePageModel
 * @property {'published' | 'onRequest'} kind
 * @property {string} heading          a published list is named by its date; a release on request by its title
 * @property {string | null} date
 * @property {number | null} records   every record in a published list; null for a release on request
 * @property {boolean} latest          the newest whole list held
 * @property {'partial' | 'omits' | null} note
 * @property {number} files            files listed on this site from the release
 * @property {OriginalFile[]} originals
 * @property {Neighbour | null} previous   the release before this one, of the same kind
 * @property {Neighbour | null} next
 */

// A release's name becomes part of a page's file name, so it must already be
// one: lower-case letters, digits, and hyphens. Anything else is refused, not
// rewritten, because two releases rewritten to one name would share a page.
const PLAIN_NAME = /^[a-z0-9]+(?:-+[a-z0-9]+)*$/;

/**
 * The page of one release, as a file name at the site root.
 * @param {string} lane   'open-data' or 'foi'
 * @param {string} entry  the release's name in the archive
 * @returns {string}
 */
export function filePageName(lane, entry) {
  if (!PLAIN_NAME.test(lane) || !PLAIN_NAME.test(entry)) {
    throw new Error(`filePageName: "${lane}" / "${entry}" would not make a plain file name - a release's page is named after it, unchanged`);
  }
  return `file-${lane}-${entry}.html`;
}

/** @param {string} template @param {Record<string, string | number>} values */
function fill(template, values) {
  return template.replace(/\{(\w+)\}/g, (/** @type {string} */ whole, /** @type {string} */ key) => {
    const value = values[key];
    return value === undefined ? whole : String(value);
  });
}

const number = (/** @type {number} */ n) => n.toLocaleString('en-GB');

/**
 * A size a person can weigh: bytes below a thousand, then whole kilobytes,
 * then megabytes to one decimal place.
 * @param {number} bytes
 * @returns {string}
 */
export function sizeInWords(bytes) {
  const copy = V1_COPY.filePage;
  if (bytes < 1000) return fill(copy.sizeBytes, { n: number(bytes) });
  if (bytes < 1_000_000) return fill(copy.sizeKilobytes, { n: number(Math.round(bytes / 1000)) });
  return fill(copy.sizeMegabytes, { n: (bytes / 1_000_000).toFixed(1) });
}

/** @param {string} href @param {string} label */
function anchor(href, label) {
  const a = el('a', null, label);
  a.setAttribute('href', neutraliseDisallowedScheme(href));
  return a;
}

/** @param {FilePageModel} model */
function summaryLine(model) {
  const copy = V1_COPY.filePage;
  const files = V1_COPY.filesPage;
  if (model.kind === 'published') {
    let line = fill(copy.callsigns, { count: number(model.records ?? 0) });
    if (model.latest) line += ` ${copy.latest}`;
    if (model.note === 'partial') line += ` ${files.notePartial}`;
    if (model.note === 'omits') line += ` ${files.noteOmits}`;
    return line;
  }
  const dated = model.date === null ? copy.releasedUndated : fill(copy.released, { date: model.date });
  return `${dated} ${model.files === 1 ? copy.filesOne : fill(copy.filesMany, { count: number(model.files) })}`;
}

/**
 * The title of a release's page, for the browser tab.
 * @param {FilePageModel} model
 * @returns {string}
 */
export function pageTitle(model) {
  return fill(V1_COPY.filePage.title, { heading: model.heading });
}

/**
 * Everything on a release's page below the site header.
 * @param {FilePageModel} model
 * @returns {HTMLElement}
 */
export function renderStatic(model) {
  const copy = V1_COPY.filePage;
  const files = V1_COPY.filesPage;
  const page = el('div', { class: 'file-page' });

  const head = el('header', { class: 'head' });
  const crumbs = el('p', { class: 'crumbs' });
  crumbs.appendChild(anchor('files.html', files.title));
  crumbs.append(' / ');
  crumbs.appendChild(model.kind === 'published'
    ? anchor('files.html#published', files.publishedLabel)
    : anchor('files.html#on-request', files.onRequestLabel));
  head.appendChild(crumbs);
  head.appendChild(el('h1', null, model.heading));
  page.appendChild(head);

  page.appendChild(el('p', { class: 'file-summary' }, summaryLine(model)));

  const get = el('ul', { class: 'file-get' });
  for (const original of model.originals) {
    const values = { name: original.name, format: original.format, size: sizeInWords(original.bytes) };
    const li = el('li');
    li.appendChild(anchor(original.href, fill(model.originals.length === 1 ? copy.getOne : copy.getNamed, values)));
    get.appendChild(li);
  }
  page.appendChild(get);
  page.appendChild(el('p', { class: 'note file-held' }, copy.held));

  if (model.previous !== null || model.next !== null) {
    const step = el('p', { class: 'file-step' });
    if (model.previous !== null) step.appendChild(anchor(model.previous.page, fill(copy.previous, { label: model.previous.label })));
    if (model.previous !== null && model.next !== null) step.append(' ');
    if (model.next !== null) step.appendChild(anchor(model.next.page, fill(copy.next, { label: model.next.label })));
    page.appendChild(step);
  }

  return page;
}
