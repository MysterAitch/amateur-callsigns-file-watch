import { spawnSync } from 'node:child_process';
import { describe, it, expect } from 'vitest';
import { renderInline } from './render-markdown.ts';
import { SENTINEL_AS_RENDERED, SENTINEL_CASES } from './render-markdown.safety-corpus.ts';
import { assertNonEmpty } from '../testing/non-vacuity.ts';

// The markdown renderer is fed archived third-party text. These tests run it
// over inputs written to break it and compare the output with the answer
// recorded beside each input in render-markdown.safety-corpus.ts.
// Test names follow Subject_Scenario_Outcome.

// A render that never returns cannot be timed out from inside the process
// that is running it, so anything that might not terminate is rendered in a
// child process that is killed after a fixed wait. Returns the outputs, or
// null where the child had to be killed.
const CHILD_WAIT_MS = 30_000;
function renderInChild(jobs: readonly { entry: 'renderInline' | 'renderMarkdown'; markdown: string }[]): string[] | null {
  const moduleUrl = new URL('./render-markdown.ts', import.meta.url).href;
  const script = [
    `import { renderInline, renderMarkdown } from ${JSON.stringify(moduleUrl)};`,
    'let input = "";',
    'process.stdin.setEncoding("utf8");',
    'for await (const chunk of process.stdin) input += chunk;',
    'const out = JSON.parse(input).map(job => job.entry === "renderInline" ? renderInline(job.markdown) : renderMarkdown(job.markdown));',
    'process.stdout.write(JSON.stringify(out));',
  ].join('\n');
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', script], {
    input: JSON.stringify(jobs),
    encoding: 'utf8',
    timeout: CHILD_WAIT_MS,
  });
  if (result.error !== undefined || result.signal !== null) return null;
  if (result.status !== 0) throw new Error(`the child render failed: ${result.stderr}`);
  const outputs: unknown = JSON.parse(result.stdout);
  if (!Array.isArray(outputs) || !outputs.every((output): output is string => typeof output === 'string')) {
    throw new Error(`the child render returned something other than a list of strings: ${result.stdout.slice(0, 200)}`);
  }
  return outputs;
}

describe('markdown renderer - the protected-span mark arriving in its input', { tags: ['unit'] }, () => {
  for (const testCase of assertNonEmpty(SENTINEL_CASES, 'sentinel cases')) {
    it(`${testCase.entry === 'renderInline' ? 'RenderInline' : 'RenderMarkdown'}_Given${pascal(testCase.name)}_ReturnsTheRecordedOutput`, () => {
      const outputs = renderInChild([{ entry: testCase.entry, markdown: testCase.markdown }]);
      expect(outputs, 'the render did not return and was killed').not.toBeNull();
      expect(outputs).toEqual([testCase.html]);
    });
  }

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
