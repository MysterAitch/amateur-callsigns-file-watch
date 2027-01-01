import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { JSDOM } from 'jsdom';
import { loadReferenceData } from '../sources/ofcom-amateur/components.ts';
import { buildV1Series, SERIES_REGION_END, SERIES_REGION_START, type SeriesList } from './build-v1-series.ts';
import { countAllocated, type AllocatedList } from './allocated-over-time.ts';
import { lookupTables } from './build-callsign-shards.ts';
import { readOpenDataRows } from './published-list.ts';
import { seriesHref } from '../../site/v1/page-parts.js';

// The page of the callsign series. The list is made up, and what the page must
// say of it is written out here; the table of prefixes is the committed one.
//
// Test names follow Subject_Scenario_Outcome.

const PAGE = 'callsign-series.html';
const NEWEST = 'file-open-data-2026-11-02.html';

const times = (n: number, prefix: string, status: string) =>
  Array.from({ length: n }, (_, i) => ({ callsign: `${prefix}A${String.fromCharCode(65 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}`, status }));

function made(over: Partial<SeriesList> = {}): SeriesList {
  return {
    entry: '2026-11-02',
    date: '2026-11-02',
    leavesOut: null,
    leavesOutLetter: null,
    rows: [
      ...times(30, 'M7', 'Allocated'),
      ...times(2, 'M9', 'Allocated'),
      { callsign: 'M7BAA', status: 'Reserved' },
      { callsign: '20ABC', status: 'Reserved' },
      { callsign: '2E0ABD', status: 'Allocated' },
      { callsign: 'G2AB', status: 'Allocated' },
      { callsign: 'M2AAA', status: 'Reserved' },
      { callsign: 'G0AAA', status: 'Available' },
      { callsign: 'G0AAB', status: '' },
      { callsign: 'M/K1ABC', status: 'Reserved' },
      { callsign: 'EDUCATIONAL', status: 'Allocated' },
    ],
    ...over,
  };
}

const committedPage = (): string => fs.readFileSync(path.join('site', 'v1', PAGE), 'utf8');

function scaffold(page: string | null = committedPage(), files: string[] = [NEWEST]): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v1-series-'));
  if (page !== null) fs.writeFileSync(path.join(dir, PAGE), page);
  for (const file of files) fs.writeFileSync(path.join(dir, file), '');
  return dir;
}

const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
const served = (dir: string): Document => new JSDOM(fs.readFileSync(path.join(dir, PAGE), 'utf8')).window.document;
/** The list the page counts, as the last of the lists counted over time. */
const given = (list: SeriesList, before: AllocatedList[] = []) => ({ list, overTime: [...before, { date: list.date, lane: 'open-data', entry: list.entry, ...countAllocated(list.rows, list.entry) }] });
function build(list: SeriesList = made()): Document {
  const dir = scaffold();
  buildV1Series(dir, given(list));
  return served(dir);
}

const counted = (date: string, entry: string, counts: Record<string, number>, inNoSeries = 0): AllocatedList => ({ date, lane: 'foi', entry, counts: new Map(Object.entries(counts)), inNoSeries });
const headings = (doc: Document): string[] => [...doc.querySelectorAll('.series-list h2')].map((h) => norm(h.textContent));
const overTimeOf = (doc: Document): string[][] => [...doc.querySelectorAll('.over-time tbody tr')].map((r) => [...r.children].map((c) => norm(c.textContent)));

const rowOf = (doc: Document, id: string): string[] => [...(doc.getElementById(id)?.closest('tr')?.children ?? [])].map((c) => norm(c.textContent));

const formsOf = (doc: Document): string[][] => [...doc.querySelectorAll('.form-list:not(.visitor-list) tbody tr')].map((r) => [...r.children].map((c) => norm(c.textContent)));

const countriesOf = (doc: Document): string[][] => [...doc.querySelectorAll('.visitor-list tbody tr')].map((r) => [...r.children].map((c) => norm(c.textContent)));

describe('build-v1-series - the page of callsign series', { tags: ['unit'] }, () => {
  it('SeriesPage_FromAListWithAKnownAnswer_CountsEachSeriesByStatusUnderItsLevel', () => {
    const doc = build();
    expect(rowOf(doc, 'series-M7')).toEqual(['M7 Opened in October 2018', '30', '1', '16,079']);
    expect(rowOf(doc, 'series-M9')).toEqual(['M9 Opened in October 2025', '2', '0', '16,108']);
    // With and without a regional letter, a callsign is in the one series. One
    // nobody can now be given has no count of what is left.
    expect(rowOf(doc, 'series-20')).toEqual(['2#0 Formerly issued', '1', '1', '–']);
    expect(rowOf(doc, 'series-G2')).toEqual(['G2 Formerly issued', '1', '0', '–']);
    expect(rowOf(doc, 'series-M2')).toEqual(['M2', '0', '1', '–']);
    // A series in our table and not in the list still has its row: of 17,576
    // endings, 1,466 are withheld.
    expect(rowOf(doc, 'series-G3')).toEqual(['G3', '0', '0', '16,110']);
    expect(headings(doc)).toEqual(['Foundation', 'Intermediate', 'Full', 'Not in Ofcom’s guidance', 'Allocated in each list']);
    const under = (heading: string): string[] => [...([...doc.querySelectorAll('.series-list')].find((s) => norm(s.querySelector('h2')?.textContent) === heading)?.querySelectorAll('[id^="series-"]') ?? [])].map((e) => norm(e.textContent));
    expect(under('Foundation')).toEqual(['M3', 'M6', 'M7']);
    // The ones no longer issued come last.
    expect(under('Intermediate')).toEqual(['M8', 'M9', '2#0', '2#1']);
    expect(under('Full')).toEqual(['G0', 'G1', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'M0', 'M1', 'M5', 'G2']);
    expect(under('Not in Ofcom’s guidance')).toEqual(['M2']);
  });

  it('SeriesPage_ForEverySeriesTheLookUpCanLinkTo_HasARowAtThatAddress', () => {
    // The look-up writes these links in the browser, from its own copy of the
    // table, where the check of the built site's links cannot see them.
    const doc = build();
    const series = Object.keys(lookupTables(loadReferenceData()).prefixSeries);
    expect(series.length).toBeGreaterThan(15);
    for (const key of series) {
      const [page, id] = seriesHref(key).split('#');
      expect(page).toBe(PAGE);
      expect(rowOf(doc, decodeURIComponent(id)).length, key).toBeGreaterThan(0);
    }
  });

  it('SeriesPage_WhereEntriesHaveNoPlaceInTheTables_SaysHowManyAndWhy', () => {
    const doc = build();
    expect(norm(doc.querySelector('.files-count')?.textContent)).toBe('20 series, counted in Ofcom’s list of 2 November 2026.');
    expect(doc.querySelector('.files-count a')?.getAttribute('href')).toBe(NEWEST);
    expect(norm(doc.querySelector('.files-side')?.textContent)).toContain('Not counted: 2 more entries in these series, shown as available or with no status, 1 visitor’s callsign (M/…), and 1 entry that we cannot read as a callsign.');
  });

  it('SeriesPage_ForWhatIsNotTaken_CountsEachEndingOnceAndOnlyThoseThatNothingRulesOut', () => {
    const doc = build(made({ rows: [
      // Taken once, however often and however it is written.
      { callsign: 'M7AAB', status: 'Allocated' },
      { callsign: 'M7AAB', status: 'Reserved' },
      { callsign: 'MM7AAB', status: 'Allocated' },
      // No status is not a sign that anybody can have it.
      { callsign: 'M7AAC', status: '' },
      // Not taken, by the list's own word.
      { callsign: 'M7AAD', status: 'Available' },
      // Withheld already, so not taken away twice.
      { callsign: 'M7SOS', status: 'Allocated' },
      // Not one of the three-letter endings.
      { callsign: 'M7AA', status: 'Allocated' },
    ] }));
    expect(rowOf(doc, 'series-M7')[3]).toBe('16,108');
    expect(norm(doc.querySelector('.files-side')?.textContent)).toContain('Our own sum, not Ofcom’s: the three-letter endings that are not in the list, or are there as available, and that Ofcom does not withhold.');
    expect([...doc.querySelectorAll('.files-side a')].map((a) => a.getAttribute('href'))).toEqual(expect.arrayContaining(['withheld-suffixes.html', 'glossary.html#def-status-available']));
  });

  it('SeriesPage_ForAnM8OrM9KeptForWhoeverHoldsTheMatching2Series_CountsItAsTaken', () => {
    const doc = build(made({ rows: [
      // Held, so M8AAB is kept for its holder, and M9AAC for the other.
      { callsign: '2E0AAB', status: 'Allocated' },
      { callsign: '21AAC', status: 'Allocated' },
      // Already changed to the matching one: taken once.
      { callsign: 'M8AAB', status: 'Allocated' },
      // Nobody holds these.
      { callsign: '20AAD', status: 'Reserved' },
      { callsign: '20AAE', status: 'Available' },
    ] }));
    expect(rowOf(doc, 'series-M8')[3]).toBe('16,109');
    expect(rowOf(doc, 'series-M9')[3]).toBe('16,109');
    expect(rowOf(doc, 'series-M7')[3]).toBe('16,110');
    expect([...doc.querySelectorAll('.files-side a')].map((a) => a.getAttribute('href'))).toContain('https://www.ofcom.org.uk/spectrum/radio-equipment/licensing-updates');
  });

  it('SeriesPage_ForEachLevel_EndsWithTheSumOfItsSeries', () => {
    const doc = build();
    const total = (level: string): string[] => [...([...doc.querySelectorAll('.series-list')].find((s) => norm(s.querySelector('h2')?.textContent) === level)?.querySelector('tbody tr:last-child')?.children ?? [])].map((c) => norm(c.textContent));
    // M3 and M6 have all 16,110 left, and M7 has 31 fewer.
    expect(total('Foundation')).toEqual(['All Foundation', '30', '1', '48,299']);
    // Of M8 and M9 alone: nobody can now be given a 2#0 or a 2#1.
    expect(total('Intermediate')).toEqual(['All Intermediate', '3', '1', '32,217']);
    // Of one series there is nothing to add up.
    expect(total('Not in Ofcom’s guidance')[0]).toBe('M2');
  });

  it('SeriesPage_ForEachLevelWhereNothingCanBeCountedAsNotTaken_StillAddsUpTheRest', () => {
    const doc = build(made({ leavesOut: 'some callsigns' }));
    expect([...doc.querySelectorAll('.series-list tbody tr:last-child')].map((r) => [...r.children].map((c) => norm(c.textContent)))[0]).toEqual(['All Foundation', '30', '1']);
  });

  it('SeriesPage_WhenTheListLeavesOutCallsignsWithOneLetter_CountsNoEndingWithThatLetter', () => {
    const doc = build(made({ leavesOut: 'callsigns with a Z in them', leavesOutLetter: 'Z', rows: [{ callsign: 'M7AAB', status: 'Allocated' }, { callsign: 'M7AAZ', status: 'Allocated' }] }));
    // 15,625 endings have no Z, and 737 of those are withheld.
    expect(rowOf(doc, 'series-M7')[3]).toBe('14,887');
    expect(norm(doc.querySelector('.files-side')?.textContent)).toContain('the three-letter endings with no Z that are not in the list');
  });

  it('SeriesPage_WhenTheListLeavesOutCallsignsWithNothingInCommon_GivesNoCountOfWhatIsNotTaken', () => {
    // The count would be too high by a number nobody knows.
    const doc = build(made({ leavesOut: 'some callsigns' }));
    expect(rowOf(doc, 'series-M7')).toEqual(['M7 Opened in October 2018', '30', '1']);
    expect(norm(doc.body.textContent)).not.toContain('Not taken');
  });

  it('SeriesPage_FromAListWithEveryFormOfCallsign_CountsEachFormOnce', () => {
    const rows = [
      // A small letter or a stray space does not make another form.
      'M7AAA', 'm7aab', 'M7AAC ', '20AAA',
      'G2AA', '20AA',
      'MM7AAD', '2E0AAA', 'GM0AA',
      'GX0AAA', 'MS0AB',
      'GB1AAA', 'GB100AA',
      'M/K1ABC', 'MM/K1ABC', 'M/TEST',
      'G0A',
      // No table has Q as a regional letter.
      'MQ0AAA',
      'EDUCATIONAL', '', '2#0AAA',
    ].map((callsign) => ({ callsign, status: 'Reserved' }));
    const doc = build(made({ rows }));
    expect(formsOf(doc)).toEqual([
      ['Three letters at the end As in M7TEE', '4'],
      ['Two letters at the end One fewer than most', '2'],
      ['With a regional letter As in MM7TEE, which is M7TEE in Scotland', '3'],
      ['With a club’s regional letter C, H, N, P, S, T, or X, for a club with a Full licence. The lists nearly always leave it out', '2'],
      ['Special event Starts with GB', '2'],
      ['Visitor Starts with M/, or with M, a regional letter, and /', '3'],
      ['Anything else that we can read', '2'],
      ['Not readable as a callsign', '3'],
    ]);
    expect(formsOf(doc).reduce((n, [, count]) => n + Number(count), 0)).toBe(rows.length);
  });

  it('SeriesPage_WhenAListHasNoneOfAForm_SaysNoneAndLeavesOutTheLeftovers', () => {
    const forms = formsOf(build(made({ rows: times(3, 'M7', 'Allocated') })));
    expect(forms.map(([, count]) => count)).toEqual(['3', '0', '0', '0', '0', '0']);
    expect(forms.map(([name]) => name).join(' ')).not.toContain('Anything else');
  });

  it('SeriesPage_FromAListWithVisitorsCallsigns_CountsThemByTheCountryTheyStartLike', () => {
    const rows = [
      // K, and any that starts KA to KZ, are the United States'.
      ['M/K1ABC', 'Allocated'], ['MM/KC1ABC', 'Reserved'], ['M/#W1ABC', 'Reserved'],
      ['M/F1ABC', 'Reserved'], ['m/f1abd ', 'Allocated'], ['M/JA1ABC', 'Reserved'],
      // 3DA is one country's and 3DZ another's, so 3D is nobody's alone.
      ['M/3D2ABC', 'Reserved'],
      // Neither is a callsign after the slash, though the second starts like one.
      ['M/1234', 'Reserved'], ['M/EI-1-AB', 'Reserved'],
      ['M7TEE', 'Allocated'],
    ].map(([callsign, status]) => ({ callsign, status }));
    const doc = build(made({ rows }));
    expect(countriesOf(doc)).toEqual([
      ['United States of America', '3'],
      ['France', '2'],
      ['Japan', '1'],
      ['No one country Not readable as a callsign, or its start is not one country’s alone', '3'],
    ]);
    expect(formsOf(doc).find(([name]) => name.startsWith('Visitor'))?.[1]).toBe('9');
    expect(norm(doc.querySelector('.files-side')?.textContent)).toContain('The list does not say where anybody lives.');
  });

  it('SeriesPage_WhenVisitorsAreFromManyCountries_FoldsAwayAllButTen', () => {
    const doc = build(made({ rows: ['K', 'F', 'JA', 'I', 'EA', 'EI', 'SP', 'OK', 'VK', 'PY', 'OZ', 'LA'].map((prefix) => ({ callsign: `M/${prefix}1ABC`, status: 'Reserved' })) }));
    expect(countriesOf(doc)).toHaveLength(12);
    expect(doc.querySelectorAll('.visitor-list details tbody tr')).toHaveLength(2);
    expect(norm(doc.querySelector('.visitor-list summary')?.textContent)).toBe('and 2 more');
  });

  it('SeriesPage_WhenAListHasNoVisitorsCallsigns_SaysNothingOfCountries', () => {
    const doc = build(made({ rows: times(3, 'M7', 'Allocated') }));
    expect(doc.querySelector('.visitor-list')).toBeNull();
    expect(norm(doc.body.textContent)).not.toContain('countr');
  });

  it('SeriesPage_WhenEveryCallsignIsInASeriesTheTableHas_HasNoGroupOfOthers', () => {
    const doc = build(made({ rows: times(3, 'M7', 'Allocated') }));
    expect(headings(doc)).toEqual(['Foundation', 'Intermediate', 'Full', 'Allocated in each list']);
    expect(norm(doc.querySelector('.files-count')?.textContent)).toContain('19 series');
    expect(norm(doc.querySelector('.files-side')?.textContent)).not.toContain('Not counted');
  });

  it('SeriesPage_WhenTheListIsKnownToLeaveCallsignsOut_SaysWhichAndThatCountsAreTooLow', () => {
    const what = 'callsigns with a Z in them, except Allocated ones';
    expect(norm(build(made({ leavesOut: what })).querySelector('.files-side')?.textContent)).toContain(`This list leaves out ${what}, so some counts here are too low.`);
    expect(norm(build().querySelector('.files-side')?.textContent)).not.toContain('too low');
  });

  it('SeriesPage_WhenBuilt_LinksToOfcomsGuidanceAndSitsUnderAnatomy', () => {
    const doc = build();
    expect([...doc.querySelectorAll('.crumbs a')].map((a) => a.getAttribute('href'))).toEqual(['index.html', 'anatomy.html']);
    const guidance = [...doc.querySelectorAll('.files-side a')].find((a) => norm(a.textContent) === 'Ofcom’s guidance');
    expect(guidance?.getAttribute('href')).toMatch(/^https:\/\/www\.ofcom\.org\.uk\/.*amateur_radio_licence_guidance_for_licensees\.pdf$/);
  });

  it('SeriesPage_WhenSomethingIsMissing_IsRefused', () => {
    expect(() => buildV1Series(scaffold(), given(made({ rows: [] })))).toThrow(/no callsign/);
    expect(() => buildV1Series(scaffold(null), given(made()))).toThrow(/callsign-series\.html not found/);
    expect(() => buildV1Series(scaffold('<main></main>'), given(made()))).toThrow();
    // The page names the list it counts, so the list's own page must be there.
    expect(() => buildV1Series(scaffold(committedPage(), []), given(made()))).toThrow(/file-open-data-2026-11-02\.html/);
    // A status nobody has described would otherwise go uncounted and unsaid.
    const suspended = made({ rows: [...times(3, 'M7', 'Allocated'), { callsign: 'M7ZZZ', status: 'Suspended' }] });
    expect(() => buildV1Series(scaffold(), { ...given(made()), list: suspended })).toThrow(/Suspended/);
  });

  it('SeriesPage_FromListsHeldOverTheYears_GivesWhatWasAllocatedAtEachLevelNewestListFirst', () => {
    const dir = scaffold(committedPage(), [NEWEST, 'file-foi-early.html', 'file-foi-month.html']);
    buildV1Series(dir, given(made(), [
      counted('2016-09-20', 'early', { M3: 1000, M6: 200, 20: 30, G0: 5000, M0: 1, M2: 9 }),
      counted('2024-01', 'month', { M7: 1201, 21: 4 }),
    ]));
    const doc = served(dir);
    expect([...doc.querySelectorAll('.over-time thead th')].map((h) => norm(h.textContent))).toEqual(['List', 'Foundation', 'Intermediate', 'Full']);
    expect(overTimeOf(doc)).toEqual([
      // The same figures as the totals of the tables above.
      ['2 November 2026', '30', '3', '1'],
      ['January 2024', '1,201', '4', '0'],
      // M2 is at no level that we know of, so it is in no column.
      ['20 September 2016', '1,200', '30', '5,001'],
    ]);
    expect([...doc.querySelectorAll('.over-time tbody a')].map((a) => a.getAttribute('href'))).toEqual([NEWEST, 'file-foi-month.html', 'file-foi-early.html']);
  });

  it('SeriesPage_FromListsHeldOverTheYears_OffersEachSeriesInEachListAsOneFile', () => {
    const dir = scaffold(committedPage(), [NEWEST, 'file-foi-early.html']);
    buildV1Series(dir, given(made(), [counted('2016-09-20', 'early', { M3: 1000, M2: 9 })]));
    const doc = served(dir);
    const link = doc.querySelector('.over-time .file-get a');
    expect(norm(link?.textContent)).toMatch(/^Get each series in each of these lists \(CSV, .+\)$/);
    const lines = fs.readFileSync(path.join(dir, link?.getAttribute('href') ?? ''), 'utf8').trimEnd().split('\n');
    expect(lines[0]).toBe('list_date,release,series,level,allocated');
    expect(lines).toContain('2016-09-20,early,M3,Foundation,1000');
    expect(lines).toContain('2016-09-20,early,M2,,9');
    // A series with none in a list has a row that says so.
    expect(lines).toContain('2016-09-20,early,M7,Foundation,0');
    expect(lines).toContain('2026-11-02,2026-11-02,M7,Foundation,30');
    // 19 series in our table and one that is not, in each of two lists.
    expect(lines).toHaveLength(1 + 20 * 2);
  });

  it('SeriesPage_WhenAListHasTheSameCountsAsTheOneBefore_ShowsTheEarlierOnly', () => {
    const dir = scaffold(committedPage(), [NEWEST, 'file-foi-a.html', 'file-foi-b.html', 'file-foi-c.html', 'file-foi-d.html']);
    buildV1Series(dir, given(made(), [
      counted('2019-08-12', 'a', { M7: 10 }), counted('2019-09-12', 'b', { M7: 10 }),
      // The level has the same total, and the series do not.
      counted('2020-03-26', 'c', { M7: 9, M6: 1 }),
      // Back to an earlier figure is not a repeat of the one before.
      counted('2021-01-29', 'd', { M7: 10 }),
    ]));
    expect(overTimeOf(served(dir)).map(([list]) => list)).toEqual(['2 November 2026', '29 January 2021', '26 March 2020', '12 August 2019']);
  });

  it('SeriesPage_WhenTheSameListIsHeldWithADayAndWithoutOne_GivesTheDay', () => {
    const dir = scaffold(committedPage(), [NEWEST, 'file-foi-month.html', 'file-foi-day.html', 'file-foi-next.html']);
    buildV1Series(dir, given(made(), [counted('2016-09', 'month', { M6: 5 }), counted('2016-09-20', 'day', { M6: 5 }), counted('2016-10-01', 'next', { M6: 5 })]));
    const doc = served(dir);
    expect(overTimeOf(doc).map(([list]) => list)).toEqual(['2 November 2026', '20 September 2016']);
    expect([...doc.querySelectorAll('.over-time tbody a')].map((a) => a.getAttribute('href'))).toEqual([NEWEST, 'file-foi-day.html']);
  });

  it('SeriesPage_BesideTheTables_HasOnlyWhatAReaderNeedsToReadTheFigures', () => {
    const notes = [...build().querySelectorAll('.files-side section')].map((s) => norm(s.querySelector('h2')?.textContent));
    expect(notes).toEqual(['What a series is', 'Reading the counts', 'Not taken', 'Reading the countries', 'Comparing the lists']);
  });

  it('SeriesPage_WhenTheNewestListRepeatsACallsign_CountsItTwiceAboveAndOnceBesideTheOlderLists', () => {
    const doc = build(made({ rows: [{ callsign: 'M7TEE', status: 'Allocated' }, { callsign: 'MM7TEE', status: 'Allocated' }, { callsign: 'M7TQQ', status: 'Allocated' }] }));
    expect(rowOf(doc, 'series-M7')[1]).toBe('3');
    expect(overTimeOf(doc)).toEqual([['2 November 2026', '2', '0', '0']]);
    const side = norm(doc.querySelector('.files-side')?.textContent);
    expect(side).toContain('A callsign with two entries counts twice.');
    expect(side).toContain('Each allocated callsign is counted once');
  });

  it('SeriesPage_WithManyLists_FoldsTheOlderOnesAway', () => {
    const lists = Array.from({ length: 14 }, (_, i) => counted(`20${10 + i}-01-02`, `y${i}`, { M7: i + 1 }));
    const dir = scaffold(committedPage(), [NEWEST, ...lists.map(({ entry }) => `file-foi-${entry}.html`)]);
    buildV1Series(dir, given(made(), lists));
    const doc = served(dir);
    expect(overTimeOf(doc)).toHaveLength(15);
    expect(norm(doc.querySelector('.over-time details summary')?.textContent)).toBe('and 5 more');
    expect(doc.querySelectorAll('.over-time details tbody tr')).toHaveLength(5);
    expect(doc.querySelector('.over-time details')?.hasAttribute('open')).toBe(false);
  });

  it('SeriesPage_WhenTheTwoCountsOfOneListDisagree_IsRefused', () => {
    // The same list is counted twice, for the tables by level and for the one
    // over time. A reader must not meet two answers on one page.
    const input = given(made());
    input.overTime[0].counts.set('M7', 29);
    expect(() => buildV1Series(scaffold(), input)).toThrow(/30 callsigns allocated in M7 by one count and 29/);
    // Left out of the lists over time, with nothing to say why.
    expect(() => buildV1Series(scaffold(), { list: made(), overTime: [] })).toThrow(/2026-11-02/);
    // A list that lacks some is left out on purpose.
    expect(() => buildV1Series(scaffold(), { list: made({ leavesOut: 'some callsigns' }), overTime: [] })).not.toThrow();
  });

  it('SeriesPage_WhenAListCountedHasNoPageOfItsOwn_IsRefused', () => {
    expect(() => buildV1Series(scaffold(), given(made(), [counted('2016-09-20', 'early', { M3: 1 })]))).toThrow(/file-foi-early\.html/);
  });

  it('SeriesPage_AsCommitted_HoldsAPlaceForTheTableAndNoFigures', () => {
    const page = committedPage();
    expect(page).toContain(SERIES_REGION_START);
    expect(page).toContain(SERIES_REGION_END);
    expect(page).toContain('This page is filled in when the site is built.');
  });
});

describe('build-v1-series - a list in the archive', { tags: ['data-validity'] }, () => {
  it('SeriesPage_FromTheListOfDecember2026_CountsWhatThatListHolds', () => {
    // Counted apart from the page, on 29 December 2026.
    const rows = readOpenDataRows('2026-12-24');
    expect(rows).toHaveLength(159654);
    const doc = build(made({ rows, leavesOut: 'callsigns with a Z in them, except Allocated ones', leavesOutLetter: 'Z' }));
    expect(rowOf(doc, 'series-M9').slice(1)).toEqual(['1,106', '0', '12,382']);
    expect(rowOf(doc, 'series-M8')[3]).toBe('5,086');
    expect(rowOf(doc, 'series-G3').slice(1)).toEqual(['4,605', '4,319', '6,707']);
    expect(rowOf(doc, 'series-M2').slice(1)).toEqual(['0', '1', '–']);
    // Counted apart from the page, on 30 December 2026.
    expect(rowOf(doc, 'series-M3')[3]).toBe('6');
    expect(rowOf(doc, 'series-M7')[3]).toBe('1,266');
    // 6, 1,340, and 1,266.
    expect(norm(doc.querySelector('.series-list tbody tr:last-child')?.lastElementChild?.textContent)).toBe('2,612');
    expect(loadReferenceData().prefixSeries.size).toBe(19);
    // Counted apart from the page, on 30 December 2026, from the shape of each
    // callsign.
    expect(formsOf(doc).map(([, count]) => count)).toEqual(['159,033', '476', '22', '0', '0', '101', '22']);
    // Counted apart from the page, on 30 December 2026, from the table of series.
    const countries = countriesOf(doc);
    expect(countries.slice(0, 7)).toEqual([
      ['United States of America', '28'],
      ['United Kingdom of Great Britain and Northern Ireland', '12'],
      ['Australia', '11'],
      ['Japan', '11'],
      ['Brazil (Federative Republic of)', '4'],
      ['Poland (Republic of)', '4'],
      ['Thailand', '3'],
    ]);
    expect(countries.at(-1)?.[1]).toBe('7');
    expect(countries).toHaveLength(26);
    expect(countries.reduce((n, [, count]) => n + Number(count), 0)).toBe(101);
  });

  const list = (lane: string, entry: string, rows: number, over: Record<string, unknown> = {}) => ({ lane, entry, vintage: entry, title: entry, classes: ['register-snapshot'], rows, ...over });
  function siteHolding(datasets: Record<string, unknown>[], files: string[]): string {
    const dir = scaffold(committedPage(), files);
    fs.mkdirSync(path.join(dir, 'callsign', 'data'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'callsign', 'data', 'datasets.json'), JSON.stringify({ datasets }));
    return dir;
  }

  it('SeriesPage_ForASiteWithSeveralLists_CountsTheNewestWholeOneThatOfcomPublished', () => {
    // A list released on request is newer, and so is a published part list.
    const dir = siteHolding([
      list('open-data', '2026-09-22', 163342),
      list('open-data', '2026-12-24', 159654, { coverageNote: 'leaves some out' }),
      list('open-data', '2025-06-08', 900, { vintage: '2027-01-10', intendedComplete: false }),
      list('foi', 'ofcom-2025-09-11--callsigns--all-callsigns', 170000, { vintage: '2027-02-01', file: 'normalised--sheet-1-amateur-callsgn-11092025.csv' }),
    ], ['file-open-data-2026-12-24.html', 'file-open-data-2026-09-22.html', 'file-foi-ofcom-2025-09-11--callsigns--all-callsigns.html']);
    buildV1Series(dir);
    const doc = served(dir);
    // Every whole list is counted over time, whoever released it. These figures
    // were counted apart from the page, on 30 December 2026.
    expect(overTimeOf(doc)).toEqual([
      ['1 February 2027', '35,481', '13,644', '56,407'],
      ['24 December 2026', '35,683', '13,455', '56,740'],
      ['22 September 2026', '35,246', '13,431', '56,628'],
    ]);
    expect(norm(doc.querySelector('.files-count')?.textContent)).toBe('20 series, counted in Ofcom’s list of 24 December 2026.');
    // What it leaves out was noted with no words for a reader.
    expect(norm(doc.querySelector('.files-side')?.textContent)).toContain('This list leaves out some callsigns, so some counts here are too low.');
  });

  it('SeriesPage_ForASiteWhoseListLeavesOutCallsignsWithOneLetter_TakesTheLetterFromTheListsOwnRecord', () => {
    const dir = siteHolding([
      list('open-data', '2026-09-22', 163342),
      list('open-data', '2026-12-24', 159654, { coverageNote: 'no reserved Z', leavesOut: { what: 'callsigns with a Z in them, except Allocated ones', letter: 'Z' } }),
    ], ['file-open-data-2026-12-24.html', 'file-open-data-2026-09-22.html']);
    buildV1Series(dir);
    expect(rowOf(served(dir), 'series-M3')[3]).toBe('6');
  });

  it('SeriesPage_ForASiteWithNoWholePublishedList_IsRefused', () => {
    expect(() => buildV1Series(siteHolding([list('foi', '2027-02-01', 170000)], []))).toThrow(/no whole list/);
  });
});
