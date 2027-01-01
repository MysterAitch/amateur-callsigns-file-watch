// @ts-check
// v1 CALLSIGN PAGE ORCHESTRATOR (issue #921): resolves ?c=<value> in-browser
// and renders the config-array sections (site/v1/callsign-sections.js) from the
// resolved model.
//
// It REUSES a set of pure data modules — shardNameFor / latestSummary /
// seenSummary / anatomyFigureParts / twinConflict from the callsign module,
// stripModel from the events module, cleanCallsign / canonicalCallsign from the
// query modules — loaded at runtime by dynamic import. Those modules are shared
// with the legacy tree but the v1 surface is SELF-CONTAINED: they are deployed
// at the site ROOT beside this page (see src/ci/build-v1-shared-modules.ts), so
// the import base is the page's own directory. The one deploy-layout constant,
// SHARED_MODULE_BASE, lives in site/v1/shell.js; the tests mock it. The shared
// module's own page-init is inert here: the v1 page marks itself
// main[data-page="callsign-v1"], which the legacy init guard never matches.
//
// Fetch order: everything that does not depend on an earlier answer is asked for
// at once, since each wait costs a phone on a slow network about half a second.
// So the shared modules, datasets.json, events/meta.json, and holdings.json go
// first, then the two shards they name. The page is drawn once, when all have
// answered; without the event files it is drawn with no event dates.

import { mountInto, SHARED_MODULE_BASE } from './shell.js';
import { fill, renderBreadcrumb } from './page-parts.js';
import { V1_COPY } from './copy.js';
import { buildCallsignModel, renderCallsignSections, typedPiecesOf, lookalikesOf, contestListingFor, visitorHomeCallsign, describeLookupInput, callsignPageTitle, boundedQuery, lookupShape, lookupLabel, syncScrollerFocus, holdStateInView } from './callsign-sections.js';
import { suffixInSeries } from './suffix-series.js';
import { wireTermPopovers } from './glossary.js';

// The prefix-sharded static data, deployed at the root beside this page.
const DATA_BASE = `${SHARED_MODULE_BASE}callsign/data/`;

/** @param {string} rel @returns {Promise<{ json: unknown, bytes: number }>} */
async function fetchDataJson(rel) {
  const res = await fetch(new URL(`${DATA_BASE}${rel}`, document.baseURI).toString(), { cache: 'no-cache' });
  if (!res.ok) throw new Error(`could not fetch ${rel} (HTTP ${res.status})`);
  const text = await res.text();
  return { json: JSON.parse(text), bytes: text.length };
}

/**
 * A data file the page can do without: null where it cannot be read.
 * @param {string} rel
 * @returns {Promise<unknown>}
 */
async function fetchOptionalJson(rel) {
  try {
    return (await fetchDataJson(rel)).json;
  } catch {
    return null;
  }
}

// How long a lookup may take before the page says that it is still going.
const SLOW_LOOKUP_MS = 8000;

/** The ?c= (or ?q=/?callsign=) parameter, matching the deep-link convention. */
function paramCallsign() {
  const params = new URLSearchParams(window.location.search);
  return params.get('c') ?? params.get('q') ?? params.get('callsign') ?? '';
}

/**
 * Keep the entered callsign in the lookup box on EVERY resolution path. A GET
 * submit reloads the page fresh, so without this the input reverts to its
 * placeholder — and after a not-found (or an invalid form, or a shard-fetch
 * failure) the reader would have to retype the whole callsign just to fix a
 * typo. Setting the value at entry, before any resolution runs,
 * means no downstream outcome can discard the input: the typed callsign is
 * always there to edit in place (issue #921). A box that already holds text is
 * left alone: the reader began the next lookup before this script arrived.
 * Exported so the rule is testable on its own. The trimmed typed form is kept as-is (the field renders it
 * upper-case via CSS); an empty parameter leaves the placeholder showing.
 * @param {Document} doc
 * @param {string} typed
 */
export function preserveLookupInput(doc, typed) {
  const input = doc.getElementById('csq');
  if (input === null || !(input instanceof HTMLInputElement)) return;
  const value = typed.trim();
  if (value !== '' && input.value === '') input.value = value;
}

/**
 * The breadcrumb trail: "Home → Look up" until something has been looked up,
 * then the looked-up key (bounded, as the heading shows it) as the last crumb,
 * so the trail, the heading, and the status line name the same string.
 * @param {string | null} lookedUp  null before a lookup, or when nothing was entered
 * @returns {{ label: string, href?: string }[]}
 */
export function lookupBreadcrumb(lookedUp) {
  const home = { label: V1_COPY.journeys.home, href: 'index.html' };
  if (lookedUp === null || lookedUp === '') return [home, { label: V1_COPY.journeys.lookup }];
  return [home, { label: V1_COPY.journeys.lookup, href: 'callsign.html' }, { label: boundedQuery(lookedUp).text }];
}

/**
 * The newest register list the site names, from the build-derived holdings
 * manifest (latestRegister, chosen in src/ci/build-home-holdings.ts) - read, never
 * re-decided here. Null when it cannot be fetched or has not the expected shape;
 * the page then says the currency could not be checked rather than guessing.
 * @returns {Promise<{ vintage: string, records: number } | null>}
 */
async function fetchNewestRegister() {
  try {
    const res = await fetch(new URL(`${SHARED_MODULE_BASE}holdings.json`, document.baseURI).toString(), { cache: 'no-cache' });
    if (!res.ok) return null;
    const json = /** @type {unknown} */ (await res.json());
    if (json === null || typeof json !== 'object' || !('latestRegister' in json)) return null;
    const r = /** @type {{ latestRegister: unknown }} */ (json).latestRegister;
    if (r === null || typeof r !== 'object') return null;
    const { vintage, records } = /** @type {{ vintage?: unknown, records?: unknown }} */ (r);
    return typeof vintage === 'string' && typeof records === 'number' ? { vintage, records } : null;
  } catch {
    return null;
  }
}

/**
 * Keeps each dial's scale open at its state terminus (holdStateInView) and
 * re-checks after layout, and on every resize, whether it scrolls and so should
 * take keyboard focus (syncScrollerFocus).
 * @param {Document} doc
 */
function syncDialFocus(doc) {
  const scrollers = [...doc.querySelectorAll('.dial-scroll')];
  const reopeners = scrollers.map((scroller) => holdStateInView(scroller));
  const sync = () => {
    for (const reopen of reopeners) reopen();
    for (const scroller of scrollers) syncScrollerFocus(scroller);
  };
  sync();
  window.addEventListener('resize', sync);
}

/**
 * @typedef {object} SharedModules
 * @property {typeof import('../callsign.js')} sharedCallsign
 * @property {typeof import('../callsign-events.js')} sharedEvents
 * @property {typeof import('../browser-query.js')} sharedQuery
 * @property {typeof import('../ledger-query.js')} sharedLedger
 * @property {typeof import('../prefix-country.js')} sharedPrefix
 */

/**
 * The shared pure modules, dynamically imported from the site root (see the
 * header), all at once. A non-literal import() specifier resolves to `any` - a
 * TypeScript limitation, not a value we can narrow - so each is asserted to its
 * known static type, which restores full type-checking at every call site.
 * @returns {Promise<SharedModules>}
 */
async function loadSharedModules() {
  const [sharedCallsign, sharedEvents, sharedQuery, sharedLedger, sharedPrefix] = await Promise.all([
    /** @type {Promise<typeof import('../callsign.js')>} */ (import(`./${SHARED_MODULE_BASE}callsign.js`)),
    /** @type {Promise<typeof import('../callsign-events.js')>} */ (import(`./${SHARED_MODULE_BASE}callsign-events.js`)),
    /** @type {Promise<typeof import('../browser-query.js')>} */ (import(`./${SHARED_MODULE_BASE}browser-query.js`)),
    /** @type {Promise<typeof import('../ledger-query.js')>} */ (import(`./${SHARED_MODULE_BASE}ledger-query.js`)),
    /** @type {Promise<typeof import('../prefix-country.js')>} */ (import(`./${SHARED_MODULE_BASE}prefix-country.js`)),
  ]);
  return { sharedCallsign, sharedEvents, sharedQuery, sharedLedger, sharedPrefix };
}

/**
 * The page's entry point. The shared-module loader is a parameter only so the
 * tests can hand in the same modules by static import: the bundler that runs
 * them cannot resolve a variable import() path that climbs a directory.
 * @param {() => Promise<SharedModules>} [loadShared]
 */
export async function initCallsignPageV1(loadShared = loadSharedModules) {
  // This script is running, so the page need not say that it is not. From here
  // on a failure is said by the lookup itself.
  document.getElementById('not-started')?.remove();
  // The page's own title, as served; a lookup prefixes the callsign to it.
  const baseTitle = document.title;
  const typed = paramCallsign();
  // Retain the entered callsign in the search box up front, so no resolution
  // outcome below (found, not-found, invalid or fetch failure) can leave the
  // reader with an emptied field (issue #921).
  preserveLookupInput(document, typed);

  const root = document.getElementById('sections');
  const status = document.getElementById('lookup-status');
  if (root === null) return;

  // An empty query keeps the page's static instruction; nothing is repeated in
  // the status line.
  if (typed.trim() === '') return;
  // From here the reader has asked, so the page no longer tells them to.
  document.getElementById('lookup-prompt')?.remove();
  const entered = boundedQuery(typed.trim().toUpperCase()).text;
  /** @param {string} sentence */
  const say = (sentence) => { if (status !== null) status.textContent = fill(sentence, { entered }); };
  say(V1_COPY.callsign.lookup.statusLookingUp);
  const stillGoing = setTimeout(() => { say(V1_COPY.callsign.lookup.statusStillLookingUp); }, SLOW_LOOKUP_MS);

  try {
    const newestRegisterPending = fetchNewestRegister();
    const eventMetaPending = fetchOptionalJson('events/meta.json');
    const [shared, manifestFile] = await Promise.all([loadShared(), fetchDataJson('datasets.json')]);
    const manifest = /** @type {import('../callsign.js').ShardManifest} */ (manifestFile.json);
    const { sharedCallsign, sharedEvents, sharedQuery, sharedLedger, sharedPrefix } = shared;
    const { shardNameFor, latestSummary, seenSummary, anatomyFigureParts, twinConflict } = sharedCallsign;
    const { stripModel } = sharedEvents;
    const { canonicalCallsign, callsignParts, callsignTextFlags } = sharedQuery;
    const { cleanCallsign, FLAG_NOTES: flagNotes, segmentsText } = sharedLedger;

    // What was typed against what will be looked up: the heading, breadcrumb,
    // status line, and tab title all name the looked-up key once the lookup
    // has an answer, and the page says what the cleaning left out or changed
    // rather than doing it silently.
    const input = describeLookupInput(typed, cleanCallsign);
    const cleaned = input.lookedUp;
    /** @param {string} label */
    const nameTheLookup = (label) => {
      document.title = callsignPageTitle(label, baseTitle);
      mountInto('breadcrumb', renderBreadcrumb(lookupBreadcrumb(label)));
    };

    if (lookupShape(cleaned) === 'empty') {
      // Nothing survives the cleaning rule but perhaps a "/", so there is no key
      // to look up and no shard to ask: say so rather than report a miss.
      const model = buildCallsignModel({ res: { key: null, record: null, cleaned, typed, input }, manifest, eventRecord: null, eventMeta: null, latestSummary, seenSummary, anatomyFigureParts, twinConflict, stripModel });
      root.textContent = '';
      renderCallsignSections(/** @type {HTMLElement} */ (root), model);
      nameTheLookup(lookupLabel(input));
      if (status !== null) status.textContent = V1_COPY.callsign.lookup.statusNothingToLookUp;
      return;
    }
    const shardNames = new Set(manifest.shards);
    const eventMeta = /** @type {import('../callsign-events.js').EventsMeta | null} */ (await eventMetaPending);
    /** @type {(callsign: string) => Promise<import('../callsign-events.js').EventRecord | null | undefined>} */
    const eventRecordOf = async (callsign) => {
      if (eventMeta === null) return undefined;
      try {
        const file = /** @type {{ callsigns: Record<string, import('../callsign-events.js').EventRecord> }} */ ((await fetchDataJson(`events/${shardNameFor(callsign, new Set(eventMeta.shards))}.json`)).json);
        return Object.hasOwn(file.callsigns, callsign) ? file.callsigns[callsign] : null;
      } catch {
        return undefined;
      }
    };
    // Asked for before it is known whether the callsign is held: nearly every
    // lookup that is held needs it, and waiting to be sure costs those a turn.
    const eventRecordPending = eventRecordOf(cleaned);
    /** @type {Map<string, Promise<Record<string, import('../callsign.js').CallsignRecord>>>} */
    const shardsAsked = new Map();
    /** @param {string} name */
    const callsignsIn = (name) => {
      const asked = shardsAsked.get(name) ?? fetchDataJson(`${name}.json`).then(({ json }) => /** @type {{ callsigns: Record<string, import('../callsign.js').CallsignRecord> }} */ (json).callsigns);
      shardsAsked.set(name, asked);
      return asked;
    };
    // viaRendering is true when the form resolved only via its regional-rendering
    // core — the fast-answer note names it so the reader knows which record answered.
    /** @type {(callsign: string) => Promise<{ key: string | null, record: import('../callsign.js').CallsignRecord | null, viaRendering: boolean }>} */
    const recordOf = async (callsign) => {
      const own = await callsignsIn(shardNameFor(callsign, shardNames));
      if (Object.hasOwn(own, callsign)) return { key: callsign, record: own[callsign], viaRendering: false };
      const core = canonicalCallsign(callsign);
      if (core !== null && core !== callsign) {
        const others = await callsignsIn(shardNameFor(core, shardNames));
        if (Object.hasOwn(others, core)) return { key: core, record: others[core], viaRendering: true };
      }
      return { key: null, record: null, viaRendering: false };
    };
    const { key, record, viaRendering } = await recordOf(cleaned);

    // On a miss, the callsigns the entry could be with a letter O for the number
    // 0, and the like: only those that are held, since any word can look like
    // one. Not being able to tell costs the offer, never the answer.
    const lookalikes = record !== null ? [] : (await Promise.all(lookalikesOf(cleaned, callsignParts).map(async (like) => {
      if (contestListingFor(callsignParts(like.callsign), manifest) !== null) return [like];
      try {
        return (await recordOf(like.callsign)).record === null ? [] : [like];
      } catch {
        return [];
      }
    }))).flat();
    // Letters alone, at the lengths the build indexes suffixes by. Not being
    // able to read the index costs what it would have said, never the answer.
    const { withSuffix, inSeries } = record !== null || !/^[A-Z]{2,4}$/.test(cleaned) ? { withSuffix: null, inSeries: null } : await fetchDataJson(`suffixes/${cleaned[0]}.json`).then(({ json }) => {
      const { suffixes, inSeries: bySeries } = /** @type {{ suffixes: Record<string, string[]>, inSeries?: import('./suffix-series.js').InSeries }} */ (json);
      return { withSuffix: Object.hasOwn(suffixes, cleaned) ? suffixes[cleaned] : [], inSeries: cleaned.length === 3 ? bySeries ?? null : null };
    }, () => ({ withSuffix: null, inSeries: null }));
    const res = { key, record, cleaned, typed, viaRendering, input, lookalikes, withSuffix, suffixSeries: inSeries === null ? null : suffixInSeries(cleaned, inSeries, manifest, eventMeta?.seriesIntro) };

    // The event dates, of the callsign that answered. Undefined where a file
    // they need could not be read: the page is then drawn as if it had none.
    const eventRecord = key === null ? undefined : await (key === cleaned ? eventRecordPending : eventRecordOf(key));

    // The international table is asked for only when there is a prefix to
    // place: the one before a slash where there is no record, or the opening
    // of a visitor's home callsign, held or typed, or of a callsign that is
    // not from the UK. Failing to fetch it costs the one sentence it would
    // have added, never the answer.
    /** @type {{ holder: string, covered: string } | null} */
    let prefixHolder = null;
    const visitor = visitorHomeCallsign(record);
    const held = visitor !== null && !visitor.unusual ? visitor.home : null;
    const typedPieces = typedPiecesOf(cleaned, manifest.temporarySuffixes, callsignParts);
    const foreignPrefix = record === null ? typedPieces.prefix ?? typedPieces.visitorHome ?? typedPieces.abroad : held;
    if (foreignPrefix !== null) {
      try {
        const table = /** @type {{ series: { series: string, allocated_to: string }[] }} */ ((await fetchDataJson('itu-series.json')).json);
        // Read by its first two characters at most: the sentence this feeds
        // says "every series beginning ...", which is true of one or two
        // characters and not of three (a series contains EAB; none begins so).
        prefixHolder = sharedPrefix.holderOfPrefix(foreignPrefix.slice(0, 2), table.series);
        // The holder of G also holds series such as ZB. Named straight after
        // "UK amateur callsigns begin with ...", it would read as a
        // contradiction.
        if (record === null && typedPieces.abroad !== null && prefixHolder?.holder === sharedPrefix.holderOfPrefix('G', table.series)?.holder) prefixHolder = null;
      } catch {
        prefixHolder = null;
      }
    }

    const newestRegister = await newestRegisterPending;
    const model = buildCallsignModel({ res, manifest, eventRecord: eventRecord ?? null, eventMeta: eventRecord === undefined ? null : eventMeta, latestSummary, seenSummary, anatomyFigureParts, twinConflict, stripModel, newestRegister, callsignParts, callsignTextFlags, prefixHolder, flagNotes, segmentsText: /** @type {(segments: never[]) => string} */ (segmentsText) });
    root.textContent = '';
    renderCallsignSections(/** @type {HTMLElement} */ (root), model);
    // A regional rendering resolves to its core record: name the record shown.
    nameTheLookup(model.found ? model.key : lookupLabel(input));
    // Enhance the coined-term and provenance-chip popovers into a well-mannered
    // set (issue #921, B1); with the script off they remain plain <details>
    // disclosures that still open their definitions.
    wireTermPopovers(document);
    syncDialFocus(document);
    // The answer, or that nothing is held, is now on the page itself. The
    // status line is for a lookup in progress or one that failed; it does not
    // narrate which data file the page read.
    if (status !== null) status.textContent = '';
  } catch (err) {
    // Nothing was resolved, so the title and breadcrumb keep naming the page,
    // not a callsign the page could not look up. The alert says it once, in
    // words for the reader; the cause is for whoever opens the console.
    console.error('lookup failed:', err);
    if (status !== null) status.textContent = '';
    const alert = document.getElementById('lookup-alert');
    if (alert !== null) {
      alert.textContent = fill(V1_COPY.callsign.lookup.couldNotLookUp, { entered });
      alert.hidden = false;
    }
  } finally {
    clearTimeout(stillGoing);
  }
}

if (typeof document !== 'undefined' && document.querySelector('main[data-page="callsign-v1"]') !== null) {
  void initCallsignPageV1();
}
