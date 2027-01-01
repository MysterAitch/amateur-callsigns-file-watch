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

function mounted(h: string, manifest: ShardManifest, key = 'M7TEE', about: Parameters<typeof fileListing>[3] = {}): HTMLElement {
  const root = document.createElement('div');
  const model = { key, found: true, files: fileListing(h, manifest, new Map(), { key, ...about }) } as unknown as CallsignModel;
  CALLSIGN_SECTION_REGISTRY['file-listing'].mount(root, model);
  return root;
}

/** Each part of the line (publication-line.test.ts): how many publications it covers, and the name of its stretch with its words. */
const rows = (root: HTMLElement): string[][] => [...root.querySelectorAll('.publication-line > li')].map((li) => [
  li.querySelector('.count [aria-hidden]')?.textContent ?? '',
  `${li.className === 'dotted' ? '' : li.closest('.stretch')?.querySelector('.stretch-name')?.textContent ?? ''} ${readingText(li.querySelector('.said')).trim()}`.trim(),
]);

function others(root: HTMLElement): { summary: string; files: string[] } | null {
  const fold = root.querySelector('details.files-others');
  if (fold === null) return null;
  return { summary: fold.querySelector('summary')?.textContent ?? '', files: [...fold.querySelectorAll('li')].map((li) => readingText(li)) };
}

/** Each reason given, with the dates of the files under it. */
const reasons = (root: HTMLElement): [string, string[]][] => [...root.querySelectorAll('.files-others h3')].map((h3) => [
  h3.textContent,
  [...(h3.nextElementSibling?.querySelectorAll('li') ?? [])].map((li) => readingText(li).replace(/^.*File of (\S+).*$/, '$1')),
]);

describe('Callsign page: why a held file does not list a callsign', { tags: ['ui'] }, () => {
  const POOL = ['available-pool'];
  const gap = (vintage: string, leavesOut: { what: string; letter?: string }) => ({ ...file(vintage), coverageNote: 'A longer note.', leavesOut });
  const NO_Z = { what: 'every callsign with a Z in it', letter: 'Z' };

  it('FilesSection_ForFilesFromBeforeTheEarliestStartDate_SaysTheyAreEarlier', () => {
    const root = mounted('...OO', holdings([file('2013-09-06', POOL), file('2016-09-20'), file('2018-09'), file('2018-10-20'), file('2019-08-12')]), 'M7TEE', { start: '2018-10-18' });
    expect(reasons(root)).toEqual([['From before 18 October 2018, the earliest start date the files give for it', ['2013-09-06', '2016-09-20', '2018-09']]]);
  });

  it('FilesSection_ForFilesFromBeforeTheSeriesOpened_SaysThatRatherThanTheStartDate', () => {
    // The start date of an M9 can be carried over from a callsign held before.
    const root = mounted('..O', holdings([file('2013-09-06', POOL), file('2025-09-11'), file('2025-11-11')]), 'M9TQQQ', { start: '2012-09-11', opened: { series: 'M9', month: '2025-10' } });
    expect(reasons(root)).toEqual([['From before the M9 series opened, in October 2025', ['2013-09-06', '2025-09-11']]]);
  });

  it('FilesSection_ForFilesEitherSideOfTheSeriesOpening_GivesTheStartDateThatIsTrueOfAll', () => {
    const root = mounted('..O', holdings([file('2016-09-20'), file('2019-08-12'), file('2021-01')]), 'M7TQQQ', { start: '2020-05-01', opened: { series: 'M7', month: '2018-10' } });
    expect(reasons(root)).toEqual([['From before 1 May 2020, the earliest start date the files give for it', ['2016-09-20', '2019-08-12']]]);
  });

  it('FilesSection_ForAFileOfTheSameMonthOrDayAsTheStart_DoesNotSayItIsEarlier', () => {
    const root = mounted('..O', holdings([file('2018-10'), file('2018-10-18'), file('2019-08-12')]), 'M7TEE', { start: '2018-10-18' });
    expect(reasons(root)).toEqual([['No reason known', ['2018-10', '2018-10-18']]]);
  });

  it('FilesSection_ForACallsignARegisterListedBeforeItsStartDate_DoesNotCallALaterFileEarlier', () => {
    // Listed in 2016, so its absence in 2019 is not because it was yet to come.
    const root = mounted('.O.O', holdings([file('2013-01-01'), file('2016-09-20'), file('2019-08-12'), file('2024-10-01')]), 'M7TEE', { start: '2023-05-01' });
    expect(reasons(root)).toEqual([
      ['From before 1 May 2023, the earliest start date the files give for it', ['2013-01-01']],
      ['No reason known', ['2019-08-12']],
    ]);
  });

  it('FilesSection_ForAFileKnownToLeaveCallsignsOut_SaysSoAndWhat', () => {
    const files = holdings([file('2025-11-11'), gap('2026-01-14', NO_Z), gap('2026-02-01', { what: 'callsigns with no licence type recorded' }), { ...file('2026-03-01'), intendedComplete: false, scopeNotes: 'Allocated callsigns only' }, file('2026-09-22')]);
    const root = mounted('O...O', files, 'M7TQZ');
    expect(reasons(root)).toEqual([['Known not to have every callsign', ['2026-01-14', '2026-02-01', '2026-03-01']]]);
    expect([...root.querySelectorAll('.files-others .file-why')].map((n) => n.textContent)).toEqual([
      'Incomplete: leaves out every callsign with a Z in it.',
      'Incomplete: leaves out callsigns with no licence type recorded.',
      'Incomplete: Allocated callsigns only.',
    ]);
    // The line names all three in one part, and the two fuller files around it are as before.
    expect(rows(root).map((r) => r[0])).toEqual(['1x', '3x', '1x']);
    expect(rows(root)[1]?.[1]).toMatch(/^Not in .*Z in it\..*Not in .*recorded\..*Not in .*Allocated callsigns only\.$/);
  });

  it('FilesSection_ForAFileMissingOnlyCallsignsWithALetterThisOneHasNot_DoesNotGiveThatAsTheReason', () => {
    const root = mounted('O.O', holdings([file('2025-11-11'), gap('2026-01-14', NO_Z), file('2026-09-22')]), 'M7TEE');
    expect(reasons(root)).toEqual([['No reason known', ['2026-01-14']]]);
    expect(rows(root)[1]?.[1]).toMatch(/^Not listed No reason known\./);
  });

  it('FilesSection_ForOneListOfAllocatedCallsignsBetweenTwoThatCallItReserved_SaysWhyOnTheLine', () => {
    const part = { ...file('2020-03-26', REGISTER, 92318), intendedComplete: false, scopeNotes: 'Allocated callsigns only' };
    const said = rows(mounted('R.R', holdings([file('2019-09-12'), part, file('2021-01')])))[1]?.[1];
    expect(said).toMatch(/^Not in .*26 Mar 2020.* Incomplete: Allocated callsigns only\.$/);
  });

  it('FilesSection_ForAFileThatListsItWithARegionalLetter_SaysWhichAndLinksToIt', () => {
    const root = mounted('OO..O', holdings([file('2013-09-06'), file('2016-09-20'), file('2020-03-26'), file('2020-04-23'), file('2021-01')]), 'M7TQQQ', { otherwise: { MM7TQQQ: [2] } });
    expect(reasons(root)).toEqual([['Listed there as MM7TQQQ', ['2020-03-26']], ['No reason known', ['2020-04-23']]]);
    expect(root.querySelector('.files-others h3 a')?.getAttribute('href')).toBe('callsign.html?c=MM7TQQQ');
    // It does not end the run of files that list the callsign with a bare "Not listed."
    expect(rows(root).map((r) => r[1])).toEqual([expect.stringContaining('Allocated'), expect.stringMatching(/^Listed as MM7TQQQ in /), expect.stringMatching(/^Not listed /), expect.stringContaining('Allocated')]);
  });

  it('FilesSection_ForAFormThatIsAnsweredWithThisSameRecord_NamesItWithoutALink', () => {
    // The list gives no statuses, so looking the form up would lead back here.
    const files = [file('2013-09-06'), { ...file('2015-10-21'), noStatuses: true as const }, file('2016-09-20')];
    const root = mounted('O.O', holdings(files), 'M7TQQQ', { otherwise: { MM7TQQQ: [1] } });
    expect(reasons(root)).toEqual([['Listed there as MM7TQQQ', ['2015-10-21']]]);
    expect(rows(root)[1]?.[1]).toMatch(/^Listed as MM7TQQQ in /);
    expect(root.querySelector('a[href*="MM7TQQQ"]')).toBeNull();
    // From the form's own page, the callsign without the letter is another record.
    const own = mounted('O.O', holdings(files), 'MM7TQQQ', { otherwise: { M7TQQQ: [1] } });
    expect(own.querySelector('a[href="callsign.html?c=M7TQQQ"]')).not.toBeNull();
    // A form that some other list does give a status keeps its page.
    const both = mounted('O..', holdings(files), 'M7TQQQ', { otherwise: { MM7TQQQ: [1, 2] } });
    expect(both.querySelector('a[href="callsign.html?c=MM7TQQQ"]')).not.toBeNull();
  });

  it('FilesSection_ForListsOfOtherKinds_SaysWhatTheyAreListsOf', () => {
    const root = mounted('O..', holdings([file('2013-01-01'), file('2014-03-14', POOL), file('2020-04-23', ADDENDUM)]));
    expect(reasons(root)).toEqual([['Lists only of callsigns then available', ['2014-03-14']], ['Lists of only some callsigns', ['2020-04-23']]]);
  });

  it('FilesSection_WhateverTheReasons_NamesEachFileOnce', () => {
    const files = [file('2013-09-06', POOL), gap('2014-01-01', NO_Z), file('2015-01-01'), file('2016-01-01', ADDENDUM), file('2017-01-01')];
    for (const about of [{}, { start: '2014-06-01' }, { otherwise: { MM7TEE: [0, 1, 2, 3] } }]) {
      expect(reasons(mounted('....O', holdings(files), 'M7TEE', about)).flatMap(([, named]) => named).sort()).toEqual(['2013-09-06', '2014-01-01', '2015-01-01', '2016-01-01']);
    }
  });
});

describe('Callsign page: a publication that we split into several datasets', { tags: ['ui'] }, () => {
  const POOL = ['available-pool'];
  const sheets = (vintage: string, rowCounts: number[], classes: string[]) => rowCounts.map((n) => file(vintage, classes, n));
  const BEFORE = file('2013-01-01', REGISTER, 9);
  const AFTER = file('2019-08-12', REGISTER, 9);

  it('FilesSection_HoweverManyDatasetsAWorkbookBecame_CountsAndNamesItOnce', () => {
    // Listed in none of the workbook's sheets, and then in one of them.
    for (const [whole, split, listed] of [['O.O', 'O...O', 2], ['OAO', 'O.A.O', 3]] as const) {
      const one = mounted(whole, holdings([BEFORE, ...sheets('2014-03-14', [60], POOL), AFTER]));
      const three = mounted(split, holdings([BEFORE, ...sheets('2014-03-14', [10, 20, 30], POOL), AFTER]));
      expect(three.querySelector('h2')?.textContent).toBe(listed === 3 ? 'In all 3 Ofcom publications we hold' : 'In 2 of the 3 Ofcom publications we hold');
      expect(three.innerHTML).toBe(one.innerHTML);
    }
  });

  it('FilesSection_WhenOneDatasetOfSeveralListsIt_CountsThePublicationAsListingIt', () => {
    const listing = fileListing('..O', holdings([...sheets('2014-03-14', [10, 20], REGISTER), AFTER]));
    expect([listing.held, listing.listed]).toEqual([2, 1]);
    expect(fileListing('.OO', holdings([...sheets('2014-03-14', [10, 20], REGISTER), AFTER])).listed).toBe(2);
  });

  it('FilesSection_WhenTwoDatasetsEachGiveADifferentStatus_GivesBothAndDoesNotCallItAConflict', () => {
    // As one release does: a list of callsigns, and a list of licences. The
    // line counts an allocated callsign with a live licence as allocated.
    const root = mounted('OOLO', holdings([BEFORE, ...sheets('2014-03-14', [10, 20], REGISTER), AFTER]));
    expect(rows(root)).toEqual([['3x', 'Allocated 1 January 2013 to 12 August 2019']]);
    expect(readingText(root.querySelectorAll('.files-all li')[1])).toMatch(/: Allocated in one part of it, and Live in another\.$/);
  });

  it('FilesSection_WhenTwoDatasetsGiveTheSameStatus_SaysItOnce', () => {
    const root = mounted('OOO', holdings([...sheets('2014-03-14', [10, 20], REGISTER), AFTER]));
    expect(rows(root)).toEqual([['2x', 'Allocated 14 March 2014 to 12 August 2019']]);
  });

  it('FilesSection_WhenOneDatasetHasNoStatusColumn_SaysWhatEachGives', () => {
    const root = mounted('?O', holdings(sheets('2014-03-14', [10, 20], REGISTER)));
    expect(rows(root)).toEqual([['1x', 'Allocated 14 March 2014']]);
    expect(readingText(root.querySelector('.files-all li'))).toMatch(/: Listed\. There is no status column\. Allocated\.$/);
  });

  it('FileListing_WhenOnlyOneDatasetGivesADateInItsPlace_TheOtherListsTheCallsignSoThePublicationDoes', () => {
    const manifest = holdings([...sheets('2014-03-14', [10, 20], REGISTER), AFTER]);
    const marked = (at: [number, string][]) => {
      const listing = fileListing('OOO', manifest, new Map(at));
      return [listing.line[0].points[0].inferred, listing.files[0].inferred];
    };
    expect(marked([[1, '01-OCT']])).toEqual([undefined, undefined]);
    expect(marked([[0, '01-OCT'], [1, '01-OCT']])).toEqual(['01-OCT', '01-OCT']);
  });

  it('FilesSection_WhenOneOfItsDatasetsListsAnotherForm_SaysThePublicationDoes', () => {
    const root = mounted('O...', holdings([BEFORE, ...sheets('2014-03-14', [10, 20, 30], REGISTER)]), 'M7TQQQ', { otherwise: { MM7TQQQ: [3] } });
    expect(rows(root).map((r) => r[1])).toEqual(['Allocated 1 January 2013', expect.stringMatching(/^Listed as MM7TQQQ in /)]);
  });
});

describe('Callsign page: which held files list a callsign', { tags: ['ui'] }, () => {
  it('FileListing_GivenRunsOfOneStatus_GroupsNeighbouringFilesThatSayTheSame', () => {
    const listing = fileListing('.OOLOO', SIX);
    expect(listing.held).toBe(6);
    expect(listing.listed).toBe(5);
    expect(listing.line.map(({ marker, points }) => [marker, points.length, points[0].vintage, points[points.length - 1].vintage])).toEqual([
      ['O', 2, '2019-08-12', '2019-09-12'],
      ['L', 1, '2020-03', '2020-03'],
      ['O', 2, '2024-10-01', '2026-12-24'],
    ]);
  });

  it('FileListing_GivenAnyHistory_CountsOfListingRunsAddUpToTheFilesThatListIt', () => {
    for (const h of ['OOOOOO', '.O.O.O', 'O....O', '-?!OLR', '.....O']) {
      const listing = fileListing(h, SIX);
      const listedInRuns = listing.line.filter((part) => part.marker !== '.').reduce((n, part) => n + part.points.length, 0);
      expect(listedInRuns).toBe(listing.listed);
      expect(listing.files).toHaveLength(listing.listed);
      expect(listing.listed).toBe([...h].filter((c) => c !== '.').length);
    }
  });

  it('FileListing_WhenARegisterBetweenTwoListingsOmitsTheCallsign_GivesItsOwnRowWithTheFilesSize', () => {
    const manifest = holdings([file('2025-04-08'), file('2025-05-27', REGISTER, 1074), file('2025-06-04')]);
    const listing = fileListing('O.O', manifest);
    expect(listing.line.map(({ marker, points }) => [marker, points.length, points[0].title, points[0].rows])).toEqual([['O', 1, 'File of 2025-04-08', 1000], ['.', 1, 'File of 2025-05-27', 1074], ['O', 1, 'File of 2025-06-04', 1000]]);
    // The file that does not list it is carried as a reference to its page.
    expect(listing.line[1].points[0].ref?.page).toBe('file-foi-e-2025-05-27.html');
    expect(listing.line[1].points[0].ref?.date).toBe('27 May 2025');
    expect(rows(mounted('O.O', manifest))).toEqual([
      ['1x', 'Allocated 8 April 2025'],
      ['1x', 'Not listed No reason known. The publication has 1,074 rows: FOI File of 2025-05-27 27 May 2025'],
      ['1x', 'Allocated 4 June 2025'],
    ]);
  });

  it('FileListing_WhenTwoRegistersRunningOmitTheCallsign_GivesOneRowAndNoSize', () => {
    const manifest = holdings([file('2025-04-08'), file('2025-05-27'), file('2025-06-08'), file('2025-09-11')]);
    expect(rows(mounted('O..O', manifest))).toEqual([
      ['1x', 'Allocated 8 April 2025'],
      ['2x', 'Not listed 27 May 2025 to 8 June 2025. No reason known.'],
      ['1x', 'Allocated 11 September 2025'],
    ]);
  });

  it('FileListing_WhenAFileThatIsNotARegisterOmitsTheCallsign_DoesNotSplitTheRunOrGetARow', () => {
    // A list of club licences was never going to list an individual's callsign,
    // so its silence says nothing and must not read as a gap in the record.
    const manifest = holdings([file('2019-09-12'), file('2020-04-23', ADDENDUM), file('2021-01')]);
    expect(rows(mounted('O.O', manifest))).toEqual([['2x', 'Allocated 12 September 2019 to January 2021']]);
  });

  it('FileListing_GivenFilesBeforeTheFirstListing_GivesThemNoRows', () => {
    const listing = fileListing('..OOOO', SIX);
    expect(listing.line).toHaveLength(1);
    expect(listing.line[0].points.map(({ vintage }) => vintage)).toEqual(['2019-09-12', '2020-03', '2024-10-01', '2026-12-24']);
  });

  it('FileListing_WhenTheNewestRegistersNoLongerListTheCallsign_EndsOnANotListedRow', () => {
    // A callsign that has dropped out of the newest files must not have a
    // line whose last word is "Allocated".
    expect(rows(mounted('..OO..', SIX))).toEqual([
      ['2x', 'Allocated 12 September 2019 to March 2020'],
      ['2x', 'Not listed 1 October 2024 to 24 December 2026. No reason known.'],
    ]);
    const manifest = holdings([file('2026-06-23'), file('2026-09-22', ADDENDUM), file('2026-12-24', REGISTER, 159653)]);
    expect(rows(mounted('O..', manifest))).toEqual([
      ['1x', 'Allocated 23 June 2026'],
      // The file is a reference: its kind, its title, and its date.
      ['1x', 'Not listed No reason known. The publication has 159,653 rows: FOI File of 2026-12-24 24 Dec 2026'],
    ]);
    // Silence only from files that were never going to list it adds nothing.
    expect(rows(mounted('O.', holdings([file('2026-06-23'), file('2026-09-22', ADDENDUM)])))).toEqual([['1x', 'Allocated 23 June 2026']]);
  });

  it('FileListing_GivenMarkersOtherThanAStatus_SaysEachInPlainWords', () => {
    const manifest = holdings([file('2016-09-20'), file('2017-01-01'), file('2018-01-01'), file('2019-01-01')]);
    const root = mounted('-?!Z', manifest);
    expect(rows(root).map((r) => r[1])).toEqual([
      expect.stringMatching(/^Listed, with no status, in .*20 Sep 2016$/),
      expect.stringMatching(/^Listed, with no status, in .*1 Jan 2017$/),
      // The mark covers a blank status beside a filled one as well as two
      // different statuses, so the words must be true of both.
      expect.stringMatching(/^Listed more than once, and the rows do not give the same status\. /),
      expect.stringMatching(/^Listed, with a status this page has no name for: Z\. /),
    ]);
    // One by one, a blank status is told from a list with no status column.
    expect([...root.querySelectorAll('.files-all li')].slice(0, 2).map((li) => readingText(li))).toEqual([expect.stringMatching(/Listed, with no status\.$/), expect.stringMatching(/There is no status column\.$/)]);
  });

  it('FileListing_WhenTheHistoryNamesMoreFilesThanAreHeld_Throws', () => {
    // A history string and a holdings list of different lengths are from
    // different builds; counting either would be a guess.
    expect(() => fileListing('OOOOOOO', SIX)).toThrow(/7.*6/);
    expect(() => fileListing('OO', SIX)).toThrow(/2.*6/);
  });

  it('FilesSection_ForACallsignInSomeFiles_HeadsTheLineWithTheCountsAndAccountsForTheRest', () => {
    const root = mounted('.OOLOO', SIX);
    expect(root.querySelector('h2')?.textContent).toBe('In 5 of the 6 Ofcom publications we hold');
    expect(root.querySelector('.line-key')?.textContent).toBe('Each number is how many publications that part of the line covers.');
    expect(rows(root)).toEqual([
      ['2x', 'Allocated 12 August 2019 to 12 September 2019'],
      ['1x', 'Live March 2020'],
      ['2x', 'Allocated 1 October 2024 to 24 December 2026'],
    ]);
    expect(others(root)).toEqual({ summary: 'Show the other publication, which does not list M7TEE', files: ['1,000 rows: FOI File of 2013-09-06 6 Sep 2013'] });
    expect(root.querySelector('.files-rest')?.textContent).toBe('The earliest Ofcom file we hold is from September 2013.');
  });

  it('FilesSection_WhenSeveralFilesDoNotListIt_NamesEachWithItsSize', () => {
    // A box that covers several files does not name them, and a file from
    // before the first listing, or of another kind, is not on the line at all.
    const noPage = { ...file('2026-06-23', ADDENDUM, 95), entry: '' };
    const root = mounted('.O..O.', holdings([file('2013-09-06'), file('2019-08-12'), file('2025-05-27', REGISTER, 1074), file('2025-06-08', REGISTER, 20), file('2025-11-11'), noPage]));
    expect(others(root)).toEqual({
      summary: 'Show the other 4 publications, which do not list M7TEE',
      // The list of only some callsigns comes first: the files with no known
      // reason are last.
      files: [
        '95 rows: 23 June 2026 – File of 2026-06-23',
        '1,000 rows: FOI File of 2013-09-06 6 Sep 2013',
        '1,074 rows: FOI File of 2025-05-27 27 May 2025',
        '20 rows: FOI File of 2025-06-08 8 Jun 2025',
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
    expect(root.querySelector('h2')?.textContent).toBe('In all 6 Ofcom publications we hold');
    expect(others(root)).toBeNull();
    expect(root.querySelector('.files-rest')?.textContent).toBe('The earliest Ofcom file we hold is from September 2013.');
  });

  it('FilesSection_WhenOneFileListsIt_UsesTheSingular', () => {
    const root = mounted('...-..', SIX, 'G1BWQ');
    expect(root.querySelector('h2')?.textContent).toBe('In 1 of the 6 Ofcom publications we hold');
    expect(root.querySelector('details.files-all summary')?.textContent).toBe('Show the publication');
    expect(others(root)?.summary).toBe('Show the other 5 publications, which do not list G1BWQ');
  });

  it('FilesSection_WhenTheFileThatDoesNotListTheCallsignWasPublishedAsAPart_WarnsBesideItAndSaysWhy', () => {
    // Not being listed in a file known to be a part says little: the reader
    // is told so where the file is named.
    const part = { ...file('2025-05-27', REGISTER, 1074), lane: 'open-data' as const, intendedComplete: false, scopeNotes: 'Published with 1,074 rows of about 150,000.' };
    const root = mounted('O.O', holdings([file('2025-04-08'), part, file('2025-06-04')]));
    const row = root.querySelectorAll('.publication-line > li')[1];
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
    expect(fold?.querySelector('summary')?.textContent).toBe('Show all 5 publications, one by one');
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
