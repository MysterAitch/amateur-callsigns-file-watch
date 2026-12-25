import { describe, it, expect, vi } from 'vitest';
import { parseFragment } from 'parse5';
import { renderInline } from './render-markdown.ts';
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

function judgedAndReadBack(markdown: string): { judged: string[]; read: string[] } {
  allowed.length = 0;
  const html = renderInline(markdown);
  return { judged: [...allowed].sort(), read: targetsReadBack(html).sort() };
}

describe('markdown renderer - the target judged is the target the browser reads', { tags: ['unit'] }, () => {
  it('RenderInline_GivenFiveThousandGeneratedLinksAndAddresses_JudgesExactlyTheTargetsAParserReadsBack', () => {
    const disagreements: string[] = [];
    let links = 0;
    for (const [number, markdown] of assertNonEmpty(generatedInlineInputs(5000), 'generated inputs').entries()) {
      const { judged, read } = judgedAndReadBack(markdown);
      links += read.length;
      if (JSON.stringify(judged) !== JSON.stringify(read)) {
        disagreements.push(`input ${number} ${JSON.stringify(markdown)}: judged ${JSON.stringify(judged)}, read back ${JSON.stringify(read)}`);
      }
    }
    expect(disagreements.slice(0, 5)).toEqual([]);
    expect(disagreements.length).toBe(0);
    // The property means nothing if the inputs produced no links.
    expect(links).toBeGreaterThan(2000);
  });

  it('RenderInline_GivenATargetWrittenWithAnAmpersand_JudgesItWithTheAmpersandAndNotItsReference', () => {
    // The answer is fixed here, without the parser: the value handed to the
    // guard is the target as written. Were the escaped spelling judged, it
    // would be the reference that was noted.
    const { judged, read } = judgedAndReadBack('See [the document](page.html?a=1&b=2) for more.');
    expect(judged).toEqual(['page.html?a=1&b=2']);
    expect(read).toEqual(['page.html?a=1&b=2']);
  });

  it('RenderInline_GivenARefusedTarget_NotesNothingAndLinksNothing', () => {
    // The opposite case, and the proof that the wrapper sees refusals as
    // refusals.
    const { judged, read } = judgedAndReadBack('See [the document](javascript:nothing.html) for more.');
    expect(judged).toEqual([]);
    expect(read).toEqual([]);
  });
});
