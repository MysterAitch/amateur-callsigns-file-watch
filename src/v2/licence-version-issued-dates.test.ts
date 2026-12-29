import { describe, it, expect } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { EVENT_DATE_RULE, LISTED_PREDICATE, eventDatePredicate, type Claim } from './claim.ts';
import { fillIssuedDates, issuedDatesFromArchive, issuedDatesIn } from './licence-version-issued-dates.ts';

// The table that makes Ofcom's issued date searchable (issue #1089).

const provenance = { sourceFile: 'opendata/2099-01-01/raw.csv', ordinal: 0, vintage: '2099-01-01' };
const dated = (rawSubject: string, kind: string, object: string): Claim =>
  ({ layer: 'derived', rawSubject, predicate: eventDatePredicate(kind), object, provenance, rule: EVENT_DATE_RULE });

describe('issued dates as a table', { tags: ['unit'] }, () => {
  it('IssuedDates_InAListWithOtherDates_AreTheOnlyOnesTakenAndAreInOrder', () => {
    const claims: Claim[] = [
      { layer: 'raw', rawSubject: 'M7TEE', predicate: LISTED_PREDICATE, object: '', provenance },
      dated('M7TEE', 'licence-version-issued', '2024-06-18'),
      dated('M7TEE', 'licence-version-original-start', '2018-10-18'),
      dated('G6 FMU', 'licence-version-issued', '2024-02-01'),
    ];
    expect(issuedDatesIn(claims)).toEqual([
      { callsign: 'G6 FMU', issuedDate: '2024-02-01' },
      { callsign: 'M7TEE', issuedDate: '2024-06-18' },
    ]);
  });

  it('IssuedDatesTable_WhenSearchedByTheCleanedKey_FindsACallsignWrittenWithASpace', () => {
    const db = new DatabaseSync(':memory:');
    try {
      const rows = fillIssuedDates(db, [
        { key: '2099-01-01', issuedDates: [{ callsign: 'G6 FMU', issuedDate: '2024-02-01' }] },
        { key: '2099-02-01', issuedDates: [{ callsign: 'G6FMU', issuedDate: '2025-02-01' }] },
        // A list from before the column was given.
        { key: '2098-01-01', issuedDates: [] },
      ]);
      expect(rows).toBe(2);
      // Searching by callsign or by day must not read the whole table: the
      // database is fetched in pieces over the network.
      for (const where of ["cleaned = 'G6FMU'", "callsign = 'G6FMU'", "licence_version_issued_date = '2025-02-01'"]) {
        const plan = db.prepare(`EXPLAIN QUERY PLAN SELECT * FROM licence_version_issued_dates WHERE ${where}`).all();
        expect(plan.map(step => String(step.detail)).join(' '), where).toContain('USING INDEX');
      }
      const found = db.prepare("SELECT dataset, callsign, licence_version_issued_date AS day FROM licence_version_issued_dates WHERE cleaned = 'G6FMU' ORDER BY dataset").all();
      expect(found.map(row => ({ ...row }))).toEqual([
        { dataset: '2099-01-01', callsign: 'G6 FMU', day: '2024-02-01' },
        { dataset: '2099-02-01', callsign: 'G6FMU', day: '2025-02-01' },
      ]);
    } finally {
      db.close();
    }
  });
});

describe('issued dates in the published lists', { tags: ['data-validity'] }, () => {
  it('IssuedDates_FromThePublishedLists_AreHeldForTheTwoListsThatGiveThem', { timeout: 120_000 }, () => {
    const byList = new Map(issuedDatesFromArchive(['2026-06-23', '2026-09-22', '2026-12-24']).map(list => [list.key, list.issuedDates]));
    expect(byList.get('2026-06-23')).toEqual([]);
    expect(byList.get('2026-09-22')).toHaveLength(105_321);
    expect(byList.get('2026-12-24')).toHaveLength(105_890);
    expect(byList.get('2026-12-24')?.find(row => row.callsign === 'M7TEE')).toEqual({ callsign: 'M7TEE', issuedDate: '2024-06-18' });
  });
});
