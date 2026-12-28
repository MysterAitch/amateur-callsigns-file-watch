import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import { createHash } from 'node:crypto';
import {
  appendTable,
  insertCopies,
  parseHistoryCsv,
  parseHistoryMeta,
  statusMeaning,
  tableAsOf,
  toHistoryCsv,
  toHistoryMetaJson,
  type HistoryRow,
  type SccHistory,
  type TableCopy,
  type TableRow,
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

  it('History_GivenAnEarlierCopy_IsTheSameAsHadItBeenThereFromTheStart', () => {
    const may: TableCopy = { ...copy('2021-05-13', '2021-04-20', [['G0A', '', 'Available'], ['G0B', '', 'Withdrawn']]), url: 'https://web.archive.org/web/20210513213748/x', digest: 'ABC' };
    const held = appendTable(appendTable(EMPTY, JULY), AUGUST);
    const all = insertCopies(held, [may]);
    expect(all).toEqual(appendTable(appendTable(appendTable(EMPTY, may), JULY), AUGUST));
    expect(all.tables[0].digest).toBe('ABC');
    for (const original of [may, JULY, AUGUST]) expect([...tableAsOf(all, original.fetched).values()]).toEqual(original.rows);
    // Adding it again changes nothing.
    expect(insertCopies(all, [may])).toEqual(all);
  });

  it('History_GivenAnotherCopyOfATableItHolds_ChecksItAndDoesNotAddIt', () => {
    const held = appendTable(appendTable(EMPTY, JULY), AUGUST);
    const saved = { ...AUGUST, fetched: '2026-07-25' };
    expect(insertCopies(held, [saved])).toEqual(held);
    // One the archive saved is not added either, but is where anybody can see
    // the page itself, so its address goes with the copy held, and stays.
    const archived = 'https://web.archive.org/web/20260725130952/x';
    const noted = insertCopies(held, [{ ...saved, url: archived, digest: 'ABC' }]);
    expect(noted).toEqual({ ...held, tables: [held.tables[0], { ...held.tables[1], archived }] });
    expect(insertCopies(noted, [])).toEqual(noted);
    expect(parseHistoryMeta(toHistoryMetaJson(noted.tables), 'x.json')).toEqual(noted.tables);
    const other = copy('2026-07-25', '2026-07-20', [['G0A', 'M7TEE', 'Issued'], ['G0B', '', 'Available']]);
    expect(() => insertCopies(held, [other])).toThrow(/2026-08-01.*2026-07-25.*G0B/);
    expect(() => insertCopies(held, [{ ...saved, rows: AUGUST.rows.slice(1) }])).toThrow(/number of rows/);
  });

  it('StatusMeaning_OfEverySpellingMet_IsTheSameWhereTheTableSaysTheSame', () => {
    const meaning = (status: string, base_callsign = ''): string => statusMeaning({ base_callsign, status });
    expect(meaning('', 'M7TEE')).toBe('Issued');
    expect(meaning('Issued', 'M7TEE')).toBe('Issued');
    expect(meaning('')).toBe('');
    expect(meaning('Availablel')).toBe('Available');
    expect(meaning('Withdrawb')).toBe('Withdrawn');
    expect(meaning('withdrawn')).toBe('Withdrawn');
    expect(meaning('Withdrawn until 01.01.2016l')).toBe('Withdrawn until 01.01.2016');
    // A withdrawal with an end is not one without, nor one with another end.
    expect(new Set(['Withdrawn', 'Withdrawn until 01.01.2016', 'Withdrawn until 01.01.2019'].map((s) => meaning(s))).size).toBe(3);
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

  it('CommittedHistory_FromTheArchive_HasTheCountsTakenFromThePagesByAnotherReader', () => {
    const at = (updated: string): Map<string, TableRow> => {
      const table = history.tables.find((t) => t.updated === updated);
      expect(table?.url, updated).toMatch(/^https:\/\/web\.archive\.org\/web\/\d{14}\/https?:\/\/www\.rsgbcc\.org/);
      expect(table?.digest, updated).toMatch(/^[A-Z2-7]{32}$/);
      return tableAsOf(history, table?.fetched ?? '');
    };
    // Callsigns held, for which the published table gives no status.
    const held = (table: Map<string, TableRow>): number => [...table.values()].filter((r) => r.base_callsign !== '' && r.status === '').length;
    const individuals = (table: Map<string, TableRow>): number => [...table.values()].filter((r) => /^individual$/i.test(r.held_by ?? '')).length;
    // The list of 2013 has 172 rows, two of them for one callsign.
    expect([held(at('2013-01-16')), individuals(at('2013-01-16'))]).toEqual([171, 33]);
    expect([individuals(at('2015-10-20')), individuals(at('2017-07-28'))]).toEqual([79, 118]);
    expect(held(at('2015-10-20'))).toBe(138);
    expect(held(at('2017-07-14'))).toBe(177);
    expect(held(at('2017-07-28'))).toBe(172);
    expect(held(at('2021-02-18'))).toBe(0);
    // A hundred withdrawals that were to end on 1 January 2016 did.
    const before = at('2015-11-16');
    const freed = [...at('2016-01-01').values()].filter((r) => r.status.startsWith('Available') && before.get(r.scc_code)?.status.startsWith('Withdrawn until 01.01.2016'));
    expect(freed.length).toBe(100);
    // And the many withdrawn between October 2024 and March 2025.
    const october = at('2024-10-01');
    expect([...at('2025-03-28').values()].filter((r) => statusMeaning(r) === 'Withdrawn' && october.get(r.scc_code)?.status === 'Issued').length).toBe(53);
  });

  it('CommittedHistory_InEveryRow_HoldsOnlyCodesCallsignsAndKnownStatuses', () => {
    const odd = history.rows.filter((r) => !/^[GM]\d[A-Z]$/.test(r.scc_code) || !/^[A-Z0-9]*$/.test(r.base_callsign) || !['', 'Issued', 'Available', 'Withdrawn'].includes(statusMeaning(r).replace(/ until \d{2}\.\d{2}\.\d{4}$/, '')));
    expect(odd.map((r) => `${r.fetched} ${r.scc_code}`)).toEqual([]);
  });

  it('CommittedHistory_WhereAHolderIsGiven_SaysIndividualOrOneOfTheClubsRead', () => {
    // Given exactly where a callsign is held and has no status.
    expect(history.rows.filter((r) => (r.held_by !== undefined) !== (r.base_callsign !== '' && r.status === '')).map((r) => `${r.fetched} ${r.scc_code}`)).toEqual([]);
    // Every one of these was read by eye and is a club or group, or the word
    // "Individual". The column's heading allows a person's name, so another
    // table that adds to them has to be looked at before it is kept.
    const names = [...new Set(history.rows.flatMap((r) => (r.held_by === undefined ? [] : [r.held_by])))].sort();
    expect({ names: names.length, digest: createHash('sha256').update(names.join('\n')).digest('hex').slice(0, 16) }).toEqual({ names: 159, digest: 'd9dd7868ef963f21' });
  });
});
