// @ts-check
// v1 RELEASE PAGE: one page for each release held - one of Ofcom's published
// lists, or one release made on request. Each is rendered once, at deploy, by
// src/ci/build-v1-file-pages.ts, which stamps what renderStatic returns into a
// copy of file.html. Nothing here runs in the browser.
//
// Where a release's page lives is decided in file-page-name.js, and passed on
// from here for the build that writes the pages.

import { V1_COPY } from './copy.js';
import { dayInWords } from './day-in-words.js';
import { el } from './el.js';
import { filePageName } from './file-page-name.js';
import { fill, inAList, inFigures, link, pageHead } from './page-parts.js';

/**
 * A file as its publisher made it, held byte for byte.
 * @typedef {object} OriginalFile
 * @property {string} name
 * @property {string} format   the file extension, in capitals
 * @property {number} bytes
 * @property {string} href     where the held bytes can be fetched
 * @property {{ format: string, bytes: number, reason: string }} [from]  where this is our list of the callsigns in a file we do not keep: that file, and why
 */
/**
 * A neighbouring release of the same kind.
 * @typedef {{ page: string, label: string }} Neighbour
 */
/**
 * Another place that has the release, or the request it answered.
 * @typedef {object} Elsewhere
 * @property {'request' | 'letter' | 'responses' | 'nationalArchives' | 'nationalArchivesPage' | 'internetArchive' | 'ofcom'} place
 * @property {string} href
 * @property {string | null} file   which file, where the release has more than one
 */
/**
 * @typedef {object} FilePageModel
 * @property {'published' | 'onRequest'} kind
 * @property {string} heading          a published list is named by its date; a release on request by its title
 * @property {string | null} date
 * @property {number | null} records   every record in a published list; null for a release on request
 * @property {boolean} latest          the newest whole list held
 * @property {string | null} note      how the list is known to be incomplete, in words
 * @property {(string | null)[]} datasets  the datasets this site made from the release, each with the sheet it was, where it was one
 * @property {OriginalFile[]} originals
 * @property {Elsewhere[]} elsewhere
 * @property {string | null} letterNote  what to know before taking Ofcom's letter to be about this file
 * @property {Neighbour | null} previous   the release before this one, of the same kind
 * @property {Neighbour | null} next
 */

export { filePageName };

/**
 * A size a person can weigh: bytes below a thousand, then whole kilobytes,
 * then megabytes to one decimal place.
 * @param {number} bytes
 * @returns {string}
 */
export function sizeInWords(bytes) {
  const copy = V1_COPY.filePage;
  if (bytes < 1000) return fill(copy.sizeBytes, { n: inFigures(bytes) });
  if (bytes < 1_000_000) return fill(copy.sizeKilobytes, { n: inFigures(Math.round(bytes / 1000)) });
  return fill(copy.sizeMegabytes, { n: (bytes / 1_000_000).toFixed(1) });
}

/**
 * How the files a release came as became the datasets listed here. Nothing
 * where one file is one dataset.
 * @param {FilePageModel} model
 * @returns {string}
 */
function splitLine({ datasets, originals }) {
  const copy = V1_COPY.filePage;
  const values = { files: inFigures(originals.length), datasets: inFigures(datasets.length) };
  if (datasets.length === 1) return '';
  if (originals.length > 1) return ` ${fill(originals.length === datasets.length ? copy.oneEach : copy.splitFiles, values)}`;
  const named = datasets.every((name) => name !== null) && new Set(datasets).size === datasets.length;
  const names = named ? fill(copy.datasetNames, { names: inAList(/** @type {string[]} */ (datasets)) }) : '';
  const [{ format }] = originals;
  return ` ${fill(/^XLS[XMB]?$/.test(format) ? copy.splitWorkbook : copy.splitFile, { ...values, format, names })}`;
}

/** @param {FilePageModel} model */
function summaryLine(model) {
  const copy = V1_COPY.filePage;
  const note = model.note === null ? '' : ` ${model.note}`;
  if (model.kind === 'published') {
    return `${fill(copy.callsigns, { count: inFigures(model.records ?? 0) })}${model.latest ? ` ${copy.latest}` : ''}${note}`;
  }
  const dated = model.date === null ? copy.releasedUndated : fill(copy.released, { date: dayInWords(model.date) });
  return `${dated}${splitLine(model)}${note}`;
}

/**
 * The title of a release's page, for the browser tab and for a list of search
 * results. Ofcom gave several releases one title, so a title more than one has
 * is told apart by its date.
 * @param {FilePageModel} model
 * @param {boolean} shared   whether another release made on request has this title
 * @returns {string}
 */
export function pageTitle(model, shared) {
  const copy = V1_COPY.filePage;
  const date = model.date === null ? null : dayInWords(model.date);
  const named = date === null ? model.heading
    : model.kind === 'published' ? fill(copy.publishedTitle, { date })
      : shared ? fill(copy.datedTitle, { heading: model.heading, date })
        : model.heading;
  return fill(copy.title, { heading: named });
}

/**
 * What a list of search results says under the title.
 * @param {FilePageModel} model
 * @returns {string}
 */
export function pageDescription(model) {
  const copy = V1_COPY.filePage;
  if (model.kind === 'onRequest' || model.date === null) return fill(copy.onRequestDescription, { heading: model.heading, summary: summaryLine(model) });
  const note = model.note === null ? '' : ` ${model.note}`;
  return `${fill(copy.publishedDescription, { date: dayInWords(model.date), count: inFigures(model.records ?? 0) })}${note}`;
}

/**
 * Everything on a release's page below the site header.
 * @param {FilePageModel} model
 * @returns {HTMLElement}
 */
export function renderStatic(model) {
  const copy = V1_COPY.filePage;
  const page = el('div', { class: 'file-page' });

  page.appendChild(pageHead(model.heading, [
    { label: V1_COPY.journeys.home, href: 'index.html' },
    model.kind === 'published'
      ? { label: V1_COPY.filesPage.title, href: 'ofcom-open-data.html' }
      : { label: V1_COPY.foiPage.title, href: 'ofcom-foi-responses.html' },
  ]));

  page.appendChild(el('p', { class: 'file-summary' }, summaryLine(model)));

  const get = el('ul', { class: 'file-get' });
  for (const original of model.originals) {
    const values = { name: original.name, format: original.format, size: sizeInWords(original.bytes) };
    const li = el('li');
    li.appendChild(link(original.href, fill(original.from !== undefined ? copy.getCallsigns : model.originals.length === 1 ? copy.getOne : copy.getNamed, values)));
    get.appendChild(li);
  }
  page.appendChild(get);
  const notKept = model.originals.flatMap(({ from }) => (from === undefined ? [] : [from]));
  for (const { format, bytes, reason } of notKept) page.appendChild(el('p', { class: 'note file-held' }, fill(copy.notKept, { format, size: sizeInWords(bytes), reason })));
  if (notKept.length < model.originals.length || notKept.length === 0) page.appendChild(el('p', { class: 'note file-held' }, copy.held));

  if (model.elsewhere.length > 0) {
    const places = el('ul');
    for (const { place, href, file } of model.elsewhere) {
      const label = copy.elsewhere[place];
      places.appendChild(el('li', null, link(href, file === null ? label : fill(copy.elsewhereOf, { copy: label, name: file }))));
    }
    page.appendChild(el('div', { class: 'file-elsewhere' }, el('h2', null, copy.elsewhereHeading), places,
      model.letterNote === null ? null : el('p', { class: 'note' }, model.letterNote)));
  }

  if (model.previous !== null || model.next !== null) {
    const step = el('p', { class: 'file-step' });
    if (model.previous !== null) step.appendChild(link(model.previous.page, fill(copy.previous, { label: model.previous.label })));
    if (model.previous !== null && model.next !== null) step.append(' ');
    if (model.next !== null) step.appendChild(link(model.next.page, fill(copy.next, { label: model.next.label })));
    page.appendChild(step);
  }

  return page;
}
