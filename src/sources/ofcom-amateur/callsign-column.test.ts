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

  it.each([
    ['every record', (i: number): string => otherCallsign(i)],
    ['half the records', (i: number): string => (i % 2 === 0 ? otherCallsign(i) : '')],
    ['one record in eight', (i: number): string => (i === 3 ? 'G3ZZZ' : '')],
  ])('CallsignColumn_WhenTheTitleIsKnownAndAnotherColumnHoldsCallsignsIn %s_IsRefused', (_share, previous) => {
    // A known title does not settle it by itself. A file with a second column
    // populated by callsigns is a new shape, and taking the titled column for
    // the key was a guess: such a file was once archived as an ordinary
    // publication with one column added.
    const err = refusal(file({ Callsign: callsign, 'Previous callsign': previous, Status: status }));
    expect(err.reason).toBe('several');
    expect(err.message).toMatch(/2 columns hold values shaped like callsigns/);
  });

  // A second column of callsigns that are not written plainly. Each was once
  // archived as an ordinary publication: the other columns were asked whether
  // a value IS a well-formed callsign, and none of these is, though every one
  // plainly holds one. Known answer for each: refused, as two columns.
  const FOREIGN = ['DL1ABC', 'F4XYZ', 'W1AW', 'EA3BCD', 'VK2DEF', 'JA1GHI', 'ON4JKL', 'PA3MNO'];
  it.each([
    ['a portable-style suffix', (i: number): string => `${otherCallsign(i)}/P`],
    ['brackets round each', (i: number): string => `(${otherCallsign(i)})`],
    ['literal quote characters', (i: number): string => `"${otherCallsign(i)}"`],
    ['a list of several', (i: number): string => `${otherCallsign(i)}, ${callsign(i)}`],
    ['a foreign prefix', (i: number): string => FOREIGN[i]],
  ])('CallsignColumn_WhenAnotherColumnHoldsCallsignsWith %s_IsRefused', (_shape, previous) => {
    const err = refusal(file({ Callsign: callsign, 'Previous callsign': previous, Status: status }));
    expect(err.reason).toBe('several');
    expect(err.message).toMatch(/2 columns hold values shaped like callsigns/);
  });

  it.each([
    ['a portable-style suffix', (i: number): string => `${callsign(i)}/P`],
    ['brackets round each', (i: number): string => `(${callsign(i)})`],
    ['a list of several', (i: number): string => `${callsign(i)}, ${otherCallsign(i)}`],
    ['a foreign prefix', (i: number): string => FOREIGN[i]],
  ])('CallsignColumn_WhenTheOnlyCandidateHoldsCallsignsWith %s_IsNotTakenForTheCallsignColumn', (_shape, decorated) => {
    // The looser reading is for noticing a SECOND column. The column records
    // are matched on must hold well-formed callsigns, titled or not.
    expect(refusal(file({ Callsign: decorated, Status: status })).reason).toBe('none');
    expect(refusal(file({ Reference__c: decorated, Status: status })).reason).toBe('none');
  });

  it('CallsignColumn_WhenTheOtherColumnsHoldWhatTheArchivedFilesHold_IsStillTheTitledOne', () => {
    // Dates, a licence number, a product, a status, and an empty column: none
    // is taken to contain a callsign.
    const records = file({
      Callsign: callsign,
      Product__c: product,
      Status: status,
      Issued: (i) => `0${i + 1}/02/2020`,
      Updated: (i) => `2026-12-${10 + i}T09:30:00Z`,
      Licence: (i) => `1-${1000000 + i}`,
      Empty: () => '',
    });
    expect(resolve(records)).toEqual({ column: 'Callsign', identifiedBy: 'title' });
  });

  it('CallsignColumn_WhenTheTitledColumnHoldsSomethingElseAndAnotherHoldsTheCallsigns_IsRefused', () => {
    // A title is the publisher's claim about a column, and the values are what
    // records are matched on. Trusting the title here reported 1 added and 4
    // removed for four unchanged records.
    const err = refusal(file({ Callsign: product, Reference: callsign, Status: status }));
    expect(err.reason).toBe('none');
    expect(err.message).toMatch(/the column titled as the callsign column holds values shaped like callsigns in 0 of 8 records/);
  });

  it('CallsignColumn_WhenTheTitledColumnHoldsNoCallsignsAndNoOtherDoesEither_IsRefused', () => {
    const err = refusal(file({ Callsign: product, Status: status }));
    expect(err.reason).toBe('none');
  });

  it('CallsignColumn_WhenTwoColumnsCarryTheSameKnownTitle_IsRefusedFromTheHeaderAsPublished', () => {
    // Read into records, two columns of one name collapse into the last, so
    // the records show one titled column and nothing amiss: 4 added and 4
    // removed were reported for four unchanged records. The header as
    // published still shows both.
    const records = file({ Callsign: otherCallsign, Status: status });
    const outcome = ((): unknown => {
      try {
        return resolveCallsignColumn(Object.keys(records[0]), records, ['Callsign', 'Callsign', 'Status']);
      } catch (err) {
        return err;
      }
    })();
    expect(outcome).toBeInstanceOf(CallsignColumnUndetermined);
    expect(outcome).toMatchObject({ reason: 'several', message: expect.stringMatching(/2 columns have a title known to mean callsign/) as unknown });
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
