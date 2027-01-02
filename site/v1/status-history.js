// @ts-check
// How long Ofcom's lists have given a callsign the status it has in the newest
// whole one, and what they said before, in counts of publications.
//
// A list that lacks the callsign ends the run, unless it is a part of a list, or
// known to leave out callsigns like it. Those with a gap are counted apart, so
// that "every list" is never said of one that should have had the callsign. A
// part that somebody asked Ofcom for has no gap: a list of available callsigns
// says nothing of an Allocated one, and counting it would only look like a fault
// in the data.
//
// A list that has the callsign and gives it no status is neither counted nor an
// end to the run.

import { publicationsOf } from './publications.js';

/**
 * @typedef {object} Since
 * @property {string | null} from  the date of the first list in the run
 * @property {number} lists        the lists in it that give the status
 * @property {number} incomplete   the lists since then that lack the callsign and have a known gap
 * @property {boolean} earliest    no older list could have said otherwise: there is none, or none that could be expected to have the callsign
 */

/**
 * @typedef {object} StatusHistory
 * @property {Since | null} since          null where the newest list does not give the callsign one status
 * @property {[string, number][]} before   outside that run: each status letter ('-' for none given) and the publications that give it, most first
 * @property {number} listed               the publications outside the run that list the callsign
 * @property {number} others               the publications there are besides the newest list
 * @property {string | null} last          the date of the last publication outside the run that lists it
 */

const AVAILABLE = 'A';
const ALLOCATED = 'O';
const NO_STATUS = '-';

/**
 * @param {string} h  one mark for each dataset
 * @param {import('../callsign.js').ShardManifest} manifest
 * @param {number} newest  the position of the newest whole list
 * @param {string} suffix
 * @returns {StatusHistory | null} null where the history and the datasets are of different builds
 */
export function statusHistory(h, manifest, newest, suffix) {
  const { datasets, legend } = manifest;
  if (h.length !== datasets.length) return null;
  const held = publicationsOf(datasets).map(({ at }) => {
    const { lane, vintage, classes, intendedComplete, leavesOut } = datasets[at[0]];
    const marks = at.map((i) => h[i]).filter((mark) => mark !== '.');
    const named = [...new Set(marks.filter((mark) => Object.hasOwn(legend.statuses, mark)))];
    const isPool = classes.includes('available-pool');
    // One release gives a callsign as Allocated, and its licence as Live.
    const status = named.includes(ALLOCATED) ? ALLOCATED : named[0] ?? (isPool && marks.length > 0 ? AVAILABLE : NO_STATUS);
    return {
      at, vintage, status, listed: marks.length > 0, isRegister: classes.includes('register-snapshot'),
      isIncomplete: intendedComplete === false || (leavesOut != null && (leavesOut.letter === undefined || suffix.includes(leavesOut.letter))),
      isPartAskedFor: lane === 'foi' && intendedComplete === false && leavesOut == null,
    };
  });

  const end = held.findIndex(({ at }) => at.includes(newest));
  const now = held[end];
  const from = now !== undefined && now.listed && now.status !== NO_STATUS ? runStart(held, end, now.status) : null;
  const inRun = from === null ? [] : held.slice(from, end + 1).filter(({ isRegister, listed }) => isRegister || listed);
  const outside = held.filter((p, i) => i !== end && p.listed && !inRun.includes(p));

  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const { status } of outside) counts.set(status, (counts.get(status) ?? 0) + 1);
  return {
    since: from === null ? null : {
      from: held[from].vintage,
      lists: inRun.filter(({ listed, status }) => listed && status !== NO_STATUS).length,
      incomplete: inRun.filter(({ listed, isPartAskedFor }) => !listed && !isPartAskedFor).length,
      // An older part of a list that lacks the callsign could not have said.
      earliest: held.slice(0, from).every(({ isRegister, isIncomplete, listed }) => !isRegister || (isIncomplete && !listed)),
    },
    before: [...counts].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1)),
    listed: outside.length,
    others: held.length - 1,
    last: outside[outside.length - 1]?.vintage ?? null,
  };
}

/**
 * The position of the first list in the unbroken run that ends at the newest.
 * @param {{ status: string, listed: boolean, isRegister: boolean, isIncomplete: boolean }[]} held
 * @param {number} end
 * @param {string} status
 * @returns {number}
 */
function runStart(held, end, status) {
  let start = end;
  for (let i = end - 1; i >= 0; i -= 1) {
    const p = held[i];
    if (p.listed && p.status === status) start = i;
    else if (p.listed ? p.status !== NO_STATUS : p.isRegister && !p.isIncomplete) break;
  }
  return start;
}
