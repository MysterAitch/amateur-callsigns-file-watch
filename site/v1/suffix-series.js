// @ts-check
// A suffix entered alone (TEE), in every series: one row for each, under its
// level of licence, with what Ofcom's newest whole list says of the callsign.
// What the lists say comes from callsign/data/suffixes/<letter>.json
// (src/ci/build-v1-suffix-index.ts).

import { OFCOM_GUIDANCE, V1_COPY } from './copy.js';
import { dayInWords } from './day-in-words.js';
import { el } from './el.js';
import { releasePage } from './file-page-name.js';
import { callsignLink, fill, inAList, link, withLink } from './page-parts.js';
import { statusHistory } from './status-history.js';

/**
 * What the files say of one callsign: its status letters in the newest whole
 * list; or those letters, and the position of the last file that has it; or
 * those, and the callsign, where it is held only with a regional letter.
 * @typedef {string | [string, number] | [string, number, string]} SaidOfSuffix
 * @typedef {object} InSeries  a letter's file
 * @property {number} list  the position of the newest whole list
 * @property {Record<string, Record<string, SaidOfSuffix>>} said  what is said of each suffix, by series
 * @property {string[]} [histories]  each history that any of them has; absent from a file built before they were kept
 * @property {Record<string, Record<string, number>>} [history]  which of those each has, by suffix and series
 */

/**
 * @typedef {object} SeriesRow
 * @property {string} callsign
 * @property {string[]} statuses  in the newest whole list; empty where that list does not have it
 * @property {string} [said]     in place of a status, in words
 * @property {string[]} notes    what else to know, each in a few words
 */

/**
 * @typedef {object} SuffixSeries
 * @property {string} suffix
 * @property {string | null} vintage   the day of the newest whole list
 * @property {string | null} page      that list's page on this site
 * @property {string | null} leavesOut what that list is missing, where it may matter to this suffix
 * @property {boolean} kept            a callsign is kept for the holder of another
 * @property {boolean} counted         a note says "every list"
 * @property {{ level: string, rows: SeriesRow[] }[]} levels
 */

/**
 * The series whose callsigns Ofcom keeps for whoever holds the matching one in
 * another. Its lists do not show them as reserved.
 * @type {Readonly<Record<string, string>>}
 */
const KEPT_FOR_HOLDERS_OF = { M8: '20', M9: '21' };
const ALLOCATED = 'O';
const LEVELS = ['Foundation', 'Intermediate', 'Full'];
const FORMER = 'formerly-issued';

/**
 * How long the lists have said what the newest says, and what they said before;
 * or, of a callsign it does not have, what the others say.
 * @param {import('./status-history.js').StatusHistory} history
 * @param {string} now  the status in the newest whole list, in words
 * @param {Record<string, string>} names
 * @returns {string[]}
 */
function historyNotes({ since, before, listed, others, last }, now, names) {
  const c = V1_COPY.callsign.suffixSeries;
  const counts = inAList(before.map(([letter, n]) => (Object.hasOwn(names, letter) ? fill(c.statusIn, { status: names[letter], count: String(n) }) : fill(c.noStatusIn, { count: String(n) }))));
  /** @param {string | null} day */
  const date = (day) => dayInWords(day ?? '');
  if (since !== null) {
    const isFromTheStart = since.earliest && before.length === 0;
    const apart = since.incomplete === 0 ? '' : since.incomplete === 1 ? c.oneIncomplete : fill(c.manyIncomplete, { count: String(since.incomplete) });
    const run = since.lists === 1 ? fill(c.thisOnly, { status: now }) : `${fill(isFromTheStart ? c.sinceEarliest : c.since, { status: now, date: date(since.from), lists: String(since.lists) })}${apart}`;
    return [run, ...(before.length > 0 ? [fill(c.before, { counts })] : isFromTheStart ? [] : [c.noneBefore])];
  }
  if (listed === 0) return [c.noOther];
  const values = { count: String(listed), others: String(others), date: date(last) };
  if (before.length > 1) return [fill(c.mixedOther, { ...values, counts })];
  const [[letter]] = before;
  return [fill(listed === 1 ? c.oneOther : c.manyOther, { ...values, status: Object.hasOwn(names, letter) ? names[letter] : c.listedNoStatus })];
}

/**
 * @param {string} suffix
 * @param {InSeries} inSeries
 * @param {import('../callsign.js').ShardManifest} manifest
 * @returns {SuffixSeries}
 */
export function suffixInSeries(suffix, inSeries, manifest) {
  const c = V1_COPY.callsign.suffixSeries;
  const said = Object.hasOwn(inSeries.said, suffix) ? inSeries.said[suffix] : {};
  const withheld = (manifest.withheldSuffixes ?? []).includes(suffix);
  const { statuses: names } = manifest.legend;
  let kept = false;
  let counted = false;

  const { histories, history = {} } = inSeries;
  const own = Object.hasOwn(history, suffix) ? history[suffix] : {};
  /** @param {string} series @returns {import('./status-history.js').StatusHistory | null} */
  const historyOf = (series) => {
    if (histories === undefined) return null;
    const h = Object.hasOwn(own, series) ? histories[own[series]] : '.'.repeat(manifest.datasets.length);
    return h === undefined ? null : statusHistory(h, manifest, inSeries.list, suffix);
  };

  /** @param {string} series @returns {SeriesRow} */
  const rowOf = (series) => {
    const past = historyOf(series);
    const entry = Object.hasOwn(said, series) ? said[series] : null;
    const [letters, at, as] = entry === null ? ['', -1] : typeof entry === 'string' ? [entry, inSeries.list] : entry;
    const callsign = as ?? `${series}${suffix}`;
    const ofSeries = series === 'G2' ? [c.formerHolder] : manifest.prefixSeries?.[series]?.status === FORMER ? [c.former] : [];
    if (at === inSeries.list) {
      const statuses = [...letters].flatMap((letter) => (Object.hasOwn(names, letter) ? names[letter] : []));
      const run = past?.since == null || statuses.length !== 1 ? [] : historyNotes(past, statuses[0], names);
      if (run.length > 0 && (past?.since?.lists ?? 0) > 1) counted = true;
      return { callsign, statuses, ...(statuses.length === 0 ? { said: c.noStatus } : {}), notes: [...(statuses.length > 1 ? [c.twice] : []), ...run, ...ofSeries] };
    }
    const matching = Object.hasOwn(KEPT_FOR_HOLDERS_OF, series) ? KEPT_FOR_HOLDERS_OF[series] : null;
    const holder = matching !== null && Object.hasOwn(said, matching) ? said[matching] : null;
    const isKept = typeof holder === 'string' && holder.includes(ALLOCATED);
    if (isKept) kept = true;
    return {
      callsign, statuses: [], said: c.notListed,
      notes: [...(past !== null ? historyNotes(past, '', names) : entry === null ? [] : [c.earlier]), ...(withheld ? [c.withheld] : []), ...(isKept ? [fill(c.kept, { callsign: `${matching}${suffix}` })] : []), ...ofSeries],
    };
  };

  const table = Object.entries(manifest.prefixSeries ?? {});
  const levels = [...new Set([...LEVELS, ...table.map(([, { level }]) => level)])].map((level) => ({
    level,
    rows: table.filter(([, info]) => info.level === level)
      .sort(([a, x], [b, y]) => Number(x.status === FORMER) - Number(y.status === FORMER) || (a < b ? -1 : 1))
      .map(([series]) => rowOf(series)),
  })).filter(({ rows }) => rows.length > 0);

  const list = manifest.datasets[inSeries.list];
  const gap = list?.leavesOut;
  const matters = gap !== undefined && (gap.letter === undefined || suffix.includes(gap.letter));
  return { suffix, vintage: list?.vintage ?? null, page: list === undefined ? null : releasePage(list), leavesOut: matters ? gap.what : null, kept, counted, levels };
}

/** @param {HTMLElement} host @param {SuffixSeries} model */
export function mountSuffixSeries(host, model) {
  const c = V1_COPY.callsign.suffixSeries;
  const list = model.vintage === null ? c.listUndated : fill(c.list, { date: dayInWords(model.vintage) });
  const surface = el('section', { class: 'surface cs-suffix' }, el('h2', { class: 'lbl' }, fill(c.heading, { suffix: model.suffix })));
  if (model.leavesOut !== null) surface.appendChild(el('p', null, fill(c.leavesOut, { list, what: model.leavesOut })));

  const table = el('table', { class: 'dd-table suffix-table' });
  table.appendChild(el('thead', null, el('tr', null,
    el('th', { scope: 'col' }, c.callsign),
    el('th', { scope: 'col' }, c.status, model.page === null ? list : link(model.page, list)),
    el('th', { scope: 'col' }, c.notes))));
  for (const { level, rows } of model.levels) {
    const body = el('tbody', null, el('tr', null, el('th', { scope: 'rowgroup', colspan: '3' }, level)));
    for (const { callsign, statuses, said, notes } of rows) {
      body.appendChild(el('tr', null,
        el('td', null, callsignLink(callsign)),
        el('td', null, said ?? statuses.flatMap((status) => [el('span', { class: 'status-pill' }, status), ' '])),
        el('td', null, notes.flatMap((note) => [el('span', { class: 'files-note' }, note), ' ']))));
    }
    table.appendChild(body);
  }
  surface.append(table, ...(model.counted ? [el('p', null, c.everyList)] : []), el('p', null, ...withLink(c.reading, c.readingLink, OFCOM_GUIDANCE)));
  if (model.kept) surface.appendChild(el('p', null, ...withLink(c.keptWhy, c.keptLink, c.keptHref)));
  host.appendChild(surface);
}
