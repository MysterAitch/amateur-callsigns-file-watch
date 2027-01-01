// @ts-check
// v1 RELEASE PAGE BOOTSTRAP. The
// page's content is written into it at deploy (see file-sections.js) and is
// not touched here, with one addition: a page reached from a callsign's page
// carries that callsign in its address, and says what the release records
// for it (see file-entry.js), and its links to the releases either side
// carry the callsign on. With no callsign in the address nothing is
// fetched and the content stays exactly as served.

import { SHARED_MODULE_BASE } from './shell.js';
import { ENTRY_CALLSIGN_MAX, datesFor, entriesFor, renderEntry } from './file-entry.js';
import { releasePage, releasePageFinder } from './file-page-name.js';
import { carryCallsign } from './file-ref.js';

// The prefix-sharded static data, deployed at the root beside this page.
const DATA_BASE = `${SHARED_MODULE_BASE}callsign/data/`;

/** @param {string} rel @returns {Promise<unknown>} */
async function fetchDataJson(rel) {
  const res = await fetch(new URL(`${DATA_BASE}${rel}`, document.baseURI).toString(), { cache: 'no-cache' });
  if (!res.ok) throw new Error(`could not fetch ${rel} (HTTP ${res.status})`);
  const json = /** @type {unknown} */ (await res.json());
  return json;
}

/**
 * @typedef {object} SharedModules
 * @property {Pick<typeof import('../callsign.js'), 'answeringRecord' | 'shardNameFor'>} sharedCallsign
 * @property {Pick<typeof import('../callsign-events.js'), 'stripModel'>} sharedEvents
 * @property {Pick<typeof import('../ledger-query.js'), 'cleanCallsign'>} sharedLedger
 */
/** @typedef {import('../callsign-events.js').EventsMeta} EventsMeta */
/** @typedef {import('../callsign-events.js').EventRecord} EventRecord */
/** @typedef {import('./file-entry.js').EntryDate} EntryDate */

/**
 * The shared pure modules, imported from the site root as the callsign page
 * imports them (see callsign-page.js for why each is given its type).
 * @returns {Promise<SharedModules>}
 */
async function loadSharedModules() {
  const [sharedCallsign, sharedEvents, sharedLedger] = await Promise.all([
    /** @type {Promise<typeof import('../callsign.js')>} */ (import(`./${SHARED_MODULE_BASE}callsign.js`)),
    /** @type {Promise<typeof import('../callsign-events.js')>} */ (import(`./${SHARED_MODULE_BASE}callsign-events.js`)),
    /** @type {Promise<typeof import('../ledger-query.js')>} */ (import(`./${SHARED_MODULE_BASE}ledger-query.js`)),
  ]);
  return { sharedCallsign, sharedEvents, sharedLedger };
}

/**
 * The dates the release gives for a callsign it lists: none, without asking
 * for the callsign's dates, where the release gives none for any callsign;
 * and null where they could not be read, which is not the same.
 * @param {string} callsign  the one the callsign's record is held under
 * @param {string} pageName
 * @param {EventsMeta | null} meta  null when it could not be fetched
 * @param {Parameters<typeof releasePageFinder>[0]} held  the list of files held
 * @param {SharedModules} shared
 * @returns {Promise<EntryDate[] | null>}
 */
async function releaseDates(callsign, pageName, meta, held, shared) {
  if (meta === null) return null;
  const pageOf = releasePageFinder(held);
  try {
    if (!meta.datasets.some((file) => pageOf(file) === pageName)) return [];
    const shard = /** @type {{ callsigns: Record<string, EventRecord> }} */ (await fetchDataJson(`events/${shared.sharedCallsign.shardNameFor(callsign, new Set(meta.shards))}.json`));
    if (!Object.hasOwn(shard.callsigns, callsign)) return [];
    return datesFor(pageName, shared.sharedEvents.stripModel(shard.callsigns[callsign], meta), pageOf);
  } catch {
    return null;
  }
}

/**
 * What the release records for a cleaned callsign, read from the list of
 * files and the one shard the callsign's prefix picks.
 * @param {string} callsign  cleaned
 * @param {string} pageName
 * @param {SharedModules} shared
 * @returns {Promise<{ section: HTMLElement, named: string }>} the block, and the callsign it names
 */
async function entrySection(callsign, pageName, shared) {
  try {
    // Asked for with the list of files, and allowed to fail by itself: what
    // the release records can be said without its dates.
    const metaPending = fetchDataJson('events/meta.json').then((json) => /** @type {EventsMeta} */ (json), () => null);
    const manifest = /** @type {{ datasets: Parameters<typeof entriesFor>[1], shards: string[], legend: { statuses: Record<string, string> } }} */ (await fetchDataJson('datasets.json'));
    const shardNames = new Set(manifest.shards);
    /** @typedef {Pick<import('../callsign.js').CallsignRecord, 'h' | 'i' | 'o'>} Held */
    /** @param {string} key @returns {Promise<Held | null>} the record held under exactly this key */
    const recordOf = async (key) => {
      const shard = /** @type {{ callsigns: Record<string, Held> }} */ (await fetchDataJson(`${shared.sharedCallsign.shardNameFor(key, shardNames)}.json`));
      return Object.hasOwn(shard.callsigns, key) ? shard.callsigns[key] : null;
    };
    // The record a lookup shows, so that the two never disagree. The block
    // names the callsign it is for.
    const { key, record } = await shared.sharedCallsign.answeringRecord(callsign, recordOf);
    const found = key ?? callsign;
    // A file of this release can have the callsign only in another form. Only
    // then is that form's record asked for, and its mark is the file's.
    /** @type {Map<number, { form: string, marker: string }>} */
    const otherForms = new Map();
    for (const [form, positions] of Object.entries(record?.o ?? {})) {
      const here = positions.filter((at) => !otherForms.has(at) && releasePage(manifest.datasets[at]) === pageName);
      if (here.length === 0) continue;
      const other = await recordOf(form);
      if (other === null) throw new Error(`${found} is said to be listed as ${form}, which has no record`);
      for (const at of here) otherForms.set(at, { form, marker: other.h.charAt(at) });
    }
    const entries = entriesFor(pageName, manifest.datasets, record === null ? null : record.h, record?.i, otherForms);
    // The dates are kept under the form that the release lists.
    const listed = (entries ?? []).filter((entry) => entry.marker !== '.').map((entry) => entry.form ?? found);
    const datedAs = listed.includes(found) ? found : listed[0];
    const dates = datedAs === undefined ? [] : await releaseDates(datedAs, pageName, await metaPending, manifest.datasets, shared);
    return { section: renderEntry(found, entries, manifest.legend.statuses, dates), named: found };
  } catch {
    // Data that cannot be fetched or is not the expected shape: say that it
    // could not be checked, and never that the callsign is not listed.
    return { section: renderEntry(callsign, null, {}), named: callsign };
  }
}

/**
 * The page's entry point. The shared-module loader is a parameter only so the
 * tests can hand in the same modules by static import (see callsign-page.js).
 * @param {() => Promise<SharedModules>} [loadShared]
 */
export async function initFilePage(loadShared = loadSharedModules) {
  const typed = new URLSearchParams(window.location.search).get('c');
  const summary = document.querySelector('.file-page .file-summary');
  // Nothing a callsign could be made of: nothing is loaded for it.
  if (typed === null || summary === null || !/[A-Za-z0-9]/.test(typed)) return;

  let shared;
  try {
    shared = await loadShared();
  } catch {
    return;
  }
  // The same cleaning as a lookup: upper case, then letters, digits, and
  // slashes only. Whatever is left is only ever set as text.
  const callsign = shared.sharedLedger.cleanCallsign(typed);
  if (callsign === '' || callsign.length > ENTRY_CALLSIGN_MAX) return;

  // Some hosts serve file-x.html at /file-x as well.
  const last = window.location.pathname.split('/').pop() ?? '';
  const pageName = last.endsWith('.html') ? last : `${last}.html`;
  const { section, named } = await entrySection(callsign, pageName, shared);
  summary.after(section);
  // The releases either side are the same question asked of another release,
  // so they are reached for the callsign this page named. Held or not: a
  // callsign this release does not list may be listed by the next.
  carryCallsign(document, named, '.file-page .file-step a');
}

if (typeof document !== 'undefined' && document.querySelector('main[data-page="file"]') !== null) {
  void initFilePage();
}
