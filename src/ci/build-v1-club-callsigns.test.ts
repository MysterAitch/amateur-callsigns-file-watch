import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { JSDOM } from 'jsdom';
import { buildV1ClubCallsigns, CALLBOOK_ENTRY, CLUB_FILE, CLUB_ONLY_ENTRY, CLUB_REGION_END, CLUB_REGION_START, committedRegisterLists, type RegisterList } from './build-v1-club-callsigns.ts';

// The page of what the lists say of club callsigns, and what they leave out.
// The lists are made up, and what the page must say of them is written here.
//
// Test names follow Subject_Scenario_Outcome.

const PAGE = 'club-callsigns.html';
const CLUB = 'Amateur Club Radio Licence';
const FULL = 'Amateur Full Radio Licence';
const row = (callsign: string, status: string | null, licence: string | null) => ({ callsign, status, licence });
const list = (entry: string, date: string, rows: RegisterList['rows'], over: Partial<RegisterList> = {}): RegisterList => ({ lane: 'foi', entry, date, whole: true, note: null, rows, ...over });

// Six releases, one for each thing a list can do about clubs.
const made = (): RegisterList[] => [
  // Gives a licence to every callsign, and never Club.
  list('example-levels', '2014-03-14', [row('M0TQQ', 'Available', 'Full'), row('M7TEE', 'Available', 'Foundation')]),
  // Ours has callsigns alone; the original has a column of club names.
  list(CALLBOOK_ENTRY, '2015-10-21', [row('GX0TQQ', null, null), row('MM7TEE', null, null), row('M0TQQ', null, null)], { whole: false }),
  // No licence type at all.
  list('example-bare', '2017-07-13', [row('M0TQQ', 'Allocated', '')]),
  // Clubs alone, one of them twice, and one row with no callsign.
  list(CLUB_ONLY_ENTRY, '2020-04-23', [row('M0TQQ', 'Live', null), row('M0TQQ', 'Surrendered', null), row('G0TQQ', 'Terminated', null), row('', 'Terminated', null)]),
  // Two files in one release, and only one marks clubs.
  list('example-two', '2024-10', [row('M0TQQ', 'Allocated', ''), row('G0TQQ', 'Reserved', '')]),
  list('example-two', '2024-10', [row('M0TQQ', 'Live', CLUB), row('M7TEE', 'Live', FULL)]),
  // The newest: one callsign twice, and two with no licence type.
  list('2026-11-02', '2026-11-02', [
    row('M0TQQ', 'Allocated', CLUB), row('M0TQQ ', 'Allocated', CLUB), row('G0TQQ', 'Available', CLUB), row('M0TQZ', 'Reserved', CLUB),
    row('M7TEE', 'Allocated', FULL), row('M0QQZ', 'Allocated', ''), row('M0QQT', 'Reserved', ''),
  ], { lane: 'open-data' }),
];

const committedPage = (): string => fs.readFileSync(path.join('site', 'v1', PAGE), 'utf8');

function scaffold(lists: RegisterList[], page: string | null = committedPage()): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v1-club-'));
  if (page !== null) fs.writeFileSync(path.join(dir, PAGE), page);
  for (const l of lists) fs.writeFileSync(path.join(dir, `file-${l.lane}-${l.entry}.html`), '');
  return dir;
}

const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();

function built(lists: RegisterList[] = made()): { dir: string; doc: Document } {
  const dir = scaffold(lists);
  buildV1ClubCallsigns(dir, lists);
  return { dir, doc: new JSDOM(fs.readFileSync(path.join(dir, PAGE), 'utf8')).window.document };
}

const rowsOf = (doc: Document, section: string): string[][] => [...doc.querySelectorAll(`#${section} tbody tr`)].map((tr) => [...tr.children].map((c) => norm(c.textContent)));
const gap = (doc: Document, id: string): string => norm(doc.querySelector(`#${id}`)?.textContent);

describe('build-v1-club-callsigns - the page and its file', { tags: ['unit'] }, () => {
  it('ClubPage_FromTheNewestList_LeadsWithHowManyAreAllocatedAndNotWithEveryCallsignMarked', () => {
    const { doc } = built();
    expect(norm(doc.querySelector('.files-count')?.textContent)).toBe('1 club callsign is Allocated in Ofcom’s list of 2 November 2026. The same list marks 1 that is Reserved and 1 that is Available.');
  });

  it('ClubPage_WhichTheMenuMarks_CarriesNoTrailOfItsOwn', () => {
    const { doc } = built();
    expect(doc.querySelector('main h1')?.textContent).toBe('Club callsigns');
    expect(doc.querySelector('main nav')).toBeNull();
  });

  it('ClubPage_ForListsThatMarkClubs_CountsEachCallsignOnceUnderTheStatusTheListGives', () => {
    const { doc } = built();
    expect(rowsOf(doc, 'marked')).toEqual([
      ['2 November 2026', '3', '1 Allocated, 1 Reserved, 1 Available'],
      // The file beside it in the same release, which marks none, adds nothing.
      ['October 2024', '1', '1 Live'],
      ['23 April 2020 Clubs only. A callsign with more than one status is counted under each.', '2', '1 Live, 1 Surrendered, 1 Terminated'],
    ]);
  });

  it('ClubPage_ForListsThatCannotTell_SaysWhyAndNeverGivesThemACountOfNone', () => {
    const { doc } = built();
    expect(rowsOf(doc, 'unmarked')).toEqual([
      ['13 July 2017', 'No licence type'],
      ['21 October 2015', 'Club names in the original, which are not in our copy'],
      ['14 March 2014', 'A licence type, but never Club'],
    ]);
  });

  it('ClubPage_OnRegionalLetters_CountsOnlyTheLettersThatAreForClubs', () => {
    const { doc } = built();
    // MM7TEE has a letter, and it is not a club's.
    expect(gap(doc, 'no-letters')).toContain('The only one that has any is from 21 October 2015, with 1.');
    expect(gap(doc, 'no-letters')).toContain('X for England');
    expect(gap(doc, 'no-letters')).not.toContain('M for Scotland');
  });

  it('ClubPage_WhereAnotherKindOfStationHasOneOfThoseLetters_DoesNotCountItAsAClubs', () => {
    const lists = [...made(), list('example-event', '2024-09', [row('GS0TQQ', 'Available', 'Special Event Station')])];
    expect(gap(built(lists).doc, 'no-letters')).toContain('The only one that has any is from 21 October 2015, with 1.');
  });

  it('ClubPage_WhereNoListHasAClubsLetter_SaysThatNoneDoes', () => {
    const { doc } = built(made().filter((l) => l.entry !== CALLBOOK_ENTRY));
    expect(gap(doc, 'no-letters')).toContain('None of the lists here has one.');
  });

  it('ClubPage_WhereTheNewestListLeavesLicenceTypesOut_SaysHowManyCouldBeClubs', () => {
    const { doc } = built();
    expect(gap(doc, 'no-type')).toContain('2 callsigns in the list of 2 November 2026 have no licence type, and 1 of those is Allocated.');
  });

  it('ClubPage_WhenEveryCallsignInTheNewestListHasALicenceType_DoesNotSayThatSomeLackOne', () => {
    const lists = made().map((l) => (l.entry === '2026-11-02' ? { ...l, rows: l.rows.filter((r) => r.licence !== '') } : l));
    expect(built(lists).doc.querySelector('#no-type')).toBeNull();
  });

  it('ClubPage_WhenANewerListStopsMarkingClubs_KeepsTheLastThatDidAndShowsTheNewOneAmongThoseThatDoNot', () => {
    const lists = [...made(), list('2026-12-01', '2026-12-01', [row('M0TQQ', 'Allocated', FULL)], { lane: 'open-data' })];
    const { doc } = built(lists);
    expect(norm(doc.querySelector('.files-count')?.textContent)).toContain('list of 2 November 2026');
    expect(rowsOf(doc, 'unmarked')[0]).toEqual(['1 December 2026', 'A licence type, but never Club']);
  });

  it('ClubPage_ForAListKnownToHaveMissingRows_SaysSoAndDoesNotLeadWithIt', () => {
    const lists = [...made(), list('2026-12-01', '2026-12-01', [row('M0TQQ', 'Allocated', CLUB)], { lane: 'open-data', whole: false, note: 'Incomplete: published as a partial list.' })];
    const { doc } = built(lists);
    expect(rowsOf(doc, 'marked')[0]).toEqual(['1 December 2026 Incomplete: published as a partial list.', '1', '1 Allocated']);
    expect(norm(doc.querySelector('.files-count')?.textContent)).toContain('list of 2 November 2026');
    // The list it does lead with is not known to lack anything.
    expect(doc.querySelector('#newest-lacks')).toBeNull();
  });

  it('ClubPage_WhenTheListItLeadsWithLeavesCallsignsOut_SaysSoBesideTheCountsAndInItsRow', () => {
    const note = 'Incomplete: leaves out callsigns with a Z in them.';
    const { doc } = built(made().map((l) => (l.entry === '2026-11-02' ? { ...l, note } : l)));
    expect(norm(doc.querySelector('#newest-lacks')?.textContent)).toBe(`${note} These counts may be too low.`);
    expect(rowsOf(doc, 'marked')[0][0]).toBe(`2 November 2026 ${note}`);
  });

  it('ClubPage_ForEachList_LinksToTheReleasesOwnPage', () => {
    const { dir, doc } = built();
    const links = [...doc.querySelectorAll('.files-table a')].map((a) => a.getAttribute('href') ?? '');
    expect(links).toHaveLength(6);
    for (const href of links) expect(fs.existsSync(path.join(dir, href)), href).toBe(true);
  });

  it('ClubFile_FromListsWithKnownRows_HasEachClubOnceWithItsStatusInEachListThatMarksIt', () => {
    const { dir, doc } = built();
    expect(fs.readFileSync(path.join(dir, CLUB_FILE), 'utf8')).toBe([
      'callsign,status_2020-04-23,status_2024-10,status_2026-11-02',
      'G0TQQ,Terminated,,Available',
      'M0TQQ,Live; Surrendered,Live,Allocated',
      'M0TQZ,,,Reserved',
      '',
    ].join('\n'));
    expect(doc.querySelector('.file-get a')?.getAttribute('href')).toBe(CLUB_FILE);
  });

  it('ClubPage_BuiltTwice_IsTheSame', () => {
    const { dir } = built();
    const first = fs.readFileSync(path.join(dir, PAGE), 'utf8');
    buildV1ClubCallsigns(dir, made());
    expect(fs.readFileSync(path.join(dir, PAGE), 'utf8')).toBe(first);
    expect(first).toContain(CLUB_REGION_START);
    expect(first).toContain(CLUB_REGION_END);
  });

  it('ClubPageBuild_WhenWhatItNeedsIsMissing_IsRefusedByName', () => {
    const lists = made();
    expect(() => buildV1ClubCallsigns(scaffold(lists, null), lists)).toThrow(/club-callsigns\.html not found/);
    expect(() => buildV1ClubCallsigns(scaffold([]), lists)).toThrow(/file-open-data-2026-11-02\.html is not in/);
    const without = (entry: string) => lists.filter((l) => l.entry !== entry);
    expect(() => buildV1ClubCallsigns(scaffold(lists), without(CLUB_ONLY_ENTRY))).toThrow(/2020-04-23/);
    expect(() => buildV1ClubCallsigns(scaffold(lists), without('2026-11-02').filter((l) => l.entry !== 'example-two'))).toThrow(/no whole list marks clubs/);
  });
});

describe('build-v1-club-callsigns - the archive', { tags: ['data-validity'] }, () => {
  // January 2026 has no callsign with a Z, and the list before it has 119 that
  // are clubs'. Unless its row says so, it reads as a fall in the number of clubs.
  it('ArchivedLists_KnownToLeaveCallsignsOut_CarryTheSameNoteAsOnTheListOfFiles', () => {
    const notes = new Map(committedRegisterLists().map((l) => [l.entry, l.note]));
    expect(notes.get('2026-01-14')).toBe('Incomplete: leaves out every callsign with a Z in it.');
    expect(notes.get('2026-12-24')).toBe('Incomplete: leaves out callsigns with a Z in them, except Allocated ones.');
    expect(notes.get('2025-06-08')).toBe('Incomplete: published as a partial list.');
    expect(notes.get('2025-11-11')).toBeNull();
  }, 120_000);

  // Counts taken from Ofcom's own files, or the cells of its workbooks, apart
  // from the code under test.
  it('ArchivedLists_AsRead_MarkTheClubsThatOfcomsOwnFilesMark', () => {
    const lists = committedRegisterLists();
    const clubs = (entry: string) => lists.filter((l) => l.entry === entry).flatMap((l) => l.rows).filter((r) => r.licence === CLUB).length;
    expect({
      'wdtk-356636--all-callsigns-plus-forbidden': clubs('wdtk-356636--all-callsigns-plus-forbidden'),
      '2022-05-30': clubs('2022-05-30'),
      // Released with no line of column names.
      '2025-04-08': clubs('2025-04-08'),
      '2025-11-11': clubs('2025-11-11'),
      '2026-12-24': clubs('2026-12-24'),
      'wdtk-596532--allocated-reserved-forbidden': clubs('wdtk-596532--allocated-reserved-forbidden'),
    }).toEqual({
      'wdtk-356636--all-callsigns-plus-forbidden': 1697,
      '2022-05-30': 0,
      '2025-04-08': 1904,
      '2025-11-11': 2222,
      '2026-12-24': 2319,
      'wdtk-596532--allocated-reserved-forbidden': 0,
    });
  }, 120_000);
});
