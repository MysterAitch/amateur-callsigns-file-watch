// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse as parseCsv } from 'csv-parse/sync';
import { listArchiveKeys } from '../../src/shared/archive.ts';
import {
  HOME_SECTION_ORDER,
  HOME_SECTION_REGISTRY,
  renderHomeSections,
  defaultHomeModel,
  spanDialGeometry,
  enhanceHomeModel,
  parseHoldings,
  remountManifestSections,
  MANIFEST_DERIVED_SECTIONS,
  fractionalYearOf,
  milestoneRotationStart,
  humaniseIsoDate,
  renderHomeOverBaseline,
} from './home-sections.js';
import {
  CALLSIGN_SECTION_ORDER,
  RETIRED_CALLSIGN_SECTIONS,
  CALLSIGN_SECTION_REGISTRY,
  renderCallsignSections,
  buildCallsignModel,
  dialGeometry,
  groupEventsByDay,
  currentStateNode,
  fractionalYear,
  isAgreeingOriginGroup,
  NEAR_DATED_SEPARATION_THRESHOLD_PERCENT,
  expandDisputedEvents,
  disputedClaimCount,
  captionEdge,
  estimateCaptionWidthPx,
} from './callsign-sections.js';
import { renderSiteBar } from './shell.js';
import { datedFactChipParts } from './chip.js';
import { preserveLookupInput } from './callsign-page.js';
import { provenanceChip, inlineTerm, termCue, wireTermPopovers } from './glossary.js';
import { EVENT_TIME_GLOSS, ASSERTION_TIME_GLOSS, V1_COPY } from './copy.js';
// The same content-scan the build stamp uses to decide which pages carry the
// dated-fact chip (issue #965 follow-up) — shared so the parity test's page set
// can never drift from a hand-maintained list.
import { htmlPagesWithChip } from '../../src/ci/build-v1-chip.ts';
import { assertNonEmpty } from '../../src/testing/non-vacuity.ts';
import { expectPinnedMarkup } from '../../src/testing/pinned-markup.ts';
// The shared pure data functions, reused by injection (the exact functions the
// deployed v1 orchestrator loads at runtime from the site root). Importing them
// here proves the reuse contract end to end over a fixture shard.
import { latestSummary, seenSummary, anatomyFigureParts, twinConflict } from '../callsign.js';
import { stripModel } from '../callsign-events.js';

// The shared data-shape types, for annotating the fixtures so their compact-array
// literals are checked against the real builder shapes.
type CallsignRecord = import('../callsign.js').CallsignRecord;
type ShardManifest = import('../callsign.js').ShardManifest;
type EventRecord = import('../callsign-events.js').EventRecord;
type EventsMeta = import('../callsign-events.js').EventsMeta;
type CallsignModel = import('./callsign-sections.js').CallsignModel;

// A complete CallsignModel from partial overrides, so a test states only the
// fields it exercises and every required field still has an honest default.
function cm(over: Partial<Omit<CallsignModel, 'dial'>> & { dial?: Partial<CallsignModel['dial']> } = {}): CallsignModel {
  const dialDefaults = { events: [], sightings: [], findings: [], bookkeeping: [], disagreements: [], hasEvents: false, hasBookkeeping: false };
  const { dial, ...rest } = over;
  return {
    key: 'M7TEE', cleaned: 'M7TEE', found: true, viaRendering: false,
    latest: null, seen: null, anatomy: null, twin: null,
    carriedOrigin: 'neutral', series: null, seriesIntro: null, seriesIntroSource: null,
    // A status from the newest publication held, so the default reads as current;
    // the older-publication cases live in callsign-lookup.test.ts.
    currency: { known: true, asOf: '2026-06-23', newest: '2026-06-23', inNewest: true, statusFromNewest: true },
    ...rest,
    dial: { ...dialDefaults, ...(dial ?? {}) },
  };
}

// Test names follow Subject_Scenario_Outcome. These exercise the config-array
// section registries as a reader meets them, including the non-happy paths: an
// unregistered id fails loudly, a bookkeeping-only record keeps the event/
// bookkeeping distinction, a regional rendering is named, and a twin-row
// conflict is classified but adjudicated nowhere.

beforeEach(() => {
  document.body.innerHTML = '';
});

// A build-derived holdings manifest in the shape home.js fetches from
// holdings.json: mixed kinds, a month-only vintage, the newest register snapshot
// flagged latest, and three cited milestones (one a loosely-dated range). Used
// to exercise the enhanced (marks-drawn) render.
type HomeHoldings = import('./home-sections.js').HomeHoldings;
function holdingsFixture(): HomeHoldings {
  return {
    count: 4,
    heldStartYear: 2013,
    latestYear: 2026,
    latestDateIso: '2026-06-23',
    publications: [
      { vintage: '2013-09-06', kind: 'available-pool', letter: 'A', title: 'wdtk-174341--available-callsigns-list', rows: 9099, latest: false },
      { vintage: '2017-07-03', kind: 'register-snapshot', letter: 'R', title: 'Ofcom open data, 2017-07-03', rows: 120000, latest: false },
      { vintage: '2021-04', kind: 'issuance-events', letter: 'I', title: 'wdtk-issuance-events', rows: 42, latest: false },
      { vintage: '2026-06-23', kind: 'register-snapshot', letter: 'R', title: 'Ofcom open data, 2026-06-23', rows: 158318, latest: true },
    ],
    milestones: [
      { start: '2016', end: '2017', range: true, label: 'Licensing system changed, c. 2016–2017', citation: 'Cited to docs/narratives and docs/hypothesis-register.' },
      { start: '2018-10', end: '2018-10', range: false, label: 'M7 series opened October 2018', citation: 'Introduced October 2018 — cited to FOI reservation data.', series: 'M7' },
      { start: '2025-10', end: '2025-10', range: false, label: 'M8 series opened October 2025', citation: 'Introduced October 2025.', series: 'M8' },
    ],
  };
}

function mountEnhancedDial(holdings: HomeHoldings): HTMLElement {
  const root = document.createElement('div');
  const model = enhanceHomeModel(defaultHomeModel(), holdings);
  HOME_SECTION_REGISTRY['at-a-glance'].mount(root, model);
  const dial = root.querySelector('.spandial');
  if (dial === null) throw new Error('no dial rendered');
  return dial as HTMLElement;
}

// The four sections the front page carried before it became the lookup beside
// the files. They stay registered and are on no page; the tests below that
// exercise them mount them by name, so they keep working until the sections
// are deleted or asked for again.
const RETIRED_HOME_SECTIONS = ['at-a-glance', 'ways-in', 'from-the-record', 'scope-disclaimer'];
function renderRetiredHomeSections(root: HTMLElement, model: ReturnType<typeof defaultHomeModel>): void {
  renderHomeSections(root, model, RETIRED_HOME_SECTIONS);
}

describe('v1 home sections', { tags: ['ui'] }, () => {
  it('HomeSectionRegistry_BeyondThePage_HoldsExactlyTheRetiredSections', () => {
    // Every id on the page is registered, and anything registered that is not
    // on the page is one of the four named above - so a section cannot drop off
    // the page, or be left behind in the registry, without this saying so.
    for (const id of HOME_SECTION_ORDER) expect(HOME_SECTION_REGISTRY[id], id).toBeDefined();
    expect(Object.keys(HOME_SECTION_REGISTRY).filter(id => !HOME_SECTION_ORDER.includes(id)).sort())
      .toEqual([...RETIRED_HOME_SECTIONS].sort());
  });

  it('RenderHomeSections_InOrder_MountsOneDataSectionPerEntry', () => {
    const root = document.createElement('div');
    renderHomeSections(root, defaultHomeModel());
    const sections = [...root.querySelectorAll('section[data-section]')];
    expect(sections.map(s => s.getAttribute('data-section'))).toEqual([...HOME_SECTION_ORDER]);
    // The lookup hero carries a working GET form to the callsign page.
    const form = root.querySelector('section[data-section="lookup-hero"] form');
    expect(form?.getAttribute('action')).toBe('callsign.html');
  });

  it('RenderHomeSections_UnregisteredId_ThrowsRatherThanEmitAGap', () => {
    const root = document.createElement('div');
    expect(() => renderHomeSections(root, defaultHomeModel(), ['not-a-section'])).toThrow(/no registered section/);
  });

  it('HomePage_EveryLink_StaysOnPagesTheSurfaceServes', () => {
    // Over the page and the retired sections alike: nothing registered may
    // link to the previous site.
    const root = document.createElement('div');
    renderHomeSections(root, defaultHomeModel());
    renderRetiredHomeSections(root, defaultHomeModel());
    const hrefs = [...root.querySelectorAll('a')].map(a => a.getAttribute('href') ?? '');
    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) expect(href).not.toMatch(/v0/);
  });

  it('HomeAtAGlance_HappyPath_RendersTheSpanDialFromModelData', () => {
    // The span dial's figures are build-derived from the same home model that
    // feeds the readout row — the count, the held run and the deeper history
    // horizon all appear, and derive (never a view literal).
    const root = document.createElement('div');
    const model = defaultHomeModel();
    renderRetiredHomeSections(root, model);
    const dial = root.querySelector('section[data-section="at-a-glance"] .spandial');
    expect(dial).not.toBeNull();
    // Held-run count and endpoints, plus the deeper history horizon, all present.
    const foot = dial?.querySelector('.sd-foot')?.textContent ?? '';
    expect(foot).toContain(String(model.span.count));
    expect(foot).toContain(String(model.span.heldStartYear));
    expect(foot).toContain(String(model.span.latestYear));
    expect(foot).toContain(String(model.span.historyStartYear));
    // A distinct history segment and its scale break are drawn for a real span.
    expect(dial?.querySelector('.sd-seg.history')).not.toBeNull();
    expect(dial?.querySelector('.sd-break')).not.toBeNull();
    // The needle count divisions across the held run derive from the year span.
    const geo = spanDialGeometry(model.span);
    expect(dial?.querySelectorAll('.sd-ticks span').length).toBe(geo.heldDivisions);
  });

  it('HomeAtAGlance_AriaAndTextParity_LabelsTheReadingAndHidesTheScale', () => {
    // Decorative-plus-informative: the dial is role="img" with an aria-label
    // summarising the reading; its scale is hidden from assistive technology;
    // and the same facts remain as text in the readout row above and the dial's
    // own text foot — nothing is conveyed by colour or position alone.
    const root = document.createElement('div');
    const model = defaultHomeModel();
    renderRetiredHomeSections(root, model);
    const glance = root.querySelector('section[data-section="at-a-glance"]');
    const dial = glance?.querySelector('.spandial');
    expect(dial?.getAttribute('role')).toBe('img');
    const label = dial?.getAttribute('aria-label') ?? '';
    expect(label).toContain(String(model.span.count));
    expect(label).toContain(String(model.span.latestYear));
    expect(label).toContain(model.span.latestLabel);
    // The scale is hidden from AT; the facts live in the label + text foot.
    expect(dial?.querySelector('.sd-scale')?.getAttribute('aria-hidden')).toBe('true');
    // Text parity: the readout row still carries the figures as text.
    expect(glance?.querySelector('.readout')?.textContent).toContain(String(model.span.count));
    expect(dial?.querySelector('.sd-foot')?.textContent).toContain(String(model.span.count));
  });

  it('HomeAtAGlance_DegenerateSpan_OmitsTheDialButKeepsTheReadout', () => {
    // An empty archive (no publications held) has no reading to draw: the dial
    // is omitted gracefully rather than rendered empty, and the readout row —
    // the text-parity source — still mounts without crashing.
    const root = document.createElement('div');
    const model = defaultHomeModel();
    model.span = { historyStartYear: 1903, heldStartYear: 2013, latestYear: 2026, latestLabel: '23 June 2026', count: 0 };
    model.glance = [{ k: 'publications', v: '0', u: 'none held' }];
    expect(() => renderRetiredHomeSections(root, model)).not.toThrow();
    const glance = root.querySelector('section[data-section="at-a-glance"]');
    expect(glance?.querySelector('.spandial')).toBeNull();
    expect(glance?.querySelector('.readout')).not.toBeNull();
  });

  it('HomeAtAGlance_TheReading_IsAlwaysPresentInTheFootText', () => {
    // The in-scale needle label carrying "as of <date>" is hidden at narrow
    // widths, so the reading must also live in the width-independent text foot —
    // otherwise mobile would lose the reading entirely (the text-parity break
    // the review flagged). The foot is DOM-present regardless of viewport.
    const root = document.createElement('div');
    const model = defaultHomeModel();
    renderRetiredHomeSections(root, model);
    const foot = root.querySelector('.spandial .sd-foot')?.textContent ?? '';
    expect(foot).toContain(model.span.latestLabel);
  });

  it('HomeAtAGlance_Needle_RendersAtTheCurrentReadingEndOfTheRun', () => {
    // The needle is the current-reading indicator; a wiring regression that
    // detached its position from the geometry would otherwise be invisible.
    const root = document.createElement('div');
    renderRetiredHomeSections(root, defaultHomeModel());
    const needle = root.querySelector<HTMLElement>('.spandial .sd-needle');
    expect(needle?.style.left).toBe('100%');
  });

  it('HomeAtAGlance_GroundedNoJsBaseline_ShowsTheHonestNoteAndDrawsNoMarks', () => {
    // With no holdings manifest consumed (the grounded model), the dial keeps the
    // axis, count and needle but draws NO individual marks — and states so
    // honestly, so the baseline never implies marks that are absent.
    const root = document.createElement('div');
    renderRetiredHomeSections(root, defaultHomeModel());
    const dial = root.querySelector('.spandial');
    expect(dial?.classList.contains('enhanced')).toBe(false);
    expect(dial?.querySelectorAll('.sd-pip')).toHaveLength(0);
    expect(dial?.querySelectorAll('.sd-up')).toHaveLength(0);
    expect(dial?.querySelector('.sd-note')?.textContent).toContain('appear when the page');
  });

  it('HomeAtAGlance_WithHoldingsManifest_DrawsKindTintedLetteredPublicationMarks', () => {
    // The build-derived manifest, consumed: one down-marker per held publication,
    // each carrying its kind (the tint) AND its letter (never colour alone), with
    // the newest register snapshot ringed.
    const dial = mountEnhancedDial(holdingsFixture());
    const pips = [...dial.querySelectorAll('.sd-pip')];
    expect(pips).toHaveLength(4);
    // Kind rides a data attribute AND the letter text — colour is never the only cue.
    const reg = pips.find(p => p.getAttribute('data-kind') === 'register-snapshot');
    expect(reg?.textContent).toBe('R');
    const avail = pips.find(p => p.getAttribute('data-kind') === 'available-pool');
    expect(avail?.textContent).toBe('A');
    // Exactly one ringed "latest" mark, the newest register snapshot.
    const ringed = pips.filter(p => p.classList.contains('latest'));
    expect(ringed).toHaveLength(1);
    expect(ringed[0].getAttribute('title')).toContain('2026-06-23');
    expect(ringed[0].getAttribute('title')).toContain('newest register list');
    // The dial is marked enhanced (taller axis, mark bands).
    expect(dial.classList.contains('enhanced')).toBe(true);
  });

  it('HomeAtAGlance_WithMilestones_DrawsCitedUpMarkersAndAPaginatedCaption', () => {
    // Up-markers point up from the axis; the caption names the focused milestone
    // and carries ITS citation behind a "source" fold — never an uncited claim.
    const dial = mountEnhancedDial(holdingsFixture());
    expect([...dial.querySelectorAll('.sd-up')]).toHaveLength(3);
    const caption = dial.querySelector('.sd-milecap');
    expect(caption).not.toBeNull();
    expect(caption?.querySelector('.sd-mile-pos')?.textContent).toMatch(/of 3$/);
    // The focused milestone's citation is present (a milestone is never uncited).
    const source = caption?.querySelector('.sd-mile-src');
    expect(source?.querySelector('summary')?.textContent).toBe('source');
    expect((source?.querySelector('p')?.textContent ?? '').length).toBeGreaterThan(0);
    // Overwhelm control: exactly one milestone is focused at a time.
    expect([...dial.querySelectorAll('.sd-up.focus')]).toHaveLength(1);
  });

  it('HomeAtAGlance_MilestonePagination_CyclesTheFocusStateOnlyWithNoNavigation', () => {
    // Prev/next cycle the focused milestone in place — state-only, buttons not
    // links (no viewport movement), and the focus follows to the marks.
    const dial = mountEnhancedDial(holdingsFixture());
    const buttons = [...dial.querySelectorAll('.sd-mile-nav button')];
    expect(buttons).toHaveLength(2);
    for (const b of buttons) expect((b as HTMLButtonElement).type).toBe('button');
    const focusedLabel = () => dial.querySelector('.sd-mile-what')?.textContent ?? '';
    const before = focusedLabel();
    (buttons[1] as HTMLButtonElement).click(); // next
    const afterNext = focusedLabel();
    expect(afterNext).not.toBe(before);
    (buttons[0] as HTMLButtonElement).click(); // prev — returns to the start
    expect(focusedLabel()).toBe(before);
    // Still exactly one focused mark after cycling.
    expect([...dial.querySelectorAll('.sd-up.focus')]).toHaveLength(1);
  });

  it('HomeAtAGlance_EnhancedAriaAndText_NameTheMarksAndMilestonesNotByPositionAlone', () => {
    // Text parity for the marks: the aria-label names the held-publication count
    // over the run and lists the milestones; the foot carries the milestone
    // count; and the fold lists every publication in words.
    const dial = mountEnhancedDial(holdingsFixture());
    const aria = dial.getAttribute('aria-label') ?? '';
    expect(aria).toContain('4 held publications are marked');
    expect(aria).toContain('M7 series opened October 2018');
    // The foot carries the milestone count as text.
    expect(dial.querySelector('.sd-foot')?.textContent).toContain('register milestones');
    // The text-parity fold names every held publication (kind + title + vintage).
    const fold = dial.querySelector('.sd-holdlist');
    expect(fold?.querySelector('summary')?.textContent).toContain('all 4 held publications');
    expect([...(fold?.querySelectorAll('li') ?? [])]).toHaveLength(4);
    expect(fold?.textContent).toContain('register list');
    expect(fold?.textContent).toContain('2026-06-23');
  });

  it('HomeAtAGlance_HoldingsWithNoMilestones_DrawsThePipsButOmitsTheCaption', () => {
    // Degenerate: publications but no cited milestones — the down-markers draw,
    // the up-marker caption is simply absent (never an empty control).
    const h = holdingsFixture();
    h.milestones = [];
    const dial = mountEnhancedDial(h);
    expect([...dial.querySelectorAll('.sd-pip')].length).toBeGreaterThan(0);
    expect(dial.querySelector('.sd-milecap')).toBeNull();
    expect([...dial.querySelectorAll('.sd-up')]).toHaveLength(0);
  });

  it('HomeAtAGlance_CoDatedPublications_StackAllVisiblyRatherThanOverprint', () => {
    // The real archive holds a six-way same-date collision (2015-10-13). Every
    // co-dated publication must render as its own mark, stacked downward at
    // distinct offsets — none may overprint (the invisible-mark finding).
    const h = holdingsFixture();
    const sixWay = Array.from({ length: 6 }, (_v, i) => ({
      vintage: '2015-10-13', kind: 'available-pool', letter: 'A',
      title: `wdtk-collision-${i}`, rows: 100 + i, latest: false,
    }));
    h.publications = [...sixWay, h.publications[3]]; // six colliding + the latest R
    h.count = h.publications.length;
    const dial = mountEnhancedDial(h);
    const pips = [...dial.querySelectorAll<HTMLElement>('.sd-pip')];
    // Every publication is visibly present.
    expect(pips).toHaveLength(7);
    // The six co-dated marks share one x but stack at distinct vertical offsets.
    const colliding = pips.filter(p => (p.getAttribute('title') ?? '').includes('2015-10-13'));
    expect(colliding).toHaveLength(6);
    const tops = new Set(colliding.map(p => p.style.top));
    expect(tops.size, 'co-dated pips must not overprint at the same offset').toBe(6);
    const lefts = new Set(colliding.map(p => p.style.left));
    expect(lefts.size, 'co-dated pips share the same x position').toBe(1);
  });

  it('HomeAtAGlance_SinglePublication_DrawsOnePipWithoutCrashing', () => {
    // Degenerate: one held publication — one down-marker, the collapsed run, no
    // divide-by-zero.
    const h = holdingsFixture();
    h.count = 1;
    h.heldStartYear = 2026;
    h.latestYear = 2026;
    h.publications = [h.publications[3]]; // the 2026-06-23 register snapshot
    const dial = mountEnhancedDial(h);
    expect([...dial.querySelectorAll('.sd-pip')]).toHaveLength(1);
  });
});

// The committed index.html is hand-written outside its stamp markers, so the
// lookup a reader without scripts receives is a second copy of what the script
// builds. This reads both down to what a reader meets - the words in order,
// and each form control and link with the attributes that make it work - so an
// edit to one without the other shows here.
function whatAReaderMeets(section: Element | null) {
  if (section === null) throw new Error('section not found');
  const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
  const attrs = (e: Element): string => [...e.attributes].map(a => `${a.name}=${a.value}`).sort().join(' ');
  return {
    words: [...section.querySelectorAll('h1, h2, p, label, button, th, td')].map(e => `${e.tagName} ${norm(e.textContent)}`),
    controls: [...section.querySelectorAll('form, input, button, label, a')].map(e => `${e.tagName} ${attrs(e)}`),
  };
}

// The front page is two things side by side: the lookup, and what files are
// held. The fixture's known answers: four dated files in all - three of Ofcom's
// published lists (2017, 2021, 2026) and one released on request (2013) - and
// the newest whole register is the 2026-06-23 list with 158,318 callsigns.
describe('v1 home - the lookup beside the files', { tags: ['ui'] }, () => {
  const LANES = [
    { lane: 'open-data', count: 3, firstYear: 2017, lastYear: 2026 },
    { lane: 'foi', count: 1, firstYear: 2013, lastYear: 2013 },
  ];
  const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
  const withLanes = (lanes: unknown = LANES): unknown =>
    ({ ...holdingsFixture(), latestRegister: { vintage: '2026-06-23', records: 158318 }, lanes });
  function filesOf(raw: unknown): HTMLElement {
    const holdings = parseHoldings(raw);
    if (holdings === null) throw new Error('the fixture manifest did not parse');
    const root = document.createElement('div');
    renderHomeSections(root, enhanceHomeModel(defaultHomeModel(), holdings));
    const files = root.querySelector('section[data-section="files"]');
    if (files === null) throw new Error('no files section rendered');
    return files as HTMLElement;
  }
  const rowsOf = (files: HTMLElement): string[][] =>
    [...files.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((c) => norm(c.textContent)));

  it('HomePage_AsRendered_IsTheLookupAndTheFilesAndNothingElse', () => {
    const root = document.createElement('div');
    renderHomeSections(root, defaultHomeModel());
    expect([...root.querySelectorAll('section[data-section]')].map((s) => s.getAttribute('data-section'))).toEqual(['lookup-hero', 'files']);
    expect(root.querySelector('.spandial, .readout, .modules, .watch, .trust, details')).toBeNull();
  });

  it('Lookup_AsRendered_KeepsItsFormAndSaysWhoDoesNotRunTheSite', () => {
    const root = document.createElement('div');
    renderHomeSections(root, defaultHomeModel());
    const hero = root.querySelector('section[data-section="lookup-hero"]');
    const form = hero?.querySelector('form');
    expect(form?.getAttribute('action')).toBe('callsign.html');
    expect(form?.getAttribute('method')).toBe('get');
    expect(form?.querySelector('input')?.getAttribute('name')).toBe('c');
    expect(norm(form?.querySelector('button')?.textContent)).toBe('Look up');
    // Every input is named by a label, and describes itself by nothing absent.
    const input = form?.querySelector('input');
    expect(hero?.querySelector(`label[for="${input?.id ?? ''}"]`)).not.toBeNull();
    expect(input?.hasAttribute('aria-describedby')).toBe(false);
    expect(norm(hero?.textContent)).toContain('An independent archive. Not run by Ofcom.');
    expect(norm(hero?.textContent)).not.toMatch(/in-browser|fetch|projection|source byte/i);
  });

  it('Files_FromAManifestWithBothRoutes_TabulatesEachRouteWithItsCountAndYears', () => {
    const files = filesOf(withLanes());
    expect(norm(files.querySelector('h2')?.textContent)).toBe('The files');
    expect([...files.querySelectorAll('thead th')].map((th) => norm(th.textContent))).toEqual(['Kind', 'Held', 'Years']);
    expect(rowsOf(files)).toEqual([
      ['Ofcom’s published lists', '3', '2017 to 2026'],
      // One year is said once, not as a span from itself to itself.
      ['Released on request (Freedom of Information)', '1', '2013'],
    ]);
  });

  it('Files_WhenARouteHoldsNothing_SaysNoneAndNamesNoYears', () => {
    const files = filesOf({ ...holdingsFixture(), count: 3, lanes: [LANES[0], { lane: 'foi', count: 0, firstYear: null, lastYear: null }] });
    expect(rowsOf(files)[1]).toEqual(['Released on request (Freedom of Information)', '0', 'none']);
  });

  it('Files_NewestWholeRegister_IsNamedWithItsCallsignCount', () => {
    expect(norm(filesOf(withLanes()).querySelector('.files-newest')?.textContent))
      .toBe('Newest list: 23 June 2026, with 158,318 callsigns.');
  });

  it.each([
    ['a date only to the month', '2027-04', 'April 2027'],
    ['a value that is no date', 'spring', 'spring'],
  ])('Files_WhenTheNewestRegisterCarries_%s_StatesItToThePrecisionItHas', (_what, vintage, worded) => {
    const files = filesOf({ ...(withLanes() as object), latestRegister: { vintage, records: 12 } });
    expect(norm(files.querySelector('.files-newest')?.textContent)).toBe(`Newest list: ${worded}, with 12 callsigns.`);
  });

  it('Files_WhenTheManifestNamesNoRegister_SaysNothingAboutANewestList', () => {
    expect(filesOf({ ...(withLanes() as object), latestRegister: null }).querySelector('.files-newest')).toBeNull();
  });

  it('Files_LinkToAllOfThem_StatesTheTotalAndStaysOnTheSite', () => {
    const all = filesOf(withLanes()).querySelector('.files-all a');
    expect(norm(all?.textContent)).toBe('See all 4 files');
    expect(all?.getAttribute('href')).toBe('files.html');
    expect(fs.existsSync('site/v1/files.html')).toBe(true);
  });

  it('Files_BeforeAnyManifest_StatesTheTotalItKnowsAndDrawsNoTable', () => {
    // The script's own defaults know how many files and which years, and not
    // how they divide by route: a table of guesses would be worse than none.
    const root = document.createElement('div');
    renderHomeSections(root, defaultHomeModel());
    const files = root.querySelector('section[data-section="files"]');
    expect(files?.querySelector('table')).toBeNull();
    expect(norm(files?.querySelector('.files-total')?.textContent)).toBe(`${defaultHomeModel().facts.count} Ofcom files, 2013 to 2026.`);
    expect(files?.querySelector('.files-all a')).not.toBeNull();
  });

  it('Files_FromAManifestBuiltBeforeRoutesWereCounted_StatesTheTotalAndDrawsNoTable', () => {
    const files = filesOf(holdingsFixture());
    expect(files.querySelector('table')).toBeNull();
    expect(norm(files.querySelector('.files-total')?.textContent)).toBe('4 Ofcom files, 2013 to 2026.');
  });

  it('HoldingsManifest_WhoseRouteCountsDoNotAddUpToItsTotal_IsRefusedWhole', () => {
    // A table that contradicts the count in the page header is worse than the
    // page as served.
    expect(parseHoldings(withLanes([LANES[0], { lane: 'foi', count: 2, firstYear: 2013, lastYear: 2013 }]))).toBeNull();
  });

  it.each([
    ['a route this page does not know', [{ lane: 'post', count: 3, firstYear: 2017, lastYear: 2026 }, LANES[1]]],
    ['a count that is not a whole number', [{ ...LANES[0], count: 2.5 }, { ...LANES[1], count: 1.5 }]],
    ['a negative count', [{ ...LANES[0], count: 5 }, { ...LANES[1], count: -1 }]],
    ['a year that is text', [{ ...LANES[0], firstYear: '2017' }, LANES[1]]],
    ['the same route twice', [LANES[0], { ...LANES[0], count: 1 }]],
    ['something that is not a list', { 'open-data': 3 }],
  ])('HoldingsManifest_WhoseRoutesCarry_%s_IsRefusedWhole', (_what, lanes) => {
    expect(parseHoldings(withLanes(lanes))).toBeNull();
  });

  it('Files_AfterTheManifestArrives_AreRedrawnFromIt', () => {
    const root = document.createElement('div');
    renderHomeSections(root, defaultHomeModel());
    const holdings = parseHoldings(withLanes());
    if (holdings === null) throw new Error('the fixture manifest did not parse');
    remountManifestSections(root, enhanceHomeModel(defaultHomeModel(), holdings));
    expect(MANIFEST_DERIVED_SECTIONS).toEqual(['files']);
    expect(rowsOf(root.querySelector('section[data-section="files"]') as HTMLElement)).toHaveLength(2);
  });
});

// The deploy stamps the manifest-derived sections into the served page from the
// newest manifest. The script must not replace them with its hand-written
// defaults while the manifest is loading, nor leave those defaults standing if
// the manifest never arrives.
describe('v1 home script over the stamped baseline', { tags: ['ui'] }, () => {
  // A stamped page as served: an invented 2027 archive of seven files, five of
  // Ofcom's published lists (2019 to 2027) and two released on request (2011 to
  // 2015), whose newest list holds 4,323 callsigns. None of these figures is
  // in the script's defaults.
  function stampedHoldings(): HomeHoldings {
    return {
      ...holdingsFixture(),
      count: 7,
      heldStartYear: 2011,
      latestYear: 2027,
      latestDateIso: '2027-03-16',
      latestRegister: { vintage: '2027-03-16', records: 4323 },
      lanes: [
        { lane: 'open-data', count: 5, firstYear: 2019, lastYear: 2027 },
        { lane: 'foi', count: 2, firstYear: 2011, lastYear: 2015 },
      ],
      publications: [{ vintage: '2027-03-16', kind: 'register-snapshot', letter: 'R', title: 'Ofcom open data, 2027-03-16', rows: 4323, latest: true }],
    };
  }
  function stampedRoot(): HTMLElement {
    const root = document.createElement('div');
    renderHomeSections(root, enhanceHomeModel(defaultHomeModel(), stampedHoldings()));
    return root;
  }
  const filesText = (root: ParentNode): string =>
    (root.querySelector('section[data-section="files"]')?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const sectionIds = (root: ParentNode): (string | null)[] =>
    [...root.querySelectorAll('section[data-section]')].map(s => s.getAttribute('data-section'));

  it('HomeScript_BeforeTheManifestArrives_KeepsTheStampedFiguresRatherThanItsDefaults', () => {
    const root = stampedRoot();
    renderHomeOverBaseline(root, defaultHomeModel());
    expect(filesText(root)).toContain('Newest list: 16 March 2027, with 4,323 callsigns.');
    expect(filesText(root)).toContain('See all 7 files');
    expect(root.querySelectorAll('section[data-section="files"] tbody tr')).toHaveLength(2);
    expect(filesText(root)).not.toContain(`${defaultHomeModel().facts.count} files`);
    expect(sectionIds(root)).toEqual([...HOME_SECTION_ORDER]);
  });

  it('HomeScript_WhenAnOlderManifestArrivesThatDoesNotCountFilesByRoute_LeavesTheServedTableStanding', () => {
    // A copy of the manifest cached from the deploy before the page gained its
    // table: it parses, and knows less than the page already says. Its own
    // figures (three files, 99 callsigns) must not replace the served ones.
    const root = stampedRoot();
    renderHomeOverBaseline(root, defaultHomeModel());
    const before = root.innerHTML;
    const older = parseHoldings({ ...holdingsFixture(), count: 3, latestRegister: { vintage: '2026-06-23', records: 99 } });
    if (older === null) throw new Error('the older manifest did not parse');
    expect(older.lanes).toBeNull();
    remountManifestSections(root, enhanceHomeModel(defaultHomeModel(), older));
    expect(root.innerHTML).toBe(before);
    expect(root.querySelectorAll('section[data-section="files"] tbody tr')).toHaveLength(2);
  });

  it('HomeScript_WhenAnOlderManifestArrivesOverAPageWithNoTable_RedrawsFromIt', () => {
    // The other side of the rule above: with no table on the page there is
    // nothing the older manifest knows less than, so its figures are used.
    const root = document.createElement('div');
    renderHomeOverBaseline(root, defaultHomeModel());
    const older = parseHoldings({ ...holdingsFixture(), count: 3 });
    if (older === null) throw new Error('the older manifest did not parse');
    remountManifestSections(root, enhanceHomeModel(defaultHomeModel(), older));
    expect(filesText(root)).toContain('3 Ofcom files, 2013 to 2026.');
  });

  it('HomeScript_OverAPageWithNoStampedSections_RendersItsDefaults', () => {
    const root = document.createElement('div');
    renderHomeOverBaseline(root, defaultHomeModel());
    expect(filesText(root)).toContain(`${defaultHomeModel().facts.count} Ofcom files, 2013 to 2026.`);
    expect(sectionIds(root)).toEqual([...HOME_SECTION_ORDER]);
  });

  it('HomeScript_WhenANewerManifestThenArrives_RedrawsTheKeptSectionFromIt', () => {
    const root = stampedRoot();
    renderHomeOverBaseline(root, defaultHomeModel());
    const newer = { ...stampedHoldings(), count: 8, latestRegister: { vintage: '2027-09-19', records: 5000 } };
    newer.lanes = [{ lane: 'open-data', count: 6, firstYear: 2019, lastYear: 2027 }, { lane: 'foi', count: 2, firstYear: 2011, lastYear: 2015 }];
    newer.publications = [{ vintage: '2027-09-19', kind: 'register-snapshot', letter: 'R', title: 'Ofcom open data, 2027-09-19', rows: 5000, latest: true }];
    remountManifestSections(root, enhanceHomeModel(defaultHomeModel(), newer));
    expect(filesText(root)).toContain('Newest list: 19 September 2027, with 5,000 callsigns.');
    expect(filesText(root)).toContain('See all 8 files');
    expect(filesText(root)).not.toContain('4,323');
    expect(root.querySelectorAll('section[data-section="files"]')).toHaveLength(1);
    expect(sectionIds(root)).toEqual([...HOME_SECTION_ORDER]);
  });
});

// Two home facts are hand-written and no manifest carries them: the 1903
// history horizon and "M2 - reserved-only". The horizon is pinned to the
// committed report that backs it, which the report sweep regenerates after a
// publication lands; the M2 fact to the archived registers themselves (below).
// Either fails here when the data stops agreeing rather than quietly going
// false on the page.
describe('v1 home hand-written facts pinned to their reports', { tags: ['unit'] }, () => {
  const sequenceAnalytics = (): string => fs.readFileSync('reports/sequence-analytics.md', 'utf8');
  it('HomeHistoryHorizon_IsTheEarliestDatedAllocationTheReportsRecord', () => {
    const years = [...sequenceAnalytics().matchAll(/Dated allocations (\d{4})-\d{2}-\d{2} →/g)].map(m => Number(m[1]));
    expect(assertNonEmpty(years, 'dated-allocation ranges in reports/sequence-analytics.md').length).toBeGreaterThan(0);
    expect(defaultHomeModel().span.historyStartYear).toBe(Math.min(...years));
  });

  it('M2StatusReader_GivenARegisterFileWithAnAllocatedM2Row_ReportsThatStatus', () => {
    // The reader the archive pin below uses, on constructed files in the
    // header shapes the archive holds (first column "Value", "Value__c" or
    // "Callsign"; "Status" or "Status__c" wherever it falls; a byte-order mark
    // on the header).
    const older = 'Value,Status,Type\r\nM0ABC,Allocated,Call Sign - Amateur\r\nM2IBX,Reserved,Call Sign - Amateur\r\n';
    const newer = BYTE_ORDER_MARK_CHAR + 'Callsign,Product__c,Status,Type__c\nM2XYZ,Amateur Foundation Licence,Allocated,Call Sign - Amateur\n"M2,Q",,Reserved,x\n';
    expect(m2Statuses(older)).toEqual([['M2IBX', 'Reserved']]);
    expect(m2Statuses(newer)).toEqual([['M2XYZ', 'Allocated'], ['M2,Q', 'Reserved']]);
    expect(m2Statuses('Value__c,Product__c,Status__c\nM2ABC,,Allocated\n')).toEqual([['M2ABC', 'Allocated']]);
  });
});

// Built from its code point rather than written literally: the character is
// invisible in source, so a literal one cannot be seen or reviewed.
const BYTE_ORDER_MARK_CHAR = String.fromCharCode(0xfeff);
const BYTE_ORDER_MARK = new RegExp(`^${BYTE_ORDER_MARK_CHAR}`);

// The rows each register file holds for the M2 block, as [callsign, status].
function m2Statuses(csv: string): [string, string][] {
  const lines = csv.split(/\r?\n/);
  const header: string[][] = parseCsv((lines[0] ?? '').replace(BYTE_ORDER_MARK, ''));
  const statusAt = (header[0] ?? []).findIndex(h => /^status(__c)?$/i.test(h.trim()));
  if (statusAt === -1) throw new Error(`no Status column in header: ${lines[0] ?? ''}`);
  const m2Lines = lines.slice(1).filter(l => /^"?M2/i.test(l));
  if (m2Lines.length === 0) return [];
  const rows: string[][] = parseCsv(m2Lines.join('\n'), { relax_column_count: true });
  return rows.map(r => [r[0] ?? '', r[statusAt] ?? '']);
}

// "M2 – reserved-only across the publications held" is about the register
// snapshots' own status column, so the pin reads that column in every archived
// register file. Measured 2026-11-25: one M2 callsign (M2IBX), "Reserved" in
// every snapshot that carries it. The first M2 row with any other status fails
// this, and the fact must then be rewritten or dropped from the pool. Scope:
// the open-data register snapshots under archive/<date>/; FOI disclosures are
// not read.
describe('v1 home M2 fact against the archived registers', { tags: ['data-validity'] }, () => {
  it('HomeM2ReservedOnlyFact_EveryM2RowInEveryArchivedRegister_IsReserved', () => {
    expect(defaultHomeModel().fromTheRecord.some(f => f.headline.startsWith('M2')), 'the M2 fact is still in the pool').toBe(true);
    const found: string[] = [];
    for (const key of listArchiveKeys()) {
      const dir = path.join('archive', key);
      for (const file of fs.readdirSync(dir).filter(f => /^raw.*\.csv$/.test(f))) {
        for (const [callsign, status] of m2Statuses(fs.readFileSync(path.join(dir, file), 'utf8'))) found.push(`${key}/${file}: ${callsign} ${status}`);
      }
    }
    assertNonEmpty(found, 'M2 rows across the archived registers');
    expect(found.filter(f => !f.endsWith(' Reserved'))).toEqual([]);
  });
});

// The home page's script builds every section in the browser, and the build
// stamps only one of them, so the lookup it emits appears in no build output.
describe('v1 home - the markup of the whole page', { tags: ['ui'] }, () => {
  it('HomePage_BeforeTheManifestArrives_IsByteForByteItsPinnedMarkup', () => {
    const root = document.createElement('div');
    renderHomeSections(root, defaultHomeModel());
    expectPinnedMarkup('home-default', root.innerHTML);
  });

  it('HomePage_OnceTheManifestArrives_IsByteForByteItsPinnedMarkup', () => {
    // The enhanced render: the table of files by route and the newest list.
    const holdings = parseHoldings({
      ...holdingsFixture(),
      latestRegister: { vintage: '2026-06-23', records: 158318 },
      lanes: [{ lane: 'open-data', count: 3, firstYear: 2017, lastYear: 2026 }, { lane: 'foi', count: 1, firstYear: 2013, lastYear: 2013 }],
    });
    if (holdings === null) throw new Error('the fixture manifest did not parse');
    const root = document.createElement('div');
    renderHomeSections(root, enhanceHomeModel(defaultHomeModel(), holdings));
    expect(root.querySelectorAll('.files-table')).toHaveLength(1);
    expectPinnedMarkup('home-enhanced', root.innerHTML);
  });

  it('RetiredHomeSections_WithTheManifest_AreByteForByteTheirPinnedMarkup', () => {
    // On no page, and still pinned: the dial's marks, cited milestones and
    // caption controls are the largest piece of markup this module can emit.
    const root = document.createElement('div');
    renderRetiredHomeSections(root, enhanceHomeModel(defaultHomeModel(), holdingsFixture()));
    expect(root.querySelectorAll('.spandial.enhanced')).toHaveLength(1);
    expectPinnedMarkup('home-retired-sections', root.innerHTML);
  });
});

describe('v1 home static/JS parity', { tags: ['unit'] }, () => {
  it.each(['lookup-hero', 'files'])('StaticBaseline_The_%s_Section_SaysAndOffersWhatTheScriptRenders', (id) => {
    const jsRoot = document.createElement('div');
    renderHomeSections(jsRoot, defaultHomeModel());
    const staticDoc = new DOMParser().parseFromString(fs.readFileSync('site/v1/index.html', 'utf8'), 'text/html');
    const of = (scope: ParentNode): Element | null => scope.querySelector(`section[data-section="${id}"]`);
    expect(whatAReaderMeets(of(staticDoc)).words.length).toBeGreaterThan(1);
    expect(whatAReaderMeets(of(staticDoc))).toEqual(whatAReaderMeets(of(jsRoot)));
  });

  it('StaticBaseline_AsCommitted_CarriesNoSectionTheScriptWouldNotRender', () => {
    const staticDoc = new DOMParser().parseFromString(fs.readFileSync('site/v1/index.html', 'utf8'), 'text/html');
    expect([...staticDoc.querySelectorAll('#sections > section[data-section]')].map(s => s.getAttribute('data-section')))
      .toEqual([...HOME_SECTION_ORDER]);
  });

  // The chip-specific static/JS parity test that used to sit here is retired
  // (ADR 0022): the static chip is now GENERATED by the same renderStatic
  // (site/v1/chip.js) the browser site bar appends, so there is no second
  // implementation left to hold in parity. The cross-page single-source test
  // below still guards the committed stamped pages against a stale deploy.
});

// The dated-fact chip is a define-once primitive (issues #965, #966): the date +
// count are authored in ONE build-injected source (record-facts.js) and consumed
// by the single shared site-bar component, so no page re-authors the value. The
// static-HTML no-JS baselines mirror that source for crawler visibility; this is
// their backstop — every v1 page's static chip (text AND tooltip) must equal the
// single-source render, so a page drifting, or the source changing without a page
// restamped, fails loud. renderSiteBar with no facts reads the single source.
describe('v1 dated-fact chip — cross-page parity (single source)', { tags: ['unit'] }, () => {
  // Content-scanned, not hand-authored (issue #965 follow-up): the same test
  // helper the build stamp uses to decide which pages carry a chip, so a future
  // page that gains one is covered automatically rather than escaping the guard
  // because nobody remembered to add it to a list. 404.html carries no chip and
  // is correctly absent from the result.
  const V1_PAGES_WITH_CHIP = htmlPagesWithChip('site/v1');
  const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();

  it('EveryV1Page_StaticChipTextAndTooltip_MatchTheSingleBuildSource', () => {
    const bar = renderSiteBar('home'); // no facts passed: reads the single source
    const sourceChip = bar.querySelector('.chip.asof');
    const sourceText = norm(sourceChip?.textContent);
    const sourceTitle = norm(sourceChip?.getAttribute('title'));
    expect(sourceText, 'the single-source chip renders text').not.toBe('');
    expect(sourceTitle, 'the single-source chip renders a tooltip').not.toBe('');
    for (const page of assertNonEmpty(V1_PAGES_WITH_CHIP, 'v1 pages carrying a dated-fact chip')) {
      const doc = new DOMParser().parseFromString(fs.readFileSync(`site/v1/${page}`, 'utf8'), 'text/html');
      const chip = doc.querySelector('.chip.asof');
      expect(chip, `${page} carries a static dated-fact chip`).not.toBeNull();
      expect(norm(chip?.textContent), `${page} chip text drifted from the single source`).toBe(sourceText);
      expect(norm(chip?.getAttribute('title')), `${page} chip tooltip drifted from the single source`).toBe(sourceTitle);
    }
  });

  it('DatedFactChipTooltip_IsHonest_AndDropsTheFalseGeneratedFromThatSetClaim', () => {
    // The old tooltip falsely told every page it "was generated from that set"
    // (issue #965). The honest tooltip states the record's currency only.
    const title = renderSiteBar('home').querySelector('.chip.asof')?.getAttribute('title') ?? '';
    expect(title.toLowerCase()).not.toContain('generated from that set');
    expect(title).toContain('The newest file is dated');
  });
});

describe('v1 home span-dial geometry (pure)', { tags: ['unit'] }, () => {
  it('SpanDialGeometry_FullSpan_DrawsHistoryBreakAndDerivesHeldDivisions', () => {
    const geo = spanDialGeometry({ historyStartYear: 1903, heldStartYear: 2013, latestYear: 2026, latestLabel: '23 June 2026', count: 65 });
    expect(geo.render).toBe(true);
    expect(geo.showHistory).toBe(true);
    // Held divisions derive from the year span (2013→2026 = 13), never hardcoded.
    expect(geo.heldDivisions).toBe(13);
    expect(geo.needleLeft).toBe(100);
  });

  it('SpanDialGeometry_SingleDateRun_CollapsesWithoutDividingByZero', () => {
    // A held run of a single point (start === latest) and no earlier history:
    // the scale collapses to one cell, the history segment is dropped, and
    // nothing divides by zero.
    const geo = spanDialGeometry({ historyStartYear: 2026, heldStartYear: 2026, latestYear: 2026, latestLabel: '23 June 2026', count: 1 });
    expect(geo.render).toBe(true);
    expect(geo.showHistory).toBe(false);
    expect(geo.heldDivisions).toBe(1);
  });

  it('SpanDialGeometry_EmptyArchive_DoesNotRender', () => {
    // No publications held: nothing to draw. The caller omits the dial; the
    // readout row still carries the figures as text.
    const geo = spanDialGeometry({ historyStartYear: 1903, heldStartYear: 2013, latestYear: 2026, latestLabel: '23 June 2026', count: 0 });
    expect(geo.render).toBe(false);
  });

  it('SpanDialGeometry_HistoryNotBeforeHeldRun_DrawsNoBreak', () => {
    // When the earliest dated material does not predate the held run, there is
    // no gap to break across — the dense run is drawn on its own.
    const geo = spanDialGeometry({ historyStartYear: 2013, heldStartYear: 2013, latestYear: 2026, latestLabel: '23 June 2026', count: 65 });
    expect(geo.render).toBe(true);
    expect(geo.showHistory).toBe(false);
  });

  it('SpanDialGeometry_ReversedHeldRun_ThrowsRatherThanReadAsEmpty', () => {
    // Dated but reversed dates are a corruption, not the legitimate empty-
    // archive state — fail loud rather than collapse to an indistinguishable
    // render:false that would silently read as "nothing held".
    expect(() => spanDialGeometry({ historyStartYear: 1903, heldStartYear: 2026, latestYear: 2013, latestLabel: '23 June 2026', count: 65 }))
      .toThrow(/corrupt span dates/);
  });

  it('SpanDialGeometry_SingleDatePlusEarlierHistory_CollapsesRunButKeepsTheBreak', () => {
    // A single-point held run (start === latest) that STILL reaches back to
    // earlier history: the run collapses to one cell, but the history segment
    // and its scale break are kept, since 1903 genuinely predates the run.
    const geo = spanDialGeometry({ historyStartYear: 1903, heldStartYear: 2026, latestYear: 2026, latestLabel: '23 June 2026', count: 1 });
    expect(geo.render).toBe(true);
    expect(geo.showHistory).toBe(true);
    expect(geo.heldDivisions).toBe(1);
  });

  it('SpanDialGeometry_WithPublications_PositionsEachPipWithinTheHeldRunAndFlagsLatest', () => {
    const geo = spanDialGeometry({
      historyStartYear: 1903, heldStartYear: 2013, latestYear: 2026, latestLabel: '23 June 2026', count: 3,
      publications: [
        { vintage: '2013-09-06', kind: 'available-pool', letter: 'A', title: 't1', rows: 1, latest: false },
        { vintage: '2019-01-14', kind: 'register-snapshot', letter: 'R', title: 't2', rows: 1, latest: false },
        { vintage: '2026-06-23', kind: 'register-snapshot', letter: 'R', title: 't3', rows: 1, latest: true },
      ],
    });
    expect(geo.pips).toHaveLength(3);
    for (const p of geo.pips) {
      expect(p.leftPct).toBeGreaterThanOrEqual(0);
      expect(p.leftPct).toBeLessThanOrEqual(100);
    }
    // Position monotonic with vintage; the newest reads at (or near) the run end.
    expect(geo.pips[0].leftPct).toBeLessThan(geo.pips[2].leftPct);
    expect(geo.pips[2].latest).toBe(true);
  });

  it('SpanDialGeometry_WithMilestones_PlacesEachUpMarkerInItsSegment', () => {
    const geo = spanDialGeometry({
      historyStartYear: 1903, heldStartYear: 2013, latestYear: 2026, latestLabel: '23 June 2026', count: 1,
      publications: [{ vintage: '2026-06-23', kind: 'register-snapshot', letter: 'R', title: 't', rows: 1, latest: true }],
      milestones: [
        { start: '2018-10', end: '2018-10', range: false, label: 'M7 series opened October 2018', citation: 'c' },
        { start: '2016', end: '2017', range: true, label: 'system change', citation: 'c' },
      ],
    });
    expect(geo.milestones).toHaveLength(2);
    // Both fall in the held run (>= 2013), positioned within the axis.
    for (const m of geo.milestones) {
      expect(m.seg).toBe('held');
      expect(m.leftPct).toBeGreaterThanOrEqual(0);
      expect(m.leftPct).toBeLessThanOrEqual(100);
    }
    // The range milestone carries a non-zero span; the point one does not.
    const range = geo.milestones.find(m => m.range);
    expect((range?.endLeft ?? 0) - (range?.startLeft ?? 0)).toBeGreaterThan(0);
  });

  it('SpanDialGeometry_EmptyArchive_DrawsNoMarks', () => {
    // Nothing held: no reading, and so no marks — never marks on an absent axis.
    const geo = spanDialGeometry({
      historyStartYear: 1903, heldStartYear: 2013, latestYear: 2026, latestLabel: '23 June 2026', count: 0,
      publications: [{ vintage: '2020-01-01', kind: 'register-snapshot', letter: 'R', title: 't', rows: 1, latest: true }],
      milestones: [{ start: '2018-10', end: '2018-10', range: false, label: 'm', citation: 'c' }],
    });
    expect(geo.render).toBe(false);
    expect(geo.pips).toHaveLength(0);
    expect(geo.milestones).toHaveLength(0);
  });
});

describe('v1 home span-dial marks (pure helpers)', { tags: ['unit'] }, () => {
  it('FractionalYearOf_MonthAndDay_MoveTheValueWithinTheYear', () => {
    expect(fractionalYearOf('2018')).toBe(2018);
    expect(fractionalYearOf('2018-10')).toBeCloseTo(2018 + 9 / 12, 3);
    expect(fractionalYearOf('bad')).toBeNaN();
  });

  it('MilestoneRotationStart_SameSeed_IsDeterministicAndAlwaysInRange', () => {
    // The rotation is build-seeded, never Math.random: the same seed yields the
    // same start, and the index is always valid.
    expect(milestoneRotationStart(3, '2026-06-23')).toBe(milestoneRotationStart(3, '2026-06-23'));
    for (const seed of ['2026-06-23', '2013', 'x', '']) {
      const idx = milestoneRotationStart(3, seed);
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThan(3);
    }
    // No milestones: a safe zero rather than a modulo-by-zero.
    expect(milestoneRotationStart(0, 'seed')).toBe(0);
  });

  it('HumaniseIsoDate_FullDateOnly_ElseNull', () => {
    expect(humaniseIsoDate('2026-06-23')).toBe('23 June 2026');
    // Month-only or null never implies a day.
    expect(humaniseIsoDate('2021-04')).toBeNull();
    expect(humaniseIsoDate(null)).toBeNull();
  });

  it('SpanDialGeometry_CoDatedPublications_AssignDistinctStackDepthsAndSetMaxStack', () => {
    const geo = spanDialGeometry({
      historyStartYear: 1903, heldStartYear: 2013, latestYear: 2026, latestLabel: '23 June 2026', count: 4,
      publications: [
        { vintage: '2015-10-13', kind: 'available-pool', letter: 'A', title: 'a', rows: 1, latest: false },
        { vintage: '2015-10-13', kind: 'available-pool', letter: 'A', title: 'b', rows: 1, latest: false },
        { vintage: '2015-10-13', kind: 'available-pool', letter: 'A', title: 'c', rows: 1, latest: false },
        { vintage: '2026-06-23', kind: 'register-snapshot', letter: 'R', title: 'd', rows: 1, latest: true },
      ],
    });
    // The three co-dated pips take stacks 0,1,2 at one x; the lone one is stack 0.
    const collided = geo.pips.filter(p => p.vintage === '2015-10-13');
    expect(collided.map(p => p.stack).sort()).toEqual([0, 1, 2]);
    expect(geo.pips.find(p => p.vintage === '2026-06-23')?.stack).toBe(0);
    expect(geo.maxStack).toBe(3);
  });
});

describe('v1 home holdings manifest validation (untrusted input)', { tags: ['unit'] }, () => {
  it('ParseHoldings_WellFormedManifest_ReturnsATypedValue', () => {
    const h = parseHoldings(holdingsFixture());
    expect(h).not.toBeNull();
    expect(h?.count).toBe(4);
    expect(h?.publications).toHaveLength(4);
    expect(h?.milestones).toHaveLength(3);
  });

  it('ParseHoldings_JunkOrNonObject_ReturnsNull', () => {
    expect(parseHoldings(null)).toBeNull();
    expect(parseHoldings('not json')).toBeNull();
    expect(parseHoldings(42)).toBeNull();
    expect(parseHoldings([])).toBeNull(); // an array is not the manifest object
  });

  it('ParseHoldings_MissingOrWrongTypedKeys_ReturnsNull', () => {
    const base = holdingsFixture();
    // Missing count.
    const noCount: Record<string, unknown> = { ...base };
    delete noCount.count;
    expect(parseHoldings(noCount)).toBeNull();
    // Wrong-typed count.
    expect(parseHoldings({ ...base, count: '4' })).toBeNull();
    // publications not an array.
    expect(parseHoldings({ ...base, publications: {} })).toBeNull();
    // milestones not an array.
    expect(parseHoldings({ ...base, milestones: null })).toBeNull();
  });

  it('ParseHoldings_MalformedPublicationOrMilestone_ReturnsNull', () => {
    const base = holdingsFixture();
    // A publication whose rows is a string (the kind of shape a schema drift
    // would produce) fails the whole parse rather than mis-rendering.
    const badPub = { ...base, publications: [{ ...base.publications[0], rows: 'lots' }] };
    expect(parseHoldings(badPub)).toBeNull();
    // A milestone missing its citation.
    const badMile = { ...base, milestones: [{ start: '2018-10', end: '2018-10', range: false, label: 'x' }] };
    expect(parseHoldings(badMile)).toBeNull();
  });

  it('EnhanceHomeModel_FromManifest_DerivesCountSpanAndCarriesTheMarks', () => {
    const base = defaultHomeModel();
    const enhanced = enhanceHomeModel(base, holdingsFixture());
    // The count / span / newest-date become derived; the 1903 history horizon
    // stays the base constant the manifest does not carry.
    expect(enhanced.span.count).toBe(4);
    expect(enhanced.span.heldStartYear).toBe(2013);
    expect(enhanced.span.latestYear).toBe(2026);
    expect(enhanced.span.latestLabel).toBe('23 June 2026');
    expect(enhanced.span.historyStartYear).toBe(base.span.historyStartYear);
    expect(enhanced.span.publications).toHaveLength(4);
    expect(enhanced.span.milestones).toHaveLength(3);
    // The dated-fact chip's facts are derived too, so the surface stays coherent.
    expect(enhanced.facts.count).toBe(4);
    expect(enhanced.facts.date).toBe('23 June 2026');
  });

  it('EnhanceHomeModel_FromManifest_ProjectsTheAtAGlanceReadoutSoItCannotDesyncFromTheDial', () => {
    // Issue #965: the readout must read the SAME manifest the span dial uses, so
    // the two figures beside each other can never contradict.
    const enhanced = enhanceHomeModel(defaultHomeModel(), holdingsFixture());
    const cell = (k: string): { v: string; u: string } | undefined => enhanced.glance.find(c => c.k === k);
    expect(cell('publications')?.v).toBe('4'); // the manifest count, not the hand-authored 65
    expect(cell('publications')?.u).toBe('folded, 2013–2026');
    expect(cell('span held')?.v).toBe('13y');
    expect(cell('latest snapshot')?.v).toBe('2026-06-23');
    expect(cell('latest snapshot')?.u).toBe('June 2026');
    // The callsign total is not carried by the manifest, so its cell stays the
    // grounded, report-cited constant rather than being invented.
    expect(cell('callsigns')?.v).toBe(defaultHomeModel().glance.find(c => c.k === 'callsigns')?.v);
  });

  it('EnhanceHomeModel_ManifestMissingTheNewestFullDate_FallsBackHonestlyNotToAStaleConfidentNumber', () => {
    // Unhappy path: a manifest with no full newest date and no span years. The
    // readout falls back to the grounded base cells rather than emitting a
    // fabricated ISO or a NaN span.
    const base = defaultHomeModel();
    const thin = { ...holdingsFixture(), count: 2, heldStartYear: null, latestYear: null, latestDateIso: null };
    const enhanced = enhanceHomeModel(base, thin);
    const cell = (k: string): { v: string; u: string } | undefined => enhanced.glance.find(c => c.k === k);
    // The count still updates (the manifest carries it)…
    expect(cell('publications')?.v).toBe('2');
    // …but the span and snapshot fall back to the base, never NaN or "null".
    expect(cell('span held')?.v).not.toContain('NaN');
    expect(cell('latest snapshot')).toEqual(base.glance.find(c => c.k === 'latest snapshot'));
    expect(enhanced.facts.date).toBe(base.span.latestLabel);
  });

  // The callsign total and the sentence about the newest publication. After
  // the 22 September 2026 publication landed, the home page went on saying
  // "158,318 callsigns" and "(2026-06-23)" because both were written by hand.
  // The figures used here appear nowhere in the source.
  it('EnhanceHomeModel_ManifestNamesTheNewestRegister_ShowsItsRecordCountNotTheWrittenOne', () => {
    const base = defaultHomeModel();
    const enhanced = enhanceHomeModel(base, { ...holdingsFixture(), latestRegister: { vintage: '2027-03-05', records: 4323 } });

    expect(enhanced.glance.find(c => c.k === 'callsigns')?.v).toBe('4,323');
    expect(enhanced.glance.find(c => c.k === 'callsigns')?.v).not.toBe(base.glance.find(c => c.k === 'callsigns')?.v);
  });

  it('EnhanceHomeModel_ManifestNamesTheNewestRegister_RewritesTheNewestPublicationFact', () => {
    const base = defaultHomeModel();
    const enhanced = enhanceHomeModel(base, { ...holdingsFixture(), latestRegister: { vintage: '2027-03-05', records: 4323 } });
    const said = enhanced.fromTheRecord.map(f => `${f.headline} ${f.sentence}`).join(' ');

    expect(enhanced.fromTheRecord).toHaveLength(base.fromTheRecord.length);
    expect(enhanced.fromTheRecord[0].headline).toBe('4,323 callsigns');
    expect(enhanced.fromTheRecord[0].sentence).toContain('(2027-03-05)');
    expect(enhanced.fromTheRecord[0].sentence).toContain('4,323 callsigns');
    expect(said).not.toContain('158,318');
    expect(said).not.toContain('2026-06-23');
    // The facts that are not about the newest publication are untouched.
    expect(enhanced.fromTheRecord.slice(1)).toEqual(base.fromTheRecord.slice(1));
  });

  it('EnhanceHomeModel_ManifestNamesNoRegister_KeepsTheBaseFiguresRatherThanInventingOne', () => {
    const base = defaultHomeModel();
    const enhanced = enhanceHomeModel(base, { ...holdingsFixture(), latestRegister: null });

    expect(enhanced.glance.find(c => c.k === 'callsigns')).toEqual(base.glance.find(c => c.k === 'callsigns'));
    expect(enhanced.fromTheRecord).toEqual(base.fromTheRecord);
  });

  it('HomePage_WhenTheManifestArrives_RedrawsEverySectionThatNamedTheOldPublication', () => {
    // The page's defaults state a file count and no callsign total; the
    // manifest here holds four files and a register of 4,323, flagged on the
    // publication of the same date.
    const root = document.createElement('div');
    renderHomeSections(root, defaultHomeModel());
    const sectionText = (id: string): string => root.querySelector(`section[data-section="${id}"]`)?.textContent ?? '';
    const defaultCount = defaultHomeModel().facts.count;
    expect(sectionText('files')).toContain(`all ${defaultCount} files`);

    const fixture = holdingsFixture();
    remountManifestSections(root, enhanceHomeModel(defaultHomeModel(), {
      ...fixture,
      latestRegister: { vintage: '2026-06-23', records: 4323 },
    }));

    expect(sectionText('files')).toContain('all 4 files');
    expect(sectionText('files')).toContain('with 4,323 callsigns');
    expect(sectionText('files')).not.toContain(`all ${defaultCount} files`);
    // Still one section per id, in the original order.
    expect([...root.querySelectorAll('section[data-section]')].map(s => s.getAttribute('data-section'))).toEqual([...HOME_SECTION_ORDER]);
  });

  it('ManifestDerivedSections_AreAllRegistered_SoARemountCannotSkipOneSilently', () => {
    for (const id of MANIFEST_DERIVED_SECTIONS) expect(HOME_SECTION_REGISTRY[id], id).toBeDefined();
    expect(MANIFEST_DERIVED_SECTIONS.length).toBeGreaterThan(0);
  });

  it('ParseHoldings_ManifestWithTheNewestRegister_CarriesItThrough', () => {
    const h = parseHoldings({ ...holdingsFixture(), latestRegister: { vintage: '2027-03-05', records: 4323 } });

    expect(h?.latestRegister).toEqual({ vintage: '2027-03-05', records: 4323 });
  });

  it('ParseHoldings_ManifestFromBeforeTheFieldExisted_ReadsAsNoRegisterNamed', () => {
    // A cached manifest from an earlier deploy must still parse.
    expect(parseHoldings(holdingsFixture())?.latestRegister).toBeNull();
  });

  it('ParseHoldings_MalformedNewestRegister_ReturnsNull', () => {
    expect(parseHoldings({ ...holdingsFixture(), latestRegister: { vintage: '2027-03-05', records: 'many' } })).toBeNull();
    expect(parseHoldings({ ...holdingsFixture(), latestRegister: { records: 4323 } })).toBeNull();
    expect(parseHoldings({ ...holdingsFixture(), latestRegister: 'yes' })).toBeNull();
    expect(parseHoldings({ ...holdingsFixture(), latestRegister: { vintage: '2027-03-05', records: -1 } })).toBeNull();
    expect(parseHoldings({ ...holdingsFixture(), latestRegister: { vintage: '2027-03-05', records: 1.5 } })).toBeNull();
  });
});

describe('v1 home "from the record" rotation (issue #965)', { tags: ['ui'] }, () => {
  const lead = (seed: string): string => {
    const model = { ...defaultHomeModel(), rotationSeed: seed };
    const host = document.createElement('section');
    HOME_SECTION_REGISTRY['from-the-record'].mount(host, model);
    return host.querySelector('.big')?.textContent ?? '';
  };

  it('FromTheRecord_BuildSeed_SelectsADeterministicLeadThatVariesWithTheSeed', () => {
    // The footer promises the lead changes as the record grows, when the
    // newest publication changes — never merely "on each rebuild" (an ordinary
    // rebuild with the same newest date must show the same lead). The seeded
    // rotation makes that claim true: deterministic for a given seed, and
    // moving only when the seed (the holdings date) itself changes. Three
    // distinct seeds map to the three distinct notable details.
    expect(lead('x')).toBe(lead('x'));
    const leads = new Set([lead('x'), lead('y'), lead('z')]);
    expect(leads.size).toBe(3);
  });

  it('FromTheRecordFooter_RenderedCopy_MatchesTheRegistryAndNeverClaimsPerRebuildRotation', () => {
    // The footer copy (issue #965 follow-up) must be true to the actual
    // mechanism: the rotation seed is the newest held publication date, which
    // only changes when a new publication lands — not on every rebuild.
    const model = defaultHomeModel();
    const host = document.createElement('section');
    HOME_SECTION_REGISTRY['from-the-record'].mount(host, model);
    const footer = host.querySelector('.rot-foot')?.textContent ?? '';
    expect(footer).toBe(V1_COPY.home.fromTheRecordFoot);
    expect(footer).toContain('newest publication changes');
    expect(footer).toContain('not on every rebuild');
    expect(footer.toLowerCase()).not.toBe('selection rotates at build time – a different notable detail leads on each rebuild.');
  });
});

describe('v1 callsign sections', { tags: ['ui'] }, () => {
  it('CallsignSectionOrder_EveryId_HasARegistryEntryAndViceVersa', () => {
    expect(Object.keys(CALLSIGN_SECTION_REGISTRY).sort()).toEqual([...CALLSIGN_SECTION_ORDER].sort());
  });

  it('RenderCallsignSections_UnregisteredId_ThrowsRatherThanEmitAGap', () => {
    const root = document.createElement('div');
    expect(() => renderCallsignSections(root, cm({ found: false }), ['not-a-section'])).toThrow(/no registered section/);
  });

  it('RenderCallsignSections_NotFoundModel_RendersTheNoRecordCallout', () => {
    // The fast-answer callout states the non-observation without claiming anything
    // about the register.
    const root = document.createElement('div');
    renderCallsignSections(root, cm({ found: false, key: 'ZZ9ZZZ' }));
    expect(root.querySelector('.callout')?.textContent).toContain('No record for ZZ9ZZZ');
  });

  it('RenderCallsignSections_NoRecordLookup_SuppressesTheRecordDependentSections', () => {
    // A no-record lookup (e.g. ZZ9ZZZ) must NOT render the evidence instrument
    // or the event timeline beneath the no-record card — an empty axis reads as
    // broken and undercuts the clean message (issue #921, A4). ZZ9ZZZ is not of
    // a UK callsign's shape, so it has no parts to draw either, and the card
    // stands alone. A miss whose text does have parts is the next test.
    const root = document.createElement('div');
    renderCallsignSections(root, cm({ found: false, key: 'ZZ9ZZZ' }));
    expect(root.querySelector('section[data-section="fast-answer"]')).not.toBeNull();
    expect(root.querySelector('section[data-section="the-evidence-dial"]')).toBeNull();
    expect(root.querySelector('section[data-section="event-timeline"]')).toBeNull();
    expect(root.querySelector('section[data-section="anatomy"]')).toBeNull();
    // No dangling axis, dial or non-observation copy for a callsign with no record.
    expect(root.querySelector('.scale')).toBeNull();
    expect(root.textContent ?? '').not.toContain('The Ofcom files give no licensing dates for this callsign.');
  });

  it('RenderCallsignSections_NoRecordLookupWhoseTextHasParts_ShowsThePartsAndStillNoDatesOrFiles', () => {
    // What a callsign's own text says needs no record (issue #1232, which
    // reverses the part of A4 that kept the anatomy off a miss). The sections
    // that need a record stay off.
    const root = document.createElement('div');
    renderCallsignSections(root, cm({
      found: false, key: 'G3ZZ',
      anatomy: [{ chars: 'G', name: 'Prefix', meaning: 'a prefix' }, { chars: '3', name: 'Digit', meaning: 'a digit' }, { chars: 'ZZ', name: 'Suffix', meaning: 'a suffix' }],
    }));
    const anatomy = root.querySelector('section[data-section="anatomy"]');
    expect([...(anatomy?.querySelectorAll('.anat .p .g') ?? [])].map((g) => g.textContent)).toEqual(['G', '3', 'ZZ']);
    expect(anatomy?.textContent).toContain('read from its text alone');
    expect(root.querySelector('section[data-section="event-timeline"]')).toBeNull();
    expect(root.querySelector('section[data-section="file-listing"]')).toBeNull();
    expect(root.querySelector('section[data-section="noted"]')).toBeNull();
    expect(root.textContent ?? '').not.toContain('The Ofcom files give no licensing dates for this callsign.');
  });

  it('RenderCallsignSections_ResolvedRecord_StillShowsTheDatesAndAnatomy', () => {
    // The counterpart to the suppression: a resolved record renders the full set,
    // so the suppression only ever fires on a genuine miss (issue #921, A4).
    const root = document.createElement('div');
    renderCallsignSections(root, cm({
      found: true, key: 'M7TEE',
      anatomy: [{ chars: 'M7', name: 'prefix', meaning: 'a prefix' }],
      dial: { hasEvents: true, events: [{ day: '2018-10-18', label: 'licence issued', state: false, assertedBy: [] }], sightings: [{ vintage: '2026-06-23' }] },
    }));
    expect(root.querySelector('section[data-section="event-timeline"]')).not.toBeNull();
    expect(root.querySelector('section[data-section="anatomy"]')).not.toBeNull();
    expect(root.querySelector('.dates-line')).not.toBeNull();
    // The retired year-axis dial is not part of the full set.
    expect(root.querySelector('section[data-section="the-evidence-dial"], .scale')).toBeNull();
  });

  it('RenderCallsignSections_FoundButNoDatedEvidence_SaysSoOnceUnderDates', () => {
    // A resolved record with no event-time claim reads the non-observation
    // copy, never "no evidence" - and once, now that the dial does not repeat it.
    const root = document.createElement('div');
    renderCallsignSections(root, cm({ found: true }));
    const timeline = root.querySelector('section[data-section="event-timeline"]')?.textContent ?? '';
    expect(timeline).toContain('The Ofcom files give no licensing dates for this callsign.');
    expect((root.textContent ?? '').split('The Ofcom files give no licensing dates for this callsign.')).toHaveLength(2);
    const dial = document.createElement('div');
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(dial, cm({ found: true }));
    expect(dial.textContent).toContain('The Ofcom files give no licensing dates for this callsign.');
  });

  it('EvidenceDial_WhenMounted_RendersBothBitemporalGlossesVerbatim', () => {
    const root = document.createElement('div');
    const model = cm({
      series: 'M7',
      dial: {
        events: [{ day: '2021-04-16', label: 'licence issued', state: false, assertedBy: [] }],
        sightings: [{ vintage: '2021-06-15' }, { vintage: '2026-06-23' }],
        findings: [{ statement: 'One licence: originated 2021-04-16, still allocated', caveats: ['earliest surviving date, not “the true original”'] }],
        hasEvents: true,
      },
    });
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, model);
    const text = root.textContent ?? '';
    expect(text).toContain(EVENT_TIME_GLOSS);
    expect(text).toContain(ASSERTION_TIME_GLOSS);
  });

  it('EvidenceDial_WhenSeriesIntroPresent_RendersTheSeriesIntroductionContextMarker', () => {
    const root = document.createElement('div');
    const model = cm({
      series: 'M7', seriesIntro: '2018-10',
      dial: { events: [{ day: '2021-04-16', label: 'licence issued', state: false, assertedBy: [] }], sightings: [{ vintage: '2026-06-23' }], hasEvents: true },
    });
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, model);
    // Record-scoped, series-level wording: names when the SERIES opened, with
    // the month rendered for readers — never a claim about this record.
    expect(root.querySelector('.dial-context')?.textContent).toContain('M7 series opened October 2018');
  });

  it('EvidenceDial_WhenSeriesIntroCitationPresent_RendersItAsAnAssertedByFoldLikeEveryOtherRailRow', () => {
    // Issue #954: the series-opened row must not state its fact without a
    // source, once meta.json carries the citation. nrows is per-claim (this
    // series' own introduction is asserted by exactly its own CSV row), like
    // every other AssertedBy entry — never the file's total row count, which
    // would overstate every series' citation alike.
    const root = document.createElement('div');
    const model = cm({
      series: 'M7', seriesIntro: '2018-10',
      seriesIntroSource: { title: 'reference-data/prefix-formats.csv', href: '', vintage: null, nrows: 1 },
      dial: { events: [{ day: '2021-04-16', label: 'licence issued', state: false, assertedBy: [] }], sightings: [{ vintage: '2026-06-23' }], hasEvents: true },
    });
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, model);
    const context = root.querySelector('.dial-context');
    const fold = context?.querySelector('details.evt-assert');
    expect(fold).not.toBeNull();
    expect(fold?.textContent).toContain('reference-data/prefix-formats.csv');
    // A single asserting row renders the file title alone, with no row-count
    // suffix (the count would only earn its place past one row).
    expect(fold?.textContent).not.toContain('rows');
  });

  it('EvidenceDial_WhenSeriesIntroCitationMissing_RendersTheRowHonestlyWithNoFoldRatherThanFabricateASource', () => {
    // Issue #954, unhappy path: an older cached meta.json (or the event axis
    // not loaded) carries seriesIntro without seriesIntroSource. The context
    // row must still render its plain-text fact, but with no asserted-by fold
    // rather than inventing a citation.
    const root = document.createElement('div');
    const model = cm({
      series: 'M7', seriesIntro: '2018-10', seriesIntroSource: null,
      dial: { events: [{ day: '2021-04-16', label: 'licence issued', state: false, assertedBy: [] }], sightings: [{ vintage: '2026-06-23' }], hasEvents: true },
    });
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, model);
    const context = root.querySelector('.dial-context');
    expect(context?.textContent).toContain('M7 series opened October 2018');
    expect(context?.querySelector('details.evt-assert')).toBeNull();
  });

  it('EvidenceDial_WhenSeriesIntroAbsent_OmitsTheContextMarker', () => {
    const root = document.createElement('div');
    const model = cm({
      series: 'M7', seriesIntro: null,
      dial: { events: [{ day: '2021-04-16', label: 'licence issued', state: false, assertedBy: [] }], sightings: [{ vintage: '2026-06-23' }], hasEvents: true },
    });
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, model);
    expect(root.querySelector('.dial-context')).toBeNull();
  });

  it('EvidenceDial_Findings_RenderTheEngineStatementVerbatim', () => {
    const root = document.createElement('div');
    const statement = 'One licence: originated 2021-04-16, still allocated';
    const model = cm({
      series: 'M7',
      dial: { events: [{ day: '2021-04-16', label: 'licence issued', state: false, assertedBy: [] }], findings: [{ statement, caveats: [] }], hasEvents: true },
    });
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, model);
    expect(root.textContent).toContain(statement);
    // Never a bare rule badge: the statement text is present, not just a tag.
    expect(root.querySelector('.dial-finding')?.textContent).toContain(statement);
  });

  it('EvidenceDial_BookkeepingOnlyRecord_ReadsAsSystemPresenceNotNoEvidence', () => {
    const root = document.createElement('div');
    const model = cm({ dial: { hasEvents: false, hasBookkeeping: true } });
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, model);
    const text = root.textContent ?? '';
    expect(text).toContain('The only dates the Ofcom files give for this callsign are record-keeping ones');
    expect(text).not.toContain('The Ofcom files give no licensing dates for this callsign.');
  });

  it('EvidenceDial_CrossVintageDisagreement_ShowsBothCampsAndAdjudicatesNeither', () => {
    const root = document.createElement('div');
    const model = cm({
      dial: {
        hasEvents: true,
        events: [{ day: '2021-02-23', label: 'licence-version start', state: false, assertedBy: [] }],
        disagreements: [{
          kindLabel: 'licence-version start',
          camps: [
            { day: '1977-07-09', datasets: [{ title: 'entry-a register', href: '#', vintage: '2020-05-01' }] },
            { day: '2021-02-23', datasets: [{ title: 'entry-b register', href: '#', vintage: '2021-06-01' }] },
          ],
        }],
      },
    });
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, model);
    const text = root.querySelector('.dial-disagree')?.textContent ?? '';
    expect(text).toContain('9 July 1977');
    expect(text).toContain('23 February 2021');
    expect(text).toContain('entry-a register');
    expect(text).toContain('entry-b register');
  });

  it('EvidenceDial_HighlightControl_DimsTheOtherClock', () => {
    const root = document.createElement('div');
    const model = cm({
      dial: { events: [{ day: '2021-04-16', label: 'issued', state: false, assertedBy: [] }], sightings: [{ vintage: '2026-06-23' }], hasEvents: true },
    });
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, model);
    const buttons = [...root.querySelectorAll('.dial-ctl button')];
    expect(buttons).toHaveLength(3);
    const scale = root.querySelector('.scale');
    (buttons[1] as HTMLButtonElement).click(); // Event only
    expect(scale?.classList.contains('dim-assert')).toBe(true);
    (buttons[2] as HTMLButtonElement).click(); // Assertion only
    expect(scale?.classList.contains('dim-event')).toBe(true);
  });

  it('EvidenceDial_WhenMultipleEventsShareADay_RendersACentredStackNamingEachEventNotACount', () => {
    // The M7TEE case: three events all dated 2018-10-18 must not overprint at an
    // identical x. Behaviour change (issue #921): the rejected "3 events · date"
    // count teaser is replaced by a centred vertical stack — every event named
    // on its own row in record order, the shared day shown once, nothing to
    // hunt for.
    const root = document.createElement('div');
    const model = cm({
      dial: {
        hasEvents: true,
        events: [
          { day: '2018-10-18', label: 'licence issued', state: false, assertedBy: [] },
          { day: '2018-10-18', label: 'licence-version start', state: false, assertedBy: [] },
          { day: '2018-10-18', label: 'callsign first recorded', state: false, assertedBy: [] },
        ],
        sightings: [{ vintage: '2026-06-23' }],
      },
    });
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, model);
    const eventMarkers = [...root.querySelectorAll('.scale .ev:not(.state)')];
    expect(eventMarkers).toHaveLength(1);
    // Each event is named on its own stack row, in record order.
    const rows = [...eventMarkers[0].querySelectorAll('.vstack .r')].map((r) => r.textContent);
    expect(rows).toEqual(['licence issued', 'licence-version start', 'callsign first recorded']);
    // The shared day is shown once, and there is no count teaser.
    expect(eventMarkers[0].querySelector('.vstack .d')?.textContent).toBe('2018-10-18');
    expect(eventMarkers[0].textContent ?? '').not.toContain('3 events');
    // No plain single-line caption is emitted when the day stacks.
    expect(eventMarkers[0].querySelector('.cap')).toBeNull();
  });

  it('EvidenceDial_WhenFourEventsShareADay_RendersAllFourStackRows', () => {
    // Tall stacks are accepted (the observed visible maximum is four).
    const root = document.createElement('div');
    const model = cm({
      dial: {
        hasEvents: true,
        events: [
          { day: '2019-06-05', label: 'licence issued', state: false, assertedBy: [] },
          { day: '2019-06-05', label: 'licence original start', state: false, assertedBy: [] },
          { day: '2019-06-05', label: 'licence-version start', state: false, assertedBy: [] },
          { day: '2019-06-05', label: 'record created', state: false, assertedBy: [] },
        ],
        sightings: [{ vintage: '2026-06-23' }],
      },
    });
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, model);
    const rows = [...root.querySelectorAll('.scale .ev:not(.state) .vstack .r')].map((r) => r.textContent);
    expect(rows).toHaveLength(4);
  });

  it('EvidenceDial_WhenSingleEventOnADay_RendersTheEventLabelNotAClusterCount', () => {
    const root = document.createElement('div');
    const model = cm({
      dial: { hasEvents: true, events: [{ day: '2021-04-16', label: 'licence issued — foundation', state: false, assertedBy: [] }], sightings: [{ vintage: '2026-06-23' }] },
    });
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, model);
    const eventMarkers = [...root.querySelectorAll('.scale .ev:not(.state)')];
    expect(eventMarkers).toHaveLength(1);
    const cap = eventMarkers[0].querySelector('.cap')?.textContent ?? '';
    expect(cap).toContain('licence issued');
    expect(cap).not.toContain('1 events');
  });

  it('EvidenceDial_WhenRecordHasCurrentStatus_EmitsStateNode', () => {
    const root = document.createElement('div');
    const model = cm({
      latest: { statuses: ['Allocated'], products: [], types: [], dataset: { title: 't', vintage: '2026-06-23', href: '#' } },
      dial: { hasEvents: true, events: [{ day: '2018-10-18', label: 'licence issued', state: false, assertedBy: [] }], sightings: [{ vintage: '2026-06-23' }] },
    });
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, model);
    const stateMarker = root.querySelector('.scale .ev.state');
    expect(stateMarker).not.toBeNull();
    const cap = stateMarker?.querySelector('.cap')?.textContent ?? '';
    expect(cap).toContain('Allocated');
    expect(cap).toContain('current state');
  });

  it('EvidenceDial_WhenRecordHasNoStatus_OmitsTheStateNode', () => {
    // A resolved record whose latest snapshot carries no status: no terminus,
    // and no crash.
    const root = document.createElement('div');
    const model = cm({
      latest: null,
      dial: { hasEvents: true, events: [{ day: '2018-10-18', label: 'licence issued', state: false, assertedBy: [] }], sightings: [{ vintage: '2026-06-23' }] },
    });
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, model);
    expect(root.querySelector('.scale .ev.state')).toBeNull();
  });

  it('EvidenceDial_Legend_NamesEachMarkerTypeThatIsDrawn', () => {
    // A2 (issue #921): the instrument is conceptually opaque without a legend.
    // Every marker type actually drawn is named in plain English, so a first-time
    // reader can decode the dial without inferring the vocabulary from prose.
    const root = document.createElement('div');
    const model = cm({
      latest: { statuses: ['Allocated'], products: [], types: [], dataset: { title: 'Ofcom register snapshot', vintage: '2026-06-23', href: '#' } },
      dial: {
        hasEvents: true,
        events: [{ day: '2018-10-18', label: 'licence issued', state: false, assertedBy: [] }],
        sightings: [{ vintage: '2026-06-23', title: 'Ofcom register snapshot' }],
      },
    });
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, model);
    const legend = root.querySelector('.dial-legend');
    expect(legend).not.toBeNull();
    const text = legend?.textContent ?? '';
    expect(text).toContain('an event');
    expect(text).toContain('a sighting');
    expect(text).toContain('current state');
  });

  it('EvidenceDial_Legend_NamesTheTintedKindsPresentBesideASwatch', () => {
    // The legend is the home for the stable kind-tint scheme (A2): each tinted
    // kind present is named beside a swatch keyed to its hue, so the colour scheme
    // becomes learnable and colour is never the sole cue.
    const root = document.createElement('div');
    const model = cm({
      dial: {
        hasEvents: true,
        events: [{ day: '2018-10-18', label: 'licence issued', kindId: 'licence-issued', state: false, assertedBy: [] }],
        sightings: [{ vintage: '2026-06-23' }],
      },
    });
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, model);
    const swatch = root.querySelector('.dial-legend .dl-sw[data-kind="licence-issued"]');
    expect(swatch).not.toBeNull();
    expect(root.querySelector('.dial-legend')?.textContent ?? '').toContain('licence issued');
  });

  it('EvidenceDial_LegendDisputedEntry_AppearsOnlyWhenClaimsAreDisputed', () => {
    // The disputed (hollow) marker is decoded only when the record actually holds
    // a disputed claim, so the legend never names a marker type that is not drawn.
    const undisputed = document.createElement('div');
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(undisputed, cm({
      dial: { hasEvents: true, events: [{ day: '2018-10-18', label: 'licence issued', state: false, assertedBy: [] }], sightings: [{ vintage: '2026-06-23' }] },
    }));
    expect(undisputed.querySelector('.dial-legend')?.textContent ?? '').not.toContain('disputed');

    const disputed = document.createElement('div');
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(disputed, cm({
      dial: {
        hasEvents: true,
        events: [{ day: '2021-02-23', label: 'licence-version start', kindId: 'licence-version-original-start', state: false, assertedBy: [] }],
        sightings: [{ vintage: '2026-06-23' }],
        disagreements: [{
          kindLabel: 'licence-version start',
          camps: [
            { day: '1977-07-09', datasets: [{ title: 'entry-a register', href: '#', vintage: '2020-05-01' }] },
            { day: '2021-02-23', datasets: [{ title: 'entry-b register', href: '#', vintage: '2021-06-01' }] },
          ],
        }],
      },
    }));
    expect(disputed.querySelector('.dial-legend')?.textContent ?? '').toContain('disputed');
  });

  it('EvidenceDial_MicroExample_AppearsInTheFramingCopy', () => {
    const root = document.createElement('div');
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, cm({
      dial: { hasEvents: true, events: [{ day: '2018-10-18', label: 'licence issued', state: false, assertedBy: [] }], sightings: [{ vintage: '2026-06-23' }] },
    }));
    const example = root.querySelector('.dial-example');
    expect(example).not.toBeNull();
    // The worked example reads one diamond and one pip so the two clocks are
    // concrete, not abstract.
    expect(example?.textContent ?? '').toContain('a diamond above the axis');
    expect(example?.textContent ?? '').toContain('a pip below');
  });

  it('EvidenceDial_SingleEventMarker_CarriesATooltipNamingKindAndDate', () => {
    // Every marker carries a tooltip and its accessible equivalent (A2): a bare
    // unlabelled dot yields nothing on hover and nothing to assistive tech.
    const root = document.createElement('div');
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, cm({
      dial: { hasEvents: true, events: [{ day: '2021-04-16', label: 'licence issued — foundation', state: false, assertedBy: [] }], sightings: [{ vintage: '2026-06-23' }] },
    }));
    const marker = root.querySelector('.scale .ev:not(.state)');
    expect(marker?.getAttribute('title')).toBe('licence issued — foundation · 2021-04-16');
    expect(marker?.getAttribute('aria-label')).toBe('licence issued — foundation · 2021-04-16');
  });

  it('EvidenceDial_SightingMarker_CarriesATooltipNamingThePublicationAndVintage', () => {
    const root = document.createElement('div');
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, cm({
      dial: { hasEvents: true, events: [{ day: '2021-04-16', label: 'licence issued', state: false, assertedBy: [] }], sightings: [{ vintage: '2026-06-23', title: 'Ofcom register snapshot' }] },
    }));
    const pip = root.querySelector('.scale .si');
    const title = pip?.getAttribute('title') ?? '';
    expect(title).toContain('Ofcom register snapshot');
    expect(title).toContain('2026-06-23');
    expect(pip?.getAttribute('aria-label')).toBe(title);
  });

  it('EvidenceDial_SightingMarkerWithoutAPublicationTitle_FallsBackToTheVintageAlone', () => {
    const root = document.createElement('div');
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, cm({
      dial: { hasEvents: true, events: [{ day: '2021-04-16', label: 'licence issued', state: false, assertedBy: [] }], sightings: [{ vintage: '2026-06-23' }] },
    }));
    const title = root.querySelector('.scale .si')?.getAttribute('title') ?? '';
    expect(title).toContain('2026-06-23');
  });

  it('EvidenceDial_MarkersAtTheAxisExtremes_AnchorTheirCaptionInwardToAvoidOverflow', () => {
    // On a wide axis the leftmost event and the rightmost state terminus fall in
    // the edge bands, so their captions anchor inward (data-edge) rather than
    // overflow the scale (issue #921 polish).
    const root = document.createElement('div');
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, cm({
      latest: { statuses: ['Allocated'], products: [], types: [], dataset: { title: 'Ofcom register snapshot', vintage: '2026-06-23', href: '#' } },
      dial: {
        hasEvents: true,
        sightings: [{ vintage: '2026-06-23' }],
        events: [
          { day: '1977-07-09', label: 'old event', state: false, assertedBy: [] },
          { day: '2026-01-01', label: 'recent event', state: false, assertedBy: [] },
        ],
      },
    }));
    expect(root.querySelector('.scale .ev:not(.state)')?.getAttribute('data-edge')).toBe('l');
    expect(root.querySelector('.scale .ev.state')?.getAttribute('data-edge')).toBe('r');
  });

  it('EvidenceDial_StateNode_CarriesATooltipNamingTheStatusAndDate', () => {
    const root = document.createElement('div');
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, cm({
      latest: { statuses: ['Allocated'], products: [], types: [], dataset: { title: 'Ofcom register snapshot', vintage: '2026-06-23', href: '#' } },
      dial: { hasEvents: true, events: [{ day: '2018-10-18', label: 'licence issued', state: false, assertedBy: [] }], sightings: [{ vintage: '2026-06-23' }] },
    }));
    const state = root.querySelector('.scale .ev.state');
    const title = state?.getAttribute('title') ?? '';
    expect(title).toContain('Allocated');
    expect(title).toContain('2026-06-23');
    expect(state?.getAttribute('aria-label')).toBe(title);
  });

  // The dates read down the page as a line of days, oldest first: each day
  // once, then what the files date to it and which files say so.
  const days = (root: ParentNode): Element[] => [...root.querySelectorAll('.dates-line > .dates-day')];
  const whens = (root: ParentNode): (string | null | undefined)[] => days(root).map((d) => d.querySelector(':scope > .when')?.textContent);
  const entries = (root: ParentNode): Element[] => [...root.querySelectorAll('.dates-line .dates-event')];
  const whats = (root: ParentNode): (string | null | undefined)[] => entries(root).map((e) => e.querySelector('.what')?.textContent);
  const gaps = (root: ParentNode): (string | null)[] => [...root.querySelectorAll('.dates-line > .dates-gap')].map((g) => g.textContent);
  const lineOf = (events: { day: string, label: string, kindId?: string }[]): HTMLElement => {
    const root = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, cm({ dial: { hasEvents: true, events: events.map((e) => ({ ...e, state: false, assertedBy: [] })) } }));
    return root;
  };

  it('Dates_ForARecordWithDatedEvents_IsALineOfDaysHeadedDatesWithOneEntryPerDate', () => {
    // The section is a list in date order: the day, what the date is, and which
    // files give it. No table, no axis tag, and no heading that needs decoding.
    const root = document.createElement('div');
    const asserted = [{ title: 'Ofcom register snapshot', href: '#', vintage: '2026-06-23', nrows: 1 }];
    const model = cm({
      dial: {
        hasEvents: true,
        events: [
          { day: '2018-10-18', label: 'licence issued', kindId: 'licence-issued', state: false, assertedBy: asserted },
          { day: '2021-03-02', label: 'licence cancelled', kindId: 'licence-cancelled', state: false, assertedBy: [...asserted, ...asserted] },
        ],
      },
    });
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, model);
    expect(root.querySelector('h2')?.textContent).toBe('Dates');
    expect(root.querySelector('.dates-line')?.tagName).toBe('OL');
    expect(root.querySelector('table')).toBeNull();
    expect(whens(root)).toEqual(['18 October 2018', '2 March 2021']);
    expect(whats(root)).toEqual(['Licence issued', 'Licence cancelled']);
    // With no column heading to say what the files are doing there, each
    // fold says it itself.
    expect(entries(root).map((e) => e.querySelector('.evt-assert summary')?.textContent)).toEqual(['1 file says so', '2 files say so']);
    // Under five years apart: the line runs unbroken.
    expect(gaps(root)).toEqual([]);
    expect(root.querySelector('.timeline')).toBeNull();
    expect(root.textContent).not.toContain('event-time');
    expect(root.textContent).not.toContain('what happened');
  });

  it('Dates_ForAnEventKindWithNoPlainName_KeepsTheNameTheDataGivesIt', () => {
    const root = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, cm({ dial: { hasEvents: true, events: [{ day: '2024-10-01', label: 'attribute addendum', kindId: 'not-a-known-kind', state: false, assertedBy: [] }] } }));
    expect(whats(root)).toEqual(['attribute addendum']);
  });

  // A substantial gap breaks the line and says how long it is. Known answers,
  // decided before the first run: whole years between the two dates, and a
  // break at five or more. 1 January 2000 to 31 December 2004 is four whole
  // years; to 1 January 2005 is five; to 2 March 2023 is twenty-three.
  it('Dates_WhenTwoDatesAreFiveOrMoreYearsApart_BreaksTheLineAndSaysHowLong', () => {
    const issued = { day: '2000-01-01', label: 'licence issued', kindId: 'licence-issued' };
    const cancelled = (day: string) => ({ day, label: 'licence cancelled', kindId: 'licence-cancelled' });
    expect(gaps(lineOf([issued, cancelled('2004-12-31')]))).toEqual([]);
    expect(gaps(lineOf([issued, cancelled('2005-01-01')]))).toEqual(['5 years']);
    expect(gaps(lineOf([issued, cancelled('2023-03-02')]))).toEqual(['23 years']);
    // The break sits between the two days it separates, and only there.
    const root = lineOf([issued, cancelled('2001-06-01'), { day: '2023-03-02', label: 'licence issued', kindId: 'licence-issued' }]);
    expect([...(root.querySelector('.dates-line')?.children ?? [])].map((li) => li.className)).toEqual(['dates-day', 'dates-day', 'dates-gap', 'dates-day']);
    expect(gaps(root)).toEqual(['21 years']);
  });

  it('Dates_WhenADateIsOnlyAYearOrAMonth_SaysTheGapIsApproximate', () => {
    // A year alone could be any day in it, so the length is not exact: it is
    // counted on what both dates share, and said to be about that.
    const start = (day: string) => ({ day, label: 'licence issued', kindId: 'licence-issued' });
    const end = (day: string) => ({ day, label: 'licence cancelled', kindId: 'licence-cancelled' });
    expect(gaps(lineOf([start('1964'), end('1990-06-30')]))).toEqual(['about 26 years']);
    expect(gaps(lineOf([start('1964-08'), end('1990-06-30')]))).toEqual(['about 25 years']);
    expect(gaps(lineOf([start('1964-08'), end('1969-07')]))).toEqual([]);
    expect(gaps(lineOf([start('1964-08'), end('1969-08')]))).toEqual(['about 5 years']);
  });

  it('Dates_WhenAValueIsNotADate_DrawsNoGapBesideIt', () => {
    // Nothing can be counted from a value that is not a date.
    const root = lineOf([{ day: '1964-05-01', label: 'licence issued', kindId: 'licence-issued' }, { day: 'unknown', label: 'licence cancelled', kindId: 'licence-cancelled' }, { day: '2018-13-45', label: 'licence cancelled', kindId: 'licence-cancelled' }]);
    expect(gaps(root)).toEqual([]);
    expect(whens(root)).toEqual(['1 May 1964', '2018-13-45', 'unknown']);
  });

  it('Dates_ForAnEventNoFileIsNamedFor_SaysSoRatherThanLeavingTheCellEmpty', () => {
    const root = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, cm({ dial: { hasEvents: true, events: [{ day: '2018-10-18', label: 'licence issued', kindId: 'licence-issued', state: false, assertedBy: [] }] } }));
    const cell = root.querySelector('.dates-line .dates-event .files');
    expect(cell?.textContent).toBe('No file named');
    expect(cell?.querySelector('details')).toBeNull();
  });

  it('Dates_ForAStartDate_SaysItIsTheEarliestThatSurvivesNotNecessarilyTheOriginal', () => {
    // The plain row names drop the caveat the data's own labels carry, so the
    // section says it once beneath the table - and only where a start date is shown.
    const withStart = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(withStart, cm({ dial: { hasEvents: true, events: [{ day: '2018-10-18', label: 'licence original start — the earliest surviving in the asserting vintage', kindId: 'licence-original-start', state: false, assertedBy: [] }] } }));
    expect(whats(withStart)).toEqual(['Original start date (licence)']);
    expect(withStart.querySelector('.dates-caveat')?.textContent).toContain('earliest');
    const without = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(without, cm({ dial: { hasEvents: true, events: [{ day: '2018-10-18', label: 'licence issued', kindId: 'licence-issued', state: false, assertedBy: [] }] } }));
    expect(without.querySelector('.dates-caveat')).toBeNull();
  });

  it('Dates_WhenMultipleEventsShareADay_SaysTheDayOnceAndListsEachBeneathIt', () => {
    const root = document.createElement('div');
    const model = cm({
      dial: {
        hasEvents: true,
        events: [
          { day: '2018-10-18', label: 'licence issued', state: false, assertedBy: [] },
          { day: '2018-10-18', label: 'licence-version start', state: false, assertedBy: [] },
          { day: '2018-10-18', label: 'callsign first recorded', state: false, assertedBy: [] },
        ],
      },
    });
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, model);
    expect(whens(root)).toEqual(['18 October 2018']);
    expect(whats(root)).toEqual(['licence issued', 'licence-version start', 'callsign first recorded']);
    expect(days(root)[0]?.querySelectorAll('.dates-event')).toHaveLength(3);
  });

  // The dates of the earliest and newest files that list the callsign go on
  // the line too, so that it has two points wherever the files allow and
  // reads as a line. They are dates of files, not of anything that happened
  // to the licence: each is named as a file's date, the day is marked apart
  // where it holds nothing else, and one sentence beneath says the difference.
  const seenLine = (events: { day: string, label: string, kindId?: string }[], sightings: { vintage: string, title?: string }[]): HTMLElement => {
    const root = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, cm({ dial: { hasEvents: events.length > 0, events: events.map((e) => ({ ...e, state: false, assertedBy: [] })), sightings } }));
    return root;
  };
  const issued2018 = { day: '2018-10-18', label: 'licence issued', kindId: 'licence-issued' };
  const EARLIEST = 'Earliest Ofcom file we hold that lists this callsign';
  const NEWEST = 'Newest Ofcom file we hold that lists this callsign';

  it('Dates_ForARecordListedInFilesOfDifferentDates_AddsTheEarliestAndNewestFileDatesAndNoneBetween', () => {
    const root = seenLine([issued2018], [{ vintage: '2021-01-05', title: 'Middle list' }, { vintage: '2019-08-12', title: 'First list' }, { vintage: '2026-12-24', title: 'Newest list' }]);
    expect(whens(root)).toEqual(['18 October 2018', '12 August 2019', '24 December 2026']);
    expect(whats(root)).toEqual(['Licence issued', EARLIEST, NEWEST]);
    // 12 August 2019 to 24 December 2026 is seven whole years, but files are
    // held between the two (they are only left off the line), so it is not
    // a stretch with no dates and the line does not break there.
    expect([...(root.querySelector('.dates-line')?.children ?? [])].map((li) => li.className)).toEqual(['dates-day', 'dates-day seen-only', 'dates-day seen-only']);
    expect(gaps(root)).toEqual([]);
    // Each names its file, one click away, and not the files between.
    expect(entries(root).slice(1).map((e) => e.querySelector('.evt-assert summary')?.textContent)).toEqual(['1 file of this date', '1 file of this date']);
    expect(entries(root).slice(1).map((e) => [...e.querySelectorAll('.evt-assert li')].map((li) => li.textContent))).toEqual([['First list (vintage 2019-08-12)'], ['Newest list (vintage 2026-12-24)']]);
    expect(root.textContent).not.toContain('Middle list');
    expect(root.querySelector('.dates-seen-note')?.textContent).toBe('The date of an Ofcom file is when the file is dated, not when anything happened to the licence.');
  });

  it('Dates_WhenDatesAreFarApart_BreaksTheLineOnlyOutsideTheYearsTheFilesCover', () => {
    // Files from September 2016 to December 2026. 1965 to 2016 is outside
    // them: a break, and approximate because one end is a month. 2016 to
    // February 2026 is nine years but inside them: no break.
    const root = seenLine(
      [{ day: '1965-03-29', label: 'licence issued', kindId: 'licence-issued' }, { day: '2026-02-18', label: 'version started', kindId: 'licence-version-start' }],
      [{ vintage: '2016-09' }, { vintage: '2026-12-24' }],
    );
    expect(whens(root)).toEqual(['29 March 1965', 'September 2016', '18 February 2026', '24 December 2026']);
    expect([...(root.querySelector('.dates-line')?.children ?? [])].map((li) => li.className)).toEqual(['dates-day', 'dates-gap', 'dates-day seen-only', 'dates-day', 'dates-day seen-only']);
    expect(gaps(root)).toEqual(['about 51 years']);
    // A date after the newest file is outside them too.
    const after = seenLine([{ day: '2030-06-01', label: 'licence issued', kindId: 'licence-issued' }], [{ vintage: '2019-08-12' }, { vintage: '2020-03-26' }]);
    expect(gaps(after)).toEqual(['10 years']);
  });

  it('Dates_ForARecordWithOneDateAndFilesOfTwoDates_HasThreePointsNotOne', () => {
    // The common case this exists for: one licensing day, which alone would
    // be a single mark with no line.
    const root = seenLine([issued2018], [{ vintage: '2019-08-12' }, { vintage: '2020-03-26' }]);
    expect(days(root)).toHaveLength(3);
  });

  it('Dates_ForARecordListedInOneDatedFile_SaysItIsTheOnlyOne', () => {
    const one = seenLine([issued2018], [{ vintage: '2026-06-23', title: 'Only list' }]);
    expect(whats(one)).toEqual(['Licence issued', 'The only dated Ofcom file we hold that lists this callsign']);
    // Several files of one date are both the earliest and the newest.
    const sameDay = seenLine([issued2018], [{ vintage: '2026-06-23', title: 'A' }, { vintage: '2026-06-23', title: 'B' }]);
    expect(whats(sameDay)).toEqual(['Licence issued', 'Earliest and newest Ofcom files we hold that list this callsign']);
    expect(entries(sameDay)[1]?.querySelector('.evt-assert summary')?.textContent).toBe('2 files of this date');
    // A file with no usable date cannot be placed on the line, and is not counted.
    const undated = seenLine([issued2018], [{ vintage: 'undated' }, { vintage: '2026-06-23' }]);
    expect(whats(undated)).toEqual(['Licence issued', 'The only dated Ofcom file we hold that lists this callsign']);
  });

  it('Dates_WhenAFileIsDatedTheSameDayAsALicensingDate_SharesTheDayAndIsNotMarkedApart', () => {
    const root = seenLine([issued2018], [{ vintage: '2018-10-18' }, { vintage: '2020-03-26' }]);
    expect(whens(root)).toEqual(['18 October 2018', '26 March 2020']);
    expect(days(root).map((d) => d.className)).toEqual(['dates-day', 'dates-day seen-only']);
    expect([...(days(root)[0]?.querySelectorAll('.what') ?? [])].map((w) => w.textContent)).toEqual(['Licence issued', EARLIEST]);
  });

  it('Dates_ForARecordNoDatedFileLists_AddsNoFileDatesAndNoSentenceAboutThem', () => {
    const root = seenLine([issued2018], []);
    expect(whats(root)).toEqual(['Licence issued']);
    expect(root.querySelector('.dates-seen-note')).toBeNull();
    expect(root.querySelector('.seen-only')).toBeNull();
  });

  it('Dates_WhenRecordHasAStatus_HasNoRowForIt', () => {
    // A status beside a file's date in a list of dates reads as "allocated on
    // that day". The status and the file it comes from are stated at the top
    // of the page; here the file's date appears only as the date of a file.
    const root = document.createElement('div');
    const model = cm({
      latest: { statuses: ['Allocated'], products: [], types: [], dataset: { title: 't', vintage: '2026-06-23', href: '#' } },
      dial: { hasEvents: true, events: [{ day: '2018-10-18', label: 'licence issued', state: false, assertedBy: [] }], sightings: [{ vintage: '2026-06-23' }] },
    });
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, model);
    expect(whats(root)).toEqual(['licence issued', 'The only dated Ofcom file we hold that lists this callsign']);
    expect(root.textContent).not.toContain('Allocated');
    expect(root.textContent).not.toContain('current state');
  });

  it('Dates_WhenFourFilesGiveThreeDifferentDatesForOneEvent_PutsEachClaimedDateOnTheLineWithTheFilesThatSayIt', () => {
    // A 2002 file says first issued in 1958, a 2006 file says 1985, a 2024
    // file says 1958 again, and a 2026 file says 2025. Three claimed dates,
    // each on the line once and each marked disputed; 1958 names both files
    // that give it. The files' own dates appear only as earliest and newest.
    const file = (year: string) => ({ title: `${year} file`, href: '#', vintage: `${year}-05-01` });
    const label = 'licence issued';
    const root = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, cm({
      dial: {
        hasEvents: true,
        events: [{ day: '1958-03-01', label, kindId: 'licence-issued', state: false, assertedBy: [{ ...file('2002'), nrows: 1 }, { ...file('2024'), nrows: 1 }] }],
        disagreements: [{
          kindLabel: label,
          camps: [
            { day: '1958-03-01', datasets: [file('2002'), file('2024')] },
            { day: '1985-06-01', datasets: [file('2006')] },
            { day: '2025-04-01', datasets: [file('2026')] },
          ],
        }],
        sightings: ['2002', '2006', '2024', '2026'].map((y) => ({ vintage: `${y}-05-01`, title: `${y} file` })),
      },
    }));
    expect(whens(root)).toEqual(['1 March 1958', '1 June 1985', '1 May 2002', '1 April 2025', '1 May 2026']);
    expect(entries(root).map((e) => e.classList.contains('disputed'))).toEqual([true, true, false, true, false]);
    expect(entries(root).map((e) => e.querySelector('.evt-assert summary')?.textContent)).toEqual(['2 files say so', '1 file says so', '1 file of this date', '1 file says so', '1 file of this date']);
    // 1958 to 1985 and 1985 to 2002 are before the earliest file: breaks.
    // 2002 to 2025 is inside the years the files cover: none.
    expect(gaps(root)).toEqual(['27 years', '16 years']);
    expect(root.querySelectorAll('.dates-line a.dispute-link')).toHaveLength(3);
  });

  it('Dates_WhenHeldFilesDisagreeAboutADate_SetsOutEachClaimWhereTheDisputedRowsLinkTo', () => {
    // The explanation lived under the year-axis dial. With the dial off the
    // page, a "disputed - why?" link must still land on it.
    const root = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, cm({
      dial: {
        hasEvents: true,
        events: [{ day: '2018-10-18', label: 'licence-version start — the earliest surviving in the asserting vintage', kindId: 'licence-version-original-start', state: false, assertedBy: [] }],
        disagreements: [{
          kindLabel: 'licence-version start — the earliest surviving in the asserting vintage',
          camps: [
            { day: '1991-07-26', datasets: [{ title: 'earlier vintage', href: '#', vintage: '2020-05-01' }] },
            { day: '2018-10-18', datasets: [{ title: 'later vintage', href: '#', vintage: '2026-06-23' }] },
          ],
        }],
      },
    }));
    const links = [...root.querySelectorAll('.dates-line a.dispute-link')];
    expect(links.length).toBeGreaterThan(0);
    // The two claims are 27 years apart, and the line says so between them.
    expect(gaps(root)).toEqual(['27 years']);
    for (const a of links) {
      const target = root.querySelector(a.getAttribute('href') ?? '#none');
      expect(target).not.toBeNull();
      expect(target?.textContent).toContain('26 July 1991');
      expect(target?.textContent).toContain('18 October 2018');
      expect(target?.textContent).toContain('earlier vintage');
    }
    expect(root.querySelectorAll('.dial-disagree')).toHaveLength(1);
  });

  it('Dates_WhenHeldFilesDisagreeAboutADate_CallTheDateTheSameInTheBoxAsOnTheLine', () => {
    const root = document.createElement('div');
    const label = 'licence-version start — the earliest surviving in the asserting vintage';
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, cm({
      dial: {
        hasEvents: true,
        events: [{ day: '1991-07-26', label, kindId: 'licence-version-original-start', state: false, assertedBy: [] }],
        disagreements: [{
          kindLabel: label,
          kindId: 'licence-version-original-start',
          camps: [
            { day: '1991-07-26', datasets: [{ title: 'earlier vintage', href: '#', vintage: '2020-05-01' }] },
            { day: '2018-10-18', datasets: [{ title: 'later vintage', href: '#', vintage: '2026-06-23' }] },
          ],
        }],
      },
    }));
    expect(root.querySelector('.dates-line')?.textContent).toContain('Original start date (licence version)');
    expect(root.querySelector('.dd-says')?.textContent).toBe('The files give 2 dates for “Original start date (licence version)”:');
    expect(root.textContent).not.toContain('licence-version start');
  });

  it('Dates_WhenTheDisputedDateHasNoPlainName_TheBoxUsesTheFilesOwnName', () => {
    const root = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, cm({
      dial: {
        hasEvents: true,
        events: [{ day: '1991-07-26', label: 'some other date — with a note', kindId: 'not-a-known-kind', state: false, assertedBy: [] }],
        disagreements: [{
          kindLabel: 'some other date — with a note',
          kindId: 'not-a-known-kind',
          camps: [
            { day: '1991-07-26', datasets: [{ title: 'earlier vintage', href: '#', vintage: '2020-05-01' }] },
            { day: '2018-10-18', datasets: [{ title: 'later vintage', href: '#', vintage: '2026-06-23' }] },
          ],
        }],
      },
    }));
    expect(root.querySelector('.dd-says')?.textContent).toBe('The files give 2 dates for “some other date”:');
  });

  it('Dates_WhenNoHeldFilesDisagree_SetsOutNoDisagreement', () => {
    const root = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, cm({ dial: { hasEvents: true, events: [{ day: '2018-10-18', label: 'licence issued', kindId: 'licence-issued', state: false, assertedBy: [] }] } }));
    expect(root.querySelector('.dial-disagree')).toBeNull();
  });

  it('Dates_GivenEventsOutOfDateOrder_ListsThemOldestFirst', () => {
    const root = document.createElement('div');
    const model = cm({
      dial: {
        hasEvents: true,
        events: [
          { day: '2021-03-02', label: 'licence cancelled', kindId: 'licence-cancelled', state: false, assertedBy: [] },
          { day: '2018-10-18', label: 'licence issued', kindId: 'licence-issued', state: false, assertedBy: [] },
          { day: '2019-05', label: 'licence issued', kindId: 'licence-issued', state: false, assertedBy: [] },
        ],
      },
    });
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, model);
    expect(whens(root)).toEqual(['18 October 2018', 'May 2019', '2 March 2021']);
  });

  it('Dates_GivenADateThatIsNotAYearMonthOrDay_ShowsItAsGivenRatherThanGuessing', () => {
    const root = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, cm({ dial: { hasEvents: true, events: [{ day: '2018-13-45', label: 'licence issued', kindId: 'licence-issued', state: false, assertedBy: [] }, { day: 'unknown', label: 'licence cancelled', kindId: 'licence-cancelled', state: false, assertedBy: [] }] } }));
    expect(whens(root)).toEqual(['2018-13-45', 'unknown']);
  });

  // The warning that start dates before 1977 are unreliable was carried only
  // by the dial's boxed findings. Known answers: 31 December 1976 is before
  // 1977 and warns; 1 January 1977 is not and does not.
  const datesFor = (day: string, kindId: string): HTMLElement => {
    const root = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, cm({
      dial: { hasEvents: true, events: [{ day, label: 'x', kindId, state: false, assertedBy: [] }], sightings: [{ vintage: '2026-06-23' }] },
    }));
    return root;
  };

  it('Dates_WhenAStartDateIsBefore1977_WarnsThatSuchDatesAreUnreliable', () => {
    const note = datesFor('1976-12-31', 'licence-original-start').querySelector('.dates-pre1977');
    expect(note?.textContent).toContain('before 1977');
    expect(note?.textContent).toContain('shown as the files give it');
    expect(datesFor('1964-05', 'licence-version-original-start').querySelector('.dates-pre1977')).not.toBeNull();
    expect(datesFor('1970-03-02', 'licence-issued').querySelector('.dates-pre1977')).not.toBeNull();
  });

  // Whether a date can be trusted is said before the dates, in the box that
  // means "this changes how you read it"; how file dates work is a routine
  // note and stays beneath.
  it('Dates_WhenAStartDateMayBeWrong_SaysSoInABoxAboveTheDates', () => {
    const root = datesFor('1964-05-01', 'licence-issued');
    const box = root.querySelector('.callout.cs-caveats');
    expect([...(box?.children ?? [])].map((p) => p.className)).toEqual(['dates-pre1977']);
    expect(box?.nextElementSibling?.classList.contains('dates-line')).toBe(true);
    const routine = root.querySelector('.dates-seen-note');
    expect(routine?.closest('.callout')).toBeNull();
    expect(routine?.previousElementSibling?.classList.contains('dates-line')).toBe(true);
  });

  it('Dates_WithNothingThatChangesHowTheyRead_HaveNoBox', () => {
    expect(datesFor('2018-10-18', 'licence-original-start').querySelector('.callout')).toBeNull();
  });

  // The M7 series opened in October 2018. Known answers: a start in June 2010
  // or on 28 September 2018 is before it; one in October 2018 is not.
  const m7DatesFor = (day: string, kindId: string, seriesIntro: string | null = '2018-10'): string | null => {
    const root = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, cm({ series: 'M7', seriesIntro, dial: { hasEvents: true, events: [{ day, label: 'x', kindId, state: false, assertedBy: [] }] } }));
    return root.querySelector('.callout.cs-caveats .dates-before-series')?.textContent ?? null;
  };

  it('Dates_WhenAStartDateIsBeforeTheSeriesOpened_SaysItMayBelongToAnEarlierCallsign', () => {
    const said = 'A start date here is before this callsign’s series: our table of prefixes has M7 opening in October 2018. It may be carried over from an earlier callsign. The Ofcom files do not name one.';
    expect(m7DatesFor('2010-06-21', 'licence-original-start')).toBe(said);
    expect(m7DatesFor('2018-09-28', 'licence-version-original-start')).toBe(said);
    expect(m7DatesFor('2018-09', 'licence-issued')).toBe(said);
  });

  it('Dates_WhenAStartDateIsBothBefore1977AndBeforeTheSeries_SaysBothInOneBox', () => {
    const root = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, cm({ series: 'M7', seriesIntro: '2018-10', dial: { hasEvents: true, events: [{ day: '1964-05-01', label: 'x', kindId: 'licence-issued', state: false, assertedBy: [] }] } }));
    expect(root.querySelectorAll('.callout')).toHaveLength(1);
    expect([...root.querySelectorAll('.callout.cs-caveats > p')].map((p) => p.className)).toEqual(['dates-pre1977', 'dates-before-series']);
  });

  it('Dates_WhenNoStartDateIsKnownToBeBeforeTheSeries_SaysNothingOfAnEarlierCallsign', () => {
    expect(m7DatesFor('2018-10-01', 'licence-original-start')).toBeNull();
    expect(m7DatesFor('2018-10', 'licence-original-start')).toBeNull();
    // A year alone may or may not be before October of it.
    expect(m7DatesFor('2018', 'licence-original-start')).toBeNull();
    // Not a start date, not a date, and a series whose opening is not recorded.
    expect(m7DatesFor('2010-06-21', 'licence-cancelled')).toBeNull();
    expect(m7DatesFor('unknown', 'licence-original-start')).toBeNull();
    expect(m7DatesFor('2010-06-21', 'licence-original-start', null)).toBeNull();
  });

  it('Dates_WhenEveryStartDateIs1977OrLater_GivesNoPre1977Warning', () => {
    expect(datesFor('1977-01-01', 'licence-original-start').querySelector('.dates-pre1977')).toBeNull();
    expect(datesFor('2018-10-18', 'licence-original-start').querySelector('.dates-pre1977')).toBeNull();
  });

  it('Dates_WhenADateBefore1977IsNotAStartDate_GivesNoPre1977Warning', () => {
    expect(datesFor('1975-06-30', 'licence-cancelled').querySelector('.dates-pre1977')).toBeNull();
    // A value that is not a date is shown as given and is not read as a year.
    expect(datesFor('unknown', 'licence-original-start').querySelector('.dates-pre1977')).toBeNull();
    expect(datesFor('12345678', 'licence-original-start').querySelector('.dates-pre1977')).toBeNull();
  });

  it('Dates_WhenBookkeepingOnlyRecord_PutsTheRecordKeepingDatesOnTheLineWithNothingToSwitchOn', () => {
    const root = document.createElement('div');
    const model = cm({
      latest: { statuses: ['Allocated'], products: [], types: [], dataset: { title: 'Ofcom register snapshot', vintage: '2026-06-23', href: '#' } },
      dial: {
        hasEvents: false, hasBookkeeping: true,
        bookkeeping: [{ day: '2019-01-01', label: 'record created', assertedBy: [] }],
        sightings: [{ vintage: '2026-06-23' }],
      },
    });
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, model);
    // One line, with the record-keeping date and the file's date both on it
    // and each marked as what it is. Nothing to switch on: they are all
    // there is to show.
    expect(root.querySelectorAll('.dates-line')).toHaveLength(1);
    expect(root.querySelector('.dates-kept-toggle')).toBeNull();
    expect(root.querySelector('details.evt-bookkeeping')).toBeNull();
    expect(whens(root)).toEqual(['1 January 2019', '23 June 2026']);
    expect(whats(root)).toEqual(['record created', 'The only dated Ofcom file we hold that lists this callsign']);
    expect(days(root).map((d) => d.className)).toEqual(['dates-day kept-only', 'dates-day seen-only']);
    // The sentence about record-keeping dates comes after the line, not above
    // it where it would sit over the file's date and contradict it.
    expect([...(root.querySelector('.cs-dates')?.children ?? [])].map((n) => n.className.split(' ').pop()).slice(1, 4)).toEqual(['dates-line', 'dates-seen-note', 'dates-kept-only']);
    expect(root.querySelector('table')).toBeNull();
    expect(root.textContent).toContain('The only dates the Ofcom files give for this callsign are record-keeping ones');
  });

  // Record-keeping dates share the one line with the dates the files give for
  // the licence, so each can be read against the other. They are off the
  // line until asked for, by one control: a record commonly has more of them
  // than of anything else, and they are not licensing events.
  const keptModel = (events: { day: string, label: string }[], bookkeeping: { day: string, label: string, kindId?: string }[]) => cm({
    dial: {
      hasEvents: events.length > 0, hasBookkeeping: bookkeeping.length > 0,
      events: events.map((e) => ({ ...e, kindId: 'licence-issued', state: false, assertedBy: [] })),
      bookkeeping: bookkeeping.map((b) => ({ ...b, assertedBy: [] })),
    },
  });
  const mountDates = (model: ReturnType<typeof cm>): HTMLElement => {
    const root = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, model);
    return root;
  };
  const setKept = (root: HTMLElement, on: boolean): void => {
    const box = root.querySelector<HTMLInputElement>('.dates-kept-toggle input[type="checkbox"]');
    if (box === null) throw new Error('no record-keeping control');
    box.checked = on;
    box.dispatchEvent(new Event('change', { bubbles: true }));
  };

  it('Dates_WhenTheRecordKeepingDatesAreShownOrHidden_TheFilesStillLeadToTheirPagesForThisCallsign', () => {
    // Asking for the record-keeping dates draws the line again. The files on
    // the new line must carry the callsign as those on the first one did.
    const ref = { page: 'file-open-data-2026-06-23.html', kind: 'published' as const, title: null, fullTitle: 'Ofcom open data, 2026-06-23', date: '23 Jun 2026', doubt: null };
    const says = { title: 'Ofcom open data, 2026-06-23', href: '#', vintage: '2026-06-23', nrows: 1, ref };
    const model = cm({
      dial: {
        hasEvents: true, hasBookkeeping: true,
        events: [{ day: '2018-10-18', label: 'licence issued', kindId: 'licence-issued', state: false, assertedBy: [says] }],
        bookkeeping: [{ day: '2019-01-01', label: 'record created', assertedBy: [says] }],
      },
    });
    const root = document.createElement('div');
    renderCallsignSections(root, model, ['event-timeline']);
    const hrefs = (): (string | null)[] => [...root.querySelectorAll('.dates-line a.fileref, .dates-line a.fileref-open')].map((a) => a.getAttribute('href'));
    const carried = 'file-open-data-2026-06-23.html?c=M7TEE';
    expect(hrefs()).toEqual([carried, carried]);
    setKept(root, true);
    expect(hrefs()).toEqual([carried, carried, carried, carried]);
    setKept(root, false);
    expect(hrefs()).toEqual([carried, carried]);
  });

  it('Dates_WhenRecordKeepingDatesAreShown_NamesEachAsADateOfTheRecordNotOfTheLicence', () => {
    const label = 'the label the data gives';
    const root = mountDates(keptModel([{ day: '1977-07-09', label: 'licence issued' }], [
      { day: '2016-08-02', label, kindId: 'record-created' },
      { day: '2016-08-12', label, kindId: 'record-last-modified' },
      { day: '2017-01-02', label, kindId: 'licence-created' },
      { day: '2018-02-12', label, kindId: 'licence-last-modified' },
      { day: '2025-07-29', label, kindId: 'licence-version-last-modified' },
    ]));
    setKept(root, true);
    expect(whats(root)).toEqual([
      'Licence issued',
      'Register record created',
      'Register record last changed',
      'Licence record created',
      'Licence record last changed',
      'Licence version record last changed',
    ]);
  });

  it('Dates_WhenALicensingDateAndRecordKeepingDatesAreHeld_KeepsRecordKeepingOffTheLineUntilAskedFor', () => {
    const root = mountDates(keptModel([{ day: '2018-10-18', label: 'licence issued' }], [{ day: '2019-01-01', label: 'record created' }, { day: '2017-03-04', label: 'record last modified' }]));
    expect(root.querySelectorAll('.dates-line')).toHaveLength(1);
    expect(root.querySelector('details.evt-bookkeeping')).toBeNull();
    const box = root.querySelector<HTMLInputElement>('.dates-kept-toggle input[type="checkbox"]');
    expect(box?.checked).toBe(false);
    expect(root.querySelector('.dates-kept-toggle')?.textContent).toBe('Show the 2 record-keeping dates – when Ofcom’s system created or changed the record, not licensing events');
    expect(whats(root)).toEqual(['Licence issued']);

    setKept(root, true);
    expect(root.querySelectorAll('.dates-line')).toHaveLength(1);
    expect(whens(root)).toEqual(['4 March 2017', '18 October 2018', '1 January 2019']);
    expect(whats(root)).toEqual(['record last modified', 'Licence issued', 'record created']);
    expect(days(root).map((d) => d.className)).toEqual(['dates-day kept-only', 'dates-day', 'dates-day kept-only']);

    setKept(root, false);
    expect(whats(root)).toEqual(['Licence issued']);
  });

  it('Dates_WhenOneRecordKeepingDateIsHeld_SaysOneDateInTheControl', () => {
    const root = mountDates(keptModel([{ day: '2018-10-18', label: 'licence issued' }], [{ day: '2019-01-01', label: 'record created' }]));
    expect(root.querySelector('.dates-kept-toggle')?.textContent).toBe('Show the 1 record-keeping date – when Ofcom’s system created or changed the record, not licensing events');
  });

  it('Dates_WhenSeveralRecordKeepingEntriesShareADay_CountsDatesNotEntriesInTheControl', () => {
    // Three entries on two days: two on 18 June 2024, one on the licensing
    // day. The control promises dates, so it says 2, and 2 is what appears.
    const root = mountDates(keptModel(
      [{ day: '2018-10-18', label: 'licence issued' }],
      [{ day: '2024-06-18', label: 'record created' }, { day: '2018-10-18', label: 'register record created' }, { day: '2024-06-18', label: 'record last modified' }],
    ));
    expect(root.querySelector('.dates-kept-toggle')?.textContent).toBe('Show the 2 record-keeping dates – when Ofcom’s system created or changed the record, not licensing events');
    setKept(root, true);
    expect(days(root).filter((d) => d.querySelector('.dates-event.kept') !== null)).toHaveLength(2);
    expect(whens(root)).toEqual(['18 October 2018', '18 June 2024']);
  });

  it('Dates_WhenRecordKeepingDatesAreShown_WorksOutTheBreaksAgainFromWhatIsOnTheLine', () => {
    // 2001 to 2019 is eighteen years: one break. A record-keeping date in
    // 2010 splits it into two stretches of nine years, each still a break.
    // One in 2016 instead leaves fifteen years and then three: one break.
    const far = [{ day: '2001-02-03', label: 'licence issued' }, { day: '2019-02-03', label: 'version started' }];
    const mid = mountDates(keptModel(far, [{ day: '2010-02-03', label: 'record last modified' }]));
    expect(gaps(mid)).toEqual(['18 years']);
    setKept(mid, true);
    expect(gaps(mid)).toEqual(['9 years', '9 years']);
    setKept(mid, false);
    expect(gaps(mid)).toEqual(['18 years']);
    const late = mountDates(keptModel(far, [{ day: '2016-02-03', label: 'record last modified' }]));
    setKept(late, true);
    expect(gaps(late)).toEqual(['15 years']);
  });

  it('Dates_WhenARecordKeepingDateFallsOnALicensingDay_SharesTheDayAndIsNotMarkedApart', () => {
    const root = mountDates(keptModel([{ day: '2018-10-18', label: 'licence issued' }], [{ day: '2018-10-18', label: 'record created' }]));
    setKept(root, true);
    expect(whens(root)).toEqual(['18 October 2018']);
    expect(days(root).map((d) => d.className)).toEqual(['dates-day']);
    expect(entries(root).map((e) => e.className)).toEqual(['dates-event', 'dates-event kept']);
  });

  // The issued date in Ofcom's lists (issue #1089). It is off the line with
  // the record-keeping dates, but is not one of them: Ofcom has not said what
  // it is, so the control and the note beneath say what it is called and that
  // it is not to be read as the day the callsign was issued.
  const ISSUED = { day: '2024-04-08', label: 'the label the data gives', kindId: 'licence-version-issued' };
  const ISSUED_NAME = 'Issued date for the licence version, as Ofcom’s list gives it';
  const issuedNote = (root: HTMLElement): string | null => root.querySelector('.dates-issued-note')?.textContent ?? null;

  it('Dates_WhenAnIssuedDateAndRecordKeepingDatesAreHeld_NamesBothInTheControlAndExplainsTheIssuedDateOnlyWhileShown', () => {
    const root = mountDates(keptModel([{ day: '1977-07-09', label: 'licence issued' }], [{ day: '2025-01-01', label: 'record last modified' }, ISSUED]));
    expect(root.querySelector('.dates-kept-toggle')?.textContent).toBe('Also show when Ofcom’s system created or changed the record, and the issued date its lists have given since September 2026 (2 dates)');
    expect(whats(root)).toEqual(['Licence issued']);
    expect(issuedNote(root)).toBeNull();

    setKept(root, true);
    expect(whens(root)).toEqual(['9 July 1977', '8 April 2024', '1 January 2025']);
    expect(whats(root)).toEqual(['Licence issued', ISSUED_NAME, 'record last modified']);
    expect(issuedNote(root)).toBe('Ofcom has not said what the issued date for the licence version is. Most are in 2024, including for callsigns with much older start dates, so do not read it as the day the callsign was issued.');

    setKept(root, false);
    expect(issuedNote(root)).toBeNull();
  });

  // M8 opened in October 2025. Known answers: an issued date in April 2024 is
  // before it; one in October 2025 is not, whatever the start date is.
  it('Dates_WhenAnIssuedDateIsBeforeTheSeriesOpened_SaysSoWhereTheIssuedDateIsExplained', () => {
    const noteFor = (day: string, seriesIntro: string | null = '2025-10'): string | null => {
      const model = keptModel([{ day: '2019-07-09', label: 'licence start' }], [{ ...ISSUED, day }]);
      const root = mountDates({ ...model, series: 'M8', seriesIntro });
      setKept(root, true);
      return issuedNote(root);
    };
    const plain = V1_COPY.callsign.dates.issuedNote;
    expect(noteFor('2024-04-08')).toBe(`${plain} An issued date here is from before this callsign’s series: our table of prefixes has M8 opening in October 2025.`);
    expect(noteFor('2025-10-01')).toBe(plain);
    expect(noteFor('2024-04-08', null)).toBe(plain);
  });

  it('Dates_WhenAnIssuedDateIsTheOnlyOtherDate_SaysNothingOfRecordKeepingInTheControl', () => {
    const root = mountDates(keptModel([{ day: '1977-07-09', label: 'licence issued' }], [ISSUED]));
    expect(root.querySelector('.dates-kept-toggle')?.textContent).toBe('Also show the issued date Ofcom’s lists have given since September 2026 (1 date)');
  });

  it('Dates_WhenAnIssuedDateAndARecordKeepingDateShareADay_CountsOneDate', () => {
    const root = mountDates(keptModel([{ day: '1977-07-09', label: 'licence issued' }], [{ day: '2024-04-08', label: 'record last modified' }, ISSUED]));
    expect(root.querySelector('.dates-kept-toggle')?.textContent).toBe('Also show when Ofcom’s system created or changed the record, and the issued date its lists have given since September 2026 (1 date)');
  });

  it('Dates_WhenAnIssuedDateIsHeldWithNoLicensingDate_ShowsAndExplainsItAndDoesNotCallItRecordKeeping', () => {
    for (const others of [[], [{ day: '2025-01-01', label: 'record last modified' }]]) {
      const root = mountDates(keptModel([], [...others, ISSUED]));
      expect(root.querySelector('.dates-kept-toggle')).toBeNull();
      expect(whats(root)).toContain(ISSUED_NAME);
      expect(issuedNote(root)).toContain('Ofcom has not said');
      expect(root.querySelector('.dates-kept-only')).toBeNull();
      expect(root.textContent).not.toContain('are record-keeping ones');
      expect(root.querySelector('.dates-none-licensing')?.textContent).toBe('The Ofcom files give no licence start, cancellation, or reservation date for this callsign.');
    }
  });

  it('CallsignModel_WhenAnIssuedDateIsHeld_KeepsItOutOfTheLicensingDatesAndOutOfRecordKeeping', () => {
    const strip = stripModel(
      { e: [[0, '1977-07-09', [[0, 1]]], [1, '2025-01-01', [[0, 1]]], [2, '2024-04-08', [[0, 1]]]], f: [] },
      {
        schemaVersion: 1, asAt: '2026-12-24', counts: { datasets: 1, subjects: 1, shards: 1, unkeyableEventClaims: 0 },
        datasets: [{ lane: 'opendata', key: '2026-12-24', vintage: '2026-12-24', title: 'Ofcom open data, 2026-12-24', href: '#' }],
        kinds: [
          { id: 'licence-original-start', label: 'start', contribution: 'licence-start' },
          { id: 'licence-last-modified', label: 'modified', contribution: 'system-presence' },
          { id: 'licence-version-issued', label: 'issued', contribution: 'stated-only' },
        ],
        rules: [], caveats: [], episodes: [], shards: ['M7'],
      },
    );
    expect(strip.licensing.map((l) => l.kindId)).toEqual(['licence-original-start']);
    expect(strip.bookkeeping.map((l) => l.kindId)).toEqual(['licence-last-modified']);
    expect(strip.stated.map((l) => l.kindId)).toEqual(['licence-version-issued']);
  });

  it('Dates_WhenNoRecordKeepingDatesAreHeld_OffersNoControlForThem', () => {
    const root = mountDates(keptModel([{ day: '2018-10-18', label: 'licence issued' }], []));
    expect(root.querySelector('.dates-kept-toggle')).toBeNull();
  });

  it('Dates_WhenRecordKeepingDatesAreOutOfOrderAndFarApart_ListsThemOldestFirstWithTheGapSaid', () => {
    const root = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, cm({
      dial: {
        hasEvents: false, hasBookkeeping: true,
        bookkeeping: [{ day: '2017-11-29', label: 'record last modified', assertedBy: [] }, { day: '2001-02-03', label: 'record created', assertedBy: [] }],
      },
    }));
    expect(whens(root)).toEqual(['3 February 2001', '29 November 2017']);
    expect(whats(root)).toEqual(['record created', 'record last modified']);
    expect(gaps(root)).toEqual(['16 years']);
  });

  it('Dates_WhenSightingsOnlyRecordHasStatus_SaysNoDatedEvidenceIsHeldAndShowsOnlyTheFilesDate', () => {
    const root = document.createElement('div');
    const model = cm({
      latest: { statuses: ['Allocated'], products: [], types: [], dataset: { title: 'Ofcom register snapshot', vintage: '2026-06-23', href: '#' } },
      dial: { hasEvents: false, hasBookkeeping: false, sightings: [{ vintage: '2026-06-23' }] },
    });
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, model);
    expect(root.textContent).toContain('The Ofcom files give no licensing dates for this callsign.');
    // The line holds the file's date and nothing that could pass for an event.
    expect(whats(root)).toEqual(['The only dated Ofcom file we hold that lists this callsign']);
    expect(days(root).map((d) => d.className)).toEqual(['dates-day seen-only']);
    expect(root.textContent).not.toContain('Allocated');
    // And with no file listing it either, there is still no line.
    const bare = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(bare, cm({ dial: { hasEvents: false, hasBookkeeping: false, sightings: [] } }));
    expect(bare.querySelector('.dates-line')).toBeNull();
  });

  it('EvidenceDial_StateTerminus_CarriesAssertionProvenanceInItsTitle', () => {
    // The dial marker cannot host a disclosure fold, so its provenance rides the
    // title.
    const root = document.createElement('div');
    const model = cm({
      latest: { statuses: ['Allocated'], products: [], types: [], dataset: { title: 'Ofcom register snapshot', vintage: '2026-06-23', href: '#' } },
      dial: { hasEvents: true, events: [{ day: '2018-10-18', label: 'licence issued', state: false, assertedBy: [] }], sightings: [{ vintage: '2026-06-23' }] },
    });
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, model);
    const title = root.querySelector('.scale .ev.state')?.getAttribute('title') ?? '';
    expect(title).toContain('Ofcom register snapshot');
  });

  it('Dates_EachEvent_ListsTheFilesThatGiveItExpandable', () => {
    const root = document.createElement('div');
    const model = cm({
      dial: {
        hasEvents: true,
        events: [{ day: '2021-04-16', label: 'licence issued', state: false, assertedBy: [{ title: 'Ofcom register snapshot', href: '#', vintage: '2026-06-23', nrows: 1 }] }],
      },
    });
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, model);
    const fold = root.querySelector('.dates-line .evt-assert');
    expect(fold?.querySelector('summary')?.textContent).toBe('1 file says so');
    expect(fold?.textContent).toContain('Ofcom register snapshot');
  });

  it('Dates_FileEntry_CarriesTheRawArchiveKeyAsASecondaryTooltipNeverAsThePrimaryLabel', () => {
    // Issue #954: the friendly title leads the visible text; the raw archive
    // key rides only as a native tooltip (title attribute), never in the
    // primary label.
    const root = document.createElement('div');
    const model = cm({
      dial: {
        hasEvents: true,
        events: [{
          day: '2024-10-01', label: 'attribute addendum', state: false,
          assertedBy: [{ title: 'Radio amateur licence breakdown by duration held and age', href: '#', vintage: '2024-10', nrows: 1, key: 'wdtk-1180568--licence-breakdown-duration-age' }],
        }],
      },
    });
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, model);
    const li = root.querySelector('.evt-assert li');
    expect(li?.textContent).toContain('Radio amateur licence breakdown by duration held and age');
    expect(li?.textContent).not.toContain('wdtk-1180568');
    expect(li?.getAttribute('title')).toBe('wdtk-1180568--licence-breakdown-duration-age');
  });

  it('Dates_FileEntryWithNoRawKeyCarried_RendersTheFriendlyTitleWithNoTooltipRatherThanFabricatingOne', () => {
    // Unhappy path: an older fixture/manifest that carries no raw key must
    // still render honestly (no tooltip), never a made-up identifier.
    const root = document.createElement('div');
    const model = cm({
      dial: {
        hasEvents: true,
        events: [{ day: '2021-04-16', label: 'licence issued', state: false, assertedBy: [{ title: 'Ofcom register snapshot', href: '#', vintage: '2026-06-23', nrows: 1 }] }],
      },
    });
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, model);
    const li = root.querySelector('.evt-assert li');
    expect(li?.hasAttribute('title')).toBe(false);
  });

  it('Dates_WhenMultipleEventsShareADay_EachRowKeepsItsOwnListOfFiles', () => {
    const root = document.createElement('div');
    const model = cm({
      dial: {
        hasEvents: true,
        events: [
          { day: '2018-10-18', label: 'licence issued', kindId: 'licence-issued', state: false, assertedBy: [{ title: 'Ofcom register snapshot', href: '#', vintage: '2026-06-23', nrows: 1 }] },
          { day: '2018-10-18', label: 'licence cancelled', kindId: 'licence-cancelled', state: false, assertedBy: [{ title: 'Ofcom register snapshot', href: '#', vintage: '2026-06-23', nrows: 1 }] },
        ],
      },
    });
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, model);
    const events = entries(root);
    expect(events).toHaveLength(2);
    expect(events[0].querySelector('.evt-assert')).not.toBeNull();
    expect(events[1].querySelector('.evt-assert')).not.toBeNull();
  });

  it('Dates_WhereThreeOriginDatesAreOneDay_ListsThemTogetherAndOffersWhatTheFirstMeans', () => {
    // The 87.6k agreeing-origin case: issued + original-start + version-start all
    // on one day, no held vintage disagreeing. The day once, three plain
    // entries beneath it, each with its own files.
    const root = document.createElement('div');
    const asserted = [{ title: 'Ofcom register snapshot', href: '#', vintage: '2026-06-23', nrows: 1 }];
    const model = cm({
      dial: {
        hasEvents: true,
        events: [
          { day: '2018-10-18', label: 'licence issued', kindId: 'licence-issued', state: false, assertedBy: asserted },
          { day: '2018-10-18', label: 'licence original start — the earliest surviving in the asserting vintage', kindId: 'licence-original-start', state: false, assertedBy: asserted },
          { day: '2018-10-18', label: 'licence-version start — the earliest surviving in the asserting vintage', kindId: 'licence-version-original-start', state: false, assertedBy: asserted },
        ],
      },
    });
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, model);
    expect(whats(root)).toEqual(['Licence issued', 'Original start date (licence)', 'Original start date (licence version)']);
    expect(whens(root)).toEqual(['18 October 2018']);
    // One day with three things under it says they fall together; no sentence
    // repeats it. What the field means stays one click away.
    expect(root.textContent).not.toContain('coincide');
    expect(root.querySelector('.origin-note')).not.toBeNull();
    expect(root.textContent ?? '').not.toContain('this is one event');
    expect(root.textContent ?? '').not.toContain('= issuance');
    expect(root.querySelectorAll('.dates-line .dates-event .evt-assert')).toHaveLength(3);
  });

  it('Dates_WhereTheFilesDisagreeAboutAnOriginDate_OffersNoMeaningAndShowsEveryDate', () => {
    // G8NNZ-shape divergence: the origin kinds land together in the latest
    // vintage but a held vintage disagrees about the version start. The semantic
    // row must not coalesce it; the plain grouped card renders instead — and now
    // EVERY camp is shown (issue #921 item 7), so the competing 1991-07-26 value
    // gets its own dated card, not just the earliest-surviving one.
    const root = document.createElement('div');
    const disagreements = [{
      kindLabel: 'licence-version start — the earliest surviving in the asserting vintage',
      camps: [
        { day: '1991-07-26', datasets: [{ title: 'earlier vintage', href: '#', vintage: '2020-05-01' }] },
        { day: '2018-10-18', datasets: [{ title: 'later vintage', href: '#', vintage: '2026-06-23' }] },
      ],
    }];
    const dial = {
      hasEvents: true,
      events: [
        { day: '2018-10-18', label: 'licence issued', kindId: 'licence-issued', state: false, assertedBy: [] },
        { day: '2018-10-18', label: 'licence original start — the earliest surviving in the asserting vintage', kindId: 'licence-original-start', state: false, assertedBy: [] },
        { day: '2018-10-18', label: 'licence-version start — the earliest surviving in the asserting vintage', kindId: 'licence-version-original-start', state: false, assertedBy: [] },
      ],
      disagreements,
    };
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, cm({ dial }));
    expect(root.querySelector('.origin-note')).toBeNull();
    // Two days: the competing 1991-07-26 camp alone, then the three dated
    // 2018-10-18, with the 27 years between them said.
    expect(whens(root)).toEqual(['26 July 1991', '18 October 2018']);
    expect(days(root).map((d) => d.querySelectorAll('.dates-event').length)).toEqual([1, 3]);
    expect(gaps(root)).toEqual(['27 years']);
    // Both the added camp and the earliest-surviving value read as disputed and
    // link to the narrative — two disputed entries in all.
    expect(root.querySelectorAll('.dates-line .dates-event.disputed')).toHaveLength(2);
    expect(root.querySelector('.dates-line .dates-event.disputed .dispute-link')?.getAttribute('href')).toBe('#record-disagreements');
    // Dial: the disagreement surfaces remain intact (both camps kept, #467).
    const dialRoot = document.createElement('div');
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(dialRoot, cm({ dial }));
    const disagree = dialRoot.querySelector('.dial-disagree')?.textContent ?? '';
    expect(disagree).toContain('26 July 1991');
    expect(disagree).toContain('earlier vintage');
  });

  it('FastAnswer_ViaRenderingResolution_NamesTheCoreRecordAndSaysABlankStatusAndLicenceInWords', () => {
    const root = document.createElement('div');
    const model = cm({ key: 'M7TEE', cleaned: 'MW7TEE', viaRendering: true, series: null, latest: { statuses: [], products: [], types: [], dataset: { title: 't', vintage: null, href: '#' } } });
    CALLSIGN_SECTION_REGISTRY['fast-answer'].mount(root, model);
    // The regional-rendering note names both the typed form and the core record.
    expect(root.textContent).toContain('MW7TEE');
    expect(root.textContent).toContain('M7TEE');
    // A blank status and a blank licence are said in words, never left as a
    // gap or a bare dash. The series is not restated: it opens the callsign.
    expect(root.querySelector('.cs-answer')?.textContent).toBe('No status or licence type recorded.');
    expect(root.querySelector('.cs-answer')?.previousElementSibling?.tagName).toBe('H1');
    expect(root.textContent).not.toContain('—');
    expect(root.querySelector('.cs-answer')?.hasAttribute('data-current')).toBe(false);
  });

  it('RecordFidelity_WhereRowsForOneCallsignConflict_ShowsBothAndTakesNeitherAsRight', () => {
    const root = document.createElement('div');
    const model = cm({
      twin: {
        label: 'The written forms differ in format and status',
        snapshotVintage: '2026-06-23',
        normalitySplit: true,
        variants: [{ raw: 'M7TEE', normal: true, status: 'Allocated', modified: '2026-01-01' }, { raw: 'MW7TEE', normal: false, status: 'Revoked', modified: '2025-01-01' }],
        recency: { kind: 'ordered', newestRaw: 'M7TEE', newestModified: '2026-01-01' },
      },
    });
    CALLSIGN_SECTION_REGISTRY['record-fidelity'].mount(root, model);
    const text = root.querySelector('.fid-note')?.textContent ?? '';
    expect(text).toContain('The written forms differ in format and status');
    expect(text).toContain('M7TEE');
    expect(text).toContain('MW7TEE');
    // Dates are in words, as everywhere else on the page.
    expect(text).toContain('In the file dated 23 June 2026: M7TEE (Allocated, modified 1 January 2026); MW7TEE (Revoked, modified 1 January 2025).');
    // Which was changed last is said as that, never as a ruling.
    expect(text).toContain('M7TEE was changed most recently (1 January 2026). That does not make it the right one.');
  });

  it('RecordFidelity_SeveralRowsInOneFile_NamesTheFileByItsDateOrSaysItHasNone', () => {
    const rows = [{ raw: '2#0MVL', status: '' }, { raw: '20MVL', status: 'Reserved' }];
    const said = (vintage: string | null) => {
      const root = document.createElement('div');
      CALLSIGN_SECTION_REGISTRY['record-fidelity'].mount(root, cm({ sameKeyRows: { vintage, rows } }));
      return root.querySelector('.fid-note')?.textContent ?? '';
    };
    expect(said('2026-09-22')).toContain('The file dated 22 September 2026 has more than one row for this callsign: 2#0MVL');
    expect(said(null)).toContain('The file with no date has more than one row for this callsign: 2#0MVL');
  });

  it('Extras_CarriedOrigin_ShowsTheStateExplainerAttestedAsInferenceNotADeclarativeClaim', () => {
    const rootFresh = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY.extras.mount(rootFresh, cm({ carriedOrigin: 'fresh' }));
    // The 'fresh' reading names itself an inference (issue #965), never a fact.
    expect(rootFresh.textContent).toContain('so we read it as a new licence');
    expect(rootFresh.textContent).toContain('no file says so');

    // The equal-month case gets its own honest explainer, not the 'fresh' claim.
    const rootCoincident = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY.extras.mount(rootCoincident, cm({ carriedOrigin: 'coincident' }));
    expect(rootCoincident.textContent).toContain('The start date is in the month this callsign’s series opened.');
    expect(rootCoincident.textContent).not.toContain('so we read it as a new licence');

    const rootNeutral = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY.extras.mount(rootNeutral, cm({ carriedOrigin: 'neutral' }));
    // With no month recorded for the series there is nothing to explain, so
    // there is no fold that opens to say so. The rest of the section stays.
    expect([...rootFresh.querySelectorAll('summary')].map((s) => s.textContent)).toContain('Whether the start date is this callsign’s own');
    expect([...rootNeutral.querySelectorAll('summary')].map((s) => s.textContent)).not.toContain('Whether the start date is this callsign’s own');
    expect(rootNeutral.querySelectorAll('details')).toHaveLength(1);
  });

  // The fold reads one start date, the box above the dates reads them all.
  // Known answer: starts in July 2024 and July 2026 for a series opened in
  // October 2025. The one date reads as after the series, but the box says a
  // start date is before it, so the fold must not say "not carried history".
  it('Extras_WhenAnotherStartDateIsBeforeTheSeries_DoNotSayTheRecordIsNotCarriedHistory', () => {
    const start = (day: string) => ({ day, label: 'x', kindId: 'licence-version-original-start', state: false, assertedBy: [] });
    const summariesFor = (days: string[], carriedOrigin: 'fresh' | 'carried'): (string | null)[] => {
      const root = document.createElement('div');
      CALLSIGN_SECTION_REGISTRY.extras.mount(root, cm({ carriedOrigin, series: 'M9', seriesIntro: '2025-10', dial: { hasEvents: true, events: days.map(start) } }));
      return [...root.querySelectorAll('summary')].map((s) => s.textContent);
    };
    expect(summariesFor(['2024-07-10', '2026-07-15'], 'fresh')).not.toContain('Whether the start date is this callsign’s own');
    expect(summariesFor(['2026-07-15'], 'fresh')).toContain('Whether the start date is this callsign’s own');
    // Where the two agree the box has said it, and a fold would repeat it.
    expect(summariesFor(['2024-07-10'], 'carried')).not.toContain('Whether the start date is this callsign’s own');
  });

  // Words for how the data is worked on, which a reader looking up a callsign
  // has no use for. Known answer: the record below draws every note these
  // sections have about dates and rows that disagree.
  it('CallsignPage_WhereTheFilesDisagree_SaysSoWithoutTheProjectsOwnTerms', () => {
    const root = document.createElement('div');
    const asserted = [{ title: 'Ofcom open data', href: '#', vintage: '2026-06-23', nrows: 1, ref: { page: 'file-open-data-2026-06-23.html', kind: 'published' as const, title: null, fullTitle: 'Ofcom open data', date: '23 Jun 2026', doubt: null } }];
    renderCallsignSections(root, cm({
      found: true, carriedOrigin: 'fresh', series: 'M7', seriesIntro: '2018-10',
      sameKeyRows: { vintage: '2026-06-23', rows: [{ raw: 'M7TEE', status: 'Allocated' }, { raw: 'M7 TEE', status: 'Allocated' }] },
      twin: { label: 'Two written forms disagree on status', snapshotVintage: '2026-06-23', normalitySplit: true, variants: [{ raw: 'M7TEE', normal: true, status: 'Allocated', modified: '' }, { raw: 'M7 TEE', normal: false, status: 'Available', modified: '' }], recency: { kind: 'none', newestRaw: null, newestModified: null } },
      dial: {
        hasEvents: true,
        events: [{ day: '2019-07-09', label: 'licence-version start', kindId: 'licence-version-original-start', state: false, assertedBy: asserted }],
        disagreements: [{ kindLabel: 'licence-version start', camps: [{ day: '2019-07-09', datasets: asserted }, { day: '2021-02-23', datasets: asserted }] }],
      },
    }));
    const text = root.textContent ?? '';
    for (const said of ['The Ofcom files disagree about this callsign’s dates', 'differ on status', 'more than one row for this callsign', 'so we read it as a new licence']) expect(text).toContain(said);
    expect(text).not.toMatch(/adjudicat|vintage|\bcamps?\b|snapshot|licence-chain|event time/i);
  });
});

describe('v1 odd-count grids (issue #921, C1)', { tags: ['ui'] }, () => {
  const shellCss = fs.readFileSync('site/v1/shell.css', 'utf8');

  it('AnatomyGrid_OddPartCount_RendersEveryPartWithNoBlankCell', () => {
    // A three-part callsign (prefix/digit/suffix) filled a two-column grid with a
    // conspicuous blank fourth cell. Every rendered cell must carry a part — no
    // empty placeholder tile at any part count (issue #921, C1).
    const root = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY.anatomy.mount(root, cm({
      found: true,
      anatomy: [
        { chars: 'M', name: 'prefix', meaning: 'UK amateur prefix' },
        { chars: '7', name: 'digit', meaning: 'the allocation digit' },
        { chars: 'TEE', name: 'suffix', meaning: 'the personal suffix' },
      ],
    }));
    const cells = [...root.querySelectorAll('.anat .p')];
    expect(cells).toHaveLength(3);
    for (const c of cells) expect((c.textContent ?? '').trim().length).toBeGreaterThan(0);
  });

  it('AnatomySection_ResolvedRecord_LinksOutToTheFullStructureReferencePage', () => {
    // The terse per-callsign grid gains a link-out to the full anatomy page
    // (issue #931), so the section is a route to the sourced explanation rather
    // than standing alone. The link-out carries the registry copy and stays on
    // the v1 surface (anatomy.html), never a /v0/ deep link.
    const root = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY.anatomy.mount(root, cm({
      found: true,
      anatomy: [
        { chars: 'M', name: 'prefix', meaning: 'UK amateur prefix' },
        { chars: '7', name: 'digit', meaning: 'the allocation digit' },
        { chars: 'TEE', name: 'suffix', meaning: 'the personal suffix' },
      ],
    }));
    const out = root.querySelector('.anat-more a');
    expect(out?.getAttribute('href')).toBe('anatomy.html');
    expect(out?.textContent).toBe(V1_COPY.callsign.anatomyLinkOut);
    // The grid is untouched — the link-out is a sibling, not a phantom part cell.
    expect(root.querySelectorAll('.anat .p')).toHaveLength(3);
  });

  it('AnatomySection_UnparsedRecord_StillLinksOutToTheStructureReferencePage', () => {
    // Even where no diagram is drawn (no confident decomposition), the explainer
    // is reachable — the link-out appears in that branch too.
    const root = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY.anatomy.mount(root, cm({ found: true, anatomy: null }));
    expect(root.querySelector('.anat-more a')?.getAttribute('href')).toBe('anatomy.html');
    expect(root.querySelector('.anat')).toBeNull();
  });

  it('AnatomyGrid_Stylesheet_UsesAnAutoFitTrackSoOddCountsLeaveNoBlankTile', () => {
    // The single grid rule that fixes both surfaces: an auto-fit track fills the
    // row at any item count rather than a fixed two-column track.
    expect(shellCss).toMatch(/\.anat\{[^}]*grid-template-columns:repeat\(auto-fit,minmax\([^)]*\)\)/);
  });

  it('NotFoundRouteCards_Markup_MatchesTheNavJourneysInAnAutoFitGrid', () => {
    // The 404 repeats the anatomy defect: route cards in a fixed-column grid
    // left a blank cell at some counts. Same one grid rule fixes it at any
    // count (issue #921, C1) — asserted here without pinning a literal number,
    // because a hard-coded card count is exactly what let the card set drift
    // from the nav once already (a fourth nav journey landed with only three
    // cards). Instead the card set is derived from the page's own nav: every
    // journey link's href must have a matching route card, and vice versa, so
    // the next journey added to the nav fails this test until its card exists.
    const doc = new DOMParser().parseFromString(fs.readFileSync('site/v1/404.html', 'utf8'), 'text/html');
    // The lookup is in the header as a form, not a link, so its page counts
    // through the form's target.
    const navHrefs = [
      ...[...doc.querySelectorAll('nav.journeys a')].map(a => a.getAttribute('href')),
      ...[...doc.querySelectorAll('header.sitebar form')].map(f => f.getAttribute('action')),
    ];
    const cardHrefs = [...doc.querySelectorAll('.modules .mod a')].map(a => a.getAttribute('href'));
    expect(navHrefs.length).toBeGreaterThan(0);
    expect([...cardHrefs].sort()).toEqual([...navHrefs].sort());
    expect(shellCss).toMatch(/\.modules\{[^}]*grid-template-columns:repeat\(auto-fit,minmax\([^)]*\)\)/);
  });
});

describe('v1 dial geometry (pure)', { tags: ['unit'] }, () => {
  it('FractionalYear_MonthAndDay_MoveTheValueWithinTheYear', () => {
    expect(fractionalYear('2020')).toBe(2020);
    expect(fractionalYear('2020-07')).toBeCloseTo(2020.5, 1);
    expect(fractionalYear('bad')).toBeNaN();
  });

  it('GroupEventsByDay_WhenEventsShareADay_CollapseIntoOneGroupPreservingOrder', () => {
    const groups = groupEventsByDay([
      { day: '2018-10-18', label: 'a' },
      { day: '2018-10-18', label: 'b' },
      { day: '2021-04-16', label: 'c' },
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0].day).toBe('2018-10-18');
    expect(groups[0].events.map((e) => e.label)).toEqual(['a', 'b']);
    expect(groups[1].events.map((e) => e.label)).toEqual(['c']);
  });

  it('GroupEventsByDay_WhenAllDaysDistinct_KeepsOneGroupPerEvent', () => {
    const groups = groupEventsByDay([
      { day: '2018-10-18', label: 'a' },
      { day: '2021-04-16', label: 'b' },
    ]);
    expect(groups).toHaveLength(2);
  });

  it('DialGeometry_WhenEventsShareADay_EmitsOneClusterMarkerForThatDay', () => {
    const geo = dialGeometry(
      [
        { day: '2018-10-18', label: 'a', state: false, assertedBy: [] },
        { day: '2018-10-18', label: 'b', state: false, assertedBy: [] },
      ],
      [{ vintage: '2026-06-23' }],
    );
    expect(geo.events).toHaveLength(1);
    expect(geo.events[0].count).toBe(2);
    expect(geo.events[0].labels).toEqual(['a', 'b']);
  });

  it('DialGeometry_WhenCurrentStatePassed_PositionsAStateNodeWithinTheAxis', () => {
    const geo = dialGeometry(
      [{ day: '2018-10-18', label: 'a', state: false, assertedBy: [] }],
      [{ vintage: '2026-06-23' }],
      { label: 'Allocated — current state', day: '2026-06-23' },
    );
    expect(geo.state).not.toBeNull();
    expect(geo.state?.left).toBeGreaterThanOrEqual(0);
    expect(geo.state?.left).toBeLessThanOrEqual(100);
    expect(geo.state?.label).toContain('Allocated');
  });

  it('DialGeometry_WhenNoCurrentStatePassed_EmitsNoStateNode', () => {
    const geo = dialGeometry(
      [{ day: '2018-10-18', label: 'a', state: false, assertedBy: [] }],
      [{ vintage: '2026-06-23' }],
    );
    expect(geo.state).toBeNull();
  });

  it('CurrentStateNode_WhenNewestEventPostdatesNewestSighting_AnchorsToTheNewestSighting', () => {
    // The terminus is an assertion-anchored claim — "as of the newest publication
    // that asserts it" — so a later event day must not drag it past the sightings.
    const model = cm({
      latest: { statuses: ['Allocated'], products: [], types: [], dataset: { title: 'Ofcom register snapshot', vintage: '2026-06-23', href: '#' } },
      dial: {
        events: [{ day: '2027-05-01', label: 'future-dated event', state: false, assertedBy: [] }],
        sightings: [{ vintage: '2026-06-23' }],
      },
    });
    const node = currentStateNode(model);
    expect(node?.day).toBe('2026-06-23');
    expect(node?.assertedBy[0].title).toBe('Ofcom register snapshot');
  });

  it('DialGeometry_MarkerPositions_StayWithinTheAxis', () => {
    const geo = dialGeometry(
      [{ day: '2018-10-01', label: 'series', state: false, assertedBy: [] }, { day: '2021-04-16', label: 'origin', state: false, assertedBy: [] }],
      [{ vintage: '2021-06-15' }, { vintage: '2026-06-23' }],
    );
    for (const e of geo.events) expect(e.left).toBeGreaterThanOrEqual(0);
    for (const e of geo.events) expect(e.left).toBeLessThanOrEqual(100);
    for (const s of geo.sightings) expect(s.left).toBeGreaterThanOrEqual(0);
    for (const s of geo.sightings) expect(s.left).toBeLessThanOrEqual(100);
    expect(geo.years.length).toBeGreaterThan(0);
    expect(geo.minYear).toBeLessThanOrEqual(2018);
    expect(geo.maxYear).toBeGreaterThanOrEqual(2026);
  });

  it('DialGeometry_WhenAdjacentMarkersNearerThanACaptionWidth_TakeSteppedSeparationTiers', () => {
    // The near-dated tail (issue #921): two distinct calendar days one day apart
    // on a decades-wide axis sit far closer than a caption width, so the later
    // marker steps up a separation tier while the earlier stays flat. The x
    // positions stay true — only the caption height disambiguates.
    const geo = dialGeometry(
      [
        { day: '2001-06-01', label: 'licence issued', state: false, assertedBy: [] },
        { day: '2001-06-02', label: 'licence-version start', state: false, assertedBy: [] },
      ],
      [{ vintage: '2026-06-23' }],
    );
    expect(geo.events).toHaveLength(2);
    const gap = Math.abs(geo.events[0].left - geo.events[1].left);
    expect(gap).toBeLessThan(NEAR_DATED_SEPARATION_THRESHOLD_PERCENT);
    expect(geo.events.map((e) => e.tier).sort()).toEqual([0, 1]);
  });

  it('CaptionEdge_WhenACentredCaptionWouldOverflow_AnchorsInwardOtherwiseCentres', () => {
    // A centred caption near the axis extreme overflows the scale, so it anchors
    // inward; mid-axis it stays centred (issue #921 polish). Width-aware.
    const w = estimateCaptionWidthPx('licence original start');
    expect(captionEdge(2, w)).toBe('l');
    expect(captionEdge(98, w)).toBe('r');
    expect(captionEdge(50, w)).toBeNull();
  });

  it('CaptionEdge_WiderCaption_AnchorsFurtherFromTheEdgeThanANarrowOne', () => {
    // The decision tracks the caption's OWN width: a wide caption needs anchoring
    // where a narrow one at the same position still fits centred.
    const wide = estimateCaptionWidthPx('Allocated / Revoked — current state');
    const narrow = estimateCaptionWidthPx('issued');
    expect(captionEdge(15, wide)).toBe('l');
    expect(captionEdge(15, narrow)).toBeNull();
  });

  it('EstimateCaptionWidth_LongLabels_ClampToTheCaptionMaxWidth', () => {
    // The estimate is bounded by the .cap max-width (14rem ≈ 224px) plus chrome,
    // matching the ellipsis clamp, so an unbounded label cannot claim unbounded
    // space in the geometry.
    const huge = estimateCaptionWidthPx('x'.repeat(500));
    expect(huge).toBeLessThanOrEqual(224 + 20);
    expect(estimateCaptionWidthPx('a')).toBeLessThan(huge);
  });

  it('DialGeometry_WhenTheStateNodeSitsNearTheNewestEvent_LiftsItClearOfThatEventsTier', () => {
    // The current-state terminus joins the near-dated tiering pass (issue #921
    // polish): an event and the terminus close together on a wide axis would
    // otherwise overprint at tier 0. On a 1977→2027 axis the 2021 event and the
    // 2026 terminus sit within a caption width, so the terminus lifts clear.
    const geo = dialGeometry(
      [
        { day: '1977-07-09', label: 'old', state: false, assertedBy: [] },
        { day: '2021-02-23', label: 'recent', state: false, assertedBy: [] },
      ],
      [{ vintage: '2026-06-23' }],
      { label: 'Allocated — current state', day: '2026-06-23' },
    );
    expect(geo.state?.tier).toBeGreaterThanOrEqual(1);
  });

  it('DialGeometry_WhenTheStateNodeIsWellClearOfEvents_StaysAtTierZero', () => {
    // The common case: the terminus is far from every event, so it stays flat.
    const geo = dialGeometry(
      [{ day: '2016-01-01', label: 'issued', state: false, assertedBy: [] }],
      [{ vintage: '2026-06-23' }],
      { label: 'Allocated — current state', day: '2026-06-23' },
    );
    expect(geo.state?.tier).toBe(0);
  });

  it('DialGeometry_WhenMarkersAreWellSeparated_AllStayAtTierZero', () => {
    // Events years apart on a modest axis clear the caption-width threshold, so
    // no separation is applied — the common multi-event case stays flat.
    const geo = dialGeometry(
      [
        { day: '2016-01-01', label: 'licence issued', state: false, assertedBy: [] },
        { day: '2024-01-01', label: 'licence cancelled', state: false, assertedBy: [] },
      ],
      [{ vintage: '2026-06-23' }],
    );
    const gap = Math.abs(geo.events[0].left - geo.events[1].left);
    expect(gap).toBeGreaterThanOrEqual(NEAR_DATED_SEPARATION_THRESHOLD_PERCENT);
    expect(geo.events.every((e) => e.tier === 0)).toBe(true);
  });
});

describe('v1 agreeing-origin semantic row (pure)', { tags: ['unit'] }, () => {
  const originTriple = [
    { day: '2018-10-18', label: 'licence issued', kindId: 'licence-issued', state: false, assertedBy: [] },
    { day: '2018-10-18', label: 'licence original start — the earliest surviving in the asserting vintage', kindId: 'licence-original-start', state: false, assertedBy: [] },
    { day: '2018-10-18', label: 'licence-version start — the earliest surviving in the asserting vintage', kindId: 'licence-version-original-start', state: false, assertedBy: [] },
  ];

  it('IsAgreeingOriginGroup_WhenTheOriginTripleCoincidesWithNoDisagreement_IsTrue', () => {
    const groups = groupEventsByDay(originTriple);
    expect(isAgreeingOriginGroup(groups[0], groups, [])).toBe(true);
  });

  it('IsAgreeingOriginGroup_WhenAnOriginKindLandsOnADifferentDay_FallsBackToFalse', () => {
    // G8NNZ-shape divergence by spread date: the version start is stated on a
    // different day, so the three origin dates do not coincide.
    const spread = [
      { day: '2018-10-18', label: 'licence issued', kindId: 'licence-issued', state: false, assertedBy: [] },
      { day: '2018-10-18', label: 'licence original start', kindId: 'licence-original-start', state: false, assertedBy: [] },
      { day: '1991-07-26', label: 'licence-version start', kindId: 'licence-version-original-start', state: false, assertedBy: [] },
    ];
    const groups = groupEventsByDay(spread);
    const originDay = groups.find((g) => g.day === '2018-10-18');
    if (originDay === undefined) throw new Error('fixture: expected a 2018-10-18 day-group');
    expect(isAgreeingOriginGroup(originDay, groups, [])).toBe(false);
  });

  it('IsAgreeingOriginGroup_WhenAHeldVintageDisagreesAboutAnOriginKind_FallsBackToFalse', () => {
    // G8NNZ-shape divergence by disagreement: the dates land together in the
    // latest vintage, but a held vintage disagrees about the version start, so
    // the coincidence is not clean and the semantic row must not coalesce it.
    const groups = groupEventsByDay(originTriple);
    const disagreements = [{
      kindLabel: 'licence-version start — the earliest surviving in the asserting vintage',
      camps: [
        { day: '1991-07-26', datasets: [{ title: 'earlier vintage', href: '#', vintage: '2020-05-01' }] },
        { day: '2018-10-18', datasets: [{ title: 'later vintage', href: '#', vintage: '2026-06-23' }] },
      ],
    }];
    expect(isAgreeingOriginGroup(groups[0], groups, disagreements)).toBe(false);
  });

  it('IsAgreeingOriginGroup_WhenTheCoincidingOriginsPredateTheSeries_FallsBackToFalse', () => {
    // Issue #965: the "licence origin = issuance" story asserts an issuance, so it
    // must not fire when the coinciding origins predate the callsign's own series
    // — that would present an issuance of a callsign that did not yet exist. The
    // origins coincide on 2018-10-18; a series introduced 2019-01 post-dates them.
    const groups = groupEventsByDay(originTriple);
    expect(isAgreeingOriginGroup(groups[0], groups, [], '2019-01')).toBe(false);
    // And when the series opened in or before the origins' own month, the story
    // still fires (an issuance in the series' opening month is coherent).
    expect(isAgreeingOriginGroup(groups[0], groups, [], '2018-10')).toBe(true);
    // The guard is opt-in: with no series month known, prior behaviour holds.
    expect(isAgreeingOriginGroup(groups[0], groups, [])).toBe(true);
  });

  it('IsAgreeingOriginGroup_WhenAKindIsMissing_IsFalse', () => {
    const pair = [
      { day: '2018-10-18', label: 'licence issued', kindId: 'licence-issued', state: false, assertedBy: [] },
      { day: '2018-10-18', label: 'licence original start', kindId: 'licence-original-start', state: false, assertedBy: [] },
    ];
    const groups = groupEventsByDay(pair);
    expect(isAgreeingOriginGroup(groups[0], groups, [])).toBe(false);
  });
});

describe('v1 dated-fact chip (pure)', { tags: ['unit'] }, () => {
  it('DatedFactChipParts_WhenCountAlsoAppearsInTheDate_SplitsOnThePlaceholderNotTheValue', () => {
    // "23 June 2026" with 23 files held: splitting the rendered string on
    // the count would break the chip; splitting the template on {count} cannot.
    const parts = datedFactChipParts({ date: '23 June 2026', count: 23 });
    expect(parts.before).toBe('');
    expect(parts.count).toBe('23');
    expect(parts.after).toBe(' Ofcom files, up to 23 June 2026');
  });

  it('RenderSiteBar_DatedFactChip_BoldsTheCountAndIsNotALink', () => {
    const bar = renderSiteBar('home', { date: '23 June 2026', count: 23 });
    const chip = bar.querySelector('.chip.asof');
    expect(chip?.tagName).toBe('SPAN'); // a stated fact, not a link off the surface
    expect(chip?.querySelector('b')?.textContent).toBe('23');
    expect(chip?.textContent).toBe('23 Ofcom files, up to 23 June 2026');
  });
});

describe('v1 callsign model (reusing the shared pure functions)', { tags: ['ui'] }, () => {
  // A minimal instant-shard manifest + record and event meta + record, in the
  // builders' shapes, so buildCallsignModel runs the real shared functions.
  const manifest: ShardManifest = {
    schemaVersion: 1,
    counts: { datasets: 1, callsigns: 1, shards: 1, unkeyableRows: 0 },
    legend: { statuses: { A: 'Allocated', R: 'Revoked' }, markers: {} },
    vocab: { product: ['Amateur Foundation Radio Licence'], type: [], impliedClass: [] },
    shards: ['M7'],
    datasets: [{ key: '2026-06-23', lane: 'open-data', entry: '2026-06-23', file: null, vintage: '2026-06-23', title: 'Ofcom register snapshot', classes: ['register-snapshot'], href: 'datasets/open-data/2026-06-23/index.html', rows: 1, unkeyable: 0, intendedComplete: true, scopeNotes: '', coverageNote: '' }],
  };
  const record: CallsignRecord = { h: 'A', l: { d: 0, s: ['A'], p: [0], t: [] }, a: { pre: 'M7', sfx: 'TEE' }, d: { o: '2021-04-16' } };
  const eventMeta: EventsMeta = {
    schemaVersion: 1,
    asAt: '2026-06-23',
    counts: { datasets: 1, subjects: 1, shards: 1, unkeyableEventClaims: 0 },
    datasets: [{ lane: 'opendata', key: '2026-06-23', vintage: '2026-06-23', title: 'Ofcom register snapshot', href: 'datasets/open-data/2026-06-23/index.html' }],
    kinds: [{ id: 'licence-version-original-start', label: 'licence-version start', contribution: 'earliest-surviving-start' }],
    rules: [{ id: 'still-allocated', gloss: 'a gloss' }],
    caveats: [{ id: 'earliest-surviving', label: 'earliest surviving date, not “the true original”', gloss: 'a caveat gloss' }],
    episodes: [],
    seriesIntro: { M7: '2018-10' },
    seriesIntroSource: { title: 'reference-data/prefix-formats.csv', href: '', vintage: null, nrows: 1 },
    shards: ['M7'],
  };
  const eventRecord: EventRecord = { e: [[0, '2021-04-16', [[0, 1]]]], f: [[0, 'One licence: originated 2021-04-16, still allocated', [0], [0]]] };

  it('BuildCallsignModel_ResolvedRecord_ProjectsLatestSeenAnatomyFindingsAndFreshOrigin', () => {
    const model = buildCallsignModel({
      res: { key: 'M7TEE', record, cleaned: 'M7TEE', typed: 'M7TEE', viaRendering: false },
      manifest, eventRecord, eventMeta,
      latestSummary, seenSummary, anatomyFigureParts, twinConflict, stripModel,
    });
    expect(model.found).toBe(true);
    expect(model.key).toBe('M7TEE');
    expect(model.latest?.statuses).toContain('Allocated');
    expect(model.seen?.present).toBe(1);
    expect(model.anatomy?.length).toBeGreaterThan(0);
    // Each sighting carries the publication that recorded it, so its dial pip can
    // name it in a tooltip (issue #921, A2).
    // And the file's page on this site, so it can be linked.
    expect(model.dial.sightings).toEqual([{
      vintage: '2026-06-23',
      title: 'Ofcom register snapshot',
      ref: { page: 'file-open-data-2026-06-23.html', kind: 'published', title: null, fullTitle: 'Ofcom register snapshot', date: '23 Jun 2026', doubt: null },
    }]);
    // The finding statement is carried verbatim from the event shard.
    expect(model.dial.findings[0].statement).toBe('One licence: originated 2021-04-16, still allocated');
    // Each event carries its assertion-time provenance.
    expect(model.dial.events[0].assertedBy[0].title).toBe('Ofcom register snapshot');
    // ...including the raw archive key, carried as secondary-detail-only data
    // (issue #954): never the primary label, but traceable on request.
    expect(model.dial.events[0].assertedBy[0].key).toBe('2026-06-23');
    // The series-introduction month is resolved from meta.json's seriesIntro map.
    expect(model.series).toBe('M7');
    expect(model.seriesIntro).toBe('2018-10');
    // Its citation is resolved from meta.json's seriesIntroSource (issue #954).
    expect(model.seriesIntroSource).toEqual({ title: 'reference-data/prefix-formats.csv', href: '', vintage: null, nrows: 1 });
    // Origin (2021-04) post-dates the series (2018-10): a fresh-issuance reading.
    expect(model.carriedOrigin).toBe('fresh');
  });

  it('BuildCallsignModel_OriginPredatingTheSeries_ReadsAsCarried', () => {
    const carriedRecord: CallsignRecord = { ...record, d: { o: '2015-01-01' } };
    const model = buildCallsignModel({
      res: { key: 'M7TEE', record: carriedRecord, cleaned: 'M7TEE', typed: 'M7TEE', viaRendering: false },
      manifest, eventRecord, eventMeta,
      latestSummary, seenSummary, anatomyFigureParts, twinConflict, stripModel,
    });
    expect(model.carriedOrigin).toBe('carried');
  });

  it('BuildCallsignModel_OriginInTheSameMonthAsTheSeriesIntro_ReadsAsCoincidentNotFresh', () => {
    // Issue #965: M7TEE's origin month (2018-10) EQUALS the M7 introduction month
    // (2018-10). Equal is not "post-dates", so it must not read 'fresh' — the
    // boundary resolves to 'coincident' (no confident fresh/carried claim).
    const sameMonthRecord: CallsignRecord = { ...record, d: { o: '2018-10-18' } };
    const model = buildCallsignModel({
      res: { key: 'M7TEE', record: sameMonthRecord, cleaned: 'M7TEE', typed: 'M7TEE', viaRendering: false },
      manifest, eventRecord, eventMeta,
      latestSummary, seenSummary, anatomyFigureParts, twinConflict, stripModel,
    });
    expect(model.carriedOrigin).toBe('coincident');
  });

  it('BuildCallsignModel_NoSeriesIntroRecorded_ReadsAsNeutral', () => {
    const noIntroMeta: EventsMeta = { ...eventMeta, seriesIntro: {} };
    const model = buildCallsignModel({
      res: { key: 'M7TEE', record, cleaned: 'M7TEE', typed: 'M7TEE', viaRendering: false },
      manifest, eventRecord, eventMeta: noIntroMeta,
      latestSummary, seenSummary, anatomyFigureParts, twinConflict, stripModel,
    });
    expect(model.seriesIntro).toBeNull();
    expect(model.carriedOrigin).toBe('neutral');
  });

  it('BuildCallsignModel_MetaWithNoSeriesIntroSource_ResolvesSeriesIntroSourceAsNullRatherThanFabricatingOne', () => {
    // Issue #954, unhappy path: an older cached meta.json can carry seriesIntro
    // without the citation field.
    const metaWithoutSource: EventsMeta = { ...eventMeta };
    delete metaWithoutSource.seriesIntroSource;
    const model = buildCallsignModel({
      res: { key: 'M7TEE', record, cleaned: 'M7TEE', typed: 'M7TEE', viaRendering: false },
      manifest, eventRecord, eventMeta: metaWithoutSource,
      latestSummary, seenSummary, anatomyFigureParts, twinConflict, stripModel,
    });
    expect(model.seriesIntro).toBe('2018-10');
    expect(model.seriesIntroSource).toBeNull();
  });

  it('BuildCallsignModel_TwinRowConflict_IsClassifiedFromTheInjectedSharedFunction', () => {
    const twinRecord: CallsignRecord = {
      h: 'A', l: { d: 0, s: ['A'] }, a: { pre: 'M7', sfx: 'TEE' },
      tw: [{ r: 'M7TEE', s: 'A', m: '2026-01-01' }, { r: 'MW7TEE', s: 'R', m: '2025-01-01' }],
    };
    const model = buildCallsignModel({
      res: { key: 'M7TEE', record: twinRecord, cleaned: 'M7TEE', typed: 'M7TEE', viaRendering: false },
      manifest, eventRecord: null, eventMeta: null,
      latestSummary, seenSummary, anatomyFigureParts, twinConflict, stripModel,
    });
    expect(model.twin).not.toBeNull();
    expect(model.twin?.normalitySplit).toBe(true);
    expect(model.twin?.recency.kind).toBe('ordered');
  });

  it('BuildCallsignModel_ViaRenderingResolution_CarriesTheFlagAndTypedForm', () => {
    const model = buildCallsignModel({
      res: { key: 'M7TEE', record, cleaned: 'MW7TEE', typed: 'MW7TEE', viaRendering: true },
      manifest, eventRecord: null, eventMeta: null,
      latestSummary, seenSummary, anatomyFigureParts, twinConflict, stripModel,
    });
    expect(model.viaRendering).toBe(true);
    expect(model.cleaned).toBe('MW7TEE');
  });

  it('BuildCallsignModel_UnresolvedRecord_ReportsNotFound', () => {
    const model = buildCallsignModel({
      res: { key: null, record: null, cleaned: 'ZZ9ZZZ', typed: 'zz9zzz', viaRendering: false },
      manifest, eventRecord: null, eventMeta: null,
      latestSummary, seenSummary, anatomyFigureParts, twinConflict, stripModel,
    });
    expect(model.found).toBe(false);
    expect(model.key).toBe('ZZ9ZZZ');
    expect(model.carriedOrigin).toBe('neutral');
  });
});

describe('v1 dial height budget (pure, issue #921)', { tags: ['unit'] }, () => {
  const sighting = [{ vintage: '2026-06-23' }];
  const stack = (day: string, n: number) =>
    Array.from({ length: n }, (_, i) => ({ day, label: 'kind ' + i, state: false, assertedBy: [] }));

  it('DialGeometry_WhenAStackedClusterIsTiered_GrowsTheComposedScaleHeight', () => {
    // A four-row stack pushed onto a separation tier by a near-dated single lifts
    // clear of that single's caption (the tier steps by enough to clear it: prev
    // top 78, stack base 34, ceil(44/34) = 2 steps) and grows the panel to contain
    // it (extent 34 + 68 + 4*15 + 15 = 177; axis 177 + 14 = 191; height 265) —
    // no spill, no scrollbar, no caption overlap.
    const geo = dialGeometry(
      [
        { day: '2001-06-01', label: 'lone', state: false, assertedBy: [] },
        ...stack('2001-06-02', 4),
      ],
      sighting,
    );
    const fourStack = geo.events.find((e) => e.count === 4);
    expect(fourStack?.tier).toBe(2);
    expect(geo.axisTop).toBe(191);
    expect(geo.scaleHeight).toBe(265);
  });

  it('DialGeometry_WhenAFiveEventDay_GrowsThePanelRatherThanClippingOrScrolling', () => {
    // Tall stacks are the ACCEPTED design: a five-event day grows the panel
    // (extent 34 + 5*15 + 15 = 124; axis 124 + 14 = 138; height 212) instead of
    // clipping the top row or opening an internal scrollbar.
    const geo = dialGeometry(stack('2019-06-05', 5), sighting);
    expect(geo.events[0].count).toBe(5);
    expect(geo.scaleHeight).toBe(212);
    expect(geo.scaleHeight).toBeGreaterThan(210);
  });

  it('DialGeometry_WhenNothingNeedsExtraRoom_KeepsTheCompactDefault', () => {
    // A lone four-row stack still fits the compact default (extent 109 + 14 < 136),
    // so the panel does not grow needlessly.
    const geo = dialGeometry(stack('2019-06-05', 4), sighting);
    expect(geo.axisTop).toBe(136);
    expect(geo.scaleHeight).toBe(210);
  });

  it('DialGeometry_WhenANearDatedRunsMiddleMemberIsAStack_ComposesHeightAcrossTheRun', () => {
    // Three near-dated day-groups, the middle a stack: each caption lifts clear of
    // the previous one's full painted top, so the tiers step by more than one
    // where a stack intervenes (0, then 2 to clear the first single, then 4 to
    // clear the stack) and the tallest composed caption drives the height (the
    // last single reaches 46 + 136 + 32 = 214; axis 214 + 14 = 228; height 302).
    const geo = dialGeometry(
      [
        { day: '2001-06-01', label: 'first', state: false, assertedBy: [] },
        ...stack('2001-06-02', 3),
        { day: '2001-06-03', label: 'third', state: false, assertedBy: [] },
      ],
      sighting,
    );
    expect([...geo.events].map((e) => e.tier).sort((a, b) => a - b)).toEqual([0, 2, 4]);
    const midStack = geo.events.find((e) => e.count === 3);
    expect(midStack?.tier).toBe(2);
    expect(geo.scaleHeight).toBe(302);
  });
});

describe('v1 dial/rail round-2 collision treatments (ui, issue #921)', { tags: ['ui'] }, () => {
  const codated = [
    { day: '2020-01-01', label: 'licence issued', kindId: 'licence-issued', state: false, assertedBy: [] },
    { day: '2020-01-01', label: 'licence cancelled', kindId: 'licence-cancelled', state: false, assertedBy: [] },
  ];

  it('DialAndDates_KindTints_AreOnTheDialOnlyAndBothNameTheEvent', () => {
    // The dial keys its tint off data-kind; the event name is always present
    // there and in the dates table, so the tint is never the sole discriminator.
    const dialRoot = document.createElement('div');
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(dialRoot, cm({ dial: { hasEvents: true, events: codated } }));
    const dialKinds = [...dialRoot.querySelectorAll('.scale .ev .vstack .r')].map((r) => r.getAttribute('data-kind'));
    expect(dialKinds).toEqual(['licence-issued', 'licence-cancelled']);

    const railRoot = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(railRoot, cm({ dial: { hasEvents: true, events: codated } }));
    // The line draws no tint, so it carries no tint key: its entries are told
    // apart by name alone.
    expect(railRoot.querySelectorAll('.dates-line [data-kind]')).toHaveLength(0);
    expect(dialRoot.textContent ?? '').toContain('licence issued');
    expect([...railRoot.querySelectorAll('.dates-line .dates-event .what')].map((w) => w.textContent)).toEqual(['Licence issued', 'Licence cancelled']);
  });

  const g8nnz = () => ({
    hasEvents: true,
    events: [
      { day: '2018-10-18', label: 'licence issued', kindId: 'licence-issued', state: false, assertedBy: [] },
      { day: '2018-10-18', label: 'licence original start', kindId: 'licence-original-start', state: false, assertedBy: [] },
      { day: '2018-10-18', label: 'licence-version start', kindId: 'licence-version-original-start', state: false, assertedBy: [] },
    ],
    disagreements: [{
      kindLabel: 'licence-version start',
      camps: [
        { day: '1991-07-26', datasets: [{ title: '2020 register', href: '#', vintage: '2020-05-01' }] },
        { day: '2018-10-18', datasets: [{ title: '2024 register', href: '#', vintage: '2024-10-01' }] },
      ],
    }],
  });

  it('EvidenceDial_DisagreementNarrative_NamesBothDatesAndAPublicationPerSide', () => {
    // A fresh reader must be able to reconstruct the conflict: each side names its
    // publication, its asserted date, and the record adjudicates neither.
    const root = document.createElement('div');
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, cm({ dial: g8nnz() }));
    const text = root.querySelector('.dial-disagree')?.textContent ?? '';
    expect(text).toContain('26 July 1991');
    expect(text).toContain('18 October 2018');
    expect(text).toContain('2020 register');
    expect(text).toContain('2024 register');
    expect(text).toContain('disagree');
    expect(text).toContain('None is taken as the right one.');
  });

  it('EvidenceDial_DisagreementHead_CarriesAStyledDerivedTag', () => {
    // The provenance tag renders as the shared chip (item 6): it is present and
    // labelled, no longer a bare unstyled word.
    const root = document.createElement('div');
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, cm({ dial: g8nnz() }));
    expect(root.querySelector('.dial-disagree .dd-head .tb')?.textContent).toBe('derived');
  });

  it('EvidenceDial_WithinKindDisagreement_RendersADisputedMarkerPerCamp', () => {
    // Every distinct claim gets a marker (item 7): the competing 1991-07-26 value
    // is its own hollow disputed marker, and the version-start row inside the
    // 2018 stack reads disputed too — composing with the same-day stack.
    const root = document.createElement('div');
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, cm({ dial: g8nnz() }));
    expect(root.querySelectorAll('.scale .ev.disputed')).toHaveLength(1);
    expect(root.querySelectorAll('.scale .ev.stacked .vstack .r.disputed')).toHaveLength(1);
    // Two competing dated claims are visible on the instrument in total.
    const disputedRows = root.querySelectorAll('.scale .ev.disputed, .scale .ev .vstack .r.disputed');
    expect(disputedRows).toHaveLength(2);
  });

  it('EvidenceDial_TwoCampDisagreement_KeepsBothMarkersAtTheirTrueYears', () => {
    // The camps sit at their true x on the axis — a 1991 marker and a 2018 marker,
    // not one collapsed to the earliest-surviving value.
    const root = document.createElement('div');
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, cm({ dial: g8nnz() }));
    const markers = [...root.querySelectorAll('.scale .ev:not(.state)')];
    expect(markers).toHaveLength(2);
  });

  it('ExpandDisputedEvents_WhenAKindHasTwoCamps_YieldsAClaimPerCampInDayOrder', () => {
    const events = [{ day: '2018-10-18', label: 'licence-version start', kindId: 'licence-version-original-start', state: false, assertedBy: [] }];
    const disagreements = [{
      kindLabel: 'licence-version start',
      camps: [
        { day: '1991-07-26', datasets: [{ title: '2020 register', href: '#', vintage: '2020-05-01' }] },
        { day: '2018-10-18', datasets: [{ title: '2024 register', href: '#', vintage: '2024-10-01' }] },
      ],
    }];
    const out = expandDisputedEvents(events, disagreements);
    expect(out.map((e) => e.day)).toEqual(['1991-07-26', '2018-10-18']);
    expect(out.every((e) => e.disputed === true)).toBe(true);
  });

  it('ExpandDisputedEvents_WhenAKindHasThreeCamps_YieldsThreeDistinctClaims', () => {
    const events = [{ day: '2018-10-18', label: 'licence-version start', kindId: 'licence-version-original-start', state: false, assertedBy: [] }];
    const disagreements = [{
      kindLabel: 'licence-version start',
      camps: [
        { day: '1991-07-26', datasets: [{ title: 'a', href: '#', vintage: '2020-05-01' }] },
        { day: '2005-03-03', datasets: [{ title: 'b', href: '#', vintage: '2022-05-01' }] },
        { day: '2018-10-18', datasets: [{ title: 'c', href: '#', vintage: '2024-10-01' }] },
      ],
    }];
    const out = expandDisputedEvents(events, disagreements);
    expect(out).toHaveLength(3);
    expect(out.map((e) => e.day)).toEqual(['1991-07-26', '2005-03-03', '2018-10-18']);
  });

  // The second date here comes only from the disagreement, with no event of its
  // own. The published data gives every disputed date an event, so this guards
  // the case and does not describe a page anyone has seen.
  it('Dates_WhereTheFilesDisagree_LinkTheFilesBehindEveryDate', () => {
    const file = (date: string, page: string) => ({ title: 'Ofcom open data', href: '#', vintage: '2026-01-01', ref: { page, kind: 'published' as const, title: null, fullTitle: 'Ofcom open data', date, doubt: null } });
    const root = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, cm({ dial: {
      hasEvents: true,
      events: [{ day: '2024-07-10', label: 'licence-version start', kindId: 'licence-version-original-start', state: false, assertedBy: [{ ...file('14 Jan 2026', 'file-a.html'), nrows: 1 }] }],
      disagreements: [{ kindLabel: 'licence-version start', camps: [
        { day: '2024-07-10', datasets: [file('14 Jan 2026', 'file-a.html')] },
        { day: '2026-07-15', datasets: [file('24 Dec 2026', 'file-b.html')] },
      ] }],
    } }));
    const linked = [...root.querySelectorAll('.dates-line .dates-event')].map((event) => event.querySelector('a[href^="file-"]')?.getAttribute('href') ?? 'no link');
    expect(linked).toEqual(['file-a.html', 'file-b.html']);
  });

  it('Dates_WithinKindDisagreement_HasARowPerCamp', () => {
    const root = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, cm({ dial: g8nnz() }));
    expect(root.querySelectorAll('.dates-line .dates-event.disputed')).toHaveLength(2);
  });

  it('EvidenceDial_HeavyDisagreement_RendersEveryCampGrowsThePanelAndNudges', () => {
    // Heavy disagreement is designed behaviour (issue #921): no cap, the layout
    // machinery absorbs the density (five near-dated disputed markers take tiers
    // 0-4 and grow the panel past the compact default), and a high-density nudge
    // invites the reader into the narrative.
    const camps = ['2018-06-01', '2018-06-02', '2018-06-03', '2018-06-04', '2018-06-05']
      .map((day, i) => ({ day, datasets: [{ title: 'vintage ' + i, href: '#', vintage: '20' + (20 + i) + '-01-01' }] }));
    const dial = {
      hasEvents: true,
      events: [{ day: '2018-06-05', label: 'licence-version start', kindId: 'licence-version-original-start', state: false, assertedBy: [] }],
      sightings: [{ vintage: '2026-06-23' }],
      disagreements: [{ kindLabel: 'licence-version start', camps }],
    };
    expect(disputedClaimCount(dial.disagreements)).toBe(5);
    const root = document.createElement('div');
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, cm({ dial }));
    // All five distinct claims render as disputed markers — none summarised away.
    expect(root.querySelectorAll('.scale .ev.disputed')).toHaveLength(5);
    // The panel grew to absorb the near-dated density (composed height > default).
    const scaleH = parseInt(root.querySelector<HTMLElement>('.scale')?.style.getPropertyValue('--scale-h') ?? '0', 10);
    expect(scaleH).toBeGreaterThan(210);
    // The high-density "examine" nudge appears and routes into the narrative.
    const nudge = root.querySelector('.dial-dispute-nudge');
    expect(nudge?.textContent).toContain('5');
    expect(nudge?.querySelector('.nudge-cta')?.getAttribute('href')).toBe('#record-disagreements');
  });

  it('EventTimeline_WhenTheStartDatesFallTogether_OffersOurReadingOfTheDateAndWhatItRestsOn', () => {
    const root = document.createElement('div');
    const asserted = [{ title: 'Ofcom register snapshot', href: '#', vintage: '2026-06-23', nrows: 1 }];
    const dial = {
      hasEvents: true,
      events: [
        { day: '2018-10-18', label: 'licence issued', kindId: 'licence-issued', state: false, assertedBy: asserted },
        { day: '2018-10-18', label: 'licence original start — the earliest surviving in the asserting vintage', kindId: 'licence-original-start', state: false, assertedBy: asserted },
        { day: '2018-10-18', label: 'licence-version start — the earliest surviving in the asserting vintage', kindId: 'licence-version-original-start', state: false, assertedBy: asserted },
      ],
    };
    CALLSIGN_SECTION_REGISTRY['event-timeline'].mount(root, cm({ dial }));
    const originRow = root.querySelector('.surface');
    expect(originRow?.querySelector('details.origin-note summary')?.textContent).toBe('What “original start date” means');
    expect(originRow?.textContent).toContain('letter of 22 December 2017');
    expect(originRow?.textContent).toContain('our reading, not Ofcom’s');
  });
});

// The owner-reported round-4 defects and the batch minors (issue #921). The dial
// pip/axis alignment and the anatomy spacing are layout relations the stylesheet
// binds, so they are asserted against shell.css (the same approach the C1 grid
// tests use); the input-retention rule is asserted through its own seam.
describe('v1 round-4 fixes and minors (issue #921)', { tags: ['ui'] }, () => {
  const shellCss = fs.readFileSync('site/v1/shell.css', 'utf8');
  const tokensCss = fs.readFileSync('site/v1/tokens.css', 'utf8');

  it('EvidenceDial_WhenGrownHeadroom_SightingPipsHangFromTheComposedAxisOffset', () => {
    // Round-4 regression: near-dated captions grow the panel headroom and slide
    // the axis DOWN (a larger --axis-top), but the downward sighting pips stayed
    // pinned to the old compact 136px and detached from the axis line. Every
    // axis-anchored element — baseline, event stems, year ticks, state terminus
    // AND the sighting track — must read the one composed --axis-top offset.
    const camps = ['2018-06-01', '2018-06-02', '2018-06-03', '2018-06-04', '2018-06-05']
      .map((day, i) => ({ day, datasets: [{ title: 'vintage ' + i, href: '#', vintage: '20' + (20 + i) + '-01-01' }] }));
    const dial = {
      hasEvents: true,
      events: [{ day: '2018-06-05', label: 'licence-version start', kindId: 'licence-version-original-start', state: false, assertedBy: [] }],
      sightings: [{ vintage: '2026-06-23' }, { vintage: '2024-01-01' }],
      disagreements: [{ kindLabel: 'licence-version start', camps }],
    };
    const root = document.createElement('div');
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, cm({ dial }));
    const scale = root.querySelector<HTMLElement>('.scale');
    const axisTop = parseInt(scale?.style.getPropertyValue('--axis-top') ?? '0', 10);
    // The headroom grew, so the axis is pushed below the compact default.
    expect(axisTop).toBeGreaterThan(136);
    // The downward sighting pips are drawn on this grown composition …
    expect(root.querySelectorAll('.scale .si').length).toBeGreaterThan(0);
    // … and the stylesheet anchors that sighting track to the SAME composed
    // --axis-top the axis and event track use, so the pips follow the shift.
    expect(shellCss).toMatch(/\.scale \.si\{position:absolute;top:var\(--axis-top,136px\)\}/);
  });

  it('Anatomy_RoleEyebrow_IsSeparatedFromTheDescriptionByAStackedGap', () => {
    // The eyebrow ran straight into the description ("PREFIXThe UK country
    // block"). The meaning block now stacks vertically with a gap, so the role
    // label and the description are visibly separated rows, not run-together
    // inline text.
    expect(shellCss).toMatch(/\.anat \.m\{[^}]*flex-direction:column[^}]*\}/);
    expect(shellCss).toMatch(/\.anat \.m\{[^}]*gap:[^}]*\}/);
    // The role remains a block so it never abuts the description inline.
    expect(shellCss).toMatch(/\.anat \.m \.role\{[^}]*display:block[^}]*\}/);
  });

  it('SurfaceElevation_Token_DrawsNoShadowSoRegionsAreSeparatedByRulesAndSpace', () => {
    // A region is told from its neighbour by a rule or by space. Every rule
    // that still names the token therefore draws nothing.
    expect(tokensCss).toMatch(/--elevation:none;/);
  });

  it('Tokens_Palette_HoldsNoColourOtherThanBlackWhiteAndGrey', () => {
    // Nothing is carried by hue: every colour in the palette has equal red,
    // green, and blue.
    const colours = [...tokensCss.replace(/\/\*[^]*?\*\//g, '').matchAll(/#([0-9a-f]{6})\b/gi)].map(m => m[1] ?? '');
    expect(colours.length).toBeGreaterThan(5);
    expect(colours.filter(c => !(c.slice(0, 2) === c.slice(2, 4) && c.slice(2, 4) === c.slice(4, 6)))).toEqual([]);
  });

  it('PrimaryNav_Stylesheet_IsSetAtTheSizeOfBodyText', () => {
    // The links to the other pages read at the size of the text, not smaller.
    expect(shellCss).toMatch(/nav\.journeys a\{[^}]*font-size:16px/);
  });

  it('MobileDial_Stylesheet_SignalsHorizontalScrollAndGivesControls44pxTouchTargets', () => {
    // A5: the instrument's scale scrolls horizontally on a narrow viewport. Edge
    // shadows (background-attachment:local) on that scroller make the scroll
    // discoverable, and the highlight controls become ≥44px touch targets on
    // small screens.
    expect(shellCss).toMatch(/\.dial-scroll\{[^}]*background-attachment:local,local,scroll,scroll[^}]*\}/);
    expect(shellCss).toMatch(/\.dial-ctl button\{min-height:44px/);
  });
});

// The lookup box must never discard the reader's entered callsign, whatever the
// resolution concludes: after a not-found, an invalid format or a shard-fetch
// failure the typed callsign stays put so a typo is fixed in place, not retyped
// (issue #921). Preservation happens once at entry — before any resolution — so
// it structurally covers every downstream path.
describe('v1 lookup input retention (issue #921)', { tags: ['ui'] }, () => {
  function lookupBox(): HTMLInputElement {
    document.body.innerHTML = '<input id="csq" class="lk-in" placeholder="e.g. M7TEE">';
    return document.getElementById('csq') as HTMLInputElement;
  }

  it('LookupInput_AfterNotFoundLookup_RetainsTheEnteredCallsign', () => {
    const input = lookupBox();
    preserveLookupInput(document, 'M7ZZZ');
    expect(input.value).toBe('M7ZZZ');
  });

  it('LookupInput_AfterInvalidFormat_RetainsTheEnteredCallsign', () => {
    const input = lookupBox();
    preserveLookupInput(document, '!!bad!!');
    expect(input.value).toBe('!!bad!!');
  });

  it('LookupInput_AfterShardFetchFailure_RetainsTheEnteredCallsign', () => {
    // Set at entry, before any fetch, so a later fetch failure cannot empty it.
    const input = lookupBox();
    preserveLookupInput(document, 'G4ABC');
    expect(input.value).toBe('G4ABC');
  });

  it('LookupInput_WhenNoCallsignEntered_LeavesThePlaceholderShowing', () => {
    const input = lookupBox();
    preserveLookupInput(document, '   ');
    expect(input.value).toBe('');
  });
});

// Coined vocabulary and provenance chips become click-toggled popovers with the
// definition inline — the interaction grammar for jargon (issue #921, B1). The
// popover is a plain <details> so it works with no script; the enhancement makes
// the set well-mannered (one open at a time, Escape-dismissable).
describe('v1 glossary popovers (issue #921, B1)', { tags: ['ui'] }, () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('ProvenanceChip_Rendered_KeepsItsChipTextAndCarriesTheMechanismDefinition', () => {
    // The chip still reads "derived"; clicking it now explains what that means,
    // naming the mechanism (worked out from the files) — never a verdict.
    const chip = provenanceChip('derived');
    expect(chip.matches('details.term.prov-term')).toBe(true);
    expect(chip.querySelector('.tb')?.textContent).toBe('derived');
    expect(chip.querySelector('.pop')?.textContent).toContain('worked out from the Ofcom files we hold');
  });

  it('InlineTerm_WithNoScript_RevealsItsDefinitionOnTheOpenState', () => {
    // The no-JS baseline: a plain <details> whose definition shows when open, so
    // the affordance never depends on the enhancement script.
    const term = inlineTerm('sighting');
    document.body.appendChild(term);
    expect(term.querySelector('summary')?.textContent).toBe('Sighting');
    term.open = true;
    expect(term.querySelector('.pop')?.textContent).toContain('One publication that lists a callsign');
  });

  it('TermPopovers_WhenOneOpens_TheOthersClose', () => {
    const a = inlineTerm('vintage');
    const b = inlineTerm('publication');
    document.body.append(a, b);
    wireTermPopovers(document);
    a.open = true; a.dispatchEvent(new Event('toggle'));
    b.open = true; b.dispatchEvent(new Event('toggle'));
    expect(a.open).toBe(false);
    expect(b.open).toBe(true);
  });

  it('TermPopovers_OnEscape_AllClose', () => {
    const a = termCue('eventTime');
    document.body.appendChild(a);
    wireTermPopovers(document);
    a.open = true; a.dispatchEvent(new Event('toggle'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(a.open).toBe(false);
  });

  it('EvidenceDial_InferredFinding_IsAClickTogglePopoverNotBarePlainText', () => {
    const root = document.createElement('div');
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, cm({
      dial: {
        hasEvents: true,
        events: [{ day: '2021-04-16', label: 'licence issued', state: false, assertedBy: [] }],
        sightings: [{ vintage: '2026-06-23' }],
        findings: [{ statement: 'One licence: originated 2021-04-16', caveats: [] }],
      },
    }));
    const finding = root.querySelector('.dial-finding');
    expect(finding?.querySelector('details.term.prov-term .tb')?.textContent).toBe('inferred');
    expect(finding?.querySelector('.pop')?.textContent).toContain('reading of the values held here');
  });

  it('RawDataPage_FoldAndProjection_AreGlossedAtFirstUse', () => {
    // D1: the raw-data guide introduces its internal "fold" metaphor and
    // "projection" with plain-English first-use glosses so a non-specialist can
    // decode them.
    const html = fs.readFileSync('site/v1/how-to-get-the-raw-data.html', 'utf8');
    expect(html).toContain('the build step that assembles each database from the raw files');
    expect(html).toContain('a rebuild from the raw files, never a re-interpretation');
  });

  it('EvidenceDial_TrackLabels_KeepTheirVerbatimGlossAndGainAPopoverCue', () => {
    // The one-line gloss stays verbatim in the prose (the cue is a trailing
    // sibling), and a "?" cue opens the fuller definition as a popover.
    const root = document.createElement('div');
    RETIRED_CALLSIGN_SECTIONS['the-evidence-dial'].mount(root, cm({
      dial: { hasEvents: true, events: [{ day: '2021-04-16', label: 'licence issued', state: false, assertedBy: [] }], sightings: [{ vintage: '2026-06-23' }] },
    }));
    const evLab = root.querySelector('.tracklab.event');
    expect(evLab?.querySelector('details.term.cue')).not.toBeNull();
    // The verbatim gloss is still contiguous within the label text.
    expect(evLab?.textContent).toContain(EVENT_TIME_GLOSS);
  });
});
