// @ts-check
// v1 RELEASE PAGE BOOTSTRAP: re-mounts the shared header and footer. The
// page's content is written into it at deploy (see file-sections.js) and is
// not touched here, with one addition: a page reached from a callsign's page
// carries that callsign in its address, and says what the release records
// for it (see file-entry.js). With no callsign in the address nothing is
// fetched and the content stays exactly as served.

import { renderSiteBar, renderFooter, mountInto, SHARED_MODULE_BASE } from './shell.js';
import { ENTRY_CALLSIGN_MAX, entriesFor, renderEntry } from './file-entry.js';

// The prefix-sharded static data, deployed at the root beside this page.
const DATA_BASE = `${SHARED_MODULE_BASE}callsign/data/`;

/** @param {string} rel @returns {Promise<unknown>} */
async function fetchDataJson(rel) {
  const res = await fetch(new URL(`${DATA_BASE}${rel}`, document.baseURI).toString());
  if (!res.ok) throw new Error(`could not fetch ${rel} (HTTP ${res.status})`);
  const json = /** @type {unknown} */ (await res.json());
  return json;
}

/**
 * @typedef {object} SharedModules
 * @property {Pick<typeof import('../callsign.js'), 'shardNameFor'>} sharedCallsign
 * @property {Pick<typeof import('../ledger-query.js'), 'cleanCallsign'>} sharedLedger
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
  return { sharedCallsign, sharedLedger };
}

/**
 * What the release records for a cleaned callsign, read from the list of
 * files and the one shard the callsign's prefix picks.
 * @param {string} callsign  cleaned
 * @param {string} pageName
 * @param {SharedModules['sharedCallsign']} sharedCallsign
 * @returns {Promise<HTMLElement>}
 */
async function entrySection(callsign, pageName, sharedCallsign) {
  try {
    const manifest = /** @type {{ datasets: Parameters<typeof entriesFor>[1], shards: string[], legend: { statuses: Record<string, string> } }} */ (await fetchDataJson('datasets.json'));
    const shardName = sharedCallsign.shardNameFor(callsign, new Set(manifest.shards));
    const shard = /** @type {{ callsigns: Record<string, { h: string }> }} */ (await fetchDataJson(`${shardName}.json`));
    const history = Object.hasOwn(shard.callsigns, callsign) ? shard.callsigns[callsign].h : null;
    return renderEntry(callsign, entriesFor(pageName, manifest.datasets, history), manifest.legend.statuses);
  } catch {
    // Data that cannot be fetched or is not the expected shape: say that it
    // could not be checked, and never that the callsign is not listed.
    return renderEntry(callsign, null, {});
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
  if (typed === null || summary === null) return;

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

  const pageName = window.location.pathname.split('/').pop() ?? '';
  summary.after(await entrySection(callsign, pageName, shared.sharedCallsign));
}

if (typeof document !== 'undefined' && document.querySelector('main[data-page="file"]') !== null) {
  void initFilePage();
}
