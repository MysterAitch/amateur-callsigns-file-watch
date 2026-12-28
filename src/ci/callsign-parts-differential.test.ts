import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { parse } from 'csv-parse/sync';
import { callsignParts, callsignTextFlags, canonicalCallsign } from '../../site/browser-query.js';
import { holderOfPrefix } from '../../site/prefix-country.js';
import { appendTable, statusMeaning, type SccHistory } from '../sources/rsgb-scc/history.ts';
import { contestCallsignHistory, contestCallsignTable, internationalSeriesTable, lookupTables, regionalLetterTable, temporaryLetterRows, temporaryLetterTable, temporarySuffixRows, temporarySuffixTable } from './build-callsign-shards.ts';
import { DIRS } from '../shared/constants.ts';
import { loadReferenceData, parseCallsign } from '../sources/ofcom-amateur/components.ts';

// The browser splits a typed callsign into its parts so a callsign with no
// record can still be shown part by part. The build splits every callsign it
// reads, and its split is the one the records carry. Two splitters that
// disagree is how a special-event callsign came to be answered with another
// callsign's record, so the browser's is held to the build's here: over a
// table with answers decided beforehand, and over every row of a real list.

// [typed, prefix series, regional letter, suffix] or [typed, null].
const KNOWN: readonly (readonly [string, string, string, string] | readonly [string, null])[] = [
  ['M7TEE', 'M7', '', 'TEE'],
  ['MW7TEE', 'M7', 'W', 'TEE'],
  ['G3UO', 'G3', '', 'UO'],
  ['GM3UO', 'G3', 'M', 'UO'],
  ['20ABC', '20', '', 'ABC'],
  ['2E0ABC', '20', 'E', 'ABC'],
  // A letter that is no regional letter is still the letter in that place.
  ['GQ3UO', 'G3', 'Q', 'UO'],
  // A single-letter suffix is a shape, whatever it is used for.
  ['G0A', 'G0', '', 'A'],
  // The special-event prefix: B is not a regional letter.
  ['GB3UO', null],
  ['GB100RSM', null],
  // A visitor's callsign is another shape altogether.
  ['M/F1ABC', null],
  ['MW/F1ABC', null],
  // Not callsigns of these shapes.
  ['HELLO', null],
  ['M7', null],
  ['7TEE', null],
  ['M77TEE', null],
  ['M7TE3', null],
  ['', null],
  // The special-event prefix's second letter after an M: a letter in that
  // place like any other, to both splitters.
  ['MB7TEE', 'M7', 'B', 'TEE'],
  ['2B0ABC', '20', 'B', 'ABC'],
];

// Where the two differ ON PURPOSE: the build cleans what it is given before
// splitting it, and the browser is handed text already cleaned. These are
// split by the build and refused here.
const UNCLEANED: readonly string[] = ['m7tee', 'M7 TEE'];

// What the build makes of a callsign, in the browser splitter's terms.
const ref = loadReferenceData();
function buildSplit(callsign: string): { pre: string; rsl: string; sfx: string } | null {
  const row = parseCallsign(callsign, '', ref);
  return row.parseStatus === 'parsed' ? { pre: row.prefixSeries, rsl: row.rsl, sfx: row.suffix } : null;
}

// Every callsign of the standard shape over a small alphabet, and the same
// with each part spoiled: 3 first characters, 27 second places (none, or any
// letter), 10 digits, and these endings.
const ENDINGS: readonly string[] = ['A', 'ZZ', 'TEE', 'CFM', 'ABCD', '', '7', 'A1', '/P'];

// The things the build notes about a callsign that depend on its text and the
// reference tables alone, and so can be said of a callsign with no record.
const TEXT_FLAGS: readonly string[] = ['forbidden-suffix', 'suffix-length-abnormal', 'unknown-prefix-series', 'unknown-rsl'];
function buildTextFlags(callsign: string): string[] {
  return parseCallsign(callsign, '', ref).flags.filter((f) => TEXT_FLAGS.includes(f));
}
function* grid(): Generator<string> {
  const seconds = ['', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
  for (const first of ['G', 'M', '2', 'X', '']) {
    for (const second of seconds) {
      for (const digit of ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '']) {
        for (const ending of ENDINGS) yield `${first}${second}${digit}${ending}`;
      }
    }
  }
}

describe('callsign parts - the browser split against the build split', { tags: ['unit'] }, () => {
  it('CallsignParts_ForEachKnownCallsign_GivesThePartsDecidedBeforehand', () => {
    for (const [typed, pre, rsl, sfx] of KNOWN) {
      const expected = pre === null ? null : { pre, rsl, sfx };
      expect(callsignParts(typed), JSON.stringify(typed)).toEqual(expected);
    }
  });

  it('CallsignParts_ForEachKnownCallsign_IsWhatTheBuildMakesOfItToo', () => {
    for (const [typed] of KNOWN) {
      // The build calls an empty value 'empty' and the browser has nothing to
      // split: both null here.
      expect(callsignParts(typed), JSON.stringify(typed)).toEqual(buildSplit(typed));
    }
  });

  it('CallsignParts_ForTextNotYetCleaned_IsRefusedWhereTheBuildCleansAndSplits', () => {
    for (const typed of UNCLEANED) {
      expect(callsignParts(typed), JSON.stringify(typed)).toBeNull();
      expect(buildSplit(typed), JSON.stringify(typed)).not.toBeNull();
    }
  });

  it('CallsignParts_OverEveryShapeOnAGrid_AgreesWithTheBuildsOwnSplit', () => {
    const disagreements: string[] = [];
    let total = 0;
    let split = 0;
    let withMiddleLetter = 0;
    for (const typed of grid()) {
      total += 1;
      const browser = callsignParts(typed);
      const build = buildSplit(typed);
      if (browser !== null) split += 1;
      if (browser !== null && browser.rsl !== '') withMiddleLetter += 1;
      if (JSON.stringify(browser) !== JSON.stringify(build)) disagreements.push(`${JSON.stringify(typed)}: build ${JSON.stringify(build)}, browser ${JSON.stringify(browser)}`);
      // The lookup resolves a typed form through canonicalCallsign and names
      // its middle letter through callsignParts: the two must be speaking of
      // the same callsign, or the note on a resolved form names the wrong one.
      // The one shape the lookup resolves that has no parts to split is the
      // visitor's (M/..., with a slash); anything else unsplit resolves to
      // nothing.
      const resolved = canonicalCallsign(typed);
      if (browser !== null) {
        const expected = `${browser.pre[0]}${browser.pre[1]}${browser.sfx}`;
        if (resolved !== expected) disagreements.push(`${JSON.stringify(typed)}: resolves to ${JSON.stringify(resolved)}, parts spell ${JSON.stringify(expected)}`);
      } else if (resolved !== null && !resolved.includes('/')) {
        disagreements.push(`${JSON.stringify(typed)}: resolves to ${JSON.stringify(resolved)} but has no parts`);
      }
    }
    expect(disagreements.slice(0, 10)).toEqual([]);
    // The counts are worked out from the grid, not read off a run, so a grid
    // that came out empty, or all refused, cannot pass as agreement.
    //   Texts: 5 firsts x 27 seconds x 11 digits x 9 endings.
    //   Of the standard shape: G, M, or 2, then any of 27 seconds, a real
    //   digit (10), and a letters-only ending (5): 3 x 27 x 10 x 5 = 4,050,
    //   less GB (10 x 5 = 50) = 4,000. An empty first with G or M second
    //   spells the same bare callsigns again: 2 x 10 x 5 = 100. So 4,100.
    //   With a middle letter: 3 x 26 x 10 x 5 = 3,900, less GB's 50 = 3,850.
    expect(total).toBe(5 * 27 * 11 * 9);
    expect(split).toBe(4100);
    expect(withMiddleLetter).toBe(3850);
  });

  it('CallsignTextFlags_OverEveryShapeOnAGrid_AreTheOnesTheBuildRaisesFromTheTextAlone', () => {
    // The three tables as the build puts them in the manifest.
    const tables = { regionalLetters: regionalLetterTable(), ...lookupTables(ref) };
    const disagreements: string[] = [];
    const counts: Record<string, number> = {};
    for (const typed of grid()) {
      const parts = callsignParts(typed);
      if (parts === null) continue;
      const browser = callsignTextFlags(parts, tables);
      const build = buildTextFlags(typed);
      for (const f of browser) counts[f] = (counts[f] ?? 0) + 1;
      if (JSON.stringify(browser) !== JSON.stringify(build)) disagreements.push(`${typed}: build ${JSON.stringify(build)}, browser ${JSON.stringify(browser)}`);
    }
    expect(disagreements.slice(0, 10)).toEqual([]);
    // Worked out from the grid and the reference tables before the run. Each
    // G digit spells 135 callsigns (26 seconds x 5 endings, GB left out, and
    // 5 more from the empty first); each M digit 140; each 2 digit 135.
    //   Withheld suffix: one ending in five (CFM) of 4,100.
    //   Unusual length: two endings in five (A and ABCD).
    //   Series not in the table: G9 (135), M2 and M4 (280), 22 to 29 (1,080).
    //   Second letter not in the table: 12 of 26 letters, B among them, so
    //   11 after G (GB is no callsign of this shape) and 12 after M and 2,
    //   each x 10 digits x 5 endings: 550 + 600 + 600.
    expect(counts).toEqual({
      'forbidden-suffix': 820,
      'suffix-length-abnormal': 1640,
      'unknown-prefix-series': 1495,
      'unknown-rsl': 1750,
    });
  });

  it('CallsignTextFlags_WhenTheDataCarriesNoTables_ClaimsNothingTheTablesWouldHaveToSay', () => {
    // Without the tables only the suffix's length can be judged; nothing is
    // called unlisted for want of a list to look in.
    expect(callsignTextFlags({ pre: 'G9', rsl: 'Q', sfx: 'CFM' }, {})).toEqual([]);
    expect(callsignTextFlags({ pre: 'G9', rsl: 'Q', sfx: 'ABCD' }, {})).toEqual(['suffix-length-abnormal']);
  });

  it('CallsignParts_OverEveryRowOfARealList_AgreesWithTheBuildsOwnSplit', () => {
    const file = path.join(DIRS.archive, '2026-06-23', 'components.csv');
    const rows = parse(fs.readFileSync(file, 'utf8'), { columns: true, skip_empty_lines: true }) as Record<string, string>[];
    // This list holds 158,208 rows the build split and 110 it did not: a test
    // that read an empty file would agree with anything. Only 22 of the split
    // rows carry a middle letter (the register stores callsigns without one),
    // so the middle letter is bound by the grid above, not by this list.
    const parsed = rows.filter((r) => r.parse_status === 'parsed');
    const others = rows.filter((r) => r.parse_status !== 'parsed');
    expect(parsed.length).toBe(158_208);
    expect(others.length).toBe(110);
    expect(parsed.filter((r) => r.rsl !== '').length).toBe(22);

    const disagreements: string[] = [];
    for (const r of parsed) {
      const got = callsignParts(r.cleaned);
      if (got === null || got.pre !== r.prefix_series || got.rsl !== r.rsl || got.sfx !== r.suffix) {
        disagreements.push(`${r.cleaned}: build ${r.prefix_series}|${r.rsl}|${r.suffix}, browser ${JSON.stringify(got)}`);
      }
    }
    // A row the build could not split into these parts must not be split here.
    for (const r of others) {
      const got = callsignParts(r.cleaned);
      if (got !== null) disagreements.push(`${r.cleaned}: build says ${r.parse_status}, browser ${JSON.stringify(got)}`);
    }
    expect(disagreements.slice(0, 10)).toEqual([]);
  });
});

describe('regional letters - the table the lookup page is sent', { tags: ['unit'] }, () => {
  it('RegionalLetterTable_FromTheReferenceData_NamesEachLettersPlaceAndWhoUsesIt', () => {
    const table = regionalLetterTable();
    expect(Object.keys(table).sort().join('')).toBe('CDEHIJMNPSTUWX');
    expect(table.W).toEqual({ region: 'Wales', scope: 'all' });
    expect(table.C).toEqual({ region: 'Wales', scope: 'full-club-only' });
    expect(table.M).toEqual({ region: 'Scotland', scope: 'all' });
    // Letters used for a time and not listed in the reference data are absent,
    // and B, the special-event prefix's second letter, is not one.
    expect(Object.hasOwn(table, 'Q')).toBe(false);
    expect(Object.hasOwn(table, 'B')).toBe(false);
  });

  it('TemporaryLetterTable_FromTheReferenceData_NamesTheCoronationLetterAndWhenItCouldBeUsed', () => {
    expect(temporaryLetterTable()).toEqual({
      // Limited to a place, as K is. Sources disagree on when its use in 2009
      // began, so that row gives only when it ended.
      A: [
        { occasion: 'Homecoming Scotland', period: 'a period ending on 30 November 2009', notice: 'not-stated', recordedBy: '425 DX News (Italy)', scope: 'by licensees resident in Scotland' },
        { occasion: 'Homecoming Scotland', period: 'the period from 25 January to 30 November 2014', notice: 'required', recordedBy: 'The RSGB', scope: 'by licensees with a main station address in Scotland' },
      ],
      K: [{ occasion: 'Kernow, the Cornish word for Cornwall, following the recognition of the Cornish people under the Framework Convention on National Minorities', period: 'the period from 1 January to 31 December 2016', notice: 'required', recordedBy: 'The RSGB', scope: 'by licensees with a main station address in Cornwall' }],
      O: [{ occasion: 'the Olympic and Paralympic Games', period: 'the period from 21 July to 9 September 2012', notice: 'required', recordedBy: 'The RSGB' }],
      // Two occasions in 2022, three months apart: neither is the other.
      Q: [
        { occasion: 'the Golden Jubilee', period: 'June 2002', notice: 'not-stated', recordedBy: 'The Radiocommunications Agency' },
        { occasion: 'the Diamond Jubilee', period: 'the period from 5 May to 10 June 2012', notice: 'required', recordedBy: 'The RSGB' },
        { occasion: 'the Platinum Jubilee', period: 'June 2022', notice: 'required', recordedBy: 'Ofcom' },
        { occasion: 'the period of national mourning', period: 'the six days from 14 to 19 September 2022', notice: 'required', recordedBy: 'The RSGB' },
      ],
      // Earliest first, as the page will say them.
      R: [
        { occasion: 'the wedding of the Duke and Duchess of Cambridge', period: 'the period from 29 April to 9 May 2011', notice: 'required', recordedBy: 'The RSGB' },
        { occasion: 'the wedding of the Duke and Duchess of Sussex', period: 'the period from 19 to 21 May 2018', notice: 'required', recordedBy: 'The RSGB' },
        { occasion: 'the Coronation', period: 'May and June 2023', notice: 'required', recordedBy: 'The RSGB' },
      ],
      V: [{ occasion: 'the centenary of the RSGB', period: 'the period from 5 to 31 July 2013', notice: 'required', recordedBy: 'The RSGB' }],
    });
  });

  it('TemporaryLetterRows_FromTheReferenceData_KeepEachRowsSourcesAndTheExamplesTheirSourcesGive', () => {
    const rows = temporaryLetterRows();
    // Earliest first.
    expect(rows.map((r) => `${r.letter} ${r.period}`)).toEqual([
      'Q June 2002', 'A a period ending on 30 November 2009', 'R the period from 29 April to 9 May 2011', 'Q the period from 5 May to 10 June 2012',
      'O the period from 21 July to 9 September 2012', 'V the period from 5 to 31 July 2013', 'A the period from 25 January to 30 November 2014',
      'K the period from 1 January to 31 December 2016', 'R the period from 19 to 21 May 2018',
      'Q June 2022', 'Q the six days from 14 to 19 September 2022', 'R May and June 2023',
    ]);
    // No row gives a bare year: each says when in the year, as far as is known.
    for (const row of rows) expect(row.period, row.letter).not.toMatch(/^\d{4}$/);
    for (const row of rows) expect(row.sources.length, `${row.letter} ${row.period}`).toBeGreaterThan(0);
    const POLICY = 'https://www.ofcom.org.uk/__data/assets/pdf_file/0025/86173/Policy-on-temporary-call-signs-and-call-sign-enhancement.pdf';
    const GUIDANCE = 'https://www.ofcom.org.uk/siteassets/resources/documents/manage-your-licence/amateur/amateur_radio_licence_guidance_for_licensees.pdf';
    const of = (letter: string, period: string) => rows.find((r) => r.letter === letter && r.period === period);
    const RSGB_2012 = 'https://web.archive.org/web/20120205194802/http://www.rsgb.org/news/articlelinks.php?id=0263';
    // The source the dates come from is first; the policy, which says
    // "throughout 2012", is kept beside it.
    expect(of('O', 'the period from 21 July to 9 September 2012')?.sources[0]).toBe(RSGB_2012);
    expect(of('O', 'the period from 21 July to 9 September 2012')?.sources).toContain(POLICY);
    expect(of('O', 'the period from 21 July to 9 September 2012')?.example).toBe('2O0ABC');
    const MOURNING = 'https://rsgb.org/main/blog/news/gb2rs/headlines/2022/09/16/special-regional-secondary-locator-q/';
    expect(of('Q', 'the six days from 14 to 19 September 2022')?.sources).toEqual([MOURNING, GUIDANCE]);
    expect(of('Q', 'the six days from 14 to 19 September 2022')?.example).toBe('2Q0ABC');
    // The policy names A and gives no year, so it stands behind both years.
    for (const a of rows.filter((r) => r.letter === 'A')) {
      expect(a.sources).toContain(POLICY);
      expect(a.example).toBe('MA6ABC');
    }
    // An example is given only where a source gives one.
    expect(rows.filter((r) => r.example !== '').map((r) => r.letter)).toEqual(['A', 'R', 'O', 'V', 'A', 'Q']);
    // What a source adds beyond the row's own facts, such as how many took
    // it up, is kept apart from the sources the row rests on.
    const further = rows.filter((r) => r.further.length > 0);
    expect(further.map((r) => r.letter)).toEqual(['R', 'Q', 'O', 'A', 'K']);
    for (const r of further) expect(r.further.filter((url) => r.sources.includes(url)), r.letter).toEqual([]);
  });

  it('TemporaryLetterTable_FromRowsWithAWrongScopeOrExample_RefusesEachAndNamesWhatIsWrong', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'temp-letters-more-'));
    const head = 'letter,occasion,period,notice_of_variation,recorded_by,sources,scope,example\n';
    const csv = (name: string, body: string): string => {
      const file = path.join(dir, `${name}.csv`);
      fs.writeFileSync(file, head + body);
      return file;
    };
    const src = 'https://example.org/a';
    try {
      // An example must show the letter where the letter goes: second.
      expect(() => temporaryLetterTable(csv('elsewhere', `O,an occasion,2012,not-stated,Ofcom,${src},,20OABC\n`), {})).toThrow(/example for the letter O.*"20OABC"/);
      expect(() => temporaryLetterTable(csv('lower', `O,an occasion,2012,not-stated,Ofcom,${src},,2o0abc\n`), {})).toThrow(/example for the letter O.*"2o0abc"/);
      // A scope is words to follow "in callsigns": no stray space to double up or run on.
      expect(() => temporaryLetterTable(csv('spaced', `A,an occasion,2009,not-stated,Ofcom,${src}, by some licensees,\n`), {})).toThrow(/scope for the letter A/);
      // The control: both are kept on the row, and only the scope goes to the page.
      const good = csv('good', `A,an occasion,2009,not-stated,Ofcom,${src},by some licensees,MA6ABC\nO,another,2012,not-stated,Ofcom,${src},,\n`);
      expect(temporaryLetterTable(good, {})).toEqual({
        A: [{ occasion: 'an occasion', period: '2009', notice: 'not-stated', recordedBy: 'Ofcom', scope: 'by some licensees' }],
        O: [{ occasion: 'another', period: '2012', notice: 'not-stated', recordedBy: 'Ofcom' }],
      });
      expect(temporaryLetterRows(good, {}).map((r) => [r.letter, r.scope, r.example, r.sources])).toEqual([['A', 'by some licensees', 'MA6ABC', [src]], ['O', '', '', [src]]]);
    } finally {
      fs.rmSync(dir, { recursive: true });
    }
  });

  it('TemporaryLetterRows_FromAFurtherLinkThatIsWrong_RefusesItAndNamesTheLetter', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'temp-letters-further-'));
    const csv = (name: string, further: string): string => {
      const file = path.join(dir, `${name}.csv`);
      fs.writeFileSync(file, `letter,occasion,period,notice_of_variation,recorded_by,sources,scope,example,further\nO,an occasion,May 2012,not-stated,Ofcom,https://example.org/a,,,${further}\n`);
      return file;
    };
    try {
      expect(() => temporaryLetterRows(csv('http', 'http://example.org/b'), {})).toThrow(/further link for the letter O.*https/);
      expect(() => temporaryLetterRows(csv('same', 'https://example.org/a'), {})).toThrow(/further link for the letter O.*already a source/);
      // The controls: links, and none.
      expect(temporaryLetterRows(csv('two', 'https://example.org/b https://example.org/c'), {})[0].further).toEqual(['https://example.org/b', 'https://example.org/c']);
      expect(temporaryLetterRows(csv('none', ''), {})[0].further).toEqual([]);
    } finally {
      fs.rmSync(dir, { recursive: true });
    }
  });

  it('TemporarySuffixRows_FromTheReferenceData_AreEarliestFirstAndKeepTheirSources', () => {
    const rows = temporarySuffixRows();
    expect(rows.map((r) => `${r.suffix} ${r.period}`)).toEqual([
      '2K January 2000', 'YOTA the period from 5 to 12 August 2017', 'NHS the period from 17 April 2020', 'NHS the period from 19 December 2020 to 9 January 2021',
      '2ZE the period from 1 to 26 December 2021', '70 June 2022', '23C May and June 2023',
    ]);
    for (const row of rows) {
      expect(row.sources.length, row.suffix).toBeGreaterThan(0);
      expect(row.period, row.suffix).not.toMatch(/^\d{4}$/);
    }
  });

  it('TemporarySuffixTable_FromTheReferenceData_NamesEachSuffixAndWhenItCouldBeAdded', () => {
    expect(temporarySuffixTable()).toEqual({
      '23C': [{ reason: 'for the Coronation', period: 'May and June 2023', notice: 'not-required', recordedBy: 'The RSGB' }],
      '2K': [{ reason: 'to celebrate the Millennium', period: 'January 2000', notice: 'not-stated', recordedBy: '425 DX News (Italy)' }],
      '2ZE': [{ reason: 'to mark the centenary of the first amateur radio signals crossing the Atlantic', period: 'the period from 1 to 26 December 2021', notice: 'not-required', recordedBy: 'The RSGB' }],
      70: [{ reason: 'for the Platinum Jubilee', period: 'June 2022', notice: 'not-required', recordedBy: 'The RSGB' }],
      YOTA: [{ reason: 'for clubs taking part in YOTA through local events', period: 'the period from 5 to 12 August 2017', notice: 'not-stated', recordedBy: 'The RSGB' }],
      // Sources disagree on when the first use ended, so only its start is given.
      NHS: [
        { reason: 'in recognition of the NHS', period: 'the period from 17 April 2020', notice: 'not-stated', recordedBy: 'The RSGB' },
        { reason: 'for the Get On the Air for Christmas campaign', period: 'the period from 19 December 2020 to 9 January 2021', notice: 'not-stated', recordedBy: 'The RSGB' },
      ],
    });
  });

  it('TemporarySuffixTable_FromFilesThatAreWrong_RefusesEachAndNamesWhatIsWrong', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'temp-suffixes-'));
    const head = 'suffix,reason,period,notice_of_variation,recorded_by,sources\n';
    const csv = (name: string, body: string): string => {
      const file = path.join(dir, `${name}.csv`);
      fs.writeFileSync(file, head + body);
      return file;
    };
    const src = 'https://example.org/a';
    try {
      expect(() => temporarySuffixTable(csv('slash', `/23C,for the Coronation,May 2023,required,The RSGB,${src}\n`))).toThrow(/not one to six capital letters or digits: "\/23C"/);
      expect(() => temporarySuffixTable(csv('lower', `nhs,for the Coronation,May 2023,required,The RSGB,${src}\n`))).toThrow(/not one to six capital letters or digits: "nhs"/);
      expect(() => temporarySuffixTable(csv('twice', `23C,for the Coronation,May 2023,required,The RSGB,${src}\n23C,for the Coronation,May 2023,required,Ofcom,${src}\n`))).toThrow(/suffix 23C.*for the Coronation.*May 2023.*twice/);
      expect(() => temporarySuffixTable(csv('nowhy', `23C,,May 2023,required,The RSGB,${src}\n`))).toThrow(/no reason for the suffix 23C/);
      expect(() => temporarySuffixTable(csv('nowhen', `23C,for the Coronation,,required,The RSGB,${src}\n`))).toThrow(/no period for the suffix 23C/);
      expect(() => temporarySuffixTable(csv('nonov', `23C,for the Coronation,May 2023,optional,The RSGB,${src}\n`))).toThrow(/suffix 23C.*"optional"/);
      expect(() => temporarySuffixTable(csv('nobody', `23C,for the Coronation,May 2023,required,,${src}\n`))).toThrow(/does not say who records.*suffix 23C/);
      expect(() => temporarySuffixTable(csv('nosource', '23C,for the Coronation,May 2023,required,The RSGB,\n'))).toThrow(/no source for the suffix 23C/);
      // The control: a right file is read, suffixes in order, occasions in the file's order.
      expect(temporarySuffixTable(csv('good', `NHS,in recognition of the NHS,2020,not-stated,Ofcom,${src}\n23C,for the Coronation,May 2023,not-required,The RSGB,${src}\nNHS,for another occasion,2021,required,Ofcom,${src}\n`)))
        .toEqual({
          '23C': [{ reason: 'for the Coronation', period: 'May 2023', notice: 'not-required', recordedBy: 'The RSGB' }],
          NHS: [
            { reason: 'in recognition of the NHS', period: '2020', notice: 'not-stated', recordedBy: 'Ofcom' },
            { reason: 'for another occasion', period: '2021', notice: 'required', recordedBy: 'Ofcom' },
          ],
        });
    } finally {
      fs.rmSync(dir, { recursive: true });
    }
  });

  it('TemporaryLetterTable_ForALetterUsedOnMoreThanOneOccasion_CarriesEachInTheFilesOrder', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'temp-letters-many-'));
    const file = path.join(dir, 'many.csv');
    const src = 'https://example.org/a';
    fs.writeFileSync(file, 'letter,occasion,period,notice_of_variation,recorded_by,sources\n'
      + `Q,a jubilee,June 2002,not-stated,A society,${src}\n`
      + `R,the Coronation,May 2023,required,The RSGB,${src}\n`
      + `Q,another jubilee,June 2022,not-required,Ofcom,${src} ${src}\n`);
    try {
      expect(temporaryLetterTable(file, {})).toEqual({
        Q: [
          { occasion: 'a jubilee', period: 'June 2002', notice: 'not-stated', recordedBy: 'A society' },
          { occasion: 'another jubilee', period: 'June 2022', notice: 'not-required', recordedBy: 'Ofcom' },
        ],
        R: [{ occasion: 'the Coronation', period: 'May 2023', notice: 'required', recordedBy: 'The RSGB' }],
      });
    } finally {
      fs.rmSync(dir, { recursive: true });
    }
  });

  it('TemporaryLetterTable_FromFilesThatAreWrong_RefusesEachAndNamesWhatIsWrong', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'temp-letters-'));
    const head = 'letter,occasion,period,notice_of_variation,recorded_by,sources\n';
    const csv = (name: string, body: string): string => {
      const file = path.join(dir, `${name}.csv`);
      fs.writeFileSync(file, head + body);
      return file;
    };
    const regional = { W: { region: 'Wales', scope: 'all' } };
    const src = 'https://example.org/a';
    try {
      expect(() => temporaryLetterTable(csv('shape', `RR,the Coronation,May 2023,required,The RSGB,${src}\n`), regional)).toThrow(/not one capital letter: "RR"/);
      // One occasion entered twice would be said twice on the page.
      expect(() => temporaryLetterTable(csv('twice', `R,the Coronation,May 2023,required,The RSGB,${src}\nR,the Coronation,May 2023,required,Ofcom,${src}\n`), regional)).toThrow(/letter R.*the Coronation.*May 2023.*twice/);
      // A letter cannot both stand for a place and be said to stand for none.
      expect(() => temporaryLetterTable(csv('both', `W,the Coronation,May 2023,required,The RSGB,${src}\n`), regional)).toThrow(/letter W.*regional letter/);
      expect(() => temporaryLetterTable(csv('nowhy', `R,,May 2023,required,The RSGB,${src}\n`), regional)).toThrow(/no occasion for the letter R/);
      expect(() => temporaryLetterTable(csv('nowhen', `R,the Coronation,,required,The RSGB,${src}\n`), regional)).toThrow(/no period for the letter R/);
      // The page has words for three answers and no others.
      expect(() => temporaryLetterTable(csv('nonov', `R,the Coronation,May 2023,optional,The RSGB,${src}\n`), regional)).toThrow(/letter R.*"optional"/);
      expect(() => temporaryLetterTable(csv('blanknov', `R,the Coronation,May 2023,,The RSGB,${src}\n`), regional)).toThrow(/letter R.*""/);
      // What the page says is what somebody else published: it names them,
      // and no source means no row.
      expect(() => temporaryLetterTable(csv('nobody', `R,the Coronation,May 2023,required,,${src}\n`), regional)).toThrow(/does not say who records.*letter R/);
      expect(() => temporaryLetterTable(csv('nosource', 'R,the Coronation,May 2023,required,The RSGB,\n'), regional)).toThrow(/no source for the letter R/);
      expect(() => temporaryLetterTable(csv('badsource', 'R,the Coronation,May 2023,required,The RSGB,rsgb.org\n'), regional)).toThrow(/no source for the letter R/);
      // The control: a right file is read, letters in order, and the sources stay behind.
      expect(temporaryLetterTable(csv('good', `R,the Coronation,May 2023,required,The RSGB,${src}\nA,an occasion,June 2001,not-stated,Ofcom,${src} ${src}\n`), regional))
        .toEqual({
          A: [{ occasion: 'an occasion', period: 'June 2001', notice: 'not-stated', recordedBy: 'Ofcom' }],
          R: [{ occasion: 'the Coronation', period: 'May 2023', notice: 'required', recordedBy: 'The RSGB' }],
        });
    } finally {
      fs.rmSync(dir, { recursive: true });
    }
  });

  it('LookupTables_FromTheReferenceData_CarryEachSeriesAndEveryWithheldSuffix', () => {
    const tables = lookupTables(ref);
    expect(Object.keys(tables.prefixSeries).length).toBe(19);
    expect(tables.prefixSeries.M7).toEqual({ level: 'Foundation', status: 'currently-issuing' });
    expect(tables.prefixSeries['20']).toEqual({ level: 'Intermediate', status: 'formerly-issued' });
    expect(Object.hasOwn(tables.prefixSeries, 'G9')).toBe(false);
    expect(tables.withheldSuffixes.length).toBe(1466);
    expect(tables.withheldSuffixes).toContain('CFM');
    expect(tables.withheldSuffixes).not.toContain('TEE');
    // In order, so the built file is the same from one build to the next.
    expect([...tables.withheldSuffixes].sort()).toEqual(tables.withheldSuffixes);
  });

  it('LookupTables_ForASeriesWithALevelOrStatusThePageHasNoWordsFor_RefusesIt', () => {
    const series = (level: string, status: string) => ({
      ...ref,
      prefixSeries: new Map([['M7', { stationLevel: level, issuingStatus: status, rslRequired: false, introduced: '' }]]),
    });
    expect(() => lookupTables(series('Foundation', 'paused'))).toThrow(/M7.*issuing status.*"paused"/);
    expect(() => lookupTables(series('Novice', 'currently-issuing'))).toThrow(/M7.*station level.*"Novice"/);
    expect(lookupTables(series('Full', 'formerly-issued')).prefixSeries).toEqual({ M7: { level: 'Full', status: 'formerly-issued' } });
  });

  it('ContestCallsignTable_FromTheReferenceData_CarriesEveryCodeUnderTheStatusAsPublished', () => {
    const table = contestCallsignTable();
    // The whole namespace: G or M, ten digits, twenty-six letters.
    const codes = Object.values(table.byStatus).flat();
    expect(codes.length).toBe(520);
    expect(new Set(codes).size).toBe(520);
    // The table is refreshed monthly, so which code has which status, and the
    // day of update, are not pinned here: only what holds across refreshes.
    // That a status is carried as spelt is shown on a constructed file below.
    expect(Object.keys(table.byStatus)).toContain('Issued');
    expect(Object.keys(table.byStatus)).toEqual([...Object.keys(table.byStatus)].sort());
    expect(table.updated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Only codes and statuses are here: every entry is a three-character code.
    expect(Object.keys(table)).toEqual(['updated', 'byStatus']);
    expect(codes.filter((code) => !/^[GM]\d[A-Z]$/.test(code))).toEqual([]);
  });

  it('ContestCallsignTable_FromFilesThatAreWrong_RefusesEachAndNamesWhatIsWrong', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scc-table-'));
    const head = 'scc_code,base_callsign,status,notes\n';
    const goodMeta = path.join(dir, 'good.meta.json');
    fs.writeFileSync(goodMeta, JSON.stringify({ upstreamUpdated: { iso: '2026-12-01' } }));
    const csv = (name: string, body: string): string => {
      const file = path.join(dir, `${name}.csv`);
      fs.writeFileSync(file, head + body);
      return file;
    };
    try {
      expect(() => contestCallsignTable(csv('twice', 'G0A,GW4SKA,Issued,\nG0A,M0BUL,Issued,\n'), goodMeta)).toThrow(/lists the code G0A twice/);
      expect(() => contestCallsignTable(csv('shape', '20A,GW4SKA,Issued,\n'), goodMeta)).toThrow(/not G or M, a digit, and a letter: "20A"/);
      expect(() => contestCallsignTable(csv('long', 'GW0A,GW4SKA,Issued,\n'), goodMeta)).toThrow(/not G or M, a digit, and a letter: "GW0A"/);
      expect(() => contestCallsignTable(csv('nostatus', 'G0A,GW4SKA,,\n'), goodMeta)).toThrow(/gives no status for the code G0A/);
      for (const [name, meta] of [['nodate', {}], ['baddate', { upstreamUpdated: { iso: 'December 2026' } }], ['numdate', { upstreamUpdated: { iso: 20261201 } }]] as const) {
        const metaFile = path.join(dir, `${name}.meta.json`);
        fs.writeFileSync(metaFile, JSON.stringify(meta));
        expect(() => contestCallsignTable(csv(`ok-${name}`, 'G0A,GW4SKA,Issued,\n'), metaFile), name).toThrow(/gives no day the table was updated/);
      }
      // The control: right files are read, and sorted.
      expect(contestCallsignTable(csv('good', 'M5Z,,Withdrawb,\nG0B,,Available,\nG0A,GW4SKA,Issued,\n'), goodMeta))
        .toEqual({ updated: '2026-12-01', byStatus: { Available: ['G0B'], Issued: ['G0A'], Withdrawb: ['M5Z'] } });
    } finally {
      fs.rmSync(dir, { recursive: true });
    }
  });

  it('ContestCallsignHistory_FromCopiesWithKnownChanges_GivesEachCodeItsChangesAndTheCallsignItIsAgainst', () => {
    const rows = (all: string): { scc_code: string; base_callsign: string; status: string }[] => all.split(' ').map((row) => {
      const [scc_code, base_callsign, status] = row.split(',');
      return { scc_code, base_callsign, status };
    });
    let history: SccHistory = { tables: [], rows: [] };
    for (const [fetched, updated, all] of [
      ['2026-01-05', '2026-01-01', 'G0A,M7TEE,Issued G0B,,Available G0C,,Available G0D,M7TEE,Issued G0F,M7TEE,Issued'],
      // Fetched a month on with the same date: G0B changes, and G0C's status
      // is only spelt another way.
      ['2026-02-05', '2026-01-01', 'G0A,M7TEE,Issued G0B,M7TEE,Issued G0C,,available G0D,M7TEE,Issued G0F,M7TEE,Issued'],
      // G0A passes to another callsign, G0D leaves the table, G0E joins it.
      ['2026-03-05', '2026-03-01', 'G0A,M7TEF,Issued G0B,,Withdrawn G0C,,available G0E,,Available G0F,M7TEE,Issued'],
    ]) history = appendTable(history, { fetched, updated, url: 'https://example.test/', rows: rows(all) });

    const said = contestCallsignHistory(history);

    expect(said).toEqual({
      tables: [{ day: '2026-01-01' }, { day: '2026-02-05', fetched: true }, { day: '2026-03-01' }],
      changes: {
        G0A: [{ t: 0, s: 'Issued', c: 'M7TEE' }, { t: 2, s: 'Issued', c: 'M7TEF', other: true }],
        G0B: [{ t: 0, s: 'Available' }, { t: 1, s: 'Issued', c: 'M7TEE' }, { t: 2, s: 'Withdrawn' }],
        // No change, but the earliest table's own spelling is not the newest's.
        G0C: [{ t: 0, s: 'Available' }],
        G0D: [{ t: 0, s: 'Issued', c: 'M7TEE' }, { t: 2, s: '' }],
        G0E: [{ t: 2, s: 'Available' }],
        // The same in every copy, and here for the callsign it is against.
        G0F: [{ t: 0, s: 'Issued', c: 'M7TEE' }],
      },
    });
    // A new date of its own, but one before the day shown for the table before
    // it: shown by that date, the two would stand in the wrong order.
    const late = [['2027-01-01', '2026-12-28', 'Issued'], ['2027-02-01', '2026-12-28', 'Withdrawn'], ['2027-03-01', '2027-01-15', 'Available']]
      .reduce<SccHistory>((all, [fetched, updated, status]) => appendTable(all, { fetched, updated, url: 'https://example.test/', rows: rows(`G0A,,${status}`) }), { tables: [], rows: [] });
    expect(contestCallsignHistory(late).tables).toEqual([{ day: '2026-12-28' }, { day: '2027-02-01', fetched: true }, { day: '2027-03-01', fetched: true }]);
    const named = appendTable({ tables: [], rows: [] }, { fetched: '2026-01-05', updated: '2026-01-01', url: 'https://example.test/', rows: rows('G0A,M7TEE(club),Issued') });
    expect(() => contestCallsignHistory(named)).toThrow(/G0A.*M7TEE\(club\)/);
  });

  it('ContestCallsignHistory_FromAListOfHeldCallsignsOnly_SaysWhoHeldEachAndMarksTheList', () => {
    const saved = (timestamp: string): string => `https://web.archive.org/web/${timestamp}/http://example.test/`;
    const list = appendTable({ tables: [], rows: [] }, { fetched: '2013-01-16', updated: '2013-01-16', heldOnly: true, url: saved('20130116061912'), rows: [
      { scc_code: 'G0A', base_callsign: 'M7TEE', status: '', held_by: 'An Example Club' },
      { scc_code: 'G0B', base_callsign: 'M7TEF', status: '', held_by: 'INDIVIDUAL' },
      { scc_code: 'G0E', base_callsign: 'M7TEE', status: '', held_by: 'An Example Club' },
    ] });
    const both = appendTable(list, { fetched: '2015-10-21', updated: '2015-10-20', url: saved('20151021234906'), rows: [
      { scc_code: 'G0A', base_callsign: '', status: 'Withdrawn' },
      { scc_code: 'G0B', base_callsign: 'M7TEG', status: '', held_by: 'Individual' },
      { scc_code: 'G0C', base_callsign: '', status: 'Available' },
      { scc_code: 'G0E', base_callsign: 'M7TEF', status: '', held_by: 'Another Club' },
    ] });
    expect(contestCallsignHistory(both)).toEqual({
      tables: [{ day: '2013-01-16', saved: '20130116061912', heldOnly: true }, { day: '2015-10-20', saved: '20151021234906' }],
      changes: {
        G0A: [{ t: 0, s: '', c: 'M7TEE', h: 'An Example Club' }, { t: 1, s: 'Withdrawn' }],
        G0B: [{ t: 0, s: '', c: 'M7TEF', h: 'INDIVIDUAL' }, { t: 1, s: '', c: 'M7TEG', h: 'Individual', other: true }],
        // Another callsign and another name for who holds it: both names.
        G0E: [{ t: 0, s: '', c: 'M7TEE', h: 'An Example Club' }, { t: 1, s: '', c: 'M7TEF', h: 'Another Club', other: true, b: 'An Example Club' }],
        // G0C has said one thing since the first table that lists every
        // callsign, and the list before it says nothing of one not held.
      },
    });
    // Another name for the holder of the same callsign is told, with the name
    // before it; the same name in other capitals is not.
    const renamed = appendTable(both, { fetched: '2016-03-03', updated: '2016-03-03', url: saved('20160303222037'), rows: [
      { scc_code: 'G0A', base_callsign: 'M7TEE', status: '', held_by: 'An Example Club' },
      { scc_code: 'G0B', base_callsign: 'M7TEG', status: '', held_by: 'INDIVIDUAL' },
      { scc_code: 'G0C', base_callsign: '', status: 'Available' },
    ] });
    const again = appendTable(renamed, { fetched: '2016-07-04', updated: '2016-07-01', url: saved('20160704003658'), rows: [
      { scc_code: 'G0A', base_callsign: 'M7TEE', status: '', held_by: 'Another Club' },
      { scc_code: 'G0B', base_callsign: 'M7TEG', status: '', held_by: 'Individual' },
      { scc_code: 'G0C', base_callsign: '', status: 'Available' },
    ] });
    expect(contestCallsignHistory(again).changes.G0A.slice(2)).toEqual([{ t: 2, s: '', c: 'M7TEE', h: 'An Example Club' }, { t: 3, s: '', c: 'M7TEE', h: 'Another Club', b: 'An Example Club' }]);
    expect(contestCallsignHistory(again).changes.G0B).toHaveLength(2);
    // A row says who holds a callsign exactly where it gives a callsign and no
    // status. The page has no words for any other, and would quote nothing or
    // call a holder's name a status.
    for (const odd of [
      { scc_code: 'G0A', base_callsign: 'M7TEE', status: '' },
      { scc_code: 'G0A', base_callsign: 'M7TEE', status: '', held_by: ' ' },
      { scc_code: 'G0A', base_callsign: '', status: '', held_by: 'An Example Club' },
      { scc_code: 'G0A', base_callsign: 'M7TEE', status: 'Issued', held_by: 'An Example Club' },
    ]) {
      const first = appendTable({ tables: [], rows: [] }, { fetched: '2015-10-21', updated: '2015-10-20', url: saved('20151021234906'), rows: [odd] });
      expect(() => contestCallsignHistory(first), JSON.stringify(odd)).toThrow(/G0A.*2015-10-21/);
    }
    // A list of held callsigns that gives one as available, and one with no
    // full table after it.
    const available = [{ scc_code: 'G0A', base_callsign: '', status: 'Available' }];
    const mixed = appendTable(appendTable({ tables: [], rows: [] }, { fetched: '2013-01-16', updated: '2013-01-16', heldOnly: true, url: saved('20130116061912'), rows: available }), { fetched: '2015-10-21', updated: '2015-10-20', url: saved('20151021234906'), rows: available });
    expect(() => contestCallsignHistory(mixed)).toThrow(/G0A.*2013-01-16/);
    expect(() => contestCallsignHistory(list)).toThrow(/no full table/);
  });

  it('ContestCallsignHistory_FromTablesThatNamedTheHolder_DoesNotCountTheWordIssuedAsAChange', () => {
    const row = (scc_code: string, base_callsign: string, status: string): { scc_code: string; base_callsign: string; status: string; held_by?: string } => ({ scc_code, base_callsign, status, ...(base_callsign !== '' && status === '' ? { held_by: 'Individual' } : {}) });
    const saved = (timestamp: string): string => `https://web.archive.org/web/${timestamp}/http://example.test/`;
    let history: SccHistory = { tables: [], rows: [] };
    history = appendTable(history, { fetched: '2017-08-28', updated: '2017-07-28', url: saved('20170828022910'), rows: [row('G0A', 'M7TEE', ''), row('G0B', 'M7TEE', ''), row('G0C', '', 'Withdrawn until 01.01.2019'), row('G0D', '', 'Availablel')] });
    history = appendTable(history, { fetched: '2021-02-27', updated: '2021-02-18', url: saved('20210227053159'), rows: [row('G0A', 'M7TEE', 'Issued'), row('G0B', 'M7TEF', 'Issued'), row('G0C', '', 'Withdrawn'), row('G0D', '', 'Available')] });
    expect(contestCallsignHistory(history)).toEqual({
      tables: [{ day: '2017-07-28', saved: '20170828022910' }, { day: '2021-02-18', saved: '20210227053159' }],
      changes: {
        G0A: [{ t: 0, s: '', c: 'M7TEE', h: 'Individual' }],
        G0B: [{ t: 0, s: '', c: 'M7TEE', h: 'Individual' }, { t: 1, s: 'Issued', c: 'M7TEF', other: true }],
        G0C: [{ t: 0, s: 'Withdrawn until 01.01.2019' }, { t: 1, s: 'Withdrawn' }],
        // One status throughout, but not as the newest table spells it: sent,
        // or the page would quote the earliest table in the newest's words.
        G0D: [{ t: 0, s: 'Availablel' }],
      },
    });
    // A change is told against the table just before it, which need not say it
    // in the words of the last change: G0A had no status in 2017 and
    // "Issued" in 2021, and G0D's spelling was put right.
    const later = contestCallsignHistory(appendTable(history, { fetched: '2021-05-13', updated: '2021-04-20', url: saved('20210513213748'), rows: [row('G0A', '', 'Withdrawn'), row('G0B', 'M7TEF', 'Issued'), row('G0C', '', 'Withdrawn'), row('G0D', 'M7TEE', 'Issued')] }));
    expect(later.changes.G0A).toEqual([{ t: 0, s: '', c: 'M7TEE', h: 'Individual' }, { t: 2, s: 'Withdrawn', b: 'Issued' }]);
    expect(later.changes.G0D).toEqual([{ t: 0, s: 'Availablel' }, { t: 2, s: 'Issued', c: 'M7TEE', b: 'Available' }]);
    // One we fetched ourselves, and the archive saved too, leads there as well.
    const ours = appendTable(history, { fetched: '2026-08-01', updated: '2026-07-20', url: 'https://example.test/', archived: saved('20260725130952'), rows: [row('G0A', '', 'Withdrawn')] });
    expect(contestCallsignHistory(ours).tables.at(-1)).toEqual({ day: '2026-07-20', saved: '20260725130952' });
    // The page would say we fetched it on the day the archive did.
    const undated = appendTable(history, { fetched: '2021-05-13', updated: '2021-02-18', url: saved('20210513213748'), rows: [row('G0A', '', 'Withdrawn')] });
    expect(() => contestCallsignHistory(undated)).toThrow(/2021-05-13/);
  });

  it('ContestCallsignHistory_FromTheReferenceData_EndsAtTheTableTheLookupShows', () => {
    const table = contestCallsignTable();
    const history = contestCallsignHistory();
    expect(history.tables.length).toBeGreaterThanOrEqual(5);
    // The table's own date, unless it changed without a new one: it is then
    // shown by the day it was fetched, which the monthly sweep must not fail on.
    const newest = history.tables.at(-1);
    if (newest?.fetched === true) expect(newest.day >= table.updated).toBe(true);
    else expect(newest?.day).toBe(table.updated);
    const changed = Object.entries(history.changes);
    expect(changed.length).toBeGreaterThan(0);
    const now = new Map(Object.entries(table.byStatus).flatMap(([status, codes]) => codes.map((code) => [code, status])));
    for (const [code, changes] of changed) {
      const last = changes[changes.length - 1];
      const status = now.get(code);
      expect(status, code).toBeDefined();
      // The callsign stands in where the table that last said something new
      // gave no status.
      expect(statusMeaning({ base_callsign: last.c ?? '', status: last.s }), code).toBe(statusMeaning({ base_callsign: last.c ?? '', status: status ?? '' }));
    }
  });

  it('InternationalSeriesTable_FromTheReferenceData_CarriesEveryRowAsTheLookupPageReadsThem', () => {
    const rows = internationalSeriesTable();
    const raw = parse<{ series: string; allocated_to: string }>(fs.readFileSync(path.join('reference-data', 'itu-call-sign-series.csv'), 'utf8'), { columns: true, skip_empty_lines: true });
    expect(rows).toEqual(raw.map((r) => ({ series: r.series, allocated_to: r.allocated_to })));
    expect(rows.length).toBeGreaterThan(900);
    // The page's own reading of the built rows, on answers taken from the
    // table by eye: a whole letter, a block read through its digit, a split.
    expect(holderOfPrefix('F', rows)?.holder).toBe('France');
    expect(holderOfPrefix('EA8', rows)).toEqual({ holder: 'Spain', covered: 'EA' });
    expect(holderOfPrefix('3D', rows)).toBeNull();
  });

  it('InternationalSeriesTable_FromFilesThatAreWrong_RefusesEachAndNamesWhatIsWrong', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'itu-table-'));
    const csv = (name: string, body: string): string => {
      const file = path.join(dir, `${name}.csv`);
      fs.writeFileSync(file, `series,allocated_to\n${body}`);
      return file;
    };
    try {
      // The page's reader passes over a series it cannot read, so one let
      // through here would silently drop a holder from every answer.
      expect(() => internationalSeriesTable(csv('shape', 'FAA to FAZ,France\n'))).toThrow(/series that is not two three-character codes: "FAA to FAZ"/);
      expect(() => internationalSeriesTable(csv('short', 'FA - FZ,France\n'))).toThrow(/series that is not two three-character codes: "FA - FZ"/);
      expect(() => internationalSeriesTable(csv('backwards', 'FAZ - FAA,France\n'))).toThrow(/series that runs backwards: "FAZ - FAA"/);
      expect(() => internationalSeriesTable(csv('nobody', 'FAA - FAZ,\n'))).toThrow(/names no holder for the series FAA - FAZ/);
      expect(() => internationalSeriesTable(csv('empty', ''))).toThrow(/has no rows/);
      // The control, including one series given to more than one holder,
      // which the published table does and the page reads as "no one holder".
      expect(internationalSeriesTable(csv('good', 'FAA - FAZ,France\nPJA - PJZ,One\nPJA - PJZ,Two\n')))
        .toEqual([{ series: 'FAA - FAZ', allocated_to: 'France' }, { series: 'PJA - PJZ', allocated_to: 'One' }, { series: 'PJA - PJZ', allocated_to: 'Two' }]);
    } finally {
      fs.rmSync(dir, { recursive: true });
    }
  });

  // Each constructed file is wrong in one way, and the build must refuse it
  // by name: a table that let it through would have the page state a place,
  // or a scope, that the reference data does not give.
  const refusals: readonly (readonly [string, string, RegExp])[] = [
    ['a letter given twice', 'rsl,region,scope,notes\nW,Wales,all,\nW,Scotland,all,\n', /lists the letter W twice/],
    ['a letter with no place', 'rsl,region,scope,notes\nW,,all,\n', /gives no place for the letter W/],
    ['a scope the page has no words for', 'rsl,region,scope,notes\nW,Wales,foundation-only,\n', /a scope the lookup page has no words for: "foundation-only"/],
    ['a letter that is two characters', 'rsl,region,scope,notes\nWW,Wales,all,\n', /not one capital letter: "WW"/],
    ['a lower-case letter', 'rsl,region,scope,notes\nw,Wales,all,\n', /not one capital letter: "w"/],
  ];

  it('RegionalLetterTable_FromAFileThatIsWrong_RefusesItAndNamesWhatIsWrong', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsl-table-'));
    try {
      for (const [name, content, message] of refusals) {
        const file = path.join(dir, `${name.replace(/\W+/g, '-')}.csv`);
        fs.writeFileSync(file, content);
        expect(() => regionalLetterTable(file), name).toThrow(message);
      }
      // The control: the same kind of file, right, is read.
      const good = path.join(dir, 'good.csv');
      fs.writeFileSync(good, 'rsl,region,scope,notes\nW,Wales,all,\nC,Wales,full-club-only,\n');
      expect(regionalLetterTable(good)).toEqual({ C: { region: 'Wales', scope: 'full-club-only' }, W: { region: 'Wales', scope: 'all' } });
    } finally {
      fs.rmSync(dir, { recursive: true });
    }
  });
});
