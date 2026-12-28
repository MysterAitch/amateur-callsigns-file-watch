import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import {
  appendTable,
  parseHistoryCsv,
  parseHistoryMeta,
  tableAsOf,
  toHistoryCsv,
  toHistoryMetaJson,
  type HistoryRow,
  type SccHistory,
  type TableCopy,
} from './history.ts';
import { SCC_CSV_PATH, SCC_META_PATH, historyPathsFor, readCommittedRows } from './fetch-scc.ts';
import { parseJsonObject } from '../../shared/json-shape.ts';

const EMPTY: SccHistory = { tables: [], rows: [] };
const URL = 'https://www.rsgbcc.org/hf/information/scc.shtml';

function copy(fetched: string, updated: string, rows: [string, string, string][]): TableCopy {
  return { fetched, updated, url: URL, rows: rows.map(([scc_code, base_callsign, status]) => ({ scc_code, base_callsign, status })) };
}

const JULY = copy('2026-07-17', '2026-06-15', [['G0A', 'M7TEE', 'Issued'], ['G0B', '', 'Available']]);
const AUGUST = copy('2026-08-01', '2026-07-20', [['G0A', 'M7TEE', 'Issued'], ['G0B', 'M7TEE', 'Issued']]);

const codesOf = (rows: HistoryRow[], fetched: string): string[] => rows.filter((r) => r.fetched === fetched).map((r) => r.scc_code);

describe('history of the special contest callsign table', { tags: ['unit'] }, () => {
  it('History_FromTheFirstCopy_HoldsEveryRowOfIt', () => {
    const history = appendTable(EMPTY, JULY);
    expect(history.tables).toEqual([{ fetched: '2026-07-17', updated: '2026-06-15', url: URL, rowCount: 2 }]);
    expect(codesOf(history.rows, '2026-07-17')).toEqual(['G0A', 'G0B']);
  });

  it('History_GivenALaterCopy_GainsOnlyTheRowsThatDiffer', () => {
    const history = appendTable(appendTable(EMPTY, JULY), AUGUST);
    expect(history.tables.length).toBe(2);
    expect(history.rows.filter((r) => r.fetched === '2026-08-01')).toEqual([
      { fetched: '2026-08-01', scc_code: 'G0B', base_callsign: 'M7TEE', status: 'Issued' },
    ]);
  });

  it('History_WhenACodeIsIssuedAgainstAnotherCallsign_RecordsItThoughTheStatusIsTheSame', () => {
    const moved = copy('2026-08-01', '2026-07-20', [['G0A', 'M7TEF', 'Issued'], ['G0B', '', 'Available']]);
    expect(codesOf(appendTable(appendTable(EMPTY, JULY), moved).rows, '2026-08-01')).toEqual(['G0A']);
  });

  it('History_WhenACodeLeavesTheTableAndReturns_SaysBoth', () => {
    const without = copy('2026-08-01', '2026-07-20', [['G0A', 'M7TEE', 'Issued']]);
    const back = copy('2026-09-01', '2026-08-05', [['G0A', 'M7TEE', 'Issued'], ['G0B', '', 'Available']]);
    const gone = appendTable(appendTable(EMPTY, JULY), without);
    expect(gone.rows.at(-1)).toEqual({ fetched: '2026-08-01', scc_code: 'G0B', base_callsign: '', status: '' });
    expect([...tableAsOf(gone, '2026-08-01').keys()]).toEqual(['G0A']);
    // Still gone in a further copy without it: nothing more to say.
    const stillGone = appendTable(gone, copy('2026-08-20', '2026-08-02', [['G0A', 'M7TEE', 'Issued']]));
    expect(codesOf(stillGone.rows, '2026-08-20')).toEqual([]);
    expect(codesOf(appendTable(gone, back).rows, '2026-09-01')).toEqual(['G0B']);
  });

  it('History_ReadBackAtEachCopy_GivesThatCopyWhole', () => {
    const history = appendTable(appendTable(EMPTY, JULY), AUGUST);
    for (const original of [JULY, AUGUST]) {
      expect([...tableAsOf(history, original.fetched).values()]).toEqual(original.rows);
    }
  });

  it('History_GivenACopyNoLaterThanTheLast_Refuses', () => {
    const history = appendTable(EMPTY, AUGUST);
    expect(() => appendTable(history, JULY)).toThrow(/2026-07-17.*2026-08-01/);
    expect(() => appendTable(history, AUGUST)).toThrow(/2026-08-01/);
  });

  it('History_GivenALaterCopyOfAnEarlierTable_Refuses', () => {
    // Fetched later but dated earlier: the publisher went back, or a stale copy
    // was served. Either way the order of the changes can no longer be told.
    const stale = copy('2026-09-01', '2026-06-15', JULY.rows.map((r) => [r.scc_code, r.base_callsign, r.status]));
    expect(() => appendTable(appendTable(EMPTY, AUGUST), stale)).toThrow(/2026-06-15.*2026-07-20/);
  });

  it('History_WhenTheTableChangesWithoutANewDate_KeepsBothCopiesApart', () => {
    const undated = copy('2026-08-01', '2026-06-15', [['G0A', 'M7TEE', 'Issued'], ['G0B', 'M7TEE', 'Issued']]);
    const history = appendTable(appendTable(EMPTY, JULY), undated);
    expect(history.tables.map((t) => t.updated)).toEqual(['2026-06-15', '2026-06-15']);
    expect(codesOf(history.rows, '2026-08-01')).toEqual(['G0B']);
  });

  it('History_WrittenAndReadBack_IsTheSame', () => {
    const history = appendTable(appendTable(EMPTY, JULY), AUGUST);
    expect({ rows: parseHistoryCsv(toHistoryCsv(history.rows), 'x.csv'), tables: parseHistoryMeta(toHistoryMetaJson(history.tables), 'x.json') }).toEqual(history);
  });

  it('HistoryFile_WithAnotherShape_IsRefusedByName', () => {
    expect(() => parseHistoryCsv('scc_code,fetched\nG0A,2026-07-17\n', 'x.csv')).toThrow(/x\.csv/);
    expect(() => parseHistoryCsv('fetched,scc_code,base_callsign,status\n2026-07-17,G0A,Issued\n', 'x.csv')).toThrow(/x\.csv/);
    expect(() => parseHistoryMeta('{"tables":[{"fetched":"July"}]}', 'x.json')).toThrow(/x\.json/);
  });
});

describe('committed history of the special contest callsign table', { tags: ['data-validity'] }, () => {
  const paths = historyPathsFor(SCC_CSV_PATH);
  const history: SccHistory = {
    rows: parseHistoryCsv(fs.readFileSync(paths.csv, 'utf8'), paths.csv),
    tables: parseHistoryMeta(fs.readFileSync(paths.meta, 'utf8'), paths.meta),
  };

  it('CommittedHistory_AtItsNewestCopy_IsTheCommittedTable', () => {
    const newest = history.tables[history.tables.length - 1];
    const committed = readCommittedRows(SCC_CSV_PATH).map(({ scc_code, base_callsign, status }) => ({ scc_code, base_callsign, status }));
    expect(committed.length).toBeGreaterThan(0);
    expect([...tableAsOf(history, newest.fetched).values()].sort((a, b) => a.scc_code.localeCompare(b.scc_code))).toEqual(committed);
    const meta = parseJsonObject(fs.readFileSync(SCC_META_PATH, 'utf8'), SCC_META_PATH) as { fetchedAt: string; upstreamUpdated: { iso: string } };
    expect(newest.fetched).toBe(meta.fetchedAt.slice(0, 10));
    expect(newest.updated).toBe(meta.upstreamUpdated.iso);
  });

  it('CommittedHistory_AtEveryCopy_HasTheNumberOfRowsRecordedForIt', () => {
    expect(history.tables.length).toBeGreaterThanOrEqual(5);
    for (const table of history.tables) expect(tableAsOf(history, table.fetched).size, table.fetched).toBe(table.rowCount);
  });
});
