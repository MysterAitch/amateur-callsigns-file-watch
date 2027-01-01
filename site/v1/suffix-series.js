// @ts-check
// A suffix entered alone (TEE), in every series: one row for each, under its
// level of licence, with what Ofcom's newest whole list says of the callsign.
// What the lists say comes from callsign/data/suffixes/<letter>.json
// (src/ci/build-v1-suffix-index.ts).

import { OFCOM_GUIDANCE, V1_COPY } from './copy.js';
import { dayInWords, formatSeriesIntroMonth } from './day-in-words.js';
import { el } from './el.js';
import { callsignLink, fill, withLink } from './page-parts.js';

/**
 * What the files say of one callsign: its status letters in the newest whole
 * list; or those letters, and the position of the last file that has it; or
 * those, and the callsign, where it is held only with a regional letter.
 * @typedef {string | [string, number] | [string, number, string]} SaidOfSuffix
 * @typedef {{ list: number, said: Record<string, Record<string, SaidOfSuffix>> }} InSeries  a letter's file: the position of the newest whole list, and what is said of each suffix by series
 */

/**
 * @typedef {object} SeriesRow
 * @property {string} callsign
 * @property {boolean} held      it is in a file, so its page has something on it
 * @property {string[]} statuses  in the newest whole list; empty where that list does not have it
 * @property {string} [said]     in place of a status, in words
 * @property {string} [note]     about the series
 */

/**
 * @typedef {object} SuffixSeries
 * @property {string} suffix
 * @property {string | null} vintage   the day of the newest whole list
 * @property {string | null} leavesOut what that list is missing, where it may matter to this suffix
 * @property {boolean} kept            a callsign is kept for the holder of another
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
 * @param {string} suffix
 * @param {InSeries} inSeries
 * @param {import('../callsign.js').ShardManifest} manifest
 * @param {Record<string, string> | undefined} opened  each series' opening month (yyyy-mm), where known
 * @returns {SuffixSeries}
 */
export function suffixInSeries(suffix, inSeries, manifest, opened) {
  const c = V1_COPY.callsign.suffixSeries;
  const said = Object.hasOwn(inSeries.said, suffix) ? inSeries.said[suffix] : {};
  const withheld = (manifest.withheldSuffixes ?? []).includes(suffix);
  /** @param {string} letter @param {number} at @returns {string | null} */
  const inWords = (letter, at) => {
    if (Object.hasOwn(manifest.legend.statuses, letter)) return manifest.legend.statuses[letter];
    // A list of those available says so by what it is, and has no statuses.
    return letter === '?' && manifest.datasets[at]?.classes.includes('available-pool') === true ? manifest.legend.statuses.A ?? null : null;
  };
  let kept = false;

  /** @param {string} series @returns {SeriesRow} */
  const rowOf = (series) => {
    const entry = Object.hasOwn(said, series) ? said[series] : null;
    const [letters, at, as] = entry === null ? ['', -1] : typeof entry === 'string' ? [entry, inSeries.list] : entry;
    const info = manifest.prefixSeries?.[series];
    const month = opened !== undefined && Object.hasOwn(opened, series) ? opened[series] : null;
    const note = series === 'G2' ? c.formerHolder : info?.status === FORMER ? c.former : month !== null ? fill(c.opened, { month: formatSeriesIntroMonth(month) }) : undefined;
    const row = { callsign: as ?? `${series}${suffix}`, held: entry !== null, ...(note === undefined ? {} : { note }) };
    const statuses = [...letters].flatMap((letter) => inWords(letter, at) ?? []);
    if (entry !== null && at === inSeries.list) return { ...row, statuses, ...(statuses.length === 0 ? { said: c.noStatus } : {}) };
    if (entry !== null) {
      const day = manifest.datasets[at]?.vintage ?? null;
      const date = day === null ? c.undated : dayInWords(day);
      return { ...row, statuses: [], said: statuses.length === 0 ? fill(c.earlierNoStatus, { date }) : fill(c.earlier, { status: statuses.join(' and '), date }) };
    }
    if (withheld) return { ...row, statuses, said: c.withheld };
    const matching = Object.hasOwn(KEPT_FOR_HOLDERS_OF, series) ? KEPT_FOR_HOLDERS_OF[series] : null;
    const holder = matching !== null && Object.hasOwn(said, matching) ? said[matching] : null;
    if (typeof holder === 'string' && holder.includes(ALLOCATED)) {
      kept = true;
      return { ...row, statuses, said: fill(c.kept, { callsign: `${matching}${suffix}` }) };
    }
    return { ...row, statuses, said: c.notListed };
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
  return { suffix, vintage: list?.vintage ?? null, leavesOut: matters ? gap.what : null, kept, levels };
}

/** @param {HTMLElement} host @param {SuffixSeries} model */
export function mountSuffixSeries(host, model) {
  const c = V1_COPY.callsign.suffixSeries;
  const surface = el('section', { class: 'surface cs-suffix' });
  surface.append(el('h2', { class: 'lbl' }, fill(c.heading, { suffix: model.suffix })),
    el('p', null, fill(c.from, { date: model.vintage === null ? c.undated : dayInWords(model.vintage) }), model.leavesOut === null ? null : ` ${fill(c.leavesOut, { what: model.leavesOut })}`));

  const table = el('table', { class: 'dd-table suffix-table' });
  table.appendChild(el('thead', null, el('tr', null, el('th', { scope: 'col' }, c.callsign), el('th', { scope: 'col' }, c.status))));
  for (const { level, rows } of model.levels) {
    const body = el('tbody', null, el('tr', null, el('th', { scope: 'rowgroup', colspan: '2' }, level)));
    for (const row of rows) {
      const callsign = el('span', { class: 'suffix-callsign' }, row.held ? callsignLink(row.callsign) : row.callsign);
      body.appendChild(el('tr', null,
        el('td', null, callsign, row.note === undefined ? null : [' ', el('span', { class: 'files-note' }, row.note)]),
        el('td', null, row.said ?? row.statuses.flatMap((status) => [el('span', { class: 'status-pill' }, status), ' ']))));
    }
    table.appendChild(body);
  }
  surface.append(table, el('p', null, ...withLink(c.reading, c.readingLink, OFCOM_GUIDANCE)));
  if (model.kept) surface.appendChild(el('p', null, ...withLink(c.keptWhy, c.keptLink, c.keptHref)));
  host.appendChild(surface);
}
