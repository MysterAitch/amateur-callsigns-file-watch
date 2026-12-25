import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { renderInline, renderMarkdown } from './render-markdown.ts';
import { passesSchemeAllowlist } from '../ci/render/html.ts';
import { findUnsafeSinks } from '../ci/output-safety-scan.ts';
import { LINK_TARGET_CORPUS, MARKUP_SPELT_CORPUS } from '../testing/link-target-corpus.ts';
import { assertNonEmpty } from '../testing/non-vacuity.ts';

// The markdown renderer turns text into links: committed correspondence and
// transcriptions of what a third party wrote, and generated reports that quote
// the data. Each corpus value is written as the target of a markdown link, and
// as bare text, and the links the browser then holds are judged from the
// reader's side.
//
// The renderer has NO link-target guard of its own (issue #1204). What it
// links is decided by the shape of the text, and one of the shapes it accepts
// is "anything that ends like a file". The entries it wrongly links are pinned
// by name below, so that the gap is a recorded fact with a known size and a
// fix has to change this file; until then the only thing that refuses such a
// page is the scan of the built output, which the last test holds to it.
// Test names follow Subject_Scenario_Outcome.

interface Probe {
  name: string;
  value: string;
}

// A markdown link target ends at white space or a closing bracket, so a value
// holding either cannot be written as one and is left out, as is one holding
// the NUL the renderer uses internally as a placeholder mark.
const PROBES: readonly Probe[] = [
  ...LINK_TARGET_CORPUS.map(entry => ({ name: entry.name, value: entry.value })),
  ...MARKUP_SPELT_CORPUS.map(entry => ({ name: entry.name, value: entry.written })),
].filter(probe => probe.value !== '' && !/[\s)]/.test(probe.value) && !probe.value.includes(String.fromCharCode(0)));

// Refused targets the renderer links today.
const LINKED_THOUGH_REFUSED_AS_A_MARKDOWN_LINK = [
  'two slashes then a host and a page file',
  'script scheme ending in a page file name',
  'data scheme ending in a document file name',
  'slash and backslash then a host and a data file',
  'http with an unclosed bracket for a host',
];
const LINKED_THOUGH_REFUSED_AS_BARE_TEXT = ['http with an unclosed bracket for a host'];

const asMarkdownLink = (value: string): string => renderInline(`See [the document](${value}) for more.`);
const asBareText = (value: string): string => renderInline(`Recorded at ${value} on the day.`);

function body(html: string): HTMLElement {
  return new JSDOM(`<!doctype html><body>${html}</body>`).window.document.body;
}

function linksARefusedTarget(html: string): boolean {
  return [...body(html).querySelectorAll('a')].some(anchor => !passesSchemeAllowlist(anchor.getAttribute('href') ?? ''));
}

describe('markdown renderer - the links the browser reads back', { tags: ['unit'] }, () => {
  it('RenderInline_GivenEachCorpusValueAsAMarkdownLinkTarget_LinksARefusedTargetForExactlyTheNamedEntries', () => {
    const linked = assertNonEmpty(PROBES, 'link-target probes').filter(probe => linksARefusedTarget(asMarkdownLink(probe.value))).map(probe => probe.name);
    expect(linked).toEqual(LINKED_THOUGH_REFUSED_AS_A_MARKDOWN_LINK);
  });

  it('RenderInline_GivenEachCorpusValueAsBareText_LinksARefusedTargetForExactlyTheNamedEntries', () => {
    const linked = assertNonEmpty(PROBES, 'link-target probes').filter(probe => linksARefusedTarget(asBareText(probe.value))).map(probe => probe.name);
    expect(linked).toEqual(LINKED_THOUGH_REFUSED_AS_BARE_TEXT);
  });

  it('RenderInline_GivenAnyCorpusValueInEitherPosition_LetsItAddNoAttributeAndNoElementOfItsOwn', () => {
    // The text is escaped before any link is built, so a value cannot end the
    // attribute it sits in: every element is one the renderer wrote, and an
    // anchor carries href alone.
    for (const probe of assertNonEmpty(PROBES, 'link-target probes')) {
      for (const html of [asMarkdownLink(probe.value), asBareText(probe.value)]) {
        const elements = [...body(html).querySelectorAll('*')];
        expect(elements.filter(element => element.localName !== 'a').map(element => element.localName), probe.name).toEqual([]);
        expect(elements.flatMap(element => element.getAttributeNames()).filter(name => name !== 'href'), probe.name).toEqual([]);
      }
    }
  });

  it('RenderInline_GivenAnAllowedCorpusValueOfAFormItLinks_LinksToExactlyThatValue', () => {
    for (const name of ['absolute https to another site', 'absolute https with a second URL in its path', 'parent-relative path', 'sibling page with query and fragment']) {
      const probe = PROBES.find(candidate => candidate.name === name);
      if (probe === undefined) throw new Error(`no probe named ${name}`);
      const anchors = [...body(renderInline(`[the document](${probe.value})`)).querySelectorAll('a')];
      expect(anchors.map(anchor => anchor.getAttribute('href')), name).toEqual([probe.value]);
    }
  });

  it('RenderMarkdown_WhenAPageHoldsARefusedTargetTheRendererLinked_IsReportedByTheScanOfTheBuiltOutput', () => {
    for (const name of [...LINKED_THOUGH_REFUSED_AS_A_MARKDOWN_LINK, ...LINKED_THOUGH_REFUSED_AS_BARE_TEXT]) {
      const probe = PROBES.find(candidate => candidate.name === name);
      if (probe === undefined) throw new Error(`no probe named ${name}`);
      const page = renderMarkdown(`# Correspondence\n\n| When | Where |\n| --- | --- |\n| 2016 | [reply](${probe.value}) |\n\nSee ${probe.value} too.`);
      expect(findUnsafeSinks(page, { allowInlineScripts: false }).map(sink => sink.kind), name).toContain('unsafe-url');
    }
  });
});
