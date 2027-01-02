import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { JSDOM } from 'jsdom';
import { parse } from 'csv-parse/sync';
import { historyFromDisclosures } from './forbidden-suffix-history.ts';
import { buildV1WithheldSuffixes, committedWithheldSuffixes, ENDING_FILE, WITHHELD_FILE, WITHHELD_REGION_END, WITHHELD_REGION_START, type WithheldSuffixes } from './build-v1-withheld-suffixes.ts';
import { readOpenDataRows, type PublishedList } from './published-list.ts';

// The page of the suffixes Ofcom withholds. The lists are made up, and what
// the page and its file must say of them is written out here.
//
// Test names follow Subject_Scenario_Outcome.

const PAGE = 'withheld-suffixes.html';
const row = (suffix: string, lastModified?: string) => ({ suffix, lastModified });
const REQUEST = 'https://www.whatdotheyknow.com/request/example';
const NATIONAL_ARCHIVES = 'https://webarchive.nationalarchives.gov.uk/ukgwa/20211213223006id_/https://www.ofcom.org.uk/example.csv';
const OFCOM = 'https://www.ofcom.org.uk/example.csv';
const LETTER = 'https://www.ofcom.org.uk/siteassets/example.pdf';
const RESPONSES = 'https://www.ofcom.org.uk/about-ofcom/freedom-of-information/foi-responses';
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
      ['example-c', [{ channel: 'ofcom-disclosure-log', href: OFCOM }, { channel: 'letter', href: LETTER }, { channel: 'responses', href: RESPONSES }, { channel: 'wayback', href: INTERNET_ARCHIVE }]],
    ]),
    list: listOf(),
  };
}

const LIST_PAGE = 'file-open-data-2026-11-02.html';
const NOBODYS = { callsign: 'M7TEE', status: 'Allocated', start: '2020-01-01' };

// A list with none of them, unless a test gives it some.
const listOf = (rows: PublishedList['rows'] = [NOBODYS], over: Partial<PublishedList> = {}): PublishedList => ({
  entry: '2026-11-02', date: '2026-11-02', leavesOut: null, leavesOutLetter: null, rows, ...over,
});

const allocated = (callsign: string, start: string) => ({ callsign, status: 'Allocated', start });

const committedPage = (): string => fs.readFileSync(path.join('site', 'v1', PAGE), 'utf8');

function scaffold(page: string | null = committedPage(), releases: string[] = ['example-a', 'example-b']): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v1-withheld-'));
  if (page !== null) fs.writeFileSync(path.join(dir, PAGE), page);
  for (const entry of releases) fs.writeFileSync(path.join(dir, `file-foi-${entry}.html`), '');
  fs.writeFileSync(path.join(dir, LIST_PAGE), '');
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

  it('WithheldSuffixesPage_WhichTheMenuMarks_CarriesNoTrailOfItsOwn', () => {
    const dir = scaffold();
    buildV1WithheldSuffixes(dir, made());
    expect(served(dir).querySelector('main h1')?.textContent).toBe('Withheld suffixes');
    expect(served(dir).querySelector('main nav')).toBeNull();
  });

  it('WithheldSuffixesFiles_ForEachList_HoldEachOfItsSuffixesOnceWithWhatThatListSays', () => {
    const dir = scaffold();
    buildV1WithheldSuffixes(dir, made());
    expect(fs.readdirSync(path.join(dir, path.dirname(WITHHELD_FILE))).sort()).toEqual([
      'withheld-suffixes-2016-09.csv', 'withheld-suffixes-2019-08-12.csv', 'withheld-suffixes-2024-12.csv', path.basename(WITHHELD_FILE), path.basename(ENDING_FILE),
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
      { cells: ['December 2024 4 suffixes. Added: BBB. Left out: QNF, ZZY.', 'Ofcom Ofcom’s letter Ofcom’s FOI responses Archived copy', 'CSV'], links: [OFCOM, LETTER, RESPONSES, INTERNET_ARCHIVE, `${folder}/withheld-suffixes-2024-12.csv`] },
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
      { heading: 'Starting with Z (1)', suffixes: 'ZZY' },
      { heading: 'All others (2)', suffixes: 'AAA BBB' },
    ]);
    const others = served(dir).querySelectorAll('.suffix-kind')[4];
    expect(norm(others?.textContent)).toContain('It does not say which of these are there for that reason.');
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

  // Q and Z are the only letters withheld whole. Ofcom has said why for Q alone.
  it('WithheldSuffixesPage_WhenEverySuffixStartingWithZIsListed_GivesThemAsARangeAndSaysNoReasonIsKnown', () => {
    const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
    const all = letters.flatMap((a) => letters.map((b) => `Z${a}${b}`));
    const history = historyFromDisclosures([{ entry: 'example-a', vintage: '2016-09', sourceFile: 'a.csv', rows: all.map((s) => row(s)) }]);
    const dir = scaffold();
    buildV1WithheldSuffixes(dir, { ...made(), history, known: new Map(all.map((s) => [s, '2016-09'])), kinds: new Map() });
    const kinds = [...served(dir).querySelectorAll('.suffix-kind')];
    expect(kinds.map((s) => norm(s.querySelector('h3')?.textContent))).toEqual(['Starting with Z (676)']);
    expect(norm(kinds[0].querySelector('p')?.textContent)).toBe('Every suffix from ZAA to ZZZ. We have found no reason from Ofcom.');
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
    const unpaged = made();
    unpaged.list.entry = '2026-11-03';
    expect(() => buildV1WithheldSuffixes(scaffold(), unpaged)).toThrow(/file-open-data-2026-11-03\.html is not in/);
    expect(() => buildV1WithheldSuffixes(scaffold(), { ...made(), list: listOf([]) })).toThrow(/2026-11-02 has no callsign/);
  });

  // AAA is dated 29 July 2016, BBB 10 December 2020, and QNF September 2016.
  // QNF is not in the last list, of December 2024.
  const ENDINGS = [
    allocated('G4AAA', '1985-03-01'),
    allocated('G1AAA', '2016-07-31'),
    // With an unseen space after it, as one is in the list of December 2026.
    allocated('G0AAA\u00a0', '2016-08-01'),
    allocated('M0BBB', '2018-05-01'),
    allocated('M7BBB', '2026-01-09'),
    allocated('M3QNF', '2016-09-30'),
    allocated('M7QNF', '2025-02-03'),
    allocated('G8SOS', ''),
    { callsign: 'M6AAA', status: 'Reserved', start: '' },
    { callsign: 'M6BBB', status: 'Available', start: '' },
    NOBODYS,
  ];

  it('CallsignsEndingInAWithheldSuffix_FromAListWithKnownRows_AreEachInTheFileWithBothDates', () => {
    const dir = scaffold();
    buildV1WithheldSuffixes(dir, { ...made(), list: listOf(ENDINGS) });
    // Months are compared, as one of the dates may be only a month: 31 July is
    // not later than 29 July, and 30 September is not later than September.
    expect(fs.readFileSync(path.join(dir, ENDING_FILE), 'utf8')).toBe([
      'callsign,suffix,start_date,suffix_earliest_date,suffix_earliest_date_is,start_in_a_later_month,suffix_in_list_2024-12',
      'G0AAA,AAA,2016-08-01,2016-07-29,entry last changed,yes,yes',
      'G1AAA,AAA,2016-07-31,2016-07-29,entry last changed,no,yes',
      'G4AAA,AAA,1985-03-01,2016-07-29,entry last changed,no,yes',
      'G8SOS,SOS,,2016-07-29,entry last changed,,yes',
      'M0BBB,BBB,2018-05-01,2020-12-10,entry last changed,no,yes',
      'M3QNF,QNF,2016-09-30,2016-09,date of list,no,no',
      'M7BBB,BBB,2026-01-09,2020-12-10,entry last changed,yes,yes',
      'M7QNF,QNF,2025-02-03,2016-09,date of list,yes,no',
      '',
    ].join('\n'));
  });

  it('CallsignsEndingInAWithheldSuffix_OnThePage_AreCountedAndThoseThatStartLaterAreListedWhenAskedFor', () => {
    const dir = scaffold();
    buildV1WithheldSuffixes(dir, { ...made(), list: listOf(ENDINGS) });
    const section = served(dir).querySelector('.withheld-endings');
    expect(norm(section?.querySelector('p')?.textContent)).toBe('In Ofcom’s list of 2 November 2026, 8 callsigns that end in one of these suffixes are Allocated.');
    expect(section?.querySelector('p a')?.getAttribute('href')).toBe(LIST_PAGE);
    expect([...section?.querySelectorAll('a[href$=".csv"]') ?? []].map((a) => a.getAttribute('href'))).toEqual([ENDING_FILE]);
    expect(norm(section?.textContent)).toContain('3 of them have a start date in a later month than the earliest date we have for the suffix. We draw no conclusion from that');
    // Some are offensive words, so they are not on the page until asked for.
    expect(section?.querySelector('details[open]')).toBeNull();
    const rows = [...section?.querySelectorAll('details tbody tr') ?? []].map((tr) => [...tr.children].map((c) => norm(c.textContent)));
    expect(rows).toEqual([
      ['M7BBB', '9 January 2026', '10 December 2020'],
      ['M7QNF', '3 February 2025', 'September 2016 Not in the list of December 2024.'],
      ['G0AAA', '1 August 2016', '29 July 2016'],
    ]);
    expect(section?.querySelector('details tbody a')?.getAttribute('href')).toBe('callsign.html?c=M7BBB');
  });

  it('CallsignsEndingInAWithheldSuffix_WhenOneOrNoneStartsLater_AreSaidInWordsThatFit', () => {
    const said = (rows: PublishedList['rows'], over?: Partial<PublishedList>) => {
      const dir = scaffold();
      buildV1WithheldSuffixes(dir, { ...made(), list: listOf(rows, over) });
      const section = served(dir).querySelector('.withheld-endings');
      return { text: norm(section?.textContent), fold: section?.querySelectorAll('details').length };
    };
    const one = said([allocated('G0AAA', '2016-08-01')]);
    expect(one.text).toContain('2026, 1 callsign that ends in one of these suffixes is Allocated.');
    expect(one.text).toContain('1 of them has a start date in a later month');
    expect(one.fold).toBe(1);
    const none = said([allocated('G4AAA', '1985-03-01')]);
    expect(none.text).toContain('None of them has a start date in a later month than the earliest date we have for the suffix.');
    expect(none.fold).toBe(0);
    // What the list is known not to have is said beside the count of it.
    expect(said([NOBODYS], { leavesOut: 'callsigns with a Z in them', leavesOutLetter: 'Z' }).text).toContain('2026, no callsign that ends in one of these suffixes is Allocated. The list leaves out callsigns with a Z in them.');
  });

  it('WithheldSuffixesPage_FromTheCommittedLists_AccountsForEverySuffix', () => {
    const held = committedWithheldSuffixes(listOf());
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
      'https://www.ofcom.org.uk/siteassets/resources/documents/about-ofcom/foi/2024/december/amateur-radio-licensee-callsigns.pdf?v=386929',
      RESPONSES,
      'https://web.archive.org/web/20241207084537id_/https://www.ofcom.org.uk/siteassets/resources/documents/about-ofcom/foi/2024/december/forbidden-amateur-radio-callsigns.csv?v=386925',
      'https://www.whatdotheyknow.com/request/issued_and_available_uk_amateur',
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

describe('build-v1-withheld-suffixes - a list of callsigns in the archive', { tags: ['data-validity'] }, () => {
  it('CallsignsEndingInAWithheldSuffix_InTheListOfDecember2026_AreAsManyAsThatListHolds', () => {
    const held = committedWithheldSuffixes(listOf(readOpenDataRows('2026-12-24')));
    const dir = scaffold(committedPage(), held.history.disclosures.map((d) => d.entry));
    buildV1WithheldSuffixes(dir, held);
    const rows = parse(fs.readFileSync(path.join(dir, ENDING_FILE), 'utf8'), { columns: true }) as Record<string, string>[];
    // Counted apart from the page, on 30 December 2026.
    expect(rows).toHaveLength(2754);
    expect(rows.filter((r) => r.start_in_a_later_month === 'yes')).toHaveLength(105);
    expect(rows.filter((r) => r.start_in_a_later_month === 'yes' && r['suffix_in_list_2024-12'] === 'no').map((r) => r.callsign)).toEqual(['G6ZFJ', 'M0ZFJ', 'M3QNF', 'M7QNF']);
    // Written in the list with a space after it that cannot be seen.
    expect(rows.find((r) => r.callsign.startsWith('2E1HON'))?.callsign).toBe('2E1HON');
    const doc = served(dir);
    expect(doc.querySelectorAll('.withheld-endings details tbody tr')).toHaveLength(105);
    // The site's limit is 5,000 elements a page.
    expect(doc.querySelectorAll('*').length).toBeLessThan(2500);
  });
});
