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

function runChild(scriptLines: readonly string[], input: unknown, waitMs: number, nodeFlags: readonly string[] = []): unknown {
  const result = spawnSync(process.execPath, [...nodeFlags, '--input-type=module', '--eval', [...PREAMBLE, ...scriptLines].join('\n')], {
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

export interface LongDocuments {
  readonly entry: RenderEntry;
  // Each document is the filler repeated, then one of the endings.
  readonly filler: string;
  readonly fillerRepeats: number;
  readonly endings: readonly string[];
}

// The bytes of heap still in use after the documents have been rendered one
// by one and their output thrown away, measured either side of a collection
// the child is made to run. The documents are built in the child, so that
// what is measured is what the renderer kept and not what was sent to it.
export function heapKeptAfterRenderingInChild(documents: LongDocuments, waitMs = 60_000): number | null {
  const kept = runChild([
    'const { entry, filler, fillerRepeats, endings } = JSON.parse(input);',
    'globalThis.gc();',
    'const before = process.memoryUsage().heapUsed;',
    'for (const ending of endings) render(entry, filler.repeat(fillerRepeats) + ending);',
    'globalThis.gc();',
    'process.stdout.write(JSON.stringify(process.memoryUsage().heapUsed - before));',
  ], documents, waitMs, ['--expose-gc']);
  if (kept === null) return null;
  if (typeof kept !== 'number') throw new Error('the child render returned something other than a number of bytes');
  return kept;
}

// Times each job's small and large input. One reading is the mean of as many
// renders as fill a window, so that a render too quick for the clock is
// measured in bulk. The time reported is the quickest of several readings,
// taken turn about for the two sizes after one unmeasured reading of each:
// a pause for garbage collection, another program taking the processor, and
// the first runs before the code is optimised all make a reading slower and
// none makes it quicker, so the quickest is the one nearest the work itself.
export function timeInChild(jobs: readonly TimingJob[], windowMs: number, readings: number, waitMs = 60_000): Timing[] | null {
  const timings = runChild([
    `const windowMs = ${JSON.stringify(windowMs)};`,
    `const readings = ${JSON.stringify(readings)};`,
    'const reading = (entry, markdown) => { let renders = 0; let elapsed = 0; const start = performance.now(); do { render(entry, markdown); renders += 1; elapsed = performance.now() - start; } while (elapsed < windowMs); return elapsed / renders; };',
    'const time = (job) => { reading(job.entry, job.small); reading(job.entry, job.large); let smallMs = Infinity; let largeMs = Infinity;',
    '  for (let turn = 0; turn < readings; turn += 1) { smallMs = Math.min(smallMs, reading(job.entry, job.small)); largeMs = Math.min(largeMs, reading(job.entry, job.large)); }',
    '  return { smallMs, largeMs }; };',
    'process.stdout.write(JSON.stringify(JSON.parse(input).map(time)));',
  ], jobs, waitMs);
  if (timings === null) return null;
  const isTiming = (value: unknown): value is Timing => typeof value === 'object' && value !== null
    && 'smallMs' in value && typeof value.smallMs === 'number' && 'largeMs' in value && typeof value.largeMs === 'number';
  if (!Array.isArray(timings) || !timings.every(isTiming)) throw new Error('the child render returned something other than a list of timings');
  return timings;
}
