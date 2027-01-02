import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { JSDOM } from 'jsdom';
import { assertNonEmpty } from '../testing/non-vacuity.ts';
import { buildV1ReferenceTables, NOT_LISTED, REFERENCE_REGION_START, REFERENCE_TABLES } from './build-v1-reference-tables.ts';

// The page of the small tables this site uses. The tables here are constructed,
// so each count and size is known before the page is built. Test names follow
// Subject_Scenario_Outcome.

const PAGE = 'reference-tables.html';
const COMMITTED = path.join('site', 'v1', PAGE);
const RAW = 'https://github.com/MysterAitch/amateur-callsigns-file-watch/raw/main/reference-data';

const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();

// One table a row longer than the one before it, and the last with a line
// break inside a quoted value, which is one row and not two.
function scaffold(change: Record<string, string | null> = {}, page: string = fs.readFileSync(COMMITTED, 'utf8')): { site: string; tables: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'v1-reference-tables-'));
  const site = path.join(root, 'site');
  const tables = path.join(root, 'reference-data');
  fs.mkdirSync(site);
  fs.mkdirSync(tables);
  fs.writeFileSync(path.join(site, PAGE), page);
  const files: Record<string, string | null> = Object.fromEntries(NOT_LISTED.map(file => [file, 'a\n1\n']));
  REFERENCE_TABLES.forEach(({ file }, i) => { files[file] = `a,b\n${'1,2\n'.repeat(i)}3,"4\n5"\n`; });
  for (const [file, text] of Object.entries({ ...files, ...change })) if (text !== null) fs.writeFileSync(path.join(tables, file), text);
  return { site, tables };
}

const served = (site: string): Document => new JSDOM(fs.readFileSync(path.join(site, PAGE), 'utf8')).window.document;

function built(change: Record<string, string | null> = {}): Document {
  const { site, tables } = scaffold(change);
  buildV1ReferenceTables(site, tables);
  return served(site);
}

const rowsOf = (doc: Document): Element[] => assertNonEmpty([...doc.querySelectorAll('#tables tbody tr')], 'rows of the page');

describe('build-v1-reference-tables - the page', { tags: ['unit'] }, () => {
  it('ReferenceTablesPage_WhenBuilt_GivesEachTableItsRowsAndItsSize', () => {
    const doc = built({ 'itu-call-sign-series.csv': `a,b\n${'1,2\n'.repeat(1234)}` });
    const cells = rowsOf(doc).map(tr => [...tr.children].map(td => norm(td.textContent)));
    expect(cells.map(row => row[1])).toEqual(['1', '2', '3', '4', '5', '1,234', '7']);
    expect(cells.map(row => row[3])).toEqual(['CSV, 12 bytes', 'CSV, 16 bytes', 'CSV, 20 bytes', 'CSV, 24 bytes', 'CSV, 28 bytes', 'CSV, 5 kB', 'CSV, 36 bytes']);
  });

  it('ReferenceTablesPage_EachRow_OffersThatTablesFileAndSaysWhoseItIs', () => {
    const rows = rowsOf(built());
    expect(rows.map(tr => tr.querySelector('td:last-child a')?.getAttribute('href'))).toEqual(REFERENCE_TABLES.map(({ file }) => `${RAW}/${file}`));
    for (const tr of rows) {
      const name = norm(tr.querySelector('b')?.textContent);
      expect(name).not.toBe('');
      expect(norm(tr.querySelector('.files-note')?.textContent), name).not.toBe('');
      expect(norm(tr.children[2]?.textContent), name).not.toBe('');
      // Seven links would otherwise all read alike to a screen reader.
      expect(tr.querySelector('td:last-child a')?.getAttribute('aria-label')).toContain(name);
    }
  });

  it('ReferenceTablesPage_ForATableAnotherBodyPublishes_LinksThePageItCanBeFoundFrom', () => {
    const sources = rowsOf(built()).map(tr => [norm(tr.querySelector('b')?.textContent), tr.children[2]?.querySelector('a')?.getAttribute('href') ?? null]);
    expect(sources).toEqual([
      ['Prefixes', 'https://www.ofcom.org.uk/spectrum/radio-equipment/amateur-radio-info'],
      ['Regional letters', 'https://www.ofcom.org.uk/spectrum/radio-equipment/amateur-radio-info'],
      ['Letters used for a time', 'anatomy.html#temporary-rsl-table'],
      ['Suffixes used for a time', 'anatomy.html#temporary-suffix-table'],
      ['Names of licence types', null],
      ['Callsigns by country', 'https://www.itu.int/en/ITU-R/terrestrial/fmd/Pages/call_sign_series.aspx'],
      ['Damaged entries', null],
    ]);
  });

  it('ReferenceTablesPage_ForTablesWithAPageOfTheirOwn_LeadsThere', () => {
    const links = [...built().querySelectorAll('.files-side a')].map(a => a.getAttribute('href'));
    expect(links).toEqual(expect.arrayContaining(['contest-callsigns.html', 'withheld-suffixes.html']));
  });
});

describe('build-v1-reference-tables - what it refuses', { tags: ['unit'] }, () => {
  const refuses = ({ site, tables }: { site: string; tables: string }, why: RegExp): void => {
    const before = fs.readFileSync(path.join(site, PAGE), 'utf8');
    expect(() => buildV1ReferenceTables(site, tables)).toThrow(why);
    expect(fs.readFileSync(path.join(site, PAGE), 'utf8')).toBe(before);
  };

  it('ReferenceTables_WhenATableIsAddedAndNobodyHasSaidWhetherToListIt_StopsTheBuild', () => {
    refuses(scaffold({ 'new-table.csv': 'a\n1\n' }), /new-table\.csv/);
  });

  it('ReferenceTables_WhenAListedTableIsGone_StopsTheBuild', () => {
    refuses(scaffold({ 'rsl.csv': null }), /rsl\.csv/);
  });

  it('ReferenceTables_WhenATableHasNoRows_StopsTheBuild', () => {
    refuses(scaffold({ 'rsl.csv': 'a,b\n' }), /rsl\.csv.*no rows/);
  });

  it('ReferenceTables_WhenThePageHasLostItsMarkers_StopsTheBuild', () => {
    refuses(scaffold({}, fs.readFileSync(COMMITTED, 'utf8').replace(REFERENCE_REGION_START, '')), /reference-tables\.html/);
  });
});

describe('build-v1-reference-tables - the tables in the repository', { tags: ['data-validity'] }, () => {
  it('ReferenceTables_AsCommitted_AreAllListedOrLeftOutByName', () => {
    const files = fs.readdirSync('reference-data').filter(file => file.endsWith('.csv')).sort();
    expect([...REFERENCE_TABLES.map(({ file }) => file), ...NOT_LISTED].sort()).toEqual(files);
  });

  it('ReferenceTables_ThatSendAReaderToAnatomyForSources_LandOnTheTableThere', () => {
    const anatomy = new JSDOM(fs.readFileSync(path.join('site', 'v1', 'anatomy.html'), 'utf8')).window.document;
    for (const id of ['temporary-rsl-table', 'temporary-suffix-table']) expect(anatomy.getElementById(id), id).toBeTruthy();
  });

  it('ReferenceTables_SaidToBeFromTheRsgbOfcomAndOthers_CiteEachOfThem', () => {
    for (const file of ['temporary-letters.csv', 'temporary-suffixes.csv']) {
      const text = fs.readFileSync(path.join('reference-data', file), 'utf8');
      expect(text, file).toMatch(/https:\/\/rsgb\.org\//);
      expect(text, file).toMatch(/https:\/\/(?:www\.)?ofcom\.org\.uk\//);
      expect(text, file).toMatch(/425dxn\.org\//);
    }
  });
});
