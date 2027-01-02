// @ts-check
// v1 LISTS OF FILES: Ofcom's open data, and its responses to Freedom of
// Information requests, each on a page of its own. Both are rendered once, at
// deploy, by src/ci/build-v1-file-lists.ts. Nothing here runs in the browser:
// a list is the same for every reader, so there is no second render to keep in
// step with the first.
//
// A row leads to its release's own page (file-sections.js says where that is).
// The dataset list's own links lead to the previous site.

import { V1_COPY } from './copy.js';
import { el } from './el.js';
import { filePageName, sizeInWords } from './file-sections.js';
import { fill, inFigures, link, sideSection } from './page-parts.js';

/** @typedef {import('./file-sections.js').OriginalFile} OriginalFile */
/**
 * One of Ofcom's published lists.
 * @typedef {object} PublishedFile
 * @property {string} entry           the release's name in the archive
 * @property {string | null} date     the release's date as it carries it; null where it has none
 * @property {number} records         every record in the file
 * @property {boolean} latest         the newest whole list held
 * @property {string | null} note     how the list is known to be incomplete, in words
 * @property {OriginalFile[]} files
 */
/**
 * @typedef {object} OpenDataModel
 * @property {number | null} firstYear
 * @property {number | null} lastYear
 * @property {PublishedFile[]} published    newest first
 */
/**
 * One response, however many files came with it.
 * @typedef {object} FoiResponse
 * @property {string} entry
 * @property {string | null} page     its own page, where it has one
 * @property {string | null} date
 * @property {string} title
 * @property {string | null} note     what there is to say of it, in sentences
 * @property {(({ kind: 'file' } & OriginalFile) | { kind: 'request', href: string })[]} files
 */
/**
 * @typedef {object} FoiModel
 * @property {number} responses
 * @property {number} lookedUp        how many of them the look-up uses
 * @property {number | null} firstYear
 * @property {number | null} lastYear
 * @property {{ id: 'with-status' | 'without-status' | 'forbidden-suffixes' | 'counts' | 'other-replies', responses: FoiResponse[] }[]} groups
 */

const OFCOM_RESPONSES = 'https://www.ofcom.org.uk/about-ofcom/freedom-of-information/foi-responses';

/** @param {string[]} labels @param {(string | HTMLElement)[][]} rows */
export function table(labels, rows) {
  const t = el('table', { class: 'files-table' });
  const head = el('tr');
  for (const label of labels) {
    const th = el('th', null, label);
    th.setAttribute('scope', 'col');
    head.appendChild(th);
  }
  t.appendChild(el('thead', null, head));
  const body = el('tbody');
  for (const cells of rows) {
    const tr = el('tr');
    for (const cell of cells) tr.appendChild(el('td', null, cell));
    body.appendChild(tr);
  }
  t.appendChild(body);
  return t;
}

/**
 * A link to one file, which shows its kind and its size. Many rows show the
 * same, so its full name also says what it is a file of.
 * @param {string} href @param {string} label @param {string} of
 */
function fileLink(href, label, of) {
  const a = link(href, label);
  a.setAttribute('aria-label', `${label}: ${of}`);
  return a;
}

/** @param {OriginalFile} file @param {string} of */
function originalLink({ format, bytes, href, from }, of) {
  const copy = V1_COPY.filesPage;
  return fileLink(href, fill(from === undefined ? copy.file : copy.callsignsOnly, { format, size: sizeInWords(bytes) }), of);
}

/** @param {HTMLElement[]} links */
const inLines = (links) => (links.length === 1 ? links[0] : el('span', null, ...links.flatMap((a, i) => (i === 0 ? [a] : [el('br'), a]))));

/** @param {string} id @param {string | null} heading @param {HTMLElement} rows */
const listSection = (id, heading, rows) => el('section', { class: 'files-list file-list', id }, heading === null ? null : el('h2', null, heading), rows);

/** @param {HTMLElement} lists @param {...HTMLElement} side */
const withSide = (lists, ...side) => el('div', { class: 'files-page' }, lists, el('aside', { class: 'files-side' }, ...side));

const howToGet = () => sideSection(V1_COPY.filesPage.usingLabel, link('how-to-get-the-raw-data.html', V1_COPY.filesPage.howToGet));

/**
 * Ofcom's open data: every list it has published there, below the heading.
 * @param {OpenDataModel} model
 * @returns {HTMLElement}
 */
export function renderStatic(model) {
  const copy = V1_COPY.filesPage;
  const count = { count: inFigures(model.published.length), first: model.firstYear ?? '', last: model.lastYear ?? '' };
  const rows = model.published.map((file) => {
    const date = file.date ?? copy.noDate;
    return [
      link(filePageName('open-data', file.entry), `${date}${file.latest ? copy.latest : ''}`),
      inFigures(file.records),
      file.note ?? '',
      inLines(file.files.map((original) => originalLink(original, date))),
    ];
  });
  const lists = el('div', { class: 'files-lists' },
    el('p', { class: 'files-count' }, model.firstYear === null ? copy.none : fill(copy.count, count)),
    listSection('published', null, table([copy.release, copy.callsigns, copy.notes, copy.getFile], rows)));
  const others = sideSection(copy.othersLabel, copy.others, link('ofcom-foi-responses.html', V1_COPY.foiPage.title), '.');
  others.setAttribute('id', 'on-request');
  return withSide(lists, sideSection(copy.sourceLabel, copy.source), others, howToGet());
}

/**
 * Ofcom's responses to Freedom of Information requests, under what each gives.
 * @param {FoiModel} model
 * @returns {HTMLElement}
 */
export function renderFoiResponses(model) {
  const copy = V1_COPY.foiPage;
  const files = V1_COPY.filesPage;
  const lists = el('div', { class: 'files-lists' },
    el('p', { class: 'files-count' }, fill(copy.count, { count: inFigures(model.responses), first: model.firstYear ?? '', last: model.lastYear ?? '', used: inFigures(model.lookedUp) })));
  for (const { id, responses } of model.groups) {
    const rows = responses.map(({ page, date, title, note, files: offered }) => {
      const shown = date ?? files.noDate;
      const of = `${title}, ${shown}`;
      return [
        page === null ? shown : link(page, shown),
        // Few have a note, so it goes under the title and not in a column.
        note === null ? title : el('span', null, title, ' ', el('span', { class: 'files-note' }, note)),
        inLines(offered.map((file) => (file.kind === 'request' ? fileLink(file.href, copy.request, of) : originalLink(file, of)))),
      ];
    });
    const section = listSection(id, copy.groups[id], table([copy.date, copy.released, copy.links], rows));
    if (id === 'forbidden-suffixes') section.appendChild(el('p', { class: 'note' }, copy.suffixes, link('withheld-suffixes.html', copy.suffixesLink), '.'));
    lists.appendChild(section);
  }
  return withSide(lists, sideSection(files.sourceLabel, copy.source, link(OFCOM_RESPONSES, copy.sourceLink), '.'), sideSection(copy.datesLabel, copy.dates), howToGet());
}
