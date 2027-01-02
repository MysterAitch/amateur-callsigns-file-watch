// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { mountSuffixSeries, suffixInSeries } from './suffix-series.js';
import type { SaidOfSuffix } from './suffix-series.js';
import type { ShardManifest } from '../callsign.js';

// What the look-up says of a suffix entered alone: one row for every series,
// whether or not a callsign is listed there. Each scenario is a list whose
// answer was decided before it was written.

const SERIES = {
  20: { level: 'Intermediate', status: 'formerly-issued' },
  21: { level: 'Intermediate', status: 'formerly-issued' },
  G2: { level: 'Full', status: 'formerly-issued' },
  G3: { level: 'Full', status: 'currently-issuing' },
  M0: { level: 'Full', status: 'currently-issuing' },
  M3: { level: 'Foundation', status: 'currently-issuing' },
  M7: { level: 'Foundation', status: 'currently-issuing' },
  M8: { level: 'Intermediate', status: 'currently-issuing' },
  M9: { level: 'Intermediate', status: 'currently-issuing' },
};

const manifest = (newest: object = {}) => ({
  legend: { statuses: { A: 'Available', O: 'Allocated', R: 'Reserved' }, markers: {} },
  prefixSeries: SERIES,
  withheldSuffixes: ['CFM'],
  datasets: [
    { vintage: '2015-02-25', classes: ['available-pool'] },
    { vintage: '2026-09-22', classes: ['register-snapshot'] },
    { lane: 'open-data', entry: '2026-12-24', vintage: '2026-12-24', classes: ['register-snapshot'], ...newest },
  ],
}) as unknown as ShardManifest;

function drawn(suffix: string, said: Record<string, SaidOfSuffix>, newest?: object): HTMLElement {
  const host = document.createElement('section');
  mountSuffixSeries(host, suffixInSeries(suffix, { list: 2, said: { [suffix]: said } }, manifest(newest)));
  return host;
}
const textOf = (node: Element | null | undefined) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
/** Each row as [callsign, status, notes]. */
const rows = (host: HTMLElement) => [...host.querySelectorAll('tbody tr')].filter((row) => row.querySelector('td') !== null).map((row) => [...row.querySelectorAll('td')].map(textOf));
const rowOf = (host: HTMLElement, callsign: string) => rows(host).find(([first]) => first === callsign);

describe('a suffix in every series: how long each status has been given', { tags: ['ui'] }, () => {
  // In order: a list of available callsigns, two whole lists, one published cut
  // short, and the newest.
  const DATASETS = [
    { lane: 'foi', entry: 'pool', vintage: '2015-02-25', classes: ['available-pool'] },
    { lane: 'foi', entry: 'a', vintage: '2016-09', classes: ['register-snapshot'] },
    { lane: 'foi', entry: 'b', vintage: '2019-08-12', classes: ['register-snapshot'] },
    { lane: 'open-data', entry: '2025-05-27', vintage: '2025-05-27', classes: ['register-snapshot'], intendedComplete: false },
    { lane: 'open-data', entry: '2026-12-24', vintage: '2026-12-24', classes: ['register-snapshot'] },
  ];
  /** The notes of M0TQQ, given its history. */
  const notes = (h: string): string[] => {
    const last = h.replace(/\.+$/, '').length - 1;
    const said: Record<string, SaidOfSuffix> = last === -1 ? {} : { M0: last === 4 ? h[4] : [h[last], last] };
    const host = document.createElement('section');
    const all = { ...manifest(), datasets: DATASETS } as unknown as ShardManifest;
    mountSuffixSeries(host, suffixInSeries('TQQ', { list: 4, said: { TQQ: said }, histories: [h], history: last === -1 ? {} : { TQQ: { M0: 0 } } }, all));
    const row = [...host.querySelectorAll('tbody tr')].find((tr) => textOf(tr.querySelector('td')) === 'M0TQQ');
    return [...(row?.querySelectorAll('.files-note') ?? [])].map(textOf);
  };

  it('SuffixInSeries_WhenTheStatusHasNotChanged_SaysSinceWhenAndInHowManyLists', () => {
    expect(notes('.OO.O')).toEqual(['Allocated in every list since our earliest, September 2016 (3 lists), apart from 1 incomplete list']);
    expect(notes('.OOOO')).toEqual(['Allocated in every list since our earliest, September 2016 (4 lists)']);
    expect(notes('?OOOO')).toEqual(['Allocated in every list since September 2016 (4 lists)', 'Before that, Available in 1']);
  });

  it('SuffixInSeries_WhenTheStatusChanged_SaysWhatCameBefore', () => {
    expect(notes('?ROOO')).toEqual(['Allocated in every list since 12 August 2019 (3 lists)', 'Before that, Available in 1 and Reserved in 1']);
    expect(notes('..OOO')).toEqual(['Allocated in every list since 12 August 2019 (3 lists)', 'In no earlier list']);
  });

  it('SuffixInSeries_WhenOnlyTheNewestListGivesTheStatus_SaysSoWithoutCountingToOne', () => {
    expect(notes('.RR.O')).toEqual(['Allocated in this list only', 'Before that, Reserved in 2']);
    expect(notes('....O')).toEqual(['Allocated in this list only', 'In no earlier list']);
  });

  it('SuffixInSeries_WhenAListHasItWithNoStatus_LeavesThatListOutOfTheCount', () => {
    expect(notes('.O-OO')).toEqual(['Allocated in every list since our earliest, September 2016 (3 lists)']);
    expect(notes('.-O.O')).toEqual(['Allocated in every list since 12 August 2019 (2 lists), apart from 1 incomplete list', 'Before that, listed with no status in 1']);
  });

  it('SuffixInSeries_ForACallsignOnlyInOtherPublications_SaysHowManyAndWhatTheySaid', () => {
    expect(notes('?RO..')).toEqual(['In 3 of the other 4 Ofcom publications we hold, the last of 12 August 2019: Available in 1, Allocated in 1, and Reserved in 1']);
    expect(notes('.RR..')).toEqual(['Reserved in 2 of the other 4 Ofcom publications we hold, the last of 12 August 2019']);
    expect(notes('.R...')).toEqual(['Reserved in 1 of the other 4 Ofcom publications we hold, of September 2016']);
    expect(notes('.-...')).toEqual(['Listed with no status in 1 of the other 4 Ofcom publications we hold, of September 2016']);
  });

  it('SuffixInSeries_WhenANoteSaysEveryList_SaysWhichListsThoseAre', () => {
    const drawnWith = (h: string) => {
      const host = document.createElement('section');
      mountSuffixSeries(host, suffixInSeries('TQQ', { list: 4, said: { TQQ: { M0: 'O' } }, histories: [h], history: { TQQ: { M0: 0 } } }, { ...manifest(), datasets: DATASETS } as unknown as ShardManifest));
      return textOf(host);
    };
    expect(drawnWith('.OOOO')).toContain('“Every list” means each one we hold that gives a status.');
    expect(drawnWith('....O')).not.toContain('“Every list”');
  });

  it('SuffixInSeries_ForACallsignInNoPublication_SaysThat', () => {
    expect(notes('.....')).toEqual(['In no Ofcom publication we hold']);
  });

  it('SuffixInSeries_ForAnIndexFromBeforeHistoriesWereKept_SaysOnlyWhatItKnows', () => {
    // A browser can hold the older file beside the newer page.
    expect(rowOf(drawn('TQQ', { M7: ['R', 1], M0: 'O' }), 'M7TQQ')?.[2]).toBe('In an earlier file');
    expect(rowOf(drawn('TQQ', { M7: ['R', 1], M0: 'O' }), 'M0TQQ')?.[2]).toBe('');
  });
});

describe('a suffix in every series', { tags: ['ui'] }, () => {
  it('SuffixInSeries_ForAnySuffix_HasARowForEverySeriesUnderItsLevelOfLicence', () => {
    const host = drawn('TQQ', { M7: 'O' });
    const inOrder = [...host.querySelectorAll('tbody tr')].map((row) => textOf(row.querySelector('th, td')));
    // In each level, those still issued come first.
    expect(inOrder).toEqual(['Foundation', 'M3TQQ', 'M7TQQ', 'Intermediate', 'M8TQQ', 'M9TQQ', '20TQQ', '21TQQ', 'Full', 'G3TQQ', 'M0TQQ', 'G2TQQ']);
  });

  it('SuffixInSeries_ForTheListEachStatusIsFrom_NamesItInTheHeadingAndLinksToItsPage', () => {
    const host = drawn('TQQ', { M7: 'O' });
    expect([...host.querySelectorAll('thead th')].map(textOf)).toEqual(['Callsign', 'Status in Ofcom’s list of 24 December 2026', 'Notes']);
    const list = host.querySelector('thead a');
    expect(textOf(list)).toBe('Ofcom’s list of 24 December 2026');
    expect(list?.getAttribute('href')).toBe('file-open-data-2026-12-24.html');
  });

  it('SuffixInSeries_WhenTheListHasNoPageOrNoDate_StillNamesItAndLinksNowhere', () => {
    const noPage = drawn('TQQ', {}, { entry: undefined });
    expect(textOf(noPage.querySelectorAll('thead th')[1])).toBe('Status in Ofcom’s list of 24 December 2026');
    expect(noPage.querySelectorAll('thead a')).toHaveLength(0);
    expect(textOf(drawn('TQQ', {}, { vintage: null }).querySelectorAll('thead th')[1])).toBe('Status in Ofcom’s newest list');
  });

  it('SuffixInSeries_ForACallsignInTheNewestList_GivesItsStatusAndNothingElse', () => {
    const host = drawn('TQQ', { M7: 'O', M3: 'R', M0: '-' });
    expect(rowOf(host, 'M7TQQ')).toEqual(['M7TQQ', 'Allocated', '']);
    expect(rowOf(host, 'M3TQQ')).toEqual(['M3TQQ', 'Reserved', '']);
    expect(rowOf(host, 'M0TQQ')).toEqual(['M0TQQ', 'Listed, with no status', '']);
  });

  it('SuffixInSeries_ForACallsignTheListHasOnTwoRowsThatDiffer_ShowsBothAndSaysWhy', () => {
    const host = drawn('TQQ', { G3: 'OR' });
    expect(rowOf(host, 'G3TQQ')).toEqual(['G3TQQ', 'Allocated Reserved', 'Listed more than once']);
  });

  it('SuffixInSeries_ForEveryRow_LinksToTheCallsignsPageWhetherOrNotItIsListed', () => {
    const host = drawn('TQQ', { M7: 'O', G3: ['R', 1] });
    const links = [...host.querySelectorAll('td:first-child > a.cs')].map((a) => a.getAttribute('href'));
    expect(links).toEqual(['M3', 'M7', 'M8', 'M9', '20', '21', 'G3', 'M0', 'G2'].map((s) => `callsign.html?c=${s}TQQ`));
  });

  it('SuffixInSeries_ForACallsignInNoFile_SaysItIsNotListedAndNeverThatItIsAvailable', () => {
    const host = drawn('TQQ', {});
    expect(new Set(rows(host).map(([, status]) => status))).toEqual(new Set(['Not listed']));
    expect(host.querySelectorAll('.status-pill')).toHaveLength(0);
    expect(rowOf(host, 'M0TQQ')).toEqual(['M0TQQ', 'Not listed', '']);
    expect(textOf(host)).toContain('Not listed does not mean available.');
  });

  it('SuffixInSeries_ForACallsignOnlyInAnEarlierFile_SaysSoAndLeavesWhatItSaidToTheCallsignsPage', () => {
    const host = drawn('TQQ', { M7: ['R', 1], M0: ['?', 0], M3: ['A', 0], G3: ['-', 1] });
    for (const callsign of ['M7TQQ', 'M0TQQ', 'M3TQQ', 'G3TQQ']) {
      expect(rowOf(host, callsign)).toEqual([callsign, 'Not listed', 'In an earlier file']);
    }
    // An old status is never set out as the present one.
    expect(host.querySelectorAll('.status-pill')).toHaveLength(0);
  });

  it('SuffixInSeries_ForACallsignHeldOnlyWithARegionalLetter_NamesAndLinksThatForm', () => {
    const host = drawn('TQQ', { G3: ['O', 2, 'GM3TQQ'] });
    expect(rowOf(host, 'GM3TQQ')?.[1]).toBe('Allocated');
    expect([...host.querySelectorAll('td a')].map((a) => a.getAttribute('href'))).toContain('callsign.html?c=GM3TQQ');
    expect(rowOf(host, 'G3TQQ')).toBeUndefined();
  });

  it('SuffixInSeries_ForAnM8OrM9WhoseOlderCallsignIsAllocated_SaysItIsKeptForThatHolder', () => {
    const host = drawn('TQQ', { 20: 'O', 21: 'R' });
    expect(rowOf(host, 'M8TQQ')).toEqual(['M8TQQ', 'Not listed', 'Kept for the holder of 20TQQ']);
    expect(rowOf(host, 'M9TQQ')).toEqual(['M9TQQ', 'Not listed', '']);
    expect(textOf(host)).toContain('Ofcom has reserved the matching M8 for each 2#0 holder, and the matching M9 for each 2#1.');
    // Not said where no row needs it, nor of an M8 that has been issued.
    expect(textOf(drawn('TQQ', { 21: 'R' }))).not.toContain('has reserved the matching');
    const issued = drawn('TQQ', { 20: 'O', M8: 'O' });
    expect(rowOf(issued, 'M8TQQ')).toEqual(['M8TQQ', 'Allocated', '']);
    expect(textOf(issued)).not.toContain('Kept for');
    // A 2#0 that was allocated in an earlier list only is no one's now.
    expect(rowOf(drawn('TQQ', { 20: ['O', 1] }), 'M8TQQ')).toEqual(['M8TQQ', 'Not listed', '']);
  });

  it('SuffixInSeries_ForAWithheldSuffix_SaysSoOfThoseNotListedAlone', () => {
    const host = drawn('CFM', { G3: 'O', M0: ['A', 0] });
    expect(rowOf(host, 'G3CFM')).toEqual(['G3CFM', 'Allocated', '']);
    expect(rowOf(host, 'M7CFM')).toEqual(['M7CFM', 'Not listed', 'Ofcom withholds this suffix']);
    expect(rowOf(host, 'M0CFM')).toEqual(['M0CFM', 'Not listed', 'In an earlier file Ofcom withholds this suffix']);
  });

  it('SuffixInSeries_ForASeriesNoLongerIssued_SaysSoWhateverTheStatus', () => {
    const host = drawn('TQQ', { 20: 'O' });
    expect(rowOf(host, '20TQQ')).toEqual(['20TQQ', 'Allocated', 'Series no longer issued']);
    expect(rowOf(host, '21TQQ')).toEqual(['21TQQ', 'Not listed', 'Series no longer issued']);
    expect(rowOf(host, 'G2TQQ')).toEqual(['G2TQQ', 'Not listed', 'Only for someone who held it before']);
  });

  it('SuffixInSeries_WhenTheListIsMissingCallsignsLikeIt_SaysWhatIsMissing', () => {
    const leavesOut = { what: 'callsigns with a Z in them, except Allocated ones', letter: 'Z' };
    const MISSING = 'Ofcom’s list of 24 December 2026 is missing callsigns with a Z in them, except Allocated ones.';
    expect(textOf(drawn('TQZ', {}, { leavesOut }))).toContain(MISSING);
    // Of no matter to a suffix without one.
    expect(textOf(drawn('TQQ', {}, { leavesOut }))).not.toContain('is missing');
    // Where nobody knows which, it may be any.
    expect(textOf(drawn('TQQ', {}, { leavesOut: { what: 'some callsigns' } }))).toContain('is missing some callsigns.');
  });

  it('SuffixInSeries_ForALevelThePageHasNoPlaceFor_StillShowsItsSeries', () => {
    const extra = manifest();
    extra.prefixSeries = { ...SERIES, M4: { level: 'Novice', status: 'currently-issuing' } };
    const host = document.createElement('section');
    mountSuffixSeries(host, suffixInSeries('TQQ', { list: 2, said: {} }, extra));
    expect(rowOf(host, 'M4TQQ')?.[1]).toBe('Not listed');
    expect(textOf(host)).toContain('Novice');
  });
});
