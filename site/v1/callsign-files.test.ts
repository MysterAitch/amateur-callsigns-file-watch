// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { CALLSIGN_SECTION_ORDER, CALLSIGN_SECTION_REGISTRY, RECORD_DEPENDENT_SECTIONS, fileListing } from './callsign-sections.js';
import type { CallsignModel } from './callsign-sections.js';
import type { ShardDataset, ShardManifest } from '../callsign.js';
import { readingText } from '../../src/testing/reading-text.ts';

// Constructed holdings with known answers: each file is given a date, a kind,
// and a row count, and each history string says what every file records for
// the callsign, in the same order.
const REGISTER = ['register-snapshot'];
const ADDENDUM = ['attribute-addendum'];

function file(vintage: string, classes: string[] = REGISTER, rows = 1000): ShardDataset {
  return { key: `k-${vintage}`, lane: 'foi', entry: `e-${vintage}`, file: null, vintage, title: `File of ${vintage}`, classes, href: '#', rows, unkeyable: 0, intendedComplete: null, scopeNotes: '', coverageNote: '' };
}

function holdings(datasets: ShardDataset[]): ShardManifest {
  return {
    schemaVersion: 1, generator: 'test', counts: { datasets: datasets.length, callsigns: 1, shards: 1, unkeyableRows: 0 },
    legend: { statuses: { O: 'Allocated', L: 'Live', R: 'Reserved' }, markers: {} },
    vocab: { product: [], type: [], impliedClass: [] }, shards: {}, datasets,
  } as unknown as ShardManifest;
}

const SIX = holdings([file('2013-09-06'), file('2019-08-12'), file('2019-09-12'), file('2020-03'), file('2024-10-01'), file('2026-12-24')]);

function mounted(h: string, manifest: ShardManifest, key = 'M7TEE'): HTMLElement {
  const root = document.createElement('div');
  const model = { key, found: true, files: fileListing(h, manifest) } as unknown as CallsignModel;
  CALLSIGN_SECTION_REGISTRY['file-listing'].mount(root, model);
  return root;
}

const rows = (root: HTMLElement): string[][] => [...root.querySelectorAll('.listing-table tbody tr')].map((tr) => [...tr.children].map((c) => readingText(c)));

function others(root: HTMLElement): { summary: string; files: string[] } | null {
  const fold = root.querySelector('details.files-others');
  if (fold === null) return null;
  return { summary: fold.querySelector('summary')?.textContent ?? '', files: [...fold.querySelectorAll('li')].map((li) => readingText(li)) };
}

describe('Callsign page: which held files list a callsign', { tags: ['ui'] }, () => {
  it('FileListing_GivenRunsOfOneStatus_GroupsNeighbouringFilesThatSayTheSame', () => {
    const listing = fileListing('.OOLOO', SIX);
    expect(listing.held).toBe(6);
    expect(listing.listed).toBe(5);
    expect(listing.runs.map((r) => [r.marker, r.count, r.from, r.to])).toEqual([
      ['O', 2, '2019-08-12', '2019-09-12'],
      ['L', 1, '2020-03', '2020-03'],
      ['O', 2, '2024-10-01', '2026-12-24'],
    ]);
  });

  it('FileListing_GivenAnyHistory_CountsOfListingRunsAddUpToTheFilesThatListIt', () => {
    for (const h of ['OOOOOO', '.O.O.O', 'O....O', '-?!OLR', '.....O']) {
      const listing = fileListing(h, SIX);
      const listedInRuns = listing.runs.filter((r) => r.marker !== '.').reduce((n, r) => n + r.count, 0);
      expect(listedInRuns).toBe(listing.listed);
      expect(listing.files).toHaveLength(listing.listed);
      expect(listing.listed).toBe([...h].filter((c) => c !== '.').length);
    }
  });

  it('FileListing_WhenARegisterBetweenTwoListingsOmitsTheCallsign_GivesItsOwnRowWithTheFilesSize', () => {
    const manifest = holdings([file('2025-04-08'), file('2025-05-27', REGISTER, 1074), file('2025-06-04')]);
    const listing = fileListing('O.O', manifest);
    expect(listing.runs.map((r) => [r.marker, r.count, r.lone?.title ?? null, r.lone?.rows ?? null])).toEqual([['O', 1, null, null], ['.', 1, 'File of 2025-05-27', 1074], ['O', 1, null, null]]);
    // The file that does not list it is carried as a reference to its page.
    expect(listing.runs[1].lone?.ref?.page).toBe('file-foi-e-2025-05-27.html');
    expect(listing.runs[1].lone?.ref?.date).toBe('27 May 2025');
    expect(rows(mounted('O.O', manifest))).toEqual([
      ['8 April 2025', '1', 'Allocated.'],
      ['27 May 2025', '1', 'Not listed. The file has 1,074 rows: FOI File of 2025-05-27 27 May 2025'],
      ['4 June 2025', '1', 'Allocated.'],
    ]);
  });

  it('FileListing_WhenTwoRegistersRunningOmitTheCallsign_GivesOneRowAndNoSize', () => {
    const manifest = holdings([file('2025-04-08'), file('2025-05-27'), file('2025-06-08'), file('2025-09-11')]);
    expect(rows(mounted('O..O', manifest))).toEqual([
      ['8 April 2025', '1', 'Allocated.'],
      ['27 May 2025 to 8 June 2025', '2', 'Not listed.'],
      ['11 September 2025', '1', 'Allocated.'],
    ]);
  });

  it('FileListing_WhenAFileThatIsNotARegisterOmitsTheCallsign_DoesNotSplitTheRunOrGetARow', () => {
    // A list of club licences was never going to list an individual's callsign,
    // so its silence says nothing and must not read as a gap in the record.
    const manifest = holdings([file('2019-09-12'), file('2020-04-23', ADDENDUM), file('2021-01')]);
    expect(rows(mounted('O.O', manifest))).toEqual([['12 September 2019 to January 2021', '2', 'Allocated.']]);
  });

  it('FileListing_GivenFilesBeforeTheFirstListing_GivesThemNoRows', () => {
    const listing = fileListing('..OOOO', SIX);
    expect(listing.runs).toHaveLength(1);
    expect(listing.runs[0]).toMatchObject({ marker: 'O', count: 4, from: '2019-09-12', to: '2026-12-24' });
  });

  it('FileListing_WhenTheNewestRegistersNoLongerListTheCallsign_EndsOnANotListedRow', () => {
    // A callsign that has dropped out of the newest files must not have a
    // table whose last word is "Allocated."
    expect(rows(mounted('..OO..', SIX))).toEqual([
      ['12 September 2019 to March 2020', '2', 'Allocated.'],
      ['1 October 2024 to 24 December 2026', '2', 'Not listed.'],
    ]);
    const manifest = holdings([file('2026-06-23'), file('2026-09-22', ADDENDUM), file('2026-12-24', REGISTER, 159653)]);
    expect(rows(mounted('O..', manifest))).toEqual([
      ['23 June 2026', '1', 'Allocated.'],
      // The file is a reference: its kind, its title, and its date.
      ['24 December 2026', '1', 'Not listed. The file has 159,653 rows: FOI File of 2026-12-24 24 Dec 2026'],
    ]);
    // Silence only from files that were never going to list it adds nothing.
    expect(rows(mounted('O.', holdings([file('2026-06-23'), file('2026-09-22', ADDENDUM)])))).toEqual([['23 June 2026', '1', 'Allocated.']]);
  });

  it('FileListing_WhateverTheScreenWidth_IsATableToAScreenReader', () => {
    // On a phone the stylesheet lays each row out as two lines, and a browser
    // may stop treating a table laid out like that as one unless it is told.
    const table = mounted('..OO..', SIX).querySelector('.listing-table');
    const roles = (selector: string) => [...new Set([...(table?.querySelectorAll(selector) ?? [])].map((node) => node.getAttribute('role')))];
    expect(table?.getAttribute('role')).toBe('table');
    expect(roles('thead, tbody')).toEqual(['rowgroup']);
    expect(roles('tr')).toEqual(['row']);
    expect(roles('th')).toEqual(['columnheader']);
    expect(roles('td')).toEqual(['cell']);
  });

  it('FileListing_GivenMarkersOtherThanAStatus_SaysEachInPlainWords', () => {
    const manifest = holdings([file('2016-09-20'), file('2017-01-01'), file('2018-01-01'), file('2019-01-01')]);
    expect(rows(mounted('-?!Z', manifest)).map((r) => r[2])).toEqual([
      'Listed, with no status.',
      'Listed. The file has no status column.',
      // The mark covers a blank status beside a filled one as well as two
      // different statuses, so the words must be true of both.
      'Listed more than once, and the rows do not give the same status.',
      'Listed, with a status this page has no name for: Z.',
    ]);
  });

  it('FileListing_WhenTheHistoryNamesMoreFilesThanAreHeld_Throws', () => {
    // A history string and a holdings list of different lengths are from
    // different builds; counting either would be a guess.
    expect(() => fileListing('OOOOOOO', SIX)).toThrow(/7.*6/);
    expect(() => fileListing('OO', SIX)).toThrow(/2.*6/);
  });

  it('FilesSection_ForACallsignInSomeFiles_HeadsTheTableWithTheCountsAndAccountsForTheRest', () => {
    const root = mounted('.OOLOO', SIX);
    expect(root.querySelector('h2')?.textContent).toBe('In 5 of the 6 Ofcom files we hold');
    expect([...root.querySelectorAll('.listing-table thead th')].map((th) => th.textContent)).toEqual(['Files dated', 'Files', 'What they say']);
    // The Files page owns the class "files-table"; sharing it let that page's
    // no-wrap rule push this table's sentences off the side of a phone.
    expect(root.querySelector('.files-table')).toBeNull();
    expect(rows(root)).toEqual([
      ['12 August 2019 to 12 September 2019', '2', 'Allocated.'],
      ['March 2020', '1', 'Live.'],
      ['1 October 2024 to 24 December 2026', '2', 'Allocated.'],
    ]);
    expect(others(root)).toEqual({ summary: 'Show the other file, which does not list M7TEE', files: ['1,000 rows: FOI File of 2013-09-06 6 Sep 2013'] });
    expect(root.querySelector('.files-rest')?.textContent).toBe('The earliest Ofcom file we hold is from September 2013.');
  });

  it('FilesSection_WhenSeveralFilesDoNotListIt_NamesEachWithItsSize', () => {
    // A row that covers several files says only "Not listed.", and a file from
    // before the first listing, or of another kind, has no row at all.
    const noPage = { ...file('2026-06-23', ADDENDUM, 95), entry: '' };
    const root = mounted('.O..O.', holdings([file('2013-09-06'), file('2019-08-12'), file('2025-05-27', REGISTER, 1074), file('2025-06-08', REGISTER, 20), file('2025-11-11'), noPage]));
    expect(others(root)).toEqual({
      summary: 'Show the other 4 files, which do not list M7TEE',
      files: [
        '1,000 rows: FOI File of 2013-09-06 6 Sep 2013',
        '1,074 rows: FOI File of 2025-05-27 27 May 2025',
        '20 rows: FOI File of 2025-06-08 8 Jun 2025',
        '95 rows: 23 June 2026 – File of 2026-06-23',
      ],
    });
    expect(root.querySelector('details.files-others')?.hasAttribute('open')).toBe(false);
  });

  it('FilesSection_TheTwoFolds_NameEveryFileHeldOnce', () => {
    for (const h of ['OOOOOO', '.O.O.O', 'O....O', '-?!OLR', '.....O']) {
      expect(mounted(h, SIX).querySelectorAll('details.files-all li, details.files-others li')).toHaveLength(6);
    }
  });

  it('FilesSection_WhenEveryFileListsIt_SaysOnlyHowFarBackTheFilesGo', () => {
    const root = mounted('OOOOOO', SIX);
    expect(root.querySelector('h2')?.textContent).toBe('In all 6 Ofcom files we hold');
    expect(others(root)).toBeNull();
    expect(root.querySelector('.files-rest')?.textContent).toBe('The earliest Ofcom file we hold is from September 2013.');
  });

  it('FilesSection_WhenOneFileListsIt_UsesTheSingular', () => {
    const root = mounted('...-..', SIX, 'G1BWQ');
    expect(root.querySelector('h2')?.textContent).toBe('In 1 of the 6 Ofcom files we hold');
    expect(root.querySelector('details.files-all summary')?.textContent).toBe('Show the file');
    expect(others(root)?.summary).toBe('Show the other 5 files, which do not list G1BWQ');
  });

  it('FilesSection_WhenTheFileThatDoesNotListTheCallsignWasPublishedAsAPart_WarnsBesideItAndSaysWhy', () => {
    // Not being listed in a file known to be a part says little: the reader
    // is told so where the file is named.
    const part = { ...file('2025-05-27', REGISTER, 1074), lane: 'open-data' as const, intendedComplete: false, scopeNotes: 'Published with 1,074 rows of about 150,000.' };
    const root = mounted('O.O', holdings([file('2025-04-08'), part, file('2025-06-04')]));
    const row = root.querySelectorAll('.listing-table tbody tr')[1];
    expect(row?.querySelector('.fileref-warn')?.getAttribute('aria-label')).toBe('Known to be incomplete');
    expect(row?.querySelector('.fileref-doubt')?.textContent).toBe('Incomplete: published as a partial list.');
    // It is marked where the files that do not list it are named, too, and the
    // two files that list it are not.
    expect(root.querySelectorAll('.fileref-warn')).toHaveLength(2);
    expect(root.querySelectorAll('.files-others .fileref-warn')).toHaveLength(1);
    expect(root.querySelectorAll('a.fileref')).toHaveLength(4);
  });

  it('FilesSection_OneByOneList_NamesEveryListingFileWithItsDateAndWhatItSays', () => {
    const root = mounted('.OOLOO', SIX);
    const fold = root.querySelector('details.files-all');
    expect(fold?.hasAttribute('open')).toBe(false);
    expect(fold?.querySelector('summary')?.textContent).toBe('Show all 5 files, one by one');
    expect([...(fold?.querySelectorAll('li') ?? [])].map((li) => readingText(li))).toEqual([
      // The reference carries the file's date, so the line does not say it twice.
      'FOI File of 2019-08-12 12 Aug 2019: Allocated.',
      'FOI File of 2019-09-12 12 Sep 2019: Allocated.',
      'FOI File of 2020-03 Mar 2020: Live.',
      'FOI File of 2024-10-01 1 Oct 2024: Allocated.',
      'FOI File of 2026-12-24 24 Dec 2026: Allocated.',
    ]);
  });

  it('FilesSection_OneByOneList_ForAFileWithNoPageHere_StillGivesItsDateInWords', () => {
    // A file with no page is named in plain words, which carry no date.
    const noPage = { ...file('2019-08-12'), entry: '' };
    const root = mounted('OO', holdings([noPage, file('2019-09-12')]));
    expect([...root.querySelectorAll('details.files-all li')].map((li) => readingText(li))).toEqual([
      '12 August 2019 – File of 2019-08-12: Allocated.',
      'FOI File of 2019-09-12 12 Sep 2019: Allocated.',
    ]);
  });

  it('FilesSection_WhenTheModelCarriesNoListing_DrawsNothing', () => {
    const root = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY['file-listing'].mount(root, { key: 'M7TEE', found: true } as unknown as CallsignModel);
    expect(root.childElementCount).toBe(0);
  });

  it('FilesSection_WhenTheListingCouldNotBeBuilt_SaysSoOnThePageRatherThanDrawingNothing', () => {
    const root = document.createElement('div');
    CALLSIGN_SECTION_REGISTRY['file-listing'].mount(root, { key: 'M7TEE', found: true, files: null, filesProblem: 'the record speaks of 7 files and the list of files held has 6' } as unknown as CallsignModel);
    expect(root.querySelector('h2')?.textContent).toBe('Files');
    expect(root.querySelector('.callout')?.textContent).toBe('The list of files that name this callsign could not be drawn: the record speaks of 7 files and the list of files held has 6.');
    expect(root.querySelector('table')).toBeNull();
  });

  it('FilesSection_OnThePage_FollowsTheDatesAndIsLeftOutWhenNoRecordIsFound', () => {
    expect(CALLSIGN_SECTION_ORDER.indexOf('file-listing')).toBe(CALLSIGN_SECTION_ORDER.indexOf('event-timeline') + 1);
    expect(RECORD_DEPENDENT_SECTIONS.has('file-listing')).toBe(true);
  });
});
