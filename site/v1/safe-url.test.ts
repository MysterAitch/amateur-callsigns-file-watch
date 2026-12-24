import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { passesSchemeAllowlist, neutraliseDisallowedScheme } from './safe-url.js';
import { LINK_TARGET_CORPUS } from '../../src/testing/link-target-corpus.ts';
import { assertNonEmpty } from '../../src/testing/non-vacuity.ts';

// The browser twin of src/ci/render/html.ts's URL allowlist (issue #969). It
// must neutralise the same obfuscated scheme vectors by PARSING, not string
// matching. Test names follow Subject_Scenario_Outcome.

describe('v1 safe-url scheme allowlist (JS)', { tags: ['unit'] }, () => {
  const HOSTILE: Record<string, string> = {
    'plain javascript': 'javascript:alert(1)',
    'mixed case': 'JaVaScRiPt:alert(1)',
    'embedded tab': 'java\tscript:alert(1)',
    'embedded newline': 'java\nscript:alert(1)',
    'data html': 'data:text/html,<script>alert(1)</script>',
    'vbscript': 'vbscript:msgbox(1)',
    'protocol-relative host': '//evil.example/x',
    'backslash open-redirect': '/\\evil.example/x',
    'double-backslash open-redirect': '\\\\evil.example/x',
  };

  for (const [label, url] of Object.entries(HOSTILE)) {
    it(`NeutraliseDisallowedScheme_WhenSchemeIsHostileOrObfuscated_NeutralisesToHash [${label}]`, () => {
      expect(passesSchemeAllowlist(url)).toBe(false);
      expect(neutraliseDisallowedScheme(url)).toBe('#');
    });
  }

  const SAFE = [
    'https://www.ofcom.org.uk/opendata',
    'http://www.ofcom.org.uk/disclaimer/', // legit historical link in archived FOI text
    'mailto:open.data@ofcom.org.uk',
    '../datasets/index.html',
    '/datasets/index.html',
    '#section',
    '',
  ];

  for (const url of SAFE) {
    it(`NeutraliseDisallowedScheme_WhenRelativeOrHttpsOrMailto_PassesThrough [${JSON.stringify(url)}]`, () => {
      expect(passesSchemeAllowlist(url)).toBe(true);
      expect(neutraliseDisallowedScheme(url)).toBe(url);
    });
  }

  // The two limits the module documents (issue #990) are pinned here, so the
  // narrow claim these functions make cannot quietly be read as a broader one.
  // Both cases below are PASSES by design, recorded as boundaries rather than
  // endorsements: a caller needing more must add its own check on top.
  it('PassesSchemeAllowlist_AnAllowlistedSchemeCarryingAnUntrustedDestination_StillPasses_BecauseOnlyTheSchemeIsChecked', () => {
    // The scheme is cleared; the host, path and authority are not looked at. A
    // surface that must trust the DESTINATION (an outbound redirect target, for
    // instance) cannot delegate that decision to this function.
    for (const url of ['https://untrusted.example/anything', 'http://user:pw@untrusted.example']) {
      expect(passesSchemeAllowlist(url), url).toBe(true);
      expect(neutraliseDisallowedScheme(url), url).toBe(url);
    }
  });

  it('PassesSchemeAllowlist_AValueWithNoScheme_PassesOnStayingWithinThePageOrigin_WithNoCheckOfWhereOnTheSite', () => {
    // A value that writes no scheme is cleared as far as the origin and no
    // further: it stays on this site, and nothing is established about which
    // page it reaches or whether that page exists — which is why a true result
    // is not a safety verdict.
    expect(passesSchemeAllowlist('not a url at all')).toBe(true);
    expect(passesSchemeAllowlist('/no/such/page.html')).toBe(true);
  });
});

// The guard against the link-target corpus, whose answers say what a browser
// does with each value and are confirmed in two parsers by the corpus's own
// test. The guard never sees how an answer was reached: it is handed the value
// and held to the verdict recorded beside it.
describe('v1 safe-url against the link-target corpus (JS)', { tags: ['unit'] }, () => {
  for (const entry of LINK_TARGET_CORPUS) {
    if (entry.verdict === 'refuse') {
      it(`NeutraliseDisallowedScheme_WhenABrowserReadsTheValueAs_${entry.outcome}_NeutralisesToHash [${entry.name}]`, () => {
        expect(passesSchemeAllowlist(entry.value)).toBe(false);
        expect(neutraliseDisallowedScheme(entry.value)).toBe('#');
      });
    } else {
      it(`NeutraliseDisallowedScheme_WhenABrowserReadsTheValueAs_${entry.outcome}_KeepsTheValueUnchanged [${entry.name}]`, () => {
        expect(passesSchemeAllowlist(entry.value)).toBe(true);
        expect(neutraliseDisallowedScheme(entry.value)).toBe(entry.value);
      });
    }
  }

  it('PassesSchemeAllowlist_WhenAValueNamesTheHostOfAStandInPage_RefusesIt', () => {
    // The guard resolves a schemeless value against stand-in pages; naming a
    // stand-in's own host must not read as staying on the site.
    for (const value of ['//page-one.invalid/x', '//page-two.invalid/x', '/\\page-one.invalid/x']) {
      expect(passesSchemeAllowlist(value), value).toBe(false);
    }
  });

  it('PassesSchemeAllowlist_WhenTheValueIsNotAString_JudgesItsStringForm', () => {
    // el() hands over String(value); a caller that does not is judged the same
    // way rather than throwing on a missing method.
    // @ts-expect-error -- deliberately the wrong type
    expect(passesSchemeAllowlist(null)).toBe(true); // the relative path "null"
    // @ts-expect-error -- deliberately the wrong type
    expect(passesSchemeAllowlist(42)).toBe(true);
  });

  // Every link the committed pages already carry is an ordinary one, so the
  // guard must allow each: a stricter guard that refused any of them would
  // blank a working link.
  it('PassesSchemeAllowlist_OverEveryLinkInTheCommittedV1Pages_AllowsEachOne', () => {
    const directory = new URL('./', import.meta.url);
    const pages = assertNonEmpty(readdirSync(directory).filter(name => name.endsWith('.html')), 'committed v1 pages');
    const links: { page: string; value: string }[] = [];
    for (const page of pages) {
      const { document } = new JSDOM(readFileSync(new URL(page, directory), 'utf8')).window;
      for (const node of document.querySelectorAll('[href], [src], [cite]')) {
        for (const name of ['href', 'src', 'cite']) {
          const value = node.getAttribute(name);
          if (value !== null) links.push({ page, value });
        }
      }
    }
    const refused = assertNonEmpty(links, 'links in the committed v1 pages').filter(link => !passesSchemeAllowlist(link.value));
    expect(refused).toEqual([]);
  });
});
