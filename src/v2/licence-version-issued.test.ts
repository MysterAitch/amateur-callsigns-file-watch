import { describe, it, expect, beforeAll } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { emitEventDateClaims, emitLedger, eventDatePredicate, eventKindForDateOutput, eventKindOf, type Claim, type SourceObservationSet } from './claim.ts';
import { defaultArchiveDir, loadOpenDataRegisterSource } from './collectors/open-data-register.ts';
import { explain } from './explain.ts';
import { cleanedCallsign, loadReferenceData } from '../sources/ofcom-amateur/components.ts';
import { DATE_OUTPUT_BY_RAW_HEADER, mappingForVariant } from '../sources/ofcom-amateur/normalise.ts';
import { parseJsonObject } from '../shared/json-shape.ts';

// Ofcom's lists have given an issued date for each licence version since
// September 2026 (issue #1089). It is carried as a dated event of its own kind
// and stays out of the canonical columns. Read here from the published files,
// with the figures measured from them before this was written.
const HEADER = 'Licence_Version.Licence_Issued_Date__c';
const KIND = 'licence-version-issued';
const START = 'licence-version-original-start';

describe('licence issued date in the open-data lists (issue #1089)', { tags: ['data-validity'] }, () => {
  const load = (key: string): SourceObservationSet => {
    const metaPath = path.join(defaultArchiveDir(), key, 'meta.json');
    const meta = parseJsonObject(fs.readFileSync(metaPath, 'utf8'), metaPath) as unknown as Parameters<typeof loadOpenDataRegisterSource>[2];
    return loadOpenDataRegisterSource(defaultArchiveDir(), key, meta);
  };
  // The dates of each kind that one list gives a callsign.
  const daysByCallsign = (claims: readonly Claim[], kind: string): Map<string, string[]> => {
    const days = new Map<string, string[]>();
    for (const claim of claims) {
      if (claim.predicate !== eventDatePredicate(kind)) continue;
      const key = cleanedCallsign(claim.rawSubject);
      days.set(key, [...(days.get(key) ?? []), claim.object]);
    }
    return days;
  };

  let september: SourceObservationSet;
  let december: SourceObservationSet;
  let septemberClaims: Claim[];
  let decemberClaims: Claim[];
  beforeAll(() => {
    september = load('2026-09-22');
    december = load('2026-12-24');
    septemberClaims = emitEventDateClaims(september);
    decemberClaims = emitEventDateClaims(december);
  }, 120_000);

  it('IssuedDate_InTheSeptemberAndDecemberLists_IsCarriedForEveryRowThatGivesOne', () => {
    const issued = (claims: readonly Claim[]): Claim[] => claims.filter(claim => claim.predicate === eventDatePredicate(KIND));
    expect(issued(septemberClaims)).toHaveLength(105_321);
    expect(issued(decemberClaims)).toHaveLength(105_890);
    expect(issued(decemberClaims).filter(claim => claim.object.startsWith('2024-'))).toHaveLength(92_708);
  });

  it('IssuedDate_ForM7TEE_IsKeptApartFromTheOriginalStart', () => {
    expect(daysByCallsign(decemberClaims, KIND).get('M7TEE')).toEqual(['2024-06-18']);
    expect(daysByCallsign(decemberClaims, START).get('M7TEE')).toEqual(['2018-10-18']);
    expect(decemberClaims.some(claim => claim.predicate === eventDatePredicate('licence-issued'))).toBe(false);
  });

  it('IssuedDate_OneDayBeforeTheOriginalStart_IsCarriedAsGivenBesideIt', () => {
    const issued = daysByCallsign(decemberClaims, KIND);
    const starts = daysByCallsign(decemberClaims, START);
    const dayAfter = (day: string): string => new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10);
    const earlier = [...issued].filter(([callsign, days]) => days.some(day => (starts.get(callsign) ?? []).some(start => day < start)));
    expect(earlier.map(([callsign]) => callsign).sort()).toEqual(['M0OLV', 'M0XEB', 'M7HGH', 'M7OWU', 'M7WNW', 'M9KLV']);
    for (const [callsign, days] of earlier) expect(days.map(dayAfter)).toEqual(starts.get(callsign));
  });

  it('IssuedDate_WhereARowGivesNoOtherDate_IsStillCarried', () => {
    const dated = septemberClaims.filter(claim => cleanedCallsign(claim.rawSubject) === 'M0TXB');
    expect(dated.map(claim => [eventKindOf(claim.predicate), claim.object])).toEqual([[KIND, '2026-08-24']]);
  });

  it('IssuedDate_OnReservedRows_IsCarriedAsGiven', () => {
    const given = (list: SourceObservationSet): number => list.rows.filter(row => row['Status'] === 'Reserved' && (row[HEADER] ?? '').trim() !== '').length;
    expect(given(september)).toBe(6);
    expect(given(december)).toBe(0);
    const reserved = new Set(september.rows.flatMap((row, ordinal) => (row['Status'] === 'Reserved' && row[HEADER] !== '' ? [ordinal] : [])));
    expect(septemberClaims.filter(claim => claim.predicate === eventDatePredicate(KIND) && reserved.has(claim.provenance.ordinal))).toHaveLength(6);
  });

  it('IssuedDate_WhenExplained_LeadsBackToTheCellItWasReadFrom', () => {
    const only: SourceObservationSet = { ...december, rows: december.rows.filter(row => row['Callsign'] === 'M7TEE'), lineNumbers: undefined };
    const ledger = [...emitLedger(only, loadReferenceData())];
    const claim = ledger.find(candidate => candidate.predicate === eventDatePredicate(KIND));
    if (claim === undefined) throw new Error('no issued date claim for M7TEE');
    const working = JSON.stringify(explain(claim, ledger, loadReferenceData()));
    expect(working).toContain(HEADER);
    expect(working).toContain('18/06/2024');
    expect(working).toContain('Ofcom has not said what this date is');
  });

  it('IssuedDateHeader_InTheSharedRegistries_HasAnOutputOfItsOwnAndNoCanonicalColumn', () => {
    expect(mappingForVariant('v2026-licence-issued-date')?.[HEADER]).toBeNull();
    const output = DATE_OUTPUT_BY_RAW_HEADER.get(HEADER);
    expect(output).toBe('licence_version_issued_date');
    expect(eventKindForDateOutput(output ?? '')).toBe(KIND);
  });
});
