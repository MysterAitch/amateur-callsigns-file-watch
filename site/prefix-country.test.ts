import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse } from 'csv-parse/sync';
import { countryForCallsign, holderOfPrefix, stripVisitorPrefix, parseSeries } from './prefix-country.js';

// The prefix-country resolver names the ITU-allocated holder of a visitor call
// sign's international series, from the Appendix 42 series ranges. These pin the
// resolution logic - the visitor-prefix strip, longest-prefix range matching,
// and the honest "we cannot tell" outcomes - independently of any DOM or
// database. Test names follow Subject_Scenario_Outcome per project convention.

// A miniature slice of reference-data/itu-call-sign-series.csv: every real row
// pins the first two characters and spans the third A-Z, so the fixture does
// too. It includes a block split on the third letter (3D: Eswatini/Fiji), the
// two-row Ireland allocation, and a whole-first-letter block (N: USA).
const ITU = [
  { series: 'EIA - EIZ', allocated_to: 'Ireland' },
  { series: 'EJA - EJZ', allocated_to: 'Ireland' },
  { series: 'EAA - EAZ', allocated_to: 'Spain' },
  { series: '3DA - 3DM', allocated_to: 'Eswatini (Kingdom of)' },
  { series: '3DN - 3DZ', allocated_to: 'Fiji (Republic of)' },
  { series: 'NAA - NAZ', allocated_to: 'United States of America' },
  { series: 'NBA - NBZ', allocated_to: 'United States of America' },
  { series: 'PPA - PYZ', allocated_to: 'Brazil (Federative Republic of)' },
  { series: 'PTA - PTZ', allocated_to: 'Brazil (Federative Republic of)' },
];

describe('stripVisitorPrefix', { tags: ['ui'] }, () => {
  it('StripVisitorPrefix_WhenPlainMPrefix_RemovesIt', () => {
    expect(stripVisitorPrefix('M/EI8DJ')).toBe('EI8DJ');
  });
  it('StripVisitorPrefix_WhenRegionalPrefixVariants_RemovesEachForm', () => {
    // The RSL rides in the second position: M/ MM/ MW/ MI/ MD/ MJ/ MU/.
    for (const p of ['M/', 'MM/', 'MW/', 'MI/', 'MD/', 'MJ/', 'MU/']) {
      expect(stripVisitorPrefix(`${p}EI8DJ`)).toBe('EI8DJ');
    }
  });
  it('StripVisitorPrefix_WhenNoVisitorPrefix_ReturnsUnchanged', () => {
    // A bare home call, or a UK call whose leading M is not a visitor prefix.
    expect(stripVisitorPrefix('EI8DJ')).toBe('EI8DJ');
    expect(stripVisitorPrefix('MM0ABC')).toBe('MM0ABC');
  });
  it('StripVisitorPrefix_WhenPortableSuffixPresent_LeavesTrailingSlash', () => {
    // Only the leading visitor prefix is stripped; a portable suffix survives.
    expect(stripVisitorPrefix('M/EI8DJ/P')).toBe('EI8DJ/P');
  });
});

describe('parseSeries', { tags: ['ui'] }, () => {
  it('ParseSeries_WhenRangeCell_SplitsStartAndEnd', () => {
    expect(parseSeries('EIA - EIZ')).toEqual({ start: 'EIA', end: 'EIZ' });
  });
  it('ParseSeries_WhenMalformed_ReturnsNull', () => {
    expect(parseSeries('not a range')).toBeNull();
  });
});

describe('countryForCallsign', { tags: ['ui'] }, () => {
  it('VisitorCallsign_WhenIrishHomeCall_ResolvesToIreland', () => {
    // The worked example: M/EI8DJ -> EI8DJ -> EI block -> Ireland.
    const r = countryForCallsign('M/EI8DJ', ITU);
    expect(r.status).toBe('resolved');
    expect(r.country).toBe('Ireland');
    expect(r.home).toBe('EI8DJ');
    expect(r.visitorPrefix).toBe('M/');
  });

  it('VisitorCallsign_WhenRegionalPrefix_ResolvesSameCountry', () => {
    // MW/ (Wales) is the same visitor operating from a different UK nation.
    const r = countryForCallsign('MW/EI8DJ', ITU);
    expect(r.status).toBe('resolved');
    expect(r.country).toBe('Ireland');
    expect(r.visitorPrefix).toBe('MW/');
  });

  it('NonVisitorCallsign_WhenNoSlash_StillResolvesItsOwnSeries', () => {
    // A bare home call (no visitor prefix, no '/') resolves its own prefix.
    const r = countryForCallsign('EA4ABC', ITU);
    expect(r.status).toBe('resolved');
    expect(r.country).toBe('Spain');
    expect(r.visitorPrefix).toBe('');
  });

  it('SingleLetterPrefix_WhenDigitInSecondPosition_UsesWholeFirstLetterBlock', () => {
    // N1AA has a single-letter N prefix; the whole N block is USA here.
    const r = countryForCallsign('M/N1AA', ITU);
    expect(r.status).toBe('resolved');
    expect(r.country).toBe('United States of America');
    expect(r.basis).toContain('whole N block');
  });

  it('SplitBlock_WhenThirdCharIsLetter_LongestPrefixMatchWins', () => {
    // 3DM falls in the Eswatini sub-range, 3DN in the Fiji sub-range - the
    // specific three-character range wins over the broader two-character block.
    expect(countryForCallsign('M/3DMAB', ITU).country).toBe('Eswatini (Kingdom of)');
    expect(countryForCallsign('M/3DNAB', ITU).country).toBe('Fiji (Republic of)');
  });

  it('SplitBlock_WhenThirdCharIsDigit_IsAmbiguousNotGuessed', () => {
    // 3D2AB (Fiji in practice) has a digit third char, so the series table
    // alone cannot choose between Eswatini and Fiji - list both, never guess.
    const r = countryForCallsign('M/3D2AB', ITU);
    expect(r.status).toBe('ambiguous');
    expect(r.candidates.map((c: { country: string }) => c.country).sort()).toEqual(['Eswatini (Kingdom of)', 'Fiji (Republic of)']);
  });

  it('OverlappingRanges_WhenBroadAndNarrowBothContain_NarrowerWins', () => {
    // Robustness beyond the real (non-overlapping) table: given a broad range
    // and a narrower one that both contain the key, the more specific (longer
    // shared prefix) allocation wins.
    const overlapping = [
      { series: 'AAA - AZZ', allocated_to: 'Wideland' },
      { series: 'ABA - ABZ', allocated_to: 'Narrowia' },
    ];
    expect(countryForCallsign('ABX', overlapping).country).toBe('Narrowia');
  });

  it('MultiLetterPrefix_WhenTwoLetterBlock_ResolvesFromTwoCharBlock', () => {
    // PT2FM (Brazil): a two-letter prefix with a digit third char resolves via
    // the PT two-character block.
    const r = countryForCallsign('M/PT2FM', ITU);
    expect(r.status).toBe('resolved');
    expect(r.country).toBe('Brazil (Federative Republic of)');
    expect(r.basis).toContain('PT block');
  });

  it('UnallocatedPrefix_WhenFirstCharAbsentFromTable_ReportsUnallocated', () => {
    const r = countryForCallsign('M/QZ1ABC', ITU);
    expect(r.status).toBe('unallocated');
    expect(r.country).toBeNull();
  });

  it('MalformedInput_WhenNoAlphanumerics_ReportsMalformed', () => {
    const r = countryForCallsign('M//', ITU);
    expect(r.status).toBe('malformed');
    expect(r.country).toBeNull();
  });
});

describe('countryForCallsign — RSL placeholder and hash artifact', { tags: ['ui'] }, () => {
  it('CanonicalPlaceholderPrefix_WhenHashBeforeSlash_ResolvesWithNoArtifact', () => {
    // M#/ is the ITU-canonical visitor placeholder (ADR 0005): the '#' is part
    // of the prefix and strips cleanly, leaving no artifact.
    const r = countryForCallsign('M#/EI8DJ', ITU);
    expect(r.status).toBe('resolved');
    expect(r.country).toBe('Ireland');
    expect(r.home).toBe('EI8DJ');
    expect(r.visitorPrefix).toBe('M#/');
    expect(r.artifact).toBeNull();
  });

  it('PlainVisitorPrefix_WhenNoHash_ResolvesWithNoArtifact', () => {
    const r = countryForCallsign('M/EI8DJ', ITU);
    expect(r.status).toBe('resolved');
    expect(r.country).toBe('Ireland');
    expect(r.artifact).toBeNull();
  });

  it('HashAfterSlash_WhenSuspectedArtifact_CanonicalisesAndFlags', () => {
    // M/#EI8DJ carries the '#' RSL placeholder after the slash instead of
    // before it - resolve the country AND surface the artifact loudly.
    const r = countryForCallsign('M/#EI8DJ', ITU);
    expect(r.status).toBe('resolved');
    expect(r.country).toBe('Ireland');
    expect(r.artifact).toBe('hash-after-slash');
    expect(r.canonical).toBe('M#/EI8DJ');
    expect(r.artifactNote).toContain('M#/EI8DJ');
  });

  it('HashAfterSlash_WhenHashOnly_IsNonResolutionNotGuessed', () => {
    // A bare '#' after the slash has no home call to canonicalise - report a
    // non-resolution status rather than inventing a country.
    const r = countryForCallsign('M/#', ITU);
    expect(r.status).toBe('malformed');
    expect(r.country).toBeNull();
    expect(r.artifact).toBeNull();
  });
});

describe('holderOfPrefix', { tags: ['ui'] }, () => {
  const REAL = parse<{ series: string; allocated_to: string }>(fs.readFileSync(path.join('reference-data', 'itu-call-sign-series.csv'), 'utf8'), { columns: true, skip_empty_lines: true });

  // Each answer was read from the table before the function existed: the
  // holder where every series the prefix covers has one, null where the
  // table names none or more than one.
  const KNOWN: [string, string | null][] = [
    ['F', 'France'],
    ['G', 'United Kingdom of Great Britain and Northern Ireland'],
    ['W', 'United States of America'],
    ['EA', 'Spain'],
    ['EA8', 'Spain'],
    ['EI', 'Ireland'],
    ['9A', 'Croatia (Republic of)'],
    ['Z2', 'Zimbabwe (Republic of)'],
    ['SU', 'Egypt (Arab Republic of)'],
    ['SSA', 'Egypt (Arab Republic of)'],
    ['SSN', 'Sudan (Republic of the)'],
    ['W1', 'United States of America'],
    ['SS', null],
    ['PJ2', null],
    ['3D', null],
    ['3D2', null],
    ['S', null],
    ['Q', null],
    ['1', null],
  ];

  it('PrefixStandingAlone_AgainstTheRealTable_NamesTheHolderOnlyWhereTheTableGivesOne', () => {
    const got = KNOWN.map(([prefix]) => [prefix, holderOfPrefix(prefix, REAL)?.holder ?? null]);
    expect(got).toEqual(KNOWN);
  });

  it('PrefixStandingAlone_WhenItIsNotAPrefix_NamesNoHolder', () => {
    // Empty, too long to be a prefix, lower case, punctuation, and no table.
    for (const text of ['', 'F1ABC', 'EA8X', 'f', 'F/', ' F']) expect(holderOfPrefix(text, REAL), JSON.stringify(text)).toBeNull();
    expect(holderOfPrefix('F', [])).toBeNull();
    expect(holderOfPrefix('F', null)).toBeNull();
    // A series cell that cannot be read is passed over, not guessed at.
    expect(holderOfPrefix('F', [{ series: 'FAA to FAZ', allocated_to: 'France' }])).toBeNull();
  });

  it('PrefixStandingAlone_ForEveryBlockInTheRealTable_NeverDisagreesWithTheHomeCallsignResolver', () => {
    // The two functions answer different questions (a prefix alone; a whole
    // home callsign), but where both name a holder for the same two
    // characters they must name the same one.
    const blocks = [...new Set(REAL.map((r) => r.series.slice(0, 2)))];
    // Every row covers one block; three blocks sit on more than one row (two
    // split on the third letter, one given whole to three holders).
    const repeated = blocks.filter((block) => REAL.filter((r) => r.series.startsWith(block)).length > 1);
    expect(repeated.sort()).toEqual(['3D', 'PJ', 'SS']);
    for (const block of repeated) expect(holderOfPrefix(block, REAL), block).toBeNull();
    let both = 0;
    const disagreements: string[] = [];
    const lostByNew: string[] = [];
    for (const block of blocks) {
      const old = countryForCallsign(`${block}1AB`, REAL);
      const now = holderOfPrefix(block, REAL);
      if (old.status === 'resolved' && now === null) lostByNew.push(block);
      if (old.status === 'resolved' && now !== null) {
        both += 1;
        if (old.country !== now.holder) disagreements.push(`${block}: ${String(old.country)} / ${now.holder}`);
      }
    }
    expect(disagreements).toEqual([]);
    expect(lostByNew).toEqual([]);
    expect(both).toBeGreaterThan(500);
  });
});
