// @vitest-environment jsdom
import * as fs from 'node:fs';
import { describe, it, expect, beforeEach } from 'vitest';
import { enhanceTermLinks, markScrollingTables } from './anatomy-page.js';
import { glossaryAnchorId } from './glossary.js';
import { V1_COPY } from './copy.js';
import { servedV1Page } from '../../src/testing/served-v1-page.ts';

// The v1 anatomy / structure-reference page (issue #931). These exercise the
// static no-JS baseline (the coined terms link to real glossary anchors, every
// sourced-fact table names its source)
// and the progressive-enhancement layer (each term link upgrades into an inline
// glossary popover, and an unknown term is left as an honest plain link). Test
// names follow Subject_Scenario_Outcome and cover the non-happy paths.

type GlossaryKey = keyof typeof V1_COPY.glossary;

const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
const ANATOMY_HTML = servedV1Page('anatomy.html');

function parse(): Document {
  return new DOMParser().parseFromString(ANATOMY_HTML, 'text/html');
}

// Mount the page's <main> into the test's own document, so the enhancement (which
// builds popover nodes with the global document) and the mounted markup share one
// document.
function mountMain(): void {
  const doc = parse();
  const main = doc.querySelector('main');
  document.body.innerHTML = '';
  if (main !== null) document.body.appendChild(document.importNode(main, true));
}

// jsdom lays nothing out, so a box's widths are given: the first box under
// <main> takes the first pair, and so on; the rest are left fitting (0/0).
function boxesWithWidths(widths: Array<[number, number]>): HTMLElement[] {
  const boxes = [...document.querySelectorAll<HTMLElement>('main .overflow')];
  widths.forEach(([scroll, client], i) => {
    const box = boxes[i];
    if (box === undefined) throw new Error(`no table box ${i}`);
    Object.defineProperty(box, 'scrollWidth', { configurable: true, value: scroll });
    Object.defineProperty(box, 'clientWidth', { configurable: true, value: client });
  });
  return boxes;
}

describe('v1 anatomy page — static baseline (issue #931)', { tags: ['unit'] }, () => {
  it('AnatomyPage_RobotsMeta_WithholdsFromCrawlersPreLaunch', () => {
    expect(ANATOMY_HTML).toContain('<meta name="robots" content="noindex">');
  });

  it('AnatomyPage_Sources_CarryNoUnfinishedPlaceholder', () => {
    // A note that something is still "to be confirmed" reads as a page left
    // half-written; a source line states what it links to, finished.
    const sources = norm(parse().querySelector('main')?.textContent);
    expect(sources).not.toMatch(/to be confirmed|\bTBC\b|\bTODO\b/i);
  });

  it('AnatomyPage_EveryTableBox_ScrollsRatherThanSpillingPastItsPanel', () => {
    // Every table fits its box as laid out now, and this is what happens if one
    // stops fitting. The overflow rule once applied only inside the diagram's
    // figure, so the hand-authored boxes spilled. This reads the page's own stylesheet through
    // jsdom's cascade: layout cannot be measured in jsdom, but which rule
    // reaches each box can.
    const doc = new DOMParser().parseFromString(ANATOMY_HTML, 'text/html');
    document.documentElement.replaceChildren(...[...doc.documentElement.childNodes].map((n) => document.importNode(n, true)));
    const boxes = [...document.querySelectorAll<HTMLElement>('main .overflow')];
    expect(boxes.length).toBe(5);
    expect(boxes.map((b) => getComputedStyle(b).overflowX)).toEqual(boxes.map(() => 'auto'));
  });

  it('AnatomyPage_TableBoxesAsServed_AreNotTabStops', () => {
    // A box that never scrolls would be a tab stop that does nothing; whether
    // a box scrolls depends on the width, so the script decides (below).
    const boxes = [...parse().querySelectorAll('main .overflow')];
    expect(boxes.filter((b) => b.hasAttribute('tabindex') || b.hasAttribute('aria-label'))).toEqual([]);
  });

  it('AnatomyPage_LabelsShownBesideValuesOnAPhone_AreTheColumnsOwnHeadings', () => {
    // On a phone the headings of the two long tables are out of sight, and the
    // stylesheet puts a label before each value that would mean nothing alone.
    // A column added or renamed must not leave a label on the wrong value.
    const css = parse().querySelector('style')?.textContent ?? '';
    const labels = [...css.matchAll(/#(temporary-[a-z]+-table) td:nth-child\((\d)\)::before\{content:"([^"]+): "/g)];
    const headings = labels.map(([, table, column]) => norm(parse().querySelector(`#${table} thead th:nth-child(${column})`)?.textContent));
    expect(labels.map(([, table, , label]) => `${table}: ${label}`)).toEqual([
      'temporary-rsl-table: Notice of Variation',
      'temporary-rsl-table: Example',
      'temporary-rsl-table: Sources',
      'temporary-suffix-table: Notice of Variation',
      'temporary-suffix-table: Sources',
    ]);
    expect(labels.map(([, , , label]) => label)).toEqual(headings);
  });

  it('AnatomyPage_TablesAsServed_WriteOutTheirRoles', () => {
    // On a narrow screen the rows are laid out as grids, and a browser may then
    // stop telling a screen reader that these are tables, unless it is told.
    // Served, not added by the script: the page reads with scripts off.
    const tables = [...parse().querySelectorAll('main table')];
    expect(tables).toHaveLength(5);
    const roles = (selector: string) => [...new Set(tables.flatMap((t) => [...t.querySelectorAll(selector)]).map((n) => n.getAttribute('role')))];
    expect(tables.map((t) => t.getAttribute('role'))).toEqual(tables.map(() => 'table'));
    expect(roles('thead, tbody')).toEqual(['rowgroup']);
    expect(roles('tr')).toEqual(['row']);
    expect(roles('th[scope="col"]')).toEqual(['columnheader']);
    expect(roles('th[scope="row"]')).toEqual(['rowheader']);
    expect(roles('td')).toEqual(['cell']);
  });

  it('AnatomyTables_WhenABoxOverflows_BecomesAFocusableRegionNamedByItsCaption', () => {
    mountMain();
    const [box] = boxesWithWidths([[331, 293]]);
    markScrollingTables(document);
    expect(box.getAttribute('tabindex')).toBe('0');
    expect(box.getAttribute('role')).toBe('region');
    const caption = box.querySelector('caption');
    expect(caption?.id).not.toBe('');
    expect(box.getAttribute('aria-labelledby')).toBe(caption?.id);
    expect(box.hasAttribute('aria-label')).toBe(false);
  });

  it('AnatomyTables_WhenABoxFits_IsNotATabStop', () => {
    mountMain();
    const [box] = boxesWithWidths([[293, 293]]);
    markScrollingTables(document);
    expect(box.hasAttribute('tabindex')).toBe(false);
    expect(box.hasAttribute('role')).toBe(false);
  });

  it('AnatomyTables_WhenABoxStopsOverflowing_StopsBeingATabStop', () => {
    // A window widened past the table's width.
    mountMain();
    const [box] = boxesWithWidths([[331, 293]]);
    markScrollingTables(document);
    Object.defineProperty(box, 'clientWidth', { configurable: true, value: 400 });
    Object.defineProperty(box, 'scrollWidth', { configurable: true, value: 331 });
    markScrollingTables(document);
    expect(box.hasAttribute('tabindex')).toBe(false);
    expect(box.hasAttribute('role')).toBe(false);
    expect(box.hasAttribute('aria-labelledby')).toBe(false);
  });

  it('AnatomyPage_EachSectionLabel_IsAHeadingOneLevelBelowThePageTitle', () => {
    // A heading-list reader gets an outline of a long page rather than its
    // title alone.
    const main = parse().querySelector('main');
    const labels = [...(main?.querySelectorAll('.lbl') ?? [])];
    expect(labels.length).toBe(10);
    expect(labels.map((l) => l.tagName)).toEqual(labels.map(() => 'H2'));
    const levels = [...(main?.querySelectorAll('h1, h2, h3, h4') ?? [])].map((h) => Number(h.tagName[1]));
    expect(levels.filter((level, i) => i > 0 && level > levels[i - 1] + 1)).toEqual([]);
  });

  it('AnatomyPage_JourneyNav_MarksAnatomyAsTheCurrentPage', () => {
    const doc = parse();
    const current = doc.querySelector('nav.section-pages a[aria-current="page"]');
    expect(current?.getAttribute('href')).toBe('anatomy.html');
  });

  it('AnatomyPage_EveryInlineTermLink_PointsAtARealGlossaryAnchor', () => {
    // Both correctness and a non-happy guard: a term link whose data-term is not a
    // registry key, or whose href does not match that term's stable anchor, would
    // be a dangling reference. The two must agree exactly.
    const registryKeys = new Set(Object.keys(V1_COPY.glossary));
    const links = [...parse().querySelectorAll('a.term-link[data-term]')];
    expect(links.length).toBeGreaterThan(0);
    for (const a of links) {
      const key = a.getAttribute('data-term') ?? '';
      expect(registryKeys.has(key), `term link data-term "${key}" is not a glossary key`).toBe(true);
      expect(a.getAttribute('href')).toBe(`glossary.html#${glossaryAnchorId(key as GlossaryKey)}`);
    }
  });

  it('AnatomyPage_EverySourcedFactsTable_NamesItsSourceInTheCaption', () => {
    // Show the working: no reference table is presented without naming where it
    // comes from — a caption with no source citation would be an uncited fact.
    // The diagram's own key table is excluded: it cites in its cells (the ITU
    // link), not the caption, and is guarded by the figure drift test instead.
    const captions = [...parse().querySelectorAll('table caption.table-caption')]
      .filter((cap) => cap.closest('.anatomy-figure') === null);
    expect(captions.length).toBeGreaterThan(0);
    for (const cap of captions) {
      const text = norm(cap.textContent);
      // Each reference table's caption names Ofcom or the ITU (its primary source).
      expect(/Ofcom|ITU/.test(text), `table caption cites no source: "${text}"`).toBe(true);
    }
  });

  it('AnatomyPage_InlineSourceAttributions_AccompanyTheSourcedProse', () => {
    // The prose facts carry their citations inline (the .src attributions).
    expect(parse().querySelectorAll('.src').length).toBeGreaterThanOrEqual(6);
  });
});

describe('v1 anatomy page — structure-reference completeness (issue #959)', { tags: ['unit'] }, () => {
  it('AnatomyPage_ClubRsl_NamesTheClubOnlySetAndCitesAPrimarySource', () => {
    // The club RSL front: the page must state that a club draws on a club-only
    // letter set (the GX/MX class) and cite a saved primary document for it.
    expect(ANATOMY_HTML).toContain('GX3DEF');
    expect(ANATOMY_HTML).toContain('Full (Club)');
    expect(ANATOMY_HTML).toContain('Policy on temporary call signs and call sign enhancement');
  });

  it.each(['site/v1/anatomy.html', 'site/callsign-structure.html'])('ClubCallsign_On_%s_MayCarryAnRslAndNeedNot', (page) => {
    // The licence terms of 21 February 2024 (OFW611, cl. 22 to 24) made it
    // optional for all but an Intermediate callsign beginning with 2, and opened
    // E to every licence. The 2018 policy these pages used to follow said a club
    // had to carry one, and could not use E.
    const text = norm(new DOMParser().parseFromString(fs.readFileSync(page, 'utf8'), 'text/html').querySelector('main')?.textContent);
    expect(text).not.toMatch(/must itself carry an RSL|but not E for England/);
    expect(text).toMatch(/A club may use one of the letters for all licences, or one from a set reserved for club stations/);
    expect(text).toMatch(/Before then a club had to use one, and could not use E/);
  });

  it('AnatomyPage_WhereItCitesAnOfcomDocument_LinksToIt', () => {
    const cites = [...parse().querySelectorAll('.src')].filter((s) =>
      /OFW611|Ofcom,? (?:Amateur radio |Licensing )?guidance|Policy on temporary|Statement: Updating/.test(norm(s.textContent)));
    expect(cites.length).toBeGreaterThan(10);
    expect(cites.filter((s) => s.querySelector('a[href^="https://"]') === null).map((s) => norm(s.textContent))).toEqual([]);
  });

  it('AnatomyPage_TemporaryRsl_DocumentsMechanismAndKnownGrantsWithSources', () => {
    // The special-event RSL front: the notified, time-bounded mechanism plus the
    // documented letter grants, each cited to Ofcom guidance §5.7.1 / the 2018 policy.
    expect(ANATOMY_HTML).toContain('temporary RSL');
    expect(ANATOMY_HTML).toContain('no more than one year');
    expect(ANATOMY_HTML).toContain('§5.7.1');
    // Grants the two Ofcom documents name. The rows themselves are bound to
    // the reference data in src/ci/anatomy-temporary-letters.test.ts.
    expect(ANATOMY_HTML).toContain('The period of national mourning');
    expect(ANATOMY_HTML).toContain('2O0ABC');
    expect(ANATOMY_HTML).toContain('MA6ABC');
  });

  it('AnatomyPage_TemporaryRslTable_EveryRow_CarriesANonEmptySourceCell', () => {
    // Unhappy-path guard: a documented-grant row with no source is an uncited
    // fact. Locate the grants table by its caption and assert every row's final
    // (Source) cell is non-empty.
    const table = [...parse().querySelectorAll('table')].find(
      (t) => /Documented temporary RSLs/.test(norm(t.querySelector('caption')?.textContent)),
    );
    expect(table, 'the documented temporary-RSL table is missing').toBeDefined();
    const rows = [...(table as HTMLTableElement).querySelectorAll('tbody tr')];
    expect(rows.length).toBeGreaterThan(0);
    for (const tr of rows) {
      const cells = [...tr.querySelectorAll('td, th')];
      const source = norm(cells[cells.length - 1]?.textContent);
      expect(source.length, `a temporary-RSL row has an empty source cell: "${norm(tr.textContent)}"`).toBeGreaterThan(0);
      expect(cells[cells.length - 1]?.querySelector('a[href^="https://"]'), `a temporary-RSL row's source links to no document: "${source}"`).toBeTruthy();
    }
  });

  it('AnatomyPage_Reciprocal_NamesBothReciprocalProductsWithSources', () => {
    // The reciprocal/visitor front: the two distinct reciprocal products (#232)
    // are both named, with the authoritative definition cited.
    expect(ANATOMY_HTML).toContain('Full (Temporary Reciprocal) Licence');
    expect(ANATOMY_HTML).toContain('Full (Reciprocal)');
    expect(ANATOMY_HTML).toContain('11 December 2023');
    // The visitor-prefix construction links to its new glossary term.
    const visitorLink = parse().querySelector('a.term-link[data-term="visitorPrefix"]');
    expect(visitorLink?.getAttribute('href')).toBe('glossary.html#def-visitor-prefix');
  });

  it('AnatomyPage_SuffixLength_StatesPermittedFormsAndTheRegisterWitness', () => {
    // The suffix-length front: the permitted forms (primary source) beside the
    // register's own observed distribution (in-repo witness), each attributed.
    expect(ANATOMY_HTML).toContain('normally three letters');
    expect(ANATOMY_HTML).toContain('special contest callsigns');
    expect(ANATOMY_HTML).toContain('§5.2');
    // The special-contest shape follows the guidance's own worked examples, with no
    // total-character-count claim the examples contradict.
    expect(ANATOMY_HTML).toContain('G8Z');
    expect(ANATOMY_HTML).toContain('M7R');
    expect(ANATOMY_HTML).not.toContain('four-character special contest');
    // The witness states its scope and is framed as an observation (the figures
    // themselves are held to the data by the data-validity test).
    expect(ANATOMY_HTML).toContain('the record’s parser decomposes into parts');
    expect(ANATOMY_HTML).toContain('Observation of what the record holds, within the scope stated');
  });

  it('AnatomyPage_SuffixWitness_PresentsSetAsideOutliers_RatherThanClaimingAbsence', () => {
    // The reworded witness names the set-aside forms honestly instead of claiming
    // one-letter and longer forms are absent — the data contains both.
    expect(ANATOMY_HTML).toContain('M/KQ4U');
    expect(ANATOMY_HTML).toContain('2IFJG');
    expect(ANATOMY_HTML).toContain('counted separately');
    // The discredited absolute-absence phrasing is gone.
    expect(ANATOMY_HTML).not.toContain('are not present in the data mirrored here');
  });

  it('AnatomyPage_Reciprocal_MakesNoFalseHeldDataClaimForFullReciprocal', () => {
    // The held snapshots carry only the Temporary Reciprocal product; the Full
    // (Reciprocal) distinction lives in the category reference table. The page must
    // not claim the register itself carries a Full (Reciprocal) product.
    expect(ANATOMY_HTML).toContain('The held register data witnesses this');
    expect(norm(parse().querySelector('main')?.textContent)).toContain('category reference table additionally distinguishes a separate Full (Reciprocal) product');
    expect(ANATOMY_HTML).not.toContain('The register also carries a separate');
    expect(ANATOMY_HTML).not.toContain('the register carries both');
  });
});

describe('v1 anatomy page — special contest callsign detail (RSGB sources, #959 follow-up)', { tags: ['unit'] }, () => {
  it('AnatomyPage_SpecialContestCallsign_StatesFormatPoolMechanismUsageAndValidity', () => {
    // The RSL slot, the 520-callsign pool, the Ofcom-grants/RSGB-administers
    // mechanism, the contest-only usage bound and the validity horizon, each
    // sourced from the Ofcom guidance as published on the RSGB application page.
    expect(ANATOMY_HTML).toContain('(G)(#)(&amp;)(A-Z)');
    expect(ANATOMY_HTML).toContain('520 call signs');
    expect(ANATOMY_HTML).toContain('RSGB administers and distributes them');
    expect(ANATOMY_HTML).toContain('no more than 48 hours');
    expect(ANATOMY_HTML).toContain('31 December 2029');
    // The RSL slot is corroborated by the RSGB Contest Committee's own worked
    // examples, distinct from the Ofcom-guidance G8Z/M7R shape examples above.
    expect(ANATOMY_HTML).toContain('GM8C');
    expect(ANATOMY_HTML).toContain('MW7D');
    const cite = [...parse().querySelectorAll('.src')].find((s) => norm(s.textContent).includes('Ofcom guidance, as published on the RSGB’s page for applying'));
    expect(cite?.querySelector('a')?.getAttribute('href')).toContain('application-for-a-special-contest-call-sign');
  });

  it('AnatomyPage_SpecialContestCallsign_StatesIssuanceHistoryAndLifecycleFromTheContestCommittee', () => {
    // Operational/administrative detail the Ofcom guidance does not state, cited
    // to the RSGB Contest Committee page and tiered best available (RSGB), never
    // averaged with the Ofcom-authored licence-condition facts above.
    expect(ANATOMY_HTML).toContain('since about 1995');
    expect(ANATOMY_HTML).toContain('eligible from 2010');
    expect(ANATOMY_HTML).toContain('withdrawn for two years');
    expect(ANATOMY_HTML).toContain('Best available (RSGB)');
  });

  it('AnatomyPage_SuffixWitness_StatesExpectedAbsenceOfSingleLetterSuffixesFromTheRegister', () => {
    // The key epistemics point: special contest callsigns are NoV-borne, not
    // register entries, so their near-absence from the held snapshots is
    // expected — never presented as an anomaly. The RSGB allocation table is
    // cited as the declared-availability witness instead.
    expect(ANATOMY_HTML).toContain('expected, not anomalous');
    expect(ANATOMY_HTML).toContain('Notice of Variation associated with a normal Full licence');
    expect(ANATOMY_HTML).toContain('GW4SKA');
    expect(ANATOMY_HTML).toContain('declared-availability source');
  });
});

describe('v1 anatomy page — term popovers (issue #931)', { tags: ['ui'] }, () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('EnhanceTermLinks_EachTermLink_BecomesAPopoverLinkingToItsGlossaryAnchor', () => {
    mountMain();
    const keysOnPage = [...document.querySelectorAll('a.term-link[data-term]')]
      .map((a) => a.getAttribute('data-term') ?? '');
    expect(keysOnPage.length).toBeGreaterThan(0);
    enhanceTermLinks(document);
    // No authored term link survives as a bare anchor once enhanced …
    expect(document.querySelectorAll('a.term-link[data-term]').length).toBe(0);
    // … and each became a popover whose link-out targets the term's anchor.
    for (const key of keysOnPage) {
      const anchor = glossaryAnchorId(key as GlossaryKey);
      const more = [...document.querySelectorAll('details.term .pop-more')]
        .find((m) => m.getAttribute('href') === `glossary.html#${anchor}`);
      expect(more, `no popover links to #${anchor} for term "${key}"`).toBeDefined();
    }
  });

  it('EnhanceTermLinks_AnUnknownTerm_IsLeftAsAnHonestPlainLink', () => {
    // A term link whose data-term is not a registry key must NOT be replaced by an
    // empty popover — it stays the plain, working link it already is.
    const a = document.createElement('a');
    a.className = 'term-link';
    a.setAttribute('data-term', 'not-a-real-term');
    a.setAttribute('href', 'glossary.html#def-nowhere');
    a.textContent = 'mystery';
    document.body.appendChild(a);
    enhanceTermLinks(document);
    const survivor = document.querySelector('a.term-link[data-term="not-a-real-term"]');
    expect(survivor).not.toBeNull();
    expect(document.querySelector('details.term')).toBeNull();
  });

  it('EnhanceTermLinks_RunAgainstNoTermLinks_IsANoOp', () => {
    document.body.innerHTML = '<p>No terms here.</p>';
    expect(() => enhanceTermLinks(document)).not.toThrow();
    expect(document.querySelector('details.term')).toBeNull();
  });
});
