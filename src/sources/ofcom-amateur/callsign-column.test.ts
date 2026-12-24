import { describe, it, expect } from 'vitest';
import { CallsignColumnUndetermined, resolveCallsignColumn } from './callsign-column.ts';

// Which column of a publication holds the callsigns: by its title where the
// title is known, otherwise by its values, and never by its position. Each
// constructed file has its answer recorded beside it.

type Row = Record<string, string>;

const CALLSIGNS = ['G0AAA', 'M7ABC', '2E0XYZ', 'M0BBB', 'G4CCC', 'MM0DDD', 'M6EEE', 'G8FFF'];

// A file of eight records: `columns` gives each column's value for row i.
function file(columns: Record<string, (i: number) => string>): Row[] {
  return CALLSIGNS.map((_, i) => Object.fromEntries(Object.entries(columns).map(([name, value]) => [name, value(i)])));
}
const callsign = (i: number): string => CALLSIGNS[i];
const otherCallsign = (i: number): string => CALLSIGNS[(i + 1) % CALLSIGNS.length];
const product = (): string => 'Amateur Full Radio Licence';
const status = (i: number): string => (i % 2 === 0 ? 'Allocated' : 'Available');

function resolve(records: Row[]): ReturnType<typeof resolveCallsignColumn> {
  return resolveCallsignColumn(Object.keys(records[0]), records);
}
function refusal(records: Row[]): CallsignColumnUndetermined {
  try {
    resolve(records);
  } catch (err) {
    if (err instanceof CallsignColumnUndetermined) return err;
    throw err;
  }
  throw new Error('a callsign column was determined');
}

describe('finding the callsign column of a publication', { tags: ['unit'] }, () => {
  it('CallsignColumn_WhenOneTitleIsKnown_IsThatColumnWhereverItStands', () => {
    expect(resolve(file({ Product__c: product, Callsign: callsign, Status: status })))
      .toEqual({ column: 'Callsign', identifiedBy: 'title' });
    expect(resolve(file({ Value__c: callsign, Status__c: status })))
      .toEqual({ column: 'Value__c', identifiedBy: 'title' });
  });

  it.each([
    ['in lower case', 'callsign'],
    ['with a trailing space', 'Callsign '],
    ['with a byte-order mark', '\uFEFFCallsign'],
    ['in capitals with spaces around it', '  CALL SIGN '],
  ])('CallsignColumn_WhenAKnownTitleIsSpelt %s_IsStillKnownByItsTitle', (_how, title) => {
    // The download check accepts any header containing "callsign" in any case,
    // so a title differing only in case or spacing reaches this point. The
    // column is returned as the file spells it, so records can still be read.
    expect(resolve(file({ [title]: callsign, Status: status }))).toEqual({ column: title, identifiedBy: 'title' });
  });

  it('CallsignColumn_WhenTheTitleIsKnownAndAnotherColumnAlsoHoldsCallsigns_IsTheTitledOne', () => {
    // The bound of the value check: one known title settles it, and the other
    // columns are not read.
    expect(resolve(file({ Callsign: callsign, Previous_Callsign__c: otherCallsign, Status: status })))
      .toEqual({ column: 'Callsign', identifiedBy: 'title' });
  });

  it('CallsignColumn_WhenTheTitleIsUnknownAndOneColumnHoldsCallsigns_IsFoundByItsValues', () => {
    // Callsign__c contains "callsign", so the download check lets it through,
    // and it is no title the registry holds.
    expect(resolve(file({ Product__c: product, Callsign__c: callsign, Status: status })))
      .toEqual({ column: 'Callsign__c', identifiedBy: 'values' });
  });

  it('CallsignColumn_WhenTheTitleIsUnknownAndTwoColumnsHoldCallsigns_IsRefused', () => {
    const err = refusal(file({ Callsign__c: callsign, Previous_Callsign__c: otherCallsign, Status: status }));
    expect(err.reason).toBe('several');
    expect(err.message).toMatch(/2 columns hold values shaped like callsigns/);
  });

  it('CallsignColumn_WhenASecondCallsignColumnIsMostlyBlank_IsStillRefused', () => {
    // One record in eight has a previous callsign. That column is populated by
    // callsigns all the same, and nothing here can say which is the key.
    const err = refusal(file({ Callsign__c: callsign, Previous_Callsign__c: (i) => (i === 3 ? 'G3ZZZ' : ''), Status: status }));
    expect(err.reason).toBe('several');
  });

  it('CallsignColumn_WhenTwoTitlesAreKnown_IsRefusedWhicheverComesFirst', () => {
    // Taking the first known title gave 3 added and 3 removed for three
    // unchanged records when the two columns swapped places between files.
    for (const records of [
      file({ Value: otherCallsign, Callsign: callsign, Status: status }),
      file({ Callsign: callsign, Value: otherCallsign, Status: status }),
    ]) {
      const err = refusal(records);
      expect(err.reason).toBe('several');
      expect(err.message).toMatch(/2 columns have a title known to mean callsign/);
    }
  });

  it('CallsignColumn_WhenNoColumnHoldsCallsigns_IsRefused', () => {
    const err = refusal(file({ Licence: product, Status: status, Issued: () => '01/02/2020' }));
    expect(err.reason).toBe('none');
    expect(err.message).toMatch(/no column has a known title, and none holds values shaped like callsigns/);
  });

  it('CallsignColumn_WhenTheOnlyCallsignShapedColumnIsHalfOtherThings_IsRefused', () => {
    // Four records in eight: far below what any real publication's callsign
    // column measures, so it is not taken for one.
    const err = refusal(file({ Reference: (i) => (i < 4 ? CALLSIGNS[i] : `REF-${i}-not-a-callsign`), Status: status }));
    expect(err.reason).toBe('none');
    expect(err.message).toMatch(/4 of 8 records/);
  });

  it('CallsignColumn_WhenOneOtherValueHappensToBeShapedLikeACallsign_IsRefused', () => {
    // Strict on purpose: across the ten archived files no other column holds a
    // single callsign-shaped value, so one is a reason to stop and look.
    const err = refusal(file({ Callsign__c: callsign, Notes: (i) => (i === 5 ? 'M0BBB' : 'none') }));
    expect(err.reason).toBe('several');
  });

  it('CallsignColumnRefusal_Message_CountsColumnsAndQuotesNoneOfThePublishersText', () => {
    // The message reaches a phone and a log. Titles and values are the
    // publisher's, so it carries counts.
    const err = refusal(file({ 'Odd<title>': callsign, 'Other"title': otherCallsign }));
    expect(err.message).not.toMatch(/Odd|Other|G0AAA/);
  });
});
