// @ts-check
// v1 TIMELINE component (issues #932, #965, #966; ADR 0022): the event-time
// histograms + cumulative table + year scrubber. Event time leads — each bar is
// a count of dated events the record states fell in a year — and every figure
// names the publications and vintages that assert it (assertion time), so the
// two clocks never merge. All data-derived DOM is textContent, never innerHTML;
// the v1 surface links only to itself, so dataset and series names render as
// plain text.
//
// ONE RENDER IMPLEMENTATION. renderStatic() below is the component's single
// source of content: the deploy (src/ci/build-v1-history-static.ts) serialises
// it under the jsdom build backend into the page's served HTML. With no script
// the page carries the whole substance — every histogram with its data table,
// the cumulative figures for every year, and the full readout for the corpus's
// own "as at" instant — not a shell and not a promise.
//
// enhance() ADDS THE SCRUBBER over that existing DOM, and reads the per-year
// figures from data EMBEDDED IN THE STATIC HTML, never from a second fetch.
// Two consequences, both deliberate:
//   - the scrubbed view cannot state a number the served page does not carry,
//     because the numbers travel in the page and both views are filled by the
//     same fillReadout();
//   - an archived copy of this page is SELF-SUFFICIENT. Nothing links to
//     timeline.json, so a crawler has no reason to capture it; a page that
//     fetched it would scrub to nothing once archived.
// The embedded form is INDEX-ENCODED against the page's own kind, caveat and
// dataset tables (encodeReadoutData below): measured against this corpus that
// is ~28 KB where the whole manifest is ~88 KB, for the same figures.
//
// Scrubbing UPDATES VALUE NODES IN PLACE — the readout skeleton is emitted once
// by renderStatic and every later year refills its slots — rather than clearing
// a host and re-rendering it, so focus, listeners and assistive-technology
// context survive a scrub.

import { OFCOM_LETTERS, V1_COPY } from './copy.js';
import { el, svgEl } from './el.js';
import { caveatLinks, explainer, wireFoldLinks } from './history-common.js';
import { formatSeriesIntroMonth } from './day-in-words.js';
import { fill, inFigures, link, withLink } from './page-parts.js';
import { inlineTerm, wireTermPopovers } from './glossary.js';
import { bracketedDate } from './publication-name.js';

const EXPLAINER_ID = 'reading-this-timeline';

// The registry name this component's root carries (ADR 0022).
export const COMPONENT = 'timeline';

// Where the static render parks the figures the scrubber needs.
const EMBEDDED_ATTRIBUTE = 'data-readout';

/**
 * @typedef {import('./history-common.js').HistoryDataset} HistoryDataset
 * @typedef {import('./history-common.js').HistoryCaveat} HistoryCaveat
 */

/**
 * @typedef {object} TimelineBucket
 * @property {string} year
 * @property {Record<string, number>} perKind
 * @property {number} startsToDate
 * @property {number} activeReservations
 * @property {Array<[string, number]>} topSeries
 * @property {number[]} datasetIdxs
 * @property {string[]} caveatIds
 */

/**
 * @typedef {object} TimelineData
 * @property {number} schemaVersion
 * @property {string} asAt
 * @property {HistoryDataset[]} datasets
 * @property {{ id: string, label: string }[]} kinds
 * @property {HistoryCaveat[]} caveats
 * @property {SeriesStarts[]} [startsBySeries]
 * @property {Record<string, Array<[string, number]>>} histograms
 * @property {Record<string, number>} totals
 * @property {TimelineBucket[]} buckets
 */

/**
 * @typedef {object} SeriesStarts  a series with start dates from before it opened
 * @property {string} series
 * @property {string} opened  the month, as yyyy-mm
 * @property {number} count   callsigns dated before that month
 * @property {number} dated   callsigns with a start date
 * @property {{ year: string, before: number, after: number }[]} years  how many are dated before that month, and how many in it or after
 */

/**
 * Validate the untrusted manifest enough to render safely; null on a wrong shape
 * so the page degrades to its honest baseline rather than mis-rendering.
 * @param {unknown} parsed
 * @returns {TimelineData | null}
 */
export function parseTimeline(parsed) {
  if (parsed === null || typeof parsed !== 'object') return null;
  const d = /** @type {Record<string, unknown>} */ (parsed);
  if (!Array.isArray(d.buckets) || !Array.isArray(d.kinds) || !Array.isArray(d.datasets) || !Array.isArray(d.caveats)) return null;
  return /** @type {TimelineData} */ (parsed);
}

/**
 * The bucket the scrubber opens on: the corpus's latest PROVEN assertion year
 * (asAt), not the maximum event year — event dates run past today (future-dated
 * reservations, the odd outlier), so opening on the last bucket would anchor on
 * a year that has not happened. Mirrors anchorBucketIndex in build-timeline.ts.
 * @param {{ asAt: string, buckets: TimelineBucket[] }} data  the manifest or the
 *   embedded readout data — both carry the two fields the anchor is read from.
 * @returns {number}
 */
export function anchorIndex(data) {
  if (data.buckets.length === 0) return -1;
  const anchorYear = (data.asAt || '').slice(0, 4);
  const idx = data.buckets.findIndex((b) => b.year === anchorYear);
  if (idx !== -1) return idx;
  return anchorYear < data.buckets[0].year ? 0 : data.buckets.length - 1;
}

/**
 * The years this page reads "as at": the buckets up to and including the
 * anchor year, and none after it. Event dates run past the record's own as-at
 * instant (the live record states reservation-window ends as late as 2099), so
 * an unbounded slider spent over a third of its travel on years the record
 * cannot yet be "as at", every one repeating the same starts figure. The slider,
 * the cumulative table, the embedded payload and the charts' drawn span all
 * take their bound from here, so they cannot disagree about where time stops.
 * Events dated after the bound are not dropped: each chart states them in words
 * and its data table lists them (renderHistogram).
 * @template {{ asAt: string, buckets: TimelineBucket[] }} T
 * @param {T} data
 * @returns {T}
 */
export function boundToAsAt(data) {
  // Bound only when the as-at year is itself one of the years. A missing or
  // malformed as-at, or one outside the span, says nothing about where the
  // record's time stops, so every year stays; anchorIndex still chooses the
  // year the slider opens on.
  const anchorYear = (data.asAt || '').slice(0, 4);
  const anchor = data.buckets.findIndex((b) => b.year === anchorYear);
  if (anchor === -1) return data;
  return { ...data, buckets: data.buckets.slice(0, anchor + 1) };
}

// How many labels an axis may carry between its two ends, and the narrowest gap
// (as a share of the track) an interior label's centre may keep from either
// end. The end labels sit flush with the track's edges, so a centred interior
// label must clear a whole label width plus half its own. At the narrowest
// supported track (about 240 px) a four-digit year is 26 px wide: 0.12 left
// 2005 one pixel from a 2002 end label at 293 px, and 0.17 keeps a clear gap.
const AXIS_MAX_INTERIOR = 5;
const AXIS_MIN_GAP = 0.17;
const AXIS_STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];

/**
 * The years an axis over `years` labels: both ends, then round years between at
 * the smallest step that keeps the interior labels to a handful, dropping any
 * that would sit on top of an end label.
 * @param {string[]} years  consecutive years, ascending
 * @returns {{ year: string, index: number }[]}
 */
function axisTicks(years) {
  if (years.length === 0) return [];
  const first = Number(years[0]);
  const last = Number(years[years.length - 1]);
  if (years.length === 1) return [{ year: years[0], index: 0 }];
  const span = last - first;
  // Past the largest listed step, a power of ten keeps the count a handful.
  const step = AXIS_STEPS.find((s) => span / s <= AXIS_MAX_INTERIOR + 1)
    ?? 10 ** Math.ceil(Math.log10(span / (AXIS_MAX_INTERIOR + 1)));
  /** @type {{ year: string, index: number }[]} */
  const ticks = [{ year: years[0], index: 0 }];
  for (let y = Math.ceil((first + 1) / step) * step; y < last; y += step) {
    // The share at the label's own centre, where renderAxis places it.
    const share = (y - first + 0.5) / years.length;
    if (share < AXIS_MIN_GAP || 1 - share < AXIS_MIN_GAP) continue;
    ticks.push({ year: String(y), index: y - first });
  }
  ticks.push({ year: years[years.length - 1], index: years.length - 1 });
  return ticks;
}

/**
 * The year axis under a chart. Each label sits at the centre of its year's bar,
 * as a share of the track, so it stays under that bar at every width; the end
 * labels align to the track's edges rather than centring past them. Hidden from
 * assistive technology: the chart's accessible name states its span and the data
 * table carries every figure, so reading the tick labels out would only repeat.
 * @param {string[]} years
 * @param {string} [cls]  `hx-axis` for a whole chart, `hx-part-axis` for one part of one
 * @returns {HTMLElement | null}
 */
function renderAxis(years, cls = 'hx-axis') {
  const ticks = axisTicks(years);
  if (ticks.length === 0) return null;
  const axis = el('div', { class: cls });
  axis.setAttribute('aria-hidden', 'true');
  for (const { year, index } of ticks) {
    const label = el('span', null, year);
    if (index === 0) {
      label.className = 'hx-axis-start';
    } else if (index === years.length - 1) {
      label.className = 'hx-axis-end';
    } else {
      const centre = ((index + 0.5) / years.length) * 100;
      label.style.left = `${Number(centre.toFixed(3))}%`;
    }
    axis.appendChild(label);
  }
  return axis;
}

// ---------------------------------------------------------------------------
// The per-instant readout. The skeleton is emitted ONCE by the static render;
// every year — the anchor year at build, each scrubbed year in the browser —
// refills the same value nodes. Slots are addressed by a fixed `data-slot`
// name, so the build and the browser target the same elements by construction.

// The readout's value slots, in render order. Every slot is ALWAYS emitted, so
// a year with no leading series or no caveats hides its slot rather than
// removing it — the scrubber then only ever fills and unhides existing
// elements, never inserts from nothing (ADR 0022's content-vs-command
// protocol: null is a reversible hide at runtime, never a removal).
const READOUT_SLOTS = /** @type {const} */ ([
  // One level below the heading of the region the readout sits in (renderStatic
  // gives that region an h2), so the outline never skips a level.
  ['year', 'h3', 'tl-year'],
  // What a reader takes in at a glance: the headline numbers, the running
  // total drawn for every year with the chosen one marked, and two sets of
  // bars. A reader once had to read six sentences to find these figures.
  ['figures', 'div', 'tl-stats'],
  ['trend', 'figure', 'tl-trend'],
  ['activity', 'div', 'tl-breakdown'],
  ['series', 'div', 'tl-breakdown'],
]);

// The slots held in the readout's fold: the exact wording of what the headline
// figures count, the publications that state the year's events, and the
// caveats. They are the same record the figures above summarise, one click
// away rather than in the reader's path.
const READOUT_FOLD_SLOTS = /** @type {const} */ ([
  ['starts', 'p', 'tl-figure'],
  ['reservations', 'p', 'tl-figure'],
  // A <div>, not a <p>: the assertion line carries vintage popovers, which are
  // <details> — a start tag that implicitly ENDS an open paragraph, so as static
  // HTML the citations would reparse as siblings of the line rather than part
  // of it.
  ['assert', 'div', 'tl-assert'],
  ['caveats', 'p', 'hx-caveats tl-caveats'],
]);

/**
 * The empty readout skeleton: one element per slot, in reading order, with the
 * fold and its slots last.
 * @returns {HTMLElement}
 */
function readoutSkeleton() {
  const host = el('div', { class: 'tl-readout' });
  /** @param {HTMLElement} parent @param {readonly (readonly [string, string, string])[]} slots */
  const emit = (parent, slots) => {
    for (const [slot, tag, cls] of slots) {
      const node = el(tag, { class: cls });
      node.setAttribute('data-slot', slot);
      parent.appendChild(node);
    }
  };
  emit(host, READOUT_SLOTS);
  const fold = el('details', { class: 'tl-sources' });
  fold.appendChild(el('summary', null, V1_COPY.history.timeline.sourcesLabel));
  emit(fold, READOUT_FOLD_SLOTS);
  host.appendChild(fold);
  return host;
}

/**
 * What a kind of date is called: the same plain name a callsign's page gives
 * it, or the record's own label for a kind the site has no name for.
 * @param {{ id: string, label: string }} kind
 * @returns {string}
 */
function kindName(kind) {
  const names = /** @type {Record<string, string>} */ (V1_COPY.callsign.dates.kinds);
  return Object.hasOwn(names, kind.id) ? names[kind.id] : kind.label;
}

/** A share of `whole` as a CSS percentage, to three places; nothing of nothing is 0. */
const percentOf = (/** @type {number} */ part, /** @type {number} */ whole) =>
  (whole > 0 && part > 0 ? `${Number(((part / whole) * 100).toFixed(3))}%` : '0');

/**
 * A heading over labelled bars, each with its count: the bar is scaled to the
 * largest count shown, and the number beside it is the figure itself.
 * @param {string} heading
 * @param {[string, number][]} rows
 * @returns {Node[]}
 */
function barRows(heading, rows) {
  const largest = rows.reduce((max, [, n]) => Math.max(max, n), 0);
  const list = el('ul', { class: 'tl-rows' });
  for (const [label, n] of rows) {
    const li = el('li');
    li.appendChild(el('span', { class: 'tl-row-l' }, label));
    const track = el('span', { class: 'tl-row-bar' });
    const bar = el('span');
    bar.style.width = percentOf(n, largest);
    track.appendChild(bar);
    li.appendChild(track);
    li.appendChild(el('span', { class: 'tl-row-n' }, n.toLocaleString('en-GB')));
    list.appendChild(li);
  }
  return [el('h4', null, heading), list];
}

/**
 * The host's slot elements by name; missing where a host was not built by
 * readoutSkeleton (a page whose markup predates this shape), so filling
 * degrades to doing nothing for that slot rather than throwing.
 * @param {HTMLElement} host
 * @returns {Map<string, HTMLElement>}
 */
function readoutSlots(host) {
  /** @type {Map<string, HTMLElement>} */
  const slots = new Map();
  // Duck-typed on the attribute rather than `instanceof HTMLElement`: this runs
  // in the Node build too, where that constructor is not a global.
  for (const node of host.querySelectorAll('[data-slot]')) {
    const name = node.getAttribute('data-slot');
    if (name !== null) slots.set(name, /** @type {HTMLElement} */ (node));
  }
  return slots;
}

/**
 * Fill one slot: `null` children mean "not applicable" and hide the slot
 * reversibly, so the next year can unhide and refill it.
 * @param {Map<string, HTMLElement>} slots
 * @param {string} name
 * @param {(Node | string)[] | null} children
 */
function fillSlot(slots, name, children) {
  const node = slots.get(name);
  if (node === undefined) return;
  if (children === null) {
    node.replaceChildren();
    node.hidden = true;
    return;
  }
  node.replaceChildren(...children);
  node.hidden = false;
}

/**
 * @typedef {object} ReadoutData  what the readout needs to state one year — the
 *   subset of the manifest the static HTML embeds for the scrubber.
 * @property {string} asAt
 * @property {HistoryDataset[]} datasets
 * @property {{ id: string, label: string }[]} kinds
 * @property {HistoryCaveat[]} caveats
 * @property {TimelineBucket[]} buckets
 */

/**
 * Fill the readout for one bucket, in place. The ONLY function that writes the
 * readout's figures — the build calls it for the anchor year and the scrubber
 * calls it for every year, so an enhanced view cannot state a figure the served
 * page would not have stated for the same year.
 * @param {HTMLElement} host
 * @param {TimelineBucket} bucket
 * @param {ReadoutData} data
 */
export function fillReadout(host, bucket, data) {
  const copy = V1_COPY.history.timeline;
  const slots = readoutSlots(host);
  const kindLabels = new Map(data.kinds.map((k) => [k.id, kindName(k)]));
  const legend = new Map(data.caveats.map((c) => [c.id, c]));

  fillSlot(slots, 'year', [fill(copy.readoutAsAt, { year: bucket.year })]);

  fillSlot(slots, 'starts', [
    el('span', { class: 'tb d' }, 'derived'),
    ' ' + fill(copy.readoutStarts, {
      count: bucket.startsToDate.toLocaleString('en-GB'),
      subject: bucket.startsToDate === 1 ? 'callsign has' : 'callsigns have',
      year: bucket.year,
    }),
  ]);

  fillSlot(slots, 'reservations', [fill(copy.readoutReservations, {
    count: bucket.activeReservations.toLocaleString('en-GB'),
    subject: bucket.activeReservations === 1 ? 'callsign has' : 'callsigns have',
    year: bucket.year,
  })]);

  const kindEntries = Object.entries(bucket.perKind);

  /** @param {number} n @param {string} label */
  const stat = (n, label) => {
    const box = el('div', { class: 'tl-stat' });
    box.appendChild(el('b', { class: 'tl-stat-n' }, n.toLocaleString('en-GB')));
    box.appendChild(el('span', { class: 'tl-stat-l' }, label));
    return box;
  };
  // Two figures, and no count of "events this year": several kinds date the
  // same licence start from different fields, so their sum counted one licence
  // up to three times. The year's events are shown by kind, below.
  fillSlot(slots, 'figures', [
    stat(bucket.startsToDate, copy.statStarts),
    stat(bucket.activeReservations, copy.statReservations),
  ]);

  // The running total for every year the page can show, so the chosen year is
  // read against the whole run: bars after it are greyed, and its own is marked.
  const largestTotal = data.buckets.reduce((max, b) => Math.max(max, b.startsToDate), 0);
  const chosenIndex = data.buckets.findIndex((b) => b.year === bucket.year);
  const firstYear = data.buckets[0]?.year ?? bucket.year;
  const lastYear = data.buckets[data.buckets.length - 1]?.year ?? bucket.year;
  const trendBars = el('div', { class: 'tl-trend-bars' });
  trendBars.setAttribute('role', 'img');
  trendBars.setAttribute('aria-label', fill(copy.trendName, {
    caption: copy.trendCaption, first: firstYear, last: lastYear,
    count: bucket.startsToDate.toLocaleString('en-GB'), year: bucket.year,
  }));
  data.buckets.forEach((b, i) => {
    const bar = el('span', { class: i === chosenIndex ? 'tl-trend-bar chosen' : i > chosenIndex && chosenIndex !== -1 ? 'tl-trend-bar later' : 'tl-trend-bar' });
    bar.style.height = percentOf(b.startsToDate, largestTotal);
    trendBars.appendChild(bar);
  });
  // The chosen year, marked by where it is across the chart. A mark on the
  // year's own bar was a speck at the foot of the chart for an early year and
  // could not be told from the bars beside it for a late one.
  if (chosenIndex !== -1) {
    const mark = el('i', { class: 'tl-trend-mark' });
    mark.style.left = `${(chosenIndex / data.buckets.length) * 100}%`;
    mark.style.width = `${100 / data.buckets.length}%`;
    trendBars.appendChild(mark);
  }
  const trendAxis = el('div', { class: 'tl-trend-axis' });
  trendAxis.appendChild(el('span', null, firstYear));
  if (lastYear !== firstYear) trendAxis.appendChild(el('span', null, lastYear));
  fillSlot(slots, 'trend', [el('figcaption', null, copy.trendCaption), trendBars, trendAxis]);

  // The short names do not say that a start date is only the earliest to
  // survive; the year's caveats do, in the fold with the rest of the wording.
  fillSlot(slots, 'activity', kindEntries.length === 0 ? null : barRows(
    fill(copy.activityLabel, { year: bucket.year }),
    kindEntries.map(([kindId, n]) => [kindLabels.get(kindId) ?? kindId, n]),
  ));

  // Leading prefix series — plain text labels (series pages are not part of
  // the v1 surface yet, so the record names them without linking off-surface).
  fillSlot(slots, 'series', bucket.topSeries.length === 0 ? null : barRows(copy.seriesLabel, bucket.topSeries));

  // The assertion-time axis: which publications/vintages state this year's events.
  /** @type {(Node | string)[]} */
  const assert = [];
  if (bucket.datasetIdxs.length === 0) {
    assert.push(fill(copy.readoutAssertedNone, { year: bucket.year }));
  } else {
    assert.push(copy.readoutAssertedLead);
    bucket.datasetIdxs.forEach((idx, i) => {
      const dataset = data.datasets[idx];
      if (dataset === undefined) return;
      if (i > 0) assert.push('; ');
      const dated = dataset.vintage !== '';
      const { before, after } = bracketedDate(dataset.title);
      const span = el('span', null, dated ? `${before}vintage ` : dataset.title);
      if (dataset.key !== '') span.setAttribute('title', dataset.key);
      assert.push(span);
      if (dated) assert.push(inlineTerm('vintage', dataset.vintage), after);
    });
    assert.push('.');
  }
  fillSlot(slots, 'assert', assert);

  const caveats = caveatLinks(bucket.caveatIds, legend, `#${EXPLAINER_ID}`, copy.readoutCaveats);
  fillSlot(slots, 'caveats', caveats === null ? null : [...caveats.childNodes]);
}

/**
 * Render one bucket's readout into a host, building the skeleton first where
 * the host is empty. Kept for callers that want a readout on its own.
 * @param {HTMLElement} host
 * @param {TimelineBucket} bucket
 * @param {ReadoutData} data
 */
export function renderReadout(host, bucket, data) {
  if (readoutSlots(host).size === 0) host.replaceChildren(...readoutSkeleton().childNodes);
  fillReadout(host, bucket, data);
}

// ---------------------------------------------------------------------------
// The embedded readout data: the figures the scrubber needs, travelling IN the
// static HTML rather than in a second fetch (ADR 0022). Encoded positionally and
// INDEX-ENCODED against the page's own kind/caveat/dataset tables, because an
// attribute value pays six bytes for every quotation mark the serialiser
// escapes — the compact form is roughly a third of the manifest for the same
// figures. It is plain JSON, never a bespoke grammar: a series prefix or a
// publication title carrying a separator character can therefore never split a
// record.

/**
 * @param {ReadoutData} data
 * @returns {string}
 */
export function encodeReadoutData(data) {
  const kindIds = data.kinds.map((k) => k.id);
  const caveatIdx = new Map(data.caveats.map((c, i) => [c.id, i]));
  return JSON.stringify([
    data.asAt,
    data.datasets.map((d) => [d.key, d.vintage, d.title]),
    data.kinds.map((k) => [k.id, k.label]),
    data.caveats.map((c) => [c.id, c.label, c.gloss]),
    data.buckets.map((b) => [
      b.year,
      b.startsToDate,
      b.activeReservations,
      kindIds.map((id) => b.perKind[id] ?? 0),
      b.topSeries,
      b.datasetIdxs,
      b.caveatIds.map((id) => caveatIdx.get(id) ?? -1).filter((i) => i >= 0),
    ]),
  ]);
}

/** @param {unknown} v @returns {string} */
const asString = (v) => (typeof v === 'string' ? v : '');
/** A finite number, or null where the value is not one — never a stand-in zero.
 * @param {unknown} v @returns {number | null} */
const asNumber = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
/** @param {unknown} v @returns {unknown[]} */
const asArray = (v) => (Array.isArray(v) ? v : []);

/**
 * Decode the embedded payload.
 *
 * Every field is VALIDATED rather than coerced, and a value that is not what it
 * should be rejects the whole payload rather than standing in for it. Coercing a
 * missing count to zero, or a missing citation index to the first publication,
 * would put a WRONG FIGURE or a WRONG SOURCE in front of a reader — worse than
 * no scrubber at all, because the static readout beneath is intact and correct.
 * Returning null degrades the page to exactly that.
 * @param {string} json
 * @returns {ReadoutData | null}
 */
export function decodeReadoutData(json) {
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length < 5) return null;
  const kinds = asArray(parsed[2]).map((k) => ({ id: asString(asArray(k)[0]), label: asString(asArray(k)[1]) }));
  const caveats = asArray(parsed[3]).map((c) => ({
    id: asString(asArray(c)[0]),
    label: asString(asArray(c)[1]),
    gloss: asString(asArray(c)[2]),
  }));
  const datasets = asArray(parsed[1]).map((d) => ({
    key: asString(asArray(d)[0]),
    vintage: asString(asArray(d)[1]),
    title: asString(asArray(d)[2]),
  }));

  /** @type {TimelineBucket[]} */
  const buckets = [];
  for (const raw of asArray(parsed[4])) {
    const b = asArray(raw);
    const startsToDate = asNumber(b[1]);
    const activeReservations = asNumber(b[2]);
    const year = asString(b[0]);
    if (year === '' || startsToDate === null || activeReservations === null) return null;

    /** @type {Record<string, number>} */
    const perKind = {};
    const counts = asArray(b[3]);
    for (let i = 0; i < counts.length; i += 1) {
      const n = asNumber(counts[i]);
      const kind = kinds[i];
      if (n === null) return null;
      if (kind !== undefined && n !== 0) perKind[kind.id] = n;
    }

    /** @type {Array<[string, number]>} */
    const topSeries = [];
    for (const s of asArray(b[4])) {
      const series = asString(asArray(s)[0]);
      const n = asNumber(asArray(s)[1]);
      if (series === '' || n === null) return null;
      topSeries.push([series, n]);
    }

    // A citation index that does not resolve is dropped rather than guessed at:
    // naming the wrong publication is the one failure this surface must not
    // have. The static readout already carries the correct citations.
    /** @type {number[]} */
    const datasetIdxs = [];
    for (const idx of asArray(b[5])) {
      const i = asNumber(idx);
      if (i === null) return null;
      if (datasets[i] !== undefined) datasetIdxs.push(i);
    }

    /** @type {string[]} */
    const caveatIds = [];
    for (const idx of asArray(b[6])) {
      const i = asNumber(idx);
      if (i === null) return null;
      const caveat = caveats[i];
      if (caveat !== undefined && caveat.id !== '') caveatIds.push(caveat.id);
    }

    buckets.push({ year, startsToDate, activeReservations, perKind, topSeries, datasetIdxs, caveatIds });
  }
  if (buckets.length === 0) return null;
  return { asAt: asString(parsed[0]), datasets, kinds, caveats, buckets };
}

// How long to wait after the last scrub before announcing, so dragging the
// slider does not queue one announcement per step.
const ANNOUNCE_DELAY_MS = 400;

// The address parameter that keeps the scrubbed year, so a year can be linked,
// bookmarked and survive a reload.
const YEAR_PARAM = 'year';

/**
 * The bucket the address asks for, or -1 when it names none, names something
 * that is not a year, or names a year outside the scrubbable span. In each of
 * those cases the slider opens on the as-at year, exactly as it does for an
 * address without the parameter.
 * @param {TimelineBucket[]} buckets
 * @param {Location | undefined} location
 * @returns {number}
 */
function requestedIndex(buckets, location) {
  if (location === undefined) return -1;
  const wanted = new URLSearchParams(location.search).get(YEAR_PARAM);
  if (wanted === null || !/^\d{4}$/.test(wanted)) return -1;
  return buckets.findIndex((b) => b.year === wanted);
}

/**
 * Add the year slider ABOVE the readout the static render already carries, and
 * wire it to refill that readout in place. Nothing is cleared and nothing is
 * re-fetched: the readout element, its position and its slots are the ones the
 * page was served with.
 *
 * Accessibility follows the WAI-ARIA slider pattern: a native
 * `input[type=range]` whose `aria-valuetext` carries the YEAR (a bucket index
 * announced alone would be meaningless), and ONE controller-owned polite status
 * region that announces the AGGREGATE outcome, debounced. The readout itself is
 * deliberately NOT a live region — announcing every value node on every step
 * floods a screen reader.
 * @param {HTMLElement} slot   the scrubber slot from the static render
 * @param {ReadoutData} data
 * @returns {{ input: HTMLInputElement, readout: HTMLElement } | null}
 */
export function buildScrubber(slot, data) {
  const copy = V1_COPY.history.timeline;
  const readout = slot.querySelector('.tl-readout');
  const status = slot.querySelector('.tl-status');
  if (!(readout instanceof HTMLElement)) return null;

  const wrap = el('div', { class: 'tl-scrubber' });
  const label = el('label', null, copy.scrubberLabel);
  label.setAttribute('for', 'tl-range');
  wrap.appendChild(label);

  const input = /** @type {HTMLInputElement} */ (el('input'));
  input.id = 'tl-range';
  input.type = 'range';
  input.min = '0';
  input.max = String(Math.max(data.buckets.length - 1, 0));
  input.step = '1';
  const view = slot.ownerDocument.defaultView ?? undefined;
  const requested = requestedIndex(data.buckets, view?.location);
  const opening = requested !== -1 ? requested : Math.max(anchorIndex(data), 0);
  // An address naming a year the page did not open on must not go on claiming
  // it: drop the parameter, keeping every other part of the address.
  if (view !== undefined && requested === -1 && new URLSearchParams(view.location.search).has(YEAR_PARAM)) {
    try {
      const url = new URL(view.location.href);
      url.searchParams.delete(YEAR_PARAM);
      view.history.replaceState(view.history.state, '', url.toString());
    } catch {
      // Only the address is affected; the page opened on the as-at year.
    }
  }
  input.value = String(opening);
  input.setAttribute('aria-label', copy.scrubberLabel);
  wrap.appendChild(input);
  // On a phone the slider gives each year about two pixels, too few to stop on
  // the one next door.
  const steps = el('div', { class: 'tl-steps' });
  const previous = el('button', { type: 'button' }, copy.scrubberPrevious);
  const next = el('button', { type: 'button' }, copy.scrubberNext);
  steps.append(previous, next);
  wrap.appendChild(steps);
  readout.parentElement?.insertBefore(wrap, readout);

  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let settleTimer;
  /** @param {TimelineBucket} bucket */
  const render = (bucket) => {
    fillReadout(readout, bucket, data);
    input.setAttribute('aria-valuetext', fill(copy.readoutAsAt, { year: bucket.year }));
  };
  /**
   * Keep the settled year in the address. Written once a scrub settles rather
   * than on every step: a full drag crosses over a hundred years in a second or
   * two, and browsers throttle rapid history writes (WebKit throws a
   * SecurityError past about a hundred in a short window). Replace rather than
   * push, so Back does not step through every year dragged past. A refused
   * write costs only the address; the readout and announcement stand.
   * @param {TimelineBucket} bucket
   */
  const keepInAddress = (bucket) => {
    if (view === undefined) return;
    try {
      const url = new URL(view.location.href);
      url.searchParams.set(YEAR_PARAM, bucket.year);
      view.history.replaceState(view.history.state, '', url.toString());
    } catch {
      // The address is a convenience; the page is already showing the year.
    }
  };
  const show = () => {
    const idx = Math.min(Math.max(Number(input.value) | 0, 0), data.buckets.length - 1);
    const bucket = data.buckets[idx];
    if (bucket === undefined) return;
    render(bucket);
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      if (status !== null) {
        status.textContent = fill(copy.scrubberAnnouncement, {
          year: bucket.year,
          starts: bucket.startsToDate.toLocaleString('en-GB'),
          reservations: bucket.activeReservations.toLocaleString('en-GB'),
        });
      }
      keepInAddress(bucket);
    }, ANNOUNCE_DELAY_MS);
  };
  // The slider, the chart of totals, and the table of totals are three ways to
  // one year: each of the other two moves the slider and lets it do the rest.
  /** @param {number} idx */
  const moveTo = (idx) => {
    input.value = String(Math.min(Math.max(idx, 0), data.buckets.length - 1));
    show();
    markPlace();
  };
  // The slider always shows a year, so a row here is the current one and not
  // a choice that can be let go.
  const rows = pickableRows(slot.querySelector('.hx-data'), copy.rowPickTotals, (year) => {
    const idx = data.buckets.findIndex((b) => b.year === year);
    if (idx !== -1) moveTo(idx);
  }, 'aria-current');
  // The year's row in the table, and whether there is a year either side of it.
  // An end button is marked off, not disabled: disabling the button in use
  // loses a keyboard reader's place on the page.
  function markPlace() {
    const at = Number(input.value) | 0;
    rows.mark(data.buckets[at]?.year ?? null);
    previous.setAttribute('aria-disabled', String(at <= 0));
    next.setAttribute('aria-disabled', String(at >= data.buckets.length - 1));
  }
  /** @param {number} by */
  const stepBy = (by) => {
    const to = (Number(input.value) | 0) + by;
    if (data.buckets[to] !== undefined) moveTo(to);
  };
  previous.addEventListener('click', () => stepBy(-1));
  next.addEventListener('click', () => stepBy(1));
  input.addEventListener('input', () => { show(); markPlace(); });
  readout.classList.add('tl-live');
  readout.addEventListener('click', (event) => {
    const bars = event.target instanceof Element ? event.target.closest('.tl-trend-bars') : null;
    const box = bars?.getBoundingClientRect();
    if (!(event instanceof MouseEvent) || box === undefined || box.width <= 0) return;
    // By how far across the chart the tap is, so no bar has to be hit: the
    // earliest years' bars are too short to touch.
    moveTo(Math.floor(((event.clientX - box.left) / box.width) * data.buckets.length));
  });
  // Open without announcing: the reader has not moved anything yet. On the
  // as-at year the readout on screen is already the one the static HTML
  // carried; an address naming another year refills it once, silently.
  const openingBucket = data.buckets[opening];
  if (openingBucket !== undefined) {
    if (requested !== -1) render(openingBucket);
    else input.setAttribute('aria-valuetext', fill(copy.readoutAsAt, { year: openingBucket.year }));
  }
  markPlace();
  return { input, readout };
}

// ---------------------------------------------------------------------------
// The static per-kind histograms (the substance, complete without interaction).

// The smallest fill, as a share of the bar track, drawn for a year with any
// events at all (3 px of the 150 px track).
const MIN_BAR_PERCENT = 2;

// The most years one row of a chart holds on a narrow screen. A phone's track is
// about 293px, so 70 years get 4.2px each: a bar, and a gap that keeps it apart
// from its neighbours. The whole 124-year span in one row gave 2.4px and no gap,
// and neighbouring years fused into one block.
const PART_YEARS_MAX = 70;

/**
 * A chart's years in the rows it takes on a narrow screen: as few as hold them,
 * and as even as they divide, with any spare years in the earlier rows.
 * @template T
 * @param {T[]} drawn
 * @returns {T[][]}
 */
function chartParts(drawn) {
  const count = Math.ceil(drawn.length / PART_YEARS_MAX);
  /** @type {T[][]} */
  const parts = [];
  for (let i = 0, at = 0; i < count; i += 1) {
    const size = Math.ceil((drawn.length - at) / (count - i));
    parts.push(drawn.slice(at, at + size));
    at += size;
  }
  return parts;
}

// How many later years the "also dated after" line names before counting the
// rest. With the as-at year equal to the first year, every year of the span
// fell into one sentence of over a thousand characters.
const BEYOND_NAMED_MAX = 5;

/**
 * One sentence on where a chart's drawn events fall: how many, first and last
 * year with events, and the busiest year (the earliest, on a tie).
 * @param {Array<[string, number]>} drawn
 * @returns {string}
 */
function histogramSummary(drawn) {
  const copy = V1_COPY.history.timeline;
  const populated = drawn.filter(([, n]) => n > 0);
  if (populated.length === 0) return copy.histogramSummaryNone;
  let peak = populated[0];
  for (const entry of populated) if (entry[1] > peak[1]) peak = entry;
  const count = populated.reduce((sum, [, n]) => sum + n, 0);
  return fill(copy.histogramSummary, {
    count: count.toLocaleString('en-GB'),
    first: populated[0][0],
    last: populated[populated.length - 1][0],
    peak: peak[0],
    peakCount: peak[1].toLocaleString('en-GB'),
  });
}

/**
 * The later years for the "also dated after" line: the first few named, the
 * rest counted.
 * @param {Array<[string, number]>} beyond  later years with events, ascending
 * @returns {string}
 */
function beyondList(beyond) {
  const named = beyond.slice(0, BEYOND_NAMED_MAX).map(([year, n]) => `${n.toLocaleString('en-GB')} in ${year}`);
  const rest = beyond.slice(BEYOND_NAMED_MAX);
  if (rest.length === 0) return named.join(', ');
  const restCount = rest.reduce((sum, [, n]) => sum + n, 0);
  return `${named.join(', ')}, ${fill(V1_COPY.history.timeline.histogramBeyondMore, {
    count: restCount.toLocaleString('en-GB'),
    years: rest.length,
  })}`;
}

/**
 * A CSS bar chart over one kind's [year, count] series, with a year axis and a
 * data table as the accessible, complete content beneath. Colour is never the
 * sole cue — the table carries every figure.
 *
 * Bars are drawn up to `lastYear` (the record's as-at year, boundToAsAt) and no
 * further. Events dated after it are still counted in the caption total, listed
 * in the data table, and stated in a line under the chart, so the drawn span
 * never silently disagrees with the total above it.
 * @param {string} kindLabel
 * @param {Array<[string, number]>} series
 * @param {number} total
 * @param {string} [lastYear]  the last year to draw; omitted, every year is drawn
 * @param {{ firstYear?: string, note?: string }} [options]  `firstYear`: the
 *   first year to draw (see firstDrawnYear); `note`: one plain line under the
 *   caption saying what the chart's date is, or is not
 * @returns {HTMLElement}
 */
export function renderHistogram(kindLabel, series, total, lastYear, options = {}) {
  const copy = V1_COPY.history.timeline;
  const fig = el('figure', { class: 'hx-chart' });
  fig.appendChild(chartCaption(kindLabel, total));
  if (options.note !== undefined) fig.appendChild(el('p', { class: 'note hx-def' }, options.note));

  const words = chartWords(kindLabel, series, lastYear, options.firstYear);
  const { drawn } = words;
  const max = drawn.reduce((m, [, n]) => (n > m ? n : m), 0);
  const bars = el('div', { class: 'hx-bars' });
  bars.setAttribute('role', 'img');
  bars.setAttribute('aria-label', words.name);
  /** @param {HTMLElement} host @param {[string, number]} entry */
  const addBar = (host, [year, n]) => {
    const col = el('div', { class: 'hx-bar' });
    const fillEl = el('div', { class: 'hx-bar-fill' });
    // A year with events always shows: at a peak in the thousands a single
    // event rounds to 0% and drew nothing, which reads as non-observation.
    const share = max > 0 ? Math.round((n / max) * 100) : 0;
    fillEl.style.height = n > 0 ? `${Math.max(share, MIN_BAR_PERCENT)}%` : '0';
    if (n === 0) col.classList.add('zero');
    col.setAttribute('title', `${year}: ${n.toLocaleString('en-GB')} dated ${n === 1 ? 'event' : 'events'}`);
    // The year, for the page's script: a touch screen never shows a title.
    col.setAttribute('data-year', year);
    col.appendChild(fillEl);
    host.appendChild(col);
  };
  // A chart too long for one row of a phone is served in parts, every year in
  // exactly one of them. The stylesheet joins them into one row with one axis
  // where there is room, and stacks them, each over its own axis, where there is
  // not. One image and one name either way.
  const parts = chartParts(drawn);
  if (parts.length > 1) {
    bars.classList.add('split');
    for (const part of parts) {
      const partEl = el('div', { class: 'hx-part' });
      partEl.style.flexGrow = String(part.length);
      const partBars = el('div', { class: 'hx-part-bars' });
      for (const entry of part) addBar(partBars, entry);
      partEl.appendChild(partBars);
      const partAxis = renderAxis(part.map(([year]) => year), 'hx-part-axis');
      if (partAxis !== null) partEl.appendChild(partAxis);
      bars.appendChild(partEl);
    }
  } else {
    for (const entry of drawn) addBar(bars, entry);
  }
  const wrap = el('div', { class: 'hx-bars-wrap' });
  wrap.appendChild(bars);
  const axis = renderAxis(drawn.map(([year]) => year));
  if (axis !== null) wrap.appendChild(axis);
  fig.appendChild(wrap);
  for (const line of words.lines) fig.appendChild(line);
  fig.appendChild(dataTable(copy.histogramTable, ['dated events'], [series]));
  return fig;
}

/**
 * A chart's caption: what it shows, and its total across the whole record.
 * @param {string} label
 * @param {number} total
 * @returns {HTMLElement}
 */
function chartCaption(label, total) {
  const cap = el('figcaption');
  cap.append(label);
  cap.appendChild(el('span', { class: 'hx-total' }, fill(V1_COPY.history.timeline.histogramTotal, { count: total.toLocaleString('en-GB') })));
  return cap;
}

/**
 * What a year-axis chart says in words, for every form it is drawn in: the
 * years it draws, its accessible name, and the visible lines beneath it. Events
 * outside the drawn years are never dropped silently - those before it and
 * those after it each get a line, and the data table lists them all.
 * @param {string} label
 * @param {Array<[string, number]>} series
 * @param {string} [lastYear]
 * @param {string} [firstYear]
 * @returns {{ drawn: Array<[string, number]>, name: string, lines: HTMLElement[] }}
 */
function chartWords(label, series, lastYear, firstYear) {
  const copy = V1_COPY.history.timeline;
  const upTo = lastYear === undefined ? series : series.filter(([year]) => year <= lastYear);
  const drawn = firstYear === undefined ? upTo : upTo.filter(([year]) => year >= firstYear);
  const beyond = lastYear === undefined ? [] : series.filter(([year, n]) => year > lastYear && n > 0);
  const earlierCount = upTo.reduce((sum, [, n]) => sum + n, 0) - drawn.reduce((sum, [, n]) => sum + n, 0);

  const summary = histogramSummary(drawn);
  const laterCount = beyond.reduce((sum, [, n]) => sum + n, 0);
  const later = laterCount > 0 && lastYear !== undefined
    ? ` ${fill(copy.histogramBeyondCount, { count: laterCount.toLocaleString('en-GB'), year: lastYear })}`
    : '';
  const earlier = earlierCount > 0 && firstYear !== undefined
    ? fill(copy.histogramBefore, { count: earlierCount.toLocaleString('en-GB'), year: firstYear })
    : null;

  // The same statement as the accessible name, as visible text: a mark's own
  // figure is not reachable by touch or keyboard.
  const lines = [el('p', { class: 'note hx-summary' }, summary)];
  if (earlier !== null) lines.push(el('p', { class: 'note hx-before' }, earlier));
  if (beyond.length > 0 && lastYear !== undefined) {
    lines.push(el('p', { class: 'note hx-beyond' }, fill(copy.histogramBeyond, { year: lastYear, list: beyondList(beyond) })));
  }
  // The accessible name states what is DRAWN: a total that includes events
  // outside the drawn span would describe marks that are not there.
  const name = `${label}: ${summary}${earlier === null ? '' : ` ${earlier}`}${later} ${copy.histogramFiguresBelow}`;
  return { drawn, name, lines };
}

/**
 * A chart's figures as a folded table: one row per year in which any of the
 * given series has an event, and one column per series. Complete whatever the
 * chart above it draws.
 * @param {string} summaryText
 * @param {string[]} columns  one heading per series
 * @param {Array<Array<[string, number]>>} seriesList
 * @returns {HTMLElement}
 */
function dataTable(summaryText, columns, seriesList) {
  const details = el('details', { class: 'hx-data' });
  details.appendChild(el('summary', null, summaryText));
  const table = el('table');
  const thead = el('thead');
  const htr = el('tr');
  const th1 = el('th', null, V1_COPY.history.timeline.histogramTableYear);
  th1.setAttribute('scope', 'col');
  htr.appendChild(th1);
  for (const column of columns) {
    const th = el('th', { class: 'n' }, column);
    th.setAttribute('scope', 'col');
    htr.appendChild(th);
  }
  thead.appendChild(htr);
  table.appendChild(thead);
  const byYear = seriesList.map((series) => new Map(series));
  const years = [...new Set(seriesList.flatMap((series) => series.filter(([, n]) => n > 0).map(([year]) => year)))].sort();
  const tbody = el('tbody');
  for (const year of years) {
    const tr = el('tr');
    tr.appendChild(el('td', null, year));
    for (const counts of byYear) tr.appendChild(el('td', { class: 'n' }, (counts.get(year) ?? 0).toLocaleString('en-GB')));
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  details.appendChild(table);
  return details;
}

// ---------------------------------------------------------------------------
// The drawn charts: licence starts with their notable years named, the other
// start-date fields as lines over the same columns, and the years ahead as
// rows. Each is a function of the manifest alone, so nothing here names a year
// or a figure: the record changes on every sweep and the charts follow it.

// The share of a chart's events its leading years may hold and still be left
// off the axis. The live record has a dozen events across its first forty
// years: drawn, they pushed everything else into the right-hand half.
const EARLY_SHARE = 0.005;

/**
 * The first year a chart draws: the decade in which the record begins to fill,
 * skipping leading years that together hold a negligible share of the events
 * (they are stated in words and listed in the data table instead). Never before
 * the record's own first year.
 * @param {Array<[string, number]>} series  ascending
 * @returns {string | undefined}  undefined only when there are no years at all
 */
export function firstDrawnYear(series) {
  if (series.length === 0) return undefined;
  const first = series[0][0];
  const total = series.reduce((sum, [, n]) => sum + n, 0);
  if (total === 0) return first;
  let running = 0;
  let fillsFrom = first;
  for (const [year, n] of series) {
    running += n;
    if (running >= total * EARLY_SHARE) { fillsFrom = year; break; }
  }
  const decade = String(Math.floor(Number(fillsFrom) / 10) * 10);
  return decade < first ? first : decade;
}

/**
 * The value axis for a chart whose largest year is `largest`: a top that is a
 * whole number of round steps, with at most five steps to it.
 * @param {number} largest
 * @returns {{ max: number, step: number }}
 */
export function chartScale(largest) {
  let step = 1;
  for (let power = 1; largest / step > 5; power *= 10) {
    step = [1, 2, 5, 10].map((m) => m * power).find((s) => largest / s <= 5) ?? step;
    if (largest / step <= 5) break;
  }
  return { max: Math.max(step, Math.ceil(largest / step) * step), step };
}

// Which years a chart names. A chart needs a handful of years before any of
// them is notable; a jump is a year at least double the one before it and at
// least a quarter of the highest year (so an early rise from 10 to 40 is not
// named beside a peak in the thousands); a second high is named only when it is
// well clear of the highest year in time and close to it in size.
const NOTABLE_MIN_YEARS = 5;
const JUMP_FACTOR = 2;
const JUMP_MIN_SHARE = 0.25;
const JUMPS_NAMED_MAX = 2;
const SECOND_PEAK_MIN_GAP = 10;
const SECOND_PEAK_MIN_SHARE = 0.75;

/**
 * @typedef {object} NotableYear
 * @property {string} year
 * @property {number} count
 * @property {number} index  position in the series given
 * @property {'peak' | 'peak-before' | 'peak-after' | 'jump'} why
 * @property {string} note  what the figures show, in words; never a cause
 */

/**
 * The years of a series worth naming on its chart, in year order: the highest
 * year (the earliest, on a tie), up to two jumps, and one other high. Each note
 * states arithmetic the series itself supports and nothing else.
 * @param {Array<[string, number]>} series  consecutive years, ascending
 * @returns {NotableYear[]}
 */
export function notableYears(series) {
  const copy = V1_COPY.history.timeline;
  if (series.filter(([, n]) => n > 0).length < NOTABLE_MIN_YEARS) return [];
  let peakAt = 0;
  series.forEach(([, n], i) => { if (n > series[peakAt][1]) peakAt = i; });
  const [peakYear, peakCount] = series[peakAt];
  /** @type {NotableYear[]} */
  const named = [{ year: peakYear, count: peakCount, index: peakAt, why: 'peak', note: copy.notablePeak }];

  const jumps = series
    .map(([year, n], index) => ({ year, n, index, before: index === 0 ? null : series[index - 1] }))
    .filter(({ year, n, index, before }) => index !== peakAt && before !== null && before[1] > 0
      && Number(year) - Number(before[0]) === 1 && n >= before[1] * JUMP_FACTOR && n >= peakCount * JUMP_MIN_SHARE)
    .map((j) => ({ ...j, factor: j.n / (j.before?.[1] ?? 1) }))
    .sort((a, b) => b.factor - a.factor || a.index - b.index)
    .slice(0, JUMPS_NAMED_MAX);
  for (const jump of jumps) {
    const rounded = Math.round(jump.factor * 10) / 10;
    named.push({
      year: jump.year, count: jump.n, index: jump.index, why: 'jump',
      note: fill(copy.notableJump, { factor: rounded >= 10 ? Math.round(rounded) : rounded, year: jump.before?.[0] ?? '' }),
    });
  }

  // "The most before 2020" is a claim about every year on that side of the
  // peak, so the one candidate per side is the year higher than ALL the others
  // there - and where two share the highest figure, neither is it. A candidate
  // is then named only if it is well clear of the peak and near its height.
  /** @param {number} from @param {number} to  @returns {number} */
  const highestOnSide = (from, to) => {
    let at = -1;
    let shared = false;
    for (let i = from; i < to; i += 1) {
      const n = series[i][1];
      if (at === -1 || n > series[at][1]) { at = i; shared = false; } else if (n === series[at][1]) shared = true;
    }
    if (at === -1 || shared) return -1;
    const clear = Math.abs(Number(series[at][0]) - Number(peakYear)) >= SECOND_PEAK_MIN_GAP;
    return clear && series[at][1] >= peakCount * SECOND_PEAK_MIN_SHARE ? at : -1;
  };
  const sides = [highestOnSide(0, peakAt), highestOnSide(peakAt + 1, series.length)].filter((i) => i !== -1);
  const second = sides.length === 0 ? -1 : sides.reduce((best, i) => (series[i][1] > series[best][1] ? i : best));
  if (second !== -1 && !named.some((n) => n.index === second)) {
    const [year, count] = series[second];
    const before = year < peakYear;
    named.push({
      year, count, index: second, why: before ? 'peak-before' : 'peak-after',
      note: fill(before ? copy.notablePeakBefore : copy.notablePeakAfter, { year: peakYear }),
    });
  }
  return named.sort((a, b) => a.index - b.index);
}

/** A number as an SVG coordinate: at most three places, never in exponent form. */
const coord = (/** @type {number} */ n) => Number(n.toFixed(3));

// The least a year with any events is drawn, as a share of the chart's height:
// at a peak in the thousands a single event would otherwise draw nothing, which
// reads as a year the record does not observe.
const MIN_COLUMN_SHARE = 1;

/** How many neighbouring years on each side decide which side a label sits. */
const LABEL_NEIGHBOURS = 10;

/**
 * The plot of a column chart: one column per year on a value scale with
 * gridlines, as a drawing that stretches to its box. The scale's figures are
 * HTML beside it, because text inside a stretched drawing is stretched with it.
 * @param {Array<[string, number]>} drawn
 * @param {{ max: number, step: number }} scale
 * @param {string} name  the drawing's accessible name
 * @param {ReadonlySet<number>} [keyed]  indexes of the columns to mark
 * @param {SVGElement[]} [overlays]  marks drawn over the columns
 * @returns {HTMLElement}
 */
function columnPlot(drawn, scale, name, keyed = new Set(), overlays = []) {
  // A column's year is its position: the axis, the named years and the pointer
  // readout all count from the first one. A record that skipped a year would
  // put every later year one column out, so it is refused here, at the build.
  drawn.forEach(([year], i) => {
    if (i > 0 && Number(year) - Number(drawn[i - 1][0]) !== 1) {
      throw new Error(`columnPlot(): the years drawn must be consecutive, and ${drawn[i - 1][0]} is followed by ${year}`);
    }
  });
  const grid = svgEl('g', { class: 'hx-grid' });
  const figures = el('div', { class: 'hx-scale' });
  figures.setAttribute('aria-hidden', 'true');
  for (let value = scale.step; value <= scale.max; value += scale.step) {
    const y = coord(100 - (value / scale.max) * 100);
    grid.appendChild(svgEl('line', { x1: 0, x2: drawn.length, y1: y, y2: y }));
    const figure = el('span', { style: `top:${y}%` }, value.toLocaleString('en-GB'));
    figures.appendChild(figure);
  }
  const columns = svgEl('g', { class: 'hx-cols' });
  drawn.forEach(([, n], i) => {
    const height = n > 0 ? Math.max(coord((n / scale.max) * 100), MIN_COLUMN_SHARE) : 0;
    columns.appendChild(svgEl('rect', {
      class: keyed.has(i) ? 'hx-col key' : 'hx-col',
      x: coord(i + 0.1), y: coord(100 - height), width: 0.8, height,
    }));
  });
  const drawing = svgEl('svg', {
    class: 'hx-svg', viewBox: `0 0 ${Math.max(drawn.length, 1)} 100`, preserveAspectRatio: 'none', role: 'img', 'aria-label': name,
  }, grid, columns, overlays);
  return el('div', { class: keyed.size > 0 ? 'hx-plot named' : 'hx-plot' }, drawing, figures);
}

/**
 * The chart of licence starts: columns, with the notable years marked and named
 * beside their own columns. Where the page is too narrow for a label to sit by
 * its column the stylesheet lists the same items under the chart instead - one
 * list, placed twice by width, never two copies.
 * @param {string} label  the chart's plain title
 * @param {Array<[string, number]>} series
 * @param {number} total
 * @param {string | undefined} lastYear
 * @param {string | undefined} firstYear
 * @param {HistoryCaveat[]} caveats
 * @returns {HTMLElement}
 */
function renderStartsChart(label, series, total, lastYear, firstYear, caveats) {
  const copy = V1_COPY.history.timeline;
  const fig = el('figure', { class: 'hx-chart hx-starts' });
  fig.appendChild(chartCaption(label, total));
  fig.appendChild(el('p', { class: 'note hx-def' }, copy.startsChartNote));

  const words = chartWords(label, series, lastYear, firstYear);
  const { drawn } = words;
  const scale = chartScale(drawn.reduce((m, [, n]) => Math.max(m, n), 0));
  // "The most" is said of the years drawn. Where a year that is NOT drawn holds
  // more than any that is, no year is called the most on any terms.
  const drawnPeak = drawn.reduce((m, [, n]) => Math.max(m, n), 0);
  const undrawnIsHigher = series.some(([, n]) => n > drawnPeak);
  const notable = notableYears(drawn).filter((n) => !undrawnIsHigher || n.why === 'jump');
  const wrap = el('div', { class: 'hx-bars-wrap' });
  wrap.appendChild(columnPlot(drawn, scale, words.name, new Set(notable.map((n) => n.index))));
  const axis = renderAxis(drawn.map(([year]) => year));
  if (axis !== null) wrap.appendChild(axis);

  if (notable.length > 0) {
    const list = el('ol', { class: 'hx-notable' });
    /** @param {number} from @param {number} to */
    const mean = (from, to) => {
      const side = drawn.slice(Math.max(from, 0), Math.max(to, 0));
      return side.length === 0 ? Number.POSITIVE_INFINITY : side.reduce((sum, [, n]) => sum + n, 0) / side.length;
    };
    for (const { year, count, index, note } of notable) {
      // Beside the column, on the side whose neighbours are lower, so the label
      // sits over short columns; never hard against either edge of the chart.
      const share = index / drawn.length;
      let before = mean(index - LABEL_NEIGHBOURS, index) <= mean(index + 1, index + 1 + LABEL_NEIGHBOURS);
      if (before && share < 0.15) before = false;
      if (!before && share > 0.85) before = true;
      const edge = before ? coord(((drawn.length - index) / drawn.length) * 100) : coord(((index + 1) / drawn.length) * 100);
      const item = el('li', { class: before ? 'before' : 'after', style: `--y:${coord(1 - count / scale.max)};${before ? 'right' : 'left'}:${edge}%` },
        el('b', null, fill(copy.notableLabel, { year, count: count.toLocaleString('en-GB') })),
        ' ',
        el('span', null, note));
      // A caveat named for this very year (pre-1977 for 1977) rides on the
      // label: without it a records artefact would read as a finding.
      const caveat = caveats.find((c) => c.id === `pre-${year}`);
      if (caveat !== undefined) {
        // To the note itself; explainer() gives each caveat this id.
        const cue = link(`#${EXPLAINER_ID}-${caveat.id}`, fill(copy.notableCaveat, { year }));
        cue.setAttribute('title', caveat.gloss);
        item.append(' ');
        item.appendChild(cue);
      }
      list.appendChild(item);
    }
    wrap.appendChild(list);
  }
  fig.appendChild(wrap);
  for (const line of words.lines) fig.appendChild(line);
  fig.appendChild(dataTable(copy.histogramTable, ['dated events'], [series]));
  return fig;
}

/**
 * The other start-date fields against the chart of starts: its columns again,
 * recessive, with each other field as a line on the same scale. A line runs
 * only across the years its field has dates for, so where one stops is shown
 * rather than drawn down to zero.
 * @param {{ label: string, series: Array<[string, number]> }} main
 * @param {{ label: string, series: Array<[string, number]> }[]} others
 * @param {string | undefined} lastYear
 * @param {string | undefined} firstYear
 * @returns {HTMLElement}
 */
function renderCompareChart(main, others, lastYear, firstYear) {
  const copy = V1_COPY.history.timeline;
  const fig = el('figure', { class: 'hx-chart hx-compare' });
  fig.appendChild(el('figcaption', null, copy.compareLabel));
  fig.appendChild(el('p', { class: 'note hx-def' }, copy.compareNote));

  /** @param {Array<[string, number]>} series */
  const within = (series) => series.filter(([year]) => (lastYear === undefined || year <= lastYear) && (firstYear === undefined || year >= firstYear));
  const drawn = within(main.series);
  const lines = others.map((other) => ({ ...other, drawn: within(other.series) }));
  const scale = chartScale([drawn, ...lines.map((l) => l.drawn)].flat().reduce((m, [, n]) => Math.max(m, n), 0));
  const yearIndex = new Map(drawn.map(([year], i) => [year, i]));

  const legend = el('ul', { class: 'hx-legend' });
  legend.appendChild(el('li', null, el('i', { class: 'hx-key col' }), main.label));
  /** @type {SVGElement[]} */
  const overlays = [];
  lines.forEach((line, n) => {
    const style = n === 0 ? 'a' : 'b';
    const populated = line.drawn.filter(([, count]) => count > 0);
    const from = populated[0]?.[0];
    const to = populated[populated.length - 1]?.[0];
    const points = from === undefined || to === undefined ? [] : line.drawn
      .filter(([year]) => year >= from && year <= to && yearIndex.has(year))
      .map(([year, count]) => `${coord((yearIndex.get(year) ?? 0) + 0.5)},${coord(100 - (count / scale.max) * 100)}`);
    // One point is not a line, and draws nothing a reader could see.
    if (points.length > 1) overlays.push(svgEl('polyline', { class: `hx-line ${style}`, points: points.join(' ') }));
    const lastDrawn = drawn[drawn.length - 1]?.[0];
    // "No dates after" is said of the whole field, not of the years drawn: a
    // field with a date beyond the chart has later dates, and its table says so.
    const lastOfAll = line.series.filter(([, count]) => count > 0).pop()?.[0];
    const stops = to !== undefined && lastDrawn !== undefined && to < lastDrawn && lastOfAll === to;
    legend.appendChild(el('li', null, el('i', { class: `hx-key line ${style}` }),
      stops ? fill(copy.compareStops, { label: line.label, year: to }) : line.label));
  });

  const name = fill(copy.compareName, { label: copy.compareLabel, first: drawn[0]?.[0] ?? '', last: drawn[drawn.length - 1]?.[0] ?? '' });
  const wrap = el('div', { class: 'hx-bars-wrap' });
  wrap.appendChild(columnPlot(drawn, scale, `${name} ${copy.histogramFiguresBelow}`, new Set(), overlays));
  const axis = renderAxis(drawn.map(([year]) => year));
  if (axis !== null) wrap.appendChild(axis);
  fig.appendChild(wrap);
  fig.appendChild(legend);
  // "Original start date" says more than the date can bear on its own, so its
  // limit is in view beside it, in the words a callsign's page uses.
  fig.appendChild(el('p', { class: 'note hx-limit' }, V1_COPY.callsign.dates.startCaveat));
  const sum = (/** @type {Array<[string, number]>} */ s) => s.reduce((total, [, n]) => total + n, 0);
  const outside = [main, ...others].reduce((total, field) => total + sum(field.series) - sum(within(field.series)), 0);
  if (outside > 0 && drawn.length > 0) {
    fig.appendChild(el('p', { class: 'note hx-before' }, fill(copy.compareOutside, {
      count: outside.toLocaleString('en-GB'), first: drawn[0][0], last: drawn[drawn.length - 1][0],
    })));
  }
  fig.appendChild(dataTable(copy.compareTable, [main.label, ...others.map((o) => o.label)], [main.series, ...others.map((o) => o.series)]));
  return fig;
}

// The longest run of empty years a row chart draws through. The live record
// states one reservation end seventy years after the rest: as rows, that is
// seventy empty lines, so a date beyond a gap this long is stated in words.
const ROWS_GAP_MAX = 5;

/**
 * A kind whose dates lie ahead by their nature (a reservation's stated end), as
 * one row per year: the years after the record's as-at year are drawn and
 * marked as still to come, where a year-axis chart stops at the as-at year.
 * @param {string} label
 * @param {Array<[string, number]>} series
 * @param {number} total
 * @param {string | undefined} asAtYear
 * @param {string | undefined} note  one plain line under the caption, as for renderHistogram
 * @returns {HTMLElement}
 */
function renderAheadChart(label, series, total, asAtYear, note) {
  const copy = V1_COPY.history.timeline;
  const fig = el('figure', { class: 'hx-chart hx-ahead' });
  fig.appendChild(chartCaption(label, total));
  if (note !== undefined) fig.appendChild(el('p', { class: 'note hx-def' }, note));

  const populated = series.filter(([, n]) => n > 0);
  if (populated.length === 0) {
    fig.appendChild(el('p', { class: 'note hx-summary' }, copy.histogramSummaryNone));
  } else {
    let end = populated[0][0];
    for (const [year] of populated) {
      if (Number(year) - Number(end) > ROWS_GAP_MAX + 1) break;
      end = year;
    }
    const start = populated[0][0];
    const run = series.filter(([year]) => year >= start && year <= end);
    const beyond = populated.filter(([year]) => year > end);
    const largest = run.reduce((m, [, n]) => Math.max(m, n), 0);
    const rows = el('ul', { class: 'tl-rows' });
    for (const [year, n] of run) {
      const ahead = asAtYear !== undefined && year > asAtYear;
      const track = el('span', { class: 'tl-row-bar' });
      // No bar at all for none: a bar has a least width and an outline, so one
      // of no length still showed as a mark beside a count of 0.
      if (n > 0) {
        const bar = el('span', { class: ahead ? 'ahead' : null });
        bar.style.width = percentOf(n, largest);
        track.appendChild(bar);
      }
      // The year on its own, for the page's script: the label may say more.
      rows.appendChild(el('li', { 'data-year': year },
        el('span', { class: 'tl-row-l' }, ahead ? fill(copy.rowsToCome, { year }) : year),
        track,
        el('span', { class: 'tl-row-n' }, n.toLocaleString('en-GB'))));
    }
    fig.appendChild(rows);
    if (beyond.length > 0) fig.appendChild(el('p', { class: 'note hx-beyond' }, fill(copy.rowsLater, { list: beyondList(beyond) })));
  }
  fig.appendChild(dataTable(copy.histogramTable, ['dated events'], [series]));
  return fig;
}

/**
 * Give each chart one chosen year, shared with its data table: a readout of the
 * year under the pointer or tapped, and a marked row. A drawn column carries no
 * figure of its own, so the readout is read out of the chart's own data table:
 * it can state nothing the served page does not already hold. Added by the
 * page's script, so a page read without script has no empty readout.
 * @param {HTMLElement} root
 * @returns {void}
 */
function wireChartReadouts(root) {
  const copy = V1_COPY.history.timeline;
  for (const fig of root.querySelectorAll('figure.hx-chart')) {
    const plot = fig.querySelector('.hx-plot');
    const bars = fig.querySelector('.hx-bars');
    /** Where a year is drawn, as a share of the box it is drawn in; null where the chart does not draw it. @type {(year: string) => { host: Element, left: number, width: number } | null} */
    let place;
    /** The year a pointer event is over, or null. @type {(event: Event) => string | null} */
    let yearAt;
    /** What takes the pointer. @type {Element} */
    let surface;
    if (plot !== null) {
      const drawing = plot.querySelector('svg');
      const first = Number(fig.querySelector('.hx-axis .hx-axis-start')?.textContent);
      const years = plot.querySelectorAll('.hx-col').length;
      if (drawing === null || !Number.isInteger(first) || years === 0) continue;
      surface = drawing;
      place = (year) => {
        const index = Number(year) - first;
        return Number.isInteger(index) && index >= 0 && index < years ? { host: plot, left: (index / years) * 100, width: 100 / years } : null;
      };
      yearAt = (event) => {
        const box = drawing.getBoundingClientRect();
        if (!(event instanceof MouseEvent) || box.width <= 0) return null;
        // The year is chosen by how far across the plot the pointer is and by
        // nothing else, so no mark has to be hit to read a year.
        return String(first + Math.min(Math.max(Math.floor(((event.clientX - box.left) / box.width) * years), 0), years - 1));
      };
    } else if (bars !== null) {
      // A chart of bars may be served in parts, stacked on a narrow screen, so
      // a year is found by its own bar and placed within the part that holds
      // it: how far across the whole chart says nothing once the rows stack.
      const all = [...bars.querySelectorAll('.hx-bar')];
      if (all.length === 0) continue;
      surface = bars;
      place = (year) => {
        const bar = all.find((b) => b.getAttribute('data-year') === year);
        const host = bar?.parentElement;
        if (bar === undefined || host === null || host === undefined) return null;
        const inHost = [...host.children].filter((c) => c.classList.contains('hx-bar'));
        return { host, left: (inHost.indexOf(bar) / inHost.length) * 100, width: 100 / inHost.length };
      };
      yearAt = (event) => (event.target instanceof Element ? event.target.closest('.hx-bar')?.getAttribute('data-year') ?? null : null);
    } else {
      // A chart of rows states each year's figure in the row itself, so there
      // is nothing to read out: its chosen year is marked in both places.
      const list = fig.querySelector('.tl-rows');
      if (list === null) continue;
      const items = [...list.querySelectorAll('li[data-year]')];
      /** @type {string | null} */
      let chosenRow = null;
      /** @param {string} year */
      const chooseRow = (year) => {
        chosenRow = chosenRow === year ? null : year;
        tableRows.mark(chosenRow);
        for (const li of items) li.classList.toggle('chosen', li.getAttribute('data-year') === chosenRow);
      };
      const tableRows = pickableRows(fig.querySelector('.hx-data'), copy.rowPick, chooseRow);
      list.classList.add('pickable');
      list.addEventListener('click', (event) => {
        if (isRepeatClick(event)) return;
        const year = event.target instanceof Element ? event.target.closest('li[data-year]')?.getAttribute('data-year') ?? null : null;
        if (year !== null) chooseRow(year);
      });
      continue;
    }
    const fallbackHost = plot ?? bars ?? fig;
    // The chart of licence starts reads from the comparison chart's table where
    // there is one, so either chart answers with every start-date field.
    const source = (fig.classList.contains('hx-starts') ? root.querySelector('.hx-compare .hx-data') : null) ?? fig.querySelector('.hx-data');
    if (source === null) continue;
    const columns = [...source.querySelectorAll('thead th')].slice(1).map((th) => th.textContent ?? '');
    /** @type {Map<string, string[]>} */
    const figures = new Map();
    for (const row of source.querySelectorAll('tbody tr')) {
      const cells = [...row.querySelectorAll('td')].map((td) => td.textContent ?? '');
      figures.set(cells[0] ?? '', cells.slice(1));
    }
    const mark = el('i', { class: 'hx-mark' });
    const readout = el('div', { class: 'hx-point' });
    for (const added of [mark, readout]) {
      added.setAttribute('aria-hidden', 'true');
      added.hidden = true;
      fallbackHost.appendChild(added);
    }
    const hide = () => { mark.hidden = true; readout.hidden = true; };
    /** @param {string} year */
    const show = (year) => {
      const counts = figures.get(year) ?? [];
      // A year a field has no dates for says so: "0" would read as a count of
      // licences, and the record holds no such count.
      readout.replaceChildren(el('b', null, year), ...columns.map((column, i) => {
        const count = counts[i] ?? '0';
        return el('span', null, `${column}: ${count === '0' ? copy.pointNone : count}`);
      }));
      const at = place(year);
      const host = at?.host ?? fallbackHost;
      if (mark.parentElement !== host) host.append(mark, readout);
      // A year the chart does not draw is still read out, from the chart's
      // near edge, with no column marked: its row is in the table all the same.
      const left = at?.left ?? 0;
      const width = at?.width ?? 0;
      mark.style.left = `${left}%`;
      mark.style.width = `${width}%`;
      // Beside the year, on the side with more room, so it stays in the plot.
      const onLeftHalf = left < 50;
      readout.style.left = onLeftHalf ? `${left + width}%` : '';
      readout.style.right = onLeftHalf ? '' : `${100 - left}%`;
      mark.hidden = at === null;
      readout.hidden = false;
    };
    // One chosen year for the chart and its table. Passing a pointer over
    // another year is a look and changes nothing; a tap, or a row of the table,
    // chooses, and choosing the chosen year again lets it go.
    /** @type {string | null} */
    let chosen = null;
    const rows = pickableRows(fig.querySelector('.hx-data'), copy.rowPick, (year) => { choose(year); });
    /** @param {string} year */
    function choose(year) {
      chosen = chosen === year ? null : year;
      rows.mark(chosen);
      if (chosen === null) hide();
      else show(chosen);
    }
    surface.addEventListener('mousemove', (event) => {
      const year = yearAt(event);
      if (year !== null) show(year);
    });
    surface.addEventListener('click', (event) => {
      if (isRepeatClick(event)) return;
      const year = yearAt(event);
      if (year !== null) choose(year);
    });
    surface.addEventListener('mouseleave', () => {
      if (chosen === null) hide();
      else show(chosen);
    });
  }
}

/**
 * Whether a click is the second or later of a run. A double click on a figure,
 * as when selecting it to copy, is two clicks: answered twice, it would choose
 * the year and let it go again.
 * @param {Event} event
 * @returns {boolean}
 */
function isRepeatClick(event) {
  return event instanceof MouseEvent && event.detail > 1;
}

/**
 * Make each row of a data table a way to choose its year: the whole row
 * answers a press, the year becomes a button for a keyboard, and the chosen
 * year's row is marked. Done by the page's script, so a page read without it
 * offers no control that would do nothing.
 * @param {Element | null} details  the fold holding the table
 * @param {string} labelTemplate  what choosing a row does, with `{year}`
 * @param {(year: string) => void} onPick
 * @param {'aria-pressed' | 'aria-current'} [state]  how the button says its row
 *   is the one marked: pressed, where choosing it again lets it go; current,
 *   where one row is always marked
 * @returns {{ mark: (year: string | null) => void }}
 */
function pickableRows(details, labelTemplate, onPick, state = 'aria-pressed') {
  /** @type {Map<string, { row: Element, button: HTMLElement }>} */
  const byYear = new Map();
  for (const row of details?.querySelectorAll('tbody tr') ?? []) {
    const cell = row.querySelector('td');
    const year = (cell?.textContent ?? '').trim();
    if (cell === null || year === '') continue;
    const button = el('button', { class: 'row-pick' }, year);
    button.setAttribute('type', 'button');
    button.setAttribute('aria-label', fill(labelTemplate, { year }));
    if (state === 'aria-pressed') button.setAttribute('aria-pressed', 'false');
    // The whole row answers, not the year alone: a row lights up under a
    // pointer wherever it is touched, and must not then do nothing. The button
    // sits inside the row, so its press arrives here too and is one choice.
    row.addEventListener('click', (event) => {
      if (!isRepeatClick(event)) onPick(year);
    });
    cell.replaceChildren(button);
    byYear.set(year, { row, button });
  }
  if (byYear.size > 0) details?.querySelector('table')?.classList.add('pickable');
  return {
    mark(year) {
      for (const [y, { row, button }] of byYear) {
        row.classList.toggle('chosen', y === year);
        if (state === 'aria-pressed') button.setAttribute('aria-pressed', y === year ? 'true' : 'false');
        else if (y === year) button.setAttribute('aria-current', 'true');
        else button.removeAttribute('aria-current');
      }
    },
  };
}

/**
 * One series' callsigns by the year of their earliest start, with the part from
 * before the series opened marked. The two parts of a year are one column, so
 * the pointer readout and the axis count years as they do on every other chart.
 * @param {SeriesStarts} starts
 * @returns {HTMLElement}
 */
function renderSeriesStarts({ series, opened, count, dated, years }) {
  const copy = V1_COPY.history.timeline;
  const month = formatSeriesIntroMonth(opened);
  const label = fill(copy.seriesStartsLabel, { series });
  const fig = el('figure', { class: 'hx-chart hx-by-series', id: `starts-${series}` });
  fig.appendChild(el('figcaption', null, label, el('span', { class: 'hx-total' }, fill(copy.seriesStartsTotal, { count: inFigures(dated) }))));
  fig.appendChild(el('p', { class: 'note hx-def' }, fill(copy.seriesStartsNote, { series, month, count: inFigures(count) })));

  /** @type {Array<[string, number]>} */
  const both = years.map(({ year, before, after }) => [year, before + after]);
  const scale = chartScale(both.reduce((most, [, n]) => Math.max(most, n), 0));
  // A year too small to see is drawn at the least height, as its column is.
  const early = years.flatMap(({ before }, i) => {
    if (before === 0) return [];
    const height = Math.max(coord((before / scale.max) * 100), MIN_COLUMN_SHARE);
    return [svgEl('rect', { class: 'hx-early', x: coord(i + 0.1), y: coord(100 - height), width: 0.8, height })];
  });
  const name = fill(copy.seriesStartsName, {
    label, month, first: years[0].year, last: years[years.length - 1].year, count: inFigures(count), rest: inFigures(dated - count),
  });
  const wrap = el('div', { class: 'hx-bars-wrap' });
  wrap.appendChild(columnPlot(both, scale, `${name} ${copy.histogramFiguresBelow}`, new Set(), early));
  const axis = renderAxis(years.map(({ year }) => year));
  if (axis !== null) wrap.appendChild(axis);
  fig.appendChild(wrap);

  const earlier = fill(copy.seriesStartsBefore, { month });
  const later = fill(copy.seriesStartsAfter, { month });
  fig.appendChild(el('ul', { class: 'hx-legend' },
    el('li', null, el('i', { class: 'hx-key early' }), earlier),
    el('li', null, el('i', { class: 'hx-key later' }), later)));
  fig.appendChild(dataTable(copy.seriesStartsTable, [earlier, later], [
    years.map(({ year, before }) => [year, before]),
    years.map(({ year, after }) => [year, after]),
  ]));
  return fig;
}

// The kinds the charts treat by name. Every other kind - one the record gains
// later included - is drawn as a plain chart, so nothing here can hide a kind.
const STARTS_KIND = 'licence-version-original-start';
const COMPARED_KINDS = new Set(['licence-issued', 'licence-original-start']);
const AHEAD_KINDS = new Set(['reserved-until']);

/**
 * The page's charts, in order: licence starts with the other start-date fields
 * against them, then every remaining kind. Without the main start field there
 * is nothing to compare against, and every kind is drawn on its own.
 * @param {TimelineData} data
 * @param {string | undefined} lastYear  the record's as-at year, when it bounds the charts
 * @returns {HTMLElement[]}
 */
function renderCharts(data, lastYear) {
  const copy = V1_COPY.history.timeline;
  /** @type {Record<string, string>} */
  const notes = copy.kindNotes;
  /** @type {Record<string, string>} */
  const titles = copy.kindTitles;
  /** @param {string} id */
  const seriesOf = (id) => data.histograms[id] ?? [];
  /** @param {Array<[string, number]>} series */
  const upTo = (series) => (lastYear === undefined ? series : series.filter(([year]) => year <= lastYear));

  const starts = data.kinds.find((k) => k.id === STARTS_KIND);
  // One first year for every year-axis chart, so they can be read against each
  // other: taken from the starts, or from the largest kind when there are none.
  const yearAxisKinds = data.kinds.filter((k) => !AHEAD_KINDS.has(k.id));
  const basis = starts ?? [...yearAxisKinds].sort((a, b) => (data.totals[b.id] ?? 0) - (data.totals[a.id] ?? 0))[0];
  const firstYear = basis === undefined ? undefined : firstDrawnYear(upTo(seriesOf(basis.id)));

  /** @type {HTMLElement[]} */
  const charts = [];
  const compared = starts === undefined ? [] : data.kinds.filter((k) => COMPARED_KINDS.has(k.id));
  if (starts !== undefined) {
    charts.push(renderStartsChart(copy.startsChartLabel, seriesOf(starts.id), data.totals[starts.id] ?? 0, lastYear, firstYear, data.caveats));
    if (compared.length > 0) {
      charts.push(renderCompareChart(
        { label: kindName(starts), series: seriesOf(starts.id) },
        compared.map((k) => ({ label: kindName(k), series: seriesOf(k.id) })),
        lastYear, firstYear,
      ));
    }
  }
  for (const kind of data.kinds) {
    if (kind === starts || compared.includes(kind)) continue;
    const total = data.totals[kind.id] ?? 0;
    const title = Object.hasOwn(titles, kind.id) ? titles[kind.id] : kindName(kind);
    const note = Object.hasOwn(notes, kind.id) ? notes[kind.id] : undefined;
    charts.push(AHEAD_KINDS.has(kind.id)
      ? renderAheadChart(title, seriesOf(kind.id), total, lastYear, note)
      : renderHistogram(title, seriesOf(kind.id), total, lastYear, { firstYear, note }));
  }
  return charts;
}

/**
 * The full per-year cumulative table — the scrubber's figures, complete without
 * interaction.
 * @param {TimelineData} data
 * @returns {HTMLElement}
 */
export function renderCumulativeTable(data) {
  const details = el('details', { class: 'hx-data' });
  const copy = V1_COPY.history.timeline;
  details.appendChild(el('summary', null, copy.cumulativeTable));
  const table = el('table');
  const thead = el('thead');
  const htr = el('tr');
  for (const [txt, cls] of [[copy.tableYear, ''], [copy.tableStarts, 'n'], [copy.tableReservations, 'n']]) {
    const th = el('th', { class: cls || null }, txt);
    th.setAttribute('scope', 'col');
    htr.appendChild(th);
  }
  thead.appendChild(htr);
  table.appendChild(thead);
  const tbody = el('tbody');
  for (const b of data.buckets) {
    const tr = el('tr');
    tr.appendChild(el('td', null, b.year));
    tr.appendChild(el('td', { class: 'n' }, b.startsToDate.toLocaleString('en-GB')));
    tr.appendChild(el('td', { class: 'n' }, b.activeReservations.toLocaleString('en-GB')));
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  details.appendChild(table);
  return details;
}

/**
 * The component's authoritative content: the whole timeline surface as a
 * detached element, complete and readable with no script. Synchronous and PURE
 * — a function of the manifest alone, with no clock, environment value or
 * random source in it — so the build-time HTML is reproducible byte for byte.
 *
 * The readout is filled from the DECODED embedded payload rather than from the
 * manifest directly, so the figures on the served page are literally the ones
 * the page carries for the scrubber: the encode/decode round trip is exercised
 * on every build rather than trusted.
 * @param {TimelineData} data
 * @returns {HTMLElement}
 */
export function renderStatic(data) {
  const copy = V1_COPY.history.timeline;
  const surface = el('section', { class: 'surface' });
  surface.setAttribute('data-component', COMPONENT);
  // The page's order is the reader's: one sentence, the charts, the yearly
  // totals, and only then how any of it was made. A reader once met several
  // screens of method before the first figure, so the explanation is folded
  // and last, with every caveat still in it and still linked from the figures.
  surface.appendChild(el('p', { class: 'lede' }, copy.lede));
  const reading = explainer(EXPLAINER_ID, copy.explainerLabel, copy.explainerLead, data.caveats,
    [copy.histogramsNote, copy.enhanceNote, withLink(copy.explainerCarriedHistory, OFCOM_LETTERS.reissued.named, OFCOM_LETTERS.reissued.href), copy.explainerIssuedDate,copy.explainerUnparsedSeries, copy.explainerFurtherWorking]);

  if (data.kinds.length === 0 || data.buckets.length === 0) {
    surface.appendChild(el('p', { class: 'note' }, copy.empty));
    surface.appendChild(reading);
    return surface;
  }

  const bounded = boundToAsAt(data);
  const lastYear = bounded.buckets[bounded.buckets.length - 1]?.year;
  const embedded = encodeReadoutData(bounded);
  const readoutData = decodeReadoutData(embedded) ?? bounded;
  surface.setAttribute(EMBEDDED_ATTRIBUTE, embedded);

  surface.appendChild(el('h2', { class: 'lbl' }, copy.histogramsLabel));
  for (const chart of renderCharts(data, lastYear)) surface.appendChild(chart);

  if (data.startsBySeries !== undefined && data.startsBySeries.length > 0) {
    surface.appendChild(el('h2', { class: 'lbl' }, copy.bySeriesLabel));
    surface.appendChild(el('p', { class: 'note hx-def' }, copy.bySeriesNote));
    for (const starts of data.startsBySeries) surface.appendChild(renderSeriesStarts(starts));
  }

  // ONE region holds everything the year slider governs: its heading, the
  // slider itself (added by the page's script, above the readout), the readout
  // for the chosen year, and the table of the same totals for every year. The
  // charts stay outside it, because the slider does not change them - a reader
  // could not otherwise tell which parts of the page moved with it.
  const scrubberSlot = el('div', null);
  scrubberSlot.id = 'timeline-scrubber';
  scrubberSlot.appendChild(el('h2', { class: 'lbl' }, copy.cumulativeLabel));
  // The announcement region is for assistive technology only: the readout
  // beneath already SHOWS the same figures, so announcing them a second time on
  // screen would be redundant. Visually hidden rather than display:none, which
  // some assistive technology treats as not present and never announces.
  const status = el('p', { class: 'tl-status visually-hidden' });
  status.setAttribute('role', 'status');
  scrubberSlot.appendChild(status);
  const readout = readoutSkeleton();
  readout.id = 'tl-readout';
  const anchor = readoutData.buckets[Math.max(anchorIndex(readoutData), 0)];
  if (anchor !== undefined) fillReadout(readout, anchor, readoutData);
  scrubberSlot.appendChild(readout);
  scrubberSlot.appendChild(renderCumulativeTable(bounded));
  surface.appendChild(scrubberSlot);

  surface.appendChild(reading);
  return surface;
}

/**
 * Render the timeline into `root` (the page's #sections host). This is the
 * FALLBACK path only — it exists for a page served without its build-time
 * stamp — and it renders through the very same renderStatic the build uses.
 * @param {HTMLElement} root
 * @param {TimelineData} data
 * @returns {HTMLElement} the rendered component root
 */
export function renderTimeline(root, data) {
  const surface = renderStatic(data);
  root.replaceChildren(surface);
  return surface;
}

/**
 * The timeline's progressive enhancement, over the EXISTING static DOM: the
 * glossary popovers become a well-mannered set, and the year slider is added
 * above the readout the page was served with. The figures come from the payload
 * EMBEDDED in that same static HTML — never a second fetch — so a scrubbed year
 * and the served year are two fills of one readout from one body of data.
 * @param {HTMLElement} root  the component root
 * @returns {void}
 */
export function enhance(root) {
  wireTermPopovers(root);
  wireFoldLinks(root);
  wireChartReadouts(root);
  const embedded = root.getAttribute(EMBEDDED_ATTRIBUTE);
  if (embedded === null) return;
  const data = decodeReadoutData(embedded);
  const slot = root.querySelector('#timeline-scrubber');
  if (data === null || !(slot instanceof HTMLElement)) return;
  buildScrubber(slot, data);
}
