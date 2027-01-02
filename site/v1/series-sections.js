// @ts-check
// v1 CALLSIGN SERIES PAGE: every series of callsigns, under the level of licence
// it is for, with how many of its callsigns the newest whole list shows as
// allocated and as reserved. Rendered once, at deploy, by
// src/ci/build-v1-series.ts; nothing here runs in the browser.

import { OFCOM_GUIDANCE, V1_COPY } from './copy.js';
import { dayInWords, formatSeriesIntroMonth } from './day-in-words.js';
import { el } from './el.js';
import { sizeInWords } from './file-sections.js';
import { table } from './files-sections.js';
import { callsignLink, fill, inFigures, link, pageHead, seriesAnchor, seriesName, sideSection, withLink } from './page-parts.js';

/**
 * @typedef {object} Series
 * @property {string} key       as our table of prefixes has it (M7, 20)
 * @property {string} opened    the month it opened (yyyy-mm), or empty where not known
 * @property {boolean} former   listed as formerly issued
 * @property {number} allocated
 * @property {number} reserved
 */
/**
 * @typedef {object} SeriesModel
 * @property {{ date: string, page: string, leavesOut: string | null, leavesOutLetter: string | null }} list
 * @property {{ level: 'Foundation' | 'Intermediate' | 'Full' | null, series: Series[] }[]} levels  null for series our table does not have
 * @property {{ ways: number, withheld: number, allocatedWithheld: number, allocatedTwo: number }} most  how many three-letter suffixes there are and how many Ofcom withholds; then the allocated callsigns outside that sum, with a withheld suffix and with two letters
 * @property {Record<Form, number>} forms every entry of the list, by how its callsign is written
 * @property {{ entry: string, status: string }[]} unreadable  the entries counted as unread, as the list has them
 * @property {{ countries: { country: string, entries: number }[], unplaced: number }} visitors  the visitors' callsigns by country, most first; and those that no one country can be given for
 * @property {string[]} clubLetters       the regional letters that only a club uses
 * @property {{ levels: readonly string[], lists: { date: string, page: string, allocated: number[] }[], file: { href: string, bytes: number } } | null} overTime  what was allocated at each level in every list counted, newest first
 */
/** @typedef {keyof typeof V1_COPY.seriesPage.forms} Form */

/** Shown only where the list has some: a none here would tell a reader nothing. */
const LEFTOVERS = new Set(['other', 'unread']);

/** @param {SeriesModel} model @returns {HTMLElement} */
function formsSection({ forms, unreadable, clubLetters }) {
  const copy = V1_COPY.seriesPage;
  const letters = `${clubLetters.slice(0, -1).join(', ')}, or ${clubLetters[clubLetters.length - 1]}`;
  const rows = /** @type {[Form, { name: string, note: string }][]} */ (Object.entries(copy.forms))
    .filter(([form]) => forms[form] > 0 || !LEFTOVERS.has(form))
    .map(([form, { name, note }]) => [
      note === '' ? name : el('span', null, name, ' ', el('span', { class: 'whose-day' }, fill(note, { letters }))),
      inFigures(forms[form]),
    ]);
  return el('section', { class: 'files-list form-list' }, el('h2', null, copy.formsTitle), table([copy.form, copy.entries], rows),
    unreadable.length === 0 ? null : unreadableList(unreadable));
}

/**
 * A look-up reads only letters and digits, so an entry with anything else in it
 * would lead to another callsign's page, or to none: it is not a link.
 * @param {SeriesModel['unreadable']} unreadable @returns {HTMLElement}
 */
function unreadableList(unreadable) {
  const copy = V1_COPY.seriesPage.unreadable;
  const rows = unreadable.map(({ entry, status }) => [
    /^[A-Z0-9]+$/i.test(entry) ? callsignLink(entry) : entry === '' ? copy.blank : entry,
    status === '' ? copy.noStatus : status,
  ]);
  return el('details', { class: 'files-more' },
    el('summary', null, fill(copy.show, { count: inFigures(unreadable.length) })),
    table([copy.entry, copy.status], rows));
}

/** Rows shown before the rest are folded away. */
const ROWS_SHOWN = 10;

/**
 * A titled table with its first rows shown and the rest folded away.
 * @param {string} classes @param {string} title @param {string[]} labels @param {(string | HTMLElement)[][]} rows @returns {HTMLElement}
 */
function foldedSection(classes, title, labels, rows) {
  const section = el('section', { class: `files-list ${classes}` }, el('h2', null, title), table(labels, rows.slice(0, ROWS_SHOWN)));
  const rest = rows.slice(ROWS_SHOWN);
  if (rest.length > 0) {
    section.appendChild(el('details', { class: 'files-more' },
      el('summary', null, fill(V1_COPY.filesPage.more, { count: inFigures(rest.length) })),
      table(labels, rest)));
  }
  return section;
}

/** @param {SeriesModel['visitors']} visitors @returns {HTMLElement} */
function visitorsSection({ countries, unplaced }) {
  const copy = V1_COPY.seriesPage.visitors;
  /** @type {(string | HTMLElement)[][]} */
  const rows = countries.map(({ country, entries }) => [country, inFigures(entries)]);
  if (unplaced > 0) rows.push([el('span', null, copy.unplaced, ' ', el('span', { class: 'whose-day' }, copy.unplacedNote)), inFigures(unplaced)]);
  return foldedSection('form-list visitor-list', copy.title, [copy.country, V1_COPY.seriesPage.entries], rows);
}

/** @param {NonNullable<SeriesModel['overTime']>} overTime @returns {HTMLElement} */
function overTimeSection({ levels, lists, file }) {
  const copy = V1_COPY.seriesPage.overTime;
  const section = foldedSection('series-list over-time', copy.title, [copy.list, ...levels],
    lists.map(({ date, page, allocated }) => [link(page, dayInWords(date)), ...allocated.map(inFigures)]));
  section.appendChild(el('ul', { class: 'file-get' }, el('li', null, link(file.href, fill(copy.file, { size: sizeInWords(file.bytes) })))));
  return section;
}

/** @param {SeriesModel['most']} most @returns {HTMLElement} */
function mostSection({ ways, withheld, allocatedWithheld, allocatedTwo }) {
  const copy = V1_COPY.seriesPage.most;
  const said = fill(copy.note, {
    ways: inFigures(ways),
    withheld: inFigures(withheld),
    left: inFigures(ways - withheld),
    allocatedWithheld: inFigures(allocatedWithheld),
    allocatedTwo: inFigures(allocatedTwo),
  });
  return sideSection(copy.label, ...withLink(said, copy.link, 'withheld-suffixes.html'));
}

/** @param {string} what @param {string | null} letter @returns {HTMLElement} */
function gapSection(what, letter) {
  const copy = V1_COPY.seriesPage;
  const said = [fill(copy.gap, { what }), ...(letter === null ? [] : [fill(copy.gapLetter, { letter })]), copy.gapEffect];
  return sideSection(copy.gapLabel, said.join(' '));
}

/** @param {Series} s @returns {(string | HTMLElement)[]} */
function row(s) {
  const copy = V1_COPY.seriesPage;
  const name = el('span', null, seriesName(s.key));
  name.id = seriesAnchor(s.key);
  const note = s.former ? copy.former : s.opened === '' ? null : fill(copy.opened, { month: formatSeriesIntroMonth(s.opened) });
  return [
    note === null ? name : el('span', null, name, ' ', el('span', { class: 'whose-day' }, note)),
    inFigures(s.allocated),
    inFigures(s.reserved),
  ];
}

/** The last row of a level's table. @param {string} level @param {Series[]} series @returns {HTMLElement[]} */
function totalRow(level, series) {
  /** @param {(s: Series) => number} of @returns {string} */
  const sum = (of) => inFigures(series.reduce((n, s) => n + of(s), 0));
  return [
    fill(V1_COPY.seriesPage.total, { level }),
    sum((s) => s.allocated),
    sum((s) => s.reserved),
  ].map((text) => el('b', null, text));
}

/**
 * The page's content below the site header.
 * @param {SeriesModel} model
 * @returns {HTMLElement}
 */
export function renderStatic(model) {
  const copy = V1_COPY.seriesPage;
  const page = el('div', { class: 'file-page' });
  page.appendChild(pageHead(copy.title));

  const body = el('div', { class: 'files-page' });
  const lists = el('div', { class: 'files-lists' });
  const named = fill(copy.listNamed, { date: dayInWords(model.list.date) });
  lists.appendChild(el('p', { class: 'files-count' }, ...withLink(fill(copy.count, { list: named }), named, model.list.page)));
  lists.appendChild(el('p', { class: 'files-ours' }, copy.ours));
  for (const { level, series } of model.levels) {
    const rows = series.map(row);
    lists.appendChild(el('section', { class: 'files-list series-list' },
      el('h2', null, level ?? copy.unlisted),
      table([copy.series, copy.allocated, copy.reserved], level === null ? rows : [...rows, totalRow(level, series)])));
  }
  lists.appendChild(formsSection(model));
  if (model.forms.visitor > 0) lists.appendChild(visitorsSection(model.visitors));
  if (model.overTime !== null) lists.appendChild(overTimeSection(model.overTime));
  body.appendChild(lists);

  const side = el('aside', { class: 'files-side' });
  side.appendChild(sideSection(copy.whatLabel, ...withLink(copy.what, copy.whatLink, OFCOM_GUIDANCE)));
  side.appendChild(mostSection(model.most));
  if (model.list.leavesOut !== null) side.appendChild(gapSection(model.list.leavesOut, model.list.leavesOutLetter));
  if (model.forms.visitor > 0) side.appendChild(sideSection(copy.visitors.label, copy.visitors.note));
  if (model.overTime !== null) side.appendChild(sideSection(copy.overTime.label, copy.overTime.note));
  body.appendChild(side);
  page.appendChild(body);
  return page;
}
