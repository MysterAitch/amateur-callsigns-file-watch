// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import {
  COMPONENT,
  renderStatic,
  renderTimeline,
  renderReadout,
  fillReadout,
  renderHistogram,
  notableYears,
  firstDrawnYear,
  chartScale,
  parseTimeline,
  anchorIndex,
  encodeReadoutData,
  decodeReadoutData,
  enhance,
} from './timeline-sections.js';
import { V1_COPY } from './copy.js';
import { serialise } from './el.js';
import { assertNonEmpty } from '../../src/testing/non-vacuity.ts';
import { expectPinnedMarkup } from '../../src/testing/pinned-markup.ts';

// The v1 timeline (issues #932, #965): the event-time histograms, cumulative
// table and year scrubber. Event time leads — each bar counts dated events the
// record states fell in a year — and every figure names the publications and
// vintages that assert it (assertion time).
//
// The bar these tests hold the surface to is the no-JS baseline: with no script
// the served page must state the substance itself, and with script the enhanced
// view must never be able to state a figure the served page would not have.
// Test names follow Subject_Scenario_Outcome and cover the non-happy paths: an
// empty corpus, a wrong-shaped manifest, a corrupt embedded payload, a single
// bucket, a bucket with no caveats, and the anchor rule when as-at sits outside
// the span.

const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();

function makeData(overrides = {}) {
  return {
    schemaVersion: 1,
    asAt: '2020-06-23',
    datasets: [
      { key: 'ofcom-2020-06-23', vintage: '2020-06-23', title: 'Amateur register — 23 June 2020' },
      { key: 'wdtk-498906', vintage: '2019-04', title: 'FOI 498906 — reciprocal licences' },
    ],
    kinds: [
      { id: 'licence-version-original-start', label: 'licence-version start — the earliest surviving in the asserting vintage' },
      { id: 'licence-cancelled', label: 'licence cancelled' },
    ],
    caveats: [
      { id: 'earliest-surviving', label: 'earliest surviving date, not “the true original”', gloss: 'The earliest start surviving in the asserting vintage.' },
      { id: 'availability-trap', label: 'absence of evidence is non-observation', gloss: 'A quiet year is non-observation.' },
    ],
    histograms: {
      'licence-version-original-start': [['2018', 2], ['2019', 0], ['2020', 5]],
      'licence-cancelled': [['2018', 0], ['2019', 1], ['2020', 0]],
    },
    totals: { 'licence-version-original-start': 7, 'licence-cancelled': 1 },
    buckets: [
      { year: '2018', perKind: { 'licence-version-original-start': 2 }, startsToDate: 2, activeReservations: 0, topSeries: [['M7', 2]], datasetIdxs: [0], caveatIds: ['earliest-surviving', 'availability-trap'] },
      { year: '2019', perKind: { 'licence-cancelled': 1 }, startsToDate: 2, activeReservations: 1, topSeries: [['M7', 2]], datasetIdxs: [1], caveatIds: ['availability-trap'] },
      { year: '2020', perKind: { 'licence-version-original-start': 5 }, startsToDate: 7, activeReservations: 1, topSeries: [['M7', 7]], datasetIdxs: [], caveatIds: ['earliest-surviving', 'availability-trap'] },
    ],
    ...overrides,
  };
}

/** The page as SERVED: the static render alone, with no enhancement run over it. */
// The encoded readout payload as its raw array, so a test can corrupt one field of it.
function encodedPayload(data: ReturnType<typeof makeData>): unknown[] {
  const parsed: unknown = JSON.parse(encodeReadoutData(data as never));
  if (!Array.isArray(parsed)) throw new Error('the encoded readout payload is not an array');
  return parsed as unknown[];
}

function serveStatic(data: ReturnType<typeof makeData>): HTMLElement {
  const root = document.createElement('div');
  root.id = 'history-host';
  document.body.replaceChildren(root);
  renderTimeline(root, data as never);
  const surface = root.querySelector<HTMLElement>('[data-component]');
  if (surface === null) throw new Error('the static render emitted no component root');
  return surface;
}

/** The same page after its script has run. */
function serveEnhanced(data: ReturnType<typeof makeData>): HTMLElement {
  const surface = serveStatic(data);
  enhance(surface);
  return surface;
}

/** A readout host built the way the static render builds it. */
function readoutHost(data: ReturnType<typeof makeData>, bucketIndex: number): HTMLElement {
  const host = document.createElement('div');
  renderReadout(host, data.buckets[bucketIndex] as never, data as never);
  return host;
}

describe('v1 timeline — pure helpers', { tags: ['unit'] }, () => {
  it('ParseTimeline_WhenTheManifestIsTheWrongShape_ReturnsNull', () => {
    expect(parseTimeline(null)).toBeNull();
    expect(parseTimeline({ buckets: 'nope' })).toBeNull();
    expect(parseTimeline({ buckets: [], kinds: [], datasets: [] })).toBeNull();
  });

  it('AnchorIndex_WhenAsAtFallsInsideTheSpan_OpensOnThatYear', () => {
    expect(anchorIndex(makeData() as never)).toBe(2); // 2020
  });

  it('AnchorIndex_WhenAsAtRunsPastTheSpan_OpensOnTheLastBucket', () => {
    expect(anchorIndex(makeData({ asAt: '2099-01-01' }) as never)).toBe(2);
  });

  it('AnchorIndex_WhenAsAtPredatesTheSpan_OpensOnTheFirstBucket', () => {
    expect(anchorIndex(makeData({ asAt: '1900-01-01' }) as never)).toBe(0);
  });
});

describe('v1 timeline — start dates for one series', { tags: ['ui'] }, () => {
  const M9 = { series: 'M9', opened: '2025-10', count: 5, dated: 12, years: [{ year: '2023', before: 1, after: 0 }, { year: '2024', before: 0, after: 0 }, { year: '2025', before: 4, after: 1 }, { year: '2026', before: 0, after: 6 }] };
  const withSeries = (): ReturnType<typeof makeData> => makeData({ startsBySeries: [M9] });

  it('SeriesStartsChart_WithNoScript_SaysWhoIsCountedAndWhatTheDatesAreNot', () => {
    const fig = serveStatic(withSeries()).querySelector('#starts-M9');
    expect(norm(fig?.querySelector('figcaption')?.textContent)).toBe('M9 start dates, by year12 callsigns with a start date');
    expect(norm(fig?.querySelector('.hx-def')?.textContent)).toBe('Each callsign is counted once, at the earliest start or issue date in the Ofcom files we hold. The M9 series opened in October 2025, and 5 of these dates are from before then. We read those as the start of an earlier licence, not the day the callsign was issued. Licences that had already ended are not here, so the earlier columns do not show how many licences started in those years.');
    expect(fig?.querySelector('svg')?.getAttribute('aria-label')).toBe('M9 start dates, by year, from 2023 to 2026: 5 from before October 2025, and 7 from then on. (Figures are in the table below.)');
  });

  it('SeriesStartsChart_InTheYearTheSeriesOpened_DrawsAndCountsEachSideApart', () => {
    const fig = serveStatic(withSeries()).querySelector('#starts-M9');
    expect([...(fig?.querySelectorAll('.hx-legend li') ?? [])].map((li) => norm(li.textContent))).toEqual(['before October 2025', 'October 2025 or later']);
    expect([...(fig?.querySelectorAll('.hx-data tr') ?? [])].map((r) => [...r.children].map((c) => norm(c.textContent)))).toEqual([
      ['Year', 'before October 2025', 'October 2025 or later'], ['2023', '1', '0'], ['2025', '4', '1'], ['2026', '0', '6'],
    ]);
    // A column for each year holds both counts. Over it, from the foot, is the
    // part from before the series opened: four of the five in 2025.
    const heights = (cls: string): number[] => [...(fig?.querySelectorAll(cls) ?? [])].map((r) => Number(r.getAttribute('height')));
    const [, , all2025] = heights('.hx-col');
    expect(heights('.hx-col')).toHaveLength(4);
    expect(heights('.hx-early')).toHaveLength(2);
    expect(heights('.hx-early')[1] / all2025).toBeCloseTo(4 / 5, 2);
  });

  it('SeriesStartsChart_WhenAYearIsPointedAt_ReadsOutBothCounts', () => {
    const fig = serveEnhanced(withSeries()).querySelector('#starts-M9');
    const row = [...(fig?.querySelectorAll<HTMLElement>('.hx-data tbody tr') ?? [])][1];
    row.querySelector('button')?.click();
    expect([...(fig?.querySelectorAll('.hx-point > *') ?? [])].map((s) => norm(s.textContent))).toEqual(['2025', 'before October 2025: 4', 'October 2025 or later: 1']);
  });

  it('Timeline_WithNoSuchSeries_HasNoSectionForThem', () => {
    const surface = serveStatic(makeData({ startsBySeries: [] }));
    expect([...surface.querySelectorAll('h2')].map((h) => norm(h.textContent))).not.toContain(V1_COPY.history.timeline.bySeriesLabel);
    expect(surface.querySelector('.hx-by-series')).toBeNull();
  });
});

describe('v1 timeline — histogram + surface render', { tags: ['unit'] }, () => {
  it('Histogram_ForAKind_DrawsOneBarPerYearAndACompleteDataTable', () => {
    const fig = renderHistogram('licence issued', [['2018', 2], ['2019', 0], ['2020', 5]], 7);
    document.body.replaceChildren(fig);
    expect(fig.querySelectorAll('.hx-bar')).toHaveLength(3);
    // The zero year is marked but the data table lists only the non-zero years.
    expect(fig.querySelectorAll('.hx-bar.zero')).toHaveLength(1);
    const rows = [...fig.querySelectorAll('tbody tr')];
    expect(rows).toHaveLength(2);
    expect(norm(fig.querySelector('figcaption')?.textContent)).toContain('7 dated events');
  });

  it('Explainer_Always_SaysADateCanPredateASeriesAndCitesOfcomsLetter', () => {
    const text = norm(serveStatic(makeData()).querySelector('#reading-this-timeline')?.textContent);
    expect(text).toContain('letter of 22 December 2017');
    expect(text).toContain('October 2018');
    expect(text).toContain('October 2025');
  });

  it('Explainer_Always_SaysWhyVisitorAndSpecialEventCallsignsAreNotInTheFiguresBySeries', () => {
    const text = norm(serveStatic(makeData()).querySelector('#reading-this-timeline')?.textContent);
    expect(text).toContain('A visitor’s M/… form has no series that we can read from it.');
    expect(text).toContain('Special event callsigns (GB…) have no licence start or cancellation date in these files.');
    expect(text).toContain('Neither has a place in the figures by series');
  });

  it('Explainer_Always_CarriesTheFullWorkingSubstanceAndLinksOffTheSiteOnlyToOfcomsLetter', () => {
    const explainer = serveStatic(makeData()).querySelector('#reading-this-timeline');
    expect(norm(explainer?.textContent)).toContain('the project’s reports');
    const away = [...(explainer?.querySelectorAll('a[href^="http"]') ?? [])];
    expect(away.map((a) => a.textContent)).toEqual(['letter of 22 December 2017']);
    expect(away[0]?.getAttribute('href')).toMatch(/foi-re-issue-amateur-radio-call-signs\.pdf$/);
  });

  it('Surface_WhenTheCorpusCarriesNoLicensingEvidence_StatesNonObservationNotEmptiness', () => {
    const surface = serveStatic(makeData({ kinds: [], buckets: [], histograms: {}, totals: {}, caveats: [] }));
    expect(surface.querySelector('#timeline-scrubber')).toBeNull();
    expect(surface.querySelectorAll('.hx-chart')).toHaveLength(0);
    expect(norm(surface.textContent)).toContain('No entries');
  });

  it('Surface_WhenTheCorpusIsEmpty_CarriesNoEmbeddedPayloadToScrub', () => {
    // Unhappy path: nothing to scrub means nothing embedded, and enhancing the
    // empty surface must be a quiet no-op rather than a throw.
    const surface = serveStatic(makeData({ kinds: [], buckets: [], histograms: {}, totals: {}, caveats: [] }));
    expect(surface.getAttribute('data-readout')).toBeNull();
    expect(() => enhance(surface)).not.toThrow();
    expect(surface.querySelector('input[type=range]')).toBeNull();
  });
});

describe('v1 timeline — the no-JS baseline', { tags: ['ui'] }, () => {
  it('Timeline_WhenScriptDoesNotRun_HistogramsAndPerYearFiguresAreStillPresent', () => {
    // The gate: the page AS SERVED, with no enhancement run over it, states the
    // substance — not a shell and not a promise that something will render.
    const surface = serveStatic(makeData());
    expect(surface.querySelectorAll('.hx-chart')).toHaveLength(2);
    // Three years in each: the starts as a drawing, the cancellations as bars.
    expect(surface.querySelectorAll('svg rect.hx-col')).toHaveLength(3);
    expect(surface.querySelectorAll('.hx-bar')).toHaveLength(3);
    // The cumulative table carries a row per year, complete without interaction.
    const cumulative = [...surface.querySelectorAll('details.hx-data')].pop();
    expect(cumulative?.querySelectorAll('tbody tr')).toHaveLength(3);
    const text = norm(surface.textContent);
    expect(text).toContain('As at end of 2020');
    expect(text).toContain('a licence start or issue date on or before the last day of 2020');
    expect(text).toContain('Series with the most licence starts so far');
  });

  it('Timeline_WhenScriptDoesNotRun_MakesNoPromiseThatFiguresAwaitTheScript', () => {
    const text = norm(serveStatic(makeData()).textContent);
    expect(text).toContain('in this page as served');
    expect(text).not.toContain('render when the page’s script runs');
  });

  it('Timeline_WhenScriptDoesNotRun_OffersNoDeadControl', () => {
    // A slider with no script behind it would be a control that does nothing.
    const surface = serveStatic(makeData());
    expect(surface.querySelector('input')).toBeNull();
    expect(surface.querySelector('button')).toBeNull();
  });

  it('Timeline_WhenScriptRuns_AddsTheSliderWithoutMovingTheServedReadout', () => {
    // Nothing about the served readout may change.
    const servedReadout = serveStatic(makeData()).querySelector('#tl-readout')?.innerHTML;
    expect(servedReadout).toBeTruthy();
    const enhanced = serveEnhanced(makeData());
    expect(enhanced.querySelector('#timeline-scrubber input[type=range]')).not.toBeNull();
    expect(enhanced.querySelector('#tl-readout')?.innerHTML).toBe(servedReadout);
  });

  it('Timeline_AsServed_IsByteForByteItsPinnedMarkup', () => {
    expectPinnedMarkup('timeline-served', serveStatic(makeData()).outerHTML);
  });

  it('Timeline_AsServedWithAnEmptyCorpus_IsByteForByteItsPinnedMarkup', () => {
    expectPinnedMarkup('timeline-served-empty', serveStatic(makeData({ kinds: [], buckets: [], histograms: {}, totals: {}, caveats: [] })).outerHTML);
  });

  it('Timeline_AfterItsScriptRuns_IsByteForByteItsPinnedMarkup', () => {
    // The slider and its readout are built only in the browser, so the build's
    // comparison of served pages never sees them.
    expectPinnedMarkup('timeline-enhanced', serveEnhanced(makeData()).outerHTML);
  });
});

describe('v1 timeline — embedded readout data', { tags: ['unit'] }, () => {
  it('EmbeddedReadoutData_AfterARoundTrip_CarriesEveryFigureTheReadoutStates', () => {
    const data = makeData();
    const decoded = decodeReadoutData(encodeReadoutData(data as never));
    expect(decoded).not.toBeNull();
    expect(decoded?.asAt).toBe('2020-06-23');
    expect(decoded?.buckets.map((b) => b.year)).toEqual(['2018', '2019', '2020']);
    expect(decoded?.buckets[0]?.perKind).toEqual({ 'licence-version-original-start': 2 });
    expect(decoded?.buckets[0]?.topSeries).toEqual([['M7', 2]]);
    expect(decoded?.buckets[1]?.caveatIds).toEqual(['availability-trap']);
    expect(decoded?.datasets[1]?.title).toBe('FOI 498906 — reciprocal licences');
  });

  it('EmbeddedReadoutData_ComparedWithTheManifestItStandsInFor_IsMateriallySmaller', () => {
    // The index-encoded form is why embedding is affordable at all: it must stay
    // materially smaller than the manifest, or re-fetching would win on size.
    const data = makeData();
    expect(encodeReadoutData(data as never).length).toBeLessThan(JSON.stringify(data).length);
  });

  it('EmbeddedReadoutData_WhenAFigureIsNotANumber_RejectsThePayloadRatherThanReadingItAsZero', () => {
    // A count coerced to zero would state a WRONG FIGURE, and a citation index
    // coerced to zero would name the WRONG PUBLICATION. Both are worse than no
    // scrubber, because the served readout beneath is intact and correct.
    const data = makeData();
    const corrupt = (mutate: (buckets: unknown[][]) => void): string => {
      const decoded = encodedPayload(data);
      mutate(decoded[4] as unknown[][]);
      return JSON.stringify(decoded);
    };
    expect(decodeReadoutData(corrupt((b) => { b[0][1] = 'lots'; })), 'starts-to-date').toBeNull();
    expect(decodeReadoutData(corrupt((b) => { b[0][2] = null; })), 'reservations').toBeNull();
    expect(decodeReadoutData(corrupt((b) => { b[0][5] = ['nope']; })), 'citation index').toBeNull();
    expect(decodeReadoutData(corrupt((b) => { b[0][0] = ''; })), 'year').toBeNull();
  });

  it('EmbeddedReadoutData_WhenACitationIndexNamesNoPublication_DropsItRatherThanGuessing', () => {
    const data = makeData();
    const decoded = encodedPayload(data);
    (decoded[4] as unknown[][])[0][5] = [0, 99];
    const out = decodeReadoutData(JSON.stringify(decoded));
    expect(out?.buckets[0]?.datasetIdxs).toEqual([0]);
  });

  it('EmbeddedReadoutData_WhenTheAttributeIsCorrupt_DegradesToTheStaticReadout', () => {
    // Unhappy path: a truncated or replaced payload must leave the served
    // figures standing rather than throwing or showing a wrong number.
    expect(decodeReadoutData('not json')).toBeNull();
    expect(decodeReadoutData('[]')).toBeNull();
    expect(decodeReadoutData('["2020-06-23",[],[],[],[]]')).toBeNull();
    const surface = serveStatic(makeData());
    const servedReadout = surface.querySelector('#tl-readout')?.innerHTML;
    surface.setAttribute('data-readout', 'not json');
    enhance(surface);
    expect(surface.querySelector('input[type=range]')).toBeNull();
    expect(surface.querySelector('#tl-readout')?.innerHTML).toBe(servedReadout);
  });
});

describe('v1 timeline — scrubber readout', { tags: ['ui'] }, () => {
  it('Scrubber_OnOpen_ReadsTheAsAtBucketWithItsAssertionTimeProvenance', () => {
    const surface = serveEnhanced(makeData());
    const input = surface.querySelector<HTMLInputElement>('input[type=range]');
    expect(input?.value).toBe('2'); // opens on 2020, the as-at year
    const text = norm(surface.querySelector('#tl-readout')?.textContent);
    expect(text).toContain('As at end of 2020');
    expect(text).toContain('a licence start or issue date on or before the last day of 2020');
    expect(text).toContain('Series with the most licence starts so far');
    expect(text).toContain('M7');
  });

  it('Scrubber_WhenDraggedToAnEarlierYear_UpdatesTheLinkedReadoutInPlace', () => {
    const surface = serveEnhanced(makeData());
    const input = surface.querySelector<HTMLInputElement>('input[type=range]');
    const readout = surface.querySelector('#tl-readout');
    if (input === null || readout === null) throw new Error('the enhanced surface carries no scrubber');
    input.value = '0';
    input.dispatchEvent(new Event('input'));
    expect(norm(readout.textContent)).toContain('As at end of 2018');
    // The readout element itself is the one the page was served with — the
    // scrubber refills value nodes rather than replacing the host.
    expect(surface.querySelector('#tl-readout')).toBe(readout);
  });

  it('Scrubber_ForEveryYear_ShowsExactlyWhatTheServedPageWouldHaveShownForThatYear', () => {
    // The property the whole design rests on: an enhanced view cannot state a
    // figure the static view would not. Both go through one fillReadout over one
    // body of data, so this is checked exhaustively rather than sampled.
    const data = makeData();
    const surface = serveEnhanced(data);
    const input = surface.querySelector<HTMLInputElement>('input[type=range]');
    const readout = surface.querySelector('#tl-readout');
    if (input === null || readout === null) throw new Error('the enhanced surface carries no scrubber');
    const decoded = decodeReadoutData(encodeReadoutData(data as never));
    if (decoded === null) throw new Error('the embedded payload did not decode');
    decoded.buckets.forEach((bucket, i) => {
      input.value = String(i);
      input.dispatchEvent(new Event('input'));
      const reference = document.createElement('div');
      renderReadout(reference, bucket, decoded);
      expect(readout.innerHTML, `year ${bucket.year}`).toBe(reference.innerHTML);
    });
  });

  it('Scrubber_ForAccessibility_CarriesTheYearInAriaValuetextAndAnnouncesTheAggregateOnce', () => {
    // WAI-ARIA slider pattern: the bucket INDEX is meaningless spoken alone, so
    // aria-valuetext carries the year. The aggregate announcement is owned by a
    // single status region, never by the value nodes themselves.
    const surface = serveEnhanced(makeData());
    const input = surface.querySelector<HTMLInputElement>('input[type=range]');
    expect(input?.getAttribute('aria-valuetext')).toContain('2020');
    const status = surface.querySelector('.tl-status');
    expect(status?.getAttribute('role')).toBe('status');
    expect(surface.querySelector('#tl-readout')?.getAttribute('aria-live')).toBeNull();
    expect(assertNonEmpty([...surface.querySelectorAll('[data-slot]')], 'readout slots').every((n) => n.getAttribute('aria-live') === null)).toBe(true);
  });
});

describe('v1 timeline — readout content', { tags: ['unit'] }, () => {
  it('Readout_WhenAYearAssertsNoNewEvent_SaysTheFiguresCarryForward', () => {
    expect(norm(readoutHost(makeData(), 2).textContent)).toContain('No Ofcom file we hold gives a licence or reservation date in 2020.');
  });

  it('Readout_ForABucket_NamesItsCaveatsEachLinkedToItsOwnNoteNeverBare', () => {
    const caveatLink = readoutHost(makeData(), 0).querySelector('.tl-caveats a');
    expect(caveatLink?.getAttribute('href')).toBe('#reading-this-timeline-earliest-surviving');
    expect((caveatLink?.getAttribute('title') ?? '').length).toBeGreaterThan(0);
  });

  it('Readout_ForABucket_LeadsItsCaveatsWithTheRegistryLabelNotAHardcodedString', () => {
    const caveats = readoutHost(makeData(), 0).querySelector('.tl-caveats');
    expect(norm(caveats?.textContent)).toContain(V1_COPY.history.timeline.readoutCaveats.trim());
  });

  it('Readout_ForAYearWithAReservationStillToEnd_CountsTheCallsignAndGivesBothTests', () => {
    // The end date alone is not the test: the file giving it must be dated by then.
    expect(norm(readoutHost(makeData(), 1).textContent)).toContain('1 callsign has a reservation end date on or after the last day of 2019, in a file from no later than that day.');
  });

  it('Readout_WhenABucketCarriesNoCaveats_HidesTheSlotReversiblyRatherThanRemovingIt', () => {
    // Unhappy path: a year with nothing to qualify. The slot stays in the DOM so
    // the next year can refill it, and is hidden from assistive technology
    // meanwhile.
    const data = makeData({
      buckets: [{ year: '2018', perKind: {}, startsToDate: 1, activeReservations: 0, topSeries: [], datasetIdxs: [], caveatIds: [] }],
      caveats: [],
    });
    const host = readoutHost(data, 0);
    const caveats = host.querySelector<HTMLElement>('[data-slot="caveats"]');
    expect(caveats).not.toBeNull();
    expect(caveats?.hidden).toBe(true);
    expect(host.querySelector<HTMLElement>('[data-slot="series"]')?.hidden).toBe(true);
    expect(host.querySelector<HTMLElement>('[data-slot="activity"]')?.hidden).toBe(true);
    // …and the slot un-hides again the moment a year has something to say.
    fillReadout(host, makeData().buckets[0] as never, makeData() as never);
    expect(host.querySelector<HTMLElement>('[data-slot="caveats"]')?.hidden).toBe(false);
  });

  it('Timeline_WhenTheCorpusHoldsASingleYear_RendersThatOneBucketWithoutADeadScrubber', () => {
    // Unhappy path: one bucket means the slider has a single position; the
    // figures must still read correctly and the surface must not throw.
    const data = makeData({
      asAt: '2018-06-23',
      histograms: { 'licence-version-original-start': [['2018', 2]], 'licence-cancelled': [['2018', 0]] },
      buckets: [{ year: '2018', perKind: { 'licence-version-original-start': 2 }, startsToDate: 2, activeReservations: 0, topSeries: [['M7', 2]], datasetIdxs: [0], caveatIds: ['earliest-surviving'] }],
    });
    const surface = serveEnhanced(data);
    const input = surface.querySelector<HTMLInputElement>('input[type=range]');
    expect(input?.min).toBe('0');
    expect(input?.max).toBe('0');
    expect(norm(surface.querySelector('#tl-readout')?.textContent)).toContain('As at end of 2018');
  });
});

// A corpus whose record is "as at" 2020 but which also states events dated
// after it. That is the shape of the live record, where reservation windows carry
// stated ends in 2028, 2029 and 2099. Known answers, decided before the first
// run: the scrubbable span is 2018 to 2020 (three years); the reservation chart
// draws three bars and states the 57 events dated 2022 in words; its data table
// still lists every year with events (2019, 2020 and 2022); its caption total
// stays 61.
function makeFutureData() {
  return makeData({
    kinds: [
      { id: 'licence-version-original-start', label: 'licence-version start' },
      { id: 'reserved-until', label: 'reservation window - stated end' },
    ],
    histograms: {
      'licence-version-original-start': [['2018', 2], ['2019', 0], ['2020', 5], ['2021', 0], ['2022', 0]],
      'reserved-until': [['2018', 0], ['2019', 3], ['2020', 1], ['2021', 0], ['2022', 57]],
    },
    totals: { 'licence-version-original-start': 7, 'reserved-until': 61 },
    buckets: [
      ...makeData().buckets,
      { year: '2021', perKind: {}, startsToDate: 7, activeReservations: 57, topSeries: [['M7', 7]], datasetIdxs: [], caveatIds: ['availability-trap'] },
      { year: '2022', perKind: { 'reserved-until': 57 }, startsToDate: 7, activeReservations: 57, topSeries: [['M7', 7]], datasetIdxs: [0], caveatIds: ['availability-trap'] },
    ],
  });
}

/** A [year, count] series covering every year from `from` to `to`. */
function yearSeries(from: number, to: number): Array<[string, number]> {
  const out: Array<[string, number]> = [];
  for (let y = from; y <= to; y += 1) out.push([String(y), y % 7]);
  return out;
}

describe('v1 timeline - bounded by the record’s own as-at year', { tags: ['ui'] }, () => {
  it('Slider_WhenEventsAreDatedAfterTheAsAtYear_StopsAtTheAsAtYear', () => {
    const surface = serveEnhanced(makeFutureData());
    const input = surface.querySelector<HTMLInputElement>('input[type=range]');
    expect(input?.max).toBe('2');
    if (input === null) throw new Error('the enhanced surface carries no scrubber');
    input.value = input.max;
    input.dispatchEvent(new Event('input'));
    expect(norm(surface.querySelector('#tl-readout')?.textContent)).toContain('As at end of 2020');
  });

  it('CumulativeTable_WhenEventsAreDatedAfterTheAsAtYear_ListsOnlyYearsUpToTheAsAtYear', () => {
    const cumulative = [...serveStatic(makeFutureData()).querySelectorAll('details.hx-data')].pop();
    expect([...(cumulative?.querySelectorAll('tbody tr td:first-child') ?? [])].map((td) => td.textContent)).toEqual(['2018', '2019', '2020']);
  });

  it('EmbeddedReadoutData_WhenEventsAreDatedAfterTheAsAtYear_CarriesOnlyTheScrubbableYears', () => {
    const embedded = serveStatic(makeFutureData()).getAttribute('data-readout');
    expect(decodeReadoutData(embedded ?? '')?.buckets.map((b) => b.year)).toEqual(['2018', '2019', '2020']);
  });

  it('Histogram_WhenEventsAreDatedAfterTheAsAtYear_DrawsToTheAsAtYearAndStatesTheRestInWords', () => {
    const fig = renderHistogram('licence issued', [['2018', 0], ['2019', 3], ['2020', 1], ['2021', 0], ['2022', 57]], 61, '2020');
    expect(fig.querySelectorAll('.hx-bar')).toHaveLength(3);
    expect(norm(fig.querySelector('figcaption')?.textContent)).toContain('61 dated events');
    const beyond = norm(fig.querySelector('.hx-beyond')?.textContent);
    expect(beyond).toContain('57 in 2022');
    expect(beyond).toContain('2020');
    expect([...fig.querySelectorAll('tbody tr td:first-child')].map((td) => td.textContent)).toEqual(['2019', '2020', '2022']);
  });

  it('ReservationsChart_WhenEndsAreStatedAfterTheAsAtYear_DrawsThemMarkedAsStillToCome', () => {
    // A reservation's stated end is a date in the future by its nature, so the
    // years after the as-at year are drawn and marked, where every other chart
    // stops at the as-at year. Known answer: 2019 to 2022, the last two to come.
    const charts = [...serveStatic(makeFutureData()).querySelectorAll('.hx-chart')];
    const reservations = charts[1];
    expect([...(reservations?.querySelectorAll('.tl-row-l') ?? [])].map((n) => norm(n.textContent))).toEqual(['2019', '2020', '2021 (to come)', '2022 (to come)']);
    expect([...(reservations?.querySelectorAll('.tl-row-n') ?? [])].map((n) => norm(n.textContent))).toEqual(['3', '1', '0', '57']);
    expect(norm(reservations?.querySelector('figcaption')?.textContent)).toContain('61 dated events');
    expect(reservations?.querySelector('.hx-beyond')).toBeNull();
    // The chart of starts stops at the as-at year and has nothing after it to state.
    expect(charts[0]?.querySelectorAll('svg rect.hx-col')).toHaveLength(3);
    expect(charts[0]?.querySelector('.hx-beyond')).toBeNull();
  });

  it('Timeline_WhenTheAsAtDateIsMissing_DrawsAndOffersEveryYear', () => {
    // Unhappy path: a manifest with no as-at says nothing about where the
    // record's time stops, so nothing is cut. Known answer: all five years.
    const surface = serveEnhanced({ ...makeFutureData(), asAt: '' });
    expect(surface.querySelector<HTMLInputElement>('input[type=range]')?.max).toBe('4');
    expect(surface.querySelector('.hx-beyond')).toBeNull();
  });

  it('Timeline_WhenTheAsAtYearPredatesEveryEvent_DrawsAndOffersEveryYear', () => {
    const surface = serveEnhanced({ ...makeFutureData(), asAt: '2010-01-01' });
    expect(surface.querySelector<HTMLInputElement>('input[type=range]')?.max).toBe('4');
    expect(surface.querySelector('.hx-beyond')).toBeNull();
  });

  it('Histogram_WhenNoEventIsDatedAfterTheAsAtYear_DrawsEveryYear', () => {
    const fig = renderHistogram('licence issued', [['2018', 2], ['2019', 0], ['2020', 5]], 7, '2020');
    expect(fig.querySelectorAll('.hx-bar')).toHaveLength(3);
    expect(fig.querySelector('.hx-beyond')).toBeNull();
  });
});

describe('v1 timeline - the chart year axis', { tags: ['ui'] }, () => {
  const axisYears = (fig: Element): string[] => [...fig.querySelectorAll('.hx-axis span')].map((s) => s.textContent ?? '');

  it('Histogram_OverTheLiveSpan_LabelsBothEndsAndRoundYearsBetween', () => {
    // 1903 to 2026 is the live record's span. Known answer: both ends, then every
    // quarter-century between, with 2025 dropped because it would collide with
    // the 2026 end label.
    const fig = renderHistogram('licence issued', yearSeries(1903, 2026), 1);
    expect(axisYears(fig)).toEqual(['1903', '1925', '1950', '1975', '2000', '2026']);
  });

  it('Histogram_OverAShortSpan_LabelsEveryYear', () => {
    const fig = renderHistogram('licence issued', [['2018', 2], ['2019', 0], ['2020', 5]], 7);
    expect(axisYears(fig)).toEqual(['2018', '2019', '2020']);
  });

  it('Histogram_OverASingleYear_LabelsThatYearOnce', () => {
    const fig = renderHistogram('licence issued', [['2018', 2]], 2);
    expect(axisYears(fig)).toEqual(['2018']);
  });

  it('Histogram_WithNoYears_DrawsNoAxis', () => {
    const fig = renderHistogram('licence issued', [], 0);
    expect(fig.querySelector('.hx-axis')).toBeNull();
  });

  it('Histogram_AxisLabels_SitUnderTheBarsTheyName', () => {
    // Positions are the centre of the year's bar as a share of the track, so a
    // label cannot drift from its bar at any width. 2019 is the middle of three.
    const fig = renderHistogram('licence issued', [['2018', 2], ['2019', 0], ['2020', 5]], 7);
    const middle = [...fig.querySelectorAll<HTMLElement>('.hx-axis span')][1];
    expect(middle?.style.left).toBe('50%');
  });

  it('Histogram_Axis_IsInThePageAsServed', () => {
    expect(serveStatic(makeData()).querySelectorAll('.hx-axis')).toHaveLength(2);
  });

  it('Histogram_WhenARoundYearSitsTooCloseToAnEndLabel_DropsItRatherThanCollide', () => {
    // 2002 to 2027 at phone width put 2005 one pixel from the 2002 end label.
    // Known answer: 2005 and 2025 are dropped, the rest kept.
    const fig = renderHistogram('licence issued', yearSeries(2002, 2027), 1);
    expect(axisYears(fig)).toEqual(['2002', '2010', '2015', '2020', '2027']);
  });

  it('Histogram_OverAThousandYearSpan_KeepsToAHandfulOfLabels', () => {
    // The step list used to stop at 100, giving ten labels that overlapped.
    const fig = renderHistogram('licence issued', yearSeries(1026, 2026), 1);
    expect(axisYears(fig)).toEqual(['1026', '1200', '1400', '1600', '1800', '2026']);
  });
});

// On a phone the live span gave each year 2.4px with no gap, so neighbouring
// years fused into one block. A long chart is therefore served in parts, each
// with its own years beneath it, which the stylesheet stacks on a narrow screen
// and joins into one row on a wide one.
describe('v1 timeline - a long chart on a narrow screen', { tags: ['ui'] }, () => {
  const parts = (fig: Element) => [...fig.querySelectorAll('.hx-part')];
  const barYears = (root: Element) => [...root.querySelectorAll('.hx-bar')].map((b) => (b.getAttribute('title') ?? '').slice(0, 4));
  const everyYear = (first: number, last: number) => yearSeries(first, last).map(([year]) => year);

  it('Histogram_OverTheLiveSpan_IsServedAsTwoPartsHoldingEveryYearOnceInOrder', () => {
    const fig = renderHistogram('licence issued', yearSeries(1903, 2026), 1);
    expect(parts(fig).map((p) => [barYears(p)[0], barYears(p).at(-1), barYears(p).length])).toEqual([['1903', '1964', 62], ['1965', '2026', 62]]);
    expect(barYears(fig)).toEqual(everyYear(1903, 2026));
  });

  // years drawn -> years in each part: never more than 70, as even as they divide
  const KNOWN: [number, number[]][] = [[1, [1]], [70, [70]], [71, [36, 35]], [140, [70, 70]], [141, [47, 47, 47]]];
  for (const [years, sizes] of KNOWN) {
    it(`Histogram_Drawing${years}Years_HasPartsOf${sizes.join('And')}`, () => {
      const fig = renderHistogram('licence issued', yearSeries(1800, 1799 + years), 1);
      const held = parts(fig).length === 0 ? [fig] : parts(fig);
      expect(held.map((p) => barYears(p).length)).toEqual(sizes);
      expect(barYears(fig)).toEqual(everyYear(1800, 1799 + years));
    });
  }

  it('Histogram_EachPart_LabelsItsOwnFirstAndLastYear', () => {
    const fig = renderHistogram('licence issued', yearSeries(1903, 2026), 1);
    const ends = parts(fig).map((p) => [...p.querySelectorAll('.hx-part-axis span')].map((s) => s.textContent));
    expect(ends.map((labels) => [labels[0], labels.at(-1)])).toEqual([['1903', '1964'], ['1965', '2026']]);
    for (const axis of fig.querySelectorAll('.hx-part-axis')) expect(axis.getAttribute('aria-hidden')).toBe('true');
  });

  it('Histogram_ShortEnoughForOneRow_IsNotSplit', () => {
    const fig = renderHistogram('licence issued', yearSeries(1957, 2026), 1);
    expect(fig.querySelector('.hx-part')).toBeNull();
    expect(fig.querySelector('.hx-part-axis')).toBeNull();
  });

  it('Histogram_SplitIntoParts_KeepsOneNamedImageAndOneHeightScale', () => {
    // The only tall year is in the second part; the first part's bar is still
    // drawn against it, so the rows can be compared with each other.
    const series = yearSeries(1903, 2026).map(([year]): [string, number] => [year, year === '1920' ? 10 : year === '2000' ? 100 : 0]);
    const fig = renderHistogram('licence issued', series, 110);
    expect(fig.querySelectorAll('[role="img"]')).toHaveLength(1);
    expect(fig.querySelector('[role="img"]')?.getAttribute('aria-label')).toContain('110 dated events from 1920 to 2000');
    const heights = new Map([...fig.querySelectorAll<HTMLElement>('.hx-bar')].map((b) => [(b.title).slice(0, 4), b.querySelector<HTMLElement>('.hx-bar-fill')?.style.height]));
    expect(heights.get('1920')).toBe('10%');
    expect(heights.get('2000')).toBe('100%');
  });

  it('TimelinePage_AsServed_CarriesTheSplitChartAndSaysTheRowsShareAScale', () => {
    const data = makeData({
      asAt: '2026-09-22',
      histograms: { 'licence-version-original-start': yearSeries(1903, 2026), 'licence-cancelled': yearSeries(1903, 2026) },
      buckets: yearSeries(1903, 2026).map(([year]) => ({ year, perKind: {}, startsToDate: 1, activeReservations: 0, topSeries: [], datasetIdxs: [], caveatIds: [] })),
    });
    const served = serveStatic(data);
    // The chart of starts is one drawing at every width; a plain chart is the
    // one that splits.
    expect(served.querySelectorAll('.hx-chart')[0]?.querySelector('.hx-part')).toBeNull();
    expect(barYears(served.querySelectorAll('.hx-chart')[1])).toEqual(everyYear(1903, 2026));
    expect(norm(served.textContent)).toContain('On a narrow screen a long chart of plain bars is split into rows of years, and its rows share one height scale. Any year with events is drawn at least a sliver high.');
  });

  it('TimelineStylesheet_OnAPhone_StacksThePartsAndKeepsAGapBetweenYears', () => {
    const css = fs.readFileSync('site/v1/shell.css', 'utf8').replace(/\/\*[^]*?\*\//g, '');
    const narrow = /@media \(max-width:36rem\)\{([^@]*?)\n\}/.exec(css)?.[1] ?? '';
    expect(narrow).toContain('.hx-bars.split{display:block');
    expect(narrow).toMatch(/\.hx-part-axis\{display:block\}/);
    expect(narrow).toMatch(/\.hx-bars\.split\+\.hx-axis\{display:none\}/);
    expect(css).not.toMatch(/\.hx-(?:bars|part-bars)[^{}]*\{[^}]*gap:0/);
    // A gap there is, at every width, and every row is the same height: one
    // height, set once, and no row singled out.
    expect(css).toMatch(/\.hx-bars,\.hx-part-bars\{display:flex;[^}]*gap:1px;height:150px/);
    expect([...narrow.matchAll(/([^{}]+)\{[^}]*\bheight:\d+px/g)].map((m) => (m[1] ?? '').trim())).toEqual(['.hx-part-bars']);
    expect(css).not.toMatch(/\.hx-part[a-z-]*(?::|\+[^{]*\.hx-part-bars)/);
  });

  it('TimelineStylesheet_OnAWideScreen_FillsTheOneRowAndComesBeforeTheNarrowRules', () => {
    const css = fs.readFileSync('site/v1/shell.css', 'utf8').replace(/\/\*[^]*?\*\//g, '');
    const narrowAt = css.indexOf('@media (max-width:36rem){');
    // Each of these, removed or moved after the narrow rules, blanks a chart or
    // loses an axis at some width.
    for (const rule of [/\.hx-part\{flex:1 1 0;min-width:0;height:100%\}/, /\.hx-part-bars\{height:100%;/, /\.hx-part-axis\{display:none\}/, /\.hx-bars,\.hx-part-bars\{/]) {
      const at = css.search(rule);
      expect(at, String(rule)).toBeGreaterThan(-1);
      expect(at, String(rule)).toBeLessThan(narrowAt);
    }
    expect(css).toMatch(/\.hx-axis span,\.hx-part-axis span\{position:absolute/);
  });

  it('Histogram_PartsOfUnequalLength_AreAsWideAsTheirYearsWhereTheyShareARow', () => {
    const fig = renderHistogram('licence issued', yearSeries(1900, 1970), 1);
    expect([...fig.querySelectorAll<HTMLElement>('.hx-part')].map((p) => p.style.flexGrow)).toEqual(['36', '35']);
  });
});

describe('v1 timeline - what a chart says in words', { tags: ['ui'] }, () => {
  it('Histogram_AccessibleName_CountsOnlyTheDrawnEventsAndStatesTheLaterOnes', () => {
    // Known answer: 4 drawn (3 in 2019, 1 in 2020) and 57 dated 2022, after
    // the as-at year.
    const fig = renderHistogram('licence issued', [['2018', 0], ['2019', 3], ['2020', 1], ['2021', 0], ['2022', 57]], 61, '2020');
    const name = fig.querySelector('.hx-bars')?.getAttribute('aria-label') ?? '';
    expect(name).toContain('4 dated events from 2019 to 2020');
    expect(name).toContain('the busiest year is 2019, with 3');
    expect(name).toContain('A further 57 are dated after 2020 and not drawn');
    expect(name).not.toContain('61');
  });

  it('Histogram_Summary_IsVisibleTextUnderTheChart', () => {
    const fig = renderHistogram('licence issued', [['2018', 2], ['2019', 0], ['2020', 5]], 7, '2020');
    expect(norm(fig.querySelector('.hx-summary')?.textContent)).toBe('Drawn here: 7 dated events from 2018 to 2020; the busiest year is 2020, with 5.');
  });

  it('Histogram_WhenTwoYearsTieForBusiest_NamesTheEarlier', () => {
    const fig = renderHistogram('licence issued', [['2018', 5], ['2019', 0], ['2020', 5]], 10);
    expect(norm(fig.querySelector('.hx-summary')?.textContent)).toContain('the busiest year is 2018, with 5');
  });

  it('Histogram_WhenNoEventFallsInTheDrawnYears_SaysSoRatherThanNamingABusiestYear', () => {
    const fig = renderHistogram('reservation window', [['2018', 0], ['2019', 0], ['2020', 0], ['2021', 4]], 4, '2020');
    const summary = norm(fig.querySelector('.hx-summary')?.textContent);
    expect(summary).toBe('No dated events fall in the drawn years.');
    expect(fig.querySelector('.hx-bars')?.getAttribute('aria-label')).toContain('A further 4 are dated after 2020 and not drawn');
  });

  it('Histogram_DataTableSummary_SaysItListsYearsTheChartDoesNotDraw', () => {
    const fig = renderHistogram('licence issued', [['2018', 2]], 2);
    expect(norm(fig.querySelector('.hx-data > summary')?.textContent)).not.toContain('behind the chart');
    expect(norm(fig.querySelector('.hx-data > summary')?.textContent)).toContain('including any after the chart ends');
  });

  it('Histogram_WhenManyYearsFallAfterTheAsAtYear_NamesTheFirstFewAndCountsTheRest', () => {
    // As-at year equal to the first year, with 40 later years carrying events.
    // Known answer: five named, then "and 70 more across 35 later years"
    // (35 later years with 2 events each).
    const series: Array<[string, number]> = [['1980', 1]];
    for (let y = 1981; y <= 2020; y += 1) series.push([String(y), 2]);
    const fig = renderHistogram('reservation window', series, 81, '1980');
    const beyond = norm(fig.querySelector('.hx-beyond')?.textContent);
    expect(beyond).toContain('2 in 1981, 2 in 1982, 2 in 1983, 2 in 1984, 2 in 1985, and 70 more across 35 later years');
    expect(beyond).not.toContain('1986');
    expect(beyond.length).toBeLessThan(300);
  });

  it('Histogram_AnyYearWithEvents_DrawsAVisibleBarHowSmallItsShare', () => {
    // One event against a peak of 1,000 rounded to a 0% bar and drew nothing.
    const fig = renderHistogram('licence issued', [['2018', 1], ['2019', 0], ['2020', 1000]], 1001);
    const fills = [...fig.querySelectorAll<HTMLElement>('.hx-bar-fill')].map((f) => f.style.height);
    expect(fills).toEqual(['2%', '0px', '100%']);
  });
});

// A constructed record with every answer decided before the charts existed.
// Licence starts are 100 a year from 1950 to 2026 except four years:
//   1977 = 1,000  ten times 1976                      -> named as a jump
//   1979-1983 = 150, 250, 450, 800, 1,200             -> a climb with no doubling; 1983 is
//                                                        the most before the peak
//   2002 =   300  three times 2001, but small         -> NOT named
//   2020 = 1,500  the most of any year                -> named as the peak
// Ten more events, one a year from 1940, sit before the drawn span.
// "Issued" matches the starts but stops after 2019; "original start" matches
// them but has nothing for 2026. Reservations end 2016-2026 (10 a year), then 4
// in 2028, 6 in 2029 and 1 in 2099; the record is as at 2026.
const CONSTRUCTED_STARTS: Record<number, number> = { 1977: 1000, 1979: 150, 1980: 250, 1981: 450, 1982: 800, 1983: 1200, 2002: 300, 2020: 1500 };

function makeChartData() {
  const starts = (year: number): number => (year < 1950 ? 1 : CONSTRUCTED_STARTS[year] ?? 100);
  const span = (from: number, to: number, count: (year: number) => number): Array<[string, number]> => {
    const out: Array<[string, number]> = [];
    for (let y = from; y <= to; y += 1) out.push([String(y), count(y)]);
    return out;
  };
  const histograms = {
    'licence-version-original-start': span(1940, 2099, (y) => (y <= 2026 ? starts(y) : 0)),
    'licence-issued': span(1940, 2099, (y) => (y <= 2019 ? starts(y) : 0)),
    'licence-cancelled': span(1940, 2099, (y) => (y >= 1960 && y <= 2020 ? 5 : 0)),
    'reserved-until': span(1940, 2099, (y) => (y >= 2016 && y <= 2026 ? 10 : ({ 2028: 4, 2029: 6, 2099: 1 } as Record<number, number>)[y] ?? 0)),
    'licence-original-start': span(1940, 2099, (y) => (y <= 2025 ? starts(y) : 0)),
  };
  const total = (id: keyof typeof histograms): number => histograms[id].reduce((sum, [, n]) => sum + n, 0);
  return makeData({
    asAt: '2026-12-24',
    kinds: [
      { id: 'licence-version-original-start', label: 'licence-version start — the earliest surviving in the asserting vintage' },
      { id: 'licence-issued', label: 'licence issued' },
      { id: 'licence-cancelled', label: 'licence cancelled' },
      { id: 'reserved-until', label: 'reservation window — stated end' },
      { id: 'licence-original-start', label: 'licence original start — the earliest surviving in the asserting vintage' },
    ],
    caveats: [
      { id: 'earliest-surviving', label: 'earliest surviving date, not “the true original”', gloss: 'The earliest start surviving in the asserting vintage.' },
      { id: 'pre-1977', label: 'pre-1977 start dates are attested-unreliable', gloss: 'the OARC community wiki reports that dates before 1977 are unreliable.' },
    ],
    histograms,
    totals: Object.fromEntries(Object.keys(histograms).map((id) => [id, total(id as keyof typeof histograms)])),
    buckets: span(1940, 2099, () => 0).map(([year]) => ({ year, perKind: {}, startsToDate: 1, activeReservations: 0, topSeries: [], datasetIdxs: [], caveatIds: [] })),
  });
}

describe('v1 timeline - which years a chart names', { tags: ['unit'] }, () => {
  const flat = (from: number, to: number, special: Record<number, number> = {}, base = 100): Array<[string, number]> => {
    const out: Array<[string, number]> = [];
    for (let y = from; y <= to; y += 1) out.push([String(y), special[y] ?? base]);
    return out;
  };
  const named = (series: Array<[string, number]>) => notableYears(series).map((n) => [n.year, n.why, n.note]);

  it('NotableYears_ForTheConstructedRecord_NamesTheJumpTheEarlierPeakAndThePeakAndNothingElse', () => {
    expect(named(flat(1950, 2026, CONSTRUCTED_STARTS))).toEqual([
      ['1977', 'jump', '10 times 1976'],
      ['1983', 'peak-before', 'the most before 2020'],
      ['2020', 'peak', 'the most of any year'],
    ]);
  });

  it('NotableYears_WhenTwoYearsTieForTheMost_NamesTheEarlierAsThePeak', () => {
    expect(named(flat(2000, 2020, { 2003: 500, 2012: 500 }))).toEqual([
      ['2003', 'peak', 'the most of any year'],
      ['2012', 'jump', '5 times 2011'],
    ]);
  });

  // "The most before 2020" is a claim about EVERY year before 2020, so it is
  // made only of the one year that is higher than all the others on its side.
  it('NotableYears_WhenAHigherYearSitsNearerThePeak_DoesNotCallALowerOneTheMostOnItsSide', () => {
    expect(named(flat(1990, 2026, { 2020: 1000, 2015: 950, 2005: 800 }, 500))).toEqual([['2020', 'peak', 'the most of any year']]);
    expect(named(flat(1990, 2026, { 2000: 1000, 2005: 990, 2015: 800 }, 500))).toEqual([['2000', 'peak', 'the most of any year']]);
  });

  it('NotableYears_WhenTheHighestOnASideIsSharedByTwoYears_NamesNeither', () => {
    expect(named(flat(1980, 2026, { 2020: 1000, 2000: 900, 2001: 900, 1995: 800 }, 500))).toEqual([['2020', 'peak', 'the most of any year']]);
  });

  it('NotableYears_WhenOneYearIsTheHighestOnItsSideAndWellClear_NamesIt', () => {
    expect(named(flat(1980, 2026, { 2020: 1000, 2000: 900, 1995: 800 }, 500))).toEqual([
      ['2000', 'peak-before', 'the most before 2020'],
      ['2020', 'peak', 'the most of any year'],
    ]);
  });

  it('NotableYears_WhenNothingStandsOut_NamesOnlyThePeak', () => {
    expect(named(flat(2000, 2020, { 2020: 120 }))).toEqual([['2020', 'peak', 'the most of any year']]);
  });

  it('NotableYears_WhenTheYearBeforeHadNoEvents_NamesNoMultipleOfNothing', () => {
    expect(named(flat(2000, 2020, { 2010: 0, 2011: 900, 2015: 1000 }))).toEqual([['2015', 'peak', 'the most of any year']]);
  });

  it('NotableYears_WhenAJumpIsSmallBesideThePeak_DoesNotNameIt', () => {
    expect(named(flat(2000, 2020, { 2001: 10, 2002: 40, 2015: 1000 }))).toEqual([['2015', 'peak', 'the most of any year']]);
  });

  it('NotableYears_WhenThreeYearsJump_NamesTheTwoLargestMultiples', () => {
    expect(named(flat(1990, 2020, { 1995: 400, 2000: 900, 2005: 600, 2015: 1000 }))).toEqual([
      ['2000', 'jump', '9 times 1999'],
      ['2005', 'jump', '6 times 2004'],
      ['2015', 'peak', 'the most of any year'],
    ]);
  });

  it('NotableYears_WhenAHighYearFollowsThePeakLongAfter_NamesItAsTheMostAfter', () => {
    // Both highs are reached by a climb in which no year doubles the last.
    expect(named(flat(1980, 2020, { 1987: 190, 1988: 350, 1989: 650, 1990: 1000, 2007: 190, 2008: 350, 2009: 650, 2010: 900 }))).toEqual([
      ['1990', 'peak', 'the most of any year'],
      ['2010', 'peak-after', 'the most after 1990'],
    ]);
  });

  it('NotableYears_WhenAMultipleIsNotWhole_StatesItToOnePlace', () => {
    expect(named(flat(2000, 2020, { 2001: 952, 2002: 2750, 2015: 4449 }, 900))).toEqual([
      ['2002', 'jump', '2.9 times 2001'],
      ['2015', 'peak', 'the most of any year'],
    ]);
  });

  it('NotableYears_WithFewerThanFiveYearsOfEvents_NamesNone', () => {
    expect(named([['2018', 2], ['2019', 0], ['2020', 5]])).toEqual([]);
    expect(named([['2020', 5]])).toEqual([]);
    expect(named([])).toEqual([]);
    expect(named(flat(2000, 2020, {}, 0))).toEqual([]);
  });
});

describe('v1 timeline - where a chart starts and how tall it is', { tags: ['unit'] }, () => {
  it('FirstDrawnYear_WhenAHandfulOfEventsLieLongBeforeTheRest_StartsAtTheDecadeTheRecordFillsFrom', () => {
    const series: Array<[string, number]> = [];
    for (let y = 1903; y <= 2026; y += 1) series.push([String(y), y <= 1912 ? 1 : y >= 1963 ? 1000 : 0]);
    expect(firstDrawnYear(series)).toBe('1960');
  });

  it('FirstDrawnYear_WhenTheFirstYearAlreadyCarriesAFairShare_StartsThere', () => {
    expect(firstDrawnYear([['2018', 2], ['2019', 0], ['2020', 5]])).toBe('2018');
  });

  it('FirstDrawnYear_WhenTheDecadeBeginsBeforeTheRecord_StartsAtTheRecordsFirstYear', () => {
    expect(firstDrawnYear([['1963', 500], ['1964', 500], ['1965', 500]])).toBe('1963');
  });

  it('FirstDrawnYear_WhenThereIsNothingToDraw_TrimsNothing', () => {
    expect(firstDrawnYear([])).toBeUndefined();
    expect(firstDrawnYear([['2018', 0], ['2019', 0]])).toBe('2018');
  });

  const SCALES: [number, number, number][] = [[4449, 5000, 1000], [4707, 5000, 1000], [569, 600, 200], [1500, 1500, 500], [7, 8, 2], [1, 1, 1], [0, 1, 1]];
  for (const [largest, max, step] of SCALES) {
    it(`ChartScale_ForALargestYearOf${largest}_RunsTo${max}InStepsOf${step}`, () => {
      expect(chartScale(largest)).toEqual({ max, step });
    });
  }
});

describe('v1 timeline - the charts as drawn', { tags: ['ui'] }, () => {
  const copy = V1_COPY.history.timeline;
  const charts = (surface: Element) => [...surface.querySelectorAll('figure.hx-chart')];
  const attr = (nodes: Iterable<Element>, name: string): (string | null)[] => [...nodes].map((n) => n.getAttribute(name));
  const texts = (root: Element | undefined, selector: string): string[] => [...(root?.querySelectorAll(selector) ?? [])].map((n) => norm(n.textContent));

  it('TimelinePage_ForTheConstructedRecord_ShowsFourChartsForItsFiveDateFields', () => {
    const figs = charts(serveStatic(makeChartData()));
    expect(figs.map((f) => f.className)).toEqual(['hx-chart hx-starts', 'hx-chart hx-compare', 'hx-chart', 'hx-chart hx-ahead']);
    expect(norm(figs[0]?.querySelector('figcaption')?.firstChild?.textContent)).toBe(copy.startsChartLabel);
    expect(norm(figs[1]?.querySelector('figcaption')?.textContent)).toBe(copy.compareLabel);
    expect(norm(figs[2]?.querySelector('figcaption')?.firstChild?.textContent)).toBe('Licences by the year they were cancelled');
    expect(norm(figs[3]?.querySelector('figcaption')?.firstChild?.textContent)).toBe('Reservation end dates in the lists, by year');
  });

  it('ReservationsChart_UnderItsTitle_SaysTheDatesAreNotACountOfReservations', () => {
    // The lists give the date for available callsigns too, and a callsign can
    // have several, so the bars must not be read as reservations.
    const fig = charts(serveStatic(makeChartData()))[3];
    expect(texts(fig, 'figcaption + .hx-def')).toEqual(['The lists give this date for some callsigns they show as available, as well as for those they show as reserved. A few callsigns have more than one.']);
  });

  it('TimelinePage_EachChartWithATotal_SaysTheTotalIsOfTheFilesHeldHere', () => {
    const totals = texts(serveStatic(makeChartData()), 'figure.hx-chart .hx-total');
    expect(totals).toHaveLength(3);
    // 61 years of five cancellations; eleven of ten reservations, then 4, 6, and 1.
    expect(totals.slice(1)).toEqual(['305 dated events in the Ofcom files we hold', '121 dated events in the Ofcom files we hold']);
  });

  it('CancellationsChart_ReadAloud_IsNamedByItsTitle', () => {
    const fig = charts(serveStatic(makeChartData()))[2];
    expect(fig?.querySelector('[role="img"]')?.getAttribute('aria-label')).toMatch(/^Licences by the year they were cancelled: /);
  });

  it('ReservationsChart_ForAYearWithNoReservationEnding_DrawsNoBar', () => {
    const fig = charts(serveStatic(makeChartData()))[3];
    const barsIn = (year: string) => fig?.querySelectorAll(`.tl-rows li[data-year="${year}"] .tl-row-bar span`).length;
    expect(texts(fig, '.tl-rows li[data-year="2027"] .tl-row-n')).toEqual(['0']);
    expect([barsIn('2026'), barsIn('2027'), barsIn('2028')]).toEqual([1, 0, 1]);
  });

  it('StartsChart_ForTheConstructedRecord_DrawsOneColumnPerYearFrom1950OnOneScale', () => {
    const fig = charts(serveStatic(makeChartData()))[0];
    const columns = [...(fig?.querySelectorAll('svg rect.hx-col') ?? [])];
    expect(columns).toHaveLength(77); // 1950 to 2026
    expect(fig?.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 77 100');
    // Scale runs to 1,500: 100 is 6.667 of it, 1,000 is 66.667, 1,500 is all.
    const heights = attr(columns, 'height');
    expect([heights[0], heights[27], heights[33], heights[70]]).toEqual(['6.667', '66.667', '80', '100']);
    expect(attr([columns[27], columns[33], columns[70]].filter((c) => c !== undefined), 'y')).toEqual(['33.333', '20', '0']);
    expect(texts(fig, '.hx-scale span')).toEqual(['500', '1,000', '1,500']);
    expect(texts(fig, '.hx-axis span').slice(0, 1).concat(texts(fig, '.hx-axis span').slice(-1))).toEqual(['1950', '2026']);
  });

  it('StartsChart_ForTheConstructedRecord_MarksAndNamesExactlyTheThreeNotableYears', () => {
    const fig = charts(serveStatic(makeChartData()))[0];
    const columns = [...(fig?.querySelectorAll('svg rect.hx-col') ?? [])];
    expect(columns.map((c, i) => (c.getAttribute('class') === 'hx-col key' ? 1950 + i : null)).filter((y) => y !== null)).toEqual([1977, 1983, 2020]);
    expect(texts(fig, '.hx-notable li b')).toEqual(['1977: 1,000', '1983: 1,200', '2020: 1,500']);
    expect(texts(fig, '.hx-notable li span')).toEqual(['10 times 1976', 'the most before 2020', 'the most of any year']);
  });

  it('StartsChart_NotableLabels_SitBesideTheirOwnColumnOnTheSideWithLowerNeighbours', () => {
    const items = [...(charts(serveStatic(makeChartData()))[0]?.querySelectorAll<HTMLElement>('.hx-notable li') ?? [])];
    expect(items.map((li) => [li.className, li.getAttribute('style')])).toEqual([
      ['before', '--y:0.333;right:64.935%'],
      ['after', '--y:0.2;left:44.156%'],
      ['before', '--y:0;right:9.091%'],
    ]);
  });

  it('StartsChart_WhenANotableYearHasACaveatNamedForIt_LinksThatCaveatFromItsLabel', () => {
    const fig = charts(serveStatic(makeChartData()))[0];
    const links = [...(fig?.querySelectorAll('.hx-notable li') ?? [])].map((li) => li.querySelector('a')?.getAttribute('href') ?? null);
    expect(links).toEqual(['#reading-this-timeline-pre-1977', null, null]);
    expect(norm(fig?.querySelector('.hx-notable li a')?.textContent)).toBe('see the note on dates before 1977');
  });

  it('StartsChart_WhenNoCaveatIsNamedForANotableYear_LinksNone', () => {
    const data = makeChartData();
    data.caveats = data.caveats.filter((c) => c.id !== 'pre-1977');
    expect(charts(serveStatic(data))[0]?.querySelector('.hx-notable a')).toBeNull();
  });

  it('StartsChart_WhenEventsLieBeforeItsFirstDrawnYear_SaysHowManyAndWhereToFindThem', () => {
    const fig = charts(serveStatic(makeChartData()))[0];
    expect(norm(fig?.querySelector('.hx-before')?.textContent)).toBe('10 dated before 1950 are not drawn; the data table lists them.');
    expect(texts(fig, '.hx-data tbody tr td:first-child').slice(0, 2)).toEqual(['1940', '1941']);
    expect(fig?.querySelector('svg')?.getAttribute('aria-label')).toContain('from 1950 to 2026');
  });

  it('StartsChart_ForAShortRecord_NamesNoYearAndSaysNothingAboutEarlierOnes', () => {
    const fig = charts(serveStatic(makeData()))[0];
    expect(fig?.querySelectorAll('svg rect.hx-col')).toHaveLength(3);
    expect(fig?.querySelector('.hx-notable')).toBeNull();
    expect(fig?.querySelector('.hx-before')).toBeNull();
    expect(fig?.querySelectorAll('rect.hx-col.key')).toHaveLength(0);
  });

  it('StartsChart_AnyYearWithEvents_DrawsAVisibleColumnHowSmallItsShare', () => {
    const data = makeData();
    // One event against a peak of 1,000 is a tenth of one per cent of the
    // height, which would draw nothing. (A lone event in the FIRST year would
    // be left off the axis instead: see firstDrawnYear.)
    data.histograms['licence-version-original-start'] = [['2018', 500], ['2019', 1], ['2020', 1000]] as never;
    const heights = attr(charts(serveStatic(data))[0]?.querySelectorAll('svg rect.hx-col') ?? [], 'height');
    expect(heights).toEqual(['50', '1', '100']);
    data.histograms['licence-version-original-start'] = [['2018', 500], ['2019', 0], ['2020', 1000]] as never;
    expect(attr(charts(serveStatic(data))[0]?.querySelectorAll('svg rect.hx-col') ?? [], 'height')).toEqual(['50', '0', '100']);
  });

  it('StartsChart_ForTheConstructedRecord_SaysWhatItsDateIsAndWhatItLeavesOut', () => {
    const fig = charts(serveStatic(makeChartData()))[0];
    // Named as the files name it.
    expect(norm(fig?.querySelector('figcaption')?.firstChild?.textContent)).toBe('Original start dates in the lists, by year');
    const note = norm(fig?.querySelector('.hx-def')?.textContent);
    expect(note).toBe(copy.startsChartNote);
    // The September 2025 list is the comparison chart's, not this one's.
    expect(note).toContain('two full lists from 2021, and in Ofcom’s open data from November 2025 onward');
    expect(note).toContain('one with several dates is counted once for each');
  });

  it('CompareChart_ForTheConstructedRecord_DrawsEachOtherFieldAsALineThatStopsWhereItsDatesStop', () => {
    const fig = charts(serveStatic(makeChartData()))[1];
    expect(fig?.querySelectorAll('svg rect.hx-col')).toHaveLength(77);
    const lines = [...(fig?.querySelectorAll('svg polyline') ?? [])];
    expect(attr(lines, 'class')).toEqual(['hx-line a', 'hx-line b']);
    const points = lines.map((l) => (l.getAttribute('points') ?? '').split(' '));
    // Issued: 1950 to 2019 is 70 points; original start: 1950 to 2025 is 76.
    expect(points.map((p) => p.length)).toEqual([70, 76]);
    expect(points[0]?.[0]).toBe('0.5,93.333');
    expect(points[0]?.[27]).toBe('27.5,33.333');
    expect(points[0]?.at(-1)).toBe('69.5,93.333');
    expect(points[1]?.at(-1)).toBe('75.5,93.333');
  });

  it('CompareChart_Legend_NamesEachMarkAndSaysWhereALineStops', () => {
    const fig = charts(serveStatic(makeChartData()))[1];
    expect(texts(fig, '.hx-legend li')).toEqual([
      'Original start date (licence version)',
      'Licence issued – no dates after 2019',
      'Original start date (licence) – no dates after 2025',
    ]);
    expect(attr(fig?.querySelectorAll('.hx-legend li i') ?? [], 'class')).toEqual(['hx-key col', 'hx-key line a', 'hx-key line b']);
  });

  it('CompareChart_UnderItsLegend_SaysAStartDateMayNotBeTheOriginal', () => {
    const fig = charts(serveStatic(makeChartData()))[1];
    expect(texts(fig, '.hx-legend + .note')).toEqual(['A start date is the earliest one that survives in the file that gives it. It may not be the original.']);
  });

  it('CompareChart_DataTable_ListsAllThreeFieldsForEveryYearWithEvents', () => {
    const fig = charts(serveStatic(makeChartData()))[1];
    expect(texts(fig, '.hx-data thead th')).toEqual(['Year', 'Original start date (licence version)', 'Licence issued', 'Original start date (licence)']);
    const rows = [...(fig?.querySelectorAll('.hx-data tbody tr') ?? [])].map((tr) => [...tr.querySelectorAll('td')].map((td) => norm(td.textContent)));
    expect(rows[0]).toEqual(['1940', '1', '1', '1']);
    expect(rows.find((r) => r[0] === '2020')).toEqual(['2020', '1,500', '0', '1,500']);
    expect(rows.at(-1)).toEqual(['2026', '100', '0', '0']);
  });

  it('TimelinePage_WithOnlyOneStartField_ShowsNoComparison', () => {
    expect(charts(serveStatic(makeData())).map((f) => f.className)).toEqual(['hx-chart hx-starts', 'hx-chart']);
  });

  it('TimelinePage_WithoutTheMainStartField_DrawsEveryKindAsAPlainChart', () => {
    const data = makeChartData();
    data.kinds = data.kinds.filter((k) => k.id !== 'licence-version-original-start');
    const figs = charts(serveStatic(data));
    expect(figs.map((f) => f.className)).toEqual(['hx-chart', 'hx-chart', 'hx-chart hx-ahead', 'hx-chart']);
    expect(figs.map((f) => norm(f.querySelector('figcaption')?.firstChild?.textContent))).toEqual(['Licence issued', 'Licences by the year they were cancelled', 'Reservation end dates in the lists, by year', 'Original start date (licence)']);
  });

  it('TimelinePage_WithAKindItHasNeverHeardOf_DrawsItAsAPlainChart', () => {
    const data = makeData();
    data.kinds.push({ id: 'something-new', label: 'something new' });
    (data.histograms as Record<string, unknown>)['something-new'] = [['2018', 1], ['2019', 2], ['2020', 3]];
    (data.totals as Record<string, number>)['something-new'] = 6;
    const figs = charts(serveStatic(data));
    expect(figs).toHaveLength(3);
    expect(figs[2]?.querySelectorAll('.hx-bar')).toHaveLength(3);
  });

  it('PlainChart_OnThePage_StartsAtTheSameYearAsTheMainChart', () => {
    const cancelled = charts(serveStatic(makeChartData()))[2];
    expect(cancelled?.querySelectorAll('.hx-bar')).toHaveLength(77);
    expect(texts(cancelled, '.hx-axis span')[0]).toBe('1950');
    expect(norm(cancelled?.querySelector('.hx-def')?.textContent)).toBe(copy.kindNotes['licence-cancelled']);
  });

  it('ReservationsChart_ForTheConstructedRecord_ListsEachYearAsARowAndMarksTheYearsStillToCome', () => {
    const fig = charts(serveStatic(makeChartData()))[3];
    expect(texts(fig, '.tl-row-l')).toEqual(['2016', '2017', '2018', '2019', '2020', '2021', '2022', '2023', '2024', '2025', '2026', '2027 (to come)', '2028 (to come)', '2029 (to come)']);
    expect(texts(fig, '.tl-row-n').slice(-4)).toEqual(['10', '0', '4', '6']);
    const bars = [...(fig?.querySelectorAll<HTMLElement>('.tl-row-bar span') ?? [])];
    // 2027 has none, and so no bar (see DrawsNoBar above).
    expect(bars.map((b) => b.className).slice(-3)).toEqual(['', 'ahead', 'ahead']);
    expect(bars.map((b) => b.style.width).slice(-3)).toEqual(['100%', '40%', '60%']);
  });

  it('RowsOfBars_OnAPhone_GiveTheBarsTheWidthTheLabelsDoNotNeed', () => {
    // A stylesheet check: jsdom does no layout. The labels once took all the
    // spare width, so a list of years drew its bars in a 64px stub.
    const css = fs.readFileSync('site/v1/shell.css', 'utf8').replace(/\/\*[^]*?\*\//g, '');
    const columns = [...css.matchAll(/\.tl-rows\{[^}]*?grid-template-columns:([^;}]+)/g)].map((m) => m[1]);
    expect(columns).toEqual([
      'minmax(0,max-content) minmax(40px,1fr) max-content',
      'minmax(0,max-content) minmax(64px,1fr) max-content',
      // A phone zoomed to twice the size has no 64px to spare.
      'minmax(0,max-content) minmax(24px,1fr) max-content',
    ]);
  });

  it('ReservationsChart_WhenADateLiesFarBeyondTheRest_StatesItInWordsRatherThanDrawingTheGap', () => {
    const fig = charts(serveStatic(makeChartData()))[3];
    expect(norm(fig?.querySelector('.hx-beyond')?.textContent)).toBe('Also stated, further ahead: 1 in 2099.');
    expect(texts(fig, '.hx-data tbody tr td:first-child').at(-1)).toBe('2099');
    expect(norm(fig?.querySelector('figcaption')?.textContent)).toContain('121 dated events');
  });

  it('ReservationsChart_WhenNoneIsRecorded_SaysSoAndDrawsNoRows', () => {
    const data = makeChartData();
    const histograms = data.histograms as unknown as Record<string, Array<[string, number]>>;
    histograms['reserved-until'] = (histograms['reserved-until'] ?? []).map(([y]): [string, number] => [y, 0]);
    const fig = charts(serveStatic(data))[3];
    expect(fig?.querySelector('.tl-rows')).toBeNull();
    expect(norm(fig?.querySelector('.hx-summary')?.textContent)).toBe(copy.histogramSummaryNone);
  });

  it('TimelinePage_ServedAsStaticMarkupAndParsedBack_KeepsEveryDrawingWhole', () => {
    const built = serveStatic(makeChartData());
    const parsed = new DOMParser().parseFromString(serialise(built), 'text/html').body;
    expect(parsed.querySelectorAll('svg')).toHaveLength(2);
    expect(parsed.querySelectorAll('svg rect.hx-col')).toHaveLength(154);
    expect(parsed.querySelectorAll('svg polyline')).toHaveLength(2);
    expect(parsed.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 77 100');
    expect([...parsed.querySelectorAll('svg *')].every((n) => n.namespaceURI === 'http://www.w3.org/2000/svg')).toBe(true);
  });

  // A drawn column has no figure of its own to point at, so the page's script
  // reads the year under the pointer out of the chart's own data table.
  // The readout's lines, one per entry: the year, then one line per date field.
  const pointAt = (fig: Element | undefined, clientX: number, type = 'mousemove'): string[] => {
    const svg = fig?.querySelector('svg');
    if (svg === null || svg === undefined) throw new Error('the chart has no drawing');
    // Ten pixels a year: the constructed record draws 77 years.
    svg.getBoundingClientRect = () => ({ left: 100, width: 770, top: 0, height: 220, right: 870, bottom: 220, x: 100, y: 0, toJSON: () => ({}) });
    svg.dispatchEvent(new MouseEvent(type, { clientX, bubbles: true }));
    const box = fig?.querySelector('.hx-point');
    if (!(box instanceof HTMLElement) || box.hidden) return [];
    return [...box.children].map((line) => norm(line.textContent));
  };
  const VERSION = 'Original start date (licence version)';

  it('StartsChart_WhenPointedAnywhereInAYearsColumn_ReadsOutEveryStartDateFieldForThatYearOnItsOwnLine', () => {
    const fig = charts(serveEnhanced(makeChartData()))[0];
    expect(pointAt(fig, 100 + 275)).toEqual(['1977', `${VERSION}: 1,000`, 'Licence issued: 1,000', 'Original start date (licence): 1,000']);
    expect(pointAt(fig, 100 + 5)).toEqual(['1950', `${VERSION}: 100`, 'Licence issued: 100', 'Original start date (licence): 100']);
    // A tap reads out the same way a pointer does.
    expect(pointAt(fig, 100 + 705, 'click')).toEqual(['2020', `${VERSION}: 1,500`, 'Licence issued: no dates', 'Original start date (licence): 1,500']);
  });

  it('StartsChart_WhenPointedPastEitherEdge_ReadsOutTheNearestYearAndNeverOneItDoesNotDraw', () => {
    const fig = charts(serveEnhanced(makeChartData()))[0];
    expect(pointAt(fig, 0)[0]).toBe('1950');
    expect(pointAt(fig, 5000)).toEqual(['2026', `${VERSION}: 100`, 'Licence issued: no dates', 'Original start date (licence): no dates']);
  });

  it('StartsChart_WhenThePointerLeaves_HidesTheReadoutAndTheYearMarker', () => {
    const fig = charts(serveEnhanced(makeChartData()))[0];
    expect(pointAt(fig, 375)).not.toEqual([]);
    expect(fig?.querySelector<HTMLElement>('.hx-mark')?.hidden).toBe(false);
    expect(pointAt(fig, 0, 'mouseleave')).toEqual([]);
    expect(fig?.querySelector<HTMLElement>('.hx-mark')?.hidden).toBe(true);
  });

  it('StartsChart_WhenPointedAt_MarksThatYearsColumnAndPutsTheReadoutBesideIt', () => {
    const fig = charts(serveEnhanced(makeChartData()))[0];
    pointAt(fig, 100 + 275);
    const mark = fig?.querySelector<HTMLElement>('.hx-mark');
    // 1977 is the 28th of 77 drawn years.
    expect(Number.parseFloat(mark?.style.left ?? '')).toBeCloseTo((27 / 77) * 100, 2);
    expect(Number.parseFloat(mark?.style.width ?? '')).toBeCloseTo(100 / 77, 2);
    // Left half: the box opens to the right of the year. Right half: to its left,
    // so it never leaves the plot.
    const box = fig?.querySelector<HTMLElement>('.hx-point');
    expect(box?.style.left).not.toBe('');
    expect(box?.style.right).toBe('');
    pointAt(fig, 100 + 705);
    expect(box?.style.left).toBe('');
    expect(box?.style.right).not.toBe('');
  });

  it('CompareChart_WhenPointedAt_ReadsOutTheSameLinesAsTheStartsChart', () => {
    const [starts, compare] = charts(serveEnhanced(makeChartData()));
    expect(pointAt(compare, 100 + 705)).toEqual(['2020', `${VERSION}: 1,500`, 'Licence issued: no dates', 'Original start date (licence): 1,500']);
    expect(pointAt(compare, 100 + 275)).toEqual(pointAt(starts, 100 + 275));
  });

  it('StartsChart_WhenTheRecordHasNoOtherStartDateField_ReadsOutItsOneFigure', () => {
    const data = makeChartData();
    const loose = data as unknown as { kinds: Array<{ id: string }>; histograms: Record<string, unknown> };
    loose.kinds = loose.kinds.filter((kind) => kind.id !== 'licence-issued' && kind.id !== 'licence-original-start');
    delete loose.histograms['licence-issued'];
    delete loose.histograms['licence-original-start'];
    expect(pointAt(charts(serveEnhanced(data))[0], 100 + 275)).toEqual(['1977', 'dated events: 1,000']);
  });

  it('Chart_WhenPointedAtAYearWithNoEventsAtAll_SaysNoDatesAndNeverZero', () => {
    const data = makeChartData();
    for (const id of ['licence-version-original-start', 'licence-issued', 'licence-original-start']) {
      const quiet = (data.histograms as unknown as Record<string, Array<[string, number]>>)[id]?.find(([year]) => year === '1990');
      if (quiet !== undefined) quiet[1] = 0;
    }
    expect(pointAt(charts(serveEnhanced(data))[0], 100 + 405)).toEqual(['1990', `${VERSION}: no dates`, 'Licence issued: no dates', 'Original start date (licence): no dates']);
  });

  it('Charts_WhenARecordSkipsAYear_RefuseToDrawRatherThanMisplaceEveryLaterYear', () => {
    const data = makeChartData();
    const starts = (data.histograms as unknown as Record<string, Array<[string, number]>>)['licence-version-original-start'] ?? [];
    starts.splice(starts.findIndex(([year]) => year === '1990'), 1);
    expect(() => serveStatic(data)).toThrow(/consecutive/);
  });

  it('StartsChart_WhenAYearItDoesNotDrawIsHigherThanAnyItDoes_ClaimsNoYearAsTheMost', () => {
    const data = makeChartData();
    const starts = (data.histograms as unknown as Record<string, Array<[string, number]>>)['licence-version-original-start'] ?? [];
    const later = starts.find(([year]) => year === '2030');
    if (later !== undefined) later[1] = 9000;
    const labels = [...(charts(serveStatic(data))[0]?.querySelectorAll('.hx-notable li') ?? [])].map((li) => norm(li.textContent));
    expect(labels.join(' | ')).not.toMatch(/the most/);
    expect(labels.join(' | ')).toMatch(/1977: 1,000/);
  });

  it('CompareChart_WhenAFieldHasDatesAfterTheLastDrawnYear_DoesNotSayItHasNoLaterDatesAndCountsWhatIsNotDrawn', () => {
    const data = makeChartData();
    const issued = (data.histograms as unknown as Record<string, Array<[string, number]>>)['licence-issued'] ?? [];
    const later = issued.find(([year]) => year === '2030');
    if (later !== undefined) later[1] = 7;
    const fig = charts(serveStatic(data))[1];
    const legend = [...(fig?.querySelectorAll('.hx-legend li') ?? [])].map((li) => norm(li.textContent));
    expect(legend[1]).toBe('Licence issued');
    // 1940 to 1949 hold one event a year in each of the three fields, and the
    // seven in 2030: 30 + 7 outside the drawn years.
    expect(norm(fig?.querySelector('.hx-before')?.textContent)).toBe('37 dated outside 1950 to 2026 are not drawn; the data table lists them.');
  });

  it('CompareChart_WhenAFieldHasDatesInOneYearOnly_DrawsNoLineForIt', () => {
    const data = makeChartData();
    const issued = (data.histograms as unknown as Record<string, Array<[string, number]>>)['licence-issued'] ?? [];
    for (const entry of issued) if (entry[0] !== '2000') entry[1] = 0;
    expect(charts(serveStatic(data))[1]?.querySelectorAll('polyline.hx-line.a').length).toBe(0);
  });

  it('Chart_AsServedWithoutScript_CarriesNoReadoutWaitingToBeFilled', () => {
    expect(serveStatic(makeChartData()).querySelector('.hx-point')).toBeNull();
  });

  it('TimelineStylesheet_Drawings_ArePaintedByClassAndKeepTheirLineWidthAtAnySize', () => {
    const css = fs.readFileSync('site/v1/shell.css', 'utf8').replace(/\/\*[^]*?\*\//g, '');
    expect(css).toMatch(/\.hx-col\{[^}]*fill:var\(--ink\)/);
    expect(css).toMatch(/\.hx-plot\.named \.hx-col\{[^}]*fill:var\(--line\)/);
    expect(css).toMatch(/\.hx-plot\.named \.hx-col\.key\{[^}]*fill:var\(--ink\)/);
    expect(css).toMatch(/\.hx-line\{[^}]*fill:none;[^}]*vector-effect:non-scaling-stroke/);
    expect(css).toMatch(/\.hx-line\.b\{[^}]*stroke-dasharray/);
  });
});

describe('v1 timeline - heading outline', { tags: ['ui'] }, () => {
  it('TimelinePage_AsServed_HasOneSectionHeadingForTheChartsAndOneForTheYearlyTotals', () => {
    const headings = [...serveStatic(makeData()).querySelectorAll('h2')];
    expect(headings.map((h) => norm(h.textContent))).toEqual(['Events by year', 'Totals up to the end of a year']);
    // One look for a section heading: each is a bare heading carrying the
    // shared label class, with no chip or disclosure riding beside it.
    for (const h of headings) {
      expect(h.className).toBe('lbl');
      expect(h.children).toHaveLength(0);
    }
  });

  it('TimelinePage_ReadoutYear_SitsOneLevelBelowTheSectionHeadingItBelongsTo', () => {
    const year = serveStatic(makeData()).querySelector('[data-slot="year"]');
    expect(year?.tagName).toBe('H3');
    expect(year?.closest('#timeline-scrubber')?.querySelector('h2')).toBeTruthy();
  });
});

// The reader meets the charts before any account of how they were made, and
// can see which part of the page the year slider governs.
describe('v1 timeline - what comes first, and what the slider changes', { tags: ['ui'] }, () => {
  /** True when `a` comes before `b` in the document. */
  const precedes = (a: Element | null | undefined, b: Element | null | undefined): boolean =>
    a != null && b != null && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

  it('TimelinePage_AsServed_OpensWithOneSentenceAndThenTheCharts', () => {
    const surface = serveStatic(makeData());
    const firstChart = surface.querySelector('.hx-chart');
    const before = [...surface.querySelectorAll('p, details, li')].filter((n) => precedes(n, firstChart));
    expect(before.map((n) => norm(n.textContent))).toEqual([V1_COPY.history.timeline.lede]);
    expect(before[0]?.className).toBe('lede');
  });

  it('TimelinePage_AsServed_KeepsTheExplanationBelowEverythingItExplains', () => {
    const surface = serveStatic(makeData());
    const explainer = surface.querySelector('#reading-this-timeline');
    expect(precedes(surface.querySelector('.hx-chart:last-of-type'), explainer)).toBe(true);
    expect(precedes(surface.querySelector('#timeline-scrubber'), explainer)).toBe(true);
    expect(surface.lastElementChild).toBe(explainer);
  });

  it('TimelinePage_AsServed_KeepsEveryCaveatAndReadingNoteInTheFoldedExplanation', () => {
    // Moving the method out of the reader's way must not drop any of it.
    const data = makeData();
    const text = norm(serveStatic(data).querySelector('#reading-this-timeline')?.textContent);
    for (const caveat of data.caveats) {
      expect(text).toContain(caveat.label);
      expect(text).toContain(caveat.gloss);
    }
    const copy = V1_COPY.history.timeline;
    for (const note of [copy.histogramsNote, copy.enhanceNote, copy.explainerCarriedHistory, copy.explainerIssuedDate, copy.explainerUnparsedSeries, copy.explainerFurtherWorking]) {
      expect(text).toContain(norm(note));
    }
  });

  it('TimelinePage_AsServed_HoldsTheYearReadoutAndTheTableOfYearlyTotalsInOneRegionWithNoChart', () => {
    const region = serveStatic(makeData()).querySelector('#timeline-scrubber');
    expect(region?.querySelector('#tl-readout')).toBeTruthy();
    expect(region?.querySelectorAll('details.hx-data tbody tr')).toHaveLength(3);
    expect(region?.querySelector('.hx-chart')).toBeNull();
  });

  it('TimelinePage_AsServed_KeepsEveryChartOutsideTheRegionTheSliderGoverns', () => {
    const surface = serveStatic(makeData());
    const charts = [...surface.querySelectorAll('.hx-chart')];
    assertNonEmpty(charts, 'charts on the served timeline');
    for (const chart of charts) expect(chart.closest('#timeline-scrubber')).toBeNull();
  });

  it('TimelinePage_AfterItsScriptRuns_PutsTheSliderInThatRegionBetweenItsHeadingAndTheReadout', () => {
    const region = serveEnhanced(makeData()).querySelector('#timeline-scrubber');
    const slider = region?.querySelector('input[type=range]');
    expect(slider).not.toBeNull();
    expect(precedes(region?.querySelector('h2'), slider)).toBe(true);
    expect(precedes(slider, region?.querySelector('#tl-readout'))).toBe(true);
  });

  it('TimelinePage_WhenTheCorpusIsEmpty_StillOpensWithItsSentenceAndKeepsTheExplanationLast', () => {
    const surface = serveStatic(makeData({ kinds: [], buckets: [], histograms: {}, totals: {}, caveats: [] }));
    expect(surface.firstElementChild?.className).toBe('lede');
    expect(surface.lastElementChild?.id).toBe('reading-this-timeline');
    expect(surface.querySelector('#timeline-scrubber')).toBeNull();
  });

  it('TimelinePage_AsCommitted_CarriesNoLineAboveItsTitle', () => {
    const page = fs.readFileSync('site/v1/timeline.html', 'utf8');
    expect(page).toContain('<h1>Timeline</h1>');
    expect(page).not.toMatch(/class="ey"/);
  });

  it('TimelineStylesheet_SliderRegion_IsTheOneOutlinedRegionAndTheExplanationIsNotBoxed', () => {
    const css = fs.readFileSync('site/v1/shell.css', 'utf8').replace(/\/\*[^]*?\*\//g, '');
    expect(css).toMatch(/#timeline-scrubber\{[^}]*border:1px solid var\(--line\)/);
    const explainerRule = /\.hx-explainer\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(explainerRule).not.toBe('');
    expect(explainerRule).not.toMatch(/border-radius|background/);
    const sliderRule = /\.tl-scrubber\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(sliderRule).not.toMatch(/border|background/);
  });
});

// The yearly totals are read at a glance: numbers, a chart that places the
// chosen year in the whole run, and bars - with the exact wording one fold away.
describe('v1 timeline - the yearly totals as figures and bars', { tags: ['ui'] }, () => {
  const copy = V1_COPY.history.timeline;
  const texts = (host: Element, selector: string): string[] => [...host.querySelectorAll(selector)].map((n) => norm(n.textContent));
  const widths = (host: Element, selector: string): string[] => [...host.querySelectorAll<HTMLElement>(selector)].map((n) => n.style.width);

  it('Readout_ForAYear_LeadsWithItsHeadlineFiguresAsNumbersUnderShortLabels', () => {
    const host = readoutHost(makeData(), 2);
    expect(texts(host, '[data-slot="figures"] .tl-stat-n')).toEqual(['7', '1']);
    expect(texts(host, '[data-slot="figures"] .tl-stat-l')).toEqual([copy.statStarts, copy.statReservations]);
  });

  it('Readout_ForAYearWhoseKindsOverlap_OffersNoSingleCountOfThatYearsEvents', () => {
    // Several kinds date the same licence start from different fields, so their
    // sum counts one licence more than once: 6 + 3 here must not appear as 9.
    const data = makeData();
    data.buckets[2].perKind = { 'licence-version-original-start': 6, 'licence-cancelled': 3 } as never;
    const host = readoutHost(data, 2);
    expect(texts(host, '[data-slot="figures"] .tl-stat-n')).not.toContain('9');
    expect(norm(host.querySelector('[data-slot="figures"]')?.textContent)).not.toContain('events dated in');
  });

  it('Readout_ForAYearInTheThousands_GroupsTheDigitsOfItsHeadlineFigures', () => {
    const data = makeData();
    data.buckets[2].startsToDate = 127593;
    expect(texts(readoutHost(data, 2), '[data-slot="figures"] .tl-stat-n')[0]).toBe('127,593');
  });

  it('Readout_ForAYear_StatesNothingAsASentenceOutsideItsFold', () => {
    const host = readoutHost(makeData(), 0);
    const loose = [...host.querySelectorAll('p')].filter((p) => p.closest('details.tl-sources') === null);
    expect(loose).toEqual([]);
  });

  it('Readout_ForAYear_DrawsTheRunningTotalForEveryYearAndGreysTheYearsAfterTheChosenOne', () => {
    const host = readoutHost(makeData(), 1);
    const bars = [...host.querySelectorAll<HTMLElement>('[data-slot="trend"] .tl-trend-bar')];
    expect(bars).toHaveLength(3);
    expect(bars.map((b) => b.className)).toEqual(['tl-trend-bar', 'tl-trend-bar chosen', 'tl-trend-bar later']);
    // Heights share one scale, set by the largest running total (7 in 2020).
    expect(bars.map((b) => b.style.height)).toEqual(['28.571%', '28.571%', '100%']);
    expect(texts(host, '[data-slot="trend"] .tl-trend-axis span')).toEqual(['2018', '2020']);
  });

  it('Readout_RunningTotalChart_IsNamedInWordsWithTheChosenYearsFigure', () => {
    const chart = readoutHost(makeData(), 1).querySelector('[data-slot="trend"] [role="img"]');
    expect(chart?.getAttribute('aria-label')).toBe('Callsigns with a licence start on record, year by year, from 2018 to 2020: 2 by the end of 2019.');
  });

  it('Readout_WhenEveryRunningTotalIsZero_DrawsNoBarHeightRatherThanDividingByZero', () => {
    const data = makeData();
    for (const b of data.buckets) b.startsToDate = 0;
    const bars = [...readoutHost(data, 0).querySelectorAll<HTMLElement>('.tl-trend-bar')];
    expect(bars.map((b) => b.style.height)).toEqual(['0px', '0px', '0px']);
  });

  it('Readout_ForAYear_ShowsThatYearsEventsByKindAsLabelledBarsWithCounts', () => {
    const data = makeData();
    data.buckets[2].perKind = { 'licence-version-original-start': 6, 'licence-cancelled': 3 } as never;
    const host = readoutHost(data, 2);
    expect(norm(host.querySelector('[data-slot="activity"] h4')?.textContent)).toBe('Dated in 2020, by kind');
    expect(texts(host, '[data-slot="activity"] .tl-row-l')).toEqual(['Original start date (licence version)', 'Licence cancelled']);
    expect(texts(host, '[data-slot="activity"] .tl-row-n')).toEqual(['6', '3']);
    expect(widths(host, '[data-slot="activity"] .tl-row-bar span')).toEqual(['100%', '50%']);
  });

  it('Readout_ForAYearWithStartDates_SaysInItsFoldThatTheyAreOnlyTheEarliestToSurvive', () => {
    // The names in the list do not say so, and the fold holds their exact wording.
    const host = readoutHost(makeData(), 2);
    expect(texts(host, '[data-slot="activity"] .tl-row-l')).toEqual(['Original start date (licence version)']);
    expect(texts(host, 'details.tl-sources [data-slot="caveats"] a')).toContain('earliest surviving date, not “the true original”');
  });

  it('Readout_ForAKindTheSiteHasNoNameFor_ShowsTheRecordsOwnLabel', () => {
    const data = makeData();
    data.kinds = [...data.kinds, { id: 'licence-varied', label: 'licence varied' }];
    data.buckets[2].perKind = { 'licence-varied': 2 } as never;
    expect(texts(readoutHost(data, 2), '[data-slot="activity"] .tl-row-l')).toEqual(['licence varied']);
  });

  it('Readout_ForAYear_ShowsTheLeadingSeriesAsBarsScaledToTheLargest', () => {
    const data = makeData();
    data.buckets[2].topSeries = [['M6', 8], ['M7', 2]] as never;
    const host = readoutHost(data, 2);
    expect(norm(host.querySelector('[data-slot="series"] h4')?.textContent)).toBe(copy.seriesLabel);
    expect(texts(host, '[data-slot="series"] .tl-row-l')).toEqual(['M6', 'M7']);
    expect(texts(host, '[data-slot="series"] .tl-row-n')).toEqual(['8', '2']);
    expect(widths(host, '[data-slot="series"] .tl-row-bar span')).toEqual(['100%', '25%']);
  });

  it('Readout_WhenAYearHasNoDatedEvents_HidesTheBreakdownByKind', () => {
    const data = makeData();
    data.buckets[1].perKind = {} as never;
    const host = readoutHost(data, 1);
    expect(host.querySelector<HTMLElement>('[data-slot="activity"]')?.hidden).toBe(true);
  });

  it('Readout_ForAYear_KeepsTheExactDefinitionsTheSourcesAndTheCaveatsInOneClosedFold', () => {
    const fold = readoutHost(makeData(), 0).querySelector('details.tl-sources');
    expect(fold?.hasAttribute('open')).toBe(false);
    expect(norm(fold?.querySelector('summary')?.textContent)).toBe(copy.sourcesLabel);
    const text = norm(fold?.textContent);
    expect(text).toContain('2 callsigns have a licence start or issue date on or before the last day of 2018. Each is counted once, at its earliest.');
    expect(text).toMatch(/\d callsigns? ha(s|ve) a reservation end date on or after the last day of 2018, in a file from no later than that day/);
    expect(text).toContain('Dates in this year come from:');
    expect(text).toContain('earliest surviving date, not “the true original”');
    for (const slot of ['starts', 'reservations', 'assert', 'caveats']) {
      expect(fold?.querySelector(`[data-slot="${slot}"]`), slot).toBeTruthy();
    }
  });

  it('Scrubber_WhenDraggedToAnEarlierYear_MovesTheChartsMarkAndTheHeadlineFigures', () => {
    const surface = serveEnhanced(makeData());
    const input = surface.querySelector<HTMLInputElement>('#tl-range');
    if (input === null) throw new Error('the enhanced page has no slider');
    input.value = '0';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(texts(surface, '.tl-trend-bar.chosen')).toHaveLength(1);
    expect([...surface.querySelectorAll('.tl-trend-bar')].map((b) => b.className)).toEqual(['tl-trend-bar chosen', 'tl-trend-bar later', 'tl-trend-bar later']);
    expect(texts(surface, '[data-slot="figures"] .tl-stat-n')).toEqual(['2', '0']);
  });

  // The made-up totals run from 2018 to 2020, and the page opens on 2020.
  const stepButtons = (surface: HTMLElement): { previous: HTMLButtonElement; next: HTMLButtonElement } => {
    const [previous, next] = surface.querySelectorAll<HTMLButtonElement>('.tl-steps button');
    if (previous === undefined || next === undefined) throw new Error('the slider has no pair of step buttons');
    return { previous, next };
  };
  const yearShown = (surface: HTMLElement): string => norm(surface.querySelector('.tl-year')?.textContent);

  it('StepButtons_WhenPressed_MoveTheYearByExactlyOne', () => {
    const surface = serveEnhanced(makeData());
    const { previous, next } = stepButtons(surface);
    expect([previous.textContent, next.textContent]).toEqual(['← Previous year', 'Next year →']);
    previous.click();
    expect(yearShown(surface)).toBe('As at end of 2019');
    expect(surface.querySelector<HTMLInputElement>('#tl-range')?.value).toBe('1');
    previous.click();
    expect(yearShown(surface)).toBe('As at end of 2018');
    next.click();
    expect(yearShown(surface)).toBe('As at end of 2019');
  });

  it('StepButtons_AtEitherEnd_SaySoAndStayFocusableAndDoNothing', () => {
    // A button that is truly disabled drops the keyboard's place on the page
    // at the moment the last year is reached.
    const surface = serveEnhanced(makeData());
    const { previous, next } = stepButtons(surface);
    const saysOff = (): (string | null)[] => [previous, next].map(b => b.getAttribute('aria-disabled'));
    expect(saysOff()).toEqual(['false', 'true']);
    next.click();
    expect(yearShown(surface)).toBe('As at end of 2020');
    previous.click();
    expect(saysOff()).toEqual(['false', 'false']);
    previous.click();
    expect(saysOff()).toEqual(['true', 'false']);
    previous.click();
    expect(yearShown(surface)).toBe('As at end of 2018');
    expect([previous.disabled, next.disabled]).toEqual([false, false]);
  });

  it('StepButtons_WhenTheSliderIsDraggedToAnEnd_FollowIt', () => {
    const surface = serveEnhanced(makeData());
    const input = surface.querySelector<HTMLInputElement>('#tl-range');
    if (input === null) throw new Error('the enhanced page has no slider');
    input.value = '0';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const { previous, next } = stepButtons(surface);
    expect([previous.getAttribute('aria-disabled'), next.getAttribute('aria-disabled')]).toEqual(['true', 'false']);
  });

  it('TimelineStylesheet_HeadlineFigures_AreSetAtTheLargestSizeOnTheScale', () => {
    const css = fs.readFileSync('site/v1/shell.css', 'utf8').replace(/\/\*[^]*?\*\//g, '');
    expect(css).toMatch(/\.tl-stat-n\{[^}]*font-size:48px/);
    expect(css).toMatch(/\.tl-trend-bar\.later\{[^}]*background:var\(--line\)/);
  });
});

describe('v1 timeline - the year in the address', { tags: ['ui'] }, () => {
  const openAt = (search: string): HTMLElement => {
    window.history.replaceState(null, '', `/timeline.html${search}`);
    return serveEnhanced(makeData());
  };
  afterEach(() => { window.history.replaceState(null, '', '/'); });

  it('Scrubber_WhenOpenedWithAYearInTheAddress_OpensOnThatYear', () => {
    const surface = openAt('?year=2019');
    expect(surface.querySelector<HTMLInputElement>('input[type=range]')?.value).toBe('1');
    expect(norm(surface.querySelector('#tl-readout')?.textContent)).toContain('As at end of 2019');
  });

  it('Scrubber_WhenMoved_RecordsTheSettledYearInTheAddressWithoutAddingAHistoryEntry', () => {
    vi.useFakeTimers();
    try {
      const surface = openAt('');
      const input = surface.querySelector<HTMLInputElement>('input[type=range]');
      if (input === null) throw new Error('the enhanced surface carries no scrubber');
      const entries = window.history.length;
      input.value = '0';
      input.dispatchEvent(new Event('input'));
      vi.runAllTimers();
      expect(new URLSearchParams(window.location.search).get('year')).toBe('2018');
      expect(window.history.length).toBe(entries);
    } finally {
      vi.useRealTimers();
    }
  });

  it('Scrubber_WhenDraggedThroughManyYearsAtOnce_WritesTheAddressOnceForTheYearItSettlesOn', () => {
    // A full drag crosses over a hundred years in a second or two, and browsers
    // throttle rapid history writes (WebKit refuses past about a hundred), so
    // the address follows the settled year, not every step. Known answer: 150
    // steps, one write, naming the last year.
    vi.useFakeTimers();
    const writes = vi.spyOn(window.history, 'replaceState');
    try {
      const surface = openAt('');
      const input = surface.querySelector<HTMLInputElement>('input[type=range]');
      if (input === null) throw new Error('the enhanced surface carries no scrubber');
      writes.mockClear();
      for (let i = 0; i < 150; i += 1) {
        input.value = String(i % 3);
        input.dispatchEvent(new Event('input'));
      }
      vi.runAllTimers();
      expect(writes).toHaveBeenCalledTimes(1);
      expect(new URLSearchParams(window.location.search).get('year')).toBe('2020');
    } finally {
      writes.mockRestore();
      vi.useRealTimers();
    }
  });

  it('Scrubber_WhenTheBrowserRefusesTheAddressWrite_StillShowsAndAnnouncesTheYear', () => {
    vi.useFakeTimers();
    const writes = vi.spyOn(window.history, 'replaceState').mockImplementation(() => {
      throw new DOMException('history writes throttled', 'SecurityError');
    });
    try {
      const surface = serveEnhanced(makeData());
      const input = surface.querySelector<HTMLInputElement>('input[type=range]');
      if (input === null) throw new Error('the enhanced surface carries no scrubber');
      input.value = '0';
      input.dispatchEvent(new Event('input'));
      vi.runAllTimers();
      expect(norm(surface.querySelector('#tl-readout')?.textContent)).toContain('As at end of 2018');
      expect(surface.querySelector('.tl-status')?.textContent).toContain('As at end of 2018');
    } finally {
      writes.mockRestore();
      vi.useRealTimers();
    }
  });

  it('Scrubber_WhenTheAddressNamesAYearOutsideTheSpan_OpensOnTheAsAtYear', () => {
    const surface = openAt('?year=2099');
    expect(surface.querySelector<HTMLInputElement>('input[type=range]')?.value).toBe('2');
    expect(norm(surface.querySelector('#tl-readout')?.textContent)).toContain('As at end of 2020');
  });

  it('Scrubber_WhenTheAddressYearIsNotAYear_OpensOnTheAsAtYear', () => {
    const surface = openAt('?year=%3Cb%3E');
    expect(surface.querySelector<HTMLInputElement>('input[type=range]')?.value).toBe('2');
  });

  it('Scrubber_WhenTheAddressNamesAYearItCannotShow_DropsItFromTheAddressAndKeepsTheRest', () => {
    // An address the page has not honoured must not keep claiming a year.
    openAt('?other=keep&year=2099#frag');
    expect(window.location.search).toBe('?other=keep');
    expect(window.location.hash).toBe('#frag');
    openAt('?year=abc');
    expect(window.location.search).toBe('');
  });

  it('Scrubber_WhenTheAddressNamesAYearItCanShow_LeavesTheAddressAlone', () => {
    openAt('?year=2019');
    expect(window.location.search).toBe('?year=2019');
  });

  it('Scrubber_WhenOpenedWithAYearInTheAddress_AnnouncesNothingBeforeTheReaderMoves', () => {
    const surface = openAt('?year=2019');
    expect(surface.querySelector('.tl-status')?.textContent).toBe('');
    expect(surface.querySelector('input[type=range]')?.getAttribute('aria-valuetext')).toContain('2019');
  });
});

// Constructed record (makeChartData): 77 years drawn, 1950 to 2026, so 1977 is
// the 28th and 2000 the 51st. The cancelled chart holds 5 a year from 1960 to
// 2020, and is served in two parts, of 39 and 38 years. Every start-date field
// holds 1 a year before 1950, which no chart draws.
describe('v1 timeline - choosing a year', { tags: ['ui'] }, () => {
  const copy = V1_COPY.history.timeline;
  const charts = (surface: Element) => [...surface.querySelectorAll('figure.hx-chart')];
  const VERSION = 'Original start date (licence version)';
  const lines = (fig: Element | undefined): string[] => {
    const box = [...(fig?.querySelectorAll<HTMLElement>('.hx-point') ?? [])].find((b) => !b.hidden);
    return box === undefined ? [] : [...box.children].map((line) => norm(line.textContent));
  };
  const shownMark = (fig: Element | undefined): HTMLElement | undefined =>
    [...(fig?.querySelectorAll<HTMLElement>('.hx-mark') ?? [])].find((m) => !m.hidden);
  const rowButton = (scope: Element | null | undefined, year: string): HTMLButtonElement => {
    const button = [...(scope?.querySelectorAll<HTMLButtonElement>('.hx-data button.row-pick') ?? [])].find((b) => norm(b.textContent) === year);
    if (button === undefined) throw new Error(`no row for ${year} can be chosen`);
    return button;
  };
  const chosenRows = (scope: Element | null | undefined): string[] =>
    [...(scope?.querySelectorAll('.hx-data tr.chosen') ?? [])].map((tr) => norm(tr.querySelector('td')?.textContent));
  const pointAt = (fig: Element | undefined, clientX: number, type = 'mousemove'): void => {
    const svg = fig?.querySelector('svg');
    if (svg === null || svg === undefined) throw new Error('the chart has no drawing');
    svg.getBoundingClientRect = () => ({ left: 100, width: 770, top: 0, height: 220, right: 870, bottom: 220, x: 100, y: 0, toJSON: () => ({}) });
    svg.dispatchEvent(new MouseEvent(type, { clientX, bubbles: true }));
  };

  afterEach(() => {
    window.history.replaceState(null, '', window.location.pathname);
  });

  it('NotableYear_ItsLinkToTheNoteOnDatesBefore1977_LeadsToThatNoteAndNotToTheFoldAroundIt', () => {
    const surface = serveStatic(makeChartData());
    const href = charts(surface)[0]?.querySelector('.hx-notable li a')?.getAttribute('href');
    expect(href).toBe('#reading-this-timeline-pre-1977');
    const note = surface.querySelector('#reading-this-timeline-pre-1977');
    expect(note?.tagName).toBe('LI');
    expect(norm(note?.textContent)).toContain('dates before 1977 are unreliable.');
  });

  it('NoteLink_WhenFollowed_OpensTheFoldItsNoteIsIn', () => {
    const surface = serveEnhanced(makeChartData());
    const fold = surface.querySelector<HTMLDetailsElement>('#reading-this-timeline');
    expect(fold?.open).toBe(false);
    charts(surface)[0]?.querySelector<HTMLAnchorElement>('.hx-notable li a')?.click();
    expect(fold?.open).toBe(true);
  });

  it('TimelinePage_OpenedAtTheAddressOfANote_OpensTheFoldThatNoteIsIn', () => {
    window.history.replaceState(null, '', '#reading-this-timeline-pre-1977');
    const surface = serveEnhanced(makeChartData());
    expect(surface.querySelector<HTMLDetailsElement>('#reading-this-timeline')?.open).toBe(true);
  });

  it('TimelinePage_OpenedAtAnAddressThatNamesNoNote_LeavesTheFoldShut', () => {
    window.history.replaceState(null, '', '#no-such-note');
    const surface = serveEnhanced(makeChartData());
    expect(surface.querySelector<HTMLDetailsElement>('#reading-this-timeline')?.open).toBe(false);
  });

  it('TotalsChart_ForTheFirstAMiddleAndTheLastYear_MarksTheChosenYearByItsPlaceAcrossTheChartAndNotOnItsBar', () => {
    const data = makeData();
    // Three years: each is a third of the chart, however tall its own bar is.
    for (const [index, left] of [[0, 0], [1, 100 / 3], [2, 200 / 3]] as const) {
      const host = readoutHost(data, index);
      const marks = [...host.querySelectorAll<HTMLElement>('.tl-trend-mark')];
      expect(marks, `year ${index}`).toHaveLength(1);
      expect(marks[0].parentElement?.className, `year ${index}`).toBe('tl-trend-bars');
      expect(Number.parseFloat(marks[0].style.left), `year ${index}`).toBeCloseTo(left, 2);
      expect(Number.parseFloat(marks[0].style.width), `year ${index}`).toBeCloseTo(100 / 3, 2);
      expect(marks[0].style.height, `year ${index}`).toBe('');
    }
  });

  it('TotalsChart_WhenAYearIsTapped_ChoosesThatYearAsTheSliderWould', () => {
    const surface = serveEnhanced(makeData());
    const bars = surface.querySelector<HTMLElement>('#tl-readout .tl-trend-bars');
    if (bars === null) throw new Error('the totals chart is not drawn');
    bars.getBoundingClientRect = () => ({ left: 0, width: 300, top: 0, height: 96, right: 300, bottom: 96, x: 0, y: 0, toJSON: () => ({}) });
    // 300 wide, three years: 50 across is in the first.
    bars.dispatchEvent(new MouseEvent('click', { clientX: 50, bubbles: true }));
    expect(surface.querySelector<HTMLInputElement>('input[type=range]')?.value).toBe('0');
    expect(norm(surface.querySelector('#tl-readout')?.textContent)).toContain('As at end of 2018');
  });

  it('TotalsChart_WhenTappedAtTheEdgesOfAYear_ChoosesTheYearThatPartOfTheChartBelongsTo', () => {
    const surface = serveEnhanced(makeData());
    const slider = surface.querySelector<HTMLInputElement>('input[type=range]');
    // 300 wide, three years of 100 each: 2018, 2019, 2020.
    for (const [clientX, index] of [[0, '0'], [99, '0'], [100, '1'], [150, '1'], [199, '1'], [200, '2'], [299, '2'], [300, '2'], [50, '0']] as const) {
      // Found afresh each time: the chart is drawn again for each year shown.
      const bars = surface.querySelector<HTMLElement>('#tl-readout .tl-trend-bars');
      if (bars === null) throw new Error('the totals chart is not drawn');
      bars.getBoundingClientRect = () => ({ left: 0, width: 300, top: 0, height: 96, right: 300, bottom: 96, x: 0, y: 0, toJSON: () => ({}) });
      bars.dispatchEvent(new MouseEvent('click', { clientX, bubbles: true }));
      expect(slider?.value, `a tap ${clientX} across`).toBe(index);
    }
  });

  it('ComparisonTable_WhenARowIsTappedOnAFigure_ReadsThatYearOutOnItsChart', () => {
    const fig = charts(serveEnhanced(makeChartData()))[1];
    rowButton(fig, '1977').closest('tr')?.querySelector<HTMLElement>('td.n')?.click();
    expect(lines(fig)[0]).toBe('1977');
    expect(chosenRows(fig)).toEqual(['1977']);
  });

  it('ChartTable_WhenAFigureIsDoubleClickedAsIfToCopyIt_LeavesItsYearChosen', () => {
    const fig = charts(serveEnhanced(makeChartData()))[2];
    const cell = rowButton(fig, '1977').closest('tr')?.querySelector<HTMLElement>('td.n');
    // A double click is two clicks, the second counted as such.
    cell?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    cell?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
    expect(chosenRows(fig)).toEqual(['1977']);
    expect(lines(fig)[0]).toBe('1977');
  });

  it('ReservationsChart_WhenARowIsDoubleClicked_LeavesItsYearChosen', () => {
    const fig = charts(serveEnhanced(makeChartData()))[3];
    const cell = fig?.querySelector<HTMLElement>('.tl-rows li[data-year="2020"] .tl-row-n');
    cell?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    cell?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
    expect(chosenRows(fig)).toEqual(['2020']);
  });

  it('TotalsTable_WhenTheYearShownIsChosenAgain_StaysOnItAndSaysItIsTheCurrentYearNotAToggle', () => {
    const surface = serveEnhanced(makeData());
    const totals = surface.querySelector('#timeline-scrubber');
    // The slider always shows a year, so a row here cannot be let go.
    expect(totals?.querySelectorAll('button.row-pick[aria-pressed]')).toHaveLength(0);
    rowButton(totals, '2019').click();
    rowButton(totals, '2019').click();
    expect(chosenRows(totals)).toEqual(['2019']);
    expect([...(totals?.querySelectorAll('button.row-pick[aria-current="true"]') ?? [])].map((b) => norm(b.textContent))).toEqual(['2019']);
  });

  it('ChartTable_WhenAYearIsChosenAndLetGo_SaysSoOnItsButtonAsPressedAndNotPressed', () => {
    const fig = charts(serveEnhanced(makeChartData()))[2];
    expect(rowButton(fig, '1977').getAttribute('aria-pressed')).toBe('false');
    rowButton(fig, '1977').click();
    expect(rowButton(fig, '1977').getAttribute('aria-pressed')).toBe('true');
    rowButton(fig, '1977').click();
    expect(rowButton(fig, '1977').getAttribute('aria-pressed')).toBe('false');
  });

  describe('with the browser scrolling watched', () => {
    const original = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
    const scrolled: string[] = [];
    afterEach(() => {
      scrolled.length = 0;
      if (original === undefined) Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
      else Object.defineProperty(Element.prototype, 'scrollIntoView', original);
    });
    const watch = (): void => {
      Object.defineProperty(Element.prototype, 'scrollIntoView', {
        configurable: true,
        value(this: Element) { scrolled.push(this.id); },
      });
    };

    it('TimelinePage_OpenedAtTheAddressOfANoteInAShutFold_BringsTheNoteIntoViewOnce', () => {
      watch();
      window.history.replaceState(null, '', '#reading-this-timeline-pre-1977');
      serveEnhanced(makeChartData());
      expect(scrolled).toEqual(['reading-this-timeline-pre-1977']);
    });

    it('TimelinePage_OpenedAtTheAddressOfSomethingInNoFold_LeavesTheScrollingToTheBrowser', () => {
      watch();
      window.history.replaceState(null, '', '#timeline-scrubber');
      const surface = serveEnhanced(makeChartData());
      expect(surface.querySelector('#timeline-scrubber')).not.toBeNull();
      expect(scrolled).toEqual([]);
    });

    it('TimelinePage_WhenTheAddressChangesToANoteAfterLoading_OpensTheFoldAndBringsTheNoteIntoView', () => {
      watch();
      const surface = serveEnhanced(makeChartData());
      const fold = surface.querySelector<HTMLDetailsElement>('#reading-this-timeline');
      expect(fold?.open).toBe(false);
      // As the back button or a typed address would.
      window.history.replaceState(null, '', '#reading-this-timeline-pre-1977');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      expect(fold?.open).toBe(true);
      expect(scrolled).toEqual(['reading-this-timeline-pre-1977']);
    });
  });

  it('TimelinePage_OpenedAtTheAddressOfSomethingOutsideIt_LeavesThatFoldAlone', () => {
    const outside = document.createElement('details');
    outside.innerHTML = '<summary>Elsewhere</summary><p id="elsewhere-note">Not this page\'s.</p>';
    document.body.appendChild(outside);
    try {
      window.history.replaceState(null, '', '#elsewhere-note');
      serveEnhanced(makeChartData());
      expect(outside.open).toBe(false);
    } finally {
      outside.remove();
    }
  });

  it('CancelledChart_WhenAYearIsTapped_ReadsOutThatYearAndMarksItWithinItsOwnPart', () => {
    const fig = charts(serveEnhanced(makeChartData()))[2];
    const tap = (year: string): HTMLElement => {
      const bar = fig?.querySelector<HTMLElement>(`.hx-bar[data-year="${year}"]`);
      if (bar === null || bar === undefined) throw new Error(`no bar for ${year}`);
      bar.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      return bar;
    };
    const first = tap('1977');
    expect(lines(fig)).toEqual(['1977', 'dated events: 5']);
    expect(shownMark(fig)?.parentElement).toBe(first.parentElement);
    expect(Number.parseFloat(shownMark(fig)?.style.left ?? '')).toBeCloseTo((27 / 39) * 100, 2);
    expect(Number.parseFloat(shownMark(fig)?.style.width ?? '')).toBeCloseTo(100 / 39, 2);
    // 2000 is the 12th year of the second part, not the 51st of one row.
    const second = tap('2000');
    expect(second.parentElement).not.toBe(first.parentElement);
    expect(lines(fig)).toEqual(['2000', 'dated events: 5']);
    expect(shownMark(fig)?.parentElement).toBe(second.parentElement);
    expect(Number.parseFloat(shownMark(fig)?.style.left ?? '')).toBeCloseTo((11 / 38) * 100, 2);
  });

  it('CancelledChart_WhenAYearWithNothingRecordedIsTapped_SaysNoDatesRatherThanACountOfNought', () => {
    const fig = charts(serveEnhanced(makeChartData()))[2];
    fig?.querySelector<HTMLElement>('.hx-bar[data-year="1955"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(lines(fig)).toEqual(['1955', `dated events: ${copy.pointNone}`]);
  });

  it('Chart_WhenAYearIsTapped_MarksThatYearsRowInItsTable', () => {
    const [starts, , cancelled] = charts(serveEnhanced(makeChartData()));
    pointAt(starts, 100 + 275, 'click');
    expect(chosenRows(starts)).toEqual(['1977']);
    cancelled?.querySelector<HTMLElement>('.hx-bar[data-year="2000"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(chosenRows(cancelled)).toEqual(['2000']);
    // One chart's choice is its own.
    expect(chosenRows(starts)).toEqual(['1977']);
  });

  it('ChartTable_WhenAYearsRowIsChosen_MarksThatYearOnTheChartAndReadsItOut', () => {
    const fig = charts(serveEnhanced(makeChartData()))[0];
    const button = rowButton(fig, '1977');
    button.click();
    expect(lines(fig)).toEqual(['1977', `${VERSION}: 1,000`, 'Licence issued: 1,000', 'Original start date (licence): 1,000']);
    expect(Number.parseFloat(shownMark(fig)?.style.left ?? '')).toBeCloseTo((27 / 77) * 100, 2);
    expect(chosenRows(fig)).toEqual(['1977']);
    expect(button.getAttribute('aria-pressed')).toBe('true');
  });

  it('ChartTable_WhenARowIsChosenForAYearTheChartDoesNotDraw_ReadsItOutAndMarksNoColumn', () => {
    const fig = charts(serveEnhanced(makeChartData()))[0];
    rowButton(fig, '1945').click();
    expect(lines(fig)).toEqual(['1945', `${VERSION}: 1`, 'Licence issued: 1', 'Original start date (licence): 1']);
    expect(shownMark(fig)).toBeUndefined();
    expect(chosenRows(fig)).toEqual(['1945']);
  });

  it('Chart_AfterAYearIsChosen_ReturnsToItWhenThePointerLeavesAndClearsItWhenChosenAgain', () => {
    const fig = charts(serveEnhanced(makeChartData()))[0];
    rowButton(fig, '1977').click();
    pointAt(fig, 100 + 705);
    expect(lines(fig)[0]).toBe('2020');
    // Passing over another year is a look, not a choice.
    expect(chosenRows(fig)).toEqual(['1977']);
    pointAt(fig, 0, 'mouseleave');
    expect(lines(fig)[0]).toBe('1977');
    rowButton(fig, '1977').click();
    expect(lines(fig)).toEqual([]);
    expect(shownMark(fig)).toBeUndefined();
    expect(chosenRows(fig)).toEqual([]);
    expect(rowButton(fig, '1977').getAttribute('aria-pressed')).toBe('false');
  });

  it('TotalsTable_WhenAYearsRowIsChosen_MovesTheSliderAndTheFiguresToThatYear', () => {
    const surface = serveEnhanced(makeData());
    const totals = surface.querySelector('#timeline-scrubber');
    rowButton(totals, '2018').click();
    expect(surface.querySelector<HTMLInputElement>('input[type=range]')?.value).toBe('0');
    expect(norm(surface.querySelector('#tl-readout')?.textContent)).toContain('As at end of 2018');
    expect(chosenRows(totals)).toEqual(['2018']);
  });

  it('TotalsTable_AsTheSliderMoves_MarksTheRowOfTheYearShown', () => {
    const surface = serveEnhanced(makeData());
    const totals = surface.querySelector('#timeline-scrubber');
    expect(chosenRows(totals)).toEqual(['2020']);
    const input = surface.querySelector<HTMLInputElement>('input[type=range]');
    if (input === null) throw new Error('no slider');
    input.value = '1';
    input.dispatchEvent(new Event('input'));
    expect(chosenRows(totals)).toEqual(['2019']);
  });

  it('ChartTable_WhenARowIsTappedAnywhereAlongIt_ChoosesThatYearOnceAsItsButtonWould', () => {
    const fig = charts(serveEnhanced(makeChartData()))[2];
    const row = rowButton(fig, '1977').closest('tr');
    // The count, not the year: the whole row answers, or a tap beside the year
    // lights the row up and does nothing.
    row?.querySelector<HTMLElement>('td.n')?.click();
    expect(lines(fig)).toEqual(['1977', 'dated events: 5']);
    expect(chosenRows(fig)).toEqual(['1977']);
    // The button is inside the row: one press is one choice, not two.
    rowButton(fig, '1980').click();
    expect(chosenRows(fig)).toEqual(['1980']);
    expect(lines(fig)[0]).toBe('1980');
  });

  it('TotalsTable_WhenARowIsTappedOnAFigure_MovesTheSliderToThatYear', () => {
    const surface = serveEnhanced(makeData());
    const totals = surface.querySelector('#timeline-scrubber');
    rowButton(totals, '2019').closest('tr')?.querySelector<HTMLElement>('td.n')?.click();
    expect(surface.querySelector<HTMLInputElement>('input[type=range]')?.value).toBe('1');
    expect(chosenRows(totals)).toEqual(['2019']);
  });

  // The reservations chart is rows, one a year: 2016 to 2026 at 10 each, then
  // 2028 (4) and 2029 (6) still to come, and one in 2099 stated in words only.
  it('ReservationsChart_WhenAYearIsChosenInItsTable_MarksThatYearsRowOfTheChart', () => {
    const fig = charts(serveEnhanced(makeChartData()))[3];
    const marked = () => [...(fig?.querySelectorAll('.tl-rows li.chosen') ?? [])].map((li) => li.getAttribute('data-year'));
    rowButton(fig, '2028').click();
    expect(marked()).toEqual(['2028']);
    expect(chosenRows(fig)).toEqual(['2028']);
    rowButton(fig, '2028').click();
    expect(marked()).toEqual([]);
    expect(chosenRows(fig)).toEqual([]);
  });

  it('ReservationsChart_WhenAYearsRowOfTheChartIsTapped_MarksItsRowInTheTable', () => {
    const fig = charts(serveEnhanced(makeChartData()))[3];
    fig?.querySelector<HTMLElement>('.tl-rows li[data-year="2020"] .tl-row-n')?.click();
    expect(chosenRows(fig)).toEqual(['2020']);
    expect([...(fig?.querySelectorAll('.tl-rows li.chosen') ?? [])].map((li) => li.getAttribute('data-year'))).toEqual(['2020']);
  });

  it('ReservationsChart_WhenAYearTheChartStatesOnlyInWordsIsChosen_MarksItsTableRowAndNoRowOfTheChart', () => {
    const fig = charts(serveEnhanced(makeChartData()))[3];
    rowButton(fig, '2099').click();
    expect(chosenRows(fig)).toEqual(['2099']);
    expect(fig?.querySelectorAll('.tl-rows li.chosen')).toHaveLength(0);
  });

  it('EveryTable_OnceThePagesScriptHasRun_AnswersATapOnEachOfItsRows', () => {
    const surface = serveEnhanced(makeChartData());
    const tables = [...surface.querySelectorAll('table')];
    // Three chart tables (the starts chart, the comparison, cancellations),
    // the reservations table, and the table of totals.
    expect(tables).toHaveLength(5);
    for (const table of tables) {
      const rows = [...table.querySelectorAll('tbody tr')];
      expect(rows.length, 'a table with no rows proves nothing').toBeGreaterThan(0);
      expect(table.classList.contains('pickable')).toBe(true);
      expect(rows.every((tr) => tr.querySelector('button.row-pick') !== null)).toBe(true);
    }
  });

  it('Tables_OnThePageAsServed_OfferNoRowToChooseBecauseNothingWouldAnswer', () => {
    const surface = serveStatic(makeChartData());
    expect(surface.querySelectorAll('button.row-pick')).toHaveLength(0);
    expect(surface.querySelectorAll('.hx-data tr.chosen')).toHaveLength(0);
  });

  it('TableRows_OnceThePagesScriptHasRun_AreButtonsNamedForWhatChoosingThemDoes', () => {
    const surface = serveEnhanced(makeChartData());
    const chartRow = rowButton(charts(surface)[2], '1977');
    expect(chartRow.getAttribute('type')).toBe('button');
    expect(chartRow.getAttribute('aria-label')).toBe('Show 1977 on the chart');
    expect(rowButton(surface.querySelector('#timeline-scrubber'), '1977').getAttribute('aria-label')).toBe('Show the totals up to the end of 1977');
  });
});

describe('v1 timeline — component contract', { tags: ['unit'] }, () => {
  it('Timeline_AsAComponent_MarksItsRootForTheEnhanceWalk', () => {
    expect(renderStatic(makeData() as never).getAttribute('data-component')).toBe(COMPONENT);
  });

  it('Timeline_RenderedTwiceFromOneManifest_IsIdenticalMarkup', () => {
    // Determinism: no clock, environment value or random source enters the
    // render, so the build-time HTML is reproducible.
    expect(renderStatic(makeData() as never).outerHTML).toBe(renderStatic(makeData() as never).outerHTML);
  });
});
