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
import { fill, inFigures, link, pageHead, seriesAnchor, seriesName, sideSection, withLink } from './page-parts.js';

/**
 * @typedef {object} Series
 * @property {string} key       as our table of prefixes has it (M7, 20)
 * @property {string} opened    the month it opened (yyyy-mm), or empty where not known
 * @property {boolean} former   listed as formerly issued
 * @property {number} allocated
 * @property {number} reserved
 * @property {number | null} notTaken  three-letter endings neither in use nor withheld; null for a series not issued now
 */
/**
 * @typedef {object} SeriesModel
 * @property {{ date: string, page: string, leavesOut: string | null }} list
 * @property {{ level: 'Foundation' | 'Intermediate' | 'Full' | null, series: Series[] }[]} levels  null for series our table does not have
 * @property {{ otherStatus: number, visitors: number, unread: number }} uncounted  the list's other entries
 * @property {{ count: number, without: string | null, withheld: number } | null} endings  what notTaken is counted from: how many, and the letter none of them has; null where it cannot be counted
 * @property {Record<Form, number>} forms  every entry of the list, by how its callsign is written
 * @property {{ countries: { country: string, entries: number }[], unplaced: number, allocated: number }} visitors  the visitors' callsigns by country, most first; those that no one country can be given for; and how many of them all are allocated
 * @property {string[]} clubLetters       the regional letters that only a club uses
 * @property {{ levels: readonly string[], lists: { date: string, page: string, allocated: number[] }[], inNoSeries: number, file: { href: string, bytes: number } } | null} overTime  what was allocated at each level in every list counted, newest first, and the most allocated entries that any of them has in no series
 */
/** @typedef {keyof typeof V1_COPY.seriesPage.forms} Form */

/** Shown only where the list has some: a none here would tell a reader nothing. */
const LEFTOVERS = new Set(['other', 'unread']);

/** @param {SeriesModel} model @returns {HTMLElement} */
function formsSection({ forms, clubLetters }) {
  const copy = V1_COPY.seriesPage;
  const letters = `${clubLetters.slice(0, -1).join(', ')}, or ${clubLetters[clubLetters.length - 1]}`;
  const rows = /** @type {[Form, { name: string, note: string }][]} */ (Object.entries(copy.forms))
    .filter(([form]) => forms[form] > 0 || !LEFTOVERS.has(form))
    .map(([form, { name, note }]) => [
      note === '' ? name : el('span', null, name, ' ', el('span', { class: 'whose-day' }, fill(note, { letters }))),
      inFigures(forms[form]),
    ]);
  return el('section', { class: 'files-list form-list' }, el('h2', null, copy.formsTitle), table([copy.form, copy.entries], rows));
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

/** @param {NonNullable<SeriesModel['endings']>} endings @returns {HTMLElement} */
function notTakenSection({ count, without, withheld }) {
  const copy = V1_COPY.seriesPage.notTakenNote;
  const of = without === null ? fill(copy.of, { count: inFigures(count) }) : fill(copy.ofWithout, { count: inFigures(count), letter: without });
  return sideSection(V1_COPY.seriesPage.notTaken,
    ...withLink(fill(copy.lead, { of, withheld: inFigures(withheld) }), copy.withheldLink, 'withheld-suffixes.html'),
    ` ${without === null ? '' : `${fill(copy.gap, { letter: without })} `}`,
    ...withLink(copy.kept, copy.keptLink, copy.keptHref),
    ' ',
    ...withLink(copy.limits, copy.limitsLink, 'glossary.html#def-status-available'));
}

/** @param {Series} s @param {boolean} withNotTaken @returns {(string | HTMLElement)[]} */
function row(s, withNotTaken) {
  const copy = V1_COPY.seriesPage;
  const name = el('span', null, seriesName(s.key));
  name.id = seriesAnchor(s.key);
  const note = s.former ? copy.former : s.opened === '' ? null : fill(copy.opened, { month: formatSeriesIntroMonth(s.opened) });
  return [
    note === null ? name : el('span', null, name, ' ', el('span', { class: 'whose-day' }, note)),
    inFigures(s.allocated),
    inFigures(s.reserved),
    ...(withNotTaken ? [s.notTaken === null ? '–' : inFigures(s.notTaken)] : []),
  ];
}

/**
 * The last row of a level's table. Its count of what is not taken is of the
 * series that have one, which are those somebody can now be given.
 * @param {string} level @param {Series[]} series @param {boolean} withNotTaken @returns {HTMLElement[]}
 */
function totalRow(level, series, withNotTaken) {
  /** @param {(s: Series) => number} of @returns {string} */
  const sum = (of) => inFigures(series.reduce((n, s) => n + of(s), 0));
  return [
    fill(V1_COPY.seriesPage.total, { level }),
    sum((s) => s.allocated),
    sum((s) => s.reserved),
    ...(withNotTaken ? [sum((s) => s.notTaken ?? 0)] : []),
  ].map((text) => el('b', null, text));
}

/** @param {SeriesModel['uncounted']} uncounted @returns {string} */
function uncountedLine({ otherStatus, visitors, unread }) {
  const copy = V1_COPY.seriesPage.uncounted;
  /** @type {[number, { one: string, many: string }][]} */
  const kinds = [[otherStatus, copy.otherStatus], [visitors, copy.visitors], [unread, copy.unread]];
  const said = kinds.filter(([n]) => n > 0).map(([n, words]) => fill(n === 1 ? words.one : words.many, { count: inFigures(n) }));
  if (said.length === 0) return '';
  const last = said[said.length - 1];
  const listed = said.length === 1 ? last : `${said.slice(0, -1).join(', ')}${said.length > 2 ? ',' : ''} and ${last}`;
  return ` ${fill(copy.lead, { listed })}`;
}

/**
 * The page's content below the site header.
 * @param {SeriesModel} model
 * @returns {HTMLElement}
 */
export function renderStatic(model) {
  const copy = V1_COPY.seriesPage;
  const page = el('div', { class: 'file-page' });
  page.appendChild(pageHead([
    { label: V1_COPY.journeys.home, href: 'index.html' },
    { label: V1_COPY.journeys.anatomy, href: 'anatomy.html' },
    { label: copy.title },
  ], copy.title));

  const body = el('div', { class: 'files-page' });
  const lists = el('div', { class: 'files-lists' });
  const named = fill(copy.listNamed, { date: dayInWords(model.list.date) });
  const count = model.levels.reduce((n, level) => n + level.series.length, 0);
  lists.appendChild(el('p', { class: 'files-count' }, ...withLink(fill(copy.count, { count: String(count), list: named }), named, model.list.page)));
  const withNotTaken = model.endings !== null;
  for (const { level, series } of model.levels) {
    const rows = series.map((s) => row(s, withNotTaken));
    lists.appendChild(el('section', { class: 'files-list series-list' },
      el('h2', null, level ?? copy.unlisted),
      table([copy.series, copy.allocated, copy.reserved, ...(withNotTaken ? [copy.notTaken] : [])], level === null ? rows : [...rows, totalRow(level, series, withNotTaken)])));
  }
  lists.appendChild(formsSection(model));
  if (model.forms.visitor > 0) lists.appendChild(visitorsSection(model.visitors));
  if (model.overTime !== null) lists.appendChild(overTimeSection(model.overTime));
  body.appendChild(lists);

  const side = el('aside', { class: 'files-side' });
  side.appendChild(sideSection(copy.whatLabel, copy.whatLead, link(OFCOM_GUIDANCE, copy.whatLink), copy.whatRest));
  side.appendChild(sideSection(copy.readingLabel,
    `${copy.reading}${model.list.leavesOut === null ? '' : ` ${fill(copy.leavesOut, { what: model.list.leavesOut })}`}${uncountedLine(model.uncounted)}`));
  if (model.endings !== null) side.appendChild(notTakenSection(model.endings));
  side.appendChild(sideSection(copy.formsLabel, copy.formsNote));
  if (model.forms.visitor > 0) side.appendChild(sideSection(copy.visitors.label, fill(copy.visitors.note, { allocated: inFigures(model.visitors.allocated), count: inFigures(model.forms.visitor) })));
  if (model.overTime !== null) side.appendChild(sideSection(copy.overTime.label, fill(copy.overTime.note, { count: inFigures(model.overTime.inNoSeries) })));
  side.appendChild(sideSection(copy.openedLabel, ...withLink(copy.openedNote, copy.openedLink, 'glossary.html#def-carried-origin')));
  body.appendChild(side);
  page.appendChild(body);
  return page;
}
