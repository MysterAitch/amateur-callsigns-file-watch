import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { parse } from 'csv-parse/sync';
import { callsignParts, canonicalCallsign } from '../../site/browser-query.js';
import { regionalLetterTable } from './build-callsign-shards.ts';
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
const ENDINGS: readonly string[] = ['A', 'ZZ', 'TEE', 'ABCD', '', '7', 'A1', '/P'];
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
    //   Texts: 5 firsts x 27 seconds x 11 digits x 8 endings.
    //   Of the standard shape: G, M, or 2, then any of 27 seconds, a real
    //   digit (10), and a letters-only ending (4): 3 x 27 x 10 x 4 = 3,240,
    //   less GB (10 x 4 = 40) = 3,200. An empty first with G or M second
    //   spells the same bare callsigns again: 2 x 10 x 4 = 80. So 3,280.
    //   With a middle letter: 3 x 26 x 10 x 4 = 3,120, less GB's 40 = 3,080.
    expect(total).toBe(5 * 27 * 11 * 8);
    expect(split).toBe(3280);
    expect(withMiddleLetter).toBe(3080);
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
