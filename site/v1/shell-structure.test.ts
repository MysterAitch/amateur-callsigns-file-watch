// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assertNonEmpty } from '../../src/testing/non-vacuity.ts';
import { V1_COPY } from './copy.js';
import { renderHomeSections, defaultHomeModel } from './home-sections.js';
import { renderStatic as renderTimelineStatic } from './timeline-sections.js';
import { renderBreadcrumb } from './page-parts.js';
import { lookupBreadcrumb } from './callsign-page.js';
import { servedV1Page } from '../../src/testing/served-v1-page.ts';

// The shared shell's structure, held on every page the v1 surface serves at
// the site root (the deploy copies site/v1/*.html there, so that glob IS the
// set). Three things a visitor meets before any page-specific content:
// - a skip link, first in tab order, so a keyboard user is not made to walk
//   the seven-link journey nav on every page;
// - section titles that are headings, so a heading list gives an outline of
//   the page rather than its title alone;
// - a description of the page for anything that previews a link to it.
// Test names follow Subject_Scenario_Outcome per project convention.

const V1 = path.join('site', 'v1');
const PAGES = fs.readdirSync(V1).filter((f) => f.endsWith('.html')).sort();
const committed = (file: string): string => fs.readFileSync(path.join(V1, file), 'utf8');
// A page is read with what the deploy writes into it.
const read = (file: string): string => (file.endsWith('.html') ? servedV1Page(file) : committed(file));
const parse = (html: string): Document => new DOMParser().parseFromString(html, 'text/html');

// The not-found page is served at whatever path was missed, so it carries a
// <base href> to resolve its assets and nav from any depth. A fragment-only
// link resolves against that base too: "#main" there means the home page's
// main, so a skip link would navigate away from the page it sits on.
const BASE_HREF_PAGES = new Set(['404.html']);

// ---------------------------------------------------------------------------
// Skip link

const FOCUSABLE = 'a[href], button, input, select, textarea, summary, [tabindex]';

/** Why a page's skip link does not work, or [] when it does. */
function skipLinkFaults(doc: Document): string[] {
  const faults: string[] = [];
  const first = doc.body.querySelector(FOCUSABLE);
  if (first === null || !first.matches('a.skip')) {
    faults.push(`first focusable is ${first === null ? 'nothing' : first.outerHTML.slice(0, 60)}, not a.skip`);
    return faults;
  }
  if (first.parentElement !== doc.body) faults.push('skip link is not a direct child of body');
  const href = first.getAttribute('href') ?? '';
  if (!href.startsWith('#') || href.length === 1) {
    faults.push(`skip link href ${href} is not an in-page fragment`);
    return faults;
  }
  const target = doc.getElementById(href.slice(1));
  if (target === null) faults.push(`skip link target ${href} does not exist`);
  else if (target.tagName !== 'MAIN') faults.push(`skip link target ${href} is a ${target.tagName}, not the main landmark`);
  // Focus must move to the target, not only the viewport: without tabindex a
  // landmark is not focusable, focus stays on the body, and where the next Tab
  // lands is left to each browser's sequential-navigation starting point.
  else if (target.getAttribute('tabindex') !== '-1') faults.push(`skip link target ${href} is not programmatically focusable (tabindex="-1")`);
  if (doc.querySelectorAll('main').length !== 1) faults.push(`page has ${doc.querySelectorAll('main').length} main elements`);
  if ((first.textContent ?? '').trim() === '') faults.push('skip link has no text');
  return faults;
}

describe('skipLinkFaults (the checker itself, on constructed pages)', { tags: ['unit'] }, () => {
  it('SkipLinkFaults_WhenTheSkipLinkIsFirstAndLandsOnMain_ReportsNothing', () => {
    expect(skipLinkFaults(parse('<a class="skip" href="#main">Skip to content</a><nav><a href="x">X</a></nav><main id="main" tabindex="-1"></main>'))).toEqual([]);
  });

  it('SkipLinkFaults_WhenTheMainLandmarkCannotTakeFocus_ReportsIt', () => {
    expect(skipLinkFaults(parse('<a class="skip" href="#main">Skip</a><main id="main"></main>'))).toEqual(['skip link target #main is not programmatically focusable (tabindex="-1")']);
  });

  it('SkipLinkFaults_WhenANavLinkPrecedesIt_ReportsTheFirstFocusable', () => {
    expect(skipLinkFaults(parse('<nav><a href="x">X</a></nav><a class="skip" href="#main">Skip</a><main id="main"></main>'))).toHaveLength(1);
  });

  it('SkipLinkFaults_WhenItSitsInsideTheHeader_ReportsIt', () => {
    expect(skipLinkFaults(parse('<div id="sitebar"><a class="skip" href="#main">Skip</a></div><main id="main" tabindex="-1"></main>'))).toEqual(['skip link is not a direct child of body']);
  });

  it('SkipLinkFaults_WhenTheTargetIsMissingOrNotMain_ReportsEach', () => {
    expect(skipLinkFaults(parse('<a class="skip" href="#main">Skip</a><main></main>'))).toEqual(['skip link target #main does not exist']);
    expect(skipLinkFaults(parse('<a class="skip" href="#main">Skip</a><div id="main"></div><main></main>'))).toEqual(['skip link target #main is a DIV, not the main landmark']);
  });

  it('SkipLinkFaults_WhenThePageHasNoFocusableAtAll_ReportsIt', () => {
    expect(skipLinkFaults(parse('<main id="main"><p>Text</p></main>'))).toEqual(['first focusable is nothing, not a.skip']);
  });
});

// ---------------------------------------------------------------------------
// Header and footer

describe('v1 shell - what each page holds before the site is built', { tags: ['ui'] }, () => {
  it('V1Pages_AsCommitted_CarryNoHeaderOrFooterOfTheirOwn', () => {
    // The deploy writes both (src/ci/build-v1-shell.ts). A copy written into a
    // page by hand is one that can fall behind.
    for (const page of assertNonEmpty(PAGES, 'site/v1/*.html')) {
      const doc = parse(committed(page));
      expect(doc.querySelectorAll('header.sitebar, footer.sitefoot, .chip.asof'), page).toHaveLength(0);
    }
  });

  it('CallsignPage_BeforeAnythingIsLookedUp_HasTheTrailThatALookupStartsFrom', () => {
    // Written by hand in the page, and drawn by the script once a callsign has
    // been looked up.
    const trail = (nav: Element | null): string[] => [...(nav?.children ?? [])].map((n) => `${n.tagName} ${n.textContent ?? ''} ${n.getAttribute('href') ?? ''}`);
    const served = trail(parse(read('callsign.html')).querySelector('#breadcrumb nav.crumbs'));
    expect(served).toEqual(trail(renderBreadcrumb(lookupBreadcrumb(null))));
    expect(served).toHaveLength(3);
  });
});

describe('v1 shell - skip link on every page', { tags: ['ui'] }, () => {
  it('V1Pages_TheSetChecked_IsEveryRootServedPage', () => {
    assertNonEmpty(PAGES, 'site/v1/*.html');
    expect(PAGES).toEqual(expect.arrayContaining(['index.html', 'ofcom-open-data.html', 'ofcom-foi-responses.html', 'reference-tables.html', 'callsign.html', 'on-this-day.html', 'timeline.html', 'using-the-data.html', 'glossary.html', 'anatomy.html', '404.html']));
  });

  it('V1Pages_WhenFirstTabbedInto_OfferASkipLinkThatLandsOnTheMainLandmark', () => {
    const checked = PAGES.filter((p) => !BASE_HREF_PAGES.has(p));
    assertNonEmpty(checked, 'pages with a skip link');
    // Every page's faults at once, so one failing page does not hide the next.
    expect(Object.fromEntries(checked.map((page) => [page, skipLinkFaults(parse(read(page)))]).filter(([, f]) => f.length > 0))).toEqual({});
  });

  it('NotFoundPage_BecauseItResolvesFragmentsAgainstItsBaseHref_CarriesNoSkipLinkThatWouldLeaveThePage', () => {
    for (const page of BASE_HREF_PAGES) {
      const doc = parse(read(page));
      // If the base goes, this page should gain the skip link like the rest.
      expect(doc.querySelector('base[href]'), page).not.toBeNull();
      expect(doc.querySelector('a.skip'), page).toBeNull();
    }
  });

  it('ShellStylesheet_SkipLink_IsHiddenUntilFocusedAndThenShown', () => {
    const css = read('shell.css');
    const rule = (selector: RegExp): string => {
      const m = new RegExp(`(?:^|\\})\\s*${selector.source}\\s*\\{([^}]*)\\}`, 'm').exec(css);
      return m?.[1] ?? '';
    };
    const top = (decls: string): number | null => {
      const m = /(?:^|;)\s*top:(-?[\d.]+)(px|rem)/.exec(decls);
      return m === null ? null : Number(m[1]) * (m[2] === 'rem' ? 16 : 1);
    };
    // At rest it sits above the top of the page, wholly off-screen.
    expect(rule(/\.skip/)).toMatch(/position:absolute/);
    expect(top(rule(/\.skip/)) ?? 0).toBeLessThan(-40);
    // Shown on any focus, not only :focus-visible, so a pointer user who tabs
    // after clicking still sees where focus is: focused, it comes back on screen.
    expect(top(rule(/\.skip:focus/)) ?? -1).toBeGreaterThanOrEqual(0);
  });

  it('ShellStylesheet_MainLandmarkFocusedBySkipLink_DrawsNoOutlineRoundThePage', () => {
    // Focus lands on main so the next Tab starts there; it is not a control, so
    // it is not outlined.
    expect(read('shell.css')).toMatch(/(?:^|\})\s*main\[tabindex="-1"\]:focus\s*\{[^}]*outline:none/m);
  });
});

// ---------------------------------------------------------------------------
// Header and footer

/** A page's header or footer with the build-stamped figures taken out, so pages compare on structure and wording. */
function chromeOf(doc: Document, selector: string): string {
  const node = doc.querySelector(selector)?.cloneNode(true) as Element | undefined;
  if (node === undefined) return '(none)';
  node.querySelector('.chip')?.remove();
  // The header's lookup form is on some pages and not others, and the menu's
  // second row differs from section to section, each by a rule held in its own
  // test below.
  node.querySelector('form')?.remove();
  node.querySelector('.bar-section')?.remove();
  for (const a of node.querySelectorAll('a[aria-current]')) a.removeAttribute('aria-current');
  return (node.outerHTML).replace(/\s+/g, ' ').replace(/> </g, '><');
}

describe('v1 shell - the same header and footer on every page', { tags: ['ui'] }, () => {
  it('V1Pages_AsServed_ShareOneHeaderThatLeadsWithTheSiteNameAndHoldsNoSeparators', () => {
    assertNonEmpty(PAGES, 'site/v1/*.html');
    const headers = new Map(PAGES.map((page) => [page, chromeOf(parse(read(page)), 'header.sitebar')]));
    expect(new Set(headers.values()).size, JSON.stringify([...headers], null, 1)).toBe(1);
    for (const page of PAGES) {
      const bar = parse(read(page)).querySelector('header.sitebar');
      const links = [...(bar?.querySelectorAll('nav > *') ?? [])];
      expect(links.length, page).toBeGreaterThan(1);
      expect(links.filter((n) => n.tagName !== 'A'), page).toEqual([]);
      const first = bar?.querySelector('a');
      expect(first?.textContent, page).toBe('UK amateur radio callsigns');
      expect(first?.getAttribute('href'), page).toBe('index.html');
      expect(bar?.querySelector('.topbar'), page).toBeNull();
    }
  });

  it('V1Pages_AsServed_MarkThemselvesInTheMenuSoThatNoPageIsLeftOutOfIt', () => {
    // Four have no link of their own: a release (file.html is its template) is
    // reached from the lists of them, the not-found page by accident, and the
    // other two are old addresses that send a reader on.
    const unlisted = ['404.html', 'file.html', 'files.html', 'how-to-get-the-raw-data.html'];
    for (const page of PAGES) {
      const current = [...parse(read(page)).querySelectorAll('header.sitebar a[aria-current="page"]')].map((a) => a.getAttribute('href'));
      expect(current, page).toEqual(unlisted.includes(page) ? [] : [page]);
    }
  });

  it('V1Pages_InOneSection_ShareOneSecondRow', () => {
    const rows = new Map<string, Set<string>>();
    for (const page of PAGES) {
      const bar = parse(read(page)).querySelector('header.sitebar');
      const section = bar?.querySelector('nav.journeys a[aria-current="true"]')?.textContent ?? '(none)';
      const pages = [...(bar?.querySelectorAll('nav.section-pages a') ?? [])].map((a) => a.getAttribute('href')).join(' ');
      rows.set(section, (rows.get(section) ?? new Set()).add(pages));
    }
    expect([...rows.keys()].sort()).toEqual(['(none)', 'Callsigns', 'Data', 'Summaries']);
    for (const [section, seen] of rows) expect(seen.size, section).toBe(1);
    expect([...(rows.get('(none)') ?? [])]).toEqual(['']);
  });

  it('V1Pages_AsServed_OfferALookupInTheHeaderUnlessThePageHoldsItsOwn', () => {
    // One lookup a page: the front page and the lookup page hold a form of
    // their own (its box is #csq), and every other page offers one in the
    // header. Two on a page would be two boxes asking the same question.
    const withOwn = PAGES.filter((page) => parse(read(page)).querySelector('main #csq') !== null);
    expect(withOwn.sort()).toEqual(['callsign.html', 'index.html']);
    for (const page of PAGES) {
      const doc = parse(read(page));
      const forms = [...doc.querySelectorAll('header.sitebar form')];
      expect(forms.length, page).toBe(withOwn.includes(page) ? 0 : 1);
      for (const form of forms) {
        expect(form.getAttribute('action'), page).toBe('callsign.html');
        expect(form.getAttribute('method'), page).toBe('get');
        expect([...form.querySelectorAll('input')].map((i) => i.getAttribute('name')), page).toEqual(['c']);
        const id = form.querySelector('input')?.getAttribute('id');
        expect(doc.querySelectorAll(`[id="${id}"]`).length, page).toBe(1);
        expect(form.querySelector('label')?.getAttribute('for'), page).toBe(id);
      }
    }
  });

  it('V1Pages_AsServed_AreTitledWithWhatThePageIsAndNotWithTheSiteNameAndAPath', () => {
    const titles = new Map(PAGES.map((page) => [page, (parse(read(page)).querySelector('main h1')?.textContent ?? '').trim()]));
    for (const [page, title] of titles) {
      expect(title.length, page).toBeGreaterThan(3);
      expect(title, page).not.toContain('callsign-record');
      expect(title, page).not.toContain(' / ');
      expect(title[0], page).toBe(title[0]?.toUpperCase());
      expect(parse(read(page)).querySelector('main h1 .path'), page).toBeNull();
    }
    expect(new Set(titles.values()).size).toBe(titles.size);
  });

  it('V1Pages_AsServed_NameTheSiteInTheTabAsTheHeaderDoes', () => {
    // The tab is where a reader finds the page again among others. It named
    // the site by an internal identifier the header had stopped using.
    const tabs = new Map(PAGES.map((page) => [page, (parse(read(page)).querySelector('title')?.textContent ?? '').trim()]));
    for (const [page, tab] of tabs) {
      expect(tab, page).not.toContain('callsign-record');
      expect(tab.endsWith('UK amateur radio callsigns'), `${page}: ${tab}`).toBe(true);
      // What the page is comes first, so it survives a narrow tab.
      if (page !== 'index.html') expect(tab, page).toMatch(/^.{4,} · UK amateur radio callsigns$/);
    }
    expect(tabs.get('index.html')).toBe('UK amateur radio callsigns');
    expect(new Set(tabs.values()).size).toBe(tabs.size);
  });

  it('V1Pages_ReachedFromTheHeader_CarryNoBreadcrumbRepeatingTheirName', () => {
    // The header marks the current page, and the heading names it. A trail of
    // "Home → this page" said it a third time. The lookup page keeps its
    // trail: it is the one page with a level beneath it, the callsign.
    for (const page of PAGES) {
      const doc = parse(read(page));
      if (page === 'callsign.html') {
        expect(doc.querySelector('#breadcrumb'), page).not.toBeNull();
        continue;
      }
      expect(doc.querySelector('#breadcrumb'), page).toBeNull();
      expect(doc.querySelector('.crumbs'), page).toBeNull();
    }
  });

  it('V1Pages_AsServed_PutNothingAboveTheirHeadingToLabelWhatKindOfPageItIs', () => {
    for (const page of PAGES) {
      expect(parse(read(page)).querySelector('main header.head .ey'), page).toBeNull();
    }
  });

  it('V1Pages_AsServed_ShareOneFooterThatSaysWhoDoesNotRunTheSite', () => {
    const footers = new Map(PAGES.map((page) => [page, chromeOf(parse(read(page)), 'footer.sitefoot')]));
    expect(new Set(footers.values()).size, JSON.stringify([...footers], null, 1)).toBe(1);
    expect([...footers.values()][0]).toContain('Not run by Ofcom');
  });
});

// ---------------------------------------------------------------------------
// Headings

// Content an HTML heading may not hold (a heading takes phrasing content
// only): a disclosure or a form control inside one also lands in the
// heading's accessible name.
const NOT_IN_A_HEADING = 'details, summary, button, input, select, textarea';

/** Why a rendered page or region does not give a sane outline, or [] when it does. */
function outlineFaults(root: ParentNode, opts: { h1: number | null }): string[] {
  const faults: string[] = [];
  const headings = [...root.querySelectorAll('h1, h2, h3, h4, h5, h6')];
  const h1s = headings.filter((h) => h.tagName === 'H1');
  if (opts.h1 !== null && h1s.length !== opts.h1) faults.push(`${h1s.length} h1 elements, expected ${opts.h1}`);
  for (const lbl of root.querySelectorAll('.lbl')) {
    const isHeading = lbl.tagName === 'H2' || [...lbl.children].some((c) => c.tagName === 'H2');
    if (!isHeading) faults.push(`section label "${(lbl.textContent ?? '').trim()}" is a ${lbl.tagName} with no heading`);
  }
  for (const h of root.querySelectorAll('[role="heading"]')) faults.push(`"${(h.textContent ?? '').trim()}" is a heading by role, not by element`);
  let previous = 0;
  for (const h of headings) {
    const level = Number(h.tagName[1]);
    if (previous > 0 && level > previous + 1) faults.push(`"${(h.textContent ?? '').trim()}" jumps from h${previous} to h${level}`);
    previous = level;
    if ((h.textContent ?? '').trim() === '') faults.push(`an empty h${level}`);
    const inside = h.querySelector(NOT_IN_A_HEADING);
    if (inside !== null) faults.push(`h${level} "${(h.textContent ?? '').trim()}" holds a ${inside.tagName}`);
  }
  return faults;
}

describe('outlineFaults (the checker itself, on constructed pages)', { tags: ['unit'] }, () => {
  const body = (html: string): HTMLElement => parse(html).body;

  it('OutlineFaults_WhenEveryLabelIsAHeadingUnderOneTitle_ReportsNothing', () => {
    expect(outlineFaults(body('<h1>T</h1><h2 class="lbl">a</h2><h3>x</h3><div class="lbl"><h2>b</h2><span class="ax">c<details><summary>?</summary></details></span></div>'), { h1: 1 })).toEqual([]);
  });

  it('OutlineFaults_WhenALabelIsAStyledDiv_ReportsThatLabel', () => {
    expect(outlineFaults(body('<h1>T</h1><div class="lbl">the evidence</div>'), { h1: 1 })).toEqual(['section label "the evidence" is a DIV with no heading']);
  });

  it('OutlineFaults_WhenALabelIsAHeadingOnlyByRole_ReportsIt', () => {
    expect(outlineFaults(body('<h1>T</h1><div class="lbl" role="heading" aria-level="2">x</div>'), { h1: 1 })).toEqual([
      'section label "x" is a DIV with no heading',
      '"x" is a heading by role, not by element',
    ]);
  });

  it('OutlineFaults_WhenTheTitleIsMissingOrDoubled_ReportsTheCount', () => {
    expect(outlineFaults(body('<h2>a</h2>'), { h1: 1 })).toEqual(['0 h1 elements, expected 1']);
    expect(outlineFaults(body('<h1>a</h1><h1>b</h1>'), { h1: 1 })).toEqual(['2 h1 elements, expected 1']);
  });

  it('OutlineFaults_WhenALevelIsSkippedOrAHeadingHoldsADisclosure_ReportsEach', () => {
    expect(outlineFaults(body('<h1>T</h1><h3>deep</h3>'), { h1: 1 })).toEqual(['"deep" jumps from h1 to h3']);
    expect(outlineFaults(body('<h1>T</h1><h2>a<details><summary>?</summary></details></h2>'), { h1: 1 })).toEqual(['h2 "a?" holds a DETAILS']);
  });
});

describe('v1 shell - headings on every page', { tags: ['ui'] }, () => {
  beforeEach(() => { document.body.replaceChildren(); });

  it('V1Pages_AsServed_GiveAnOutlineOfSectionHeadingsUnderOneTitle', () => {
    // Every page's faults at once, so one failing page does not hide the next.
    expect(Object.fromEntries(PAGES.map((page) => [page, outlineFaults(parse(read(page)).body, { h1: 1 })]).filter(([, f]) => f.length > 0))).toEqual({});
  });

  it('V1Pages_AsServed_StartEveryHeadingWithACapital', () => {
    // Headings were once shown in capitals by the stylesheet, and written in
    // lower case. When that styling went, three pages kept the lower case.
    const lower = PAGES.flatMap((page) => [...parse(read(page)).querySelectorAll('main :is(h1, h2, h3, h4)')]
      .map((h) => (h.textContent ?? '').trim())
      .filter((text) => /^\p{Ll}/u.test(text))
      .map((text) => `${page}: ${text}`));
    expect(lower).toEqual([]);
  });

  it('AnatomyPage_SectionsOtherPagesLinkTo_AreHeadedWithTheWordsOfTheLink', () => {
    const c = V1_COPY.callsign.thisForm;
    const doc = parse(read('anatomy.html'));
    const heading = (id: string) => doc.getElementById(id)?.textContent;
    expect([heading('special'), heading('parts'), heading('slashes'), heading('who')])
      .toEqual([c.specialLink, c.partsLink, c.slashesLink, c.whoLink]);
  });

  it('HomePage_WhenItsScriptRendersTheSections_EverySectionLabelIsAHeading', () => {
    const root = document.createElement('div');
    document.body.appendChild(root);
    renderHomeSections(root, defaultHomeModel());
    assertNonEmpty([...root.querySelectorAll('h2')], 'home section headings');
    expect(outlineFaults(root, { h1: 1 })).toEqual([]);
  });

  it('TimelinePage_WhenRenderedFromItsManifest_EverySectionLabelIsABareHeadingWithNothingRidingBesideIt', () => {
    const surface = renderTimelineStatic({
      schemaVersion: 1,
      asAt: '2020-06-23',
      datasets: [{ key: 'a', vintage: '2020-06-23', title: 'A' }],
      kinds: [{ id: 'licence-cancelled', label: 'licence cancelled' }],
      caveats: [],
      histograms: { 'licence-cancelled': [['2019', 1], ['2020', 0]] },
      totals: { 'licence-cancelled': 1 },
      buckets: [
        { year: '2019', perKind: { 'licence-cancelled': 1 }, startsToDate: 0, activeReservations: 0, topSeries: [], datasetIdxs: [0], caveatIds: [] },
        { year: '2020', perKind: {}, startsToDate: 0, activeReservations: 0, topSeries: [], datasetIdxs: [], caveatIds: [] },
      ],
    } as never);
    const host = document.createElement('main');
    const title = document.createElement('h1');
    title.textContent = 'Timeline';
    host.append(title, surface);
    assertNonEmpty([...surface.querySelectorAll('.lbl')], 'timeline section labels');
    expect(outlineFaults(host, { h1: 1 })).toEqual([]);
    // A section label is the heading itself: a chip or a glossary disclosure
    // beside one gave the page a second look for the same kind of heading.
    for (const label of surface.querySelectorAll('.lbl')) {
      expect(label.tagName).toBe('H2');
      expect(label.querySelector('details, .ax')).toBeNull();
    }
  });

  it('ShellStylesheet_SectionLabel_IsSetAsASectionHeadingInOneRuleAndNoPageRestatesIt', () => {
    // One rule in the shell, so a label reads the same whether it is an h2 or a
    // div wrapping one, on every page. Page-local copies drift: the raw-data
    // page's labels rendered bold while the glossary's did not. The rule states
    // its own size and weight, so neither form falls back to a browser's
    // heading defaults.
    const css = read('shell.css');
    const lbl = /(?:^|\})\s*\.lbl\s*\{([^}]*)\}/m.exec(css)?.[1] ?? '';
    expect(lbl).toMatch(/font-size:20px/);
    expect(lbl).toMatch(/font-weight:600/);
    expect(lbl).not.toMatch(/text-transform/);
    for (const page of PAGES) {
      const styles = [...parse(read(page)).querySelectorAll('style')]
        .map((s) => (s.textContent ?? '').replace(/\/\*[^]*?\*\//g, '')).join('\n');
      expect(styles, page).not.toMatch(/\.lbl\b/);
      expect(styles, page).not.toMatch(/\.hx-/);
    }
  });
});

// ---------------------------------------------------------------------------
// Descriptions

describe('v1 shell - a description on every page', { tags: ['ui'] }, () => {
  const descriptions = (): Map<string, string> => {
    const out = new Map<string, string>();
    for (const page of PAGES) {
      const metas = parse(read(page)).querySelectorAll('meta[name="description"]');
      expect(metas.length, page).toBe(1);
      out.set(page, (metas[0]?.getAttribute('content') ?? '').trim());
    }
    return out;
  };

  it('V1Pages_EachCarry_OneNonEmptyDescriptionOfTheirOwn', () => {
    const all = descriptions();
    assertNonEmpty([...all.keys()], 'pages with descriptions');
    for (const [page, text] of all) {
      expect(text.length, page).toBeGreaterThanOrEqual(50);
      // Search results and link previews cut text at about 155 to 160
      // characters, mid-sentence.
      expect(text.length, page).toBeLessThanOrEqual(155);
    }
    expect(new Set(all.values()).size).toBe(all.size);
  });

  it('V1Pages_Descriptions_StateNoFigureOrDateThatTheNextPublicationWouldMakeFalse', () => {
    // A description is written once and read for as long as the page stands;
    // the figures and dates the pages state are stamped from the data instead.
    for (const [page, text] of descriptions()) expect(text, page).not.toMatch(/\d/);
  });

  it('V1Pages_Descriptions_AreTypedInPlainKeyboardCharacters', () => {
    for (const [page, text] of descriptions()) expect(text, page).toMatch(/^[\x20-\x7e]+$/);
  });
});
