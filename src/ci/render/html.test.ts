import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import { codepointCompare } from '../../shared/normalise.ts';
import { escapeHtml, passesSchemeAllowlist, neutraliseDisallowedScheme, externalLink } from './html.ts';
import { passesSchemeAllowlist as shippedPassesSchemeAllowlist } from '../../../site/v1/safe-url.js';
import { escapeHtml as shippedEscapeHtml } from '../../../site/callsign-pill.js';
import { JSDOM } from 'jsdom';
import { findUnsafeSinks } from '../output-safety-scan.ts';
import { LINK_TARGET_CORPUS, MARKUP_SPELT_CORPUS } from '../../testing/link-target-corpus.ts';
import { assertNonEmpty } from '../../testing/non-vacuity.ts';

// The lowest-level render helpers carry two security contracts (issues #966,
// #969): escapeHtml neutralises every HTML metacharacter that could break out
// of an attribute or element, and passesSchemeAllowlist/neutraliseDisallowedScheme allowlist the scheme of any
// URL that reaches an href/src. Test names follow Subject_Scenario_Outcome.

describe('escapeHtml', { tags: ['unit'] }, () => {
  it('EscapeHtml_WhenTextContainsAnApostrophe_EncodesIt', () => {
    // The apostrophe was the one HTML metacharacter the escaper omitted (#966).
    expect(escapeHtml("O'Brien")).toBe('O&#x27;Brien');
  });

  it('EscapeHtml_WhenTextContainsEveryMetacharacter_EncodesAllOfThem', () => {
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#x27;');
  });

  it('EscapeHtml_InTheBrowserAndInTheBuild_GivesTheSameAnswers', () => {
    // Two functions, since the browser module takes nothing from the build.
    // Until 29 December 2026 the browser's left the apostrophe alone while
    // its comment said the two were the same.
    const everyAsciiCharacter = Array.from({ length: 128 }, (_, code) => String.fromCharCode(code)).join('');
    for (const text of [everyAsciiCharacter, '&amp;', "O'Brien & Co", '']) expect(shippedEscapeHtml(text)).toBe(escapeHtml(text));
  });

  it('Escaping_AcrossTheSourceFiles_IsWrittenOutOnlyWhereACopyIsExplained', () => {
    // It looks for the usual spelling, so a copy written another way gets past.
    const files = ['src', 'site'].flatMap((root) => fs.readdirSync(root, { recursive: true, encoding: 'utf8' }).map((name) => `${root}/${name.replaceAll('\\', '/')}`))
      .filter((name) => /\.(?:ts|js)$/.test(name) && !/\.test\.ts$/.test(name));
    const writtenOut = files.filter((name) => /\.replace(?:All)?\((?:\/&\/g|['"]&['"]), ['"]&amp;['"]\)/.test(fs.readFileSync(name, 'utf8')));
    expect(writtenOut.sort(codepointCompare)).toEqual(['site/callsign-pill.js', 'src/ci/render/html.ts', 'src/shared/render-markdown.ts']);
  });

  it('EscapeHtml_WhenValueSitsInADoubleQuotedAttribute_CannotBreakOut', () => {
    // The escaper's contract assumes a double-quoted attribute; an injected
    // closing quote plus event handler must be inert once escaped.
    const hostile = `" onmouseover="alert(1)`;
    const attribute = `<a title="${escapeHtml(hostile)}">x</a>`;
    // No raw double-quote survives inside the value to close the attribute early.
    expect(attribute).toBe('<a title="&quot; onmouseover=&quot;alert(1)">x</a>');
    expect(attribute).not.toContain('" onmouseover="');
  });

  it('EscapeHtml_WhenTextIsPlain_IsUnchanged', () => {
    expect(escapeHtml('M7TEE Amateur radio call signs')).toBe('M7TEE Amateur radio call signs');
  });
});

describe('passesSchemeAllowlist / neutraliseDisallowedScheme scheme allowlist', { tags: ['unit'] }, () => {
  // Obfuscation vectors drawn from the OWASP/PortSwigger XSS filter-evasion
  // families: the WHATWG parser decodes and normalises each one exactly as a
  // browser would, so allowlisting the parsed scheme catches them all.
  const HOSTILE: Record<string, string> = {
    'plain javascript': 'javascript:alert(1)',
    'mixed case': 'JaVaScRiPt:alert(1)',
    'embedded tab': 'java\tscript:alert(1)',
    'embedded newline': 'java\nscript:alert(1)',
    'leading control char': '\u0001javascript:alert(1)',
    'leading whitespace': '   javascript:alert(1)',
    'data html': 'data:text/html,<script>alert(1)</script>',
    'vbscript': 'vbscript:msgbox(1)',
    'protocol-relative host': '//evil.example/path',
    'backslash open-redirect': '/\\evil.example/path',
    'double-backslash open-redirect': '\\\\evil.example/path',
  };

  for (const [label, url] of Object.entries(HOSTILE)) {
    it(`SafeUrl_WhenSchemeIsHostileOrObfuscated_NeutralisesToHash [${label}]`, () => {
      expect(passesSchemeAllowlist(url)).toBe(false);
      expect(neutraliseDisallowedScheme(url)).toBe('#');
    });
  }

  const SAFE = [
    'https://www.ofcom.org.uk/opendata',
    'HTTPS://WWW.OFCOM.ORG.UK/opendata',
    'http://www.legislation.gov.uk/ukpga/2000/36/section/12', // legit historical link in archived FOI text
    'http://www.ofcom.org.uk/disclaimer/',
    'https://web.archive.org/web/2020/https://ofcom.org.uk/x?a=1&b=2',
    'mailto:open.data@ofcom.org.uk',
    '../datasets/index.html',
    '/datasets/index.html',
    'explore.html?db=x&amp;sql=y',
    '#section',
    '',
  ];

  for (const url of SAFE) {
    it(`SafeUrl_WhenRelativeOrHttpsOrMailto_PassesThrough [${JSON.stringify(url)}]`, () => {
      expect(passesSchemeAllowlist(url)).toBe(true);
      expect(neutraliseDisallowedScheme(url)).toBe(url);
    });
  }
});

describe('externalLink href neutralisation', { tags: ['unit'] }, () => {
  it('ExternalLink_WhenHrefSchemeIsHostile_EmitsInertHash', () => {
    const html = externalLink('javascript:alert(1)', 'click');
    expect(html).toContain('href="#"');
    expect(html).not.toContain('javascript:');
  });

  it('ExternalLink_WhenTheUrlHasAQuerySeparator_WritesItSoTheBrowserReadsTheUrlBack', () => {
    const url = 'https://web.archive.org/web/x?a=1&b=2';
    const html = externalLink(url, 'archived copy');
    expect(html).toContain('href="https://web.archive.org/web/x?a=1&amp;b=2"');
    expect(linkAsTheBrowserReadsIt(html).href).toBe(url);
  });

  it('ExternalLink_WhenTheCallerHasAlreadyEscapedTheUrl_KeepsTheEscapedTextAsTheUrlAndDoesNotDecodeIt', () => {
    // The argument is a URL, never markup. Text that arrives already escaped
    // is therefore taken literally: the link is wrong, visibly, but nothing in
    // it is decoded into a value that was not judged.
    const html = externalLink('https://web.archive.org/web/x?a=1&amp;b=2', 'archived copy');
    expect(linkAsTheBrowserReadsIt(html).href).toBe('https://web.archive.org/web/x?a=1&amp;b=2');
  });
});

// The link as the reader's browser holds it once the page is parsed: the
// anchor's href, and whether the markup is still the one anchor externalLink
// builds - href, target, and rel, the label, and the two marker spans.
interface LinkAsRead {
  href: string | null;
  faults: string[];
}

function linkAsTheBrowserReadsIt(html: string): LinkAsRead {
  const body = new JSDOM(`<!doctype html><body>${html}</body>`).window.document.body;
  const anchor = body.querySelector('a');
  if (anchor === null) return { href: null, faults: ['no anchor'] };
  const faults: string[] = [];
  if (body.childNodes.length !== 1 || body.firstChild !== anchor) faults.push('markup beside the anchor');
  const names = anchor.getAttributeNames().join(',');
  if (names !== 'href,target,rel') faults.push(`attributes ${names}`);
  if (anchor.querySelectorAll('*').length !== 2 || anchor.children.length !== 2) faults.push('elements inside the anchor other than the two marker spans');
  return { href: anchor.getAttribute('href'), faults };
}

// Everything wrong with one emitted link, judged from the reader's side: the
// markup's shape, the href the browser holds against the one expected, the
// guard's verdict on that href, and the build's own output scan.
function faultsOfEmittedLink(html: string, expectedHref: string): string[] {
  const read = linkAsTheBrowserReadsIt(html);
  const faults = [...read.faults];
  if (read.href !== expectedHref) faults.push('the browser holds a different href from the one judged');
  if (read.href !== null && !passesSchemeAllowlist(read.href)) faults.push('the href the browser holds is one the guard refuses');
  if (findUnsafeSinks(html, { allowInlineScripts: false }).length > 0) faults.push('the output scan reports an unsafe sink');
  return faults;
}

describe('externalLink - the link the browser reads back', { tags: ['unit'] }, () => {
  it('ExternalLink_GivenAnyMarkupSpeltValue_HandsTheBrowserTheValueItJudgedInsideOneIntactAnchor', () => {
    const disagreements = assertNonEmpty(MARKUP_SPELT_CORPUS, 'markup-spelt corpus')
      .map(entry => ({ name: entry.name, faults: faultsOfEmittedLink(externalLink(entry.written, 'label'), entry.guarded === 'as-written' ? entry.written : '#') }))
      .filter(result => result.faults.length > 0)
      .map(result => `${result.name}: ${result.faults.join('; ')}`);
    expect(disagreements).toEqual([]);
  });

  it('ExternalLink_GivenAnyLinkTargetCorpusValue_HandsTheBrowserTheValueOrTheInertHash', () => {
    const disagreements = assertNonEmpty(LINK_TARGET_CORPUS, 'link-target corpus')
      .map(entry => ({ name: entry.name, faults: faultsOfEmittedLink(externalLink(entry.value, 'label'), entry.verdict === 'allow' ? entry.value : '#') }))
      .filter(result => result.faults.length > 0)
      .map(result => `${result.name}: ${result.faults.join('; ')}`);
    expect(disagreements).toEqual([]);
  });

  it('ExternalLink_GivenALabelThatIsNotToBeEscaped_StillWritesTheUrlEscaped', () => {
    const html = externalLink('https://elsewhere.example/x?a=1&b=2', '<code>raw</code>', { escapeText: false });
    expect(html).toContain('href="https://elsewhere.example/x?a=1&amp;b=2"');
    expect(html).toContain('<code>raw</code>');
  });
});

// The guard against the link-target corpus, whose answers say what a browser
// does with each value and are confirmed in two parsers by the corpus's own
// test.
describe('neutraliseDisallowedScheme against the link-target corpus', { tags: ['unit'] }, () => {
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

  // The build's guard and the one the pages ship are two copies of one rule.
  // Held to each other here over every corpus value, so that a change to one
  // copy alone fails rather than drifting.
  it('PassesSchemeAllowlist_BuildCopyAndShippedCopy_AgreeOnEveryCorpusValue', () => {
    const disagreements = assertNonEmpty(LINK_TARGET_CORPUS, 'link-target corpus')
      .filter(entry => passesSchemeAllowlist(entry.value) !== shippedPassesSchemeAllowlist(entry.value))
      .map(entry => entry.name);
    expect(disagreements).toEqual([]);
  });
});
