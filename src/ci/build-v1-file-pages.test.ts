import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { JSDOM } from 'jsdom';
import { buildV1FilePages, expectedFilePages, filePageModels, type ArchiveFiles, type FilePagesDataset as FilesDataset } from './build-v1-file-pages.ts';

// One page for each release held, written at deploy. The fixtures are invented
// (2027 vintages, a workbook named with spaces) and appear nowhere in the
// source; the expected values are written beside each before any run.
//
// Test names follow Subject_Scenario_Outcome.

const base = { classes: ['register-snapshot'], unkeyable: 0, intendedComplete: true, coverageNote: '' };

// Six files in five releases.
// Published lists, newest first:
//   2027-03-16  4,323 records  raw.csv, 2,048,000 bytes            the newest whole list
//   2027-01-10    900 records  raw.xlsx, 500 bytes (its CSVs are ours, made from it)
//   2026-11-02  4,000 records  raw.csv, 1,500,000 bytes
// Released on request, newest first:
//   r-two  2019-05     "Register"             register.csv, 999 bytes, listed as it came
//   r-one  2011-09-06  "Available callsigns"  two sheets of one workbook, 3,289,955 bytes
const SIX_FILES: FilesDataset[] = [
  { ...base, lane: 'foi', entry: 'r-one', file: 'normalised--one.csv', vintage: '2011-09-06', title: 'Available callsigns', classes: ['available-pool'], rows: 100 },
  { ...base, lane: 'foi', entry: 'r-one', file: 'normalised--two.csv', vintage: '2011-09-06', title: 'Available callsigns', classes: ['available-pool'], rows: 120 },
  { ...base, lane: 'foi', entry: 'r-two', file: 'register.csv', vintage: '2019-05', title: 'Register', rows: 5000 },
  { ...base, lane: 'open-data', entry: '2026-11-02', file: null, vintage: '2026-11-02', title: 'Ofcom open data, 2026-11-02', rows: 4000, coverageNote: 'omits a block', leavesOut: { what: 'a block' } },
  { ...base, lane: 'open-data', entry: '2027-01-10', file: null, vintage: '2027-01-10', title: 'Ofcom open data, 2027-01-10', rows: 900, intendedComplete: false },
  { ...base, lane: 'open-data', entry: '2027-03-16', file: null, vintage: '2027-03-16', title: 'Ofcom open data, 2027-03-16', rows: 4321, unkeyable: 2 },
];

const WORKBOOK = 'Two Sheets (final).xlsx';
const ARCHIVE: Record<string, ArchiveFiles> = {
  'open-data/2027-03-16': { 'raw.csv': { bytes: 2_048_000 } },
  'open-data/2027-01-10': {
    'raw.xlsx': { bytes: 500 },
    'raw-extract.csv': { bytes: 4000, extractOf: 'raw.xlsx' },
    'normalised.csv': { bytes: 3000, normalisedFrom: 'raw-extract.csv' },
  },
  'open-data/2026-11-02': { 'raw.csv': { bytes: 1_500_000 } },
  'foi/r-one': {
    [WORKBOOK]: { bytes: 3_289_955 },
    'extract-one.csv': { bytes: 10, extractOf: WORKBOOK },
    'normalised--one.csv': { bytes: 10, normalisedFrom: 'extract-one.csv' },
    'extract-two.csv': { bytes: 10, extractOf: WORKBOOK },
    'normalised--two.csv': { bytes: 10, normalisedFrom: 'extract-two.csv' },
    'correspondence.md': { bytes: 10 },
  },
  'foi/r-two': { 'register.csv': { bytes: 999 }, 'correspondence.md': { bytes: 10 } },
};

const reader = (archive: Record<string, ArchiveFiles>) => (lane: string, entry: string): ArchiveFiles => {
  const files = archive[`${lane}/${entry}`];
  if (files === undefined) throw new Error(`no archive record for ${lane}/${entry}`);
  return files;
};

// The archive with one release's record taken away.
const without = (key: string): Record<string, ArchiveFiles> => Object.fromEntries(Object.entries(ARCHIVE).filter(([k]) => k !== key));

const RAW = 'https://github.com/MysterAitch/amateur-callsigns-file-watch/raw/main/archive';

function committedTemplate(): string {
  return fs.readFileSync(path.join('site', 'v1', 'file.html'), 'utf8');
}

function scaffold(datasets: FilesDataset[], archive: Record<string, ArchiveFiles>, opts: { template?: string | null } = {}): { site: string; archiveDir: string } {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'v1-file-pages-'));
  fs.mkdirSync(path.join(site, 'callsign', 'data'), { recursive: true });
  fs.writeFileSync(path.join(site, 'callsign', 'data', 'datasets.json'), JSON.stringify({ datasets }));
  if (opts.template !== null) fs.writeFileSync(path.join(site, 'file.html'), opts.template ?? committedTemplate());
  const archiveDir = path.join(site, '_archive');
  for (const [key, files] of Object.entries(archive)) {
    const [lane, entry] = key.split('/');
    const dir = lane === 'foi' ? path.join(archiveDir, 'foi', entry) : path.join(archiveDir, entry);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ files }));
  }
  return { site, archiveDir };
}

const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
const page = (site: string, name: string): Document => new JSDOM(fs.readFileSync(path.join(site, name), 'utf8')).window.document;
const links = (doc: Document, selector: string): [string, string | null][] =>
  [...doc.querySelectorAll(selector)].map(a => [norm(a.textContent), a.getAttribute('href')]);

describe('build-v1-file-pages - which pages there are', { tags: ['unit'] }, () => {
  it('ExpectedFilePages_FromFilesByBothRoutes_NamesOnePageForEachRelease', () => {
    expect(expectedFilePages(SIX_FILES)).toEqual([
      'file-foi-r-one.html',
      'file-foi-r-two.html',
      'file-open-data-2026-11-02.html',
      'file-open-data-2027-01-10.html',
      'file-open-data-2027-03-16.html',
    ]);
  });

  it('ExpectedFilePages_WhenAReleaseNameWouldNotMakeAPlainFileName_RefusesRatherThanGuessOne', () => {
    const odd = [{ ...SIX_FILES[2], entry: 'r two/../x' }];
    expect(() => expectedFilePages(odd)).toThrow(/r two\/\.\.\/x/);
  });

  it('ExpectedFilePages_WhenNothingIsHeld_NamesNone', () => {
    expect(expectedFilePages([])).toEqual([]);
  });
});

describe('build-v1-file-pages - what a page says of its release', { tags: ['unit'] }, () => {
  const models = () => new Map(filePageModels(SIX_FILES, reader(ARCHIVE)).map(p => [p.page, p.model]));

  it('FilePageModel_ForTheNewestPublishedList_GivesItsCountItsFileAndTheListBeforeIt', () => {
    expect(models().get('file-open-data-2027-03-16.html')).toEqual({
      kind: 'published', heading: '2027-03-16', date: '2027-03-16', records: 4323, latest: true, note: null, files: 1,
      originals: [{ name: 'raw.csv', format: 'CSV', bytes: 2_048_000, href: `${RAW}/2027-03-16/raw.csv` }],
      previous: { page: 'file-open-data-2027-01-10.html', label: '2027-01-10' },
      next: null,
    });
  });

  it('FilePageModel_ForAListPublishedAsAWorkbook_OffersTheWorkbookNotTheCsvsMadeFromIt', () => {
    const model = models().get('file-open-data-2027-01-10.html');
    expect(model?.originals).toEqual([{ name: 'raw.xlsx', format: 'XLSX', bytes: 500, href: `${RAW}/2027-01-10/raw.xlsx` }]);
    expect(model?.note).toBe('Incomplete: published as a partial list.');
    expect(model?.previous).toEqual({ page: 'file-open-data-2026-11-02.html', label: '2026-11-02' });
    expect(model?.next).toEqual({ page: 'file-open-data-2027-03-16.html', label: '2027-03-16' });
  });

  it('FilePageModel_ForTheOldestPublishedList_HasNoListBeforeIt', () => {
    expect(models().get('file-open-data-2026-11-02.html')?.previous).toBeNull();
  });

  it('FilePage_ForAListRecordedAsLeavingSomeOut_SaysWhat', () => {
    const { site, archiveDir } = scaffold(SIX_FILES, ARCHIVE);
    buildV1FilePages(site, archiveDir);
    expect(norm(page(site, 'file-open-data-2026-11-02.html').querySelector('.file-summary')?.textContent)).toBe('4,000 callsigns. Incomplete: leaves out a block.');
  });

  it('FilePageModel_ForAReleaseOfTwoSheetsOfOneWorkbook_OffersThatWorkbookOnceWithItsNameEncoded', () => {
    const model = models().get('file-foi-r-one.html');
    expect(model).toMatchObject({ kind: 'onRequest', heading: 'Available callsigns', date: '2011-09-06', records: null, files: 2 });
    expect(model?.originals).toEqual([{ name: WORKBOOK, format: 'XLSX', bytes: 3_289_955, href: `${RAW}/foi/r-one/Two%20Sheets%20(final).xlsx` }]);
  });

  it('FilePageModel_ForAReleaseListedAsItCame_OffersThatFile', () => {
    expect(models().get('file-foi-r-two.html')?.originals).toEqual([{ name: 'register.csv', format: 'CSV', bytes: 999, href: `${RAW}/foi/r-two/register.csv` }]);
  });

  it('FilePageModel_ReleasesOnRequest_StepThroughEachOtherAndNeverIntoThePublishedLists', () => {
    expect(models().get('file-foi-r-two.html')).toMatchObject({ previous: { page: 'file-foi-r-one.html', label: 'Available callsigns' }, next: null });
    expect(models().get('file-foi-r-one.html')).toMatchObject({ previous: null, next: { page: 'file-foi-r-two.html', label: 'Register' } });
  });
});

describe('build-v1-file-pages - refusing to offer a file it cannot stand behind', { tags: ['unit'] }, () => {
  const withArchive = (key: string, files: ArchiveFiles) => () => filePageModels(SIX_FILES, reader({ ...ARCHIVE, [key]: files }));

  it('FilePageModels_WhenAReleaseHasNoArchiveRecord_FailsNamingTheRelease', () => {
    expect(() => filePageModels(SIX_FILES, reader(without('foi/r-two')))).toThrow(/r-two/);
  });

  it('FilePageModels_WhenAListedFileIsNotInItsArchiveRecord_FailsNamingTheFile', () => {
    expect(withArchive('foi/r-two', { 'other.csv': { bytes: 1 } })).toThrow(/register\.csv/);
  });

  it('FilePageModels_WhenAFileSaysItWasMadeFromOneThatIsNotThere_FailsNamingTheMissingFile', () => {
    expect(withArchive('foi/r-two', { 'register.csv': { bytes: 1, normalisedFrom: 'gone.csv' } })).toThrow(/gone\.csv/);
  });

  it('FilePageModels_WhenTwoFilesEachSayTheyWereMadeFromTheOther_FailsRatherThanFollowThemForEver', () => {
    expect(withArchive('foi/r-two', { 'register.csv': { bytes: 1, normalisedFrom: 'b.csv' }, 'b.csv': { bytes: 1, extractOf: 'register.csv' } })).toThrow(/register\.csv/);
  });

  it('FilePageModels_WhenAPublishedListHasTwoFilesNeitherMadeFromTheOther_FailsRatherThanChoose', () => {
    expect(withArchive('open-data/2027-03-16', { 'raw.csv': { bytes: 1 }, 'raw.xlsx': { bytes: 1 } })).toThrow(/raw\.csv.*raw\.xlsx|raw\.xlsx.*raw\.csv/);
  });

  it('FilePageModels_WhenAPublishedListHasNoRawFile_FailsNamingTheRelease', () => {
    expect(withArchive('open-data/2027-03-16', { 'stats.json': { bytes: 1 } })).toThrow(/2027-03-16/);
  });
});

describe('build-v1-file-pages - the pages as served', { tags: ['unit'] }, () => {
  it('FilePages_WhenBuilt_WritesOnePageForEachReleaseAndTakesTheTemplateAway', () => {
    const { site, archiveDir } = scaffold(SIX_FILES, ARCHIVE);
    expect(buildV1FilePages(site, archiveDir)).toBe(5);
    expect(fs.readdirSync(site).filter(n => n.endsWith('.html')).sort()).toEqual(expectedFilePages(SIX_FILES));
  });

  it('FilePage_ForTheNewestPublishedList_NamesItStatesItsCountAndLinksItsFileAndItsNeighbour', () => {
    const { site, archiveDir } = scaffold(SIX_FILES, ARCHIVE);
    buildV1FilePages(site, archiveDir);
    const doc = page(site, 'file-open-data-2027-03-16.html');
    expect(norm(doc.querySelector('title')?.textContent)).toBe('2027-03-16 · Files · UK amateur radio callsigns');
    expect([...doc.querySelectorAll('h1')].map(h => norm(h.textContent))).toEqual(['2027-03-16']);
    expect(links(doc, 'main nav.crumbs a')).toEqual([['Home', 'index.html'], ['Files', 'files.html'], ['Ofcom’s published lists', 'files.html#published']]);
    expect(norm(doc.querySelector('.file-summary')?.textContent)).toBe('4,323 callsigns. The latest.');
    expect(links(doc, '.file-get a')).toEqual([['Get the file (CSV, 2.0 MB)', `${RAW}/2027-03-16/raw.csv`]]);
    expect(links(doc, '.file-step a')).toEqual([['Previous: 2027-01-10', 'file-open-data-2027-01-10.html']]);
  });

  it('FilePage_ForAPartialList_SaysSoAndGivesASmallFileItsSizeInBytes', () => {
    const { site, archiveDir } = scaffold(SIX_FILES, ARCHIVE);
    buildV1FilePages(site, archiveDir);
    const doc = page(site, 'file-open-data-2027-01-10.html');
    expect(norm(doc.querySelector('.file-summary')?.textContent)).toBe('900 callsigns. Incomplete: published as a partial list.');
    expect(links(doc, '.file-get a')).toEqual([['Get the file (XLSX, 500 bytes)', `${RAW}/2027-01-10/raw.xlsx`]]);
    expect(links(doc, '.file-step a')).toEqual([
      ['Previous: 2026-11-02', 'file-open-data-2026-11-02.html'],
      ['Next: 2027-03-16', 'file-open-data-2027-03-16.html'],
    ]);
  });

  it('FilePage_ForAReleaseOnRequest_NamesItDatesItAndSaysHowManyFilesAreListedFromIt', () => {
    const { site, archiveDir } = scaffold(SIX_FILES, ARCHIVE);
    buildV1FilePages(site, archiveDir);
    const doc = page(site, 'file-foi-r-one.html');
    expect([...doc.querySelectorAll('h1')].map(h => norm(h.textContent))).toEqual(['Available callsigns']);
    expect(links(doc, 'main nav.crumbs a')).toEqual([['Home', 'index.html'], ['Files', 'files.html'], ['Released on request (Freedom of Information)', 'files.html#on-request']]);
    expect(norm(doc.querySelector('.file-summary')?.textContent)).toBe('Released by Ofcom on request, dated 2011-09-06. 2 files are listed from it.');
    expect(links(doc, '.file-get a')).toEqual([['Get the file (XLSX, 3.3 MB)', `${RAW}/foi/r-one/Two%20Sheets%20(final).xlsx`]]);
  });

  it('FilePage_ForAReleaseOfOneFileOfUnder1MB_SaysOneFileAndGivesItsSizeInKilobytes', () => {
    const archive = { ...ARCHIVE, 'foi/r-two': { 'register.csv': { bytes: 219_141 } } };
    const { site, archiveDir } = scaffold(SIX_FILES, archive);
    buildV1FilePages(site, archiveDir);
    const doc = page(site, 'file-foi-r-two.html');
    expect(norm(doc.querySelector('.file-summary')?.textContent)).toBe('Released by Ofcom on request, dated 2019-05. 1 file is listed from it.');
    expect(links(doc, '.file-get a')).toEqual([['Get the file (CSV, 219 kB)', `${RAW}/foi/r-two/register.csv`]]);
  });

  it('FilePages_WhenBuilt_LinkNowhereThisSiteDoesNotServeExceptTheHeldFiles', () => {
    const { site, archiveDir } = scaffold(SIX_FILES, ARCHIVE);
    buildV1FilePages(site, archiveDir);
    const pages = new Set([...expectedFilePages(SIX_FILES), 'index.html', 'files.html', 'callsign.html', 'on-this-day.html', 'timeline.html', 'how-to-get-the-raw-data.html', 'glossary.html', 'anatomy.html']);
    for (const name of expectedFilePages(SIX_FILES)) {
      const html = fs.readFileSync(path.join(site, name), 'utf8');
      expect(html).not.toContain('v0');
      for (const a of new JSDOM(html).window.document.querySelectorAll('a[href]')) {
        const href = a.getAttribute('href') ?? '';
        if (href.startsWith('#')) continue;
        if (href.startsWith('https://')) { expect(href.startsWith(`${RAW}/`)).toBe(true); continue; }
        expect(pages.has(href.split('#')[0])).toBe(true);
      }
    }
  });

  it('FilePage_WhenATitleCarriesMarkup_StatesItAsTextAndBuildsNoElementFromIt', () => {
    const hostile = SIX_FILES.map(d => (d.entry === 'r-two' ? { ...d, title: 'Register <img src=x onerror=1> & more' } : d));
    const { site, archiveDir } = scaffold(hostile, ARCHIVE);
    buildV1FilePages(site, archiveDir);
    const doc = page(site, 'file-foi-r-two.html');
    expect(doc.querySelector('main img')).toBeNull();
    expect(norm(doc.querySelector('h1')?.textContent)).toBe('Register <img src=x onerror=1> & more');
    expect(norm(doc.querySelector('title')?.textContent)).toBe('Register <img src=x onerror=1> & more · Files · UK amateur radio callsigns');
  });

  it('FilePage_WhenATitleCarriesADollarPattern_StatesItAsWrittenAndKeepsTheRestOfThePageWhereItWas', () => {
    // A title put in place by a text replacement is read for patterns: one
    // stands for the text replaced, another for everything after it. Either
    // would move part of the page into its own title.
    const priced = SIX_FILES.map(d => (d.entry === 'r-two' ? { ...d, title: "Fees $& $' $` $$ list" } : d));
    const { site, archiveDir } = scaffold(priced, ARCHIVE);
    buildV1FilePages(site, archiveDir);
    const doc = page(site, 'file-foi-r-two.html');
    expect(norm(doc.querySelector('title')?.textContent)).toBe("Fees $& $' $` $$ list · Files · UK amateur radio callsigns");
    expect(doc.querySelectorAll('title').length).toBe(1);
    expect(norm(doc.querySelector('h1')?.textContent)).toBe("Fees $& $' $` $$ list");
  });
});

describe('build-v1-file-pages - records it will not build a page from', { tags: ['unit'] }, () => {
  it('FilePageModels_WhenTwoPublishedListsShareOneReleaseName_FailsRatherThanWriteOnePageOverTheOther', () => {
    const twice = [...SIX_FILES, { ...SIX_FILES[5], title: 'Ofcom open data, 2027-03-16 (again)', rows: 1 }];
    expect(() => filePageModels(twice, reader(ARCHIVE))).toThrow(/file-open-data-2027-03-16\.html/);
  });

  it('FilePageModels_WhenAListedFileIsNamedLikeSomethingEveryRecordHas_FailsAsAFileThatIsNotThere', () => {
    // "constructor" is found on any record that is looked up without asking
    // whether the record itself holds it.
    const odd = SIX_FILES.map(d => (d.entry === 'r-two' ? { ...d, file: 'constructor' } : d));
    expect(() => filePageModels(odd, reader(ARCHIVE))).toThrow(/no file named "constructor"/);
  });

  it('FilePageModels_WhenAFileIsSaidToBeMadeFromOneNamedLikeSomethingEveryRecordHas_FailsAsAFileThatIsNotThere', () => {
    const odd = { ...ARCHIVE, 'foi/r-two': { 'register.csv': { bytes: 999, normalisedFrom: 'toString' } } };
    expect(() => filePageModels(SIX_FILES, reader(odd))).toThrow(/no file named "toString"/);
  });

  it('FilePageModels_WhenAnOriginalsNameWouldLeadOutOfItsOwnFolder_FailsNamingIt', () => {
    // The link is the folder plus the name. A name with a path in it, or one
    // that means "the folder above", would point at something else.
    for (const name of ['..', '.', 'sub/sheet.xlsx', '../r-one/Two Sheets (final).xlsx', 'back\\slash.csv']) {
      const odd = { ...ARCHIVE, 'foi/r-two': { [name]: { bytes: 5 }, 'register.csv': { bytes: 999, extractOf: name } } };
      expect(() => filePageModels(SIX_FILES, reader(odd)), name).toThrow(/is not a plain file name/);
    }
  });

  it('FilePageModels_WhenAFileSaysItWasBothExtractedFromOneFileAndNormalisedFromAnother_FailsRatherThanChoose', () => {
    const both = { ...ARCHIVE, 'foi/r-two': { 'a.xlsx': { bytes: 1 }, 'b.xlsx': { bytes: 2 }, 'register.csv': { bytes: 999, extractOf: 'a.xlsx', normalisedFrom: 'b.xlsx' } } };
    expect(() => filePageModels(SIX_FILES, reader(both))).toThrow(/register\.csv.*a\.xlsx.*b\.xlsx|register\.csv.*b\.xlsx.*a\.xlsx/);
  });

  it('FilePageModels_WhenAPublishedListsRawFileHasNoExtension_FailsRatherThanOfferAFileOfNoKind', () => {
    const bare = { ...ARCHIVE, 'open-data/2026-11-02': { 'raw.': { bytes: 5 } } };
    expect(() => filePageModels(SIX_FILES, reader(bare))).toThrow(/2026-11-02/);
  });
});

describe('build-v1-file-pages - refusing to build from a broken site root', { tags: ['unit'] }, () => {
  it('BuildV1FilePages_WhenTheTemplateIsNotDeployed_FailsTheBuild', () => {
    const { site, archiveDir } = scaffold(SIX_FILES, ARCHIVE, { template: null });
    expect(() => buildV1FilePages(site, archiveDir)).toThrow(/file\.html/);
  });

  it('BuildV1FilePages_WhenTheTemplateHasLostItsMarkers_FailsTheBuild', () => {
    const { site, archiveDir } = scaffold(SIX_FILES, ARCHIVE, { template: committedTemplate().replace('<!-- v1-file-static -->', '') });
    expect(() => buildV1FilePages(site, archiveDir)).toThrow(/region|marker/i);
  });

  it('BuildV1FilePages_WhenTheTemplateHasLostItsTitle_FailsRatherThanShipFiftyPagesNamedAlike', () => {
    const { site, archiveDir } = scaffold(SIX_FILES, ARCHIVE, { template: committedTemplate().replace(/<title>[^<]*<\/title>/, '<title>Something else</title>') });
    expect(() => buildV1FilePages(site, archiveDir)).toThrow(/title/);
  });

  it('BuildV1FilePages_WhenAReleasesArchiveRecordIsMissing_FailsAndWritesNoPage', () => {
    const { site, archiveDir } = scaffold(SIX_FILES, without('foi/r-one'));
    expect(() => buildV1FilePages(site, archiveDir)).toThrow(/r-one/);
    expect(fs.readdirSync(site).filter(n => n.startsWith('file-'))).toEqual([]);
  });
});

describe('build-v1-file-pages - the committed template', { tags: ['unit'] }, () => {
  it('CommittedFileTemplate_AsCommitted_HoldsOneEmptyRegionAndIsWithheldFromCrawlers', () => {
    const html = committedTemplate();
    expect(html.split('<!-- v1-file-static -->')).toHaveLength(2);
    expect(html.split('<!-- /v1-file-static -->')).toHaveLength(2);
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).toContain('<title>A file · Files · UK amateur radio callsigns</title>');
  });
});
