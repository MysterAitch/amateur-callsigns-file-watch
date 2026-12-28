// @ts-check
// v1 WITHHELD SUFFIXES PAGE: the suffixes Ofcom withholds from new callsigns,
// the lists they come from, and a CSV of them all. Rendered once, at deploy, by
// src/ci/build-v1-withheld-suffixes.ts, which also writes the CSV; nothing here
// runs in the browser.

import { V1_COPY } from './copy.js';
import { dayInWords } from './day-in-words.js';
import { el } from './el.js';
import { sizeInWords } from './file-sections.js';
import { table } from './files-sections.js';

/**
 * @typedef {object} WithheldList
 * @property {string} date         a day, or a month where the release gives no day
 * @property {number} count        suffixes in it, each counted once
 * @property {boolean} earliest    there is no list before it to compare it with
 * @property {string[]} added      in it and not in the list before
 * @property {string[]} removed    in the list before and not in it
 * @property {string | null} page  the release's page on this site, where it has one
 * @property {string} archive      where the release's files are kept
 */
/**
 * @typedef {object} WithheldModel
 * @property {number} count
 * @property {WithheldList[]} lists   newest first
 * @property {{ href: string, bytes: number }} file
 * @property {string[]} qCodes
 * @property {string[]} signals
 * @property {string[]} abbreviations
 * @property {string[]} others        those no source gives a reason for
 */

// Q and any two letters after it.
const EVERY_Q_CODE = 26 * 26;

/** @param {string} template @param {Record<string, string>} values */
function fill(template, values) {
  return template.replace(/\{(\w+)\}/g, (/** @type {string} */ whole, /** @type {string} */ key) => values[key] ?? whole);
}

const number = (/** @type {number} */ n) => n.toLocaleString('en-GB');

/** @param {string} href @param {string} label */
const link = (href, label) => el('a', { href }, label);

/** @param {WithheldList} l */
function changes(l) {
  const copy = V1_COPY.withheldPage;
  if (l.earliest) return copy.earliest;
  const said = [];
  if (l.added.length > 0) said.push(fill(copy.added, { suffixes: l.added.join(', ') }));
  if (l.removed.length > 0) said.push(fill(copy.removed, { suffixes: l.removed.join(', ') }));
  return said.length === 0 ? copy.noChange : said.join(' ');
}

/** @param {WithheldList} l */
function row(l) {
  const date = dayInWords(l.date);
  // Where the link leads off this site, that is said beneath it.
  const cell = l.page !== null ? link(l.page, date) : el('span', null, link(l.archive, date), ' ', el('span', { class: 'whose-day' }, V1_COPY.withheldPage.onGitHub));
  return [cell, number(l.count), changes(l)];
}

/** @param {string} heading @param {(string | HTMLElement)[]} body */
function kind(heading, ...body) {
  return el('section', { class: 'suffix-kind' }, el('h3', null, heading), ...body);
}

/** @param {string[]} suffixes */
const run = (suffixes) => el('p', { class: 'suffix-run' }, suffixes.join(' '));

// One line for each first letter, so a suffix can be found by eye.
/** @param {string[]} suffixes */
function byFirstLetter(suffixes) {
  /** @type {Map<string, string[]>} */
  const letters = new Map();
  for (const s of suffixes) letters.set(s.charAt(0), [...(letters.get(s.charAt(0)) ?? []), s]);
  return [...letters.values()].map(run);
}

/** @param {string} heading @param {...(string | HTMLElement)} body */
function sideSection(heading, ...body) {
  return el('section', null, el('h2', null, heading), el('p', null, ...body));
}

/**
 * The page's content below the site header.
 * @param {WithheldModel} model
 * @returns {HTMLElement}
 */
export function renderStatic(model) {
  const copy = V1_COPY.withheldPage;
  const page = el('div', { class: 'file-page' });
  page.appendChild(el('header', { class: 'head' },
    el('p', { class: 'crumbs' }, link('files.html', V1_COPY.filesPage.title), ' / ', copy.title),
    el('h1', null, copy.title)));

  const body = el('div', { class: 'files-page' });
  const main = el('div', { class: 'files-lists' });
  const { lists } = model;
  main.appendChild(el('p', { class: 'files-count' }, fill(copy.count, {
    count: number(model.count),
    lists: String(lists.length),
    first: dayInWords(lists[lists.length - 1].date),
    last: dayInWords(lists[0].date),
  })));
  main.appendChild(el('ul', { class: 'file-get' }, el('li', null, link(model.file.href, fill(copy.all, { size: sizeInWords(model.file.bytes) })))));
  main.appendChild(el('section', { class: 'files-list withheld-lists' },
    el('h2', null, copy.listsLabel),
    table([copy.dated, copy.suffixes, copy.changes], lists.map(row))));

  const kinds = el('section', { class: 'files-list' }, el('h2', null, copy.kindsLabel));
  const headed = (/** @type {string} */ template, /** @type {string[]} */ suffixes) => fill(template, { count: number(suffixes.length) });
  if (model.qCodes.length > 0) {
    const every = model.qCodes.length === EVERY_Q_CODE;
    kinds.appendChild(kind(headed(copy.qCodes, model.qCodes), el('p', null, every ? `${copy.qRange} ${copy.qWhy}` : copy.qWhy), ...(every ? [] : [run(model.qCodes)])));
  }
  for (const signal of model.signals) kinds.appendChild(kind(signal, el('p', null, copy.signalWhy)));
  if (model.abbreviations.length > 0) {
    kinds.appendChild(kind(headed(copy.abbreviations, model.abbreviations),
      el('p', null, copy.abbreviationsLead, link(copy.ituHref, copy.ituLink), copy.abbreviationsRest),
      run(model.abbreviations)));
  }
  if (model.others.length > 0) {
    kinds.appendChild(kind(headed(copy.others, model.others),
      el('p', null, copy.othersWhy),
      el('details', { class: 'files-more' }, el('summary', null, headed(copy.othersShow, model.others)), ...byFirstLetter(model.others))));
  }
  main.appendChild(kinds);
  body.appendChild(main);

  const side = el('aside', { class: 'files-side' });
  side.appendChild(sideSection(copy.aboutLabel, copy.about));
  side.appendChild(sideSection(copy.sourceLabel, copy.source));
  side.appendChild(sideSection(copy.datesLabel, copy.dates));
  body.appendChild(side);
  page.appendChild(body);
  return page;
}
