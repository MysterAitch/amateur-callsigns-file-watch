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
const OPENED = { M7: '2018-10', M8: '2025-10', M9: '2025-10' };

const manifest = (leavesOut?: { what: string; letter?: string }) => ({
  legend: { statuses: { A: 'Available', O: 'Allocated', R: 'Reserved' }, markers: {} },
  prefixSeries: SERIES,
  withheldSuffixes: ['CFM'],
  datasets: [
    { vintage: '2015-02-25', classes: ['available-pool'] },
    { vintage: '2026-09-22', classes: ['register-snapshot'] },
    { vintage: '2026-12-24', classes: ['register-snapshot'], ...(leavesOut === undefined ? {} : { leavesOut }) },
  ],
}) as unknown as ShardManifest;

function drawn(suffix: string, said: Record<string, SaidOfSuffix>, leavesOut?: { what: string; letter?: string }): HTMLElement {
  const host = document.createElement('section');
  mountSuffixSeries(host, suffixInSeries(suffix, { list: 2, said: { [suffix]: said } }, manifest(leavesOut), OPENED));
  return host;
}
const textOf = (node: Element | null | undefined) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
const rows = (host: HTMLElement) => [...host.querySelectorAll('tbody tr')].filter((row) => row.querySelector('td') !== null).map((row) => [...row.querySelectorAll('td')].map(textOf));
const rowOf = (host: HTMLElement, callsign: string) => rows(host).find(([first]) => first?.startsWith(callsign));

describe('a suffix in every series', { tags: ['ui'] }, () => {
  it('SuffixInSeries_ForAnySuffix_HasARowForEverySeriesUnderItsLevelOfLicence', () => {
    const host = drawn('TQQ', { M7: 'O' });
    const inOrder = [...host.querySelectorAll('tbody tr')].map((row) => textOf(row.querySelector('th') ?? row.querySelector('td .suffix-callsign')));
    // In each level, those still issued come first.
    expect(inOrder).toEqual(['Foundation', 'M3TQQ', 'M7TQQ', 'Intermediate', 'M8TQQ', 'M9TQQ', '20TQQ', '21TQQ', 'Full', 'G3TQQ', 'M0TQQ', 'G2TQQ']);
  });

  it('SuffixInSeries_ForACallsignInTheNewestList_GivesItsStatusAndLinksToItsPage', () => {
    const host = drawn('TQQ', { M7: 'O', M3: 'R', G3: 'OR', M0: '-' });
    expect(rowOf(host, 'M7TQQ')?.[1]).toBe('Allocated');
    expect(rowOf(host, 'M3TQQ')?.[1]).toBe('Reserved');
    expect(rowOf(host, 'G3TQQ')?.[1]).toBe('Allocated Reserved');
    expect(rowOf(host, 'M0TQQ')?.[1]).toBe('Listed, with no status');
    expect([...host.querySelectorAll('td:first-child a')].map((a) => a.getAttribute('href'))).toEqual(['M3', 'M7', 'G3', 'M0'].map((s) => `callsign.html?c=${s}TQQ`));
    expect(textOf(host)).toContain('Ofcom’s list of 24 December 2026');
  });

  it('SuffixInSeries_ForACallsignInNoFile_SaysItIsNotListedAndNeverThatItIsAvailable', () => {
    const host = drawn('TQQ', {});
    expect(new Set(rows(host).map(([, status]) => status))).toEqual(new Set(['Not listed']));
    expect(host.querySelectorAll('td a')).toHaveLength(0);
    expect(host.querySelectorAll('.status-pill')).toHaveLength(0);
    expect(textOf(host)).toContain('Not listed does not mean available.');
  });

  it('SuffixInSeries_ForACallsignOnlyInAnEarlierFile_DatesWhatThatFileSaid', () => {
    const host = drawn('TQQ', { M7: ['R', 1], M0: ['?', 0], M3: ['A', 0], G3: ['-', 1] });
    expect(rowOf(host, 'M7TQQ')?.[1]).toBe('Not listed. Reserved in the file of 22 September 2026.');
    expect(rowOf(host, 'M0TQQ')?.[1]).toBe('Not listed. Available in the file of 25 February 2015.');
    expect(rowOf(host, 'M3TQQ')?.[1]).toBe('Not listed. Available in the file of 25 February 2015.');
    expect(rowOf(host, 'G3TQQ')?.[1]).toBe('Not listed. In the file of 22 September 2026, with no status.');
    // An old status is never set out as the present one.
    expect(host.querySelectorAll('.status-pill')).toHaveLength(0);
    expect(host.querySelectorAll('td:first-child a')).toHaveLength(4);
  });

  it('SuffixInSeries_ForACallsignHeldOnlyWithARegionalLetter_NamesAndLinksThatForm', () => {
    const host = drawn('TQQ', { G3: ['O', 2, 'GM3TQQ'] });
    expect(rowOf(host, 'GM3TQQ')?.[1]).toBe('Allocated');
    expect(host.querySelector('td a')?.getAttribute('href')).toBe('callsign.html?c=GM3TQQ');
  });

  it('SuffixInSeries_ForAnM8OrM9WhoseOlderCallsignIsAllocated_SaysItIsKeptForThatHolder', () => {
    const host = drawn('TQQ', { 20: 'O', 21: 'R' });
    expect(rowOf(host, 'M8TQQ')?.[1]).toBe('Not listed. Kept for the holder of 20TQQ.');
    expect(rowOf(host, 'M9TQQ')?.[1]).toBe('Not listed');
    expect(textOf(host)).toContain('Ofcom has reserved the matching M8 for each 2#0 holder, and the matching M9 for each 2#1.');
    // Not said where no row needs it, nor of an M8 that has been issued.
    expect(textOf(drawn('TQQ', { 21: 'R' }))).not.toContain('has reserved the matching');
    const issued = drawn('TQQ', { 20: 'O', M8: 'O' });
    expect(rowOf(issued, 'M8TQQ')?.[1]).toBe('Allocated');
    expect(textOf(issued)).not.toContain('Kept for');
    // A 2#0 that was allocated in an earlier list only is no one's now.
    expect(rowOf(drawn('TQQ', { 20: ['O', 1] }), 'M8TQQ')?.[1]).toBe('Not listed');
  });

  it('SuffixInSeries_ForAWithheldSuffix_SaysSoOfThoseNotListedAlone', () => {
    const host = drawn('CFM', { G3: 'O' });
    expect(rowOf(host, 'G3CFM')?.[1]).toBe('Allocated');
    expect(rowOf(host, 'M7CFM')?.[1]).toBe('Not listed. Ofcom withholds this suffix.');
  });

  it('SuffixInSeries_ForASeries_SaysWhenItOpenedOrThatItIsNoLongerIssued', () => {
    const host = drawn('TQQ', {});
    expect(rowOf(host, 'M7TQQ')?.[0]).toBe('M7TQQ Opened in October 2018');
    expect(rowOf(host, '20TQQ')?.[0]).toBe('20TQQ Formerly issued');
    expect(rowOf(host, 'G2TQQ')?.[0]).toBe('G2TQQ Only for someone who held it before');
    expect(rowOf(host, 'M3TQQ')?.[0]).toBe('M3TQQ');
  });

  it('SuffixInSeries_WhenTheListIsMissingCallsignsLikeIt_SaysWhatIsMissing', () => {
    const gap = { what: 'callsigns with a Z in them, except Allocated ones', letter: 'Z' };
    const MISSING = 'That list is missing callsigns with a Z in them, except Allocated ones.';
    expect(textOf(drawn('TQZ', {}, gap))).toContain(MISSING);
    // Of no matter to a suffix without one.
    expect(textOf(drawn('TQQ', {}, gap))).not.toContain('is missing');
    // Where nobody knows which, it may be any.
    expect(textOf(drawn('TQQ', {}, { what: 'some callsigns' }))).toContain('That list is missing some callsigns.');
  });

  it('SuffixInSeries_ForALevelThePageHasNoPlaceFor_StillShowsItsSeries', () => {
    const extra = manifest();
    extra.prefixSeries = { ...SERIES, M4: { level: 'Novice', status: 'currently-issuing' } };
    const host = document.createElement('section');
    mountSuffixSeries(host, suffixInSeries('TQQ', { list: 2, said: {} }, extra, undefined));
    expect(rowOf(host, 'M4TQQ')?.[1]).toBe('Not listed');
    expect(textOf(host)).toContain('Novice');
  });
});
