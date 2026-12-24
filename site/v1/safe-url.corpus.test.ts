// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { el, serialise } from './el.js';
import { passesSchemeAllowlist } from './safe-url.js';
import { LINK_TARGET_CORPUS } from '../../src/testing/link-target-corpus.ts';
import { assertNonEmpty } from '../../src/testing/non-vacuity.ts';

// The link-target corpus through the whole path a link takes: built by el(),
// serialised, re-parsed as the static page would be, and then RESOLVED by the
// anchor element itself. What is asserted is where the reader would be taken,
// not what the guard returned - so a guard and a browser that read a value
// differently show up here as a link that leaves the site.
// Test names follow Subject_Scenario_Outcome.

const ALLOWED_SCHEMES = ['http:', 'https:', 'mailto:'];

// The anchor as a browser meets it in the served page.
function reparsedAnchor(html: string): HTMLAnchorElement {
  const anchor = new DOMParser().parseFromString(html, 'text/html').querySelector('a');
  if (anchor === null) throw new Error(`no anchor survived the round-trip of ${html}`);
  return anchor;
}

// Whether the value writes its own scheme, as opposed to borrowing the page's.
function namesItsOwnScheme(value: string): boolean {
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

describe('v1 links built from the link-target corpus - where the browser takes them', { tags: ['ui'] }, () => {
  it('Link_BuiltFromAnyCorpusValue_StaysOnThePageOriginUnlessItNamesAnAllowedScheme', () => {
    for (const entry of assertNonEmpty(LINK_TARGET_CORPUS, 'link-target corpus')) {
      const anchor = reparsedAnchor(serialise(el('a', { href: entry.value }, 'link')));
      const stored = anchor.getAttribute('href') ?? '';
      if (namesItsOwnScheme(stored)) {
        expect(ALLOWED_SCHEMES, `${entry.name}: names the scheme ${anchor.protocol}`).toContain(anchor.protocol);
      } else {
        expect(anchor.origin, `${entry.name}: resolves to ${anchor.href}`).toBe(window.location.origin);
      }
    }
  });

  it('Link_BuiltFromACorpusValueThatMustBeRefused_CarriesTheInertHash', () => {
    const refused = assertNonEmpty(LINK_TARGET_CORPUS.filter(entry => entry.verdict === 'refuse'), 'corpus entries to refuse');
    for (const entry of refused) {
      expect(el('a', { href: entry.value }, 'link').getAttribute('href'), entry.name).toBe('#');
    }
  });

  it('Link_BuiltFromACorpusValueThatMustBeAllowed_CarriesTheValueExactlyAsGiven', () => {
    const allowed = assertNonEmpty(LINK_TARGET_CORPUS.filter(entry => entry.verdict === 'allow'), 'corpus entries to allow');
    for (const entry of allowed) {
      expect(el('a', { href: entry.value }, 'link').getAttribute('href'), entry.name).toBe(entry.value);
    }
  });

  it('Serialise_WhenALinkWasGivenARefusedCorpusValueAfterConstruction_RefusesTheTree', () => {
    const refused = assertNonEmpty(LINK_TARGET_CORPUS.filter(entry => entry.verdict === 'refuse'), 'corpus entries to refuse');
    for (const entry of refused) {
      const anchor = el('a', { href: '#' }, 'link');
      anchor.setAttribute('href', entry.value);
      expect(() => serialise(anchor), entry.name).toThrow(/scheme is not on the allowlist/);
    }
  });

  it('PassesSchemeAllowlist_UnderTheBrowserEnvironmentUrlParser_GivesTheCorpusVerdicts', () => {
    // The guard uses whichever URL the environment provides; this suite runs it
    // under the DOM environment's, where safe-url.test.ts runs it under Node's.
    const disagreements = assertNonEmpty(LINK_TARGET_CORPUS, 'link-target corpus')
      .filter(entry => passesSchemeAllowlist(entry.value) !== (entry.verdict === 'allow'))
      .map(entry => entry.name);
    expect(disagreements).toEqual([]);
  });
});
