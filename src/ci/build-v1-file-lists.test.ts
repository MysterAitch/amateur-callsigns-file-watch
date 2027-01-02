import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { JSDOM } from 'jsdom';
import { buildV1FileLists, foiResponses, FOI_REGION_START, OPEN_DATA_REGION_END, OPEN_DATA_REGION_START } from './build-v1-file-lists.ts';
import { homeHoldings } from './build-home-holdings.ts';
import { expectedFilePages, type FilePagesDataset } from './build-v1-file-pages.ts';
import { listFoiEntryKeys, readFoiEntryMeta } from '../shared/foi-archive.ts';
import type { ListWithNoCopy } from './lists-with-no-copy.ts';
import { assertNonEmpty } from '../testing/non-vacuity.ts';

// The two pages that list what Ofcom published, stamped at deploy: its open
// data, and its responses to Freedom of Information requests. The fixtures are
// invented (a 2027 vintage, 4,323 records) and appear nowhere in the source; the
// expected values are written beside each before any run.
//
// Test names follow Subject_Scenario_Outcome.

const base = { classes: ['register-snapshot'], unkeyable: 0, intendedComplete: true, coverageNote: '' };
const RAW = 'https://github.com/MysterAitch/amateur-callsigns-file-watch/raw/main/archive';

// Open data, newest first:
//   2027-03-16  4,323 records (4,321 keyable and 2 not), raw.csv of 2.0 MB: the newest whole list
//   2027-01-10    900 records, published as a partial list, raw.xlsx of 500 bytes
//   2026-11-02  4,000 records, leaves out a block, raw.csv of 1.5 MB
// FOI responses in the look-up, newest first:
//   r-two  2019-05     a list with a status column, register.csv of 219 kB
//   r-one  2011-09-06  two sheets of one workbook of 3.3 MB, with no status column
const DATASETS: FilePagesDataset[] = [
  { ...base, lane: 'foi', entry: 'r-one', file: 'normalised--one.csv', vintage: '2011-09-06', title: 'Issued callsigns', rows: 100 },
  { ...base, lane: 'foi', entry: 'r-one', file: 'normalised--two.csv', vintage: '2011-09-06', title: 'Issued callsigns', rows: 120 },
  { ...base, lane: 'foi', entry: 'r-two', file: 'normalised--register.csv', vintage: '2019-05', title: 'Register', rows: 5000 },
  { ...base, lane: 'open-data', entry: '2026-11-02', file: null, vintage: '2026-11-02', title: 'Ofcom open data, 2026-11-02', rows: 4000, coverageNote: 'omits a block', leavesOut: { what: 'a block' } },
  { ...base, lane: 'open-data', entry: '2027-01-10', file: null, vintage: '2027-01-10', title: 'Ofcom open data, 2027-01-10', rows: 900, intendedComplete: false },
  { ...base, lane: 'open-data', entry: '2027-03-16', file: null, vintage: '2027-03-16', title: 'Ofcom open data, 2027-03-16', rows: 4321, unkeyable: 2 },
];

interface FakeFile { bytes: number; role?: string; extractOf?: string; normalisedFrom?: string; text?: string }
interface FakeEntry { title?: string; outcome?: string; dataVintage?: string | null; respondedAt?: string | null; requestUrl?: string | null; datasetClasses?: string[]; listingNote?: string; files: Record<string, FakeFile> }

// And four responses that are not in the look-up.
const ARCHIVE: Record<string, FakeEntry> = {
  '2027-03-16': { files: { 'raw.csv': { bytes: 2_048_000 } } },
  '2027-01-10': { files: { 'raw.xlsx': { bytes: 500 } } },
  '2026-11-02': { files: { 'raw.csv': { bytes: 1_500_000 } } },
  'foi/r-one': {
    title: 'Issued callsigns', outcome: 'successful', dataVintage: '2011-09-06', datasetClasses: ['register-snapshot'],
    files: {
      'book.xlsx': { bytes: 3_289_955, role: 'data' },
      'normalised--one.csv': { bytes: 10, role: 'normalised', normalisedFrom: 'book.xlsx', text: 'callsign\nM7TEE\n' },
      'normalised--two.csv': { bytes: 10, role: 'normalised', normalisedFrom: 'book.xlsx', text: 'callsign\nM7TEE\n' },
    },
  },
  'foi/r-two': {
    title: 'Register', outcome: 'successful', dataVintage: '2019-05', datasetClasses: ['register-snapshot'],
    files: {
      'register.csv': { bytes: 219_141, role: 'data' },
      'normalised--register.csv': { bytes: 10, role: 'normalised', normalisedFrom: 'register.csv', text: 'callsign,status\nM7TEE,Allocated\n' },
    },
  },
  // A register nobody has turned into a table: its class says what it is.
  'foi/ofcom-printed': {
    title: 'Printed register', outcome: 'successful', dataVintage: '2017-04-24', respondedAt: '2017-09-11', datasetClasses: ['register-snapshot'], listingNote: 'A PDF, not in the look-up.',
    files: { 'list.pdf': { bytes: 11_600_000, role: 'data' }, 'letter.pdf': { bytes: 9000, role: 'response-letter' } },
  },
  'foi/wdtk-counts': {
    title: 'Number of licences', outcome: 'successful', dataVintage: '2013-12', datasetClasses: ['statistics-aggregate'], requestUrl: 'https://www.whatdotheyknow.com/request/number_of_licences',
    files: { 'Number of licences Somebody.pdf': { bytes: 203_052, role: 'data' } },
  },
  'foi/ofcom-suffixes': {
    title: 'Forbidden callsigns', outcome: 'successful', dataVintage: '2024-12', datasetClasses: ['forbidden-list'],
    files: { 'forbidden.csv': { bytes: 32_231, role: 'data' }, 'normalised--forbidden.csv': { bytes: 10, role: 'normalised', normalisedFrom: 'forbidden.csv', text: 'suffix\nQQQ\n' } },
  },
  'foi/ofcom-not-held': {
    title: 'Suffix availability (not held)', outcome: 'not held', dataVintage: null, respondedAt: '2018-02-13', datasetClasses: ['reference-context'],
    files: { 'letter.pdf': { bytes: 392_489, role: 'response-letter' } },
  },
};

const PAGES = ['ofcom-open-data.html', 'ofcom-foi-responses.html'];
const committed = (page: string): string => fs.readFileSync(path.join('site', 'v1', page), 'utf8');

function scaffold(datasets: FilePagesDataset[] | null = DATASETS, opts: { archive?: Record<string, FakeEntry>; holdingsCount?: number | null; page?: Record<string, string> } = {}): { site: string; archive: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'v1-file-lists-'));
  const site = path.join(root, 'site');
  const archive = path.join(root, 'archive');
  fs.mkdirSync(path.join(site, 'callsign', 'data'), { recursive: true });
  if (datasets !== null) {
    fs.writeFileSync(path.join(site, 'callsign', 'data', 'datasets.json'), JSON.stringify({ datasets }));
    if (opts.holdingsCount !== null) {
      const holdings = homeHoldings(datasets, []);
      fs.writeFileSync(path.join(site, 'holdings.json'), JSON.stringify({ ...holdings, count: opts.holdingsCount ?? holdings.count }));
    }
  }
  for (const page of PAGES) fs.writeFileSync(path.join(site, page), opts.page?.[page] ?? committed(page));
  for (const [entry, record] of Object.entries(opts.archive ?? ARCHIVE)) {
    const dir = path.join(archive, entry);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(record));
    for (const [name, { text }] of Object.entries(record.files)) if (text !== undefined) fs.writeFileSync(path.join(dir, name), text);
  }
  return { site, archive };
}

function built(datasets: FilePagesDataset[] = DATASETS, opts: Parameters<typeof scaffold>[1] = {}, noCopy: readonly ListWithNoCopy[] = []): { openData: Document; foi: Document; site: string; archive: string } {
  const at = scaffold(datasets, opts);
  buildV1FileLists(at.site, at.archive, noCopy);
  return { ...at, openData: served(at.site, 'ofcom-open-data.html'), foi: served(at.site, 'ofcom-foi-responses.html') };
}

const served = (site: string, page: string): Document => new JSDOM(fs.readFileSync(path.join(site, page), 'utf8')).window.document;
const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
const rowsOf = (doc: Document, id: string): string[][] =>
  [...doc.querySelectorAll(`#${id} tbody tr`)].map(tr => [...tr.children].map(c => norm(c.textContent)));
const linksOf = (doc: Document, selector: string): [string, string | null][] =>
  [...doc.querySelectorAll(`${selector} a`)].map(a => [norm(a.textContent), a.getAttribute('href')]);

describe('build-v1-file-lists - Ofcom open data', { tags: ['unit'] }, () => {
  it('OpenDataPage_WhenStamped_ListsEachWithItsCountItsNoteAndItsFile', () => {
    const { openData } = built();
    expect([...openData.querySelectorAll('h1')].map(h => norm(h.textContent))).toEqual(['Ofcom open data']);
    expect(norm(openData.querySelector('.files-count')?.textContent)).toBe('3 lists, from 2026 to 2027.');
    expect(rowsOf(openData, 'published')).toEqual([
      ['2027-03-16 (latest)', '4,323', '', 'CSV, 2.0 MB'],
      ['2027-01-10', '900', 'Incomplete: published as a partial list.', 'XLSX, 500 bytes'],
      ['2026-11-02', '4,000', 'Incomplete: leaves out a block.', 'CSV, 1.5 MB'],
    ]);
  });

  it('OpenDataPage_EachRow_LeadsToTheListsOwnPageAndToItsFile', () => {
    expect(linksOf(built().openData, '#published tbody tr:first-child')).toEqual([
      ['2027-03-16 (latest)', 'file-open-data-2027-03-16.html'],
      ['CSV, 2.0 MB', `${RAW}/2027-03-16/raw.csv`],
    ]);
  });

  it('OpenDataPage_ReachedByTheAddressTheReleasesOnRequestHad_LeadsToTheFoiResponses', () => {
    // files.html#on-request was where they were listed.
    expect(linksOf(built().openData, '#on-request')).toEqual([['Ofcom FOI responses', 'ofcom-foi-responses.html']]);
  });
});

describe('build-v1-file-lists - Ofcom FOI responses', { tags: ['unit'] }, () => {
  it('FoiPage_WhenStamped_StatesHowManyAndHowManyOfThemTheLookUpUses', () => {
    const { foi } = built();
    expect([...foi.querySelectorAll('h1')].map(h => norm(h.textContent))).toEqual(['Ofcom FOI responses']);
    // Six responses, 2011 to 2024; r-one and r-two are in the dataset list.
    expect(norm(foi.querySelector('.files-count')?.textContent)).toBe('6 responses, from 2011 to 2024. The look-up uses 2 of them.');
  });

  it('FoiPage_WhenStamped_ListsEachResponseOnceUnderWhatItGives', () => {
    const { foi } = built();
    expect([...foi.querySelectorAll('.files-lists h2')].map(h => norm(h.textContent))).toEqual([
      'Responses which give callsigns and their status',
      'Responses which give callsigns without a status',
      'Forbidden suffixes',
      'Counts of licences and applications',
      'Other replies',
    ]);
    expect(rowsOf(foi, 'with-status')).toEqual([
      ['2019-05', 'Register', 'CSV, 219 kB'],
      ['2017-04-24', 'Printed register A PDF, not in the look-up.', 'PDF, 11.6 MB'],
    ]);
    expect(rowsOf(foi, 'without-status')).toEqual([['2011-09-06', 'Issued callsigns', 'XLSX, 3.3 MB']]);
    expect(rowsOf(foi, 'forbidden-suffixes')).toEqual([['2024-12', 'Forbidden callsigns', 'CSV, 32 kB']]);
    expect(rowsOf(foi, 'counts')).toEqual([['2013-12', 'Number of licences', 'FOI request']]);
    expect(rowsOf(foi, 'other-replies')).toEqual([['2018-02-13', 'Suffix availability (not held) Ofcom said it does not hold this.', 'PDF, 392 kB']]);
  });

  it('FoiPage_ForAResponseInTheLookUp_LeadsToItsOwnPage_AndForAnotherToItsFileAlone', () => {
    const { foi } = built();
    expect(linksOf(foi, '#with-status tbody')).toEqual([
      ['2019-05', 'file-foi-r-two.html'],
      ['CSV, 219 kB', `${RAW}/foi/r-two/register.csv`],
      ['PDF, 11.6 MB', `${RAW}/foi/ofcom-printed/list.pdf`],
    ]);
  });

  it('FoiPage_ForAFileReleasedThroughWhatDoTheyKnow_LinksTheRequestAndNeverTheFilesName', () => {
    // A file sent to a person can have their name in its own.
    const { foi } = built();
    expect(linksOf(foi, '#counts tbody')).toEqual([['FOI request', 'https://www.whatdotheyknow.com/request/number_of_licences']]);
    expect(foi.documentElement.outerHTML).not.toContain('Somebody');
  });

  it('FoiPage_ForAResponseWithAFileAndAKnownRequest_LinksBoth', () => {
    // The file is what it gave. The request is where the letter is, and
    // anything else that came with it.
    const request = 'https://www.whatdotheyknow.com/request/register';
    const archive = { ...ARCHIVE, 'foi/r-two': { ...ARCHIVE['foi/r-two'], requestUrl: request }, 'foi/ofcom-printed': { ...ARCHIVE['foi/ofcom-printed'], requestUrl: request } };
    expect(linksOf(built(DATASETS, { archive }).foi, '#with-status tbody')).toEqual([
      ['2019-05', 'file-foi-r-two.html'],
      ['CSV, 219 kB', `${RAW}/foi/r-two/register.csv`],
      ['FOI request', request],
      ['PDF, 11.6 MB', `${RAW}/foi/ofcom-printed/list.pdf`],
      ['FOI request', request],
    ]);
  });

  it('FoiPage_ForAResponseWhoseLetterOfcomPublished_LinksTheLetterAndSaysWhereItIsAboutAnotherList', () => {
    const request = 'https://www.whatdotheyknow.com/request/register';
    const letter = 'https://www.ofcom.org.uk/siteassets/resources/documents/about-ofcom/foi/2024/a-register?v=12';
    const archive = { ...ARCHIVE, 'foi/r-two': { ...ARCHIVE['foi/r-two'], requestUrl: request, letterUrl: letter, letterNote: 'Ofcom’s letter is about an earlier list.' } };
    const page = built(DATASETS, { archive }).foi;
    expect(linksOf(page, '#with-status tbody').slice(0, 4)).toEqual([
      ['2019-05', 'file-foi-r-two.html'],
      ['CSV, 219 kB', `${RAW}/foi/r-two/register.csv`],
      ['FOI request', request],
      ['Ofcom’s letter', letter],
    ]);
    expect(page.querySelector('#with-status')?.textContent).toContain('Ofcom’s letter is about an earlier list.');
  });

  it('FoiPage_ForAResponseKnownToBeIncomplete_SaysSoAndThenWhatElseThereIsToSay', () => {
    const short = DATASETS.map(d => (d.entry === 'r-two' ? { ...d, leavesOut: { what: 'a block' }, coverageNote: 'omits' } : d));
    const archive = { ...ARCHIVE, 'foi/r-two': { ...ARCHIVE['foi/r-two'], listingNote: 'Ofcom’s file name calls this open data.' } };
    expect(rowsOf(built(short, { archive }).foi, 'with-status')[0][1]).toBe('Register Incomplete: leaves out a block. Ofcom’s file name calls this open data.');
  });

  it('FoiPage_ForAResponseWithNoDateOfItsOwn_GivesTheDayOfTheReply_OrSaysItIsNotKnown', () => {
    const archive = { ...ARCHIVE, 'foi/ofcom-undated': { ...ARCHIVE['foi/ofcom-not-held'], title: 'Undated letter', respondedAt: null } };
    expect(rowsOf(built(DATASETS, { archive }).foi, 'other-replies').map(r => r[0])).toEqual(['2018-02-13', 'date not known']);
  });

  it('FoiPage_WithNothingToListUnderAHeading_LeavesTheHeadingOut', () => {
    const archive = Object.fromEntries(Object.entries(ARCHIVE).filter(([entry]) => entry !== 'foi/wdtk-counts'));
    expect(built(DATASETS, { archive }).foi.querySelector('#counts')).toBeNull();
  });

  it('FoiPage_WhenATitleCarriesMarkup_StatesItAsText', () => {
    const hostile = '<img src=x onerror=alert(1)>';
    const { foi } = built(DATASETS.map(d => (d.entry === 'r-two' ? { ...d, title: hostile } : d)));
    expect(rowsOf(foi, 'with-status')[0][1]).toBe(hostile);
    expect(foi.querySelector('main img')).toBeNull();
  });
});

// Two open data lists, one older than any held and one newer than all but the
// newest, and one that Ofcom gave to somebody.
const LETTER = 'https://www.ofcom.org.uk/siteassets/letter.pdf';
const SAVED = 'https://webarchive.nationalarchives.gov.uk/ukgwa/20270301/https://www.ofcom.org.uk/opendata';
const NO_COPY: ListWithNoCopy[] = [
  { lane: 'open-data', date: '2027-02-20', evidence: { kind: 'archivedPage', href: SAVED } },
  { lane: 'open-data', date: '2020-02-20', evidence: { kind: 'letter', href: LETTER } },
  { lane: 'foi', date: '2018-06-09', title: 'Updated spreadsheet', evidence: { kind: 'letter', href: LETTER } },
];

describe('build-v1-file-lists - lists with no copy', { tags: ['unit'] }, () => {
  const SAID = 'We know of this, but have not found a copy.';
  const all = () => built(DATASETS, {}, NO_COPY);

  it('OpenDataPage_ForAListWithNoCopy_PutsItInItsPlaceByDateAndLinksWhatShowsItExisted', () => {
    const { openData } = all();
    expect(rowsOf(openData, 'published')).toEqual([
      ['2027-03-16 (latest)', '4,323', '', 'CSV, 2.0 MB'],
      ['2027-02-20', '', SAID, 'Archived page'],
      ['2027-01-10', '900', 'Incomplete: published as a partial list.', 'XLSX, 500 bytes'],
      ['2026-11-02', '4,000', 'Incomplete: leaves out a block.', 'CSV, 1.5 MB'],
      ['2020-02-20', '', SAID, 'Ofcom’s letter'],
    ]);
    expect(linksOf(openData, '#published tbody tr:nth-child(2)')).toEqual([['Archived page', SAVED]]);
    expect(openData.querySelector('#published tbody tr:nth-child(2) a')?.getAttribute('aria-label')).toBe('Archived page: 2027-02-20');
  });

  it('FoiPage_ForAListWithNoCopy_PutsItWithTheListsThatGiveAStatus', () => {
    const { foi } = all();
    expect(rowsOf(foi, 'with-status')).toEqual([
      ['2019-05', 'Register', 'CSV, 219 kB'],
      ['2018-06-09', `Updated spreadsheet ${SAID}`, 'Ofcom’s letter'],
      ['2017-04-24', 'Printed register A PDF, not in the look-up.', 'PDF, 11.6 MB'],
    ]);
    expect(linksOf(foi, '#with-status tbody tr:nth-child(2)')).toEqual([['Ofcom’s letter', LETTER]]);
  });

  it('FileLists_WithListsThatHaveNoCopy_CountOnlyThoseHeld', () => {
    // 2020 is before any open data list held, and would move the first year.
    const { openData, foi } = all();
    expect(norm(openData.querySelector('.files-count')?.textContent)).toBe('3 lists, from 2026 to 2027.');
    expect(norm(foi.querySelector('.files-count')?.textContent)).toBe('6 responses, from 2011 to 2024. The look-up uses 2 of them.');
  });

  it('FileLists_WithListsThatHaveNoCopy_AskForOne_AndOtherwiseDoNot', () => {
    const asks = (doc: Document) => linksOf(doc, '#no-copy');
    const form = [['tell us on GitHub', 'https://github.com/MysterAitch/amateur-callsigns-file-watch/issues/new?template=data-report.yml']];
    const withThem = all();
    expect(asks(withThem.openData)).toEqual(form);
    expect(asks(withThem.foi)).toEqual(form);
    const without = built();
    expect(asks(without.openData)).toEqual([]);
    expect(asks(without.foi)).toEqual([]);
  });

  it('FileLists_ForAListSaidToHaveNoCopyThatIsHeld_FailNamingIt', () => {
    // A copy has been found, and nobody took the entry out.
    const { site, archive } = scaffold();
    expect(() => buildV1FileLists(site, archive, [{ ...NO_COPY[0], date: '2027-01-10' }])).toThrow(/2027-01-10/);
    expect(() => buildV1FileLists(site, archive, [{ ...NO_COPY[2], date: '2019-05' }])).toThrow(/2019-05/);
  });

  it('FileLists_ForAListOfcomGaveToSomebodyWithNoTitle_Fail', () => {
    const { site, archive } = scaffold();
    expect(() => buildV1FileLists(site, archive, [{ lane: 'foi', date: '2018-06-09', evidence: NO_COPY[2].evidence }])).toThrow(/2018-06-09.*title/);
  });
});

describe('build-v1-file-lists - both pages', { tags: ['unit'] }, () => {
  it('FileLists_EveryReleaseWithAPage_IsLinkedFromOneOfThem', () => {
    const { openData, foi } = built();
    const linked = [openData, foi].flatMap(doc => linksOf(doc, 'tbody')).map(([, href]) => href ?? '').filter(href => href.startsWith('file-'));
    expect(linked.sort()).toEqual(expectedFilePages(DATASETS));
  });

  it('FileLists_LinksOnThisSite_LeadToPagesItServes', () => {
    const { openData, foi } = built();
    const releases = new Set(expectedFilePages(DATASETS));
    for (const [, href] of [openData, foi].flatMap(doc => linksOf(doc, 'main'))) {
      if (href === null || href.startsWith('https://')) continue;
      const page = href.split('#')[0];
      expect(releases.has(page) || fs.existsSync(path.join('site', 'v1', page)), href).toBe(true);
    }
  });

  it('FileLists_LinksToFiles_EachHaveANameThatSaysWhichTheyAre', () => {
    const { openData, foi } = built();
    const names = [openData, foi].flatMap(doc => [...doc.querySelectorAll('tbody td:last-child a')].map(a => a.getAttribute('aria-label')));
    expect(names).toContain('CSV, 2.0 MB: 2027-03-16');
    expect(names).toContain('FOI request: Number of licences, 2013-12');
    expect(new Set(names).size).toBe(names.length);
  });

  it('FileLists_StampedTwice_AreByteIdentical', () => {
    const { site, archive } = built();
    const read = () => PAGES.map(page => fs.readFileSync(path.join(site, page), 'utf8'));
    const first = read();
    buildV1FileLists(site, archive, []);
    expect(read()).toEqual(first);
  });

  it('FileLists_AsCommitted_HoldNoListAndSayItIsAddedWhenTheSiteIsBuilt', () => {
    for (const page of PAGES) {
      const doc = new JSDOM(committed(page)).window.document;
      expect(doc.querySelectorAll('main table')).toHaveLength(0);
      expect(norm(doc.querySelector('main')?.textContent)).toContain('This page is filled in when the site is built.');
    }
  });
});

describe('build-v1-file-lists - what it refuses', { tags: ['unit'] }, () => {
  const build = (...args: Parameters<typeof scaffold>) => () => { const { site, archive } = scaffold(...args); return buildV1FileLists(site, archive); };

  it('FileLists_WhenTheDatasetListIsMissing_FailTheBuild', () => {
    expect(build(null)).toThrow(/datasets\.json/);
  });

  it('FileLists_WhenTheirTotalDisagreesWithTheCountInTheFooter_FailNamingBoth', () => {
    expect(build(DATASETS, { holdingsCount: 6 })).toThrow(/5 .* is 6/);
  });

  it('FileLists_WhenTheHoldingsManifestIsMissing_FailRatherThanSkipTheComparison', () => {
    expect(build(DATASETS, { holdingsCount: null })).toThrow(/holdings\.json/);
  });

  it.each([['ofcom-open-data.html', OPEN_DATA_REGION_START], ['ofcom-foi-responses.html', FOI_REGION_START]])('FileLists_When%sHasLostItsMarkers_LeaveBothPagesAsTheyWere', (page, marker) => {
    const { site, archive } = scaffold(DATASETS, { page: { [page]: committed(page).split(marker).join('') } });
    const before = PAGES.map(p => fs.readFileSync(path.join(site, p), 'utf8'));
    expect(() => buildV1FileLists(site, archive)).toThrow(/region/);
    expect(PAGES.map(p => fs.readFileSync(path.join(site, p), 'utf8'))).toEqual(before);
  });

  it('FileLists_ForAResponseOfAKindWithNoFileToOffer_FailNamingIt', () => {
    expect(build(DATASETS, { archive: { ...ARCHIVE, 'foi/ofcom-empty': { ...ARCHIVE['foi/ofcom-not-held'], files: {} } } })).toThrow(/ofcom-empty/);
  });

  it('FileLists_ForAWhatDoTheyKnowResponseWithNoRequestRecorded_FailRatherThanLinkItsFile', () => {
    expect(build(DATASETS, { archive: { ...ARCHIVE, 'foi/wdtk-counts': { ...ARCHIVE['foi/wdtk-counts'], requestUrl: null } } })).toThrow(/wdtk-counts.*request/);
  });

  it('FileLists_TheMarkersOfTheOpenDataPage_AreAPair', () => {
    expect(committed('ofcom-open-data.html').split(OPEN_DATA_REGION_START)).toHaveLength(2);
    expect(committed('ofcom-open-data.html').split(OPEN_DATA_REGION_END)).toHaveLength(2);
  });
});

describe('the FOI responses in the archive', { tags: ['data-validity'] }, () => {
  it('FoiResponses_FromTheRealArchive_AreEveryEntryOnceAndTheOnesWeKnowAreWhereTheyBelong', () => {
    const keys = assertNonEmpty(listFoiEntryKeys(path.join('archive', 'foi')), 'FOI entries');
    const groups = foiResponses([], 'archive');
    const placed = groups.flatMap(g => g.responses.map(r => r.entry));
    expect(placed.slice().sort()).toEqual(keys.slice().sort());
    const groupOf = (entry: string): string | undefined => groups.find(g => g.responses.some(r => r.entry === entry))?.id;
    expect(groupOf('ofcom-2017-07-03--all-callsigns-with-status')).toBe('with-status');
    expect(groupOf('wdtk-309076--available-callsigns-list')).toBe('with-status');
    expect(groupOf('wdtk-718728--issued-callsigns')).toBe('without-status');
    expect(groupOf('ofcom-2024-12--forbidden-suffixes')).toBe('forbidden-suffixes');
    expect(groupOf('wdtk-987165--licence-applications-by-day')).toBe('counts');
    expect(groupOf('ofcom-518689--suffix-availability-not-held')).toBe('other-replies');
  });

  it('FoiResponses_FromTheRealArchive_LinkNoFileThatCameThroughWhatDoTheyKnowUnlessItHasAPageAlready', () => {
    // With no dataset list, none has a page: every one must lead to its request.
    const through = foiResponses([], 'archive').flatMap(g => g.responses).filter(r => r.entry.startsWith('wdtk-'));
    assertNonEmpty(through, 'responses that came through WhatDoTheyKnow');
    for (const r of through) expect(r.files.map(f => new URL(f.href).host), r.entry).toEqual(['www.whatdotheyknow.com']);
  });

  it('FoiResponses_WithAnythingMoreToSayOfThem_SayItInASentence', () => {
    const notes = listFoiEntryKeys(path.join('archive', 'foi')).map(key => readFoiEntryMeta(path.join('archive', 'foi'), key).listingNote).filter(note => note !== undefined);
    assertNonEmpty(notes, 'notes on responses');
    for (const note of notes) expect(note).toMatch(/^[A-Z].*\.$/);
  });
});
