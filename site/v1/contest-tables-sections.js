// @ts-check
// v1 CONTEST CALLSIGN TABLES PAGE: every held copy of the RSGB Contest
// Committee's table of special contest callsigns, each with the page it was
// read from where that can still be seen, and a CSV of what was read. Rendered
// once, at deploy, by src/ci/build-v1-contest-tables.ts, which also writes the
// CSV files; nothing here runs in the browser.

import { V1_COPY } from './copy.js';
import { dayInWords } from './day-in-words.js';
import { el } from './el.js';
import { sizeInWords } from './file-sections.js';
import { table } from './files-sections.js';

/**
 * @typedef {object} TableFile
 * @property {string} href
 * @property {number} bytes
 */
/**
 * @typedef {object} ContestTable
 * @property {string} day              the day the table says it was updated
 * @property {boolean} fetched         the day is instead the one we fetched it
 * @property {boolean} heldOnly        it lists only held callsigns, and the day is the one it was saved
 * @property {string | null} original  the archived page with this table; null where none is known
 * @property {TableFile} file
 */
/**
 * @typedef {object} ContestTablesModel
 * @property {ContestTable[]} tables   newest first
 * @property {TableFile} all           every table in one file
 */

/** @param {string} template @param {Record<string, string>} values */
function fill(template, values) {
  return template.replace(/\{(\w+)\}/g, (/** @type {string} */ whole, /** @type {string} */ key) => values[key] ?? whole);
}

/** @param {string} href @param {string} label @param {string} [name] what a screen reader calls it, starting with the label */
const link = (href, label, name) => el('a', { href, 'aria-label': name }, label);

/** @param {ContestTable} t */
function row(t) {
  const copy = V1_COPY.contestTablesPage;
  const date = dayInWords(t.day);
  const whose = t.fetched ? copy.fetchedDay : t.heldOnly ? copy.heldOnlyDay : null;
  return [
    whose === null ? date : el('span', null, `${date} `, el('span', { class: 'whose-day' }, whose)),
    t.original === null ? copy.noOriginal : link(t.original, copy.original, fill(copy.named, { label: copy.original, date })),
    link(t.file.href, copy.csv, fill(copy.named, { label: copy.csv, date })),
  ];
}

/** @param {string} heading @param {...(string | HTMLElement)} body */
function sideSection(heading, ...body) {
  return el('section', null, el('h2', null, heading), el('p', null, ...body));
}

/**
 * The page's content below the site header.
 * @param {ContestTablesModel} model
 * @returns {HTMLElement}
 */
export function renderStatic(model) {
  const copy = V1_COPY.contestTablesPage;
  const page = el('div', { class: 'file-page' });
  page.appendChild(el('header', { class: 'head' },
    el('p', { class: 'crumbs' }, link('files.html', V1_COPY.filesPage.title), ' / ', copy.crumb),
    el('h1', null, copy.title)));

  const body = el('div', { class: 'files-page' });
  const lists = el('div', { class: 'files-lists' });
  const { tables } = model;
  lists.appendChild(el('p', { class: 'files-count' }, fill(copy.count, {
    count: String(tables.length),
    first: dayInWords(tables[tables.length - 1].day),
    last: dayInWords(tables[0].day),
  })));
  lists.appendChild(el('ul', { class: 'file-get' }, el('li', null, link(model.all.href, fill(copy.all, { size: sizeInWords(model.all.bytes) })))));
  lists.appendChild(el('section', { class: 'files-list' }, table([copy.updated, copy.originalColumn, copy.fileColumn], tables.map(row))));
  body.appendChild(lists);

  const side = el('aside', { class: 'files-side' });
  side.appendChild(sideSection(copy.sourceLabel, copy.sourceLead, link(V1_COPY.callsign.contestDates.sourceHref, copy.sourceLink), copy.sourceRest));
  side.appendChild(sideSection(copy.readingLabel, copy.reading));
  side.appendChild(sideSection(copy.heldOnlyLabel, copy.heldOnly));
  body.appendChild(side);
  page.appendChild(body);
  return page;
}
