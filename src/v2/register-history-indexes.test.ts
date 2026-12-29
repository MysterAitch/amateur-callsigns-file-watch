import { describe, it, expect } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { fillIssuedDates } from './licence-version-issued-dates.ts';
import { indexRegisterHistory } from './register-history-indexes.ts';

// The steps SQLite would take for a query, over tables indexed as both query
// databases index them. It picks an index from the definitions alone, because
// neither database stores statistics, so empty tables give the real answer.
function planFor(sql: string): string[] {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('CREATE TABLE register_history (dataset TEXT, cleaned TEXT, callsign TEXT, status TEXT)');
    indexRegisterHistory(db);
    fillIssuedDates(db, []);
    return db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map(step => String(step.detail));
  } finally {
    db.close();
  }
}

describe('Looking things up in register_history', { tags: ['unit'] }, () => {
  it.each([
    ['one callsign', "i.callsign = 'M7TEE'"],
    ['one day', "i.licence_version_issued_date = '2024-06-18'"],
    ['every issued date', '1 = 1'],
  ])('RegisterHistory_WhenJoinedToTheIssuedDatesOf_%s_FindsEachRowWithoutReadingAWholeList', (_what, where) => {
    const plan = planFor(`SELECT * FROM licence_version_issued_dates i
      JOIN register_history h ON h.callsign = i.callsign AND h.dataset = i.dataset WHERE ${where}`);
    expect(plan).toContain('SEARCH h USING INDEX idx_register_history_callsign (callsign=? AND dataset=?)');
  });

  it('RegisterHistory_WhenAskedWhetherACallsignIsInAList_FindsTheRowWithoutReadingAWholeList', () => {
    const plan = planFor(`SELECT COUNT(*) FROM licence_version_issued_dates i
      WHERE NOT EXISTS (SELECT 1 FROM register_history h WHERE h.callsign = i.callsign AND h.dataset = i.dataset)`);
    expect(plan.filter(step => step.includes('callsign=? AND dataset=?'))).toHaveLength(1);
  });

  it.each([
    ['callsign', "callsign = 'M7TEE'"],
    ['cleaned', "cleaned = 'M7TEE'"],
    ['dataset', "dataset = '2026-12-24'"],
  ])('RegisterHistory_WhenLookedUpBy_%s_UsesAnIndex', (column, where) => {
    expect(planFor(`SELECT * FROM register_history WHERE ${where}`))
      .toEqual([`SEARCH register_history USING INDEX idx_register_history_${column} (${column}=?)`]);
  });
});
