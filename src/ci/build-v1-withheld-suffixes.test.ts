import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { JSDOM } from 'jsdom';
import { parse } from 'csv-parse/sync';
import { historyFromDisclosures } from './forbidden-suffix-history.ts';
import { buildV1WithheldSuffixes, committedWithheldSuffixes, WITHHELD_FILE, WITHHELD_REGION_END, WITHHELD_REGION_START, type WithheldSuffixes } from './build-v1-withheld-suffixes.ts';

// The page of the suffixes Ofcom withholds. The lists are made up, and what
// the page and its file must say of them is written out here.
//
// Test names follow Subject_Scenario_Outcome.

const PAGE = 'withheld-suffixes.html';
const row = (suffix: string, lastModified?: string) => ({ suffix, lastModified });
const REQUEST = 'https://www.whatdotheyknow.com/request/example';
const NATIONAL_ARCHIVES = 'https://webarchive.nationalarchives.gov.uk/ukgwa/20211213223006id_/https://www.ofcom.org.uk/example.csv';
const OFCOM = 'https://www.ofcom.org.uk/example.csv';
const INTERNET_ARCHIVE = 'https://web.archive.org/web/20241207084537id_/https://www.ofcom.org.uk/example.csv';

// Three lists. The first gives a month and repeats a row; the second is the
// same suffixes; the third adds one, leaves two out, and dates its entries.
function made(): WithheldSuffixes {
  const history = historyFromDisclosures([
    { entry: 'example-b', vintage: '2019-08-12', sourceFile: 'b.csv', rows: ['AAA', 'QNF', 'SOS', 'TFC', 'ZZY'].map((s) => row(s)) },
    { entry: 'example-a', vintage: '2016-09', sourceFile: 'a.csv', rows: ['AAA', 'AAA', 'QNF', 'SOS', 'TFC', 'ZZY'].map((s) => row(s)) },
    { entry: 'example-c', vintage: '2024-12', sourceFile: 'c.csv', rows: [row('AAA', '2016-07-29 17:19'), row('SOS', '2016-07-29 17:19'), row('TFC', '2016-07-29 17:19'), row('BBB', '2020-12-10 09:10')] },
  ]);
  return {
    history,
    known: new Map([['AAA', '2016-07-29'], ['BBB', '2020-12-10'], ['QNF', '2016-09'], ['SOS', '2016-07-29'], ['TFC', '2016-07-29'], ['ZZY', '2016-09']]),
    kinds: new Map([['QNF', 'itu-q-code'], ['SOS', 'itu-signal-confusion'], ['TFC', 'itu-operational-abbreviation']]),
    originals: new Map([
      ['example-a', [{ channel: 'wdtk', href: REQUEST }]],
      ['example-b', [{ channel: 'ukgwa', href: NATIONAL_ARCHIVES }]],
      ['example-c', [{ channel: 'ofcom-disclosure-log', href: OFCOM }, { channel: 'wayback', href: INTERNET_ARCHIVE }]],
    ]),
  };
}

const committedPage = (): string => fs.readFileSync(path.join('site', 'v1', PAGE), 'utf8');

function scaffold(page: string | null = committedPage(), releases: string[] = ['example-a', 'example-b']): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v1-withheld-'));
  if (page !== null) fs.writeFileSync(path.join(dir, PAGE), page);
  for (const entry of releases) fs.writeFileSync(path.join(dir, `file-foi-${entry}.html`), '');
  return dir;
}

const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
const served = (dir: string): Document => new JSDOM(fs.readFileSync(path.join(dir, PAGE), 'utf8')).window.document;

describe('build-v1-withheld-suffixes - the page and its file', { tags: ['unit'] }, () => {
  it('WithheldSuffixesFile_FromListsWithKnownRows_SaysOfEachSuffixItsDateItsKindAndTheListsItIsIn', () => {
    const dir = scaffold();
    buildV1WithheldSuffixes(dir, made());
    expect(fs.readFileSync(path.join(dir, WITHHELD_FILE), 'utf8')).toBe([
      'suffix,earliest_date,earliest_date_is,kind,kind_from,in_list_2016-09,in_list_2019-08-12,in_list_2024-12',
      'AAA,2016-07-29,entry last changed,,,yes,yes,yes',
      'BBB,2020-12-10,entry last changed,,,no,no,yes',
      'QNF,2016-09,date of list,Q code,Ofcom letter,yes,yes,no',
      'SOS,2016-07-29,entry last changed,signal,Ofcom letter,yes,yes,yes',
      'TFC,2016-07-29,entry last changed,operating abbreviation,our match with ITU-R M.1172,yes,yes,yes',
      'ZZY,2016-09,date of list,,,yes,yes,no',
      '',
    ].join('\n'));
  });

  it('WithheldSuffixesPage_WhenBuilt_HasTheTrailFromTheFrontPageThroughFiles', () => {
    const dir = scaffold();
    buildV1WithheldSuffixes(dir, made());
    expect(norm(served(dir).querySelector('main nav[aria-label="Breadcrumb"]')?.textContent)).toBe('Home→Files→Withheld suffixes');
  });

  it('WithheldSuffixesFiles_ForEachList_HoldEachOfItsSuffixesOnceWithWhatThatListSays', () => {
    const dir = scaffold();
    buildV1WithheldSuffixes(dir, made());
    expect(fs.readdirSync(path.join(dir, path.dirname(WITHHELD_FILE))).sort()).toEqual([
      'withheld-suffixes-2016-09.csv', 'withheld-suffixes-2019-08-12.csv', 'withheld-suffixes-2024-12.csv', path.basename(WITHHELD_FILE),
    ].sort());
    const csv = (date: string) => fs.readFileSync(path.join(dir, path.dirname(WITHHELD_FILE), `withheld-suffixes-${date}.csv`), 'utf8');
    // AAA is in the list twice.
    expect(csv('2016-09')).toBe('suffix,entry_last_changed,kind,kind_from\nAAA,,,\nQNF,,Q code,Ofcom letter\nSOS,,signal,Ofcom letter\nTFC,,operating abbreviation,our match with ITU-R M.1172\nZZY,,,\n');
    expect(csv('2024-12')).toBe('suffix,entry_last_changed,kind,kind_from\nAAA,2016-07-29 17:19,,\nBBB,2020-12-10 09:10,,\nSOS,2016-07-29 17:19,signal,Ofcom letter\nTFC,2016-07-29 17:19,operating abbreviation,our match with ITU-R M.1172\n');
  });

  it('WithheldSuffixesPage_WhenBuilt_ListsEachListWithItsCountItsChangesItsOriginalAndItsFile', () => {
    const dir = scaffold();
    buildV1WithheldSuffixes(dir, made());
    const doc = served(dir);
    expect(norm(doc.querySelector('.files-count')?.textContent)).toBe('6 suffixes, from 3 lists dated September 2016 to December 2024.');
    const rows = [...doc.querySelectorAll('.files-table tbody tr')].map((tr) => ({
      cells: [...tr.children].map((c) => norm(c.textContent)),
      links: [...tr.querySelectorAll('a')].map((a) => a.getAttribute('href')),
    }));
    // A row repeated in a list is one suffix. A list with no release page here
    // has its date as plain text; its original and its file are still linked.
    const folder = path.dirname(WITHHELD_FILE);
    expect(rows).toEqual([
      { cells: ['December 2024 4 suffixes. Added: BBB. Left out: QNF, ZZY.', 'Ofcom Archived copy', 'CSV'], links: [OFCOM, INTERNET_ARCHIVE, `${folder}/withheld-suffixes-2024-12.csv`] },
      { cells: ['12 August 2019 5 suffixes. The same as the list before.', 'Archived copy', 'CSV'], links: ['file-foi-example-b.html', NATIONAL_ARCHIVES, `${folder}/withheld-suffixes-2019-08-12.csv`] },
      { cells: ['September 2016 5 suffixes.', 'FOI request', 'CSV'], links: ['file-foi-example-a.html', REQUEST, `${folder}/withheld-suffixes-2016-09.csv`] },
    ]);
    // Links alike to the eye are told apart by name.
    const names = [...doc.querySelectorAll('.files-table a')].map((a) => a.getAttribute('aria-label') ?? a.textContent);
    expect(new Set(names).size).toBe(names.length);
    expect([...doc.querySelectorAll('.file-get a')].map((a) => a.getAttribute('href'))).toEqual([WITHHELD_FILE]);
  });

  it('WithheldSuffixesPage_WhereItCitesOfcomsLetter_LinksToItAndSaysWhatKindOfFileItIs', () => {
    const dir = scaffold();
    buildV1WithheldSuffixes(dir, made());
    const cited = [...served(dir).querySelectorAll('.files-side a')].find((a) => a.textContent === 'letter of 29 September 2016');
    expect(cited?.getAttribute('href')).toMatch(/337399-FOI-All-Call-Signs\.zip$/);
    expect(norm(cited?.closest('p')?.textContent)).toContain('letter of 29 September 2016 (ZIP, 2 MB)');
  });

  it('WithheldSuffixesPage_WhenBuilt_NamesEverySuffixOnceUnderItsKindAndGivesNoReasonForTheRest', () => {
    const dir = scaffold();
    buildV1WithheldSuffixes(dir, made());
    const kinds = [...served(dir).querySelectorAll('.suffix-kind')].map((s) => ({
      heading: norm(s.querySelector('h3')?.textContent),
      suffixes: norm([...s.querySelectorAll('.suffix-run')].map((p) => p.textContent).join(' ')),
    }));
    expect(kinds).toEqual([
      { heading: 'Q codes (1)', suffixes: 'QNF' },
      { heading: 'SOS', suffixes: '' },
      { heading: 'Operating abbreviations (1)', suffixes: 'TFC' },
      { heading: 'All others (3)', suffixes: 'AAA BBB ZZY' },
    ]);
    const others = served(dir).querySelectorAll('.suffix-kind')[3];
    expect(norm(others?.textContent)).toContain('Ofcom gives no reason for any one of these.');
    // Some are offensive words, so they are not on the page until asked for.
    expect(others?.querySelector('details .suffix-run')).toBeTruthy();
    expect(others?.querySelector('details[open]')).toBeNull();
  });

  it('WithheldSuffixesPage_WhenEveryQCodeIsListed_GivesThemAsARange', () => {
    const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
    const codes = letters.flatMap((a) => letters.map((b) => `Q${a}${b}`));
    const history = historyFromDisclosures([{ entry: 'example-a', vintage: '2016-09', sourceFile: 'a.csv', rows: codes.map((s) => row(s)) }]);
    const dir = scaffold();
    buildV1WithheldSuffixes(dir, { ...made(), history, known: new Map(codes.map((s) => [s, '2016-09'])), kinds: new Map(codes.map((s) => [s, 'itu-q-code'])) });
    const kinds = [...served(dir).querySelectorAll('.suffix-kind')];
    // A kind with nothing in it is left out.
    expect(kinds.map((s) => norm(s.querySelector('h3')?.textContent))).toEqual(['Q codes (676)']);
    expect(norm(kinds[0].querySelector('p')?.textContent)).toMatch(/^Every suffix from QAA to QZZ\. /);
    expect(kinds[0].querySelector('.suffix-run')).toBeNull();
  });

  it('WithheldSuffixesPage_WhenSomethingIsMissingOrDisagrees_IsRefused', () => {
    expect(() => buildV1WithheldSuffixes(scaffold(null), made())).toThrow(/withheld-suffixes\.html not found/);
    expect(() => buildV1WithheldSuffixes(scaffold(committedPage().replace(WITHHELD_REGION_START, '')), made())).toThrow();
    expect(() => buildV1WithheldSuffixes(scaffold(committedPage().replace(WITHHELD_REGION_END, '')), made())).toThrow();
    expect(() => buildV1WithheldSuffixes(scaffold(), { ...made(), history: historyFromDisclosures([]) })).toThrow(/no list/);
    // The callsign pages go by the reference table, so the two must agree.
    const missing = made();
    missing.known.delete('BBB');
    expect(() => buildV1WithheldSuffixes(scaffold(), missing)).toThrow(/BBB/);
    const extra = made();
    extra.known.set('CCC', '2016-09');
    expect(() => buildV1WithheldSuffixes(scaffold(), extra)).toThrow(/CCC/);
    const redated = made();
    redated.known.set('AAA', '2015-01-01');
    expect(() => buildV1WithheldSuffixes(scaffold(), redated)).toThrow(/AAA/);
    // Every list came from somewhere a reader can be sent.
    const unsourced = made();
    unsourced.originals.delete('example-b');
    expect(() => buildV1WithheldSuffixes(scaffold(), unsourced)).toThrow(/example-b.*original/);
    const unnamed = made();
    unnamed.originals.set('example-b', [{ channel: 'a-new-place', href: OFCOM }]);
    expect(() => buildV1WithheldSuffixes(scaffold(), unnamed)).toThrow(/a-new-place/);
    // Run before the release pages are written, every link would miss them.
    expect(() => buildV1WithheldSuffixes(scaffold(committedPage(), []), made())).toThrow(/release pages/);
  });

  it('WithheldSuffixesPage_FromTheCommittedLists_AccountsForEverySuffix', () => {
    const held = committedWithheldSuffixes();
    const dir = scaffold(committedPage(), held.history.disclosures.slice(0, 1).map((d) => d.entry));
    buildV1WithheldSuffixes(dir, held);
    const rows = parse(fs.readFileSync(path.join(dir, WITHHELD_FILE), 'utf8'), { columns: true }) as Record<string, string>[];
    expect(rows.map((r) => r.suffix)).toEqual([...held.known.keys()]);
    for (const d of held.history.disclosures) expect(rows.filter((r) => r[`in_list_${d.vintage}`] === 'yes').length, d.entry).toBe(d.distinctCount);
    // Four lists that differ by three suffixes, counted by hand from the
    // files: 1,465 in each to 2019, then JIZ in, and QNF and ZFJ out.
    const doc = served(dir);
    expect([...doc.querySelectorAll('.files-table tbody .whose-day')].slice(-3).map((s) => norm(s.textContent))).toEqual(['1,465 suffixes. The same as the list before.', '1,465 suffixes. The same as the list before.', '1,465 suffixes.']);
    // Where each was released, or a copy of it, as the archive records it.
    expect([...doc.querySelectorAll('.files-table a[href^="https:"]')].map((a) => a.getAttribute('href'))).toEqual([
      'https://www.ofcom.org.uk/siteassets/resources/documents/about-ofcom/foi/2024/december/forbidden-amateur-radio-callsigns.csv?v=386925',
      'https://web.archive.org/web/20241207084537id_/https://www.ofcom.org.uk/siteassets/resources/documents/about-ofcom/foi/2024/december/forbidden-amateur-radio-callsigns.csv?v=386925',
      'https://webarchive.nationalarchives.gov.uk/ukgwa/20211213223006id_/https://www.ofcom.org.uk/__data/assets/file/0026/165734/allocated-reserved-forbidden-call-sign.csv',
      'https://www.whatdotheyknow.com/request/issued_and_available_uk_amateur',
      'https://www.whatdotheyknow.com/request/list_of_all_amateur_radio_callsi',
    ]);
    const text = norm(doc.querySelector('main')?.textContent);
    expect(text).toContain('Added: JIZ. Left out: QNF, ZFJ.');
    expect(text).toContain('Every suffix from QAA to QZZ.');
    const counted = [...doc.querySelectorAll('.suffix-kind h3')].reduce((n, h) => n + Number(/\(([\d,]+)\)/.exec(h.textContent ?? '')?.[1].replace(',', '') ?? 1), 0);
    expect(counted).toBe(rows.length);
  });
});
