// @vitest-environment jsdom
import { describe, it, beforeEach } from 'vitest';
import { renderCallsignSections, typedPiecesOf } from './callsign-sections.js';
import { callsignParts } from '../browser-query.js';
import { expectPinnedMarkup } from '../../src/testing/pinned-markup.ts';

// The whole callsign page, rendered from fixed models and held to committed
// markup, byte for byte. The page is built in the browser only - nothing of it
// is in the built site to compare - so these renders are what shows that a
// change to how its elements are constructed left every element, class,
// attribute, and text node where it was. Each model is one reader's lookup;
// between them they reach every branch that builds markup with a class.
//
// To accept a deliberate change to the markup, regenerate the pins as
// src/testing/pinned-markup.ts describes and review the diff.

type CallsignModel = import('./callsign-sections.js').CallsignModel;
type AssertedBy = NonNullable<CallsignModel['seriesIntroSource']>;

const NEWEST = '2026-06-23';

function model(over: Partial<Omit<CallsignModel, 'dial'>> & { dial?: Partial<CallsignModel['dial']> } = {}): CallsignModel {
  const dialDefaults = { events: [], sightings: [], findings: [], bookkeeping: [], disagreements: [], hasEvents: false, hasBookkeeping: false };
  const { dial, ...rest } = over;
  return {
    key: 'M7TEE', cleaned: 'M7TEE', found: true, viaRendering: false,
    latest: null, seen: null, anatomy: null, twin: null,
    carriedOrigin: 'neutral', series: null, seriesIntro: null, seriesIntroSource: null,
    currency: { known: true, asOf: NEWEST, newest: NEWEST, inNewest: true, statusFromNewest: true },
    ...rest,
    dial: { ...dialDefaults, ...(dial ?? {}) },
  };
}

const register = (vintage: string, nrows = 1): AssertedBy => ({
  title: `Ofcom register snapshot ${vintage}`, href: '#', vintage, nrows, key: `register/${vintage}.csv`,
});

const ANATOMY = [
  { chars: 'M', name: 'prefix', meaning: 'UK amateur prefix' },
  { chars: '7', name: 'digit', meaning: 'the allocation digit' },
  { chars: 'TEE', name: 'suffix', meaning: 'the personal suffix' },
];

const ORIGIN_ISSUED = 'licence issued';
const ORIGIN_ORIGINAL = 'licence original start — the earliest surviving in the asserting vintage';
const ORIGIN_VERSION = 'licence-version start — the earliest surviving in the asserting vintage';

function pageMarkup(of: CallsignModel): string {
  const root = document.createElement('div');
  document.body.appendChild(root);
  renderCallsignSections(root, of);
  return root.innerHTML;
}

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('v1 callsign page - the markup of the whole page', { tags: ['ui'] }, () => {
  it('CallsignPage_ForARecordWhoseOriginDatesAgree_MatchesThePinnedMarkup', () => {
    // The commonest held record: issued, original start, and version start on
    // one day, a later single event, a current status, and a sourced series.
    const asserted = [register(NEWEST)];
    expectPinnedMarkup('callsign-agreeing-origin', pageMarkup(model({
      latest: { statuses: ['Allocated'], products: ['Amateur Radio Foundation'], types: ['Individual'], dataset: { title: 'Ofcom register snapshot', vintage: NEWEST, href: '#' } },
      seen: { first: { vintage: '2018-11' }, last: { vintage: NEWEST }, present: 14, registerPresent: 9 },
      anatomy: ANATOMY,
      carriedOrigin: 'fresh', series: 'M7', seriesIntro: '2018-10',
      seriesIntroSource: { title: 'reference-data/prefix-formats.csv', href: '', vintage: null, nrows: 1 },
      dial: {
        hasEvents: true,
        events: [
          { day: '2018-10-18', label: ORIGIN_ISSUED, kindId: 'licence-issued', state: false, assertedBy: asserted },
          { day: '2018-10-18', label: ORIGIN_ORIGINAL, kindId: 'licence-original-start', state: false, assertedBy: asserted },
          { day: '2018-10-18', label: ORIGIN_VERSION, kindId: 'licence-version-original-start', state: false, assertedBy: asserted },
          { day: '2023-03-02', label: 'licence varied', kindId: 'licence-varied', state: false, assertedBy: [register('2023-04-01', 2), register(NEWEST)] },
        ],
        sightings: [{ vintage: '2018-11', title: 'Monthly callsign list' }, { vintage: '2021-06-01' }, { vintage: NEWEST, title: 'Ofcom register snapshot' }],
        findings: [{ statement: 'One licence: originated 2018-10-18, still allocated', caveats: [] }],
      },
    })));
  });

  it('CallsignPage_ForARecordTheHeldVintagesDisputeAndTwinRowsContradict_MatchesThePinnedMarkup', () => {
    // Everything that can be awkward at once: reached by a regional rendering,
    // typed with characters the lookup dropped, two vintages disagreeing about a
    // date, twin rows disagreeing about status, findings carrying caveats,
    // bookkeeping lines, and a status from an older snapshot.
    expectPinnedMarkup('callsign-disputed', pageMarkup(model({
      cleaned: 'MW7TEE', viaRendering: true,
      input: { entered: 'mw7 tee!', shown: 'mw7 tee!', lookedUp: 'MW7TEE', removed: ['!'], changed: [{ from: 'ı', to: 'I' }], spacesRemoved: true },
      latest: { statuses: ['Allocated', 'Revoked'], products: ['Amateur Radio Full', 'Amateur Radio Intermediate'], types: ['Individual', 'Club'], dataset: { title: 'Ofcom register snapshot', vintage: '2025-01-07', href: '#' } },
      seen: { first: { vintage: '2020-05-01' }, last: { vintage: '2025-01-07' }, present: 6, registerPresent: 4 },
      anatomy: ANATOMY,
      carriedOrigin: 'carried', series: 'M7', seriesIntro: '2018-10',
      seriesIntroSource: { title: 'reference-data/prefix-formats.csv', href: '', vintage: '2026-01-01', nrows: 3 },
      currency: { known: true, asOf: '2025-01-07', newest: NEWEST, inNewest: false, statusFromNewest: false },
      twin: {
        label: 'The written forms differ in format and status',
        snapshotVintage: NEWEST,
        normalitySplit: true,
        variants: [{ raw: 'M7TEE', normal: true, status: 'Allocated', modified: '2026-01-01' }, { raw: 'MW7TEE', normal: false, status: 'Revoked', modified: '2025-01-01' }],
        recency: { kind: 'ordered', newestRaw: 'M7TEE', newestModified: '2026-01-01' },
      },
      sameKeyRows: { vintage: NEWEST, rows: [{ raw: 'M7TEE', status: 'Allocated' }, { raw: 'M7 TEE', status: 'Allocated' }] },
      dial: {
        hasEvents: true, hasBookkeeping: true,
        events: [
          { day: '2018-10-18', label: ORIGIN_ISSUED, kindId: 'licence-issued', state: false, assertedBy: [] },
          { day: '2018-10-18', label: ORIGIN_ORIGINAL, kindId: 'licence-original-start', state: false, assertedBy: [register('2020-05-01')] },
          { day: '2018-10-18', label: ORIGIN_VERSION, kindId: 'licence-version-original-start', state: false, assertedBy: [register(NEWEST, 4)] },
          { day: '2018-10-19', label: 'callsign first recorded', state: false, assertedBy: [{ title: 'Friendly title only', href: '#', vintage: null, nrows: 1 }] },
          { day: '2024-12-30', label: 'licence revoked', kindId: 'licence-revoked', state: false, assertedBy: [register('2025-01-07')] },
          { day: '2024-12-31', label: 'licence surrendered', kindId: 'licence-surrendered', state: false, assertedBy: [register('2025-01-07')] },
        ],
        sightings: [{ vintage: '2020-05-01', title: 'Ofcom register snapshot' }, { vintage: '2020-05' }, { vintage: '2025-01-07' }],
        findings: [
          { statement: 'Two licences are held under this callsign', caveats: ['dates disagree across vintages', 'status from an older snapshot'] },
          { statement: 'The earlier licence ended before the later began', caveats: [] },
        ],
        bookkeeping: [
          { day: '2020-05-01', label: 'record created in the source system', assertedBy: [register('2020-05-01')] },
          { day: '2025-01-02', label: 'record last modified', assertedBy: [] },
        ],
        disagreements: [
          {
            kindLabel: ORIGIN_VERSION, kindId: 'licence-version-original-start',
            camps: [
              { day: '1991-07-26', datasets: [{ title: 'earlier vintage', href: '#', vintage: '2020-05-01' }] },
              { day: '2018-10-18', datasets: [{ title: 'later vintage', href: '#', vintage: NEWEST }, { title: 'undated vintage', href: '#', vintage: null }] },
            ],
          },
          {
            kindLabel: 'licence revoked', kindId: 'licence-revoked',
            camps: [
              { day: '2024-12-30', datasets: [{ title: 'later vintage', href: '#', vintage: '2025-01-07' }] },
              { day: '2024-11-30', datasets: [{ title: 'earlier vintage', href: '#', vintage: '2024-12-01' }] },
              { day: '2024-10-30', datasets: [{ title: 'earliest vintage', href: '#', vintage: '2024-11-01' }] },
            ],
          },
        ],
      },
    })));
  });

  it('CallsignPage_ForACallsignNeverHeld_MatchesThePinnedMarkup', () => {
    expectPinnedMarkup('callsign-not-found', pageMarkup(model({
      key: 'ZZ9ZZZ', cleaned: 'ZZ9ZZZ', found: false,
      input: { entered: 'zz9zzz', shown: 'zz9zzz', lookedUp: 'ZZ9ZZZ', removed: [], changed: [], spacesRemoved: false },
      currency: { known: false, asOf: null, newest: null, inNewest: false, statusFromNewest: false },
    })));
  });

  it('CallsignPage_ForALookupWithAnOperatingSuffixNeverHeld_MatchesThePinnedMarkup', () => {
    // A portable-style suffix on a callsign-shaped base: the miss offers the
    // base as a link.
    expectPinnedMarkup('callsign-not-found-operating-suffix', pageMarkup(model({
      key: 'M7TEE/P', cleaned: 'M7TEE/P', found: false, typedPieces: typedPiecesOf('M7TEE/P', undefined, callsignParts),
      currency: { known: false, asOf: null, newest: null, inNewest: false, statusFromNewest: false },
    })));
  });

  it('CallsignPage_ForALookupThatIsNotShapedLikeACallsign_MatchesThePinnedMarkup', () => {
    expectPinnedMarkup('callsign-not-found-unrecognised-shape', pageMarkup(model({
      key: 'HELLO', cleaned: 'HELLO', found: false,
      input: { entered: 'hello', shown: 'hello', lookedUp: 'HELLO', removed: [], changed: [], spacesRemoved: false },
      currency: { known: false, asOf: null, newest: null, inNewest: false, statusFromNewest: false },
    })));
  });

  it('CallsignPage_ForALookupWithNothingToLookUp_MatchesThePinnedMarkup', () => {
    // Nothing but punctuation was typed; what was entered is shown back.
    expectPinnedMarkup('callsign-nothing-to-look-up', pageMarkup(model({
      key: '', cleaned: '', found: false,
      input: { entered: '?!', shown: '?!', lookedUp: '', removed: ['?', '!'], changed: [], spacesRemoved: false },
      currency: { known: false, asOf: null, newest: null, inNewest: false, statusFromNewest: false },
    })));
  });

  it('CallsignPage_ForALookupWithNothingToLookUpAndNoRecordOfWhatWasTyped_MatchesThePinnedMarkup', () => {
    expectPinnedMarkup('callsign-nothing-to-look-up-no-input', pageMarkup(model({
      key: '/', cleaned: '/', found: false,
      currency: { known: false, asOf: null, newest: null, inNewest: false, statusFromNewest: false },
    })));
  });

  it('CallsignPage_ForAHeldRecordWithNoDatedEvidence_MatchesThePinnedMarkup', () => {
    expectPinnedMarkup('callsign-no-dated-evidence', pageMarkup(model()));
  });

  it('CallsignPage_ForARecordHeldOnlyAsBookkeeping_MatchesThePinnedMarkup', () => {
    // No event-time claim at all: bookkeeping lines, sightings, a status, and a
    // series that opened in the record's own month.
    expectPinnedMarkup('callsign-bookkeeping-only', pageMarkup(model({
      latest: { statuses: [], products: [], types: [], dataset: { title: 'Ofcom register snapshot', vintage: null, href: '#' } },
      seen: { first: null, last: null, present: 1, registerPresent: 0 },
      carriedOrigin: 'coincident', series: 'M7', seriesIntro: '2018-10',
      currency: { known: true, asOf: null, newest: NEWEST, inNewest: true, statusFromNewest: false },
      twin: {
        label: 'The rows disagree on status',
        snapshotVintage: null,
        normalitySplit: false,
        variants: [{ raw: 'M7TEE', normal: true, status: 'Allocated', modified: '2026-01-01' }, { raw: 'M7TEE', normal: true, status: 'Revoked', modified: '2026-01-01' }],
        recency: { kind: 'tied', newestRaw: null, newestModified: '2026-01-01' },
      },
      dial: {
        hasBookkeeping: true,
        sightings: [{ vintage: NEWEST }],
        bookkeeping: [{ day: '2019-02-03', label: 'record created in the source system', assertedBy: [register(NEWEST)] }],
      },
    })));
  });

  it('CallsignPage_ForAStatusOnlyRecordSeenInSnapshots_MatchesThePinnedMarkup', () => {
    // Sightings and a current status with no dated event behind them.
    expectPinnedMarkup('callsign-sightings-and-status', pageMarkup(model({
      latest: { statuses: ['Allocated'], products: [], types: [], dataset: { title: 'Ofcom register snapshot', vintage: NEWEST, href: '#' } },
      seen: { first: { vintage: '2024-01-01' }, last: { vintage: NEWEST }, present: 2, registerPresent: 2 },
      anatomy: ANATOMY, series: 'M7',
      twin: {
        label: 'The rows disagree on status',
        snapshotVintage: NEWEST,
        normalitySplit: false,
        variants: [{ raw: 'M7TEE', normal: true, status: 'Allocated', modified: '' }, { raw: 'M7TEE', normal: true, status: 'Revoked', modified: '' }],
        recency: { kind: 'none', newestRaw: null, newestModified: null },
      },
      dial: { sightings: [{ vintage: '2024-01-01' }, { vintage: NEWEST }] },
    })));
  });
});
