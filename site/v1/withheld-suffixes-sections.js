// @ts-check
// v1 WITHHELD SUFFIXES PAGE: the suffixes Ofcom withholds from new callsigns,
// the lists they come from, each with its original and our CSV of it, and a CSV
// of them all; and the callsigns that end in one of them all the same. Rendered
// once, at deploy, by src/ci/build-v1-withheld-suffixes.ts, which also writes
// the CSV files; nothing here runs in the browser.

import { OFCOM_LETTERS, V1_COPY } from './copy.js';
import { dayInWords } from './day-in-words.js';
import { el } from './el.js';
import { sizeInWords } from './file-sections.js';
import { table } from './files-sections.js';
import { callsignLink, fill, inFigures, link, pageHead, sideSection, withLink } from './page-parts.js';

/**
 * @typedef {object} WithheldList
 * @property {string} date         a day, or a month where the release gives no day
 * @property {number} count        suffixes in it, each counted once
 * @property {boolean} earliest    there is no list before it to compare it with
 * @property {string[]} added      in it and not in the list before
 * @property {string[]} removed    in the list before and not in it
 * @property {string | null} page  the release's page on this site, where it has one
 * @property {{ kind: 'request' | 'archived' | 'ofcom' | 'letter' | 'responses', href: string }[]} originals  where the list as Ofcom released it can be had
 * @property {string} csv          our reading of it
 */
/**
 * @typedef {object} WithheldModel
 * @property {number} count
 * @property {WithheldList[]} lists   newest first
 * @property {{ href: string, bytes: number }} file
 * @property {string[]} qCodes
 * @property {string[]} signals
 * @property {string[]} abbreviations
 * @property {string[]} zs            those that start with Z, which Ofcom withholds whole and has not said why
 * @property {string[]} others        the rest, for which there is a general reason and none for any one of them
 * @property {Endings} endings
 */
/**
 * The callsigns that end in one of the suffixes and are Allocated in one list.
 * @typedef {object} Endings
 * @property {{ date: string, page: string, leavesOut: string | null }} list
 * @property {number} count
 * @property {{ href: string, bytes: number }} file
 * @property {{ callsign: string, start: string, suffixDate: string, inLast: boolean }[]} later  those whose start date is in a later month than their suffix's
 */

// One letter and any two after it.
const EVERY_ONE_OF_A_LETTER = 26 * 26;

/** @param {WithheldList} l */
function changes(l) {
  const copy = V1_COPY.withheldPage;
  const said = [fill(copy.holds, { count: inFigures(l.count) })];
  if (!l.earliest && l.added.length + l.removed.length === 0) said.push(copy.noChange);
  if (l.added.length > 0) said.push(fill(copy.added, { suffixes: l.added.join(', ') }));
  if (l.removed.length > 0) said.push(fill(copy.removed, { suffixes: l.removed.join(', ') }));
  return said.join(' ');
}

/** @param {WithheldList} l */
function row(l) {
  const copy = V1_COPY.withheldPage;
  const date = dayInWords(l.date);
  const named = (/** @type {string} */ label) => fill(copy.named, { label, date });
  const originals = el('span', { class: 'originals' });
  for (const { kind: of, href } of l.originals) {
    if (originals.childElementCount > 0) originals.append(' ');
    const label = copy.originals[of];
    originals.appendChild(link(href, label, null, named(label)));
  }
  return [
    el('span', null, l.page === null ? date : link(l.page, date), ' ', el('span', { class: 'whose-day' }, changes(l))),
    originals,
    link(l.csv, copy.csv, null, named(copy.csv)),
  ];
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

/** @param {Endings} endings @param {string} last  the date of the newest list of suffixes */
function endingsSection({ list, count, file, later }, last) {
  const copy = V1_COPY.withheldPage.endings;
  const named = fill(copy.listNamed, { date: dayInWords(list.date) });
  const counted = count === 0 ? copy.none : count === 1 ? copy.one : copy.many;
  const starts = later.length === 0 ? copy.laterNone : later.length === 1 ? copy.laterOne : copy.laterMany;
  const section = el('section', { class: 'files-list withheld-endings' },
    el('h2', null, copy.label),
    el('p', null,
      ...withLink(fill(counted, { list: named, count: inFigures(count) }), named, list.page),
      list.leavesOut === null ? '' : ` ${fill(copy.leavesOut, { what: list.leavesOut })}`));
  if (count === 0) return section;
  section.append(
    el('p', null, link(file.href, fill(copy.file, { size: sizeInWords(file.bytes) }))),
    el('p', null, fill(starts, { count: inFigures(later.length) })));
  if (later.length > 0) {
    const rows = later.map(({ callsign, start, suffixDate, inLast }) => [
      callsignLink(callsign),
      dayInWords(start),
      inLast ? dayInWords(suffixDate) : el('span', null, dayInWords(suffixDate), ' ', el('span', { class: 'whose-day' }, fill(copy.notInLast, { date: dayInWords(last) }))),
    ]);
    section.appendChild(el('details', { class: 'files-more' }, el('summary', null, copy.show), table([copy.callsign, copy.start, copy.suffixDate], rows)));
  }
  return section;
}

/**
 * The page's content below the site header.
 * @param {WithheldModel} model
 * @returns {HTMLElement}
 */
export function renderStatic(model) {
  const copy = V1_COPY.withheldPage;
  const page = el('div', { class: 'file-page' });
  page.appendChild(pageHead(copy.title));

  const body = el('div', { class: 'files-page' });
  const main = el('div', { class: 'files-lists' });
  const { lists } = model;
  main.appendChild(el('p', { class: 'files-count' }, fill(copy.count, {
    count: inFigures(model.count),
    lists: String(lists.length),
    first: dayInWords(lists[lists.length - 1].date),
    last: dayInWords(lists[0].date),
  })));
  main.appendChild(el('ul', { class: 'file-get' }, el('li', null, link(model.file.href, fill(copy.all, { size: sizeInWords(model.file.bytes) })))));
  main.appendChild(el('section', { class: 'files-list withheld-lists' },
    el('h2', null, copy.listsLabel),
    table([copy.dated, copy.originalColumn, copy.fileColumn], lists.map(row))));

  const kinds = el('section', { class: 'files-list' }, el('h2', null, copy.kindsLabel));
  const headed = (/** @type {string} */ template, /** @type {string[]} */ suffixes) => fill(template, { count: inFigures(suffixes.length) });
  if (model.qCodes.length > 0) {
    const every = model.qCodes.length === EVERY_ONE_OF_A_LETTER;
    kinds.appendChild(kind(headed(copy.qCodes, model.qCodes), el('p', null, every ? `${copy.qRange} ${copy.qWhy}` : copy.qWhy), ...(every ? [] : [run(model.qCodes)])));
  }
  for (const signal of model.signals) kinds.appendChild(kind(signal, el('p', null, copy.signalWhy)));
  if (model.abbreviations.length > 0) {
    kinds.appendChild(kind(headed(copy.abbreviations, model.abbreviations),
      el('p', null, copy.abbreviationsLead, link(copy.ituHref, copy.ituLink), copy.abbreviationsRest),
      run(model.abbreviations)));
  }
  if (model.zs.length > 0) {
    const every = model.zs.length === EVERY_ONE_OF_A_LETTER;
    kinds.appendChild(kind(headed(copy.zs, model.zs), el('p', null, every ? `${copy.zRange} ${copy.zWhy}` : copy.zWhy), ...(every ? [] : [run(model.zs)])));
  }
  if (model.others.length > 0) {
    kinds.appendChild(kind(headed(copy.others, model.others),
      el('p', null, copy.othersWhy),
      el('details', { class: 'files-more' }, el('summary', null, headed(copy.othersShow, model.others)), ...byFirstLetter(model.others))));
  }
  main.appendChild(kinds);
  main.appendChild(endingsSection(model.endings, lists[0].date));
  body.appendChild(main);

  const side = el('aside', { class: 'files-side' });
  side.appendChild(sideSection(copy.aboutLabel, copy.about));
  side.appendChild(sideSection(copy.sourceLabel, ...withLink(copy.source, OFCOM_LETTERS.withheld.named, OFCOM_LETTERS.withheld.href)));
  side.appendChild(sideSection(copy.datesLabel, copy.dates));
  body.appendChild(side);
  page.appendChild(body);
  return page;
}
