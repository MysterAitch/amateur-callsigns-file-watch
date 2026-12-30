// @ts-check
// v1 ON-THIS-DAY component (issues #932, #965, #966; ADR 0022): the event-time
// calendar of dated licensing callouts. Event time leads — each entry is a
// dated event the record states happened — and its assertion-time provenance
// (which publications state it) rides one affordance beneath, in the shared
// assertedByFold. The entries are a build-derived projection, never
// hand-authored.
//
// ONE RENDER IMPLEMENTATION. renderStatic() below is the component's single
// source of content: the deploy (src/ci/build-v1-history-static.ts) serialises
// it under the jsdom build backend into the page's served HTML, so the calendar
// is real content in the first byte a crawler or a web archive receives, and
// the browser runs the SAME function only where a page was served un-stamped.
// There is no second, parallel markup builder to police.
//
// enhance() ADDS THE ONE GENUINELY VIEWER-DEPENDENT THING — the reader's own
// "today" signpost — and reads its count OUT OF THE RENDERED CALENDAR rather
// than from any second copy of the data. The enhanced page therefore cannot
// state a number the static page does not: the number it states IS the number
// of entries standing in the static DOM.

import { OFCOM_LETTERS, V1_COPY } from './copy.js';
import { el } from './el.js';
import { assertedByFold, caveatLinks, explainer, wireFoldLinks } from './history-common.js';
import { dayInWords } from './day-in-words.js';
import { callsignLink, fill, inFigures, link, withLink } from './page-parts.js';
import { wireTermPopovers } from './glossary.js';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

const EXPLAINER_ID = 'reading-these-dates';

// How many callsigns an entry shows before folding the rest behind a count. One
// day in the live record has 61 sharing a date, which as a block of links
// pushed everything after it off the screen.
const CALLSIGNS_SHOWN = 8;

// The registry name this component's root carries (ADR 0022): the load-time
// enhance walk finds the island by it, and the build asserts every emitted name
// has an enhancer registered behind it.
export const COMPONENT = 'on-this-day';

/**
 * @typedef {import('./history-common.js').HistoryDataset} HistoryDataset
 * @typedef {import('./history-common.js').HistoryCaveat} HistoryCaveat
 */

/**
 * @typedef {object} OnThisDayEntry
 * @property {string} monthDay
 * @property {string} year
 * @property {string} day
 * @property {string} series
 * @property {'first-start' | 'first-cancellation'} event
 * @property {string[]} callsigns
 * @property {string[]} kindLabels
 * @property {number[]} datasetIdxs
 * @property {string[]} caveatIds
 * @property {string} seriesIntroduced
 * @property {boolean} predatesSeriesIntroduction
 * @property {{ day: string, callsigns: string[] }[]} [next]  the next dates in the series, where it has any
 * @property {{ count: number, dated: number }} [fromBeforeItOpened]  how many of the series start before it opened
 */

/**
 * @typedef {object} OnThisDayData
 * @property {number} schemaVersion
 * @property {string} asAt
 * @property {HistoryDataset[]} datasets
 * @property {HistoryCaveat[]} caveats
 * @property {OnThisDayEntry[]} entries
 * @property {number} count
 * @property {number} days
 */

/** @param {string} monthDay 'mm-dd' @returns {string} e.g. '15 January' */
export function dayHeading(monthDay) {
  const [month, day] = monthDay.split('-').map(Number);
  return `${day} ${MONTH_NAMES[month - 1] ?? '?'}`;
}

/** @param {string} monthDay @returns {string} the stable per-day anchor */
export function dayAnchor(monthDay) {
  return `d-${monthDay}`;
}

/**
 * The viewer's calendar day as 'mm-dd' (local time — "today" is the reader's
 * day; the manifest is day-of-year keyed either way).
 * @param {Date} [now]
 * @returns {string}
 */
export function todayMonthDay(now = new Date()) {
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${mm}-${dd}`;
}

/**
 * The `unknown`-shaped manifest, validated enough to render safely; returns null
 * on a wrong shape so the page degrades to its honest baseline rather than
 * mis-rendering.
 * @param {unknown} parsed
 * @returns {OnThisDayData | null}
 */
export function parseOnThisDay(parsed) {
  if (parsed === null || typeof parsed !== 'object') return null;
  const d = /** @type {Record<string, unknown>} */ (parsed);
  if (!Array.isArray(d.entries) || !Array.isArray(d.datasets) || !Array.isArray(d.caveats)) return null;
  return /** @type {OnThisDayData} */ (parsed);
}

/**
 * One entry as a rail line inside its day-group's track.
 * @param {OnThisDayEntry} entry
 * @param {OnThisDayData} data
 * @param {Map<string, HistoryCaveat>} legend
 * @returns {HTMLElement}
 */
function entryLine(entry, data, legend) {
  const copy = V1_COPY.history.onThisDay;
  const evt = el('div', { class: 'evt' });
  const ttl = el('div', { class: 'ttl' });
  const lead = fill(entry.event === 'first-start' ? copy.leadStart : copy.leadCancellation, { series: entry.series });
  ttl.append(`${entry.year} – ${lead}`);
  if (entry.callsigns.length > 1) ttl.append(fill(copy.tie, { count: entry.callsigns.length }));
  evt.appendChild(ttl);

  // Each callsign leads to its own lookup page, the record behind the entry.
  // The day and year are already the entry's heading, so the body is the
  // callsigns and nothing else.
  /** @param {HTMLElement} into @param {string[]} callsigns */
  const appendCallsigns = (into, callsigns) => {
    callsigns.forEach((cs, i) => {
      if (i > 0) into.append(' ');
      into.appendChild(callsignLink(cs));
    });
  };
  // A <div>, not a paragraph: it can hold the fold below, which a paragraph
  // cannot - a parser ends a <p> at a <details>.
  const body = el('div', { class: 'dsc' });
  appendCallsigns(body, entry.callsigns.slice(0, CALLSIGNS_SHOWN));
  if (entry.callsigns.length > CALLSIGNS_SHOWN) {
    const rest = entry.callsigns.slice(CALLSIGNS_SHOWN);
    const more = el('details', { class: 'otd-more' }, el('summary', null, fill(copy.moreCallsigns, { count: rest.length })));
    const list = el('span', { class: 'otd-more-list' });
    appendCallsigns(list, rest);
    more.appendChild(list);
    body.append(' ');
    body.appendChild(more);
  }
  evt.appendChild(body);

  // Carried licence history (issues #915/#918): the more interesting reading,
  // never a hedge on the date.
  if (entry.predatesSeriesIntroduction && entry.seriesIntroduced !== '') {
    const carried = el('p', { class: 'dsc hx-carried' }, fill(copy.carriedHistory, { series: entry.series, month: introductionLabel(entry.seriesIntroduced) }));
    if (entry.fromBeforeItOpened !== undefined) {
      const figures = { series: entry.series, count: inFigures(entry.fromBeforeItOpened.count), dated: inFigures(entry.fromBeforeItOpened.dated) };
      carried.append(' ', ...(entry.fromBeforeItOpened.count === 1
        ? [fill(copy.carriedOnlyOne, figures)]
        : withLink(fill(copy.carriedMany, figures), fill(copy.carriedManyLink, figures), `timeline.html#starts-${entry.series}`)));
    }
    evt.appendChild(carried);
  }

  if (entry.next !== undefined) {
    const next = el('p', { class: 'dsc otd-next' }, copy.next);
    entry.next.forEach(({ day, callsigns: [first, ...others] }, i) => {
      if (i > 0) next.append(';');
      next.append(' ');
      next.appendChild(callsignLink(first));
      if (others.length > 0) next.append(` ${fill(copy.moreCallsigns, { count: inFigures(others.length) })}`);
      next.append(`, ${dayInWords(day)}`);
    });
    evt.appendChild(next);
  }

  // Where the date comes from, one affordance away: the publications that
  // state it, the date fields it was read from, and the notes that apply. The
  // notes repeated as a line under every entry made the calendar a wall of the
  // same sentence, so they ride in the fold and its label counts them.
  const datasets = entry.datasetIdxs.map((i) => data.datasets[i]).filter((x) => x !== undefined);
  const caveats = caveatLinks(entry.caveatIds, legend, `#${EXPLAINER_ID}`, V1_COPY.history.timeline.readoutCaveats);
  if (datasets.length === 0) {
    if (caveats !== null) evt.appendChild(caveats);
    return evt;
  }
  const notes = caveats === null ? 0 : entry.caveatIds.length;
  const noted = notes === 0 ? '' : fill(copy.sourcesNotes, { count: notes, note: notes === 1 ? 'note' : 'notes' });
  const fold = assertedByFold(datasets, `${copy.sourcesFold}${noted}`);
  if (entry.kindLabels.length > 0) {
    fold.appendChild(el('p', { class: 'otd-fields' }, fill(copy.fieldsLine, { list: entry.kindLabels.join('; ') })));
  }
  if (caveats !== null) fold.appendChild(caveats);
  evt.appendChild(fold);
  return evt;
}

/** @param {string} iso yyyy-mm @returns {string} e.g. 'October 2018' */
function introductionLabel(iso) {
  const m = /^(\d{4})-(\d{2})$/.exec(iso);
  if (m === null) return iso;
  return `${MONTH_NAMES[Number(m[2]) - 1] ?? '?'} ${m[1]}`;
}

/**
 * The component's authoritative content: the whole calendar as a detached
 * element, complete and readable with no script. Synchronous and PURE — a
 * function of the manifest alone, with no clock, environment value or random
 * source in it — so the build-time HTML is reproducible byte for byte.
 * @param {OnThisDayData} data
 * @returns {HTMLElement}
 */
export function renderStatic(data) {
  const copy = V1_COPY.history.onThisDay;
  const surface = el('section', { class: 'surface' });
  surface.setAttribute('data-component', COMPONENT);
  // One sentence, then the calendar. How to read the dates is folded at the
  // foot: a reader once met several dense paragraphs before any entry.
  surface.appendChild(el('p', { class: 'lede' }, copy.lede));

  // The today slot: empty in the static HTML because "today" is the READER's
  // day, not the build's. Rendered-then-filled rather than inserted from
  // nothing, so the enhancement only ever writes into an element that is
  // already in the served markup.
  const todaySlot = el('div', null);
  todaySlot.id = 'today-slot';
  surface.appendChild(todaySlot);

  const reading = explainer(EXPLAINER_ID, copy.explainerLabel, copy.explainerLead, data.caveats,
    [withLink(copy.explainerCarriedHistory, OFCOM_LETTERS.reissued.named, OFCOM_LETTERS.reissued.href),copy.explainerUnparsedSeries, copy.explainerFurtherWorking]);
  // What the script adds is about the page, not about any entry, so it stands
  // after the list of notes an entry can carry rather than inside it.
  reading.appendChild(el('p', { class: 'note otd-script-note' }, copy.enhanceNote));

  if (data.entries.length === 0) {
    surface.appendChild(el('p', { class: 'note' }, copy.empty));
    surface.appendChild(reading);
    return surface;
  }

  const legend = new Map(data.caveats.map((c) => [c.id, c]));
  /** @type {Map<string, OnThisDayEntry[]>} */
  const byMonthDay = new Map();
  for (const entry of data.entries) {
    const list = byMonthDay.get(entry.monthDay);
    if (list === undefined) byMonthDay.set(entry.monthDay, [entry]);
    else list.push(entry);
  }

  const calendar = el('div', { class: 'otd-calendar' });
  for (let month = 1; month <= 12; month += 1) {
    const mm = String(month).padStart(2, '0');
    const monthDays = [...byMonthDay.keys()].filter((md) => md.startsWith(`${mm}-`)).sort();
    if (monthDays.length === 0) continue;
    const h2 = el('h2', { class: 'otd-month' }, MONTH_NAMES[month - 1]);
    h2.id = `m-${mm}`;
    calendar.appendChild(h2);
    for (const monthDay of monthDays) {
      const dayEntries = byMonthDay.get(monthDay) ?? [];
      const tl = el('div', { class: 'tl' });
      // The day key rides as an attribute VALUE, so the enhancement matches on
      // it by comparison rather than by building a selector out of data.
      tl.setAttribute('data-day', monthDay);
      const when = el('div', { class: 'when' }, dayHeading(monthDay));
      when.id = dayAnchor(monthDay);
      tl.appendChild(when);
      const track = el('div', { class: 'track' });
      for (const entry of dayEntries) track.appendChild(entryLine(entry, data, legend));
      tl.appendChild(track);
      calendar.appendChild(tl);
    }
  }
  surface.appendChild(calendar);
  surface.appendChild(el('p', { class: 'note otd-count' }, fill(copy.countFoot, { count: data.count, days: data.days })));
  surface.appendChild(reading);
  return surface;
}

/**
 * Render the calendar into `root` (the page's #sections host). This is the
 * FALLBACK path only — it exists for a page served without its build-time
 * stamp — and it renders through the very same renderStatic the build uses, so
 * the two contexts cannot produce different content.
 * @param {HTMLElement} root
 * @param {OnThisDayData} data
 * @returns {HTMLElement} the rendered component root
 */
export function renderOnThisDay(root, data) {
  const surface = renderStatic(data);
  root.replaceChildren(surface);
  return surface;
}

/**
 * The calendar's progressive enhancement, over the EXISTING static DOM: the
 * glossary popovers become a well-mannered set, and the reader's own "today"
 * signpost is written into the slot the static render left for it. Nothing is
 * re-rendered and nothing is re-fetched.
 * @param {HTMLElement} root  the component root
 * @returns {void}
 */
export function enhance(root) {
  wireTermPopovers(root);
  wireFoldLinks(root);
  enhanceToday(root);
}

/**
 * How many entries the RENDERED calendar carries for a calendar day. The count
 * is read from the static DOM — the entries standing on the page — so the
 * signpost can never state a figure the page itself does not show.
 * @param {HTMLElement} root
 * @param {string} monthDay 'mm-dd'
 * @returns {number}
 */
export function renderedEntriesOnDay(root, monthDay) {
  // Matched by comparing the attribute VALUE, never by building a selector out
  // of it: a day key is data, and data never becomes a selector.
  const day = [...root.querySelectorAll('.tl')].find((t) => t.getAttribute('data-day') === monthDay);
  return day === undefined ? 0 : day.querySelectorAll('.evt').length;
}

/**
 * Write the viewer's "today" signpost into the slot the static render left.
 * Returns what was decided, for the jsdom tests.
 * @param {HTMLElement} root  the component root
 * @param {Date} [now]
 * @returns {{ monthDay: string, found: boolean, entries: number } | null}
 */
export function enhanceToday(root, now = new Date()) {
  const slot = root.querySelector('#today-slot');
  if (slot === null) return null;
  const copy = V1_COPY.history.onThisDay;
  const monthDay = todayMonthDay(now);
  const human = dayHeading(monthDay);
  const entries = renderedEntriesOnDay(root, monthDay);

  const callout = el('p', { class: 'callout otd-today-note' });
  if (entries > 0) {
    callout.append(`${fill(copy.todayLead, { day: human })} – `);
    const a = link(`#${dayAnchor(monthDay)}`, fill(copy.todayEntriesLink, { count: `${entries} ${entries === 1 ? 'entry' : 'entries'}` }));
    callout.appendChild(a);
    callout.append(copy.todayIn);
    slot.replaceChildren(callout);
    startCalendarFrom(root, monthDay);
    return { monthDay, found: true, entries };
  }
  callout.append(fill(copy.todayNone, { day: human }));
  // The next day that has an entry, read from the days standing on the page:
  // the first after today, or the year's first when none follows.
  const days = [...root.querySelectorAll('.tl')].map((t) => t.getAttribute('data-day') ?? '').filter((d) => d !== '').sort();
  const next = days.find((d) => d > monthDay) ?? days[0];
  if (next !== undefined) {
    callout.append(copy.todayNext);
    callout.appendChild(link(`#${dayAnchor(next)}`, dayHeading(next)));
    callout.append('.');
  }
  slot.replaceChildren(callout);
  startCalendarFrom(root, monthDay);
  return { monthDay, found: false, entries: 0 };
}

/**
 * Start the calendar from the reader's month: the months from it onward move
 * to the top and the earlier ones follow, each still under its own heading. The
 * page is served January-first because the build cannot know the reader's day;
 * this MOVES the elements already there and re-renders none, so every entry,
 * count and anchor is the one that was served.
 * @param {HTMLElement} root
 * @param {string} monthDay 'mm-dd', the reader's day
 * @returns {void}
 */
function startCalendarFrom(root, monthDay) {
  const calendar = root.querySelector('.otd-calendar');
  if (calendar === null) return;
  const month = `m-${monthDay.slice(0, 2)}`;
  const children = [...calendar.children];
  // The first month heading at or after the reader's month. Month ids are
  // zero-padded, so they compare as text.
  const from = children.findIndex((child) => child.classList.contains('otd-month') && child.id >= month);
  if (from <= 0) return;
  calendar.append(...children.slice(0, from));
  // A reader who opened the page at a day was scrolled to it before this ran,
  // and the move has just shifted it. Bring that day back into view.
  const wanted = decodeHash(globalThis.location?.hash ?? '');
  if (wanted === '') return;
  const target = [...root.querySelectorAll('[id]')].find((candidate) => candidate.id === wanted);
  if (target !== undefined && typeof target.scrollIntoView === 'function') target.scrollIntoView();
}

/**
 * The element id an address's fragment names, or '' when it names none or is
 * not decodable (a malformed escape is somebody's typo, not a reason to throw).
 * @param {string} hash e.g. '#d-03-03'
 * @returns {string}
 */
function decodeHash(hash) {
  if (!hash.startsWith('#')) return '';
  try {
    return decodeURIComponent(hash.slice(1));
  } catch {
    return '';
  }
}
