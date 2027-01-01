// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { CALLSIGN_SECTION_REGISTRY, fileListing } from './callsign-sections.js';
import type { CallsignModel } from './callsign-sections.js';
import type { ShardDataset, ShardManifest } from '../callsign.js';
import { readingText } from '../../src/testing/reading-text.ts';

// Made-up publications with known answers. Each history has one mark for each
// publication, in order.
type Part = Partial<ShardDataset>;
const file = (vintage: string, more: Part = {}): ShardDataset => ({
  key: `k-${vintage}`, lane: 'foi', entry: `e-${vintage}`, file: null, vintage, title: `List ${vintage}`, classes: ['register-snapshot'],
  href: '#', rows: 1000, unkeyable: 0, intendedComplete: null, scopeNotes: '', coverageNote: '', ...more,
});
const PARTIAL: Part = { lane: 'open-data', intendedComplete: false };
const RESERVED_ONLY: Part = { intendedComplete: false, scopeNotes: 'Reserved callsigns only' };
const NO_TYPE: Part = { coverageNote: 'x', leavesOut: { what: 'callsigns with no licence type recorded' } };
const NO_Z: Part = { coverageNote: 'x', leavesOut: { what: 'every callsign with a Z in it', letter: 'Z' } };
const POOL: Part = { classes: ['available-pool'] };

const holdings = (datasets: ShardDataset[]): ShardManifest => ({
  schemaVersion: 1, generator: 'test', counts: { datasets: datasets.length, callsigns: 1, shards: 1, unkeyableRows: 0 },
  legend: { statuses: { A: 'Available', O: 'Allocated', L: 'Live', R: 'Reserved' }, markers: {} },
  vocab: { product: [], type: [], impliedClass: [] }, shards: {}, datasets,
} as unknown as ShardManifest);

/** One publication each June from 2001, with what is given for its place. */
const yearly = (...parts: Part[]) => parts.map((part, i) => file(`${2001 + i}-06`, { title: `List ${2001 + i}`, ...part }));
const plain = (n: number): Part[] => Array.from({ length: n }, () => ({}));

function mounted(h: string, datasets: ShardDataset[], about: Parameters<typeof fileListing>[3] = {}): HTMLElement {
  const root = document.createElement('div');
  const manifest = holdings(datasets);
  CALLSIGN_SECTION_REGISTRY['file-listing'].mount(root, { key: 'M7TEE', found: true, files: fileListing(h, manifest, new Map(), { key: 'M7TEE', ...about }) } as unknown as CallsignModel);
  return root;
}

/** Each part of the line: how it is drawn, its number, and its words as seen. "June" is left out: every made-up list but two is of June. */
function line(root: HTMLElement): string[] {
  return [...root.querySelectorAll('.publication-line > li')].map((li) => {
    const seen = li.cloneNode(true) as Element;
    for (const hidden of seen.querySelectorAll('.visually-hidden')) hidden.remove();
    // A stretch's name is read where it starts.
    const name = li.previousElementSibling === null ? li.closest('.stretch')?.querySelector('.stretch-name')?.textContent ?? '' : '';
    return `${li.className} ${readingText(seen.querySelector('.count'))} | ${withoutJune(`${name} ${readingText(seen.querySelector('.said')).trim()}`.trim())}`;
  });
}
/** Each stretch: its name, and how each part of it is drawn. */
const stretches = (root: HTMLElement): [string | null, string][] => [...root.querySelectorAll('.stretch')].map((stretch) => [
  stretch.querySelector('.stretch-name')?.textContent ?? null,
  [...stretch.querySelectorAll('.publication-line > li')].map((li) => li.className).join(' '),
]);
const withoutJune = (words: string): string => words.replace(/(?<!\b\d{1,2} )June? (?=\d{4})/g, '');
const notes = (root: HTMLElement): string[] => [...root.querySelectorAll('.line-reason')].map((p) => withoutJune(readingText(p)));

describe('Callsign page: the line of what each publication says', { tags: ['ui'] }, () => {
  it('Line_WhereEveryPublicationAgrees_IsOneSolidPart', () => {
    expect(line(mounted('OOOO', yearly(...plain(4))))).toEqual(['solid 4x | Allocated 2001 to 2004']);
  });

  it('Line_ForACallsignGivenUpAndAllocatedAgain_IsSolidThroughoutAndNamesEachStatus', () => {
    expect(line(mounted('OORRRAAOO', yearly(...plain(9))))).toEqual([
      'solid 2x | Allocated 2001 to 2002',
      'solid 3x | Reserved 2003 to 2005',
      'solid 2x | Available 2006 to 2007',
      'solid 2x | Allocated 2008 to 2009',
    ]);
  });

  it('Stretches_WhereOneStatusGoesOnAcrossListsThatLackIt_AreOneStretchNamedOnce', () => {
    expect(stretches(mounted('O.O.O', yearly({}, PARTIAL, {}, NO_TYPE, {})))).toEqual([['Allocated', 'solid dotted solid dotted solid']]);
  });

  it('Stretches_WhereAnIncompleteListIsBetweenTwoStatuses_GiveItToNeither', () => {
    // Nothing shows which of the two it had then.
    expect(stretches(mounted('O.R', yearly({}, PARTIAL, {})))).toEqual([['Allocated', 'solid'], [null, 'dotted'], ['Reserved', 'solid']]);
  });

  it('Stretches_BeforeTheFirstStatusAndAfterTheLast_HaveNoName', () => {
    expect(stretches(mounted('?O.', yearly({}, {}, PARTIAL)))).toEqual([[null, 'dotted'], ['Allocated', 'solid'], [null, 'dotted']]);
    expect(stretches(mounted('??', yearly({}, {})))).toEqual([[null, 'dotted']]);
  });

  it('Stretches_WhereAFullListLacksIt_AreBrokenThereByOneNamedNotListed', () => {
    expect(stretches(mounted('O.O', yearly(...plain(3))))).toEqual([['Allocated', 'solid'], ['Not listed', 'boxed'], ['Allocated', 'solid']]);
  });

  it('Line_WhereAListOfAvailableCallsignsHasIt_CountsThatListAndOneThatDoesNotIsPassedOver', () => {
    expect(line(mounted('O.AO', yearly({}, POOL, POOL, {})))).toEqual(['solid 1x | Allocated 2001', 'solid 1x | Available 2003', 'solid 1x | Allocated 2004']);
  });

  it('Line_WhereAnIncompleteListLacksIt_IsDottedAndTheStatusIsNotSaidAgain', () => {
    const root = mounted('OO.OO', yearly({}, {}, RESERVED_ONLY, {}, {}));
    expect(line(root)).toEqual([
      'solid 2x | Allocated 2001 to 2002',
      'dotted 1x | Not in FOI List 2003 2003! Incomplete: Reserved callsigns only.',
      'solid 2x | 2004 to 2005',
    ]);
    expect(notes(root)).toEqual([]);
  });

  it('Line_WhereOneReasonCoversSeveralLists_GivesItOnceUnderneathWithTheirDates', () => {
    const files = [file('2001-06'), file('2002-05-27', PARTIAL), file('2003-06'), file('2004-06-08', PARTIAL), file('2005-06'), file('2006-06', RESERVED_ONLY), file('2007-06')];
    const root = mounted('O.O.O.O', files);
    expect(line(root).filter((part) => part.startsWith('dotted'))).toEqual([
      'dotted 1x | Not in Ofcom open data 27 May 2002!',
      'dotted 1x | Not in Ofcom open data 8 Jun 2004!',
      'dotted 1x | Not in FOI List 2006-06 Jun 2006! Incomplete: Reserved callsigns only.',
    ]);
    expect(notes(root)).toEqual(['!27 May 2002 and 8 June 2004. Incomplete: published as a partial list.']);
  });

  it('Line_WhereTwoReasonsEachCoverSeveralLists_GivesEachOnce', () => {
    const root = mounted('O....O', yearly({}, PARTIAL, NO_TYPE, PARTIAL, NO_TYPE, {}));
    expect(line(root)[1]).toMatch(/^dotted 4x \| Not in /);
    expect(root.querySelectorAll('.dotted .fileref')).toHaveLength(4);
    expect(notes(root)).toEqual([
      '!2002 and 2004. Incomplete: published as a partial list.',
      '!2003 and 2005. Incomplete: leaves out callsigns with no licence type recorded.',
    ]);
  });

  it('Line_WhereAFullListLacksIt_IsBrokenByABoxAndTheStatusIsSaidAgain', () => {
    expect(line(mounted('OO..OO', yearly(...plain(6))))).toEqual([
      'solid 2x | Allocated 2001 to 2002',
      'boxed 2x | Not listed 2003 to 2004. No reason known.',
      'solid 2x | Allocated 2005 to 2006',
    ]);
  });

  it('Line_WhereOneFullListLacksIt_NamesThatListAndItsSize', () => {
    expect(line(mounted('O.O', yearly(...plain(3))))[1]).toBe('boxed 1x | Not listed No reason known. The publication has 1,000 rows: FOI List 2002 2002');
  });

  it('Line_WhereAListLeavesOutALetterTheCallsignHasNot_DoesNotGiveThatAsTheReason', () => {
    expect(line(mounted('O.O', yearly({}, NO_Z, {})))[1]).toMatch(/^boxed/);
    expect(line(mounted('O.O', yearly({}, NO_Z, {}), { key: 'M7TQZ' }))[1]).toMatch(/^dotted/);
  });

  it('Line_WhereAnIncompleteListIsBesideAFullOneThatLacksItToo_KeepsTheTwoApart', () => {
    expect(line(mounted('O..O', yearly({}, PARTIAL, {}, {}))).map((part) => part.slice(0, 10))).toEqual(['solid 1x |', 'dotted 1x ', 'boxed 1x |', 'solid 1x |']);
  });

  it('Line_ForACallsignGoneFromTheNewestLists_EndsOnTheBox', () => {
    expect(line(mounted('OO..', yearly(...plain(4)))).at(-1)).toMatch(/^boxed 2x \| Not listed/);
  });

  it('Line_WhereTheEarliestListGivesNoStatus_StartsDotted', () => {
    expect(line(mounted('?OO', yearly({}, {}, {})))).toEqual(['dotted 1x | Listed, with no status, in FOI List 2001 2001', 'solid 2x | Allocated 2002 to 2003']);
    expect(line(mounted('--O', yearly({}, {}, {})))[0]).toBe('dotted 2x | Listed, with no status. 2001 to 2002');
  });

  it('Line_WhereOneReleaseGivesAnAllocatedCallsignsLicenceAsLive_IsAllocatedAndUnbroken', () => {
    const twice = ['a.csv', 'b.csv'].map((name) => file('2002-06', { file: name, title: 'List 2002' }));
    for (const both of ['OL', 'LO', 'O?', 'O-']) expect(line(mounted(`O${both}O`, [file('2001-06'), ...twice, file('2003-06')]))).toEqual(['solid 3x | Allocated 2001 to 2003']);
    // The list of publications one by one still gives each part.
    expect(mounted('OOLO', [file('2001-06'), ...twice, file('2003-06')]).querySelector('.files-all')?.textContent).toContain('Allocated in one part of it, and Live in another.');
    // A reserved callsign with a live licence is not what anybody would expect.
    expect(line(mounted('RRLR', [file('2001-06'), ...twice, file('2003-06')]))[1]).toBe('dotted 1x | Reserved in one part of it, and Live in another. FOI List 2002 2002');
  });

  it('Line_WhereTheRowsOfOneListDisagree_IsDottedAndSaysSo', () => {
    expect(line(mounted('O!O', yearly({}, {}, {})))[1]).toBe('dotted 1x | Listed more than once, and the rows do not give the same status. FOI List 2002 2002');
  });

  it('Line_WhereAListHasItWithARegionalLetter_IsDottedAndNotABreak', () => {
    const root = mounted('O.O', yearly({}, {}, {}), { otherwise: { MM7TEE: [1] } });
    expect(line(root)).toEqual(['solid 1x | Allocated 2001', 'dotted 1x | Listed as MM7TEE in FOI List 2002 2002', 'solid 1x | 2003']);
    expect(root.querySelector('.dotted a.cs')?.getAttribute('href')).toBe('callsign.html?c=MM7TEE');
  });

  it('Line_WhereAnEarlierListHasItWithARegionalLetter_StartsThereAndNotAtAnyListBefore', () => {
    const root = mounted('...O', yearly({}, {}, {}, {}), { otherwise: { MM7TEE: [1] } });
    expect(line(root)).toEqual(['dotted 1x | Listed as MM7TEE in FOI List 2002 2002', expect.stringMatching(/^boxed 1x \| .*List 2003/), 'solid 1x | Allocated 2004']);
    // A list that had it in 2002 rules out that it was yet to come in 2003.
    expect(mounted('...O', yearly({}, {}, {}, {}), { otherwise: { MM7TEE: [1] }, start: '2004-01-01' }).querySelector('.files-others')?.textContent).toContain('No reason known');
  });

  it('Line_ToAScreenReader_SaysWhatTheNumbersAndTheLineShow', () => {
    const root = mounted('OO.O', yearly({}, {}, PARTIAL, {}));
    const heard = [...root.querySelectorAll('.publication-line > li')].map((li) => {
      const spoken = li.cloneNode(true) as Element;
      for (const silent of spoken.querySelectorAll('[aria-hidden="true"]')) silent.remove();
      return withoutJune(readingText(spoken).trim());
    });
    expect(heard[0]).toBe('2 publications: 2001 to 2002');
    expect(heard[1]).toMatch(/^1 publication: Not in /);
    expect(heard[2]).toBe('1 publication: 2004');
    // The list is named by its status, and told to be one: a list drawn with
    // no marks may not be taken for a list.
    const list = root.querySelector('.publication-line');
    expect([list?.getAttribute('role'), list?.getAttribute('aria-label')]).toEqual(['list', 'Allocated']);
    expect(mounted('?', yearly({})).querySelector('.publication-line')?.hasAttribute('aria-label')).toBe(false);
  });

  it('Line_WhateverTheHistory_ItsListedPartsAddUpToTheCountInTheHeading', () => {
    const kinds: Part[] = [{}, PARTIAL, {}, POOL, NO_TYPE, {}];
    for (const h of ['OOOOOO', '.O.O.O', 'O....O', '-?!OLR', '.....O', 'O.....', '?.A-.R', 'RRRAOO', '..!..O']) {
      for (const shift of [0, 1, 2, 3, 4, 5]) {
        const root = mounted(h, yearly(...[...kinds.slice(shift), ...kinds.slice(0, shift)]));
        const listed = [...h].filter((mark) => mark !== '.').length;
        const added = [...root.querySelectorAll('.publication-line > li')]
          .filter((li) => li.className !== 'boxed' && !/Not in /.test(li.textContent))
          .reduce((sum, li) => sum + Number(li.querySelector('.count')?.textContent.match(/\d+/)?.[0]), 0);
        expect(added, `${h} ${shift}`).toBe(listed);
        expect(root.querySelector('h2')?.textContent).toContain(listed === 6 ? 'all 6' : `${listed} of the 6`);
      }
    }
  });
});
