// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

// A release's page reached from a callsign's page says what the release
// records for that callsign. Driven end to end: the real file.html, the real
// static content, and the real shared modules, over stubbed data files with
// answers decided here.

import { initFilePage } from './file.js';
import { renderStatic } from './file-sections.js';
import { ENTRY_CALLSIGN_MAX, entriesFor, renderEntry } from './file-entry.js';
import { QUERY_DISPLAY_MAX } from './callsign-sections.js';
import { V1_COPY } from './copy.js';
import * as sharedCallsign from '../callsign.js';
import * as sharedEvents from '../callsign-events.js';
import * as sharedLedger from '../ledger-query.js';

const loadShared = () => Promise.resolve({ sharedCallsign, sharedEvents, sharedLedger });

const PAGE = fs.readFileSync(path.join('site', 'v1', 'file.html'), 'utf8');

function ds(lane: string, entry: string, title: string, more: Record<string, unknown> = {}) {
  return { key: `${lane}-${entry}-${title}`, lane, entry, file: null, vintage: '2026-06-23', title, classes: ['register-snapshot'], href: '#', rows: 1000, unkeyable: 0, intendedComplete: true, scopeNotes: '', coverageNote: '', ...more };
}

// Six files in four releases. A callsign's history has one character for
// each file, in this order.
//   0  a published list, whole
//   1  a release on request, first of its two files
//   2  the same release, second file
//   3  a published list, published as a part
//   4  a second release on request, first of two sheets under one title
//   5  the same release, second sheet
const DATA: Record<string, unknown> = {
  'callsign/data/datasets.json': {
    schemaVersion: 1,
    legend: { statuses: { O: 'Allocated', L: 'Live', A: 'Available' }, markers: {} },
    shards: ['M7T'],
    datasets: [
      ds('open-data', 'e0', 'Ofcom open data, 2026-06-23'),
      ds('foi', 'r1', 'Sheet of issued callsigns'),
      ds('foi', 'r1', 'Sheet of available callsigns'),
      ds('open-data', 'e3', 'Ofcom open data, 2025-05-27', { intendedComplete: false }),
      // As the real list has it: the sheets of one release share the
      // release's title, and are told apart only by their file names.
      ds('foi', 'r2', 'Unallocated callsigns request', { file: 'normalised--sheet-1-foundation.csv' }),
      ds('foi', 'r2', 'Unallocated callsigns request', { file: 'normalised--sheet-2-intermediate.csv' }),
    ],
  },
  'callsign/data/M7T.json': {
    callsigns: {
      M7TEE: { h: 'OL...A' },
      // In the list published as a part, and in no other file.
      M7TAB: { h: '...O..' },
      // The first file has a date where this callsign should be.
      M7TAP: { h: 'OL....', i: [[0, '20-Apr']] },
      // One character short of the six files held.
      M7TXX: { h: 'OL...' },
      // The list published as a part has each of these only with a regional
      // letter: the first with no status, the second with one.
      M7TQQQ: { h: 'OL....', o: { MW7TQQQ: [3] } },
      M7TQQZ: { h: 'O.....', o: { MW7TQQZ: [3] } },
    },
  },
  'callsign/data/irregular.json': {
    callsigns: {
      'M/9A2PIZ': { h: '?.....' },
      MW7TQQQ: { h: '...?..', o: { M7TQQQ: [0, 1] } },
      MW7TQQZ: { h: '...L..', o: { M7TQQZ: [0] } },
    },
  },
  // The dates the files give, which are kept by release and not by file. Two
  // releases have any: the whole list (e0) and the first release on request
  // (r1). Its shards are its own: M7, where the callsigns above are in M7T.
  'callsign/data/events/meta.json': {
    schemaVersion: 1,
    shards: ['M7'],
    episodes: [],
    rules: [],
    caveats: [],
    datasets: [
      { lane: 'foi', key: 'r1', vintage: '2026-06-23', title: 'R1', href: '#' },
      { lane: 'opendata', key: 'e0', vintage: '2026-06-23', title: 'E0', href: '#' },
    ],
    kinds: [
      { id: 'record-last-modified', label: 'a label for the older pages', contribution: 'system-presence' },
      { id: 'licence-version-original-start', label: 'a label for the older pages', contribution: 'licence-start' },
      { id: 'licence-original-start', label: 'a label for the older pages', contribution: 'licence-start' },
      { id: 'licence-version-issued', label: 'a label for the older pages', contribution: 'stated-only' },
      { id: 'licence-cancelled', label: 'a label for the older pages', contribution: 'licence-end' },
    ],
  },
  'callsign/data/events/M7.json': {
    callsigns: {
      M7TEE: {
        e: [
          // Both releases give the first day; each of the rest is one release's.
          [1, '2018-10-18', [[0, 1], [1, 1]]],
          [4, '2020-02-03', [[0, 1]]],
          [0, '2022-10-26', [[1, 1]]],
          [3, '2024-06-18', [[1, 1]]],
        ],
        f: [],
      },
      // Given by the other release only.
      M7TAP: { e: [[2, '2019-01-02', [[0, 1]]]], f: [] },
    },
  },
};

let failing: string[] = [];
let requested: string[] = [];

function stubFetch(): void {
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    const pathname = new URL(url).pathname;
    requested.push(pathname);
    const key = Object.keys(DATA).find((k) => pathname.endsWith(`/${k}`));
    if (key === undefined || failing.some((f) => pathname.endsWith(f))) return Promise.resolve(new Response('not found', { status: 404 }));
    return Promise.resolve(new Response(JSON.stringify(DATA[key]), { status: 200, headers: { 'content-type': 'application/json' } }));
  }));
}

/** The release the page under test is of: one with a release either side. */
const served = (): HTMLElement => renderStatic({ kind: 'published', heading: '23 June 2026', date: '2026-06-23', records: 1000, latest: false, note: null, datasets: [null], originals: [], elsewhere: [], letterNote: null, previous: { page: 'file-open-data-e3.html', label: '2025-05-27' }, next: { page: 'file-open-data-e9.html', label: '2026-09-22' } });

/** The page of one release as it is served, at the given address. */
async function openPage(address: string): Promise<HTMLElement> {
  const doc = new DOMParser().parseFromString(PAGE, 'text/html');
  document.head.innerHTML = doc.head.innerHTML;
  document.body.innerHTML = doc.body.innerHTML;
  const wrap = document.querySelector('main .wrap');
  if (wrap === null) throw new Error('file.html has no main .wrap');
  wrap.replaceChildren(served());
  window.history.replaceState(null, '', address);
  await initFilePage(loadShared);
  const main = document.querySelector('main');
  if (main === null) throw new Error('file.html has no main');
  return main;
}

/** Where the page's Previous and Next lead, in that order. */
const steps = (main: Element): (string | null)[] => [...main.querySelectorAll('.file-step a')].map((a) => a.getAttribute('href'));
const PLAIN_STEPS = ['file-open-data-e3.html', 'file-open-data-e9.html'];

const text = (root: Element, selector: string): string | undefined => root.querySelector(selector)?.textContent;
const texts = (root: Element, selector: string): string[] => [...root.querySelectorAll(selector)].map((n) => n.textContent);

describe('the callsign a release page was reached from', { tags: ['ui'] }, () => {
  beforeEach(() => {
    failing = [];
    requested = [];
    stubFetch();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('FilePage_WhenReachedFromACallsignTheFileLists_SaysWhatTheFileRecordsForIt', async () => {
    const main = await openPage('/file-open-data-e0.html?c=M7TEE');
    expect(text(main, '.file-entry h2')).toBe('What this release records for M7TEE');
    expect(text(main, '.file-entry-says')).toBe('Allocated.');
    // It is this site's reading, and says so.
    expect(text(main, '.file-entry-reading')).toBe('This is how this site reads the release. It is not a line copied from a file.');
    // And the way back to everything held for the callsign.
    expect(main.querySelector('.file-entry-back a')?.getAttribute('href')).toBe('callsign.html?c=M7TEE');
    expect(text(main, '.file-entry-back a')).toBe('Everything held for M7TEE');
    expect(text(main, '.file-entry-back a .cs')).toBe('M7TEE');
    // It sits under the page's summary, above the files to get.
    expect(main.querySelector('.file-summary + .file-entry')).not.toBeNull();
  });

  it('FilePage_WhereTheFileGivesADateInTheCallsignsPlace_SaysSoAndOnlyForThatFile', async () => {
    const main = await openPage('/file-open-data-e0.html?c=M7TAP');
    expect(text(main, '.file-entry-says')).toBe('Allocated. We read a date in its place, “20-Apr”, and take it as this callsign.');
    expect(texts(await openPage('/file-foi-r1.html?c=M7TAP'), '.file-entry-files li')[0]).toBe('Sheet of issued callsigns: Live.');
  });

  it('FilePage_WhenTheReleaseHasSeveralFiles_SaysWhatEachRecords', async () => {
    const main = await openPage('/file-foi-r1.html?c=M7TEE');
    expect(main.querySelector('.file-entry-says')).toBeNull();
    expect(texts(main, '.file-entry-files li')).toEqual([
      'Sheet of issued callsigns: Live.',
      'Sheet of available callsigns: Not listed.',
    ]);
  });

  it('FilePage_WhenTheFilesOfAReleaseShareItsTitle_NamesEachByItsSheet', async () => {
    const main = await openPage('/file-foi-r2.html?c=M7TEE');
    expect(texts(main, '.file-entry-files li')).toEqual([
      'Sheet 1 (Foundation): Not listed.',
      'Sheet 2 (Intermediate): Available.',
    ]);
  });

  it('FilePage_WhenTheFilesOfAReleaseShareItsTitle_NamesThemSoThatNoTwoAreAlike', () => {
    const names = (...files: string[]) => entriesFor('file-foi-r.html', files.map((file) => ds('foi', 'r', 'One title', { file })), null)?.map((entry) => entry.title);
    // A long file name whose sheet has none of its own.
    expect(names('normalised--foi-19-breakdown-by-age-sheet-1.csv', 'normalised--foi-19-breakdown-by-age-sheet-2.csv')).toEqual(['Sheet 1', 'Sheet 2']);
    expect(names('normalised--sheet-1-amateur-full.csv', 'normalised--sheet-10-notes.csv')).toEqual(['Sheet 1 (Amateur full)', 'Sheet 10 (Notes)']);
    // Two workbooks, each with a first sheet; and a file that is no sheet.
    expect(names('normalised--north-sheet-1.csv', 'normalised--south-sheet-1.csv')).toEqual(['north sheet 1', 'south sheet 1']);
    expect(names('normalised--sheet-1-foundation.csv', 'normalised--annex.csv')).toEqual(['sheet 1 foundation', 'annex']);
  });

  it('FilePage_WhereTheReleaseGivesDatesForTheCallsign_ListsItsOwnAndNoOtherReleases', async () => {
    // Licensing dates first, then the one Ofcom has not explained, then the
    // record's own.
    const main = await openPage('/file-open-data-e0.html?c=M7TEE');
    expect(text(main, '.file-entry-says')).toBe('Allocated.');
    expect(text(main, '.file-entry-dates-label')).toBe('Dates this release gives:');
    expect(texts(main, '.file-entry-dates li')).toEqual([
      'Original start date: 18 October 2018',
      'Issued date for the licence version, as Ofcom’s list gives it: 18 June 2024',
      'Register record last changed: 26 October 2022',
    ]);
  });

  it('FilePage_WhereAReleaseOfSeveralFilesGivesDates_ListsThemOnceForTheRelease', async () => {
    // Which of its files gives a date is not known, so none is named.
    const main = await openPage('/file-foi-r1.html?c=M7TEE');
    expect(texts(main, '.file-entry-files li')).toHaveLength(2);
    expect(texts(main, '.file-entry-dates li')).toEqual(['Original start date: 18 October 2018', 'Licence cancelled: 3 February 2020']);
  });

  it('FilePage_ForAStartDate_DoesNotSayOfWhatBecauseTheFileMayNot', async () => {
    // Two lists of 2021 head the column "Original Start Date" and no more.
    // The callsign's own page says which reading we make of it.
    const main = await openPage('/file-foi-r1.html?c=M7TAP');
    expect(texts(main, '.file-entry-dates li')).toEqual(['Original start date: 2 January 2019']);
  });

  it('FilePage_WhenReachedWithARegionalForm_GivesTheDatesOfTheCallsignHeld', async () => {
    const main = await openPage('/file-foi-r1.html?c=MW7TEE');
    expect(texts(main, '.file-entry-dates li')).toEqual(['Original start date: 18 October 2018', 'Licence cancelled: 3 February 2020']);
  });

  it('FilePage_WhenAReleaseWithDatesListsTheCallsignWithoutOne_SaysNothingOfDates', async () => {
    // M7TAP's row in e0 has a spreadsheet's date in the callsign's place, so
    // "it gives none" is more than we know.
    const main = await openPage('/file-open-data-e0.html?c=M7TAP');
    expect(text(main, '.file-entry-says')).toContain('Allocated.');
    expect(main.querySelector('.file-entry-dates, .file-entry-dates-label')).toBeNull();
  });

  it('FilePage_WhenTheReleaseHasNoDatesOrDoesNotListTheCallsign_DoesNotAskForThem', async () => {
    // r2 lists it and has no dates for anything; e3 does not list it; M7TZZ
    // is in no file.
    for (const address of ['/file-foi-r2.html?c=M7TEE', '/file-open-data-e3.html?c=M7TEE', '/file-open-data-e0.html?c=M7TZZ']) {
      requested = [];
      const main = await openPage(address);
      expect(main.querySelector('.file-entry h2'), address).toBeTruthy();
      expect(main.querySelector('.file-entry-dates, .file-entry-dates-label'), address).toBeNull();
      expect(requested.filter((asked) => asked.includes('/events/M')), address).toEqual([]);
    }
  });

  it('FilePage_WhenTheDatesCannotBeRead_StillGivesTheStatusAndSaysTheDatesWereNotChecked', async () => {
    const shard = DATA['callsign/data/events/M7.json'] as { callsigns: Record<string, unknown> };
    const whole = shard.callsigns.M7TEE;
    const table = DATA['callsign/data/events/meta.json'];
    const broken: [string, () => void][] = [
      ['the table of files', () => { failing = ['events/meta.json']; }],
      ['the table of files, in another shape', () => { DATA['callsign/data/events/meta.json'] = { datasets: null }; }],
      ['the dates', () => { DATA['callsign/data/events/meta.json'] = table; failing = ['events/M7.json']; }],
      // A date of a kind the table does not have: unreadable, not dateless.
      ['a kind', () => { shard.callsigns.M7TEE = { e: [[99, '2018-10-18', [[1, 1]]]], f: [] }; }],
    ];
    try {
      for (const [what, breakIt] of broken) {
        failing = [];
        breakIt();
        const main = await openPage('/file-open-data-e0.html?c=M7TEE');
        expect(text(main, '.file-entry-says'), what).toBe('Allocated.');
        expect(text(main, '.file-entry-dates-label'), what).toBe('Any dates this release gives could not be checked.');
        expect(main.querySelector('.file-entry-dates'), what).toBeNull();
      }
    } finally {
      DATA['callsign/data/events/meta.json'] = table;
      shard.callsigns.M7TEE = whole;
    }
  });

  it('FilePage_WhenTheFileDoesNotListTheCallsignAndIsIncomplete_SaysBoth', async () => {
    const main = await openPage('/file-open-data-e3.html?c=M7TEE');
    expect(text(main, '.file-entry-says')).toBe('Not listed. Incomplete: published as a partial list.');
  });

  it('FilePage_WhenTheFileDoesNotListTheCallsignAndWhatItLeavesOutIsRecorded_SaysWhat', () => {
    const list = ds('open-data', 'e0', 'Ofcom open data, 2026-06-23', { coverageNote: 'For the archive.', leavesOut: { what: 'callsigns with a Z in them', letter: 'Z' } });
    const entries = entriesFor('file-open-data-e0.html', [list], '.');
    if (entries === null) throw new Error('the page is of a release in the list');
    expect(text(renderEntry('M7TEZ', entries, {}), '.file-entry-says')).toBe('Not listed. Incomplete: leaves out callsigns with a Z in them.');
  });

  it('FilePage_WhenTheFileListsTheCallsignAndIsIncomplete_DoesNotFaultTheListing', async () => {
    // Being listed in a part of the list is still being listed. M7TAB is in
    // the list published as a part, and in no other.
    const main = await openPage('/file-open-data-e3.html?c=M7TAB');
    expect(text(main, '.file-entry-says')).toBe('Allocated.');
  });

  it('FilePage_WhenReachedWithARegionalFormOfACallsignHeld_SaysWhatIsRecordedForTheCallsignHeld', async () => {
    // MW7TEE is M7TEE as used from Wales. No file lists it in that form; a
    // lookup finds M7TEE, and so does this page, naming the one it found.
    const main = await openPage('/file-open-data-e0.html?c=MW7TEE');
    expect(text(main, '.file-entry h2')).toBe('What this release records for M7TEE');
    expect(text(main, '.file-entry-says')).toBe('Allocated.');
    expect(main.querySelector('.file-entry-back a')?.getAttribute('href')).toBe('callsign.html?c=M7TEE');
  });

  it('FilePage_WhenReachedWithAFormThatOnlyAnotherReleaseLists_SaysWhatThisOneRecordsForTheCallsign', async () => {
    // Another release lists MW7TQQQ and gives it no status, so the callsign
    // without the letter is the one named.
    const main = await openPage('/file-open-data-e0.html?c=MW7TQQQ');
    expect(text(main, '.file-entry h2')).toBe('What this release records for M7TQQQ');
    expect(text(main, '.file-entry-says')).toBe('Allocated.');
  });

  it('FilePage_WhenTheReleaseListsTheCallsignOnlyInAnotherForm_NamesTheFormAndSaysWhatItRecords', async () => {
    // With the letter or without it in the address, and whichever is named.
    for (const typed of ['M7TQQQ', 'MW7TQQQ']) {
      const main = await openPage(`/file-open-data-e3.html?c=${typed}`);
      expect(text(main, '.file-entry h2'), typed).toBe('What this release records for M7TQQQ');
      expect(text(main, '.file-entry-says'), typed).toBe(`As MW7TQQQ: ${V1_COPY.callsign.files.markers['?']}`);
    }
    expect(text(await openPage('/file-open-data-e3.html?c=M7TQQZ'), '.file-entry-says')).toBe('As MW7TQQZ: Live.');
    const own = await openPage('/file-open-data-e0.html?c=MW7TQQZ');
    expect(text(own, '.file-entry h2')).toBe('What this release records for MW7TQQZ');
    expect(text(own, '.file-entry-says')).toBe('As M7TQQZ: Allocated.');
  });

  it('FilePage_WhenOneListOfAReleaseHasTheCallsignAndNoneHasAnotherForm_NamesNoOtherForm', async () => {
    expect(texts(await openPage('/file-foi-r1.html?c=M7TQQQ'), '.file-entry-files li')).toEqual(['Sheet of issued callsigns: Live.', 'Sheet of available callsigns: Not listed.']);
  });

  it('FilePage_WhenTheOtherFormCouldNotBeFetched_SaysItCouldNotBeCheckedAndNotThatItIsNotListed', async () => {
    failing = ['irregular.json'];
    const main = await openPage('/file-open-data-e3.html?c=M7TQQQ');
    expect(text(main, '.file-entry')).toContain('could not be checked');
    expect(text(main, '.file-entry')).not.toContain('Not listed');
  });

  it('FilePage_WhenReachedWithARegionalFormOfACallsignNotHeld_SaysNotListedForTheFormGiven', async () => {
    const main = await openPage('/file-open-data-e0.html?c=MW7TZZ');
    expect(text(main, '.file-entry h2')).toBe('What this release records for MW7TZZ');
    expect(text(main, '.file-entry-says')).toBe('Not listed.');
  });

  it('FilePage_ReachedForACallsign_ItsPreviousAndNextLeadToThoseReleasesForTheSameCallsign', async () => {
    const main = await openPage('/file-open-data-e0.html?c=M7TEE');
    expect(steps(main)).toEqual(['file-open-data-e3.html?c=M7TEE', 'file-open-data-e9.html?c=M7TEE']);
  });

  it('FilePage_ReachedForACallsignWithASlash_CarriesItSoThatTheNextPageReadsTheSameCallsign', async () => {
    const main = await openPage(`/file-open-data-e0.html?c=${encodeURIComponent('M/9A2PIZ')}`);
    expect(steps(main)).toEqual(['file-open-data-e3.html?c=M%2F9A2PIZ', 'file-open-data-e9.html?c=M%2F9A2PIZ']);
    const carried = new URL(steps(main)[0] ?? '', 'https://example.org/').searchParams.get('c');
    expect(carried).toBe('M/9A2PIZ');
  });

  it('FilePage_ReachedWithARegionalFormOfACallsignHeld_CarriesTheCallsignItNamed', async () => {
    const main = await openPage('/file-open-data-e0.html?c=MW7TEE');
    expect(steps(main)).toEqual(['file-open-data-e3.html?c=M7TEE', 'file-open-data-e9.html?c=M7TEE']);
  });

  it('FilePage_ReachedForACallsignNotHeld_StillCarriesItBecauseAnotherReleaseIsAnotherQuestion', async () => {
    const main = await openPage('/file-open-data-e0.html?c=M7TZZ');
    expect(steps(main)).toEqual(['file-open-data-e3.html?c=M7TZZ', 'file-open-data-e9.html?c=M7TZZ']);
  });

  it('FilePage_WhenTheDataCouldNotBeFetched_StillCarriesTheCallsignToTheNeighbours', async () => {
    failing = ['datasets.json'];
    const main = await openPage('/file-open-data-e0.html?c=M7TEE');
    expect(text(main, '.file-entry .note')).toContain('could not be checked');
    expect(steps(main)).toEqual(['file-open-data-e3.html?c=M7TEE', 'file-open-data-e9.html?c=M7TEE']);
  });

  it('FilePage_ReachedWithNoCallsignOrOneItCannotUse_LeavesPreviousAndNextAsBuilt', async () => {
    for (const address of ['/file-open-data-e0.html', '/file-open-data-e0.html?c=', '/file-open-data-e0.html?c=!!', `/file-open-data-e0.html?c=${'M'.repeat(40)}`]) {
      const main = await openPage(address);
      expect(steps(main), address).toEqual(PLAIN_STEPS);
    }
  });

  it('FilePage_WhenReachedByItsAddressWithoutTheExtension_ReadsTheSameRelease', async () => {
    // Some hosts serve file-x.html at /file-x as well.
    const main = await openPage('/file-open-data-e0?c=M7TEE');
    expect(text(main, '.file-entry-says')).toBe('Allocated.');
  });

  it('FilePage_WhenTheAddressHasNoLetterOrDigit_LoadsNothingAtAll', async () => {
    let loads = 0;
    const counting = (): ReturnType<typeof loadShared> => { loads += 1; return loadShared(); };
    for (const address of ['/file-open-data-e0.html?c=', '/file-open-data-e0.html?c=%21%21', '/file-open-data-e0.html']) {
      const doc = new DOMParser().parseFromString(PAGE, 'text/html');
      document.body.innerHTML = doc.body.innerHTML;
      document.querySelector('main .wrap')?.replaceChildren(renderStatic({ kind: 'published', heading: '23 June 2026', date: '2026-06-23', records: 1000, latest: false, note: null, datasets: [null], originals: [], elsewhere: [], letterNote: null, previous: null, next: null }));
      window.history.replaceState(null, '', address);
      await initFilePage(counting);
    }
    expect(loads).toBe(0);
    expect(requested).toEqual([]);
  });

  it('FilePage_WhenAnotherReleaseInTheListHasANameThatMakesNoPage_StillReadsItsOwn', async () => {
    const list = DATA['callsign/data/datasets.json'] as { datasets: unknown[] };
    const held = list.datasets;
    // A release whose name could not be a page's is appended, so every
    // history is one mark longer.
    list.datasets = [...held, ds('foi', 'Not A Page Name', 'A release with no page')];
    const shard = DATA['callsign/data/M7T.json'] as { callsigns: Record<string, { h: string }> };
    const before = shard.callsigns.M7TEE.h;
    shard.callsigns.M7TEE.h = `${before}.`;
    try {
      const main = await openPage('/file-open-data-e0.html?c=M7TEE');
      expect(text(main, '.file-entry-says')).toBe('Allocated.');
    } finally {
      list.datasets = held;
      shard.callsigns.M7TEE.h = before;
    }
  });

  it('FilePage_WhenTheCallsignIsInNoFileHeld_SaysNotListed', async () => {
    const main = await openPage('/file-open-data-e0.html?c=M7TZZ');
    expect(text(main, '.file-entry h2')).toBe('What this release records for M7TZZ');
    expect(text(main, '.file-entry-says')).toBe('Not listed.');
  });

  it('FilePage_WhenTheCallsignHasASlash_LooksItUpWholeAndLinksBackToIt', async () => {
    const main = await openPage('/file-open-data-e0.html?c=M%2F9A2PIZ');
    expect(text(main, '.file-entry h2')).toBe('What this release records for M/9A2PIZ');
    expect(text(main, '.file-entry-says')).toBe('Listed. There is no status column.');
    expect(main.querySelector('.file-entry-back a')?.getAttribute('href')).toBe('callsign.html?c=M%2F9A2PIZ');
  });

  it('FilePage_WhenTypedInLowerCaseWithSpaces_LooksUpTheCleanedCallsign', async () => {
    const main = await openPage('/file-open-data-e0.html?c=%20m7tee%20');
    expect(text(main, '.file-entry h2')).toBe('What this release records for M7TEE');
    expect(text(main, '.file-entry-says')).toBe('Allocated.');
  });

  it('FilePage_WhenReachedWithNoCallsign_IsLeftAsServedAndFetchesNothing', async () => {
    const asServed = served().outerHTML;
    const main = await openPage('/file-open-data-e0.html');
    expect(requested).toEqual([]);
    expect(main.querySelector('.file-page')?.outerHTML).toBe(asServed);
  });

  it('FilePage_WhenTheAddressCarriesMarkupInPlaceOfACallsign_ShowsOnlyItsLettersAsText', async () => {
    // What a hostile link could put in the address. The cleaner keeps
    // letters, digits, and slashes; what is left is set as text.
    const main = await openPage(`/file-open-data-e0.html?c=${encodeURIComponent('<b>m7tee</b>')}`);
    expect(main.querySelector('.file-entry b')).toBeNull();
    expect(text(main, '.file-entry h2')).toBe('What this release records for BM7TEE/B');
    expect(text(main, '.file-entry-says')).toBe('Not listed.');
    expect(main.querySelector('.file-entry-back a')?.getAttribute('href')).toBe('callsign.html?c=BM7TEE%2FB');
  });

  it('FilePage_WhenTheAddressCarriesMoreThanAnyCallsignHeldCouldBe_DrawsNothing', async () => {
    // A crafted address could otherwise put a sentence of its own choosing
    // in the page's heading, as plain letters. Cleaned, this one is 62
    // characters; the limit is the callsign page's own.
    expect(ENTRY_CALLSIGN_MAX).toBe(QUERY_DISPLAY_MAX);
    const hostile = '<img src=x onerror="document.title=\'pwned\'"><script>document.title="pwned"</script>';
    const main = await openPage(`/file-open-data-e0.html?c=${encodeURIComponent(hostile)}`);
    expect(main.querySelector('.file-entry')).toBeNull();
    expect(main.querySelector('img, script')).toBeNull();
    expect(requested).toEqual([]);
    expect(document.title).not.toContain('pwned');

    // One character over the limit draws nothing; at the limit it is looked up.
    expect((await openPage(`/file-open-data-e0.html?c=${'M'.repeat(ENTRY_CALLSIGN_MAX + 1)}`)).querySelector('.file-entry')).toBeNull();
    expect((await openPage(`/file-open-data-e0.html?c=${'M'.repeat(ENTRY_CALLSIGN_MAX)}`)).querySelector('.file-entry')).not.toBeNull();
  });

  it('FilePage_WhenTheAddressCarriesNothingACallsignCouldBeMadeOf_DrawsNothing', async () => {
    const main = await openPage('/file-open-data-e0.html?c=%21%21%20%3F');
    expect(main.querySelector('.file-entry')).toBeNull();
    expect(requested).toEqual([]);
  });

  it('FilePage_WhenTheListOfFilesCannotBeFetched_SaysItCouldNotBeChecked', async () => {
    failing = ['datasets.json'];
    const main = await openPage('/file-open-data-e0.html?c=M7TEE');
    expect(text(main, '.file-entry')).toBe('What this release records for M7TEE could not be checked.');
  });

  it('FilePage_WhenTheCallsignsRecordDoesNotCoverEveryFileHeld_SaysItCouldNotBeChecked', async () => {
    // Five characters for six files: which file each belongs to is not
    // known, so nothing is read from it.
    const main = await openPage('/file-open-data-e0.html?c=M7TXX');
    expect(text(main, '.file-entry')).toBe('What this release records for M7TXX could not be checked.');
  });

  it('FilePage_WhenThePageIsOfNoReleaseInTheListOfFiles_SaysItCouldNotBeChecked', async () => {
    const main = await openPage('/file-open-data-e9.html?c=M7TEE');
    expect(text(main, '.file-entry')).toBe('What this release records for M7TEE could not be checked.');
  });
});
