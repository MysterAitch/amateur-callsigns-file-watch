import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { JSDOM } from 'jsdom';
import { buildV1Files, filesModel, FILES_REGION_START, FILES_REGION_END, type FilesDataset } from './build-v1-files.ts';
import { homeHoldings } from './build-home-holdings.ts';
import { expectedFilePages } from './build-v1-file-pages.ts';

// The page that lists every file held, stamped at deploy from the published
// dataset list. The fixtures are invented (a 2027 vintage, 4,323 records) and
// appear nowhere in the source; the expected values are written beside each
// before any run.
//
// Test names follow Subject_Scenario_Outcome.

const base = { classes: ['register-snapshot'], unkeyable: 0, intendedComplete: true, coverageNote: '' };

// Six files in five releases, 2011 to 2027.
// Published lists, newest first:
//   2027-03-16  4,323 records (4,321 keyable and 2 not)  the newest whole list
//   2027-01-10    900 records  published as a partial list
//   2026-11-02  4,000 records  leaves out records it should hold
// Released on request, newest first:
//   2019-05     "Register"             1 file
//   2011-09-06  "Available callsigns"  2 files (two sheets of one release)
const SIX_FILES: FilesDataset[] = [
  { ...base, lane: 'foi', entry: 'r-one', vintage: '2011-09-06', title: 'Available callsigns', classes: ['available-pool'], rows: 100 },
  { ...base, lane: 'foi', entry: 'r-one', vintage: '2011-09-06', title: 'Available callsigns', classes: ['available-pool'], rows: 120 },
  { ...base, lane: 'foi', entry: 'r-two', vintage: '2019-05', title: 'Register', rows: 5000 },
  { ...base, lane: 'open-data', entry: '2026-11-02', vintage: '2026-11-02', title: 'Ofcom open data, 2026-11-02', rows: 4000, coverageNote: 'omits a block', leavesOut: { what: 'a block' } },
  { ...base, lane: 'open-data', entry: '2027-01-10', vintage: '2027-01-10', title: 'Ofcom open data, 2027-01-10', rows: 900, intendedComplete: false },
  { ...base, lane: 'open-data', entry: '2027-03-16', vintage: '2027-03-16', title: 'Ofcom open data, 2027-03-16', rows: 4321, unkeyable: 2 },
];

function committedPage(): string {
  return fs.readFileSync(path.join('site', 'v1', 'files.html'), 'utf8');
}

function scaffold(datasets: FilesDataset[] | null, opts: { page?: string; holdingsCount?: number | null } = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v1-files-'));
  if (datasets !== null) {
    fs.mkdirSync(path.join(dir, 'callsign', 'data'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'callsign', 'data', 'datasets.json'), JSON.stringify({ datasets }));
    if (opts.holdingsCount !== null) {
      const holdings = homeHoldings(datasets, []);
      fs.writeFileSync(path.join(dir, 'holdings.json'), JSON.stringify({ ...holdings, count: opts.holdingsCount ?? holdings.count }));
    }
  }
  fs.writeFileSync(path.join(dir, 'files.html'), opts.page ?? committedPage());
  return dir;
}

function served(dir: string): Document {
  return new JSDOM(fs.readFileSync(path.join(dir, 'files.html'), 'utf8')).window.document;
}

const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
const rowsOf = (scope: ParentNode, id: string): string[][] =>
  [...scope.querySelectorAll(`#${id} tbody tr`)].map(tr => [...tr.children].map(c => norm(c.textContent)));

describe('build-v1-files - what the list says of the files held', { tags: ['unit'] }, () => {
  it('FilesModel_FromFilesByBothRoutes_CountsFilesAndReleasesAndTheYearsTheySpan', () => {
    const model = filesModel(SIX_FILES);
    expect({ files: model.files, releases: model.releases, firstYear: model.firstYear, lastYear: model.lastYear })
      .toEqual({ files: 6, releases: 5, firstYear: 2011, lastYear: 2027 });
  });

  it('FilesModel_PublishedLists_AreNewestFirstWithEveryRecordCountedAndTheNewestWholeOneMarked', () => {
    expect(filesModel(SIX_FILES).published).toEqual([
      { entry: '2027-03-16', date: '2027-03-16', records: 4323, latest: true, note: null },
      { entry: '2027-01-10', date: '2027-01-10', records: 900, latest: false, note: 'Incomplete: published as a partial list.' },
      { entry: '2026-11-02', date: '2026-11-02', records: 4000, latest: false, note: 'Incomplete: leaves out a block.' },
    ]);
  });

  it('FilesModel_ReleasesOnRequest_AreOnePerReleaseHoweverManyFilesEachHolds', () => {
    expect(filesModel(SIX_FILES).onRequest).toEqual([
      { entry: 'r-two', date: '2019-05', title: 'Register', files: 1, note: null },
      { entry: 'r-one', date: '2011-09-06', title: 'Available callsigns', files: 2, note: null },
    ]);
  });

  it('FilesPage_WhenAReleaseOnRequestIsKnownToBeIncomplete_SaysSoUnderItsTitle', () => {
    // One leaves a block out, and one is a part of the register.
    const short = SIX_FILES.map((d) => (d.entry === 'r-two' ? { ...d, coverageNote: 'omits a block', leavesOut: { what: 'a block' } }
      : d.entry === 'r-one' ? { ...d, intendedComplete: false, scopeNotes: 'Allocated callsigns only' } : d));
    const dir = scaffold(short);
    buildV1Files(dir);
    expect(rowsOf(served(dir), 'on-request')).toEqual([
      ['FOI / 2019-05', 'Register Incomplete: leaves out a block.', '1'],
      ['FOI / 2011-09-06', 'Available callsigns Incomplete: Allocated callsigns only.', '2'],
    ]);
  });

  it('FilesModel_WhenOnlyOneFileOfAReleaseIsIncomplete_RefusesToSayItOfTheWholeRelease', () => {
    const split = SIX_FILES.map((d, i) => (i === 1 ? { ...d, coverageNote: 'omits a block', leavesOut: { what: 'a block' } } : d));
    expect(() => filesModel(split)).toThrow(/r-one.*incomplete/is);
  });

  it('FilesModel_WhenAFileIsBothPartialAndLeavesRecordsOut_SaysPartial', () => {
    // One note per row: a list published as partial is not then also faulted
    // for what a partial list leaves out.
    const both = SIX_FILES.map(d => (d.vintage === '2027-01-10' ? { ...d, coverageNote: 'also omits' } : d));
    expect(filesModel(both).published[1].note).toBe('Incomplete: published as a partial list.');
  });

  it('FilesModel_WhenAFileHasNoDate_ListsItLastAndCountsItApart', () => {
    // Known answers: 6 dated files in 5 releases as before, and 1 more file
    // with no date, listed after every dated release on request. The undated
    // file's release is counted with it, apart: "6 files in 6 releases" would
    // count a release whose only file the same sentence leaves out.
    const model = filesModel([...SIX_FILES, { ...base, lane: 'foi', entry: 'r-undated', vintage: null, title: 'Undated letter', rows: 3 }]);
    expect(model.files).toBe(6);
    expect(model.undated).toBe(1);
    expect(model.onRequest.at(-1)).toEqual({ entry: 'r-undated', date: null, title: 'Undated letter', files: 1, note: null });
    expect(model.releases).toBe(5);
  });

  it('FilesModel_WhenOneReleasesFilesAreNamedDifferently_RefusesToNameTheReleaseAfterOneOfThem', () => {
    // A release is one row under one name. Were its files to carry different
    // names, the row would pass one sheet's name off as the whole release's.
    const split = SIX_FILES.map((d, i) => (i === 1 ? { ...d, title: 'Reserved callsigns' } : d));
    expect(() => filesModel(split)).toThrow(/r-one.*Available callsigns.*Reserved callsigns/s);
  });

  it('FilesModel_WhenNothingIsHeld_IsEmptyAndGuessesNoYears', () => {
    expect(filesModel([])).toEqual({ files: 0, releases: 0, undated: 0, firstYear: null, lastYear: null, published: [], onRequest: [] });
  });
});

describe('build-v1-files - the page as served', { tags: ['unit'] }, () => {
  it('FilesPage_WhenStamped_StatesTheTotalsAndListsBothRoutes', () => {
    const dir = scaffold(SIX_FILES);
    buildV1Files(dir);
    const doc = served(dir);
    expect(doc.querySelectorAll('h1')).toHaveLength(1);
    expect(norm(doc.querySelector('h1')?.textContent)).toBe('Files');
    expect(norm(doc.querySelector('.files-count')?.textContent)).toBe('6 Ofcom files in 5 releases, from 2011 to 2027.');
    expect(rowsOf(doc, 'published')).toEqual([
      ['2027-03-16 (latest)', '4,323', ''],
      ['2027-01-10', '900', 'Incomplete: published as a partial list.'],
      ['2026-11-02', '4,000', 'Incomplete: leaves out a block.'],
    ]);
    expect(rowsOf(doc, 'on-request')).toEqual([
      ['FOI / 2019-05', 'Register', '1'],
      ['FOI / 2011-09-06', 'Available callsigns', '2'],
    ]);
  });

  it('FilesPage_WhenStamped_LinksNowhereThisSiteDoesNotServe', () => {
    const dir = scaffold(SIX_FILES);
    buildV1Files(dir);
    const hrefs = [...served(dir).querySelectorAll('main a')].map(a => a.getAttribute('href') ?? '');
    expect(hrefs.length).toBeGreaterThan(0);
    // A release's page is written at deploy, so it is served without being a
    // committed file: the set of them is derived from the same list.
    const releasePages = new Set(expectedFilePages(SIX_FILES));
    for (const href of hrefs) {
      expect(href, href).not.toMatch(/v0|datasets\//);
      const page = href.split('#')[0];
      expect(releasePages.has(page) || fs.existsSync(path.join('site', 'v1', page)), href).toBe(true);
    }
  });

  it('FilesPage_WhenStamped_LeadsFromEachRowToThatReleasesOwnPage', () => {
    const dir = scaffold(SIX_FILES);
    buildV1Files(dir);
    const doc = served(dir);
    const rowLinks = (id: string): [string, string | null][] =>
      [...doc.querySelectorAll(`#${id} tbody tr td:first-child a`)].map(a => [norm(a.textContent), a.getAttribute('href')]);
    expect(rowLinks('published')).toEqual([
      ['2027-03-16 (latest)', 'file-open-data-2027-03-16.html'],
      ['2027-01-10', 'file-open-data-2027-01-10.html'],
      ['2026-11-02', 'file-open-data-2026-11-02.html'],
    ]);
    expect(rowLinks('on-request')).toEqual([
      ['FOI / 2019-05', 'file-foi-r-two.html'],
      ['FOI / 2011-09-06', 'file-foi-r-one.html'],
    ]);
    // Every row is a link, and every release has a row.
    expect(doc.querySelectorAll('main tbody tr')).toHaveLength(5);
    expect([...doc.querySelectorAll('main tbody tr td:first-child a')].map(a => a.getAttribute('href')).sort()).toEqual(expectedFilePages(SIX_FILES));
  });

  it('FilesPage_WithMoreReleasesOnRequestThanItShowsAtFirst_FoldsTheRestAndSaysHowMany', () => {
    // Eight releases on request, 2001 to 2008, one file each: the six newest
    // show, and the fold holds 2002 and 2001.
    const eight: FilesDataset[] = Array.from({ length: 8 }, (_, i) => (
      { ...base, lane: 'foi' as const, entry: `r-${i}`, vintage: `200${i + 1}-01-01`, title: `Release ${i + 1}`, rows: 10 }
    ));
    const dir = scaffold([...eight, SIX_FILES[5]]);
    buildV1Files(dir);
    const doc = served(dir);
    const shown = [...doc.querySelectorAll('#on-request > table tbody tr')].map(tr => norm(tr.children[0].textContent));
    expect(shown).toEqual(['FOI / 2008-01-01', 'FOI / 2007-01-01', 'FOI / 2006-01-01', 'FOI / 2005-01-01', 'FOI / 2004-01-01', 'FOI / 2003-01-01']);
    const fold = doc.querySelector('#on-request details');
    expect(norm(fold?.querySelector('summary')?.textContent)).toBe('and 2 more');
    expect([...(fold?.querySelectorAll('tbody tr') ?? [])].map(tr => norm(tr.children[0].textContent))).toEqual(['FOI / 2002-01-01', 'FOI / 2001-01-01']);
  });

  it('FilesPage_WhenAFileHasNoDate_SaysSoInTheCountAndInItsRow', () => {
    const dir = scaffold([...SIX_FILES, { ...base, lane: 'foi', entry: 'r-undated', vintage: null, title: 'Undated letter', rows: 3 }]);
    buildV1Files(dir);
    const doc = served(dir);
    expect(norm(doc.querySelector('.files-count')?.textContent)).toBe('6 Ofcom files in 5 releases, from 2011 to 2027. 1 more has no date.');
    expect(rowsOf(doc, 'on-request').at(-1)).toEqual(['FOI / date not known', 'Undated letter', '1']);
  });

  it('FilesPage_WhenATitleCarriesMarkup_StatesItAsTextAndBuildsNoElementFromIt', () => {
    // A title is the publisher's text. The payload is an element that would
    // run a script if the page ever built markup from it.
    const hostile = '<img src=x onerror=alert(1)>';
    const dir = scaffold(SIX_FILES.map(d => (d.entry === 'r-two' ? { ...d, title: hostile } : d)));
    buildV1Files(dir);
    const doc = served(dir);
    expect(rowsOf(doc, 'on-request')[0][1]).toBe(hostile);
    expect(doc.querySelector('main img')).toBeNull();
  });

  it('FilesPage_StampedTwiceFromOneList_IsByteIdentical', () => {
    const dir = scaffold(SIX_FILES);
    buildV1Files(dir);
    const first = fs.readFileSync(path.join(dir, 'files.html'));
    buildV1Files(dir);
    expect(fs.readFileSync(path.join(dir, 'files.html')).equals(first)).toBe(true);
  });

  it('FilesPage_WhenANewerListArrives_RestampingLeavesNothingOfTheOlderCount', () => {
    const dir = scaffold(SIX_FILES);
    buildV1Files(dir);
    const seven = [...SIX_FILES, { ...base, lane: 'open-data' as const, entry: '2027-09-19', vintage: '2027-09-19', title: 'Ofcom open data, 2027-09-19', rows: 5000 }];
    fs.writeFileSync(path.join(dir, 'callsign', 'data', 'datasets.json'), JSON.stringify({ datasets: seven }));
    fs.writeFileSync(path.join(dir, 'holdings.json'), JSON.stringify(homeHoldings(seven, [])));
    buildV1Files(dir);
    const doc = served(dir);
    expect(norm(doc.querySelector('.files-count')?.textContent)).toBe('7 Ofcom files in 6 releases, from 2011 to 2027.');
    expect(rowsOf(doc, 'published').slice(0, 2)).toEqual([['2027-09-19 (latest)', '5,000', ''], ['2027-03-16', '4,323', '']]);
    expect(norm(doc.body.textContent)).not.toContain('6 files');
  });
});

describe('build-v1-files - refusing to ship a page that disagrees', { tags: ['unit'] }, () => {
  it('BuildV1Files_WhenTheDatasetListIsMissing_FailsTheBuild', () => {
    expect(() => buildV1Files(scaffold(null))).toThrow(/datasets\.json/);
  });

  it('BuildV1Files_WhenTheDatasetListIsTheWrongShape_FailsTheBuild', () => {
    const dir = scaffold(SIX_FILES);
    fs.writeFileSync(path.join(dir, 'callsign', 'data', 'datasets.json'), JSON.stringify({ datasets: [{ lane: 'post', rows: 'many' }] }));
    expect(() => buildV1Files(dir)).toThrow(/not the shape/);
  });

  it('BuildV1Files_WhenItsTotalDisagreesWithTheCountInThePageHeader_FailsNamingBoth', () => {
    // The header of this same page states the count from holdings.json. A list
    // of 6 under a header saying 9 is a page that contradicts itself.
    expect(() => buildV1Files(scaffold(SIX_FILES, { holdingsCount: 9 }))).toThrow(/6.*9|9.*6/);
  });

  it('BuildV1Files_WhenTheHoldingsManifestIsMissing_FailsRatherThanSkipTheComparison', () => {
    expect(() => buildV1Files(scaffold(SIX_FILES, { holdingsCount: null }))).toThrow(/holdings\.json/);
  });

  it('BuildV1Files_WhenThePageHasLostItsMarkers_FailsTheBuild', () => {
    const page = committedPage().split(FILES_REGION_START).join('');
    expect(() => buildV1Files(scaffold(SIX_FILES, { page }))).toThrow(/region/);
  });

  it('BuildV1Files_WhenThePageIsNotDeployedYet_FailsTheBuild', () => {
    const dir = scaffold(SIX_FILES);
    fs.rmSync(path.join(dir, 'files.html'));
    expect(() => buildV1Files(dir)).toThrow(/not found/);
  });
});

describe('build-v1-files - the committed page', { tags: ['unit'] }, () => {
  it('CommittedFilesPage_AsCommitted_HoldsOneEmptyRegionAndSaysTheListIsBuiltAtDeploy', () => {
    // No figures are committed: a list written by hand is the thing this step
    // replaces, and a committed one would be stale by the next publication.
    const html = committedPage();
    expect(html.split(FILES_REGION_START).length - 1).toBe(1);
    expect(html.split(FILES_REGION_END).length - 1).toBe(1);
    const doc = new JSDOM(html).window.document;
    expect(doc.querySelectorAll('main table')).toHaveLength(0);
    expect(norm(doc.querySelector('main')?.textContent)).toContain('The list of files is added when the site is built.');
  });
});
