// @ts-check
// v1 RELEASE PAGE BOOTSTRAP: re-mounts the shared header and footer. The
// page's content is written into it at deploy (see file-sections.js) and is
// not touched here, with one addition: a page reached from a callsign's page
// carries that callsign in its address, and says what the release records
// for it (see file-entry.js), and its links to the releases either side
// carry the callsign on. With no callsign in the address nothing is
// fetched and the content stays exactly as served.

import { renderSiteBar, renderFooter, mountInto, SHARED_MODULE_BASE } from './shell.js';
import { ENTRY_CALLSIGN_MAX, entriesFor, renderEntry } from './file-entry.js';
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
 * @property {Pick<typeof import('../callsign.js'), 'shardNameFor'>} sharedCallsign
 * @property {Pick<typeof import('../ledger-query.js'), 'cleanCallsign'>} sharedLedger
 * @property {Pick<typeof import('../browser-query.js'), 'canonicalCallsign'>} sharedQuery
 */

/**
 * The shared pure modules, imported from the site root as the callsign page
 * imports them (see callsign-page.js for why each line is re-typed).
 * @returns {Promise<SharedModules>}
 */
async function loadSharedModules() {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- non-literal import() specifier types as any; re-typed by the JSDoc cast on this line
  const sharedCallsign = /** @type {typeof import('../callsign.js')} */ (await import(`./${SHARED_MODULE_BASE}callsign.js`));
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- non-literal import() specifier types as any; re-typed by the JSDoc cast on this line
  const sharedLedger = /** @type {typeof import('../ledger-query.js')} */ (await import(`./${SHARED_MODULE_BASE}ledger-query.js`));
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- non-literal import() specifier types as any; re-typed by the JSDoc cast on this line
  const sharedQuery = /** @type {typeof import('../browser-query.js')} */ (await import(`./${SHARED_MODULE_BASE}browser-query.js`));
  return { sharedCallsign, sharedLedger, sharedQuery };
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
    const manifest = /** @type {{ datasets: Parameters<typeof entriesFor>[1], shards: string[], legend: { statuses: Record<string, string> } }} */ (await fetchDataJson('datasets.json'));
    const shardNames = new Set(manifest.shards);
    /** @param {string} key @returns {Promise<{ h: string, i?: [number, string][] } | null>} the record held under exactly this key */
    const recordOf = async (key) => {
      const shard = /** @type {{ callsigns: Record<string, { h: string, i?: [number, string][] }> }} */ (await fetchDataJson(`${shared.sharedCallsign.shardNameFor(key, shardNames)}.json`));
      return Object.hasOwn(shard.callsigns, key) ? shard.callsigns[key] : null;
    };
    // As a lookup does: the form given, and failing that the callsign it is
    // a regional form of (MW7TEE is M7TEE). The block names the one found.
    let found = callsign;
    let record = await recordOf(callsign);
    if (record === null) {
      const core = shared.sharedQuery.canonicalCallsign(callsign);
      if (core !== null && core !== callsign) {
        const coreRecord = await recordOf(core);
        if (coreRecord !== null) { found = core; record = coreRecord; }
      }
    }
    return { section: renderEntry(found, entriesFor(pageName, manifest.datasets, record === null ? null : record.h, record?.i), manifest.legend.statuses), named: found };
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
  mountInto('sitebar', renderSiteBar('files'));
  mountInto('sitefooter', renderFooter());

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
