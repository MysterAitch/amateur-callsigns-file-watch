import { describe, it, expect } from 'vitest';
import { comparisonGapNote, publicationComparisonCounts, recomputedComparisonNote } from './build-dataset-pages.ts';

describe('the note beside a recomputed comparison', { tags: ['unit'] }, () => {
  const diff = { previousArchiveKey: '2026-06-23', previousRecordCount: 158_318, unchanged: 0, fieldChanged: 6_259, added: 5_288, removed: 264 };

  it('ComparisonNote_WhenTheFiguresWereRecomputed_SaysSoWhyAndWhatTheStoredSummaryGives', () => {
    expect(recomputedComparisonNote({ diff, recomputed: true, storedChanged: 158_054 })).toBe(
      ' <small>These figures were recomputed from the two raw files when this page was built. The summary stored in <a href="meta.json">meta.json</a> predates counting column changes apart (it gives 158,054 changed), and is kept as it was written.</small>',
    );
  });

  it('ComparisonNote_WhenTheFiguresAreTheStoredOnes_IsEmpty', () => {
    expect(recomputedComparisonNote({ diff, recomputed: false })).toBe('');
  });
});

// The page for 22 September 2026 gave 5,285 callsigns as added since June, when
// 4,553 of them were ones June's list had left out (issue #1307).
describe('the note beside a comparison with a list that leaves callsigns out', { tags: ['unit'] }, () => {
  const whole = {};
  const short = { qualityObservations: [{ coverageAffecting: true }] };

  it('ComparisonGap_WhenThePreviousListLeavesSomeOut_SaysSomeAddedMayOnlyHaveBeenMissing', () => {
    expect(comparisonGapNote('2026-06-23', short, whole)).toBe(
      ' The list of 23 June 2026 is recorded as leaving callsigns out, so some of those added may only have been missing from it.');
  });

  it('ComparisonGap_WhenThisListLeavesSomeOut_SaysSomeRemovedMayOnlyBeMissing', () => {
    expect(comparisonGapNote('2026-09-22', whole, short)).toBe(
      ' This list is recorded as leaving callsigns out, so some of those removed may only be missing from it.');
  });

  it('ComparisonGap_WhenBothLeaveSomeOut_SaysBoth', () => {
    const note = comparisonGapNote('2025-11-11', short, short);
    expect(note).toContain('those added');
    expect(note).toContain('those removed');
  });

  it('ComparisonGap_WhenNeitherIsRecordedAsLeavingAnyOut_SaysNothing', () => {
    expect(comparisonGapNote('2026-06-23', whole, { qualityObservations: [{ coverageAffecting: false }, {}] })).toBe('');
  });
});

// What a publication's page says changed since the previous one, from the
// summary stored at intake. A summary stored before column changes were counted
// apart has no column fields, and must read as it always did.

describe('the comparison line of a publication page', { tags: ['unit'] }, () => {
  const stored = { previousArchiveKey: '2026-06-23', previousRecordCount: 158_318 };

  it('ComparisonLine_WhenTheSummaryPredatesTheColumnCounts_ReadsAsItDidBefore', () => {
    // The shape of every summary stored up to and including 24 December 2026.
    expect(publicationComparisonCounts({ ...stored, unchanged: 149_174, fieldChanged: 9_431, added: 1_049, removed: 4_737 }))
      .toBe('1,049 added, 4,737 removed, 9,431 changed.');
  });

  it('ComparisonLine_WhenTheColumnsAreThePreviousOnes_SaysNothingAboutColumns', () => {
    expect(publicationComparisonCounts({ ...stored, unchanged: 149_174, columnSetChangedOnly: 0, fieldChanged: 9_431, added: 1_049, removed: 4_737, columnsAdded: [], columnsRemoved: [] }))
      .toBe('1,049 added, 4,737 removed, 9,431 changed.');
  });

  it('ComparisonLine_WhenAColumnWasAdded_SaysHowManyRecordsDifferOnlyInThatAndNamesIt', () => {
    expect(publicationComparisonCounts({
      ...stored, unchanged: 0, columnSetChangedOnly: 151_795, fieldChanged: 6_259, added: 5_288, removed: 264,
      columnsAdded: ['Licence_Version.Licence_Issued_Date__c'], columnsRemoved: [],
    })).toBe('5,288 added, 264 removed, 6,259 changed. A further 151,795 differ only in the columns published: <code>Licence_Version.Licence_Issued_Date__c</code> added.');
  });

  it('ComparisonLine_WhenColumnsWereAddedAndRemoved_NamesBoth', () => {
    expect(publicationComparisonCounts({
      ...stored, unchanged: 0, columnSetChangedOnly: 2, fieldChanged: 1, added: 0, removed: 0,
      columnsAdded: ['Status', 'Issued'], columnsRemoved: ['Status__c'],
    })).toBe('0 added, 0 removed, 1 changed. A further 2 differ only in the columns published: <code>Status</code>, <code>Issued</code> added; <code>Status__c</code> removed.');
  });

  it('ComparisonLine_WhenAColumnWasRemoved_NamesIt', () => {
    expect(publicationComparisonCounts({
      ...stored, unchanged: 0, columnSetChangedOnly: 1, fieldChanged: 0, added: 0, removed: 0,
      columnsAdded: [], columnsRemoved: ['Type__c'],
    })).toBe('0 added, 0 removed, 0 changed. A further 1 differs only in the columns published: <code>Type__c</code> removed.');
  });

  it('ComparisonLine_WhenAColumnNameCarriesMarkup_ShowsItAsText', () => {
    // A column name is the publisher's text and lands in the page's HTML.
    const line = publicationComparisonCounts({
      ...stored, unchanged: 0, columnSetChangedOnly: 1, fieldChanged: 0, added: 0, removed: 0,
      columnsAdded: ['<img src=x onerror=alert(1)>&"\''], columnsRemoved: [],
    });
    expect(line).not.toMatch(/<img/);
    expect(line).toContain('<code>&lt;img src=x onerror=alert(1)&gt;&amp;');
    expect(line.replace(/<\/?code>/g, '')).not.toMatch(/[<>"']/);
  });
});
