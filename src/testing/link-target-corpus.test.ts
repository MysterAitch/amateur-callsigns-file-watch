import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import {
  ALLOWED_BY_TRIM_FIRST_CHECK_AND_NOW_REFUSED,
  LINK_TARGET_BASE,
  LINK_TARGET_CORPUS,
  trimFirstCheck,
  type LinkTargetOutcome,
} from './link-target-corpus.ts';

// The corpus's answers are only worth testing a guard against if they are
// right. Each recorded answer is checked here against two independent
// implementations of the URL standard - Node's parser, and the anchor element
// of the jsdom the site's tests render with - so an answer that was reasoned
// wrongly fails here rather than quietly teaching a guard the wrong thing.
// Test names follow Subject_Scenario_Outcome.

const ALLOWED_SCHEMES = ['http:', 'https:', 'mailto:'];

function parseOrNull(value: string, base?: string): URL | null {
  try {
    return new URL(value, base);
  } catch {
    return null;
  }
}

// The outcome as the parser shows it, with no reference to any guard: a value
// that parses with no base wrote its own scheme; anything else is judged by
// where it lands against the page.
function outcomeByParsing(value: string): LinkTargetOutcome {
  const standalone = parseOrNull(value);
  if (standalone !== null) return ALLOWED_SCHEMES.includes(standalone.protocol) ? 'named-allowed' : 'named-refused';
  const resolved = parseOrNull(value, LINK_TARGET_BASE);
  if (resolved === null) return 'unparseable';
  return resolved.origin === new URL(LINK_TARGET_BASE).origin ? 'same-site' : 'leaves-site';
}

describe('link-target corpus - recorded answers against two URL parsers', { tags: ['unit'] }, () => {
  const page = new JSDOM('<!doctype html><a>link</a>', { url: LINK_TARGET_BASE });
  const anchor = page.window.document.querySelector('a');

  for (const entry of LINK_TARGET_CORPUS) {
    it(`LinkTargetCorpus_RecordedResolution_MatchesNodeUrlParser [${entry.name}]`, () => {
      expect(parseOrNull(entry.value, LINK_TARGET_BASE)?.href ?? null).toBe(entry.resolvesTo);
    });

    it(`LinkTargetCorpus_RecordedResolution_MatchesAJsdomAnchorOnThePage [${entry.name}]`, () => {
      if (anchor === null) throw new Error('the probe page lost its anchor');
      anchor.setAttribute('href', entry.value);
      if (entry.resolvesTo === null) {
        // An anchor whose href fails to parse reports no scheme and hands the
        // attribute back untouched.
        expect(anchor.protocol).toBe(':');
        expect(anchor.href).toBe(entry.value);
      } else {
        expect(anchor.href).toBe(entry.resolvesTo);
      }
    });

    it(`LinkTargetCorpus_RecordedOutcome_MatchesWhatTheParserShows [${entry.name}]`, () => {
      expect(outcomeByParsing(entry.value)).toBe(entry.outcome);
    });
  }

  it('LinkTargetCorpus_EveryEntryABrowserTakesOffSiteOrToARefusedSchemeOrNowhere_DemandsRefusal', () => {
    const harmful = LINK_TARGET_CORPUS.filter(entry => !['same-site', 'named-allowed'].includes(entry.outcome));
    expect(harmful.length).toBeGreaterThan(0);
    expect(harmful.filter(entry => entry.verdict !== 'refuse').map(entry => entry.name)).toEqual([]);
  });

  it('LinkTargetCorpus_AcrossItsEntries_HoldsEveryOutcomeUnderBothVerdictsThatApply', () => {
    const held = new Set(LINK_TARGET_CORPUS.map(entry => `${entry.outcome}/${entry.verdict}`));
    expect([...held].sort()).toEqual([
      'leaves-site/refuse',
      'named-allowed/allow',
      'named-refused/refuse',
      'same-site/allow',
      'same-site/refuse',
      'unparseable/refuse',
    ]);
  });

  it('LinkTargetCorpus_EntryNames_AreUnique', () => {
    const names = LINK_TARGET_CORPUS.map(entry => entry.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('LinkTargetCorpus_SourceFile_HoldsNoRawControlCharacterOtherThanLineBreaks', () => {
    const source = readFileSync(new URL('./link-target-corpus.ts', import.meta.url), 'utf8');
    expect(source.length).toBeGreaterThan(0);
    expect(source.match(/[\u0000-\u0009\u000B\u000C\u000E-\u001F\u00A0\u2028\uFEFF]/g)).toBeNull();
  });
});

describe('link-target corpus - the trim-first yardstick', { tags: ['unit'] }, () => {
  it('TrimFirstCheck_OverTheCorpus_WronglyAllowsExactlyTheNamedEntries', () => {
    const wronglyAllowed = LINK_TARGET_CORPUS
      .filter(entry => entry.verdict === 'refuse' && trimFirstCheck(entry.value))
      .map(entry => entry.name);
    expect(wronglyAllowed).toEqual([...ALLOWED_BY_TRIM_FIRST_CHECK_AND_NOW_REFUSED]);
  });

  it('TrimFirstCheck_OverTheCorpus_RefusesNothingTheCorpusAllows', () => {
    const wronglyRefused = LINK_TARGET_CORPUS
      .filter(entry => entry.verdict === 'allow' && !trimFirstCheck(entry.value))
      .map(entry => entry.name);
    expect(wronglyRefused).toEqual([]);
  });
});
