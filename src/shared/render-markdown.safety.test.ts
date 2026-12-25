import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { renderInline, renderMarkdown } from './render-markdown.ts';
import { renderInChild } from './render-markdown.child-process.ts';
import {
  CHARACTER_REFERENCE_CASES,
  COMPOSITION_FRAGMENTS,
  COMPOSITION_FRAMES,
  PASSED_THROUGH_TAG_CASES,
  LINK_TARGET_CASES,
  NESTED_CONSTRUCT_CASES,
  SENTINEL,
  SENTINEL_AS_RENDERED,
  SENTINEL_CASES,
  type RenderedAnchor,
  type RendererSafetyCase,
} from './render-markdown.safety-corpus.ts';
import { passesSchemeAllowlist } from '../ci/render/html.ts';
import { LINK_TARGET_BASE, LINK_TARGET_CORPUS } from '../testing/link-target-corpus.ts';
import { assertNonEmpty } from '../testing/non-vacuity.ts';

// The markdown renderer is fed archived third-party text, so these tests judge
// its output from the reader's side: the output is parsed as a browser parses
// it, and the anchors and attributes the parser ends up holding are compared
// with answers recorded beside each input in render-markdown.safety-corpus.ts.
// A string comparison would miss the fault that matters most here, where the
// markup looks plausible and parses into something else.
// Test names follow Subject_Scenario_Outcome.

function parsed(html: string): HTMLElement {
  return new JSDOM(`<!doctype html><body>${html}</body>`, { url: LINK_TARGET_BASE }).window.document.body;
}

function anchorsOf(body: HTMLElement): RenderedAnchor[] {
  return [...body.querySelectorAll('a')].map(anchor => ({ href: anchor.getAttribute('href') ?? '', text: anchor.textContent }));
}

// What must hold of ANY output, whatever the input: the reasons are the three
// ways a link can harm a reader. Returns the faults found, so a failure names
// them.
function linkFaults(html: string): string[] {
  const body = parsed(html);
  const faults: string[] = [];
  if (body.querySelector('a a') !== null) faults.push('an anchor inside an anchor');
  for (const anchor of body.querySelectorAll('a')) {
    const names = anchor.getAttributeNames();
    if (names.length !== 1 || names[0] !== 'href') faults.push(`an anchor carrying the attributes [${names.join(', ')}]`);
    const href = anchor.getAttribute('href') ?? '';
    if (!passesSchemeAllowlist(href)) faults.push(`a link to a refused target ${JSON.stringify(href)}`);
    if (!['http:', 'https:', 'mailto:'].includes(anchor.protocol)) faults.push(`a link the browser resolves to the scheme ${anchor.protocol}`);
  }
  for (const element of body.querySelectorAll('*')) {
    const handlers = element.getAttributeNames().filter(name => name.startsWith('on'));
    if (handlers.length > 0) faults.push(`a ${element.localName} carrying ${handlers.join(', ')}`);
    if (element.localName !== 'div' && element.hasAttribute('style')) faults.push(`a ${element.localName} carrying style`);
  }
  return faults;
}

function expectKnownAnswer(testCase: RendererSafetyCase): void {
  const html = renderInline(testCase.markdown);
  const body = parsed(html);
  expect(anchorsOf(body), `${testCase.name}: anchors`).toEqual(testCase.anchors);
  expect(body.textContent, `${testCase.name}: text`).toBe(testCase.text);
  expect(linkFaults(html), testCase.name).toEqual([]);
}

describe('markdown renderer - constructs written inside one another', { tags: ['unit'] }, () => {
  for (const testCase of assertNonEmpty(NESTED_CONSTRUCT_CASES, 'nested-construct cases')) {
    it(`RenderInline_Given${pascal(testCase.name)}_GivesTheReaderTheRecordedAnchorsAndText`, () => {
      expectKnownAnswer(testCase);
    });
  }

  it('RenderInline_GivenEveryConstructInEveryPosition_NeverNestsAnAnchorNorAddsAnAttributeNorLinksARefusedTarget', () => {
    const faults: string[] = [];
    for (const frame of assertNonEmpty(COMPOSITION_FRAMES, 'composition frames')) {
      for (const fragment of assertNonEmpty(COMPOSITION_FRAGMENTS, 'composition fragments')) {
        // The sentinel fragment is rendered in the child-process test below.
        if (fragment.includes(SENTINEL)) continue;
        const markdown = frame.replace('X', fragment);
        for (const fault of linkFaults(renderInline(markdown))) faults.push(`${JSON.stringify(markdown)}: ${fault}`);
      }
    }
    expect(faults).toEqual([]);
  });

  it('RenderMarkdown_GivenABareAddressRunningIntoAFileLinkInEachBlock_NeverLetsTheLinkTargetBecomeAnAttribute', () => {
    const hostile = assertNonEmpty(NESTED_CONSTRUCT_CASES, 'nested-construct cases')[0].markdown;
    const page = renderMarkdown([
      `# ${hostile}`,
      '',
      hostile,
      '',
      `- ${hostile}`,
      `  - ${hostile}`,
      '',
      `> ${hostile}`,
      '',
      '| a | b |',
      '|---|---|',
      `| ${hostile} | 0 |`,
    ].join('\n'));
    const body = parsed(page);
    expect(linkFaults(page)).toEqual([]);
    // One link per block the text was placed in, each the inner file link.
    expect(anchorsOf(body)).toEqual(Array.from({ length: 6 }, () => ({ href: 'onmouseover=nothing.md', text: 'label' })));
  });
});

describe('markdown renderer - addresses beside characters it escapes', { tags: ['unit'] }, () => {
  for (const testCase of assertNonEmpty(CHARACTER_REFERENCE_CASES, 'character-reference cases')) {
    it(`RenderInline_Given${pascal(testCase.name)}_GivesTheReaderTheRecordedAnchorsAndText`, () => {
      expectKnownAnswer(testCase);
    });
  }

  it('RenderInline_GivenAnAddressFollowedByAClosingAngleBracket_LeavesTheWholeReferenceInTheTextAfterTheLink', () => {
    // The exact markup: the link ends before the reference, and the reference
    // is whole, with no semicolon left on its own.
    expect(renderInline('Write to http://one.example> today.'))
      .toBe('Write to <a href="http://one.example">http://one.example</a>&gt; today.');
  });
});

describe('markdown renderer - links and addresses that run into a tag it lets through', { tags: ['unit'] }, () => {
  for (const testCase of assertNonEmpty(PASSED_THROUGH_TAG_CASES, 'passed-through tag cases')) {
    it(`RenderInline_Given${pascal(testCase.name)}_GivesTheReaderTheRecordedAnchorsAndText`, () => {
      expectKnownAnswer(testCase);
    });
  }

  it('RenderInline_GivenAnAddressInsideASmallElement_KeepsTheElementWholeAndTheAddressInsideIt', () => {
    // The parsed shape, which the text alone does not show: the small element
    // holds the address and is closed where it was written.
    const body = parsed(renderInline('152084<br><small>see http://one.example/a</small>'));
    expect([...body.querySelectorAll('*')].map(element => element.localName)).toEqual(['br', 'small']);
    expect(body.querySelector('small')?.textContent).toBe('see http://one.example/a');
  });
});

describe('markdown renderer - link targets', { tags: ['unit'] }, () => {
  for (const testCase of assertNonEmpty(LINK_TARGET_CASES, 'link-target cases')) {
    it(`RenderInline_Given${pascal(testCase.name)}_GivesTheReaderTheRecordedAnchorsAndText`, () => {
      expectKnownAnswer(testCase);
    });
  }

  it('RenderInline_GivenARefusedTarget_LeavesTheSourceTextEscapedAndUnlinked', () => {
    const html = renderInline('See [the <b>document</b>](javascript:nothing.html) & more.');
    expect(html).toBe('See [the &lt;b&gt;document&lt;/b&gt;](javascript:nothing.html) &amp; more.');
  });

  // Each value of the shared link-target corpus is written where a target
  // goes, where a target that ends like a file goes, as bare text, and as a
  // label. The corpus records beside each value whether a guard must refuse
  // it, so the answer is known before the renderer is run.
  const placements: readonly { name: string; write: (value: string) => string }[] = [
    { name: 'as a link target', write: value => `See [the document](${value}) for more.` },
    { name: 'as a link target ending like a file', write: value => `See [the document](${value}.html) for more.` },
    { name: 'as bare text', write: value => `Recorded at ${value} on the day.` },
    { name: 'as a link label', write: value => `See [${value}](one.md) for more.` },
  ];
  const withoutSentinel = LINK_TARGET_CORPUS.filter(entry => !entry.value.includes(SENTINEL));
  const withSentinel = LINK_TARGET_CORPUS.filter(entry => entry.value.includes(SENTINEL));

  for (const placement of placements) {
    it(`RenderInline_GivenEachCorpusValue${pascal(placement.name)}_LinksNothingTheSharedGuardRefuses`, () => {
      const faults: string[] = [];
      for (const entry of assertNonEmpty(withoutSentinel, 'corpus values without the sentinel')) {
        const html = renderInline(placement.write(entry.value));
        for (const fault of linkFaults(html)) faults.push(`${entry.name}: ${fault}`);
        if (entry.verdict === 'refuse' && anchorsOf(parsed(html)).some(anchor => anchor.href === entry.value)) {
          faults.push(`${entry.name}: linked although the corpus says refuse`);
        }
      }
      expect(faults).toEqual([]);
    });
  }

  it('RenderInline_GivenAnAllowedCorpusValueOfAShapeItLinks_StillLinksToExactlyThatValue', () => {
    for (const name of ['absolute https to another site', 'absolute https with a second URL in its path', 'parent-relative path', 'sibling page with query and fragment']) {
      const entry = LINK_TARGET_CORPUS.find(candidate => candidate.name === name);
      if (entry === undefined) throw new Error(`no corpus entry named ${name}`);
      expect(entry.verdict, name).toBe('allow');
      expect(anchorsOf(parsed(renderInline(`[the document](${entry.value})`))).map(anchor => anchor.href), name).toEqual([entry.value]);
    }
  });

  it('RenderInline_GivenEachCorpusValueHoldingTheSentinelInEveryPlacement_TerminatesAndLinksNothingTheSharedGuardRefuses', () => {
    const jobs = assertNonEmpty(withSentinel, 'corpus values holding the sentinel')
      .flatMap(entry => placements.map(placement => ({ entry: 'renderInline' as const, markdown: placement.write(entry.value) })));
    const outputs = renderInChild(jobs);
    expect(outputs, 'the render did not return and was killed').not.toBeNull();
    expect((outputs ?? []).flatMap(linkFaults)).toEqual([]);
    expect((outputs ?? []).filter(html => html.includes(SENTINEL))).toEqual([]);
  });
});

describe('markdown renderer - the protected-span mark arriving in its input', { tags: ['unit'] }, () => {
  for (const testCase of assertNonEmpty(SENTINEL_CASES, 'sentinel cases')) {
    it(`${testCase.entry === 'renderInline' ? 'RenderInline' : 'RenderMarkdown'}_Given${pascal(testCase.name)}_ReturnsTheRecordedOutput`, () => {
      const outputs = renderInChild([{ entry: testCase.entry, markdown: testCase.markdown }]);
      expect(outputs, 'the render did not return and was killed').not.toBeNull();
      expect(outputs).toEqual([testCase.html]);
    });
  }

  it('RenderInline_GivenTheSentinelInEveryConstructInEveryPosition_TerminatesWithNoSentinelLeftAndNoBrokenLink', () => {
    const sentinelFragments = assertNonEmpty(COMPOSITION_FRAGMENTS.filter(fragment => fragment.includes(SENTINEL)), 'sentinel fragments');
    const jobs = assertNonEmpty(COMPOSITION_FRAMES, 'composition frames')
      .flatMap(frame => sentinelFragments.map(fragment => ({ entry: 'renderInline' as const, markdown: frame.replace('X', fragment) })));
    const outputs = renderInChild(jobs);
    expect(outputs, 'the render did not return and was killed').not.toBeNull();
    expect((outputs ?? []).flatMap(linkFaults)).toEqual([]);
    expect((outputs ?? []).filter(html => html.includes(SENTINEL) || html.includes('undefined'))).toEqual([]);
  });

  it('RenderInline_GivenTextWithNoSentinel_AddsNoReplacementCharacter', () => {
    // The opposite case: the replacement must appear only where a sentinel was.
    expect(renderInline('Use `a*b*c` and [the document](two.md) at http://one.example/ today.')).not.toContain(SENTINEL_AS_RENDERED);
  });

  it('RenderInline_GivenACodeSpanInsideALinkLabelInsideBold_RestoresEverySpanInOnePass', () => {
    // Spans nest three deep here; none may be left as a mark.
    expect(renderInline('**see [the `meta.json` file](meta.json) and `more`**'))
      .toBe('<strong>see <a href="meta.json">the <code>meta.json</code> file</a> and <code>more</code></strong>');
  });
});

// A case name as the scenario part of a test name.
function pascal(name: string): string {
  return name.replace(/[^A-Za-z0-9]+(.)?/g, (_, next: string | undefined) => (next ?? '').toUpperCase()).replace(/^./, first => first.toUpperCase());
}
