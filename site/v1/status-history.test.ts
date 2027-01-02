import { describe, expect, it } from 'vitest';
import { statusHistory } from './status-history.js';
import type { ShardManifest } from '../callsign.js';

// How long the lists have given a callsign the status it has in the newest one.
// Each history was written with its answer. In order: a list of available
// callsigns, whole lists of 2016 and 2019, a list of club callsigns (never
// going to have most of them), a part of a list, one release of two datasets,
// a list with no callsign that has a Z, and the newest.
const DATASETS = [
  { lane: 'foi', entry: 'pool', vintage: '2015-02-25', classes: ['available-pool'] },
  { lane: 'foi', entry: 'a', vintage: '2016-09', classes: ['register-snapshot'] },
  { lane: 'foi', entry: 'b', vintage: '2019-08-12', classes: ['register-snapshot'] },
  { lane: 'foi', entry: 'clubs', vintage: '2020-04-23', classes: ['attribute-addendum'] },
  { lane: 'foi', entry: 'part', vintage: '2020-10-23', classes: ['register-snapshot'], intendedComplete: false },
  { lane: 'foi', entry: 'two', vintage: '2024-10', classes: ['register-snapshot'] },
  { lane: 'foi', entry: 'two', vintage: '2024-10', classes: ['register-snapshot'] },
  { lane: 'open-data', entry: 'z', vintage: '2026-06-23', classes: ['register-snapshot'], leavesOut: { what: 'every callsign with a Z in it', letter: 'Z' } },
  { lane: 'open-data', entry: 'new', vintage: '2026-12-24', classes: ['register-snapshot'] },
];
const manifest = { legend: { statuses: { A: 'Available', O: 'Allocated', R: 'Reserved', L: 'Live' }, markers: {} }, datasets: DATASETS } as unknown as ShardManifest;
const of = (h: string, suffix = 'TQQ') => statusHistory(h, manifest, 8, suffix);

describe('how long the lists have said the same of a callsign', { tags: ['unit'] }, () => {
  it('StatusHistory_WhenEveryListSaysTheSame_GoesBackToTheEarliestAndCountsAReleaseOnce', () => {
    // The release of two datasets has it as Allocated, and as Live.
    expect(of('.OO..OLOO')?.since).toEqual({ from: '2016-09', lists: 5, incomplete: 0, earliest: true });
  });

  it('StatusHistory_ForAListThatLacksIt_CountsOneWithAGapAndNotOneAskedForAsAPart', () => {
    // A list of available callsigns does not have an Allocated one: nothing is missing from it.
    const withFifth = (part: object) => statusHistory('.OO..OLOO', { ...manifest, datasets: DATASETS.map((d, i) => (i === 4 ? { ...d, ...part } : d)) } as unknown as ShardManifest, 8, 'TQQ')?.since;
    expect(withFifth({})).toMatchObject({ from: '2016-09', lists: 5, incomplete: 0 });
    expect(withFifth({ leavesOut: { what: 'some callsigns' } })).toMatchObject({ from: '2016-09', lists: 5, incomplete: 1 });
    // Ofcom published this one as its list, and it was cut short.
    expect(withFifth({ lane: 'open-data' })).toMatchObject({ from: '2016-09', lists: 5, incomplete: 1 });
  });

  it('StatusHistory_WhenTheStatusChanged_StartsAtTheChangeAndCountsWhatCameBefore', () => {
    expect(of('.RR..OLOO')).toMatchObject({ since: { from: '2024-10', lists: 3, incomplete: 0, earliest: false }, before: [['R', 2]] });
  });

  it('StatusHistory_WhenAListWithNoKnownGapLacksIt_StartsAfterThatList', () => {
    expect(of('.O...OLOO')).toMatchObject({ since: { from: '2024-10', lists: 3 }, before: [['O', 1]] });
  });

  it('StatusHistory_ForAListKnownToLackItsLetter_PassesOverItOnlyForASuffixWithThatLetter', () => {
    expect(of('.OO..OO.O', 'TQZ')?.since).toMatchObject({ from: '2016-09', lists: 4, incomplete: 1 });
    expect(of('.OO..OO.O', 'TQQ')?.since).toMatchObject({ from: '2026-12-24', lists: 1, incomplete: 0 });
  });

  it('StatusHistory_ForIncompleteListsFromBeforeItWasFirstListed_DoesNotCountThem', () => {
    expect(of('.....OOOO')?.since).toMatchObject({ from: '2024-10', lists: 3, incomplete: 0 });
  });

  it('StatusHistory_WhenAListHasItWithNoStatus_NeitherCountsThatListNorStopsAtIt', () => {
    expect(of('.O-..OOOO')?.since).toMatchObject({ from: '2016-09', lists: 4, incomplete: 0 });
  });

  it('StatusHistory_ForAListOfAvailableCallsigns_CountsItAsAvailableThoughItHasNoStatusColumn', () => {
    expect(of('?....OOOO')?.before).toEqual([['A', 1]]);
  });

  it('StatusHistory_ForAListOfOnlySomeCallsignsWithinTheRun_CountsItThereWhereItHasTheCallsign', () => {
    expect(of('.OOOOOOOO')).toMatchObject({ since: { from: '2016-09', lists: 7, incomplete: 0 }, before: [] });
    expect(of('.OO?OOOOO')).toMatchObject({ since: { from: '2016-09', lists: 6 }, before: [] });
  });

  it('StatusHistory_WhenTheNewestListLacksIt_HasNoSinceAndSaysWhatTheOthersSay', () => {
    expect(of('?RR..OL..')).toEqual({ since: null, before: [['R', 2], ['A', 1], ['O', 1]], listed: 4, others: 7, last: '2024-10' });
  });

  it('StatusHistory_WhenNoListHasIt_CountsNone', () => {
    expect(of('.........')).toEqual({ since: null, before: [], listed: 0, others: 7, last: null });
  });

  it('StatusHistory_WhenTheNewestListGivesNoOneStatus_HasNoSince', () => {
    for (const mark of ['!', '-', '?']) expect(of(`.OO..OOO${mark}`)?.since).toBeNull();
  });

  describe('when a part of a list that gives no status is older than every whole one', () => {
    const [pool, ...rest] = DATASETS;
    const callbook = { lane: 'foi', entry: 'callbook', vintage: '2015-10-21', classes: ['register-snapshot'], intendedComplete: false };
    const withCallbook = { ...manifest, datasets: [pool, callbook, ...rest] } as unknown as ShardManifest;
    const since = (h: string) => statusHistory(h, withCallbook, 9, 'TQQ');

    it('StatusHistory_ForACallsignInIt_SaysItWasListedBeforeWithNoStatus', () => {
      expect(since('.?OO..OLOO')).toMatchObject({ since: { from: '2016-09', lists: 5, incomplete: 0, earliest: false }, before: [['-', 1]] });
    });

    it('StatusHistory_ForACallsignNotInIt_IsStillFromTheEarliestListThatCouldSay', () => {
      expect(since('..OO..OLOO')).toMatchObject({ since: { from: '2016-09', lists: 5, incomplete: 0, earliest: true }, before: [] });
      // Missing from a whole list, it is not.
      expect(since('...O..OLOO')).toMatchObject({ since: { from: '2019-08-12', lists: 4, earliest: false }, before: [] });
    });
  });

  it('StatusHistory_WhenTheHistoryIsOfAnotherBuild_SaysNothingRatherThanCountTheWrongLists', () => {
    expect(of('.OO')).toBeNull();
  });
});
