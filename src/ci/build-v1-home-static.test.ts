import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { JSDOM } from 'jsdom';
import {
  buildV1HomeStatic,
  homeSectionHtml,
  HOME_REGION_START,
  HOME_REGION_END,
  STAMPED_HOME_SECTIONS,
} from './build-v1-home-static.ts';
import { homeHoldings } from './build-home-holdings.ts';
import { stampMarkedRegion } from './static-region.ts';
import {
  defaultHomeModel,
  enhanceHomeModel,
  parseHoldings,
  renderHomeSections,
  remountManifestSections,
} from '../../site/v1/home-sections.js';
import { renderDocument } from '../../site/v1/el.js';

// The home page's no-script baseline, stamped at deploy from the holdings
// manifest the page's script reads. Before this step existed the baseline was
// hand-written: after the 22 September 2026 publication the page served with no
// script went on saying 158,318 callsigns and naming 23 June 2026 as the newest
// publication, two months after both had stopped being true.
//
// The fixtures are invented figures (a 2027 vintage, 4,323 records) that appear
// nowhere in the source, so a pass cannot come from a hand-written constant. The
// expected values are written beside each fixture before any run.
//
// Test names follow Subject_Scenario_Outcome.

type Dataset = { lane: 'open-data' | 'foi'; vintage: string | null; title: string; classes: string[]; rows: number; unkeyable?: number };

// Three files 2011 to 2027 (2011, not the defaults' 2013, so a leaked default
// start year would show); the newest register holds 4,321 keyable rows and 2
// unkeyable ones, so 4,323 records.
// Known answers: published lists 2, 2019 to 2027; released on request 1, 2011;
// newest list "Ofcom open data, 2027-03-16" with 4,323 callsigns; 3 files.
const MARCH_2027: Dataset[] = [
  { lane: 'foi', vintage: '2011-09-06', title: 'available pool', classes: ['available-pool'], rows: 100 },
  { lane: 'open-data', vintage: '2019-05-01', title: 'Ofcom open data, 2019-05-01', classes: ['register-snapshot'], rows: 5000 },
  { lane: 'open-data', vintage: '2027-03-16', title: 'Ofcom open data, 2027-03-16', classes: ['register-snapshot'], rows: 4321, unkeyable: 2 },
];
const MARCH_2027_ROWS = [
  ['Ofcom’s published lists', '2', '2019 to 2027'],
  ['Released on request (Freedom of Information)', '1', '2011'],
];

// A newer register arriving after MARCH_2027. Known answers: published lists
// 3, 2019 to 2027; released on request 1, 2011; newest list "Ofcom open data,
// 2027-09-19" with 5,000 callsigns; 4 files.
const SEPTEMBER_2027: Dataset[] = [
  ...MARCH_2027,
  { lane: 'open-data', vintage: '2027-09-19', title: 'Ofcom open data, 2027-09-19', classes: ['register-snapshot'], rows: 5000 },
];

// A disclosure dated only to April 2027, newer than the 2027-03-16 register.
// Month-only vintages are ordinary (11 of the 66 publications held on
// 2026-11-25). Known answers: published lists 2, 2019 to 2027; released on
// request 2, 2011 to 2027; the newest LIST is still the 2027-03-16 register
// with 4,323 callsigns; 4 files.
const APRIL_2027_MONTH_ONLY: Dataset[] = [
  ...MARCH_2027,
  { lane: 'foi', vintage: '2027-04', title: 'issuance events', classes: ['issuance-events'], rows: 12 },
];

// A fully dated disclosure newer than the register. Known answers as for
// APRIL_2027_MONTH_ONLY: the newest list is the 2027-03-16 register, and
// nothing on the page says 2027-05-02.
const MAY_2027_NOT_A_REGISTER: Dataset[] = [
  ...MARCH_2027,
  { lane: 'foi', vintage: '2027-05-02', title: 'available pool', classes: ['available-pool'], rows: 30 },
];

// The figures the committed page and the page's script defaults carry. None of
// them may survive a stamp from a manifest that says otherwise.
const HAND_WRITTEN_DEFAULTS = ['158,318', '2026-06-23', '65 files', 'all 65', '2013'];

function holdingsOf(datasets: Dataset[]): ReturnType<typeof homeHoldings> {
  return homeHoldings(datasets, [{ prefix: 'M9', introduced: '2026-01', notes: 'Introduced January 2026.' }]);
}

function holdingsJson(datasets: Dataset[]): string {
  return JSON.stringify(holdingsOf(datasets));
}

function committedPage(): string {
  return fs.readFileSync(path.join('site', 'v1', 'index.html'), 'utf8');
}

function scaffold(manifest: string | null, page: string = committedPage()): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v1-home-static-'));
  if (manifest !== null) fs.writeFileSync(path.join(dir, 'holdings.json'), manifest);
  fs.writeFileSync(path.join(dir, 'index.html'), page);
  return dir;
}

/** The stamped home page as a reader with no script receives it. */
function served(dir: string): Document {
  return new JSDOM(fs.readFileSync(path.join(dir, 'index.html'), 'utf8')).window.document;
}

const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();

const FILES = 'section[data-section="files"]';

function fileRows(scope: ParentNode): string[][] {
  return [...scope.querySelectorAll(`${FILES} tbody tr`)].map(tr => [...tr.children].map(c => norm(c.textContent)));
}

function newestList(scope: ParentNode): string {
  return norm(scope.querySelector(`${FILES} .files-newest`)?.textContent);
}

function allFiles(scope: ParentNode): string {
  return norm(scope.querySelector(`${FILES} .files-all`)?.textContent);
}

describe('build-v1-home-static - the home page served with no script', { tags: ['unit'] }, () => {
  it('HomePage_WhenServedWithNoScript_StatesTheFiguresOfTheManifestItWasBuiltFrom', () => {
    const dir = scaffold(holdingsJson(MARCH_2027));
    buildV1HomeStatic(dir);
    const doc = served(dir);
    expect(fileRows(doc)).toEqual(MARCH_2027_ROWS);
    expect(newestList(doc)).toBe('Newest list: Ofcom open data, 2027-03-16, with 4,323 callsigns.');
    expect(allFiles(doc)).toBe('How to get all 3 files');
  });

  it('HomePage_WhenAFileReleasedOnRequestIsNewerThanTheRegister_CountsItAndKeepsTheRegisterAsTheNewestList', () => {
    const dir = scaffold(holdingsJson(APRIL_2027_MONTH_ONLY));
    buildV1HomeStatic(dir);
    const doc = served(dir);
    expect(fileRows(doc)).toEqual([
      ['Ofcom’s published lists', '2', '2019 to 2027'],
      ['Released on request (Freedom of Information)', '2', '2011 to 2027'],
    ]);
    expect(newestList(doc)).toBe('Newest list: Ofcom open data, 2027-03-16, with 4,323 callsigns.');
    expect(allFiles(doc)).toBe('How to get all 4 files');
  });

  it('HomePage_WhenAPublicationNewerThanTheRegisterIsNotARegister_NeverPresentsTheTwoAsOne', () => {
    const dir = scaffold(holdingsJson(MAY_2027_NOT_A_REGISTER));
    buildV1HomeStatic(dir);
    const doc = served(dir);
    expect(newestList(doc)).toBe('Newest list: Ofcom open data, 2027-03-16, with 4,323 callsigns.');
    expect(norm(doc.querySelector(FILES)?.textContent)).not.toContain('2027-05-02');
  });

  it('HomePage_WhenServedWithNoScript_CarriesNoHandWrittenFigure', () => {
    const dir = scaffold(holdingsJson(MARCH_2027));
    buildV1HomeStatic(dir);
    const doc = served(dir);
    for (const id of STAMPED_HOME_SECTIONS) {
      const section = doc.querySelector(`section[data-section="${id}"]`);
      expect(section, id).not.toBeNull();
      const text = norm(section?.textContent);
      for (const stale of HAND_WRITTEN_DEFAULTS) expect(text, `${id} still says ${stale}`).not.toContain(stale);
    }
  });

  it.each([
    ['a register newest', MARCH_2027],
    ['a month-only publication newest', APRIL_2027_MONTH_ONLY],
    ['a non-register publication newest', MAY_2027_NOT_A_REGISTER],
  ])('HomePage_WhenServedWithNoScript_WithS_MatchesWhatTheScriptDrawsFromTheSameManifest', (_scenario, datasets) => {
    // The script's path: parse the very manifest bytes the stamp read, enhance
    // the default model, re-mount the manifest-derived sections.
    const manifest = holdingsJson(datasets);
    const dir = scaffold(manifest);
    buildV1HomeStatic(dir);
    const holdings = parseHoldings(JSON.parse(manifest));
    if (holdings === null) throw new Error('fixture manifest does not parse');
    const scripted = renderDocument().createElement('div');
    renderHomeSections(scripted, defaultHomeModel());
    remountManifestSections(scripted, enhanceHomeModel(defaultHomeModel(), holdings));

    const doc = served(dir);
    expect(fileRows(doc).length).toBe(2);
    expect(doc.querySelector(FILES)?.outerHTML).toBe(scripted.querySelector(FILES)?.outerHTML);
    // Scoped to the files section: the lede above it says "since 2013" in
    // fixed wording, which no manifest changes.
    const scriptedFiles = norm(scripted.querySelector(FILES)?.textContent);
    for (const stale of HAND_WRITTEN_DEFAULTS) expect(scriptedFiles, `the script still says ${stale}`).not.toContain(stale);
  });

  it('HomePage_WhenStamped_IsTheLookupAndTheFilesAndKeepsItsForm', () => {
    const dir = scaffold(holdingsJson(MARCH_2027));
    buildV1HomeStatic(dir);
    const doc = served(dir);
    expect([...doc.querySelectorAll('#sections > section[data-section]')].map(s => s.getAttribute('data-section')))
      .toEqual(['lookup-hero', 'files']);
    expect(doc.querySelector('form.lookup[action="callsign.html"] input[name="c"]')).not.toBeNull();
  });
});

describe('build-v1-home-static - publications arriving and edge cases', { tags: ['unit'] }, () => {
  it('HomePage_WhenANewerPublicationArrives_RestampingLeavesNothingOfTheOlderOne', () => {
    const dir = scaffold(holdingsJson(MARCH_2027));
    buildV1HomeStatic(dir);
    fs.writeFileSync(path.join(dir, 'holdings.json'), holdingsJson(SEPTEMBER_2027));
    buildV1HomeStatic(dir);
    const doc = served(dir);
    expect(fileRows(doc)).toEqual([
      ['Ofcom’s published lists', '3', '2019 to 2027'],
      ['Released on request (Freedom of Information)', '1', '2011'],
    ]);
    expect(newestList(doc)).toBe('Newest list: Ofcom open data, 2027-09-19, with 5,000 callsigns.');
    expect(allFiles(doc)).toBe('How to get all 4 files');
    const text = norm(doc.body.textContent);
    expect(text).not.toContain('4,323');
    expect(text).not.toContain('2027-03-16');
    expect(text).not.toContain('all 3 files');
  });

  it('StampMarkedRegion_TwoRegionsAndAnUnclosedMarker_ReplacesEachClosedRegionAndNothingBetween', () => {
    const a = HOME_REGION_START('files');
    const page = `head ${a} one ${HOME_REGION_END} middle ${a} two ${HOME_REGION_END} tail ${a} unclosed`;
    const { html, replaced } = stampMarkedRegion(page, a, HOME_REGION_END, 'NEW');
    expect(replaced).toBe(2);
    expect(html).toBe(`head ${a}\nNEW\n${HOME_REGION_END} middle ${a}\nNEW\n${HOME_REGION_END} tail ${a} unclosed`);
  });

  it('HomePage_StampedTwiceFromOneManifest_IsByteIdentical', () => {
    const dir = scaffold(holdingsJson(MARCH_2027));
    buildV1HomeStatic(dir);
    const first = fs.readFileSync(path.join(dir, 'index.html'));
    buildV1HomeStatic(dir);
    expect(fs.readFileSync(path.join(dir, 'index.html')).equals(first)).toBe(true);
  });

  it('HomePage_WhenTheNewestRegisterFileHoldsZeroRecords_StatesTheLastWholeRegisterTheManifestNames', () => {
    // The stamp's question is whether the page agrees with the manifest, so it
    // states what the manifest says. An empty register file is not a whole
    // register (newestWholeRegister in build-home-holdings.ts), so the manifest
    // names the 2019-05-01 register of 5,000 records. Whether an empty register
    // should have landed at all is a question for the data's own gates. The
    // empty file is still a file held, so it is still counted.
    const empty = MARCH_2027.map(d => (d.vintage === '2027-03-16' ? { ...d, rows: 0, unkeyable: 0 } : d));
    const dir = scaffold(holdingsJson(empty));
    buildV1HomeStatic(dir);
    const doc = served(dir);
    expect(newestList(doc)).toBe('Newest list: Ofcom open data, 2019-05-01, with 5,000 callsigns.');
    expect(fileRows(doc)).toEqual(MARCH_2027_ROWS);
  });

  it('HomePage_WhenAFileTitleCarriesMarkup_StatesItAsTextAndBuildsNoElementFromIt', () => {
    // A title is the publisher's text. The payload is an element that would
    // run a script if the page ever built markup from it.
    const hostile = '<img src=x onerror=alert(1)>';
    const datasets = MARCH_2027.map(d => (d.vintage === '2027-03-16' ? { ...d, title: hostile } : d));
    const dir = scaffold(holdingsJson(datasets));
    buildV1HomeStatic(dir);
    const doc = served(dir);
    expect(newestList(doc)).toBe(`Newest list: ${hostile}, with 4,323 callsigns.`);
    expect(doc.querySelector(`${FILES} img`)).toBeNull();
  });

  it('HomeSectionHtml_ForEveryStampedSection_ReparsesToTheTreeTheRenderBuilt', () => {
    const holdings = parseHoldings(JSON.parse(holdingsJson(MARCH_2027)));
    if (holdings === null) throw new Error('fixture manifest does not parse');
    const model = enhanceHomeModel(defaultHomeModel(), holdings);
    for (const id of STAMPED_HOME_SECTIONS) expect(() => homeSectionHtml(model, id), id).not.toThrow();
  });
});

describe('build-v1-home-static - refusing to ship a lesser baseline', { tags: ['unit'] }, () => {
  it('BuildV1HomeStatic_WhenTheManifestIsMissing_FailsTheBuild', () => {
    expect(() => buildV1HomeStatic(scaffold(null))).toThrow(/holdings\.json/);
  });

  it('BuildV1HomeStatic_WhenTheManifestIsNotJson_FailsTheBuild', () => {
    expect(() => buildV1HomeStatic(scaffold('{"count": 3,'))).toThrow(/holdings\.json/);
  });

  it('BuildV1HomeStatic_WhenTheManifestIsTheWrongShape_FailsTheBuild', () => {
    const wrong = JSON.stringify({ ...JSON.parse(holdingsJson(MARCH_2027)), count: 'three' });
    expect(() => buildV1HomeStatic(scaffold(wrong))).toThrow(/not the shape the home page reads/);
  });

  it('BuildV1HomeStatic_WhenTheRouteCountsDoNotAddUpToTheTotal_FailsTheBuild', () => {
    const manifest = holdingsOf(MARCH_2027);
    const wrong = JSON.stringify({ ...manifest, count: manifest.count + 1 });
    expect(() => buildV1HomeStatic(scaffold(wrong))).toThrow(/not the shape the home page reads/);
  });

  it('BuildV1HomeStatic_WhenNoRegisterSnapshotIsHeld_FailsRatherThanServeAPageWithNoNewestList', () => {
    const noRegister = MARCH_2027.filter(d => !d.classes.includes('register-snapshot'));
    expect(() => buildV1HomeStatic(scaffold(holdingsJson(noRegister)))).toThrow(/register snapshot/);
  });

  it('BuildV1HomeStatic_WhenTheManifestDoesNotCountFilesByRoute_FailsRatherThanServeAPageWithNoTable', () => {
    // The builder always counts them; a manifest from before it did, or a
    // hand-edited one, reaches this.
    const older = JSON.stringify({ ...holdingsOf(MARCH_2027), lanes: undefined });
    expect(older).not.toContain('"lanes"');
    expect(() => buildV1HomeStatic(scaffold(older))).toThrow(/route they came by/);
  });

  it('BuildV1HomeStatic_WhenNoPublicationIsFlaggedAsTheRegisterNamed_FailsNamingThatRegister', () => {
    const manifest = holdingsOf(MARCH_2027);
    const unflagged = { ...manifest, publications: manifest.publications.map(p => ({ ...p, latest: false })) };
    expect(() => buildV1HomeStatic(scaffold(JSON.stringify(unflagged)))).toThrow(/2027-03-16/);
  });

  it('BuildV1HomeStatic_WhenThePageHasLostItsMarkers_FailsTheBuild', () => {
    const page = committedPage().split(HOME_REGION_START('files')).join('');
    expect(() => buildV1HomeStatic(scaffold(holdingsJson(MARCH_2027), page))).toThrow(/"files"|closes no region/);
  });

  it('BuildV1HomeStatic_WhenThePageCarriesARegionTwice_FailsTheBuild', () => {
    const page = committedPage().replace('</main>', `${HOME_REGION_START('files')}\n${HOME_REGION_END}\n</main>`);
    expect(() => buildV1HomeStatic(scaffold(holdingsJson(MARCH_2027), page))).toThrow(/"files"/);
  });

  it('BuildV1HomeStatic_WhenARegionLostItsClosingMarker_FailsNamingThatRegion', () => {
    const html = committedPage();
    const at = html.indexOf(HOME_REGION_END);
    const page = html.slice(0, at) + html.slice(at + HOME_REGION_END.length);
    expect(() => buildV1HomeStatic(scaffold(holdingsJson(MARCH_2027), page))).toThrow(/"files" region has no closing marker/);
  });

  it('BuildV1HomeStatic_WhenThePageCarriesAStrayClosingMarker_FailsTheBuild', () => {
    const page = committedPage().replace('</main>', `${HOME_REGION_END}\n</main>`);
    expect(() => buildV1HomeStatic(scaffold(holdingsJson(MARCH_2027), page))).toThrow(/closes no region/);
  });

  it('StampMarkedRegion_WhenTheRenderSpellsTheClosingMarker_RefusesRatherThanCorruptTheNextStamp', () => {
    // An attribute value is serialised with its angle brackets raw, so data in
    // a title could spell the closing marker and end the region early next time.
    const page = `${HOME_REGION_START('files')}\nold\n${HOME_REGION_END}`;
    const hostile = `<section title="${HOME_REGION_END}"></section>`;
    expect(() => stampMarkedRegion(page, HOME_REGION_START('files'), HOME_REGION_END, hostile)).toThrow(/closing marker/);
    expect(stampMarkedRegion(page, HOME_REGION_START('files'), HOME_REGION_END, '<section></section>').replaced).toBe(1);
  });

  it('BuildV1HomeStatic_WhenTheHomePageIsNotDeployedYet_FailsTheBuild', () => {
    const dir = scaffold(holdingsJson(MARCH_2027));
    fs.rmSync(path.join(dir, 'index.html'));
    expect(() => buildV1HomeStatic(dir)).toThrow(/not found/);
  });
});

describe('build-v1-home-static - the committed page', { tags: ['unit'] }, () => {
  it('CommittedHomePage_EachStampedSection_SitsInExactlyOneRegion', () => {
    const html = committedPage();
    for (const id of STAMPED_HOME_SECTIONS) {
      expect(html.split(HOME_REGION_START(id)).length - 1, id).toBe(1);
    }
    expect(html.split(HOME_REGION_END).length - 1).toBe(STAMPED_HOME_SECTIONS.length);
  });

  it('CommittedHomePage_StampedRegions_AreTheRenderOfTheScriptDefaults', () => {
    // The committed regions are what the stamp writes from the script's own
    // defaults, so a page viewed straight from the repository says the same as
    // the script before its manifest arrives, and an edit to either shows here.
    const committed = new JSDOM(committedPage()).window.document;
    for (const id of STAMPED_HOME_SECTIONS) {
      const expected = new JSDOM(`<!DOCTYPE html><body>${homeSectionHtml(defaultHomeModel(), id)}</body>`).window.document.body.firstElementChild;
      const actual = committed.querySelector(`section[data-section="${id}"]`);
      expect(actual?.outerHTML, id).toBe(expected?.outerHTML);
    }
  });
});
