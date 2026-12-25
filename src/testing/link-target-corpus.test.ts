import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { parseFragment } from 'parse5';
import {
  ALLOWED_BY_TRIM_FIRST_CHECK_AND_NOW_REFUSED,
  LINK_TARGET_BASE,
  LINK_TARGET_CORPUS,
  MARKUP_SPELT_CORPUS,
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

// What an HTML parser makes of `<a href="WRITTEN">link</a>`: the href the
// first anchor holds, and whether the markup is still that one anchor with
// href alone and the link text as its only content.
interface ParsedUnescaped {
  href: string | null;
  structure: 'intact' | 'broken-out';
}

function unescapedMarkup(written: string): string {
  return `<a href="${written}">link</a>`;
}

function parsedByJsdom(written: string): ParsedUnescaped {
  const body = new JSDOM(`<!doctype html><body>${unescapedMarkup(written)}</body>`).window.document.body;
  const anchor = body.querySelector('a');
  const intact = anchor !== null
    && body.childNodes.length === 1
    && body.firstChild === anchor
    && anchor.getAttributeNames().join(',') === 'href'
    && anchor.childNodes.length === 1
    && anchor.textContent === 'link';
  return { href: anchor?.getAttribute('href') ?? null, structure: intact ? 'intact' : 'broken-out' };
}

interface Parse5Node {
  nodeName: string;
  value?: string;
  attrs?: { name: string; value: string }[];
  childNodes?: Parse5Node[];
}

function parsedByParse5(written: string): ParsedUnescaped {
  const top = (parseFragment(unescapedMarkup(written)) as unknown as Parse5Node).childNodes ?? [];
  const anchor = top.find(node => node.nodeName === 'a');
  const attrs = anchor?.attrs ?? [];
  const children = anchor?.childNodes ?? [];
  const intact = anchor !== undefined
    && top.length === 1
    && attrs.map(attr => attr.name).join(',') === 'href'
    && children.length === 1
    && children[0].nodeName === '#text'
    && children[0].value === 'link';
  return { href: attrs.find(attr => attr.name === 'href')?.value ?? null, structure: intact ? 'intact' : 'broken-out' };
}

describe('markup-spelt corpus - recorded answers against two HTML parsers', { tags: ['unit'] }, () => {
  for (const entry of MARKUP_SPELT_CORPUS) {
    it(`MarkupSpeltCorpus_RecordedUnescapedReading_MatchesJsdom [${entry.name}]`, () => {
      expect(parsedByJsdom(entry.written)).toEqual({ href: entry.unescapedHref, structure: entry.unescapedStructure });
    });

    it(`MarkupSpeltCorpus_RecordedUnescapedReading_MatchesParse5 [${entry.name}]`, () => {
      expect(parsedByParse5(entry.written)).toEqual({ href: entry.unescapedHref, structure: entry.unescapedStructure });
    });

    it(`MarkupSpeltCorpus_RecordedUnescapedVerdict_MatchesWhereTheUrlParserTakesTheDecodedValue [${entry.name}]`, () => {
      const harmless = ['same-site', 'named-allowed'].includes(outcomeByParsing(entry.unescapedHref));
      expect(harmless ? 'allow' : 'refuse').toBe(entry.unescapedVerdict);
    });
  }

  it('MarkupSpeltCorpus_EveryEntryWrittenAsGiven_IsHarmlessAsAUrlInItsOwnRight', () => {
    // The property that makes these entries a trap: a guard shown the text as
    // written has nothing to refuse, so only the decoded reading can tell.
    const harmful = MARKUP_SPELT_CORPUS
      .filter(entry => !['same-site', 'named-allowed'].includes(outcomeByParsing(entry.written)))
      .map(entry => entry.name);
    expect(MARKUP_SPELT_CORPUS.length).toBeGreaterThan(0);
    expect(harmful).toEqual([]);
  });

  it('MarkupSpeltCorpus_AcrossItsEntries_HoldsEveryKindOfUnescapedReading', () => {
    const held = new Set(MARKUP_SPELT_CORPUS.map(entry => `${entry.unescapedStructure}/${entry.unescapedVerdict}/${entry.guarded}`));
    expect([...held].sort()).toEqual([
      'broken-out/allow/as-written',
      'intact/allow/as-written',
      'intact/allow/inert',
      'intact/refuse/as-written',
    ]);
  });

  it('MarkupSpeltCorpus_EntryNames_AreUnique', () => {
    const names = MARKUP_SPELT_CORPUS.map(entry => entry.name);
    expect(new Set(names).size).toBe(names.length);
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
