// @ts-check
// v1 HOME SECTION REGISTRY (issue #921): the home page as a config array of
// section ids resolved against a registry of { id, mount(host, model) } — the
// browser twin of src/ci/render/v1-sections.ts. renderHomeSections appends one
// <section data-section="id"> per entry in HOME_SECTION_ORDER and mounts each
// section's live DOM into it, throwing on any id with no registered mount. The
// section bodies are static (the home page needs no per-request data); the few
// build-stampable figures ride in the model with grounded defaults.

import { V1_COPY, EVENT_TIME_GLOSS, ASSERTION_TIME_GLOSS } from './copy.js';
import { RECORD_FACTS } from './record-facts.js';
import { el } from './el.js';

// The bitemporal glosses are imported so the home module participates in the
// same verbatim-gloss guarantee the dial does (they are re-exported for any
// home-side surface that names the two clocks). Referenced here to keep the
// import meaningful to tooling.
export const HOME_BITEMPORAL_GLOSSES = [EVENT_TIME_GLOSS, ASSERTION_TIME_GLOSS];

// Everything here is built through el(), whose render document is the browser's
// own or the Node build's jsdom, so the deploy can stamp the manifest-derived
// sections into the no-script page from this same code
// (src/ci/build-v1-home-static.ts).

// The target goes to el() with the element, never onto the element afterwards:
// el() guards the attributes it is handed, and nothing guards a setAttribute
// on the node it returns.
/** @param {string} href @param {string} label @param {string | null} [cls] */
const link = (href, label, cls = null) => el('a', { class: cls || null, href }, label);

// The archive figures, centralised in one place. The dated-fact newest-date and
// publications-held pair is READ from the single build-injected source of truth
// (record-facts.js, issues #965/#966), so the readout row, the archive-span dial
// and the site-bar chip cannot split — one figure, authored once and stamped at
// build time. The remaining figures (the 1903 history horizon, the latest-
// register callsign total, the ISO/month rendering of the newest date) are
// hand-authored CONSTANTS. The page itself states only the count and the two
// held-run years from here, and only until a manifest arrives: the deploy
// replaces them in the served page (see staticHomeModel in
// src/ci/build-v1-home-static.ts for when it refuses instead), and the script
// does not draw over the served page (renderHomeOverBaseline). The rest feed
// the registered sections that are on no page (see HOME_SECTION_REGISTRY).
// Citations:
//  - 1903: the earliest dated allocation the record holds
//    (reports/sequence-analytics.md, "Dated allocations 1903-05-03 → …"), pinned
//    to that report by site/v1/sections.test.ts.
//  - 158,318 callsigns in the 2026-06-23 register, the newest when these
//    defaults were written; the deployed figure comes from the manifest.
//  - The 2013 held-run start is drawn from the archive's own extent and has no
//    single citable report; it is an honestly-noted centralised constant.
const GROUNDED_ARCHIVE = {
  latestDateIso: '2026-06-23',
  latestDateLabel: RECORD_FACTS.date,
  latestMonthLabel: 'June 2026',
  callsigns: 158318,
  publicationsHeld: RECORD_FACTS.count,
  heldStartYear: 2013,
  latestYear: 2026,
  historyStartYear: 1903,
};

// The home model. Every figure reads from GROUNDED_ARCHIVE above — one source
// for the readout row and the span dial. The three from-the-record facts are real, notable and
// record-scoped, and ship as a static placeholder pool ready for build-time
// rotation.
/**
 * The archive-span facts the dial reads. Every field is build-derived from the
 * same grounded source that feeds the readout row.
 * @typedef {object} HoldingPublication
 * @property {string} vintage  the publication's data vintage (ISO date or month)
 * @property {string} kind     dataset-class key driving the mark's tint (never colour alone)
 * @property {string} letter   the kind's single letter (R/A/I/F/S/T/C) — the colour-independent cue
 * @property {string} title    the dataset title (the marker's hover/text-parity detail)
 * @property {number} rows     row count (the hover/text-parity detail)
 * @property {boolean} latest  the single newest register snapshot — the ringed mark
 */
/**
 * @typedef {object} HoldingMilestone
 * @property {string} start     ISO year/month; === end for a point milestone
 * @property {string} end       later value for a loosely-dated range
 * @property {boolean} range    whether this is a range (a loosely-dated event)
 * @property {string} label     record-scoped, claims-bar wording
 * @property {string} citation  the in-repo citation — never empty
 * @property {string} [series]  the prefix series, for series-introduction milestones
 */
/**
 * @typedef {object} ArchiveSpan
 * @property {number} historyStartYear  earliest dated material the record reaches back to
 * @property {number} heldStartYear     first held publication — the scale-break boundary
 * @property {number} latestYear        the newest held publication's year
 * @property {string} latestLabel       humanised newest-held date (shared with the dated-fact chip)
 * @property {number} count             publications held (shared with the dated-fact chip)
 * @property {HoldingPublication[]} [publications]  the down-markers; absent or empty where the marks are not drawn (the defaults, and the stamped no-script page)
 * @property {HoldingMilestone[]} [milestones]      the up-markers; absent or empty where the marks are not drawn
 * @property {string} [rotationSeed]    build-stable seed for the milestone rotation (never Math.random)
 */
/**
 * How many dated files came by one route, and the years they span.
 * @typedef {object} HoldingLane
 * @property {'open-data' | 'foi'} lane
 * @property {number} count
 * @property {number | null} firstYear
 * @property {number | null} lastYear
 */
/**
 * What the front page says about the files held.
 * @typedef {object} HomeFiles
 * @property {number} count          dated files held, the figure the header chip also states
 * @property {number} firstYear
 * @property {number} lastYear
 * @property {HoldingLane[] | null} lanes   the files by route; null where that is not known (the script's defaults, or a manifest built before routes were counted)
 * @property {{ date: string, records: number } | null} newest   the newest whole register's date, as the page words it, and its callsign count; null where the manifest names none
 */
/**
 * @typedef {object} HomeModel
 * @property {HomeFiles} files
 * @property {{ date: string, count: number }} facts
 * @property {{ k: string, v: string, u: string }[]} glance
 * @property {ArchiveSpan} span
 * @property {{ headline: string, sentence: string, callsign?: string }[]} fromTheRecord
 * @property {string} rotationSeed  build-stable seed for the from-the-record rotation (never Math.random)
 */

/**
 * The "at a glance" readout cells, projected from a set of figures. Defined once
 * so the grounded default and the manifest-derived enhancement build the readout
 * identically — the readout can never desync from the span dial beside it, since
 * both read the same figures (issue #965).
 * @param {{ count: number, callsigns: number, registerVintage: string, heldStartYear: number, latestYear: number, latestDateIso: string, latestMonthLabel: string }} f
 * @returns {{ k: string, v: string, u: string }[]}
 */
function glanceCells(f) {
  return [
    { k: 'publications', v: String(f.count), u: `folded, ${f.heldStartYear}–${f.latestYear}` },
    { k: 'callsigns', v: f.callsigns.toLocaleString('en-GB'), u: registerUnit(f.registerVintage) },
    { k: 'span held', v: `${f.latestYear - f.heldStartYear}y`, u: `${f.heldStartYear} → ${f.latestYear}` },
    { k: 'latest snapshot', v: f.latestDateIso, u: f.latestMonthLabel },
  ];
}

// The callsign total is the newest REGISTER's, and the newest publication of
// any kind can be something else (a later disclosure), so the total always
// names the register it was counted from rather than sitting beside the
// "latest snapshot" date as if the two described one publication.
/** @param {string} registerVintage */
const registerUnit = (registerVintage) => `register of ${registerVintage}`;

// The from-the-record fact about the newest register snapshot, written from its
// vintage and record count so the default and the manifest-derived model say it
// in the same words. It says "register snapshot", not "publication", for the
// reason above. It leads the pool, and enhanceHomeModel replaces it by that
// position.
/** @param {string} vintageIso @param {number} records */
function newestRegisterFact(vintageIso, records) {
  const total = records.toLocaleString('en-GB');
  return {
    headline: `${total} callsigns`,
    sentence: `The newest register snapshot held (${vintageIso}) records ${total} callsigns – the whole body a decade of publications is folded against.`,
  };
}

/** @returns {HomeModel} */
export function defaultHomeModel() {
  const g = GROUNDED_ARCHIVE;
  return {
    // What the defaults can say of the files: how many, and over which years.
    // Not how they divide by route, nor which list is newest - those come from
    // the manifest, and the page draws neither until it has them.
    files: { count: g.publicationsHeld, firstYear: g.heldStartYear, lastYear: g.latestYear, lanes: null, newest: null },
    facts: { date: g.latestDateLabel, count: g.publicationsHeld },
    // Holdings readouts, derived from the grounded source above.
    glance: glanceCells({
      count: g.publicationsHeld, callsigns: g.callsigns, registerVintage: g.latestDateIso, heldStartYear: g.heldStartYear,
      latestYear: g.latestYear, latestDateIso: g.latestDateIso, latestMonthLabel: g.latestMonthLabel,
    }),
    // The archive-span dial's facts — the same grounded figures, plus the deeper
    // history horizon the readout row does not itself surface.
    span: {
      historyStartYear: g.historyStartYear,
      heldStartYear: g.heldStartYear,
      latestYear: g.latestYear,
      latestLabel: g.latestDateLabel,
      count: g.publicationsHeld,
    },
    // The build-stable rotation seed for "from the record": the newest held
    // publication date, so the leading detail is chosen deterministically and
    // moves only when a NEW publication lands — an ordinary rebuild with the
    // same newest date shows the same lead (issue #965).
    rotationSeed: g.latestDateIso,
    // From-the-record notable-detail pool. A different detail leads each time
    // the newest publication changes, chosen by the seeded rotation above. Each
    // fact is record-scoped and sourced:
    //  1. The newest register snapshot's record count (newestRegisterFact):
    //     the hand-authored default here, replaced from the holdings manifest.
    //  2. reports/forbidden-suffix-history.md — 1,465 three-letter suffixes
    //     withheld in the 2016-09 disclosure; the set has since shifted
    //     (+JIZ, −QNF, −ZFJ by 2024).
    //  3. The M2 prefix block appears reserved-only across the publications
    //     held (no issued callsign in it): every M2 row in the archived
    //     register snapshots has status Reserved, pinned to the archive by
    //     site/v1/sections.test.ts.
    fromTheRecord: [
      newestRegisterFact(g.latestDateIso, g.callsigns),
      {
        headline: '1,465 withheld suffixes',
        sentence: 'The 2016 forbidden-suffix disclosure withheld 1,465 three-letter suffixes from new issues; the held record shows that set shifting since – one added, two dropped by 2024.',
      },
      {
        headline: 'M2 – reserved-only',
        sentence: 'Across the publications held, the M2 prefix block appears reserved-only: the record shows no issued callsign in it.',
        callsign: 'M7TEE',
      },
    ],
  };
}

// The build-derived holdings manifest (src/ci/build-home-holdings.ts), as fetched
// at runtime. Root-served (`holdings.json`) so the v1 surface stays self-
// contained.
/**
 * @typedef {object} HomeHoldings
 * @property {number} count
 * @property {number | null} heldStartYear
 * @property {number | null} latestYear
 * @property {string | null} latestDateIso
 * @property {{ vintage: string, records: number } | null} [latestRegister]  the newest register snapshot and its record count; absent or null when the manifest names none
 * @property {HoldingLane[] | null} [lanes]  the files by route; absent or null in a manifest built before routes were counted
 * @property {HoldingPublication[]} publications
 * @property {HoldingMilestone[]} milestones
 */

const HUMAN_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

// "23 June 2026" from an ISO date; null for anything that is not a full date, so
// a month-only value never implies a day.
/** @param {string | null} iso @returns {string | null} */
export function humaniseIsoDate(iso) {
  if (iso === null) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (m === null) return null;
  const month = HUMAN_MONTHS[Number(m[2]) - 1];
  return month === undefined ? null : `${Number(m[3])} ${month} ${m[1]}`;
}

// "June 2026" from an ISO date or month; null for anything without a parseable
// year+month, so the readout's snapshot unit is never a fabricated month.
/** @param {string | null} iso @returns {string | null} */
export function humaniseIsoMonth(iso) {
  if (iso === null) return null;
  const m = /^(\d{4})-(\d{2})/.exec(iso);
  if (m === null) return null;
  const month = HUMAN_MONTHS[Number(m[2]) - 1];
  return month === undefined ? null : `${month} ${m[1]}`;
}

/**
 * The newest publication's date as the page states it, at the precision the
 * manifest holds: "16 March 2027" for a full date, "April 2027" for a month,
 * "2027" for a bare year. The manifest's full newest date leads; where the
 * newest publication is dated only to the month or year (latestDateIso null),
 * its vintage is read from the publications list. Null when there is nothing
 * the page can state (no publications, or a value such as month 13), in which
 * case the page keeps its default and the deploy's stamp refuses.
 * @param {HomeHoldings} holdings
 * @returns {{ iso: string, label: string, monthLabel: string } | null}
 */
export function newestReading(holdings) {
  let iso = holdings.latestDateIso;
  if (iso === null) {
    for (const p of holdings.publications) if (iso === null || p.vintage > iso) iso = p.vintage;
  }
  if (iso === null) return null;
  const yearOnly = /^\d{4}$/.test(iso) ? iso : null;
  const monthLabel = humaniseIsoMonth(iso) ?? yearOnly;
  const label = humaniseIsoDate(iso) ?? monthLabel;
  return label === null || monthLabel === null ? null : { iso, label, monthLabel };
}

// Fold the build-derived holdings manifest into a home model: the span dial's
// figures, its bi-temporal marks and the newest register's callsign total
// become derived (retiring the hand-authored values for the enhanced render),
// while the one figure the manifest does not carry — the 1903 history horizon —
// stays the report-cited constant of the base model. The script applies it once
// the manifest arrives; the deploy applies it, without the marks, to stamp the
// no-script baseline (src/ci/build-v1-home-static.ts).
/** @param {HomeModel} base @param {HomeHoldings} holdings @returns {HomeModel} */
export function enhanceHomeModel(base, holdings) {
  const heldStartYear = holdings.heldStartYear ?? base.span.heldStartYear;
  const latestYear = holdings.latestYear ?? base.span.latestYear;
  const reading = newestReading(holdings);
  const latestLabel = reading?.label ?? base.span.latestLabel;
  // Project the "at a glance" readout from the SAME manifest the span dial reads,
  // so the two can never disagree (issue #965). The callsign total comes from
  // the manifest's newest register snapshot, and is kept from the base only
  // when the manifest names none; the newest-snapshot cell keeps the base cell
  // only when the manifest's newest date cannot be stated (newestReading).
  const register = holdings.latestRegister ?? null;
  const glance = base.glance.map((cell) => {
    if (cell.k === 'callsigns' && register !== null) return { ...cell, v: register.records.toLocaleString('en-GB'), u: registerUnit(register.vintage) };
    if (cell.k === 'publications') return { ...cell, v: String(holdings.count), u: `folded, ${heldStartYear}–${latestYear}` };
    if (cell.k === 'span held') return { ...cell, v: `${latestYear - heldStartYear}y`, u: `${heldStartYear} → ${latestYear}` };
    if (cell.k === 'latest snapshot') return reading === null ? cell : { ...cell, v: reading.iso, u: reading.monthLabel };
    return cell;
  });
  // The pool's leading fact is the one about the newest register (see
  // newestRegisterFact); the rest are not about any one publication.
  const fromTheRecord = register === null
    ? base.fromTheRecord
    : [newestRegisterFact(register.vintage, register.records), ...base.fromTheRecord.slice(1)];
  return {
    ...base,
    files: {
      count: holdings.count,
      firstYear: heldStartYear,
      lastYear: latestYear,
      lanes: holdings.lanes ?? null,
      // The newest whole register is named by its date, in words. A date that
      // cannot be put in words (a month only, or a value that is no date) is
      // stated to the precision it has, and failing that as written, rather
      // than dropped: it is the manifest's value, and the page adds none.
      newest: register === null ? null : {
        date: humaniseIsoDate(register.vintage) ?? humaniseIsoMonth(register.vintage) ?? register.vintage,
        records: register.records,
      },
    },
    facts: { date: latestLabel, count: holdings.count },
    glance,
    fromTheRecord,
    rotationSeed: reading?.iso ?? base.rotationSeed,
    span: {
      ...base.span,
      count: holdings.count,
      heldStartYear,
      latestYear,
      latestLabel,
      publications: holdings.publications,
      milestones: holdings.milestones,
      rotationSeed: reading?.iso ?? String(latestYear),
    },
  };
}

// Validate a parsed holdings.json against the HomeHoldings shape, returning a
// clean typed value or null on ANY mismatch — never `as` on untrusted network
// input (the #812 anti-pattern). The shared src/shared/json-shape.ts validator
// is a Node build module and cannot be imported into a browser module, so this
// is its browser-side equivalent; when it returns null the caller leaves the
// page as served.
/** @param {unknown} raw @returns {HomeHoldings | null} */
export function parseHoldings(raw) {
  if (raw === null || typeof raw !== 'object') return null;
  const o = /** @type {Record<string, unknown>} */ (raw);
  const isNumOrNull = (/** @type {unknown} */ v) => v === null || typeof v === 'number';
  const isStrOrNull = (/** @type {unknown} */ v) => v === null || typeof v === 'string';
  if (typeof o.count !== 'number' || !isNumOrNull(o.heldStartYear) || !isNumOrNull(o.latestYear) || !isStrOrNull(o.latestDateIso)) return null;
  if (!Array.isArray(o.publications) || !Array.isArray(o.milestones)) return null;

  /** @type {HoldingPublication[]} */
  const publications = [];
  for (const p of /** @type {unknown[]} */ (o.publications)) {
    if (p === null || typeof p !== 'object') return null;
    const q = /** @type {Record<string, unknown>} */ (p);
    if (typeof q.vintage !== 'string' || typeof q.kind !== 'string' || typeof q.letter !== 'string'
      || typeof q.title !== 'string' || typeof q.rows !== 'number' || typeof q.latest !== 'boolean') return null;
    publications.push({ vintage: q.vintage, kind: q.kind, letter: q.letter, title: q.title, rows: q.rows, latest: q.latest });
  }

  /** @type {HoldingMilestone[]} */
  const milestones = [];
  for (const m of /** @type {unknown[]} */ (o.milestones)) {
    if (m === null || typeof m !== 'object') return null;
    const q = /** @type {Record<string, unknown>} */ (m);
    if (typeof q.start !== 'string' || typeof q.end !== 'string' || typeof q.range !== 'boolean'
      || typeof q.label !== 'string' || typeof q.citation !== 'string') return null;
    milestones.push({
      start: q.start, end: q.end, range: q.range, label: q.label, citation: q.citation,
      ...(typeof q.series === 'string' ? { series: q.series } : {}),
    });
  }

  // Absent in a manifest built before the field existed (a cached copy from an
  // earlier deploy): read as "none named". Present and wrong-shaped fails the
  // whole parse, as every other field does.
  /** @type {{ vintage: string, records: number } | null} */
  let latestRegister = null;
  if (o.latestRegister !== undefined && o.latestRegister !== null) {
    if (typeof o.latestRegister !== 'object') return null;
    const r = /** @type {Record<string, unknown>} */ (o.latestRegister);
    if (typeof r.vintage !== 'string' || typeof r.records !== 'number' || !Number.isInteger(r.records) || r.records < 0) return null;
    latestRegister = { vintage: r.vintage, records: r.records };
  }

  // The files by route. Absent in a manifest built before routes were counted:
  // read as "not known", and the page draws no table. Present and wrong fails
  // the whole parse - including counts that do not add up to the total, since
  // a table contradicting the figure in the page header is worse than the page
  // as served.
  /** @type {HoldingLane[] | null} */
  let lanes = null;
  if (o.lanes !== undefined && o.lanes !== null) {
    if (!Array.isArray(o.lanes)) return null;
    const isYearOrNull = (/** @type {unknown} */ v) => v === null || (typeof v === 'number' && Number.isInteger(v));
    lanes = [];
    for (const l of /** @type {unknown[]} */ (o.lanes)) {
      if (l === null || typeof l !== 'object') return null;
      const q = /** @type {Record<string, unknown>} */ (l);
      if (q.lane !== 'open-data' && q.lane !== 'foi') return null;
      if (typeof q.count !== 'number' || !Number.isInteger(q.count) || q.count < 0) return null;
      if (!isYearOrNull(q.firstYear) || !isYearOrNull(q.lastYear)) return null;
      if (lanes.some((seen) => seen.lane === q.lane)) return null;
      lanes.push({ lane: q.lane, count: q.count, firstYear: /** @type {number | null} */ (q.firstYear), lastYear: /** @type {number | null} */ (q.lastYear) });
    }
    if (lanes.reduce((sum, l) => sum + l.count, 0) !== o.count) return null;
  }

  return {
    count: o.count,
    lanes,
    heldStartYear: o.heldStartYear,
    latestYear: o.latestYear,
    latestDateIso: o.latestDateIso,
    latestRegister,
    publications,
    milestones,
  };
}

// ---------------------------------------------------------------------------
// The archive-span dial geometry — pure, so the reading it draws is pinned by
// test independently of the DOM. Given the build-derived ArchiveSpan it returns
// whether there is a reading worth drawing at all, whether a distinct earlier-
// history segment (and the scale break) applies, and the tick/needle geometry.
/**
 * @typedef {object} SpanDialGeometry
 * @property {boolean} render        whether there is a held run worth drawing
 * @property {boolean} showHistory   whether a distinct history segment + scale break applies
 * @property {number} heldDivisions  year cells across the dense held run (always >= 1)
 * @property {number} needleLeft     the current reading's position within the held run, percent
 * @property {number} count
 * @property {number} historyStartYear
 * @property {number} heldStartYear
 * @property {number} latestYear
 * @property {PipGeometry[]} pips         the down-markers, positioned within the held run
 * @property {number} maxStack            deepest same-vintage stack (sizes the down-band)
 * @property {MilestoneGeometry[]} milestones  the up-markers, positioned within their segment
 */
/**
 * @typedef {object} PipGeometry
 * @property {number} leftPct  position within the held segment, percent
 * @property {number} stack    0-based depth within its same-vintage stack (co-dated pips stack downward)
 * @property {string} vintage
 * @property {string} kind
 * @property {string} letter
 * @property {string} title
 * @property {number} rows
 * @property {boolean} latest
 */
/**
 * @typedef {object} MilestoneGeometry
 * @property {'history' | 'held'} seg  the segment the mark sits in
 * @property {number} leftPct   the label/point position within that segment, percent
 * @property {number} startLeft  the range's left edge within that segment, percent
 * @property {number} endLeft    the range's right edge within that segment, percent
 * @property {boolean} range
 * @property {string} start
 * @property {string} end
 * @property {string} label
 * @property {string} citation
 * @property {string} [series]
 */

/** @param {number} value @param {number} lo @param {number} hi */
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));

// The fractional-year position of an ISO year / month / day ('2018-10' ->
// 2018.75). Month and day move the value within the year so a mark sits at its
// real vintage, not merely its year column. NaN for an unparseable value, so a
// bad vintage cannot silently position at year zero.
/** @param {string} iso @returns {number} */
export function fractionalYearOf(iso) {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(iso);
  if (m === null) return Number.NaN;
  const year = Number(m[1]);
  const month = m[2] !== undefined ? Number(m[2]) : 1;
  const day = m[3] !== undefined ? Number(m[3]) : 1;
  return year + (month - 1) / 12 + (day - 1) / 372;
}

// The initial focused milestone for the paginated caption: a DETERMINISTIC
// rotation seeded from a build-stable value (never Math.random at render, so a
// rebuild — not a page view — moves the selection). Always a valid index.
/** @param {number} count @param {string} seed @returns {number} */
export function milestoneRotationStart(count, seed) {
  if (count <= 0) return 0;
  let sum = 0;
  for (const ch of String(seed)) sum = (sum + ch.charCodeAt(0)) % 100000;
  return sum % count;
}

/** @param {ArchiveSpan} span @returns {SpanDialGeometry} */
export function spanDialGeometry(span) {
  const { historyStartYear, heldStartYear, latestYear, count } = span;
  const heldFinite = Number.isFinite(heldStartYear) && Number.isFinite(latestYear);
  // Corrupt input: dated, but the held run ends before it starts. This is a data
  // error, not the legitimate empty-archive state (count <= 0) — so fail loud
  // rather than render:false, which would silently read as "nothing held".
  if (heldFinite && latestYear < heldStartYear) {
    throw new RangeError(`spanDialGeometry: held run ends (${latestYear}) before it starts (${heldStartYear}) — corrupt span dates`);
  }
  const validHeld = heldFinite;
  // No publications held, or no usable held-run dates: there is no reading to
  // draw, so the dial is omitted. The readout row still carries every figure as
  // text, so nothing is lost — the dial is its decorative-plus-informative twin.
  const render = count > 0 && validHeld;
  const heldYears = validHeld ? latestYear - heldStartYear : 0;
  // A single-date held run (start === latest) collapses to one cell rather than
  // dividing the axis by zero; the needle then sits at that sole reading.
  const heldDivisions = Math.max(1, heldYears);
  // The current reading is the newest held publication — the right end of the
  // dense run (a collapsed single-point run reads at that same sole position).
  const needleLeft = 100;
  // A distinct history segment (and the scale break) is drawn only where the
  // record genuinely reaches back before the held run began.
  const showHistory = render && Number.isFinite(historyStartYear) && historyStartYear < heldStartYear;

  // The bi-temporal marks (issue #921). Publications position within the held
  // run (assertion time, drawn DOWN); milestones position within whichever
  // segment contains them (event time, drawn UP). A collapsed single-year run
  // reads every mark at the sole reading rather than dividing by zero.
  const heldSpan = latestYear - heldStartYear;
  const histSpan = heldStartYear - historyStartYear;
  /** @param {number} f */
  const posInHeld = (f) => clamp(heldSpan > 0 ? ((f - heldStartYear) / heldSpan) * 100 : 100, 0, 100);
  /** @param {number} f */
  const posInHist = (f) => clamp(histSpan > 0 ? ((f - historyStartYear) / histSpan) * 100 : 0, 0, 100);

  // Publications that share an exact vintage land on the same x. Rather than
  // overprint (which would hide 43% of the real marks), co-dated pips STACK
  // downward — the assertion direction — so every held publication is visibly
  // present. `stack` is the pip's 0-based depth within its vintage; `maxStack`
  // sizes the down-band so the deepest stack fits.
  /** @type {Map<string, number>} */
  const stackDepth = new Map();
  /** @type {PipGeometry[]} */
  const pips = render
    ? (span.publications ?? [])
        .filter(p => Number.isFinite(fractionalYearOf(p.vintage)))
        .map(p => {
          const depth = stackDepth.get(p.vintage) ?? 0;
          stackDepth.set(p.vintage, depth + 1);
          return {
            leftPct: posInHeld(fractionalYearOf(p.vintage)),
            stack: depth,
            vintage: p.vintage, kind: p.kind, letter: p.letter, title: p.title, rows: p.rows, latest: p.latest === true,
          };
        })
    : [];
  const maxStack = pips.length > 0 ? Math.max(...stackDepth.values()) : 0;

  /** @type {MilestoneGeometry[]} */
  const milestones = render
    ? (span.milestones ?? [])
        .filter(m => Number.isFinite(fractionalYearOf(m.start)) && Number.isFinite(fractionalYearOf(m.end)))
        .map(m => {
          const fStart = fractionalYearOf(m.start);
          const fEnd = fractionalYearOf(m.end);
          const mid = (fStart + fEnd) / 2;
          const seg = showHistory && mid < heldStartYear ? 'history' : 'held';
          const pos = seg === 'history' ? posInHist : posInHeld;
          const startLeft = pos(Math.min(fStart, fEnd));
          const endLeft = pos(Math.max(fStart, fEnd));
          return {
            seg, leftPct: (startLeft + endLeft) / 2, startLeft, endLeft,
            range: m.range === true, start: m.start, end: m.end, label: m.label, citation: m.citation, series: m.series,
          };
        })
    : [];

  return { render, showHistory, heldDivisions, needleLeft, count, historyStartYear, heldStartYear, latestYear, pips, maxStack, milestones };
}

// Fill a wording template's {placeholders} from a values map.
/** @param {string} tpl @param {Record<string, string | number>} vals */
const fillTemplate = (tpl, vals) =>
  tpl.replace(/\{(\w+)\}/g, (/** @type {string} */ _m, /** @type {string} */ key) => String(vals[key] ?? ''));

// ---------------------------------------------------------------------------
// Section mounts. Each renders into its own host element (the <section> the
// renderer created), using textContent for every data-derived value. Body
// sections mount their content on a `.surface` legibility panel — the same
// carded component the callsign page uses — so no body content sits bare on the
// page ground (the round-3 backing-surface rule); only the header/footer bars
// and the ground itself are uncarded.

/** @param {HTMLElement} host */
function mountLookupHero(host) {
  const head = el('header', { class: 'head hero' });
  head.appendChild(el('h1', null, V1_COPY.home.title));
  head.appendChild(el('p', { class: 'lede' }, V1_COPY.home.lede));

  const form = el('form', { class: 'lookup' });
  form.setAttribute('role', 'search');
  form.setAttribute('aria-label', V1_COPY.home.lookupLabel);
  form.setAttribute('action', 'callsign.html');
  form.setAttribute('method', 'get');
  const lbl = el('label', { class: 'lk-lbl' }, V1_COPY.home.lookupLabel);
  lbl.setAttribute('for', 'csq');
  form.appendChild(lbl);
  const row = el('div', { class: 'lk-row' });
  const input = el('input', { class: 'lk-in' });
  input.setAttribute('id', 'csq');
  input.setAttribute('name', 'c');
  input.setAttribute('type', 'text');
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('spellcheck', 'false');
  input.setAttribute('placeholder', V1_COPY.home.placeholder);
  row.appendChild(input);
  const go = el('button', { class: 'lk-go' }, V1_COPY.home.lookupButton);
  go.setAttribute('type', 'submit');
  row.appendChild(go);
  form.appendChild(row);
  head.appendChild(form);
  // Who does not run the site, said where a reader about to trust a lookup
  // will see it. How a lookup is resolved is not their concern, and a line
  // explaining it sat here once.
  head.appendChild(el('p', { class: 'hero-note' }, V1_COPY.home.independent));
  host.appendChild(head);
}

/**
 * The years a route's files span: one year said once, a run as "first to
 * last", and "none" where the route holds no dated file.
 * @param {HoldingLane} lane
 * @returns {string}
 */
function laneYears(lane) {
  if (lane.firstYear === null || lane.lastYear === null) return V1_COPY.home.filesNoYears;
  return lane.firstYear === lane.lastYear
    ? String(lane.firstYear)
    : fillTemplate(V1_COPY.home.filesYearSpan, { first: lane.firstYear, last: lane.lastYear });
}

/** @param {HTMLElement} host @param {HomeModel} model */
function mountFiles(host, model) {
  const copy = V1_COPY.home;
  const files = model.files;
  host.appendChild(el('h2', null, copy.filesLabel));
  if (files.lanes !== null) {
    const table = el('table', { class: 'files-table' });
    const head = el('tr');
    for (const label of [copy.filesKind, copy.filesHeld, copy.filesYears]) {
      const th = el('th', null, label);
      th.setAttribute('scope', 'col');
      head.appendChild(th);
    }
    table.appendChild(el('thead', null, head));
    const body = el('tbody');
    for (const lane of files.lanes) {
      const row = el('tr');
      row.appendChild(el('td', null, lane.lane === 'open-data' ? copy.filesLanePublished : copy.filesLaneFoi));
      row.appendChild(el('td', null, lane.count.toLocaleString('en-GB')));
      row.appendChild(el('td', null, laneYears(lane)));
      body.appendChild(row);
    }
    table.appendChild(body);
    host.appendChild(table);
  } else {
    host.appendChild(el('p', { class: 'files-total' },
      fillTemplate(copy.filesTotal, { count: files.count.toLocaleString('en-GB'), first: files.firstYear, last: files.lastYear })));
  }
  if (files.newest !== null) {
    host.appendChild(el('p', { class: 'files-newest' },
      fillTemplate(copy.filesNewest, { date: files.newest.date, records: files.newest.records.toLocaleString('en-GB') })));
  }
  const all = el('p', { class: 'files-all' });
  all.appendChild(link('how-to-get-the-raw-data.html', fillTemplate(copy.filesAll, { count: files.count.toLocaleString('en-GB') })));
  host.appendChild(all);
}

/** @param {HTMLElement} host @param {HomeModel} model */
function mountAtAGlance(host, model) {
  const surface = el('section', { class: 'surface' });
  surface.appendChild(el('h2', { class: 'lbl' }, V1_COPY.home.atAGlanceLabel));
  const grid = el('div', { class: 'readout' });
  for (const cell of model.glance) {
    const c = el('div', { class: 'cell' });
    c.appendChild(el('div', { class: 'k' }, cell.k));
    c.appendChild(el('div', { class: 'v' }, cell.v));
    c.appendChild(el('div', { class: 'u' }, cell.u));
    grid.appendChild(c);
  }
  surface.appendChild(grid);
  mountSpanDial(surface, model.span);
  host.appendChild(surface);
}

// The compact archive-span dial: a miniature of the site's dial language. It
// derives everything from the build-derived ArchiveSpan (never a view literal),
// and is the readout row's decorative-plus-informative twin — so it carries
// role="img" with an aria-label summarising the reading, its scale is
// aria-hidden, and every fact it shows is also present as text (the readout row
// above, and the dial's own text foot). A span with nothing to draw is omitted
// rather than rendered empty.
/** @param {HTMLElement} host @param {ArchiveSpan} span */
function mountSpanDial(host, span) {
  const geo = spanDialGeometry(span);
  if (!geo.render) return;
  const S = V1_COPY.home.span;
  const vals = {
    count: geo.count,
    heldStart: geo.heldStartYear,
    latest: geo.latestYear,
    historyStart: geo.historyStartYear,
    asOf: span.latestLabel,
  };

  // The bi-temporal marks are drawn only when the build-derived holdings
  // manifest's marks are in the model; without them (the defaults, and the
  // stamped no-script page) the dial carries the axis, count and needle plus an
  // honest note that the marks appear with the script.
  const enhanced = geo.pips.length > 0 || geo.milestones.length > 0;

  const dial = el('div', { class: enhanced ? 'spandial enhanced' : 'spandial' });
  dial.setAttribute('role', 'img');
  // The reading, in the aria-label: the base summary, plus the marks named as a
  // count over the run and the milestones listed, so nothing the marks show is
  // conveyed by colour or position alone.
  let aria = fillTemplate(geo.showHistory ? S.ariaWithHistory : S.ariaHeldOnly, vals);
  if (geo.pips.length > 0) {
    aria += fillTemplate(S.ariaPublicationsClause, { count: geo.pips.length, heldStart: geo.heldStartYear, latest: geo.latestYear });
  }
  if (geo.milestones.length > 0) {
    aria += fillTemplate(S.ariaMilestonesClause, { list: geo.milestones.map(m => m.label).join(', ') });
  }
  dial.setAttribute('aria-label', aria);

  // Header: label + the visible range it covers.
  const head = el('div', { class: 'sd-head' });
  head.appendChild(el('span', { class: 'sd-lbl' }, S.label));
  const rangeStart = geo.showHistory ? geo.historyStartYear : geo.heldStartYear;
  head.appendChild(el('span', { class: 'sd-range' }, `${rangeStart} – ${geo.latestYear}`));
  dial.appendChild(head);

  // The milestone marks, built up front so the caption's pagination can toggle
  // their focus state. Parallel to geo.milestones by index.
  /** @type {HTMLElement[]} */
  const milestoneMarks = geo.milestones.map((m) => {
    const mark = el('span', { class: m.range ? 'sd-up range' : 'sd-up' });
    if (m.range) {
      mark.style.left = `${m.startLeft}%`;
      mark.style.width = `${Math.max(0, m.endLeft - m.startLeft)}%`;
    } else {
      mark.style.left = `${m.leftPct}%`;
    }
    mark.appendChild(el('span', { class: 'sd-up-stem' }));
    mark.appendChild(el('span', { class: 'sd-up-head' }));
    return mark;
  });

  // The scale itself is decorative reinforcement — the reading is in the
  // aria-label and the text foot, so it is hidden from assistive technology.
  const scale = el('div', { class: 'sd-scale' });
  scale.setAttribute('aria-hidden', 'true');

  if (geo.showHistory) {
    const hist = el('div', { class: 'sd-seg history' });
    hist.appendChild(el('div', { class: 'sd-cap' }, S.historyCap));
    hist.appendChild(el('div', { class: 'sd-base' }));
    for (const left of ['0', '50%', '100%']) {
      const tick = el('span', { class: 'sd-tick' });
      tick.style.left = left;
      hist.appendChild(tick);
    }
    const yr = el('span', { class: 'sd-yr edge-l' }, String(geo.historyStartYear));
    yr.style.left = '0';
    hist.appendChild(yr);
    // Any milestone whose event falls in the earlier-history segment.
    geo.milestones.forEach((m, i) => { if (m.seg === 'history') hist.appendChild(milestoneMarks[i]); });
    scale.appendChild(hist);

    const brk = el('div', { class: 'sd-break' });
    brk.appendChild(el('span'));
    brk.appendChild(el('span'));
    scale.appendChild(brk);
  }

  const held = el('div', { class: 'sd-seg held' });
  held.appendChild(el('div', { class: 'sd-cap on' }, fillTemplate(S.heldCap, vals)));
  held.appendChild(el('div', { class: 'sd-base on' }));
  const ticks = el('div', { class: 'sd-ticks' });
  for (let i = 0; i < geo.heldDivisions; i++) ticks.appendChild(el('span'));
  held.appendChild(ticks);
  const yrStart = el('span', { class: 'sd-yr' }, String(geo.heldStartYear));
  yrStart.style.left = '0';
  held.appendChild(yrStart);
  // Only label the end year when the run actually spans more than a single point.
  if (geo.latestYear > geo.heldStartYear) {
    const yrEnd = el('span', { class: 'sd-yr' }, String(geo.latestYear));
    yrEnd.style.left = '100%';
    held.appendChild(yrEnd);
  }
  const needle = el('div', { class: 'sd-needle' });
  needle.style.left = `${geo.needleLeft}%`;
  needle.appendChild(el('span', { class: 'nd' }));
  needle.appendChild(el('span', { class: 'nlbl' }, fillTemplate(S.needleLabel, vals)));
  held.appendChild(needle);

  // Up-markers (event time) that fall in the held run.
  geo.milestones.forEach((m, i) => { if (m.seg === 'held') held.appendChild(milestoneMarks[i]); });

  // Down-markers (assertion time): one kind-tinted, lettered mark per held
  // publication at its vintage, the single newest register snapshot ringed. The
  // mark's kind rides a data attribute (the tint) AND its letter (never colour
  // alone); the hover title and the text-parity fold below carry the detail.
  if (geo.pips.length > 0) {
    // Co-dated pips stack downward (PIP_ROW px apart), so the down-band is sized
    // to the deepest stack and the enhanced axis reserves room below the base.
    const PIP_ROW = 15;
    dial.style.setProperty('--sd-down', `${Math.max(1, geo.maxStack) * PIP_ROW}px`);
    const downs = el('div', { class: 'sd-downs' });
    for (const pip of geo.pips) {
      const line = fillTemplate(pip.rows > 0 ? S.publicationLine : S.publicationLineNoRows, {
        title: pip.title, vintage: pip.vintage, rows: pip.rows.toLocaleString('en-GB'),
      });
      const mark = el('span', { class: pip.latest ? 'sd-pip latest' : 'sd-pip' }, pip.letter);
      mark.style.left = `${pip.leftPct}%`;
      mark.style.top = `${pip.stack * PIP_ROW}px`;
      mark.setAttribute('data-kind', pip.kind);
      mark.setAttribute('title', pip.latest ? `${line} · ${S.latestMarkLabel}` : line);
      downs.appendChild(mark);
    }
    held.appendChild(downs);
  }

  scale.appendChild(held);
  dial.appendChild(scale);

  // The milestone caption + its pagination (overwhelm control): a small,
  // deterministically-rotated selection is captioned at once, prev/next cycling
  // the full cited set with no viewport movement. Built before the foot so the
  // whole up-marker story sits together beneath the axis.
  if (geo.milestones.length > 0) mountMilestoneCaption(dial, geo.milestones, milestoneMarks, span.rotationSeed ?? String(geo.latestYear), S);

  // The kind legend: only the kinds actually present, letter + tint + plain
  // name, so the tint is never the sole cue. Decorative reinforcement of the
  // text-parity fold below, so hidden from assistive technology.
  if (geo.pips.length > 0) mountKindLegend(dial, geo.pips, S);

  // Text foot: the same facts in plain words, so nothing is conveyed by the
  // scale's colour or position alone. The reading ("as of <date>") leads and is
  // ALWAYS present here — the in-scale needle label that also carries it is
  // hidden at narrow widths, so the foot is the reading's text home on mobile.
  const foot = el('div', { class: 'sd-foot' });
  const readingItem = el('span');
  readingItem.append(`${S.footReading} `);
  readingItem.appendChild(el('b', null, span.latestLabel));
  foot.appendChild(readingItem);
  const heldItem = el('span');
  heldItem.appendChild(el('b', null, String(geo.count)));
  heldItem.append(` ${S.footHeld}`);
  foot.appendChild(heldItem);
  const runItem = el('span');
  runItem.appendChild(el('b', null, String(geo.heldStartYear)));
  runItem.append(' → ');
  runItem.appendChild(el('b', null, String(geo.latestYear)));
  runItem.append(` ${S.footRun}`);
  foot.appendChild(runItem);
  if (geo.showHistory) {
    const histItem = el('span');
    histItem.append(`${S.footHistory} `);
    histItem.appendChild(el('b', null, String(geo.historyStartYear)));
    foot.appendChild(histItem);
  }
  // Milestone count, in the text foot, so the up-marks are never position-only.
  if (geo.milestones.length > 0) {
    const mileItem = el('span');
    mileItem.appendChild(el('b', null, String(geo.milestones.length)));
    mileItem.append(` ${S.milestonesLabel}`);
    foot.appendChild(mileItem);
  }
  dial.appendChild(foot);

  // Text parity for the down-markers: the full held list behind a fold, so the
  // marks' kind/title/vintage/row-count are never conveyed by colour or position
  // alone — and the keyboard/AT reader reaches every publication without tabbing
  // 65 individual marks.
  if (geo.pips.length > 0) {
    const fold = el('details', { class: 'sd-holdlist' });
    fold.appendChild(el('summary', null, fillTemplate(S.allPublicationsSummary, { count: geo.pips.length })));
    const list = el('ul');
    for (const pip of geo.pips) {
      const kindName = /** @type {Record<string, string>} */ (S.kindLabels)[pip.kind] ?? pip.letter;
      const line = fillTemplate(pip.rows > 0 ? S.publicationLine : S.publicationLineNoRows, {
        title: pip.title, vintage: pip.vintage, rows: pip.rows.toLocaleString('en-GB'),
      });
      const li = el('li');
      li.append(`${kindName}: ${line}`);
      if (pip.latest) li.append(` · ${S.latestMarkLabel}`);
      list.appendChild(li);
    }
    fold.appendChild(list);
    dial.appendChild(fold);
  }

  // The honest no-JS / no-manifest note: shown only when the individual marks
  // are not drawn, so the static baseline never implies marks that are absent.
  if (!enhanced) dial.appendChild(el('div', { class: 'sd-note' }, S.enhanceNote));

  host.appendChild(dial);
}

// The milestone caption + pagination. The focused milestone is chosen by a
// deterministic build-seeded rotation (never Math.random), and prev/next cycle
// the full set — state-only, no viewport movement, an aria-live region so the
// change is announced. Each caption carries the milestone's own citation behind
// a "source" fold, so a milestone can never read as an uncited claim.
/**
 * @param {HTMLElement} dial
 * @param {MilestoneGeometry[]} milestones
 * @param {HTMLElement[]} marks
 * @param {string} seed
 * @param {typeof V1_COPY.home.span} S
 */
function mountMilestoneCaption(dial, milestones, marks, seed, S) {
  const wrap = el('div', { class: 'sd-milecap' });
  const bar = el('div', { class: 'sd-mile-bar' });
  bar.appendChild(el('span', { class: 'sd-mile-lbl' }, S.milestonesLabel));
  const pos = el('span', { class: 'sd-mile-pos' });
  bar.appendChild(pos);
  const nav = el('div', { class: 'sd-mile-nav' });
  const prev = el('button', { class: 'sd-mile-btn' }, '‹');
  prev.setAttribute('type', 'button');
  prev.setAttribute('aria-label', S.milestonePrev);
  const next = el('button', { class: 'sd-mile-btn' }, '›');
  next.setAttribute('type', 'button');
  next.setAttribute('aria-label', S.milestoneNext);
  nav.appendChild(prev);
  nav.appendChild(next);
  bar.appendChild(nav);
  wrap.appendChild(bar);

  const body = el('div', { class: 'sd-mile-body' });
  body.setAttribute('aria-live', 'polite');
  wrap.appendChild(body);

  let focused = milestoneRotationStart(milestones.length, seed);
  const paint = () => {
    const m = milestones[focused];
    pos.textContent = fillTemplate(S.milestonePosition, { i: focused + 1, n: milestones.length });
    marks.forEach((mark, i) => mark.classList.toggle('focus', i === focused));
    body.textContent = '';
    body.appendChild(el('div', { class: 'sd-mile-when' }, m.range ? `${m.start} – ${m.end}` : m.start));
    body.appendChild(el('div', { class: 'sd-mile-what' }, m.label));
    if (m.citation !== '') {
      const src = el('details', { class: 'sd-mile-src' });
      src.appendChild(el('summary', null, S.milestoneSourceLabel));
      src.appendChild(el('p', null, m.citation));
      body.appendChild(src);
    }
  };
  const step = (/** @type {number} */ delta) => { focused = (focused + delta + milestones.length) % milestones.length; paint(); };
  prev.addEventListener('click', () => step(-1));
  next.addEventListener('click', () => step(1));
  paint();

  dial.appendChild(wrap);
}

// The kind legend: one chip per kind PRESENT among the marks, in first-seen
// order, carrying the kind letter, its tint and its plain-English name. Hidden
// from assistive technology — the text-parity fold names each publication's kind
// in words — so the tint is reinforcement, never the sole cue.
/**
 * @param {HTMLElement} dial
 * @param {PipGeometry[]} pips
 * @param {typeof V1_COPY.home.span} S
 */
function mountKindLegend(dial, pips, S) {
  const seen = new Set();
  const legend = el('div', { class: 'sd-legend' });
  legend.setAttribute('aria-hidden', 'true');
  for (const pip of pips) {
    if (seen.has(pip.kind)) continue;
    seen.add(pip.kind);
    const item = el('span', { class: 'sd-legend-item' });
    const chip = el('span', { class: 'sd-legend-chip' }, pip.letter);
    chip.setAttribute('data-kind', pip.kind);
    item.appendChild(chip);
    item.appendChild(el('span', null, /** @type {Record<string, string>} */ (S.kindLabels)[pip.kind] ?? pip.letter));
    legend.appendChild(item);
  }
  dial.appendChild(legend);
}

/** @param {HTMLElement} host */
function mountWaysIn(host) {
  const surface = el('section', { class: 'surface' });
  surface.appendChild(el('h2', { class: 'lbl' }, V1_COPY.home.waysInLabel));
  const grid = el('div', { class: 'modules' });
  // Only the journeys the v1 surface serves. Unmigrated destinations do not
  // appear here — nothing on the surface points off it.
  const cards = [
    { idx: '01', card: V1_COPY.home.cards.lookup, href: 'callsign.html' },
    { idx: '02', card: V1_COPY.home.cards.rawData, href: 'how-to-get-the-raw-data.html' },
  ];
  for (const c of cards) {
    const mod = el('div', { class: 'mod' });
    const top = el('div', { class: 'top' });
    const name = el('div', { class: 'name' });
    name.appendChild(link(c.href, c.card.name));
    top.appendChild(name);
    top.appendChild(el('span', { class: 'idx' }, c.idx));
    mod.appendChild(top);
    mod.appendChild(el('p', { class: 'say' }, c.card.say));
    grid.appendChild(mod);
  }
  surface.appendChild(grid);
  host.appendChild(surface);
}

/** @param {HTMLElement} host @param {HomeModel} model */
function mountFromTheRecord(host, model) {
  const surface = el('section', { class: 'surface' });
  surface.appendChild(el('h2', { class: 'lbl' }, V1_COPY.home.fromTheRecordLabel));
  const watch = el('div', { class: 'watch' });
  const bar = el('div', { class: 'bar' });
  const chip = el('span', { class: 'chip' });
  chip.appendChild(el('span', { class: 'led' }));
  chip.append('from the pool');
  bar.appendChild(chip);
  watch.appendChild(bar);
  // The leading detail rotates with the record (issue #965): a deterministic
  // index seeded off the holdings date (never Math.random at render), so the
  // selection moves only when the newest held publication changes — never on
  // an ordinary rebuild or page view alone — matching the footer copy below.
  // Reuses the same seeded-rotation primitive the milestone caption uses, so
  // the rotation is defined once.
  const first = model.fromTheRecord[milestoneRotationStart(model.fromTheRecord.length, model.rotationSeed)];
  const body = el('div', { class: 'body' });
  const inner = el('div');
  inner.appendChild(el('div', { class: 'big mono' }, first.headline));
  const p = el('p');
  p.append(first.sentence);
  if (first.callsign !== undefined) {
    p.append(' See ');
    p.appendChild(link(`callsign.html?c=${encodeURIComponent(first.callsign)}`, first.callsign, 'cs'));
    p.append('.');
  }
  inner.appendChild(p);
  body.appendChild(inner);
  watch.appendChild(body);
  watch.appendChild(el('div', { class: 'rot-foot' }, V1_COPY.home.fromTheRecordFoot));
  surface.appendChild(watch);
  host.appendChild(surface);
}

/** @param {HTMLElement} host */
function mountScopeDisclaimer(host) {
  const fold = el('details', { class: 'fold' });
  fold.appendChild(el('summary', null, V1_COPY.home.scopeDisclaimerLabel));
  const b = el('div', { class: 'b' });
  b.appendChild(el('p', null, V1_COPY.home.scopeDisclaimer));
  fold.appendChild(b);
  host.appendChild(fold);
}

// ---------------------------------------------------------------------------
// The registry + order (the config array).

// The front page is the lookup beside the files held, and nothing else. It
// carried five sections: a reader had to pass a readout, a dial, two cards
// repeating the header, and a rotating fact before reaching anything to do.
export const HOME_SECTION_ORDER = [
  'lookup-hero',
  'files',
];

// The four sections after `files` are registered and no longer on the page.
// Their mounts, the dial among them, stay until their removal is agreed: it is
// a large deletion of tested work, and the registry is where a page would ask
// for one back.
/** @type {Record<string, { id: string, mount: (host: HTMLElement, model: HomeModel) => void }>} */
export const HOME_SECTION_REGISTRY = {
  'lookup-hero': { id: 'lookup-hero', mount: mountLookupHero },
  'files': { id: 'files', mount: mountFiles },
  'at-a-glance': { id: 'at-a-glance', mount: mountAtAGlance },
  'ways-in': { id: 'ways-in', mount: mountWaysIn },
  'from-the-record': { id: 'from-the-record', mount: mountFromTheRecord },
  'scope-disclaimer': { id: 'scope-disclaimer', mount: mountScopeDisclaimer },
};

/**
 * Render the home sections in order into `root`, one <section data-section="id">
 * per entry. Throws on any id with no registered mount — a config array can
 * never render a silent gap.
 * @param {HTMLElement} root
 * @param {HomeModel} model
 * @param {readonly string[]} [order]
 * @param {Record<string, { id: string, mount: (host: HTMLElement, model: HomeModel) => void }>} [registry]
 */
export function renderHomeSections(root, model, order = HOME_SECTION_ORDER, registry = HOME_SECTION_REGISTRY) {
  for (const id of order) {
    const entry = registry[id];
    if (entry === undefined) {
      throw new Error(`renderHomeSections: no registered section for id "${id}" — every id in HOME_SECTION_ORDER must have a registry entry`);
    }
    const section = el('section');
    section.setAttribute('data-section', id);
    entry.mount(section, model);
    root.appendChild(section);
  }
}

// The sections whose content the holdings manifest changes. A section missing
// from this list keeps showing the hand-authored default after the manifest has
// loaded: on 2026-09-22 only "at a glance" was re-mounted, and the page went on
// naming the previous publication two sections further down.
export const MANIFEST_DERIVED_SECTIONS = ['files'];

/**
 * Render the home sections over the served page, keeping any manifest-derived
 * section the page already carries. The deploy stamps those from the newest
 * manifest (src/ci/build-v1-home-static.ts), so they are at least as current as
 * this module's defaults: replacing them would show the defaults while the
 * manifest loads, and leave them standing for good if it never arrives.
 * @param {HTMLElement} root
 * @param {HomeModel} model
 */
export function renderHomeOverBaseline(root, model) {
  /** @type {Map<string, Element>} */
  const served = new Map();
  for (const id of MANIFEST_DERIVED_SECTIONS) {
    const section = root.querySelector(`section[data-section="${id}"]`);
    if (section !== null) served.set(id, section);
  }
  root.textContent = '';
  renderHomeSections(root, model);
  for (const [id, section] of served) {
    root.querySelector(`section[data-section="${id}"]`)?.replaceWith(section);
  }
}

/**
 * Re-mount the manifest-derived sections of an already-rendered home page from
 * a manifest-enhanced model. A section not present in `root` is skipped.
 * @param {HTMLElement} root
 * @param {HomeModel} model
 */
export function remountManifestSections(root, model) {
  for (const id of MANIFEST_DERIVED_SECTIONS) {
    const section = root.querySelector(`section[data-section="${id}"]`);
    if (section === null) continue;
    // A manifest that does not count the files by route was built before the
    // page that carries a table of them (a copy cached from the deploy
    // before), so it knows less than what is on the page: the page stands.
    if (id === 'files' && model.files.lanes === null && section.querySelector('table') !== null) continue;
    section.textContent = '';
    HOME_SECTION_REGISTRY[id].mount(/** @type {HTMLElement} */ (section), model);
  }
}
