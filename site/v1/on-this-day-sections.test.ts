// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import {
  COMPONENT,
  renderStatic,
  renderOnThisDay,
  enhance,
  enhanceToday,
  renderedEntriesOnDay,
  parseOnThisDay,
  dayHeading,
  dayAnchor,
  todayMonthDay,
} from './on-this-day-sections.js';
import { V1_COPY } from './copy.js';
import { serialise } from './el.js';
import { expectPinnedMarkup } from '../../src/testing/pinned-markup.ts';

// The v1 on-this-day calendar (issues #932, #965): the event-time calendar of
// dated licensing callouts, stamped into the served HTML at build time, with
// the viewer's "today" signpost layered on top. Event time leads; each entry's
// assertion-time provenance rides one affordance beneath.
//
// The bar these tests hold the surface to is the no-JS baseline: with no script
// the served page must carry the dated entries themselves. Test names follow
// Subject_Scenario_Outcome and cover the non-happy paths: an empty calendar, a
// wrong-shaped manifest, entries with no caveats, a dataset index with no row,
// and a day with no held entry.

const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();

function makeData(overrides = {}) {
  return {
    schemaVersion: 1,
    asAt: '2024-06-23',
    datasets: [
      { key: 'ofcom-2024-06-23', vintage: '2024-06-23', title: 'Amateur register — 23 June 2024' },
      { key: 'wdtk-498906', vintage: '2018-10', title: 'FOI 498906 — reciprocal licences' },
    ],
    caveats: [
      { id: 'earliest-surviving', label: 'earliest surviving date, not “the true original”', gloss: 'A version-scoped start date is the earliest start surviving in the asserting vintage.' },
      { id: 'availability-trap', label: 'absence of evidence is non-observation', gloss: 'A day with no entry means the held sources attest nothing for it.' },
    ],
    entries: [
      { monthDay: '10-18', year: '2018', day: '2018-10-18', series: 'M7', event: 'first-start', callsigns: ['M7ABC', 'M7XYZ'], kindLabels: ['Original start date (licence version)'], datasetIdxs: [0], caveatIds: ['earliest-surviving', 'availability-trap'], seriesIntroduced: '2018-10', predatesSeriesIntroduction: false },
      { monthDay: '04-16', year: '1991', day: '1991-04-16', series: 'M0', event: 'first-start', callsigns: ['M0ZZZ'], kindLabels: ['Original start date (licence)'], datasetIdxs: [1], caveatIds: ['earliest-surviving'], seriesIntroduced: '2018-10', predatesSeriesIntroduction: true },
    ],
    count: 2,
    days: 2,
    ...overrides,
  };
}

/** The page as SERVED: the static render alone, with no enhancement run over it. */
function serveStatic(data: ReturnType<typeof makeData>): HTMLElement {
  const root = document.createElement('div');
  root.id = 'history-host';
  document.body.replaceChildren(root);
  renderOnThisDay(root, data as never);
  const surface = root.querySelector<HTMLElement>('[data-component]');
  if (surface === null) throw new Error('the static render emitted no component root');
  return surface;
}

describe('v1 on-this-day — pure helpers', { tags: ['unit'] }, () => {
  it('DayHeading_FromAMonthDay_ReadsAsAHumanDate', () => {
    expect(dayHeading('01-15')).toBe('15 January');
    expect(dayHeading('10-18')).toBe('18 October');
  });

  it('DayAnchor_FromAMonthDay_IsTheStableCalendarAnchor', () => {
    expect(dayAnchor('10-18')).toBe('d-10-18');
  });

  it('TodayMonthDay_FromADate_IsZeroPaddedLocalMonthDay', () => {
    expect(todayMonthDay(new Date(2024, 0, 5))).toBe('01-05');
  });

  it('ParseOnThisDay_WhenTheManifestIsTheWrongShape_ReturnsNull', () => {
    expect(parseOnThisDay(null)).toBeNull();
    expect(parseOnThisDay(42)).toBeNull();
    expect(parseOnThisDay({ entries: 'nope' })).toBeNull();
  });

  it('ParseOnThisDay_WhenTheManifestIsWellShaped_ReturnsIt', () => {
    const data = makeData();
    expect(parseOnThisDay(data)).not.toBeNull();
  });
});

describe('v1 on-this-day — the no-JS baseline', { tags: ['ui'] }, () => {
  it('OnThisDayCalendar_WhenScriptDoesNotRun_DatedEntriesAreStillPresent', () => {
    // The gate: the page AS SERVED, with no enhancement run over it, carries the
    // dated entries themselves — not a shell and not a promise.
    const surface = serveStatic(makeData());
    expect(surface.querySelectorAll('.evt')).toHaveLength(2);
    const text = norm(surface.textContent);
    expect(text).toContain('M7ABC');
    expect(text).toContain('18 October');
    expect(text).toContain('16 April');
  });

  it('OnThisDayCalendar_WhenScriptDoesNotRun_MakesNoPromiseThatEntriesAwaitTheScript', () => {
    const text = norm(serveStatic(makeData()).textContent);
    expect(text).toContain('in this page as served');
    expect(text).not.toContain('renders when the page’s script runs');
  });

  it('OnThisDayCalendar_WhenScriptDoesNotRun_LeavesTheTodaySlotEmptyRatherThanGuessingTheReadersDay', () => {
    // "Today" is the READER's day, so the build must not bake one in.
    const slot = serveStatic(makeData()).querySelector('#today-slot');
    expect(slot).not.toBeNull();
    expect(norm(slot?.textContent)).toBe('');
  });

  it('OnThisDayEntry_WithDatesAfterTheEarliest_NamesTheNextTwoAndLinksThem', () => {
    const [entry] = makeData().entries;
    const root = serveStatic(makeData({ entries: [{ ...entry, next: [{ day: '2018-10-19', callsigns: ['M7AAB', 'M7AAC', 'M7AAD'] }, { day: '2018-11-02', callsigns: ['M7TEE'] }] }] }));
    const next = root.querySelector('.otd-next');
    expect(norm(next?.textContent)).toBe('Next: M7AAB and 2 more, 19 October 2018; M7TEE, 2 November 2018');
    expect([...(next?.querySelectorAll('a') ?? [])].map((a) => a.getAttribute('href'))).toEqual(['callsign.html?c=M7AAB', 'callsign.html?c=M7TEE']);
  });

  it('OnThisDayEntry_WithNoDateAfterTheEarliest_SaysNothingOfOne', () => {
    expect(serveStatic(makeData()).querySelector('.otd-next')).toBeNull();
  });

  it('OnThisDayEntry_StartingBeforeItsSeriesOpened_SaysHowManyOthersDo', () => {
    const [entry] = makeData().entries;
    const early = { ...entry, year: '1991', day: '1991-07-26', series: 'M9', callsigns: ['M9ABC'], seriesIntroduced: '2025-10', predatesSeriesIntroduction: true };
    const carried = (fromBeforeItOpened: unknown): string => norm(serveStatic(makeData({ entries: [{ ...early, fromBeforeItOpened }] })).querySelector('.hx-carried')?.textContent);
    expect(carried({ count: 1430, dated: 1802 })).toMatch(/ 1,430 of the 1,802 M9 callsigns with a start date have one from before then\.$/);
    // To the chart of them.
    const [chart] = [...document.querySelectorAll('.hx-carried a')];
    expect([chart.textContent, chart.getAttribute('href')]).toEqual(['1,430 of the 1,802', 'timeline.html#starts-M9']);
    // It is the only one.
    expect(carried({ count: 1, dated: 1802 })).toMatch(/ No other M9 callsign has a start date from before then\.$/);
  });

  it('OnThisDayCalendar_AsServed_IsByteForByteItsPinnedMarkup', () => {
    expectPinnedMarkup('on-this-day-served', serveStatic(makeData()).outerHTML);
  });

  it('OnThisDayCalendar_AsServedWithNoEntries_IsByteForByteItsPinnedMarkup', () => {
    expectPinnedMarkup('on-this-day-served-empty', serveStatic(makeData({ entries: [], count: 0, days: 0 })).outerHTML);
  });

  it('TodaySignpost_OnADayWithEntriesAndOnADayWithout_IsByteForByteItsPinnedMarkup', () => {
    const withEntries = serveStatic(makeData());
    enhanceToday(withEntries, new Date(2024, 9, 18));
    expectPinnedMarkup('on-this-day-today-with-entries', withEntries.querySelector('#today-slot')?.outerHTML ?? '');
    const without = serveStatic(makeData());
    enhanceToday(without, new Date(2024, 6, 1));
    expectPinnedMarkup('on-this-day-today-without-entries', without.querySelector('#today-slot')?.outerHTML ?? '');
  });
});

describe('v1 on-this-day — calendar render', { tags: ['unit'] }, () => {
  it('Calendar_WhenEntriesFold_GroupsByCalendarDayWithStableAnchors', () => {
    const surface = serveStatic(makeData());
    // Two months, each with a dated rail row carrying its stable day anchor.
    expect(surface.querySelector('#d-10-18')).not.toBeNull();
    expect(surface.querySelector('#d-04-16')).not.toBeNull();
    // April sorts before October in the calendar.
    const months = [...surface.querySelectorAll('.otd-month')].map(m => norm(m.textContent));
    expect(months).toEqual(['April', 'October']);
  });

  it('Entry_ForADatedEvent_LeadsWithEventTimeAndFoldsItsAssertionProvenanceBeneath', () => {
    const oct = serveStatic(makeData()).querySelector('#d-10-18')?.closest('.tl');
    expect(oct).not.toBeNull();
    const text = norm(oct?.textContent);
    expect(text).toContain('earliest M7 start in these lists');
    expect(text).toContain('M7ABC');
    expect(text).toContain('2 callsigns share the date');
    // The assertion-time fold names the publication and its vintage.
    const fold = oct?.querySelector('.evt-assert');
    expect(fold).not.toBeNull();
    expect(norm(fold?.textContent)).toContain('Amateur register — 23 June 2024');
    expect(norm(fold?.textContent)).toContain('vintage');
  });

  it('Entry_WhenTheStartPredatesTheSeries_NamesCarriedLicenceHistoryNotIssuance', () => {
    const carried = serveStatic(makeData()).querySelector('#d-04-16')?.closest('.tl')?.querySelector('.hx-carried');
    expect(carried).not.toBeNull();
    expect(norm(carried?.textContent)).toContain('carried licence history');
    expect(norm(carried?.textContent)).toContain('October 2018');
  });

  it('Caveats_ForAnEntry_LinkToTheFoldedExplainerAndCarryTheirGlossAsATitle', () => {
    const surface = serveStatic(makeData());
    expect(surface.querySelector('#reading-these-dates')).not.toBeNull();
    const caveatLink = surface.querySelector('.hx-caveats a');
    // Each link leads to its own note inside the fold, and that note is there.
    const href = caveatLink?.getAttribute('href') ?? '';
    expect(href).toMatch(/^#reading-these-dates-[a-z0-9-]+$/);
    expect(surface.querySelector(href)?.tagName).toBe('LI');
    expect((caveatLink?.getAttribute('title') ?? '').length).toBeGreaterThan(0);
    expect(surface.querySelector('#reading-these-dates-earliest-surviving')).not.toBeNull();
  });

  it('CaveatLink_WhenFollowedOnThePageWithItsScriptRun_OpensTheFoldItsNoteIsIn', () => {
    const surface = serveStatic(makeData());
    enhance(surface);
    const fold = surface.querySelector<HTMLDetailsElement>('#reading-these-dates');
    expect(fold?.open).toBe(false);
    surface.querySelector<HTMLAnchorElement>('.hx-caveats a')?.click();
    expect(fold?.open).toBe(true);
  });

  it('Caveats_ForAnEntry_LeadWithTheRegistryLabelNotAHardcodedString', () => {
    const caveats = serveStatic(makeData()).querySelector('.hx-caveats');
    expect(norm(caveats?.textContent)).toContain(V1_COPY.history.timeline.readoutCaveats.trim());
  });

  it('Entry_WhenItCarriesNoCaveats_RendersTheEntryWithNoCaveatLineAtAll', () => {
    // Unhappy path: an entry the fold qualifies with nothing must not render an
    // empty "Caveats:" lead.
    const data = makeData({
      entries: [{ monthDay: '02-01', year: '2020', day: '2020-02-01', series: 'M7', event: 'first-start', callsigns: ['M7QQQ'], kindLabels: [], datasetIdxs: [0], caveatIds: [], seriesIntroduced: '', predatesSeriesIntroduction: false }],
      count: 1, days: 1, caveats: [],
    });
    const surface = serveStatic(data);
    expect(surface.querySelectorAll('.evt')).toHaveLength(1);
    expect(surface.querySelector('.hx-caveats')).toBeNull();
  });

  it('Explainer_Always_SaysADateCanPredateASeriesAndCitesOfcomsLetter', () => {
    const text = norm(serveStatic(makeData()).querySelector('#reading-these-dates')?.textContent);
    expect(text).toContain('letter of 22 December 2017');
    expect(text).toContain('October 2018');
    expect(text).toContain('October 2025');
  });

  it('Explainer_Always_SaysWhyVisitorAndSpecialEventCallsignsAreNotOnTheCalendar', () => {
    const text = norm(serveStatic(makeData()).querySelector('#reading-these-dates')?.textContent);
    expect(text).toContain('A visitor’s M/… form has no series that we can read from it.');
    expect(text).toContain('Special event callsigns (GB…) have no licence start or cancellation date in these files.');
    expect(text).toContain('Neither has a place on this calendar');
  });

  it('Explainer_Always_CarriesTheFullWorkingSubstanceAndLinksOffTheSiteOnlyToOfcomsLetter', () => {
    // The v0 explainer linked out to the committed reports; those are not a v1
    // surface, so the substance is carried inline (issue #921 self-containment).
    // The letter is the source of what the explainer says, so it is linked.
    const explainer = serveStatic(makeData()).querySelector('#reading-these-dates');
    const text = norm(explainer?.textContent);
    expect(text).toContain('the project’s reports');
    const away = [...(explainer?.querySelectorAll('a[href^="http"]') ?? [])];
    expect(away.map((a) => a.textContent)).toEqual(['letter of 22 December 2017']);
    expect(away[0]?.getAttribute('href')).toMatch(/foi-re-issue-amateur-radio-call-signs\.pdf$/);
  });

  it('Calendar_WhenNoEntriesFold_RendersAnHonestEmptyStateNotAFabricatedDay', () => {
    const surface = serveStatic(makeData({ entries: [], count: 0, days: 0, caveats: [] }));
    expect(surface.querySelector('.otd-calendar')).toBeNull();
    expect(norm(surface.textContent)).toContain('No entries');
  });

  it('Entry_WhenADatasetIndexHasNoRow_DegradesToNoFoldRatherThanThrowing', () => {
    // A missing manifest row must render honestly (no fold), never crash.
    const data = makeData({
      entries: [{ monthDay: '02-01', year: '2020', day: '2020-02-01', series: 'M7', event: 'first-cancellation', callsigns: ['M7QQQ'], kindLabels: ['licence cancelled'], datasetIdxs: [99], caveatIds: [], seriesIntroduced: '', predatesSeriesIntroduction: false }],
      count: 1, days: 1,
    });
    const row = serveStatic(data).querySelector('#d-02-01')?.closest('.tl');
    expect(row).not.toBeNull();
    expect(row?.querySelector('.evt-assert')).toBeNull();
    expect(norm(row?.textContent)).toContain('earliest M7 cancellation in these lists');
  });
});

describe('v1 on-this-day - callsigns lead to their own record', { tags: ['ui'] }, () => {
  it('OnThisDayEntry_ForEveryCallsignItNames_LinksToThatCallsignsLookupPage', () => {
    const surface = serveStatic(makeData());
    const links = [...surface.querySelectorAll<HTMLAnchorElement>('.evt .dsc a.cs')].map((a) => [a.textContent, a.getAttribute('href')]);
    // In calendar order: 16 April before 18 October.
    expect(links).toEqual([
      ['M0ZZZ', 'callsign.html?c=M0ZZZ'],
      ['M7ABC', 'callsign.html?c=M7ABC'],
      ['M7XYZ', 'callsign.html?c=M7XYZ'],
    ]);
  });

  it('OnThisDayEntry_WhenACallsignCarriesCharactersAnAddressReserves_EncodesThemInTheLinkAndShowsThemAsText', () => {
    // Unhappy path: a manifest value is untrusted input. A slash or an
    // ampersand must not reshape the address, and markup must stay text.
    const surface = serveStatic(makeData({
      entries: [{ monthDay: '02-01', year: '2020', day: '2020-02-01', series: 'M', event: 'first-start', callsigns: ['M/KQ4U&x=<b>'], kindLabels: [], datasetIdxs: [0], caveatIds: [], seriesIntroduced: '', predatesSeriesIntroduction: false }],
    }));
    const a = surface.querySelector<HTMLAnchorElement>('.evt .dsc a.cs');
    expect(a?.getAttribute('href')).toBe('callsign.html?c=M%2FKQ4U%26x%3D%3Cb%3E');
    expect(a?.textContent).toBe('M/KQ4U&x=<b>');
    expect(surface.querySelector('.evt b')).toBeNull();
  });
});

describe('v1 on-this-day — today signpost', { tags: ['ui'] }, () => {
  it('Today_WhenTheHeldRecordCarriesEntries_SurfacesACalloutLinkingToTheDay', () => {
    const surface = serveStatic(makeData());
    const decided = enhanceToday(surface, new Date(2024, 9, 18)); // 18 October
    expect(decided).toEqual({ monthDay: '10-18', found: true, entries: 1 });
    const slot = surface.querySelector('#today-slot');
    expect(norm(slot?.textContent)).toContain('Today is 18 October');
    expect(slot?.querySelector('a')?.getAttribute('href')).toBe('#d-10-18');
  });

  it('Today_WhenNoEntryFallsOnIt_SaysNoSeriesHasItsEarliestDateThereAndNotThatNothingHappened', () => {
    const surface = serveStatic(makeData());
    const decided = enhanceToday(surface, new Date(2024, 6, 1)); // 1 July — no entry
    expect(decided).toEqual({ monthDay: '07-01', found: false, entries: 0 });
    const slot = surface.querySelector('#today-slot');
    expect(norm(slot?.textContent)).toContain('No series has its earliest start or cancellation on 1 July.');
    expect(norm(slot?.textContent)).not.toMatch(/nothing happened/i);
  });

  it('Today_ForItsCount_ReadsTheRenderedCalendarNotASecondCopyOfTheData', () => {
    // The property the design rests on: the signpost counts the entries
    // STANDING ON THE PAGE, so it cannot state a figure the served page does
    // not show. Removing an entry from the DOM moves the count with it.
    const surface = serveStatic(makeData({
      entries: [
        { monthDay: '10-18', year: '2018', day: '2018-10-18', series: 'M7', event: 'first-start', callsigns: ['M7ABC'], kindLabels: [], datasetIdxs: [0], caveatIds: [], seriesIntroduced: '', predatesSeriesIntroduction: false },
        { monthDay: '10-18', year: '2019', day: '2019-10-18', series: 'M0', event: 'first-start', callsigns: ['M0ABC'], kindLabels: [], datasetIdxs: [0], caveatIds: [], seriesIntroduced: '', predatesSeriesIntroduction: false },
      ],
      count: 2, days: 1,
    }));
    expect(renderedEntriesOnDay(surface, '10-18')).toBe(2);
    surface.querySelector('.evt')?.remove();
    expect(renderedEntriesOnDay(surface, '10-18')).toBe(1);
    expect(enhanceToday(surface, new Date(2024, 9, 18))?.entries).toBe(1);
  });

  it('Enhance_OverTheServedCalendar_AddsTheSignpostWithoutDisturbingTheEntries', () => {
    // Enhancement is additive: the signpost appears and every entry reads
    // exactly as it was served (no re-render, no re-worded claim). The months
    // may be reordered to start from the reader's own, and which month that is
    // depends on the day the test runs, so the entries are compared as a set.
    const surface = serveStatic(makeData());
    const calendar = surface.querySelector('.otd-calendar');
    const entries = [...surface.querySelectorAll('.evt')];
    const textBefore = entries.map((e) => norm(e.textContent)).sort();
    enhance(surface);
    expect(surface.querySelector('.otd-today-note')).not.toBeNull();
    expect(surface.querySelector('.otd-calendar')).toBe(calendar);
    // The very same elements, not copies of them.
    expect(new Set(surface.querySelectorAll('.evt'))).toEqual(new Set(entries));
    expect([...surface.querySelectorAll('.evt')].map((e) => norm(e.textContent)).sort()).toEqual(textBefore);
  });
});

describe('v1 on-this-day — a calendar read at a glance', { tags: ['unit'] }, () => {
  const entry = (monthDay: string, year: string, series: string, callsigns: string[], extra = {}) => ({
    monthDay, year, day: `${year}-${monthDay}`, series, event: 'first-start', callsigns,
    kindLabels: ['licence issued'], datasetIdxs: [0], caveatIds: ['earliest-surviving'],
    seriesIntroduced: '', predatesSeriesIntroduction: false, ...extra,
  });
  const months = (surface: Element): string[] => [...surface.querySelectorAll('.otd-month')].map((m) => norm(m.textContent));
  const dayOrder = (surface: Element): (string | null)[] => [...surface.querySelectorAll('.tl')].map((t) => t.getAttribute('data-day'));
  // A year with entries in March, July, October and December.
  const yearData = () => makeData({
    entries: [entry('03-03', '1920', 'G3', ['G3ZEX']), entry('07-09', '1964', 'G8', ['G8AAA']), entry('10-18', '2018', 'M7', ['M7ABC']), entry('12-02', '1996', 'M1', ['M1AAA'])],
    count: 4, days: 4,
  });

  it('Entry_Title_SaysTheYearTheSeriesAndWhatHappenedInPlainWords', () => {
    const surface = serveStatic(yearData());
    expect(norm(surface.querySelector('#d-10-18')?.closest('.tl')?.querySelector('.ttl')?.textContent)).toBe('2018 – earliest M7 start in these lists');
    const cancelled = serveStatic(makeData({ entries: [entry('01-01', '1982', 'G1', ['G1LTV'], { event: 'first-cancellation' })], count: 1, days: 1 }));
    expect(norm(cancelled.querySelector('.ttl')?.textContent)).toBe('1982 – earliest G1 cancellation in these lists');
  });

  it('Entry_WhenSeveralCallsignsShareTheDate_SaysHowManyInItsTitle', () => {
    const surface = serveStatic(makeData({ entries: [entry('02-01', '1988', 'G7', ['G7ABB', 'G7ADE', 'G7AEL'])], count: 1, days: 1 }));
    expect(norm(surface.querySelector('.ttl')?.textContent)).toBe('1988 – earliest G7 start in these lists – 3 callsigns share the date');
  });

  it('Entry_WithMoreCallsignsThanFitALine_ShowsTheFirstEightAndFoldsTheRestBehindACount', () => {
    const many = Array.from({ length: 61 }, (_, i) => `M3A${String(i).padStart(2, '0')}`);
    const evt = serveStatic(makeData({ entries: [entry('01-01', '2002', 'M3', many)], count: 1, days: 1 })).querySelector('.evt');
    const shown = [...(evt?.querySelectorAll('.dsc > a.cs') ?? [])].map((a) => a.textContent);
    expect(shown).toEqual(many.slice(0, 8));
    const more = evt?.querySelector('details.otd-more');
    expect(norm(more?.querySelector('summary')?.textContent)).toBe('and 53 more');
    expect([...(more?.querySelectorAll('a.cs') ?? [])].map((a) => a.textContent)).toEqual(many.slice(8));
    // Every callsign is still in the page as served, each a link to its page.
    expect(evt?.querySelectorAll('a.cs')).toHaveLength(61);
  });

  it('Calendar_WithAFoldedRunOfCallsigns_IsMarkupTheBuildWillWriteAndAParserReadsBackTheSame', () => {
    // The build refuses a tree that would reparse differently, and a fold
    // inside a paragraph is one: the parser ends the paragraph at the fold.
    const many = Array.from({ length: 12 }, (_, i) => `M3C${String(i).padStart(2, '0')}`);
    const surface = renderStatic(makeData({ entries: [entry('01-01', '2002', 'M3', many)], count: 1, days: 1 }) as never);
    const parsed = new DOMParser().parseFromString(serialise(surface), 'text/html');
    expect(parsed.querySelectorAll('.evt .dsc details.otd-more a.cs')).toHaveLength(4);
    expect(parsed.querySelectorAll('.evt .dsc > a.cs')).toHaveLength(8);
  });

  it('Entry_WithExactlyEightCallsigns_ShowsThemAllAndFoldsNothing', () => {
    const eight = Array.from({ length: 8 }, (_, i) => `M3B${String(i)}`);
    const evt = serveStatic(makeData({ entries: [entry('01-01', '2002', 'M3', eight)], count: 1, days: 1 })).querySelector('.evt');
    expect(evt?.querySelectorAll('.dsc > a.cs')).toHaveLength(8);
    expect(evt?.querySelector('details.otd-more')).toBeNull();
  });

  it('Entry_ItsSourcesDateFieldsAndNotes_AreOneFoldAndNotALineUnderEveryEntry', () => {
    const evt = serveStatic(yearData()).querySelector('#d-10-18')?.closest('.tl')?.querySelector('.evt');
    const fold = evt?.querySelector('details.evt-assert');
    expect(norm(fold?.querySelector('summary')?.textContent)).toBe('Given in 1 Ofcom file, with 1 note');
    expect(norm(fold?.textContent)).toContain('Amateur register — 23 June 2024');
    expect(norm(fold?.querySelector('.otd-fields')?.textContent)).toBe('Date fields: licence issued.');
    expect(fold?.querySelector('.hx-caveats a')?.getAttribute('href')).toMatch(/^#reading-these-dates-[a-z0-9-]+$/);
    // Nothing of the three stands outside the fold.
    expect(evt?.querySelectorAll('.hx-caveats')).toHaveLength(1);
    expect([...(evt?.children ?? [])].map((c) => c.className)).toEqual(['ttl', 'dsc', 'evt-assert']);
  });

  it('Entry_WithNoNotes_SaysOnlyHowManyFiles', () => {
    const surface = serveStatic(makeData({ entries: [entry('02-01', '2020', 'M7', ['M7QQQ'], { caveatIds: [], kindLabels: [] })], count: 1, days: 1, caveats: [] }));
    expect(norm(surface.querySelector('.evt-assert summary')?.textContent)).toBe('Given in 1 Ofcom file');
    expect(surface.querySelector('.otd-fields')).toBeNull();
  });

  it('Page_AsServed_OpensWithOneSentenceThenTheCalendar_AndFoldsItsExplanationAtTheFoot', () => {
    const surface = serveStatic(yearData());
    const order = [...surface.children].map((c) => c.id !== '' ? `#${c.id}` : `.${c.className.split(' ')[0] ?? ''}`);
    expect(order).toEqual(['.lede', '#today-slot', '.otd-calendar', '.note', '#reading-these-dates']);
    expect(norm(surface.querySelector('.lede')?.textContent)).toBe(V1_COPY.history.onThisDay.lede);
    expect(surface.querySelector('.lede .term, .lede button')).toBeNull();
  });

  it('Page_AsServed_UsesNoneOfTheWordsAReaderHadToLookUp', () => {
    // Outside the folded explanation and the data's own labels, which are the
    // record's wording and not this page's.
    const surface = serveStatic(yearData());
    surface.querySelector('#reading-these-dates')?.remove();
    for (const fold of surface.querySelectorAll('.evt-assert')) fold.remove();
    expect(norm(surface.textContent)).not.toMatch(/corpus|asserted|assertion|evidence|non-observation|vintage/i);
    expect(surface.querySelector('.when small')).toBeNull();
  });

  it('Calendar_AsServed_RunsJanuaryToDecemberWhateverTheDate', () => {
    expect(months(serveStatic(yearData()))).toEqual(['March', 'July', 'October', 'December']);
  });

  it('Calendar_OnceTheScriptRuns_StartsFromTheReadersMonthAndWrapsRound', () => {
    const surface = serveStatic(yearData());
    enhanceToday(surface, new Date(2024, 6, 20)); // 20 July
    expect(months(surface)).toEqual(['July', 'October', 'December', 'March']);
    expect(dayOrder(surface)).toEqual(['07-09', '10-18', '12-02', '03-03']);
  });

  it('Calendar_WhenTheReadersMonthHasNoEntries_StartsFromTheNextMonthThatHas', () => {
    const surface = serveStatic(yearData());
    enhanceToday(surface, new Date(2024, 7, 5)); // 5 August
    expect(months(surface)).toEqual(['October', 'December', 'March', 'July']);
  });

  it('Calendar_WhenTheReadersMonthIsAlreadyFirstOrNothingFollowsIt_IsLeftInServedOrder', () => {
    const early = serveStatic(yearData());
    enhanceToday(early, new Date(2024, 0, 15)); // January: March is next, and first
    expect(months(early)).toEqual(['March', 'July', 'October', 'December']);
  });

  it('Calendar_AfterItIsReordered_KeepsEveryDayEveryEntryAndEveryAnchor', () => {
    const surface = serveStatic(yearData());
    const before = [...surface.querySelectorAll('.evt')].map((e) => norm(e.textContent)).sort();
    enhanceToday(surface, new Date(2024, 9, 1)); // October
    expect([...surface.querySelectorAll('.evt')].map((e) => norm(e.textContent)).sort()).toEqual(before);
    for (const id of ['d-03-03', 'd-07-09', 'd-10-18', 'd-12-02', 'm-03', 'm-07', 'm-10', 'm-12']) {
      expect(surface.querySelectorAll(`#${id}`), id).toHaveLength(1);
    }
    // Each day still follows its own month's heading.
    const sequence = [...(surface.querySelector('.otd-calendar')?.children ?? [])].map((c) => c.id !== '' && c.id.startsWith('m-') ? c.id : c.getAttribute('data-day'));
    expect(sequence).toEqual(['m-10', '10-18', 'm-12', '12-02', 'm-03', '03-03', 'm-07', '07-09']);
  });

  it('Today_WhenNothingIsDatedOnIt_SaysSoPlainlyAndPointsToTheNextDayThatHasAnEntry', () => {
    const surface = serveStatic(yearData());
    enhanceToday(surface, new Date(2024, 6, 20)); // 20 July: the next entry is 18 October
    const slot = surface.querySelector('#today-slot');
    expect(norm(slot?.textContent)).toBe('Today is 20 July. No series has its earliest start or cancellation on 20 July. The next day with an entry is 18 October.');
    expect(slot?.querySelector('a')?.getAttribute('href')).toBe('#d-10-18');
  });

  it('Today_WhenNothingIsDatedOnItOrLaterInTheYear_PointsToTheFirstDayOfTheNext', () => {
    const surface = serveStatic(yearData());
    enhanceToday(surface, new Date(2024, 11, 25)); // 25 December
    expect(norm(surface.querySelector('#today-slot')?.textContent)).toBe('Today is 25 December. No series has its earliest start or cancellation on 25 December. The next day with an entry is 3 March.');
  });

  it('Page_SayingADayHasNoEntry_SpeaksOfTheCalendarAndNeverClaimsTheListsDateNothingThatDay', () => {
    // The calendar holds two dates per series. The lists themselves date over
    // a hundred thousand starts, so "nothing in these lists is dated today"
    // would be false on almost every day it was shown.
    const surface = serveStatic(yearData());
    enhanceToday(surface, new Date(2024, 6, 20));
    const said = `${norm(surface.querySelector('#today-slot')?.textContent)} ${norm(surface.querySelector('.otd-count')?.textContent)}`;
    expect(said).not.toMatch(/nothing (in these lists )?(is )?dated|has nothing dated/i);
    expect(norm(surface.querySelector('.otd-count')?.textContent)).toContain('Other dated starts and cancellations in these lists are not shown here');
  });

  it('Today_WhenEntriesFallOnIt_CountsThemAsEntriesInTheCalendarAndNotAsAllTheListsHold', () => {
    const surface = serveStatic(yearData());
    enhanceToday(surface, new Date(2024, 9, 18));
    expect(norm(surface.querySelector('#today-slot')?.textContent)).toBe('Today is 18 October – 1 entry on this day in the calendar below.');
  });

  it('Calendar_WhenThePageWasOpenedAtADayAndTheMonthsThenMove_BringsThatDayBackIntoView', () => {
    // The browser scrolls to the address's day before the script runs; moving
    // the months afterwards would leave the reader looking at another day.
    const surface = serveStatic(yearData());
    const scrolled: Element[] = [];
    const proto = Element.prototype as unknown as { scrollIntoView: (this: Element) => void };
    const original = proto.scrollIntoView;
    proto.scrollIntoView = function scrollIntoView(this: Element) { scrolled.push(this); };
    window.location.hash = '#d-03-03';
    try {
      enhanceToday(surface, new Date(2024, 9, 18));
    } finally {
      proto.scrollIntoView = original;
      window.location.hash = '';
    }
    expect(scrolled).toEqual([surface.querySelector('#d-03-03')]);
  });

  it('Calendar_WhenThePageWasOpenedAtNoParticularDay_ScrollsNowhere', () => {
    const surface = serveStatic(yearData());
    const scrolled: Element[] = [];
    const proto = Element.prototype as unknown as { scrollIntoView: (this: Element) => void };
    const original = proto.scrollIntoView;
    proto.scrollIntoView = function scrollIntoView(this: Element) { scrolled.push(this); };
    try {
      enhanceToday(surface, new Date(2024, 9, 18));
    } finally {
      proto.scrollIntoView = original;
    }
    expect(scrolled).toEqual([]);
  });

  it('ScriptNote_InTheFoldedExplanation_StandsApartFromTheListOfNotesAnEntryCanCarry', () => {
    const reading = serveStatic(yearData()).querySelector('#reading-these-dates');
    expect(norm(reading?.querySelector('ul')?.textContent)).not.toContain('in this page as served');
    expect(norm(reading?.querySelector('p.otd-script-note')?.textContent)).toBe(V1_COPY.history.onThisDay.enhanceNote);
  });

  it('Today_WhenTheCalendarIsEmpty_NamesNoNextDay', () => {
    const surface = serveStatic(makeData({ entries: [], count: 0, days: 0 }));
    enhanceToday(surface, new Date(2024, 6, 20));
    expect(norm(surface.querySelector('#today-slot')?.textContent)).toBe('Today is 20 July. No series has its earliest start or cancellation on 20 July.');
  });
});

describe('v1 on-this-day — component contract', { tags: ['unit'] }, () => {
  it('OnThisDay_AsAComponent_MarksItsRootForTheEnhanceWalk', () => {
    expect(renderStatic(makeData() as never).getAttribute('data-component')).toBe(COMPONENT);
  });

  it('OnThisDay_RenderedTwiceFromOneManifest_IsIdenticalMarkup', () => {
    // Determinism: no clock, environment value or random source enters the
    // render, so the build-time HTML is reproducible.
    expect(renderStatic(makeData() as never).outerHTML).toBe(renderStatic(makeData() as never).outerHTML);
  });
});
