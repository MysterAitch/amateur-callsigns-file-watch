import { spawnSync } from 'node:child_process';

// Test support for the markdown renderer: runs it in a child process that is
// killed after a fixed wait. A render that never returns, or takes minutes,
// cannot be timed out from inside the process that is running it, so a test
// of "this terminates" or "this is fast" has to run it somewhere it can be
// stopped. Both helpers return null where the child had to be killed.

export type RenderEntry = 'renderInline' | 'renderMarkdown';

export interface RenderJob {
  readonly entry: RenderEntry;
  readonly markdown: string;
}

export interface TimingJob {
  readonly entry: RenderEntry;
  readonly small: string;
  readonly large: string;
}

export interface Timing {
  readonly smallMs: number;
  readonly largeMs: number;
}

const MODULE_URL = new URL('./render-markdown.ts', import.meta.url).href;
const PREAMBLE = [
  `import { renderInline, renderMarkdown } from ${JSON.stringify(MODULE_URL)};`,
  'let input = "";',
  'process.stdin.setEncoding("utf8");',
  'for await (const chunk of process.stdin) input += chunk;',
  'const render = (entry, markdown) => entry === "renderInline" ? renderInline(markdown) : renderMarkdown(markdown);',
];

function runChild(scriptLines: readonly string[], input: unknown, waitMs: number): unknown {
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', [...PREAMBLE, ...scriptLines].join('\n')], {
    input: JSON.stringify(input),
    encoding: 'utf8',
    timeout: waitMs,
    maxBuffer: 256 * 1024 * 1024,
  });
  if (result.error !== undefined || result.signal !== null) return null;
  if (result.status !== 0) throw new Error(`the child render failed: ${result.stderr}`);
  const parsed: unknown = JSON.parse(result.stdout);
  return parsed;
}

export function renderInChild(jobs: readonly RenderJob[], waitMs = 30_000): string[] | null {
  const outputs = runChild(['process.stdout.write(JSON.stringify(JSON.parse(input).map(job => render(job.entry, job.markdown))));'], jobs, waitMs);
  if (outputs === null) return null;
  if (!Array.isArray(outputs) || !outputs.every((output): output is string => typeof output === 'string')) {
    throw new Error('the child render returned something other than a list of strings');
  }
  return outputs;
}

// Times each job's small and large input, taking the quickest of three runs
// of each so that one pause for garbage collection does not decide the
// result.
export function timeInChild(jobs: readonly TimingJob[], waitMs = 60_000): Timing[] | null {
  const timings = runChild([
    'const quickest = (entry, markdown) => Math.min(...[0, 1, 2].map(() => { const start = performance.now(); render(entry, markdown); return performance.now() - start; }));',
    'process.stdout.write(JSON.stringify(JSON.parse(input).map(job => ({ smallMs: quickest(job.entry, job.small), largeMs: quickest(job.entry, job.large) }))));',
  ], jobs, waitMs);
  if (timings === null) return null;
  const isTiming = (value: unknown): value is Timing => typeof value === 'object' && value !== null
    && 'smallMs' in value && typeof value.smallMs === 'number' && 'largeMs' in value && typeof value.largeMs === 'number';
  if (!Array.isArray(timings) || !timings.every(isTiming)) throw new Error('the child render returned something other than a list of timings');
  return timings;
}
