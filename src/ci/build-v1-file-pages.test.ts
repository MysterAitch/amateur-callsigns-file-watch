import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { JSDOM } from 'jsdom';
import { archiveReader, buildV1FilePages, elsewhereOf, expectedFilePages, filePageModels, type ArchiveFiles, type ArchiveRecord, type FilePagesDataset as FilesDataset } from './build-v1-file-pages.ts';
import { renderStatic } from '../../site/v1/file-sections.js';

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

const reader = (archive: Record<string, ArchiveFiles>, addresses: Record<string, Omit<ArchiveRecord, 'files'>> = {}) => (lane: string, entry: string): ArchiveRecord => {
  const files = archive[`${lane}/${entry}`];
  if (files === undefined) throw new Error(`no archive record for ${lane}/${entry}`);
  return { ...addresses[`${lane}/${entry}`], files };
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
const described = (doc: Document): string[] => [...doc.querySelectorAll('meta[name="description"]')].map(m => m.getAttribute('content') ?? '');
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
      kind: 'published', heading: '2027-03-16', date: '2027-03-16', records: 4323, latest: true, note: null, datasets: [null],
      originals: [{ name: 'raw.csv', format: 'CSV', bytes: 2_048_000, href: `${RAW}/2027-03-16/raw.csv` }],
      elsewhere: [],
      letterNote: null,
      previous: { page: 'file-open-data-2027-01-10.html', label: '2027-01-10' },
      next: null,
    });
  });

  // Where else a reader can find a release: what its record says, and the links.
  const NATIONAL = 'https://webarchive.nationalarchives.gov.uk/ukgwa/2020id_/https://www.ofcom.org.uk/__data/a.csv';
  const WAYBACK = 'https://web.archive.org/web/2027id_/https://www.ofcom.org.uk/siteassets/a.csv';
  const OFCOM = 'https://www.ofcom.org.uk/siteassets/resources/foi/2019/register.csv?v=1';
  const REQUEST = 'https://www.whatdotheyknow.com/request/a_register';
  const elsewhere = (key: string, record: Omit<ArchiveRecord, 'files'>, files: ArchiveFiles = ARCHIVE[key] ?? {}) => {
    const [lane, entry] = key.split('/');
    const found = filePageModels(SIX_FILES, reader({ ...ARCHIVE, [key]: files }, { [key]: record })).find(({ page: name }) => name === `file-${lane}-${entry}.html`);
    if (found === undefined) throw new Error(`no page for ${key}`);
    return links(new JSDOM(renderStatic(found.model).outerHTML).window.document, '.file-elsewhere a');
  };
  const register = (...urls: string[]): ArchiveFiles => ({ 'register.csv': { bytes: 999, witnesses: urls.map(url => ({ url })) } });

  it('FilePage_ForAReleaseMadeOnRequest_LinksToTheRequestAndToEachPlaceThatHoldsTheFile', () => {
    expect(elsewhere('foi/r-two', { requestUrl: REQUEST }, register(OFCOM, NATIONAL))).toEqual([
      ['The request, on WhatDoTheyKnow', REQUEST],
      ['The UK Government Web Archive’s copy', NATIONAL],
      ['Ofcom’s copy', OFCOM],
    ]);
  });

  // The letter has what was asked and what Ofcom said, and its list leads on to
  // everything else it has answered.
  const LETTER = 'https://www.ofcom.org.uk/siteassets/resources/documents/about-ofcom/foi/2024/a-register?v=12';
  const RESPONSES = 'https://www.ofcom.org.uk/about-ofcom/freedom-of-information/foi-responses';

  it('FilePage_WhenOfcomPublishedItsLetter_LinksToTheLetterAndToOfcomsListOfResponses', () => {
    expect(elsewhere('foi/r-two', { letterUrl: LETTER, requestUrl: REQUEST }, register(OFCOM))).toEqual([
      ['The request, on WhatDoTheyKnow', REQUEST],
      ['Ofcom’s letter (PDF)', LETTER],
      ['Ofcom’s copy', OFCOM],
      ['Ofcom’s list of its FOI responses', RESPONSES],
    ]);
  });

  it('FilePage_WhenTheLetterIsAboutAnotherList_SaysSoBesideIt', () => {
    const page = (record: Omit<ArchiveRecord, 'files'>) => {
      const found = filePageModels(SIX_FILES, reader(ARCHIVE, { 'foi/r-two': record })).find(({ page: name }) => name === 'file-foi-r-two.html');
      if (found === undefined) throw new Error('no page');
      return norm(renderStatic(found.model).querySelector('.file-elsewhere p')?.textContent);
    };
    expect(page({ letterUrl: LETTER, letterNote: 'Ofcom’s letter is about an earlier list.' })).toBe('Ofcom’s letter is about an earlier list.');
    expect(page({ letterUrl: LETTER })).toBe('');
  });

  it.each([
    ['words', 'see the letter'],
    ['another site', 'https://www.example.org/siteassets/letter.pdf'],
    ['one of Ofcom’s old addresses, which no longer answer', 'https://www.ofcom.org.uk/__data/assets/pdf_file/1/letter.pdf'],
    ['an address that is not secure', LETTER.replace('https:', 'http:')],
  ])('FilePageModel_WhenTheLetterIsRecordedAs_%s_Refuses', (_what, letterUrl) => {
    expect(() => elsewhere('foi/r-two', { letterUrl })).toThrow(/foi\/r-two.*not the address of a letter/);
  });

  it('FilePage_WhenAFileCameFromTheRequestPage_LinksToThatPageAndNotToTheAttachment', () => {
    // The name of an attachment can hold the name of the person who asked.
    expect(elsewhere('foi/r-two', { requestUrl: REQUEST }, register('https://www.whatdotheyknow.com/request/a_register/response/1/attach/2/reply%20Smith.csv')))
      .toEqual([['The request, on WhatDoTheyKnow', REQUEST]]);
  });

  it('FilePage_WhenTheArchivesAddressIsOfThePageAroundTheFile_LinksToTheFileItself', () => {
    expect(elsewhere('foi/r-two', {}, register(NATIONAL.replace('2020id_', '2020')))).toEqual([['The UK Government Web Archive’s copy', NATIONAL]]);
  });

  it('FilePage_WhenOneAddressIsRecordedTwice_LinksToItOnce', () => {
    expect(elsewhere('foi/r-two', { publicationUrl: OFCOM.replace('?v=1', '') }, register(OFCOM))).toEqual([['Ofcom’s copy', OFCOM]]);
  });

  // Ofcom's old addresses for files no longer answer.
  it('FilePage_WhenOfcomsAddressIsOneOfItsOldOnes_DoesNotLinkToIt', () => {
    expect(elsewhere('foi/r-two', { publicationUrl: 'https://www.ofcom.org.uk/__data/assets/file/1/register.csv' })).toEqual([]);
  });

  // Ofcom replaces its published list. On 30 December 2026 its addresses for the
  // lists of June, September, and December 2026 all gave the same file.
  it('FilePage_ForAPublishedList_LinksToAWebArchiveAndNeverToOfcomsAddressForIt', () => {
    expect(elsewhere('open-data/2026-11-02', { sourceUrl: OFCOM, publicationUrl: OFCOM, witnesses: [{ url: WAYBACK }] })).toEqual([['The Internet Archive’s copy', WAYBACK]]);
  });

  it('FilePage_ForAReleaseOfTwoFiles_NamesTheFileEachLinkIsFor', () => {
    const two: ArchiveFiles = {
      'a.csv': { bytes: 1, witnesses: [{ url: NATIONAL }] }, 'normalised--one.csv': { bytes: 1, normalisedFrom: 'a.csv' },
      'b.csv': { bytes: 1, witnesses: [{ url: OFCOM }] }, 'normalised--two.csv': { bytes: 1, normalisedFrom: 'b.csv' },
    };
    expect(elsewhere('foi/r-one', { requestUrl: null }, two)).toEqual([
      ['The UK Government Web Archive’s copy of a.csv', NATIONAL],
      ['Ofcom’s copy of b.csv', OFCOM],
    ]);
  });

  it('FilePage_WhenNoOtherPlaceIsRecorded_SaysNothingOfOne', () => {
    const model = models().get('file-foi-r-two.html');
    if (model === undefined) throw new Error('no page');
    expect(renderStatic(model).querySelector('.file-elsewhere')).toBeNull();
  });

  // A file taken out of a zip is recorded as found at the zip's address.
  it('FilePage_WhenAnAddressGivesAnotherKindOfFile_DoesNotCallItACopy', () => {
    expect(elsewhere('foi/r-two', { publicationUrl: 'https://www.ofcom.org.uk/siteassets/about.pdf' }, register(NATIONAL.replace('.csv', '.zip')))).toEqual([]);
  });

  it.each([
    ['words', 'see the letter'],
    ['an attachment, whose name can hold a person’s', `${REQUEST}/response/1/attach/2/reply.csv`],
    ['another site', 'https://www.example.org/request/a_register'],
    ['an address that is not secure', REQUEST.replace('https:', 'http:')],
  ])('FilePageModel_WhenTheRequestIsRecordedAs_%s_Refuses', (_what, requestUrl) => {
    expect(() => elsewhere('foi/r-two', { requestUrl })).toThrow(/foi\/r-two.*not the page of a request/);
  });

  it('FilePageModel_WhenACopysAddressIsNotASecureWebAddress_Refuses', () => {
    for (const url of ['see the letter', OFCOM.replace('https:', 'http:')]) {
      expect(() => elsewhere('foi/r-two', {}, register(url)), url).toThrow(/foi\/r-two.*not a secure web address/);
    }
  });

  it('ArchiveRecords_ForEveryReleaseHeld_HoldAddressesThePagesCanUse', () => {
    const read = archiveReader('archive');
    let requests = 0;
    for (const [lane, dir] of [['foi', path.join('archive', 'foi')], ['open-data', 'archive']] as const) {
      for (const entry of fs.readdirSync(dir).filter(name => fs.existsSync(path.join(dir, name, 'meta.json')))) {
        const record = read(lane, entry);
        requests += elsewhereOf(lane, entry, record, Object.keys(record.files)).filter(({ place }) => place === 'request').length;
      }
    }
    expect(requests).toBeGreaterThan(20);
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

  it('FilePage_ForAReleaseOnRequestThatLeavesSomeOut_SaysWhat', () => {
    const short = SIX_FILES.map((d) => (d.entry === 'r-one' ? { ...d, coverageNote: 'omits a block', leavesOut: { what: 'a block' } } : d));
    const { site, archiveDir } = scaffold(short, ARCHIVE);
    buildV1FilePages(site, archiveDir);
    expect(norm(page(site, 'file-foi-r-one.html').querySelector('.file-summary')?.textContent))
      .toBe('Released by Ofcom on request, dated 6 September 2011. 1 workbook, which we have split into 2 datasets. Incomplete: leaves out a block.');
  });

  it('FilePageModel_ForAReleaseOfTwoSheetsOfOneWorkbook_OffersThatWorkbookOnceWithItsNameEncoded', () => {
    const model = models().get('file-foi-r-one.html');
    expect(model).toMatchObject({ kind: 'onRequest', heading: 'Available callsigns', date: '2011-09-06', records: null, datasets: [null, null] });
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

// Ofcom released a list of names and addresses. The archive has its callsigns,
// and a record of the file they came from, which it does not keep.
describe('build-v1-file-pages - a file we do not keep', { tags: ['unit'] }, () => {
  const PEOPLE = 'People.xlsx';
  const datasets: FilesDataset[] = [{ ...base, lane: 'foi', entry: 'r-people', file: 'normalised--people.csv', vintage: '2011-09-06', title: 'A callbook', rows: 3 }];
  const files: ArchiveFiles = {
    'extract-people.csv': { bytes: 2000, extractOf: PEOPLE },
    'normalised--people.csv': { bytes: 1990, normalisedFrom: 'extract-people.csv' },
    'correspondence.md': { bytes: 10 },
  };
  const PAGE = 'https://webarchive.nationalarchives.gov.uk/ukgwa/20160707120000/http://stakeholders.ofcom.org.uk/people/';
  const record: ArchiveRecord = { files, publicationUrl: PAGE, filesNotKept: { [PEOPLE]: { bytes: 5_700_000, reason: 'It has names and home addresses in it' } } };
  const drawn = (r: ArchiveRecord): HTMLElement => renderStatic(filePageModels(datasets, () => r)[0].model);

  it('FilePage_WhenOfcomsFileIsNotKept_OffersItsCallsignsAndSaysWhyNotTheFile', () => {
    const page = drawn(record);
    expect([...page.querySelectorAll('.file-get a')].map(a => [norm(a.textContent), a.getAttribute('href')])).toEqual([
      ['Get our list of its callsigns (CSV, 2 kB)', `${RAW}/foi/r-people/extract-people.csv`],
    ]);
    expect(norm(page.querySelector('.file-held')?.textContent)).toBe('We do not keep Ofcom’s own file (XLSX, 5.7 MB). It has names and home addresses in it.');
    expect(page.textContent).not.toMatch(/byte for byte/);
  });

  it('FilePage_WhenOfcomsFileIsNotKept_LinksToItsPageAndNotToTheFile', () => {
    expect([...drawn(record).querySelectorAll('.file-elsewhere a')].map(a => [norm(a.textContent), a.getAttribute('href')])).toEqual([
      ['Ofcom’s page for it, in the UK Government Web Archive', PAGE],
    ]);
  });

  it('FilePageModels_WhenAMissingFileIsNotOneWeSaidWeDoNotKeep_StillFails', () => {
    expect(() => filePageModels(datasets, () => ({ files }))).toThrow(/People\.xlsx/);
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
    expect(norm(doc.querySelector('title')?.textContent)).toBe('Ofcom open data, 16 March 2027 · Data · UK amateur radio callsigns');
    expect(described(doc)).toEqual(['Ofcom’s published list of UK amateur radio callsigns, dated 16 March 2027: 4,323 callsigns, and where to get the file.']);
    expect([...doc.querySelectorAll('h1')].map(h => norm(h.textContent))).toEqual(['2027-03-16']);
    expect(links(doc, 'main nav.crumbs a')).toEqual([['Home', 'index.html'], ['Ofcom open data', 'ofcom-open-data.html']]);
    expect(norm(doc.querySelector('.file-summary')?.textContent)).toBe('4,323 callsigns. The latest.');
    expect(links(doc, '.file-get a')).toEqual([['Get the file (CSV, 2.0 MB)', `${RAW}/2027-03-16/raw.csv`]]);
    expect(links(doc, '.file-step a')).toEqual([['Previous: 2027-01-10', 'file-open-data-2027-01-10.html']]);
  });

  it('FilePages_WhereTwoReleasesShareATitle_AreToldApartByTheirDatesInASearchResult', () => {
    // A capital letter is no help to someone choosing between two results.
    const shared = SIX_FILES.map(d => (d.lane === 'foi' ? { ...d, title: d.entry === 'r-two' ? 'List of Callsigns' : 'List of callsigns' } : d));
    const { site, archiveDir } = scaffold(shared, ARCHIVE);
    buildV1FilePages(site, archiveDir);
    const docs = expectedFilePages(shared).map(name => page(site, name));
    const titles = docs.map(doc => norm(doc.querySelector('title')?.textContent));
    expect(titles.filter(title => title.startsWith('List of '))).toEqual([
      'List of callsigns, 6 September 2011 · Data · UK amateur radio callsigns',
      'List of Callsigns, May 2019 · Data · UK amateur radio callsigns',
    ]);
    expect(new Set(titles).size).toBe(5);
    expect(new Set(docs.flatMap(described)).size).toBe(5);
    // What tells two apart in a list of results is not needed on the page itself.
    expect(norm(page(site, 'file-foi-r-two.html').querySelector('h1')?.textContent)).toBe('List of Callsigns');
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

  it('FilePage_ForAReleaseThatIsNotOneFileAndOneDataset_SaysWhatItCameAsAndHowWeSplitIt', () => {
    // Each case: the files it came as, then the dataset made from each part.
    const summaryFor = (made: [dataset: string, from: string][]): string => {
      const datasets = made.map(([name], i) => ({ ...SIX_FILES[0], file: name, rows: i + 1 }));
      const files: ArchiveFiles = {};
      for (const [name, from] of made) {
        files[from] = { bytes: 10 };
        files[name] = { bytes: 10, normalisedFrom: from };
      }
      const { site, archiveDir } = scaffold(datasets, { 'foi/r-one': files });
      buildV1FilePages(site, archiveDir);
      return norm(page(site, 'file-foi-r-one.html').querySelector('.file-summary')?.textContent).replace('Released by Ofcom on request, dated 6 September 2011. ', '');
    };
    expect(summaryFor([['normalised--sheet-1-foundation.csv', 'a.xlsx'], ['normalised--sheet-2-intermediate.csv', 'a.xlsx'], ['normalised--sheet-3-full.csv', 'a.xlsx']]))
      .toBe('1 workbook, which we have split into 3 datasets: Sheet 1 (Foundation), Sheet 2 (Intermediate), and Sheet 3 (Full).');
    expect(summaryFor([['normalised--one.csv', 'a.pdf'], ['normalised--two.csv', 'a.pdf']])).toBe('1 PDF file, which we have split into 2 datasets.');
    // Two files that Ofcom named "sheet 1" and "sheet 2" are not one workbook.
    expect(summaryFor([['normalised--ages-sheet-1.csv', 'ages sheet 1.csv'], ['normalised--ages-sheet-2.csv', 'ages sheet 2.csv']])).toBe('2 files, each of which we read as one dataset.');
    expect(summaryFor([['normalised--a.csv', 'a.pdf'], ['normalised--b.csv', 'b.pdf'], ['normalised--c.csv', 'b.pdf']])).toBe('2 files, which we have split into 3 datasets.');
  });

  it('FilePage_ForAReleaseOnRequest_NamesItDatesItAndSaysHowItWasSplit', () => {
    const { site, archiveDir } = scaffold(SIX_FILES, ARCHIVE);
    buildV1FilePages(site, archiveDir);
    const doc = page(site, 'file-foi-r-one.html');
    expect([...doc.querySelectorAll('h1')].map(h => norm(h.textContent))).toEqual(['Available callsigns']);
    expect(links(doc, 'main nav.crumbs a')).toEqual([['Home', 'index.html'], ['Ofcom FOI responses', 'ofcom-foi-responses.html']]);
    expect(norm(doc.querySelector('.file-summary')?.textContent)).toBe('Released by Ofcom on request, dated 6 September 2011. 1 workbook, which we have split into 2 datasets.');
    expect(links(doc, '.file-get a')).toEqual([['Get the file (XLSX, 3.3 MB)', `${RAW}/foi/r-one/Two%20Sheets%20(final).xlsx`]]);
  });

  it('FilePage_ForAReleaseOfOneFileOfUnder1MB_SaysOneFileAndGivesItsSizeInKilobytes', () => {
    const archive = { ...ARCHIVE, 'foi/r-two': { 'register.csv': { bytes: 219_141 } } };
    const { site, archiveDir } = scaffold(SIX_FILES, archive);
    buildV1FilePages(site, archiveDir);
    const doc = page(site, 'file-foi-r-two.html');
    expect(norm(doc.querySelector('.file-summary')?.textContent)).toBe('Released by Ofcom on request, dated May 2019.');
    expect(links(doc, '.file-get a')).toEqual([['Get the file (CSV, 219 kB)', `${RAW}/foi/r-two/register.csv`]]);
  });

  it('FilePages_WhenBuilt_LinkNowhereThisSiteDoesNotServeExceptTheHeldFiles', () => {
    const { site, archiveDir } = scaffold(SIX_FILES, ARCHIVE);
    buildV1FilePages(site, archiveDir);
    const pages = new Set([...expectedFilePages(SIX_FILES), 'index.html', 'ofcom-open-data.html', 'ofcom-foi-responses.html', 'callsign.html', 'on-this-day.html', 'timeline.html', 'using-the-data.html', 'glossary.html', 'anatomy.html']);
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
    expect(norm(doc.querySelector('title')?.textContent)).toBe('Register <img src=x onerror=1> & more · Data · UK amateur radio callsigns');
    expect(doc.querySelector('head img')).toBeNull();
    expect(described(doc)[0]).toMatch(/^Register <img src=x onerror=1> & more\. /);
  });

  it('FilePage_WhenATitleCarriesADollarPattern_StatesItAsWrittenAndKeepsTheRestOfThePageWhereItWas', () => {
    // A title put in place by a text replacement is read for patterns: one
    // stands for the text replaced, another for everything after it. Either
    // would move part of the page into its own title.
    const priced = SIX_FILES.map(d => (d.entry === 'r-two' ? { ...d, title: "Fees $& $' $` $$ list" } : d));
    const { site, archiveDir } = scaffold(priced, ARCHIVE);
    buildV1FilePages(site, archiveDir);
    const doc = page(site, 'file-foi-r-two.html');
    expect(norm(doc.querySelector('title')?.textContent)).toBe("Fees $& $' $` $$ list · Data · UK amateur radio callsigns");
    expect(doc.querySelectorAll('title').length).toBe(1);
    expect(described(doc)).toHaveLength(1);
    expect(described(doc)[0]).toMatch(/^Fees \$& \$' \$` \$\$ list\. Released by Ofcom on request, /);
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

  it('BuildV1FilePages_WhenTheTemplateHasLostItsDescription_FailsRatherThanShipFiftyPagesDescribedAlike', () => {
    const { site, archiveDir } = scaffold(SIX_FILES, ARCHIVE, { template: committedTemplate().replace(/<meta name="description"[^>]*>/, '') });
    expect(() => buildV1FilePages(site, archiveDir)).toThrow(/description/);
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
    expect(html).toContain('<title>A file · Data · UK amateur radio callsigns</title>');
  });
});
