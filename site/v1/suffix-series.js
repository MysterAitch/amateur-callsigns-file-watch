// @ts-check
// A suffix entered alone (TEE), in every series: one row for each, under its
// level of licence, with what Ofcom's newest whole list says of the callsign.
// What the lists say comes from callsign/data/suffixes/<letter>.json
// (src/ci/build-v1-suffix-index.ts).

import { OFCOM_GUIDANCE, V1_COPY } from './copy.js';
import { dayInWords } from './day-in-words.js';
import { el } from './el.js';
import { releasePage } from './file-page-name.js';
import { callsignLink, fill, link, withLink } from './page-parts.js';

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
 * @returns {SuffixSeries}
 */
export function suffixInSeries(suffix, inSeries, manifest) {
  const c = V1_COPY.callsign.suffixSeries;
  const said = Object.hasOwn(inSeries.said, suffix) ? inSeries.said[suffix] : {};
  const withheld = (manifest.withheldSuffixes ?? []).includes(suffix);
  const { statuses: names } = manifest.legend;
  let kept = false;

  /** @param {string} series @returns {SeriesRow} */
  const rowOf = (series) => {
    const entry = Object.hasOwn(said, series) ? said[series] : null;
    const [letters, at, as] = entry === null ? ['', -1] : typeof entry === 'string' ? [entry, inSeries.list] : entry;
    const callsign = as ?? `${series}${suffix}`;
    const ofSeries = series === 'G2' ? [c.formerHolder] : manifest.prefixSeries?.[series]?.status === FORMER ? [c.former] : [];
    if (at === inSeries.list) {
      const statuses = [...letters].flatMap((letter) => (Object.hasOwn(names, letter) ? names[letter] : []));
      return { callsign, statuses, ...(statuses.length === 0 ? { said: c.noStatus } : {}), notes: [...(statuses.length > 1 ? [c.twice] : []), ...ofSeries] };
    }
    const matching = Object.hasOwn(KEPT_FOR_HOLDERS_OF, series) ? KEPT_FOR_HOLDERS_OF[series] : null;
    const holder = matching !== null && Object.hasOwn(said, matching) ? said[matching] : null;
    const isKept = typeof holder === 'string' && holder.includes(ALLOCATED);
    if (isKept) kept = true;
    return {
      callsign, statuses: [], said: c.notListed,
      notes: [...(entry === null ? [] : [c.earlier]), ...(withheld ? [c.withheld] : []), ...(isKept ? [fill(c.kept, { callsign: `${matching}${suffix}` })] : []), ...ofSeries],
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
  return { suffix, vintage: list?.vintage ?? null, page: list === undefined ? null : releasePage(list), leavesOut: matters ? gap.what : null, kept, levels };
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
  surface.append(table, el('p', null, ...withLink(c.reading, c.readingLink, OFCOM_GUIDANCE)));
  if (model.kept) surface.appendChild(el('p', null, ...withLink(c.keptWhy, c.keptLink, c.keptHref)));
  host.appendChild(surface);
}
