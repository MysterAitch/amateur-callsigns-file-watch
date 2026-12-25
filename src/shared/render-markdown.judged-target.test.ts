import { describe, it, expect, vi } from 'vitest';
import { parseFragment } from 'parse5';
import { renderInline } from './render-markdown.ts';
import { heapKeptAfterRenderingInChild } from './render-markdown.child-process.ts';
import { generatedInlineInputs } from './render-markdown.safety-corpus.ts';
import { assertNonEmpty } from '../testing/non-vacuity.ts';

// The renderer judges a link target and then writes it into an attribute. The
// judgement is worth something only if it was made of the very string a
// browser reads back out of that attribute, and here the two are compared
// directly: the shared guard is wrapped so that every value it allows is
// noted, the output is parsed, and the targets the parser holds must be those
// values and no others.
// Test names follow Subject_Scenario_Outcome.

const allowed = vi.hoisted(() => [] as string[]);

vi.mock('../ci/render/html.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../ci/render/html.ts')>();
  return {
    ...original,
    passesSchemeAllowlist: (url: string): boolean => {
      const verdict = original.passesSchemeAllowlist(url);
      if (verdict) allowed.push(url);
      return verdict;
    },
  };
});

// Every href in the fragment, as the parser decoded it, in document order.
function targetsReadBack(html: string): string[] {
  const found: string[] = [];
  const visit = (node: { childNodes?: unknown[]; nodeName?: string; attrs?: { name: string; value: string }[] }): void => {
    if (node.nodeName === 'a') found.push(...(node.attrs ?? []).filter(attribute => attribute.name === 'href').map(attribute => attribute.value));
    for (const child of node.childNodes ?? []) visit(child as Parameters<typeof visit>[0]);
  };
  visit(parseFragment(html));
  return found;
}

// The renderer remembers a verdict and does not ask the guard twice about one
// target, so the values noted accumulate over the file and are never cleared.
// Two things must then hold of each render: a target read back from its
// output is among those the guard has allowed at some point (neverAllowed is
// empty), and a target the guard allowed for the first time during it is
// among those read back (allowedButNotRead is empty). The second is what
// catches a target judged in one spelling and written in another even when
// the spelling read back happens to have been allowed earlier.
function targetsNeverAllowed(markdown: string): { read: string[]; neverAllowed: string[]; allowedButNotRead: string[] } {
  const allowedBefore = allowed.length;
  const read = targetsReadBack(renderInline(markdown));
  return {
    read,
    neverAllowed: read.filter(target => !allowed.includes(target)),
    allowedButNotRead: allowed.slice(allowedBefore).filter(target => !read.includes(target)),
  };
}

describe('markdown renderer - the target judged is the target the browser reads', { tags: ['unit'] }, () => {
  it('RenderInline_GivenFiveThousandGeneratedLinksAndAddresses_JudgesExactlyTheTargetsAParserReadsBack', () => {
    const disagreements: string[] = [];
    let links = 0;
    for (const [number, markdown] of assertNonEmpty(generatedInlineInputs(5000), 'generated inputs').entries()) {
      const { read, neverAllowed, allowedButNotRead } = targetsNeverAllowed(markdown);
      links += read.length;
      if (neverAllowed.length > 0 || allowedButNotRead.length > 0) {
        disagreements.push(`input ${number} ${JSON.stringify(markdown)}: read back but never allowed ${JSON.stringify(neverAllowed)}, allowed but not read back ${JSON.stringify(allowedButNotRead)}`);
      }
    }
    expect(disagreements.slice(0, 5)).toEqual([]);
    expect(disagreements.length).toBe(0);
    // The property means nothing if the inputs produced no links.
    expect(links).toBeGreaterThan(2000);
  });

  it('RenderInline_GivenOneTargetLinkedFiveHundredTimes_AsksTheGuardAboutItOnce', () => {
    // Remembering the verdict is what keeps a page of repeated links quick
    // (the cost is recorded beside the store in render-markdown.ts). The
    // guard notes each allowed asking, so the askings can be counted.
    const html = renderInline('[n](asked-once.md) '.repeat(500));
    expect(targetsReadBack(html)).toHaveLength(500);
    expect(allowed.filter(target => target === 'asked-once.md')).toHaveLength(1);
  });

  it('RenderInline_GivenATargetMetAgainAfterMoreDifferentTargetsThanItRemembers_AsksTheGuardAboutItAgain', () => {
    // The store is emptied when full, and that is all that bounds it. The
    // sign that it was emptied: a target met before the flood is no longer
    // remembered after it. Five thousand is more than the store holds,
    // however full it was when this test began.
    renderInline('[n](met-before-the-flood.md)');
    renderInline(Array.from({ length: 5000 }, (_, number) => `[n](flood-${number}.md)`).join(' '));
    renderInline('[n](met-before-the-flood.md)');
    expect(allowed.filter(target => target === 'met-before-the-flood.md')).toHaveLength(2);
  });

  it('RenderInline_GivenAVeryLongTargetLinkedTwice_AsksTheGuardBothTimesAndRemembersNothing', () => {
    // The store is bounded by how many targets it holds, which bounds its
    // size only if no one target is large. A target of 300 characters is over
    // the length it will keep.
    const long = `long-${'a'.repeat(292)}.md`;
    expect(targetsReadBack(renderInline(`[n](${long}) and [n](${long})`))).toEqual([long, long]);
    expect(allowed.filter(target => target === long)).toHaveLength(2);
  });

  it('RenderInline_GivenFortyParagraphsOfAMillionCharactersEachWithItsOwnShortTarget_KeepsNoneOfTheParagraphs', () => {
    // A remembered target is cut from the paragraph it was found in, and a
    // cut string can keep the whole of what it was cut from alive (the
    // measurement is beside the store in render-markdown.ts). Forty such
    // paragraphs kept would be 40 MB; forty copied targets are next to
    // nothing.
    const kept = heapKeptAfterRenderingInChild({
      entry: 'renderInline',
      filler: 'ordinary words ',
      fillerRepeats: 70_000,
      endings: Array.from({ length: 40 }, (_, number) => `[n](kept-or-not-${String(number).padStart(8, '0')}.md)`),
    });
    expect(kept, 'the renders did not return and were killed').not.toBeNull();
    expect(kept ?? 0, `${((kept ?? 0) / 1024 / 1024).toFixed(1)} MB still in use after forty paragraphs of 1,050,000 characters`).toBeLessThan(8 * 1024 * 1024);
  });

  it('RenderInline_GivenATargetWrittenWithAnAmpersand_JudgesItWithTheAmpersandAndNotItsReference', () => {
    // The answer is fixed here, without the parser: the value handed to the
    // guard is the target as written. Were the escaped spelling judged, it
    // would be the reference that was noted.
    const { read, neverAllowed } = targetsNeverAllowed('See [the document](page.html?a=1&b=2) for more.');
    expect(read).toEqual(['page.html?a=1&b=2']);
    expect(neverAllowed).toEqual([]);
    expect(allowed).toContain('page.html?a=1&b=2');
    expect(allowed).not.toContain('page.html?a=1&amp;b=2');
  });

  it('RenderInline_GivenARefusedTarget_NotesNothingAndLinksNothing', () => {
    // The opposite case, and the proof that the wrapper sees refusals as
    // refusals.
    const { read } = targetsNeverAllowed('See [the document](javascript:nothing.html) for more.');
    expect(read).toEqual([]);
    expect(allowed).not.toContain('javascript:nothing.html');
  });

  it('RenderInline_GivenTheSameRefusedTargetTwice_RefusesItBothTimes', () => {
    // A remembered verdict must be the verdict: the second asking is answered
    // from memory.
    const markdown = 'See [the document](javascript:twice.html) for more.';
    expect(targetsReadBack(renderInline(markdown))).toEqual([]);
    expect(targetsReadBack(renderInline(markdown))).toEqual([]);
  });

  it('RenderInline_GivenMoreDifferentTargetsThanItRemembers_StillJudgesEachOne', () => {
    // Past the size of its memory the renderer forgets and asks again; a
    // refused target met after that must still be refused, and an allowed
    // one still linked.
    const many = Array.from({ length: 5000 }, (_, number) => `[n](file-${number}.md)`).join(' ');
    expect(targetsReadBack(renderInline(many))).toHaveLength(5000);
    expect(targetsReadBack(renderInline('[a](javascript:after.html) and [b](after.md)'))).toEqual(['after.md']);
  });
});
