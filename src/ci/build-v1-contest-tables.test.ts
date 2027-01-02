import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { JSDOM } from 'jsdom';
import { parse } from 'csv-parse/sync';
import { appendTable, tableAsOf, type SccHistory, type TableCopy, type TableRow } from '../sources/rsgb-scc/history.ts';
import { ALL_TABLES_FILE, buildV1ContestTables, committedContestHistory, CONTEST_REGION_END, CONTEST_REGION_START, TABLES_FOLDER } from './build-v1-contest-tables.ts';

// The page that offers each held copy of the special contest callsign table.
// The history is made up, and what each file must hold is written out here.
//
// Test names follow Subject_Scenario_Outcome.

const SAVED = 'https://web.archive.org/web/20170828022910/http://www.rsgbcc.org:80/hf/information/scc.shtml';
const SAVED_LATER = 'https://web.archive.org/web/20260725130952/https://www.rsgbcc.org/hf/information/scc.shtml';
const SAVED_FIRST = 'https://web.archive.org/web/20130116061912/http://www.rsgbcc.org:80/hf/information/scc.shtml';
const LIVE = 'https://www.rsgbcc.org/hf/information/scc.shtml';
const HEADER = 'contest_callsign,licensee_or_club_callsign,status,individual_or_club_name';

const row = (scc_code: string, base_callsign: string, status: string, held_by?: string): TableRow => ({ scc_code, base_callsign, status, ...(held_by === undefined ? {} : { held_by }) });

// Five copies: two from the archive that say who holds a callsign and not its
// status, the first of held callsigns only; one of ours that the archive also
// saved; one of ours that changed without a new date; and one of ours that
// leaves a code out and adds another.
function history(): SccHistory {
  let all: SccHistory = { tables: [], rows: [] };
  const copies: TableCopy[] = [
    { fetched: '2013-01-16', updated: '2013-01-16', heldOnly: true, url: SAVED_FIRST, digest: 'ABC', rows: [row('G0A', 'M7TEF', '', 'An Example Club, Contest Group')] },
    { fetched: '2017-08-28', updated: '2017-07-28', url: SAVED, digest: 'ABC', rows: [row('G0B', '', 'Availablel'), row('G0A', 'M7TEE', '', 'Individual')] },
    { fetched: '2026-08-01', updated: '2026-07-20', url: LIVE, archived: SAVED_LATER, rows: [row('G0A', 'M7TEE', 'Issued'), row('G0B', '', 'Available')] },
    { fetched: '2026-09-01', updated: '2026-07-20', url: LIVE, rows: [row('G0A', '', 'Withdrawn'), row('G0B', '', 'Available')] },
    { fetched: '2026-12-02', updated: '2026-12-01', url: LIVE, rows: [row('G0C', '', 'Available'), row('G0A', '', 'Withdrawn')] },
  ];
  for (const copy of copies) all = appendTable(all, copy);
  return all;
}

const committedPage = (): string => fs.readFileSync(path.join('site', 'v1', 'contest-callsigns.html'), 'utf8');

function scaffold(page: string | null = committedPage()): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v1-contest-'));
  if (page !== null) fs.writeFileSync(path.join(dir, 'contest-callsigns.html'), page);
  return dir;
}

const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
const served = (dir: string): Document => new JSDOM(fs.readFileSync(path.join(dir, 'contest-callsigns.html'), 'utf8')).window.document;
const csv = (dir: string, name: string): string => fs.readFileSync(path.join(dir, TABLES_FOLDER, name), 'utf8');

describe('build-v1-contest-tables - the page and its files', { tags: ['unit'] }, () => {
  it('ContestTableFiles_FromCopiesWithKnownRows_HoldEachTableWholeInCodeOrder', () => {
    const dir = scaffold();
    buildV1ContestTables(dir, history());
    expect(fs.readdirSync(path.join(dir, TABLES_FOLDER)).sort()).toEqual([
      'contest-callsigns-2013-01-16.csv',
      'contest-callsigns-2017-07-28.csv',
      'contest-callsigns-2026-07-20.csv',
      'contest-callsigns-2026-09-01.csv',
      'contest-callsigns-2026-12-01.csv',
      ALL_TABLES_FILE,
    ].sort());
    // A name with a comma in it stays one value.
    expect(csv(dir, 'contest-callsigns-2013-01-16.csv')).toBe(`${HEADER}\nG0A,M7TEF,,"An Example Club, Contest Group"\n`);
    expect(csv(dir, 'contest-callsigns-2017-07-28.csv')).toBe(`${HEADER}\nG0A,M7TEE,,Individual\nG0B,,Availablel,\n`);
    // Changed without a new date, so named for the day it was fetched.
    expect(csv(dir, 'contest-callsigns-2026-09-01.csv')).toBe(`${HEADER}\nG0A,,Withdrawn,\nG0B,,Available,\n`);
    // A code the table no longer lists is not in its file.
    expect(csv(dir, 'contest-callsigns-2026-12-01.csv')).toBe(`${HEADER}\nG0A,,Withdrawn,\nG0C,,Available,\n`);
  });

  it('ContestTablesPage_WhichTheMenuMarks_CarriesNoTrailOfItsOwn', () => {
    const dir = scaffold();
    buildV1ContestTables(dir, history());
    expect(served(dir).querySelector('main h1')?.textContent).toMatch(/contest callsign/i);
    expect(served(dir).querySelector('main nav')).toBeNull();
  });

  it('AllTablesFile_FromCopiesWithKnownRows_HoldsEveryRowOfEveryTableWithItsDates', () => {
    const dir = scaffold();
    buildV1ContestTables(dir, history());
    expect(csv(dir, ALL_TABLES_FILE)).toBe([
      `table_updated,copy_saved,${HEADER}`,
      // The list of held callsigns does not say when it was updated.
      ',2013-01-16,G0A,M7TEF,,"An Example Club, Contest Group"',
      '2017-07-28,2017-08-28,G0A,M7TEE,,Individual',
      '2017-07-28,2017-08-28,G0B,,Availablel,',
      '2026-07-20,2026-08-01,G0A,M7TEE,Issued,',
      '2026-07-20,2026-08-01,G0B,,Available,',
      '2026-07-20,2026-09-01,G0A,,Withdrawn,',
      '2026-07-20,2026-09-01,G0B,,Available,',
      '2026-12-01,2026-12-02,G0A,,Withdrawn,',
      '2026-12-01,2026-12-02,G0C,,Available,',
      '',
    ].join('\n'));
  });

  it('ContestTablesPage_WhenBuilt_ListsEachTableNewestFirstWithItsOriginalAndItsFile', () => {
    const dir = scaffold();
    buildV1ContestTables(dir, history());
    const doc = served(dir);
    const rows = [...doc.querySelectorAll('.files-table tbody tr')].map((tr) => ({
      cells: [...tr.children].map((c) => norm(c.textContent)),
      links: [...tr.querySelectorAll('a')].map((a) => a.getAttribute('href')),
    }));
    // The committee's own page shows only its present table, so it is never
    // offered as the original of a dated one.
    expect(rows).toEqual([
      { cells: ['1 December 2026', 'None found', 'CSV'], links: [`${TABLES_FOLDER}/contest-callsigns-2026-12-01.csv`] },
      { cells: ['1 September 2026 the day we fetched it', 'None found', 'CSV'], links: [`${TABLES_FOLDER}/contest-callsigns-2026-09-01.csv`] },
      { cells: ['20 July 2026', 'Archived copy', 'CSV'], links: [SAVED_LATER, `${TABLES_FOLDER}/contest-callsigns-2026-07-20.csv`] },
      { cells: ['28 July 2017', 'Archived copy', 'CSV'], links: [SAVED, `${TABLES_FOLDER}/contest-callsigns-2017-07-28.csv`] },
      { cells: ['16 January 2013 the day it was saved', 'Archived copy', 'CSV'], links: [SAVED_FIRST, `${TABLES_FOLDER}/contest-callsigns-2013-01-16.csv`] },
    ]);
    // Links alike to the eye are told apart by name.
    const names = [...doc.querySelectorAll('.files-table a')].map((a) => a.getAttribute('aria-label') ?? a.textContent);
    expect(new Set(names).size).toBe(names.length);
    expect(norm(doc.querySelector('.files-count')?.textContent)).toBe('5 copies of the table, from 16 January 2013 to 1 December 2026.');
    // What a reader of the files has to know: what a blank status is, and
    // what the oldest list cannot tell.
    const text = norm(doc.querySelector('main')?.textContent);
    expect(text).toContain('the tables say “Individual” or name the club or group instead of a status');
    expect(text).toContain('A callsign missing from it may have been available or withdrawn.');
    expect(text).not.toContain('This page is filled in when the site is built.');
  });

  it('ContestTablesPage_WhenBuilt_LinksOnlyToFilesThatWereWritten', () => {
    const dir = scaffold();
    buildV1ContestTables(dir, history());
    const own = [...served(dir).querySelectorAll('main a')].map((a) => a.getAttribute('href') ?? '').filter((href) => href.startsWith(TABLES_FOLDER));
    expect(own.length).toBe(6);
    expect(own.filter((href) => !fs.existsSync(path.join(dir, href)))).toEqual([]);
  });

  it('ContestTablesPage_BuiltTwice_IsTheSameBytes', () => {
    const dir = scaffold();
    buildV1ContestTables(dir, history());
    const first = fs.readFileSync(path.join(dir, 'contest-callsigns.html'));
    buildV1ContestTables(dir, history());
    expect(fs.readFileSync(path.join(dir, 'contest-callsigns.html')).equals(first)).toBe(true);
  });

  it('ContestTablesPage_WhenSomethingIsMissingOrDisagrees_IsRefused', () => {
    expect(() => buildV1ContestTables(scaffold(null), history())).toThrow(/contest-callsigns\.html not found/);
    expect(() => buildV1ContestTables(scaffold(committedPage().replace(CONTEST_REGION_START, '')), history())).toThrow();
    expect(() => buildV1ContestTables(scaffold(committedPage().replace(CONTEST_REGION_END, '')), history())).toThrow();
    expect(() => buildV1ContestTables(scaffold(), { tables: [], rows: [] })).toThrow(/no table/);
    const wrong = history();
    wrong.tables[2] = { ...wrong.tables[2], rowCount: 3 };
    expect(() => buildV1ContestTables(scaffold(), wrong)).toThrow(/2026-08-01.*3.*2/);
  });

  it('ContestTablesPage_FromTheCommittedHistory_OffersEveryTableWithTheRowsItHolds', () => {
    const held = committedContestHistory();
    const dir = scaffold();
    buildV1ContestTables(dir, held);
    const links = [...served(dir).querySelectorAll('.files-table a')].map((a) => a.getAttribute('href') ?? '');
    const files = links.filter((href) => href.endsWith('.csv'));
    expect(files.length).toBe(held.tables.length);
    // Newest first on the page, oldest first in the history.
    const rowsIn = files.reverse().map((href) => (parse(fs.readFileSync(path.join(dir, href), 'utf8'), { columns: true }) as { contest_callsign: string; licensee_or_club_callsign: string; status: string; individual_or_club_name: string }[]));
    held.tables.forEach((table, i) => {
      const said = tableAsOf(held, table.fetched);
      expect(rowsIn[i].length, table.fetched).toBe(table.rowCount);
      expect(rowsIn[i].filter((r) => said.get(r.contest_callsign)?.status !== r.status || said.get(r.contest_callsign)?.base_callsign !== r.licensee_or_club_callsign || (said.get(r.contest_callsign)?.held_by ?? '') !== r.individual_or_club_name), table.fetched).toEqual([]);
    });
    // Twenty-one from the archive, and the one of ours that it also saved.
    expect(links.filter((href) => href.startsWith('https://web.archive.org/web/')).length).toBeGreaterThanOrEqual(22);
  });
});
