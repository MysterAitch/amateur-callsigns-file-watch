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

  it('WithheldSuffixesPage_WhenBuilt_ListsEachListWithItsCountItsChangesAndItsRelease', () => {
    const dir = scaffold();
    buildV1WithheldSuffixes(dir, made());
    const doc = served(dir);
    expect(norm(doc.querySelector('.files-count')?.textContent)).toBe('6 suffixes, from 3 lists dated September 2016 to December 2024.');
    const rows = [...doc.querySelectorAll('.files-table tbody tr')].map((tr) => ({
      cells: [...tr.children].map((c) => norm(c.textContent)),
      links: [...tr.querySelectorAll('a')].map((a) => a.getAttribute('href')),
    }));
    // A row repeated in a list is one suffix. A list that no release page here
    // covers leads to where its files are kept.
    expect(rows).toEqual([
      { cells: ['December 2024 on GitHub', '4', 'Added: BBB. Left out: QNF, ZZY.'], links: ['https://github.com/MysterAitch/amateur-callsigns-file-watch/tree/main/archive/foi/example-c'] },
      { cells: ['12 August 2019', '5', 'None'], links: ['file-foi-example-b.html'] },
      { cells: ['September 2016', '5', 'Earliest list we hold'], links: ['file-foi-example-a.html'] },
    ]);
    expect([...doc.querySelectorAll('.file-get a')].map((a) => a.getAttribute('href'))).toEqual([WITHHELD_FILE]);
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
    expect(others?.querySelector('details .suffix-run')).not.toBeNull();
    expect(others?.querySelector('details[open]')).toBeNull();
  });

  it('WithheldSuffixesPage_WhenEveryQCodeIsListed_GivesThemAsARange', () => {
    const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
    const codes = letters.flatMap((a) => letters.map((b) => `Q${a}${b}`));
    const history = historyFromDisclosures([{ entry: 'example-a', vintage: '2016-09', sourceFile: 'a.csv', rows: codes.map((s) => row(s)) }]);
    const dir = scaffold();
    buildV1WithheldSuffixes(dir, { history, known: new Map(codes.map((s) => [s, '2016-09'])), kinds: new Map(codes.map((s) => [s, 'itu-q-code'])) });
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
    expect([...doc.querySelectorAll('.files-table tbody tr')].slice(-3).map((tr) => norm(tr.children[1]?.textContent))).toEqual(['1,465', '1,465', '1,465']);
    const text = norm(doc.querySelector('main')?.textContent);
    expect(text).toContain('Added: JIZ. Left out: QNF, ZFJ.');
    expect(text).toContain('Every suffix from QAA to QZZ.');
    const counted = [...doc.querySelectorAll('.suffix-kind h3')].reduce((n, h) => n + Number(/\(([\d,]+)\)/.exec(h.textContent ?? '')?.[1].replace(',', '') ?? 1), 0);
    expect(counted).toBe(rows.length);
  });
});
