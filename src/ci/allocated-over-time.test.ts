import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { allocatedOverTime, type ListedFile } from './allocated-over-time.ts';

// How many callsigns of each series were allocated in each list held. The
// archive here is made up, so every answer is known; that the real lists give
// the figures counted apart from this code is in
// build-callsign-shards.corpus.test.ts.
//
// Test names follow Subject_Scenario_Outcome.

/** An archive of files released on request, by release name: what its meta.json records, and its rows. */
function archiveOf(releases: Record<string, { meta?: object; rows: string[]; file?: string }>): string {
  const archive = fs.mkdtempSync(path.join(os.tmpdir(), 'allocated-'));
  for (const [entry, { meta = {}, rows, file = 'normalised.csv' }] of Object.entries(releases)) {
    const dir = path.join(archive, 'foi', entry);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta));
    fs.writeFileSync(path.join(dir, file), ['callsign,status', ...rows, ''].join('\n'));
  }
  return archive;
}

const listed = (entry: string, vintage: string | null, over: Partial<ListedFile> = {}): ListedFile =>
  ({ lane: 'foi', entry, vintage, file: 'normalised.csv', classes: ['register-snapshot'], ...over });

const seen = (points: ReturnType<typeof allocatedOverTime>) => points.map((p) => [p.date, Object.fromEntries(p.counts)]);

const leavesOut = (over: object = {}) => ({ qualityObservations: [{ observedAt: '2026-12-30', statement: 'Some are missing.', evidence: 'Counted.', coverageAffecting: true, leavesOut: { what: 'some', ...over } }] });

describe('allocatedOverTime - each list counted by series', { tags: ['unit'] }, () => {
  it('AllocatedOverTime_FromListsWithAKnownAnswer_CountsOnlyAllocatedCallsignsOldestListFirst', () => {
    const archive = archiveOf({
      later: { rows: ['M7TEE,Allocated', 'M7TQQ,Allocated', '2E0TQQ,Allocated', '20TQR,Allocated', 'M/K1ZZ,Allocated', 'TOTAL,Allocated'] },
      earlier: { rows: ['M7TEE,Allocated', 'M7TQQ,Reserved', 'M7TQR,Available', 'M7TQS,', 'M7TQT,Forbidden', 'M7TQU,Quarantine'] },
    });
    expect(seen(allocatedOverTime([listed('later', '2024-05-06'), listed('earlier', '2023-01')], archive))).toEqual([
      ['2023-01', { M7: 1 }],
      // With and without a regional letter, a callsign is in the one series. A
      // visitor's callsign and an entry that is no callsign are in none.
      ['2024-05-06', { M7: 2, 20: 2 }],
    ]);
  });

  it('AllocatedOverTime_WhenAListRepeatsACallsign_CountsItOnce', () => {
    // The list of 11 November 2025 repeats 217 of them, which would show as a
    // rise that never happened.
    const archive = archiveOf({ repeats: { rows: ['M7TEE,Allocated', 'M7TEE,Allocated', 'M7TEE ,Allocated', 'MM7TEE,Allocated', 'M7TQQ,Allocated', 'M6TEE,Allocated'] } });
    expect(seen(allocatedOverTime([listed('repeats', '2025-11-11')], archive))).toEqual([['2025-11-11', { M7: 2, M6: 1 }]]);
  });

  it('AllocatedOverTime_WhereAllocatedEntriesAreInNoSeries_SaysHowManyWereNotCounted', () => {
    const archive = archiveOf({ odd: { rows: ['M7TEE,Allocated', 'M/K1ZZ,Allocated', '#REF!,Allocated', '#REF!,Allocated', 'GB1TQQ,Allocated', 'TOTAL,Reserved'] } });
    expect(allocatedOverTime([listed('odd', '2021-01')], archive)).toEqual([{ date: '2021-01', lane: 'foi', entry: 'odd', counts: new Map([['M7', 1]]), inNoSeries: 4 }]);
  });

  it('AllocatedOverTime_WhenAListIsKnownToLackAllocatedCallsigns_LeavesTheListOut', () => {
    const rows = ['M7TEE,Allocated'];
    const archive = archiveOf({
      whole: { rows },
      gap: { rows, meta: leavesOut() },
      part: { rows, meta: { intendedCoverage: { complete: false, scopeNotes: 'Foundation callsigns only' } } },
      onlyReservedMissing: { rows, meta: leavesOut({ everyAllocated: true }) },
      onlyAllocated: { rows, meta: { intendedCoverage: { complete: false, scopeNotes: 'Allocated callsigns only', everyAllocated: true } } },
      twoFaults: { rows, meta: { intendedCoverage: { complete: false, scopeNotes: 'Allocated callsigns only', everyAllocated: true }, ...leavesOut() } },
    });
    const files = ['whole', 'gap', 'part', 'onlyReservedMissing', 'onlyAllocated', 'twoFaults'].map((entry, i) => listed(entry, `2024-0${i + 1}`));
    expect(allocatedOverTime(files, archive).map((p) => p.entry)).toEqual(['whole', 'onlyReservedMissing', 'onlyAllocated']);
  });

  it('AllocatedOverTime_WhenAFileIsNotAListOfWhatIsAllocated_LeavesTheFileOut', () => {
    const archive = archiveOf({
      reserved: { rows: ['M7TQQ,Reserved'] },
      // Live licences, in the second file of a release whose first is a list.
      licences: { rows: ['M7TQQ,Live'] },
      undated: { rows: ['M7TEE,Allocated'] },
      other: { rows: ['M7TEE,Allocated'] },
    });
    expect(allocatedOverTime([listed('reserved', '2024-01'), listed('licences', '2024-02'), listed('undated', null), listed('other', '2024-03', { classes: ['available-pool'] })], archive)).toEqual([]);
  });

  it('AllocatedOverTime_WhenTheFactsAreNotOnesItKnows_Refuses', () => {
    // A status nobody has described may mean allocated under another name.
    expect(() => allocatedOverTime([listed('odd', '2024-01')], archiveOf({ odd: { rows: ['M7TEE,Allocated', 'M7TQQ,In use'] } }))).toThrow(/odd.*In use/);
    // And if no row says Allocated, the list must not just be passed over.
    expect(() => allocatedOverTime([listed('odd', '2024-01')], archiveOf({ odd: { rows: ['M7TEE,allocated', 'M7TQQ,Reserved'] } }))).toThrow(/odd.*"allocated"/);
    // Two lists in one release would be two rows of one name and one date.
    const archive = archiveOf({ twice: { rows: ['M7TEE,Allocated'] } });
    expect(() => allocatedOverTime([listed('twice', '2024-01'), listed('twice', '2024-01')], archive)).toThrow(/twice/);
  });

  it('AllocatedOverTime_FromAPublishedListWithNoStartDates_ReadsTheFileAsOfcomPublishedIt', () => {
    const archive = fs.mkdtempSync(path.join(os.tmpdir(), 'allocated-'));
    fs.mkdirSync(path.join(archive, '2022-05-30'));
    fs.writeFileSync(path.join(archive, '2022-05-30', 'meta.json'), '{"files":{"raw.csv":{}}}');
    fs.writeFileSync(path.join(archive, '2022-05-30', 'raw.csv'), 'Value,Status,Type\nM7TEE,Allocated,Call Sign - Amateur\nM7TQQ,Reserved,Call Sign - Amateur\n');
    expect(seen(allocatedOverTime([listed('2022-05-30', '2022-05-30', { lane: 'open-data', file: null })], archive))).toEqual([['2022-05-30', { M7: 1 }]]);
  });
});
