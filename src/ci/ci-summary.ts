/**
 * Render the merged CI test + coverage outcome as GitHub-flavoured markdown
 * for the Actions run summary ($GITHUB_STEP_SUMMARY).
 *
 * Inputs (produced by the `coverage` job's merge step):
 *  - .vitest-reports/merged-results.json — vitest's json reporter over the
 *    merged blob reports (test totals, per-file results, failure names)
 *  - coverage/coverage-summary.json — istanbul json-summary totals
 *  - src/testing/sharded-tests.json — which test files run in shards, and in
 *    how many; the merged report lists such a file once per shard (`foldShards`)
 *  - .ci-baseline/baseline.json (optional) — the previous main run's totals,
 *    downloaded by the workflow; when present the summary shows signed DELTAS
 *    beside every figure, because the change is more informative than the raw
 *    number. Each run also writes its own baseline for upload (`--write-baseline`).
 *
 * This is meta-reporting about the run, not a data-integrity gate: a missing
 * or unreadable input degrades to an explicit "unavailable" line rather than
 * failing the job, so a summary-rendering problem can never mask or replace
 * the real test verdict (the `tests` aggregator gates on the jobs themselves).
 */

import * as fs from 'fs';
import { parseJsonObject } from '../shared/json-shape.ts';

interface AssertionResult { fullName: string; status: string }
interface FileResult {
  name: string;
  status: string;
  assertionResults: AssertionResult[];
  startTime?: number;
  endTime?: number;
  // Only on a file folded from several shards: its shards' spans added up.
  testTimeMs?: number;
}
// One entry of src/testing/sharded-tests.json.
export interface ShardedTestFile { file: string; shards: number }
interface MergedResults {
  numTotalTests: number;
  numPassedTests: number;
  numFailedTests: number;
  numPendingTests: number;
  numTodoTests: number;
  testResults: FileResult[];
}

interface CoverageMetric { pct: number; total?: number; covered?: number }
interface CoverageMetricSet { lines: CoverageMetric; statements: CoverageMetric; functions: CoverageMetric; branches: CoverageMetric }
// istanbul json-summary: `total` plus one entry per covered file (absolute path).
interface CoverageSummary {
  total: CoverageMetricSet;
  [file: string]: CoverageMetricSet;
}

// The cross-run comparison record: one run's headline figures plus a per-test
// status map, uploaded as a small artefact so later runs can diff against the
// latest main run's copy. The status map is what enables the interesting
// comparisons — tests added/removed by NAME (a net +5 can hide 10 added and 5
// removed) and status transitions (newly failing, newly fixed). A rename
// necessarily appears as one removal plus one addition; the summary says so.
export interface Baseline {
  sha: string;
  tests: { total: number; passed: number; failed: number; skipped: number };
  coverage?: { lines: number; statements: number; functions: number; branches: number };
  // `file::fullName` -> final status ('passed' | 'failed' | 'skipped' | …).
  cases?: Record<string, string>;
  // When and where this baseline was recorded (trend axis + API cross-ref).
  recordedAt?: string;
  runId?: string;
  // Test time per file. A file's span runs from its first test starting to its
  // last test ending, so `beforeAll` setup is NOT in it. A file run in shards
  // holds the sum of the shards that reported: whole only if `shards` says so.
  durations?: { totalMs: number; byFile: Record<string, number> };
  // Per file run in shards: how many shards this record holds against how many
  // the file has. Absent for a file means its figures here are not known to
  // be whole, and a comparison must not treat them as whole (`notLikeForLike`).
  shards?: Record<string, { present: number; expected: number }>;
  // Per-directory coverage as [covered, total] pairs per metric — pairs, not
  // percentages, so directories aggregate exactly (per-directory movers).
  coverageByDir?: Record<string, DirectoryCoverage>;
}

const METRICS = ['lines', 'statements', 'functions', 'branches'] as const;
type CoveragePair = [covered: number, total: number];
type DirectoryCoverage = Record<(typeof METRICS)[number], CoveragePair>;

// Malformed JSON and a malformed top-level shape (a string, an array) both
// degrade to "unavailable" here, matching this module's rule that a
// summary-rendering problem never fails the job (see module doc comment).
function readJson<T>(file: string): T | undefined {
  try {
    return parseJsonObject(fs.readFileSync(file, 'utf8'), file) as T;
  } catch {
    return undefined;
  }
}

// The declared shard counts, or undefined when the declaration is missing or
// not a list of { file, shards } entries. Never a throw, for the same reason
// as `readJson`.
export function readShardedTests(file: string): ShardedTestFile[] | undefined {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(parsed)) return undefined;
    const entries: ShardedTestFile[] = [];
    for (const entry of parsed as unknown[]) {
      if (typeof entry !== 'object' || entry === null) return undefined;
      const { file: testFile, shards } = entry as { file?: unknown; shards?: unknown };
      if (typeof testFile !== 'string' || typeof shards !== 'number' || !Number.isInteger(shards) || shards < 1) return undefined;
      entries.push({ file: testFile, shards });
    }
    return entries;
  } catch {
    return undefined;
  }
}

// The maximum failed-test names listed before eliding — enough to identify a
// broken area at a glance without flooding the summary on a mass failure.
const MAX_FAILURES_LISTED = 20;

// A signed count delta: "+3", "−2", or "±0" — always shown so an unchanged
// figure reads as deliberately unchanged rather than unreported.
function countDelta(current: number, previous: number): string {
  const d = current - previous;
  if (d > 0) return `+${d}`;
  if (d < 0) return `−${-d}`;
  return '±0';
}

// A signed percentage-point delta with a direction marker, e.g. "▲ +0.6pp".
function pctDelta(current: number, previous: number): string {
  const d = Math.round((current - previous) * 100) / 100;
  if (d > 0) return `▲ +${d}pp`;
  if (d < 0) return `▼ −${-d}pp`;
  return '— ±0pp';
}

// Flatten the per-file assertion results into the `file::fullName` -> status
// map used for set differences and status transitions.
function caseStatuses(results: MergedResults): Record<string, string> {
  const cases: Record<string, string> = {};
  for (const f of results.testResults) {
    for (const a of f.assertionResults) {
      cases[`${f.name}::${a.fullName}`] = a.status;
    }
  }
  return cases;
}

// Per-file wall-clock durations from the merged results, rounded to whole ms.
// Files without timing fields (older reports) are simply absent.
function fileDurations(results: MergedResults): { totalMs: number; byFile: Record<string, number> } {
  const byFile: Record<string, number> = {};
  let totalMs = 0;
  for (const f of results.testResults) {
    const span = f.startTime === undefined || f.endTime === undefined ? undefined : f.endTime - f.startTime;
    const time = f.testTimeMs ?? span;
    if (time === undefined) continue;
    const ms = Math.round(time);
    byFile[f.name] = ms;
    totalMs += ms;
  }
  return { totalMs, byFile };
}

// The report tools name files by absolute path; strip the repository root.
function repoRelative(file: string, root: string): string {
  const normalisedRoot = root.replace(/\\/g, '/').replace(/\/$/, '') + '/';
  return file.replace(/\\/g, '/').replace(normalisedRoot, '');
}

// What became of one file that runs in shards.
interface ShardFold {
  file: string; // repository-relative
  name: string; // as the merged report names it
  expected: number; // shards declared; with no declaration, the entries listed
  present: number; // distinct shard results found
  listed: number; // entries in the merged report, exact repeats included
  results: number; // tests over the present shards, counted once per shard
  distinct: number; // distinct test names over the present shards
  // Per test name: the shards that ran it, and those that failed it.
  runs: Map<string, { ran: number; failed: number }>;
}

type TotalField = 'numPassedTests' | 'numFailedTests' | 'numPendingTests' | 'numTodoTests';
// The total a test's status counts towards, as the test runner's json reporter counts it.
function totalField(status: string): TotalField {
  if (status === 'passed') return 'numPassedTests';
  if (status === 'failed') return 'numFailedTests';
  return status === 'todo' ? 'numTodoTests' : 'numPendingTests';
}

// A test that several shards ran takes the status that most needs attention:
// failed anywhere is failed, then passed anywhere is passed.
const statusRank = (status: string): number => status === 'failed' ? 2 : status === 'passed' ? 1 : 0;

// Fold a file that ran in shards into one entry, and correct the totals.
//
// Each shard is a separate job running the same file on its own slice, so the
// merged report lists the file once per shard: the cases every shard runs
// appear in each, and each shard's own cases in one. Left as listed, a test
// would be counted once per shard that ran it and the file's time read from
// one entry. Folded: a test counts once per distinct name, and the file's time
// is its shards' spans added up.
//
// The shard count comes from the declaration, never from the entries found,
// so an absent shard shows as fewer present than expected. Entries that match
// exactly (same span, same tests, same statuses) are ONE shard's result: a
// merge whose shard reports share a file identity keeps the latest-starting
// shard and lists it under every entry. Measured on run 51600262457
// (2026-12-24): four entries of 60 tests and 59.3s, for shards of 61, 60, 60,
// and 60 tests taking 100.3s, 59.3s, 58.8s, and 68.8s. The `heavy-shard` job
// labels each shard's report to keep them apart; counting such repeats as
// shards would show a quarter of the work as the whole.
function foldShards(results: MergedResults, sharded: readonly ShardedTestFile[], root: string): { results: MergedResults; folds: ShardFold[] } {
  const declared = new Map(sharded.map((s) => [s.file.replace(/\\/g, '/'), s.shards]));
  const groups = new Map<string, FileResult[]>();
  for (const entry of results.testResults) {
    const file = repoRelative(entry.name, root);
    groups.set(file, [...(groups.get(file) ?? []), entry]);
  }

  const folded: MergedResults = { ...results, testResults: [] };
  const folds: ShardFold[] = [];
  for (const [file, entries] of groups) {
    const expected = declared.get(file);
    if (entries.length === 1 && expected === undefined) {
      folded.testResults.push(entries[0]);
      continue;
    }
    const identity = (e: FileResult): string => JSON.stringify([e.startTime, e.endTime, e.assertionResults.map((a) => [a.fullName, a.status])]);
    const shards = [...new Map(entries.map((e) => [identity(e), e])).values()];

    const statuses = new Map<string, string>();
    const runs: ShardFold['runs'] = new Map();
    for (const shard of shards) {
      const inShard = new Map<string, string>();
      for (const { fullName, status } of shard.assertionResults) {
        const seen = inShard.get(fullName);
        if (seen === undefined || statusRank(status) > statusRank(seen)) inShard.set(fullName, status);
      }
      for (const [fullName, status] of inShard) {
        const overall = statuses.get(fullName);
        if (overall === undefined || statusRank(status) > statusRank(overall)) statuses.set(fullName, status);
        const run = runs.get(fullName) ?? { ran: 0, failed: 0 };
        runs.set(fullName, { ran: run.ran + 1, failed: run.failed + (status === 'failed' ? 1 : 0) });
      }
    }

    for (const { status } of entries.flatMap((e) => e.assertionResults)) {
      folded[totalField(status)] -= 1;
      folded.numTotalTests -= 1;
    }
    for (const status of statuses.values()) {
      folded[totalField(status)] += 1;
      folded.numTotalTests += 1;
    }

    const spans = shards.flatMap((s) => s.startTime === undefined || s.endTime === undefined ? [] : [s.endTime - s.startTime]);
    folded.testResults.push({
      name: entries[0].name,
      status: entries.some((e) => e.status === 'failed') ? 'failed' : 'passed',
      assertionResults: [...statuses].map(([fullName, status]) => ({ fullName, status })),
      testTimeMs: spans.length === 0 ? undefined : sumOf(spans),
    });
    folds.push({
      file, name: entries[0].name, expected: expected ?? entries.length, present: shards.length, listed: entries.length,
      results: sumOf(shards.map((s) => s.assertionResults.length)), distinct: statuses.size, runs,
    });
  }
  for (const [file, expected] of declared) {
    if (!groups.has(file)) folds.push({ file, name: file, expected, present: 0, listed: 0, results: 0, distinct: 0, runs: new Map() });
  }
  return { results: folded, folds };
}

const isWhole = (shards: { present: number; expected: number }): boolean => shards.present === shards.expected;

// Sharded files whose figures in this run and the baseline do not cover the
// same work, with the reason: a run missing shards, or a baseline that does
// not record every shard (one written from a report holding a single shard
// has no record at all). Comparing them would list a shard's tests as added
// or removed and show its time as a change, when neither moved.
function notLikeForLike(folds: readonly ShardFold[], baseline: Baseline | undefined, root: string): Map<string, string> {
  const reasons = new Map<string, string>();
  if (baseline === undefined) return reasons;
  const recorded = new Map(Object.entries(baseline.shards ?? {}).map(([file, shards]) => [repoRelative(file, root), shards]));
  for (const fold of folds) {
    const before = recorded.get(fold.file);
    if (fold.present < fold.expected) reasons.set(fold.file, ': this run is missing shards.');
    else if (fold.present > fold.expected) reasons.set(fold.file, ': this run has more shards than are declared.');
    else if (before === undefined || !isWhole(before)) reasons.set(fold.file, ', which does not record all of its shards.');
  }
  for (const [file, before] of recorded) {
    if (!isWhole(before) && !reasons.has(file)) reasons.set(file, ', which does not record all of its shards.');
  }
  return reasons;
}

// Roll the json-summary's per-file entries up to their first two path
// segments (e.g. `src/ci`, `site`).
// [covered, total] pairs aggregate exactly; percentages would not.
function coverageByDirectory(coverage: CoverageSummary, root: string): Baseline['coverageByDir'] {
  const rollup: NonNullable<Baseline['coverageByDir']> = {};
  for (const [file, metrics] of Object.entries(coverage)) {
    if (file === 'total') continue;
    const dirSegments = repoRelative(file, root).split('/').slice(0, -1);
    const dir = dirSegments.length === 0 ? '.' : dirSegments.slice(0, 2).join('/');
    const cell = (rollup[dir] ??= { lines: [0, 0], statements: [0, 0], functions: [0, 0], branches: [0, 0] });
    for (const metric of METRICS) {
      cell[metric][0] += metrics[metric].covered ?? 0;
      cell[metric][1] += metrics[metric].total ?? 0;
    }
  }
  return Object.keys(rollup).length === 0 ? undefined : rollup;
}

export interface BaselineContext { recordedAt?: string; runId?: string; root?: string; sharded?: readonly ShardedTestFile[] }

export function currentBaseline(merged: MergedResults | undefined, coverage: CoverageSummary | undefined, sha: string, context: BaselineContext = {}): Baseline | undefined {
  if (merged === undefined) return undefined;
  const { results, folds } = foldShards(merged, context.sharded ?? [], context.root ?? process.cwd());
  return {
    sha,
    tests: {
      total: results.numTotalTests,
      passed: results.numPassedTests,
      failed: results.numFailedTests,
      skipped: results.numPendingTests + results.numTodoTests,
    },
    coverage: coverage === undefined ? undefined : {
      lines: coverage.total.lines.pct,
      statements: coverage.total.statements.pct,
      functions: coverage.total.functions.pct,
      branches: coverage.total.branches.pct,
    },
    cases: caseStatuses(results),
    recordedAt: context.recordedAt,
    runId: context.runId,
    durations: fileDurations(results),
    shards: folds.length === 0 ? undefined : Object.fromEntries(folds.map((fold) => [fold.name, { present: fold.present, expected: fold.expected }])),
    coverageByDir: coverage === undefined ? undefined : coverageByDirectory(coverage, context.root ?? process.cwd()),
  };
}

// A capped bullet list of test-case keys, rendered `fullName` first with the
// file in brackets — the name identifies the scenario, the file locates it.
function caseList(keys: readonly string[], cap: number): string[] {
  const lines = keys.slice(0, cap).map((k) => {
    const sep = k.indexOf('::');
    const file = sep >= 0 ? k.slice(0, sep) : '';
    const test = sep >= 0 ? k.slice(sep + 2) : k;
    return `- \`${test}\`${file === '' ? '' : ` (${file})`}`;
  });
  if (keys.length > cap) lines.push(`- … and ${keys.length - cap} more`);
  return lines;
}

// The set-difference and status-transition sections, only renderable when the
// baseline carries per-test records. A skipped→passed (or passed→skipped)
// change is reported under transitions too: silently un-skipped or newly
// skipped tests are exactly the kind of drift worth a glance.
// `compared` says whether a test-case key takes part: a file that is not like
// for like with the baseline is left out on both sides.
function caseComparison(current: Record<string, string>, baseline: Record<string, string>, compared: (key: string) => boolean): string[] {
  const lines: string[] = [];
  const added = Object.keys(current).filter((k) => !(k in baseline) && compared(k)).sort();
  const removed = Object.keys(baseline).filter((k) => !(k in current) && compared(k)).sort();
  const common = Object.keys(current).filter((k) => k in baseline && compared(k));
  const newlyFailing = common.filter((k) => current[k] === 'failed' && baseline[k] !== 'failed').sort();
  const newlyFixed = common.filter((k) => current[k] === 'passed' && baseline[k] === 'failed').sort();
  const newlySkipped = common.filter((k) => (current[k] === 'skipped' || current[k] === 'pending' || current[k] === 'todo') && baseline[k] === 'passed').sort();
  const unskipped = common.filter((k) => current[k] === 'passed' && (baseline[k] === 'skipped' || baseline[k] === 'pending' || baseline[k] === 'todo')).sort();

  if (added.length + removed.length > 0) {
    lines.push('', `### Tests added (${added.length}) / removed (${removed.length})`);
    if (added.length > 0 && removed.length > 0) {
      lines.push('_A renamed test appears as one removal plus one addition._');
    }
    if (added.length > 0) { lines.push('', '**Added:**', ...caseList(added, 15)); }
    if (removed.length > 0) { lines.push('', '**Removed:**', ...caseList(removed, 15)); }
  }
  if (newlyFailing.length > 0) {
    lines.push('', `### Newly failing vs baseline (${newlyFailing.length})`, ...caseList(newlyFailing, 20));
  }
  if (newlyFixed.length > 0) {
    lines.push('', `### Fixed vs baseline (${newlyFixed.length})`, ...caseList(newlyFixed, 20));
  }
  if (newlySkipped.length > 0) {
    lines.push('', `### Newly skipped (${newlySkipped.length})`, ...caseList(newlySkipped, 10));
  }
  if (unskipped.length > 0) {
    lines.push('', `### No longer skipped (${unskipped.length})`, ...caseList(unskipped, 10));
  }
  return lines;
}

const SLOWEST_FILES_LISTED = 10;

// "43.9s" below a minute, "4m 1s" from there up. The switch happens where
// one-decimal rounding would otherwise print "60.0s".
function formatDuration(ms: number): string {
  if (ms < 50) return 'under 0.1s';
  if (ms < 59_950) return `${(ms / 1000).toFixed(1)}s`;
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

// A signed time delta. "±0" is reserved for exactly equal; a change too small
// to show at this precision reads "≈0s".
function durationDelta(current: number, previous: number): string {
  const d = current - previous;
  if (d === 0) return '±0';
  if (Math.abs(d) < 50) return '≈0s';
  return `${d > 0 ? '+' : '−'}${formatDuration(Math.abs(d))}`;
}

// A run's test time per repository-relative file, or undefined when it
// recorded none: an empty record is an absence, not a suite that took no time.
function timesByFile(durations: Baseline['durations'], root: string): Map<string, number> | undefined {
  const times = new Map(Object.entries(durations?.byFile ?? {}).map(([file, ms]) => [repoRelative(file, root), ms]));
  return times.size === 0 ? undefined : times;
}

const sumOf = (values: Iterable<number>): number => [...values].reduce((sum, value) => sum + value, 0);

// `results` is the folded view, `folds` its sharded files, and `unlike` the
// files `notLikeForLike` names. The change against the baseline is worked out
// over the other files only; this run's own total counts every file.
function durationSection(results: MergedResults, folds: readonly ShardFold[], unlike: ReadonlyMap<string, string>, baseline: Baseline | undefined, root: string): string[] {
  const lines = ['', '## Test duration', ''];
  const current = timesByFile(fileDurations(results), root);
  if (current === undefined) {
    lines.push('Test durations unavailable (the merged results carry no timings).');
    return lines;
  }
  const previous = timesByFile(baseline?.durations, root);
  const shards = new Map(folds.map((fold) => [fold.file, fold]));

  lines.push('| | test time | test files |', '|---|---:|---:|');
  lines.push(`| this run | ${formatDuration(sumOf(current.values()))} | ${current.size} |`);
  if (baseline !== undefined && previous !== undefined) {
    const alike = [...current].filter(([file]) => !unlike.has(file));
    const previousAlike = [...previous].filter(([file]) => !unlike.has(file));
    lines.push(`| vs \`${baseline.sha.slice(0, 8)}\` | ${durationDelta(sumOf(alike.map(([, ms]) => ms)), sumOf(previousAlike.map(([, ms]) => ms)))} | ${countDelta(alike.length, previousAlike.length)} |`);
    const added = alike.filter(([file]) => !previous.has(file)).map(([, ms]) => ms);
    const removed = previousAlike.filter(([file]) => !current.has(file)).map(([, ms]) => ms);
    const part = (times: number[]): string => times.length === 0 ? '0' : `${times.length} (${formatDuration(sumOf(times))})`;
    if (added.length + removed.length > 0) {
      lines.push('', `Test files only in this run: ${part(added)}. Only in the baseline: ${part(removed)}.`);
    }
    if (unlike.size > 0) {
      lines.push('', `Left out of the change: ${[...unlike.keys()].map((file) => `\`${file}\``).join(', ')} (not like for like with the baseline).`);
    }
  } else {
    lines.push('', baseline === undefined ? '_No baseline to compare durations against._' : '_The baseline records no test durations; no comparison is possible._');
  }
  lines.push('', '_Summed over files, each from its first test starting to its last ending; a file run in shards counts each shard\'s span. `beforeAll` setup is not counted, and files run in parallel, so this is not how long the run took. Runner speed and cache state also move it._');

  const slowest = [...current].sort(([fileA, a], [fileB, b]) => b - a || (fileA < fileB ? -1 : 1)).slice(0, SLOWEST_FILES_LISTED);
  lines.push('', `### Slowest test files (${slowest.length} of ${current.size})`, '');
  const versus = previous === undefined ? '' : ` vs \`${baseline?.sha.slice(0, 8)}\` |`;
  lines.push(`| test file | test time |${versus}`, `|---|---:|${versus === '' ? '' : '---:|'}`);
  for (const [file, ms] of slowest) {
    const before = previous?.get(file);
    const fold = shards.get(file);
    const label = fold === undefined ? '' : isWhole(fold) ? ` (sum of ${fold.present} shards)` : ` (${fold.present} of ${fold.expected} shards)`;
    const time = formatDuration(ms) + label;
    const change = unlike.has(file) ? 'not comparable' : before === undefined ? 'not in baseline' : durationDelta(ms, before);
    lines.push(`| \`${file}\` | ${time} |${previous === undefined ? '' : ` ${change} |`}`);
  }
  return lines;
}

const NO_COVERAGE: DirectoryCoverage = { lines: [0, 0], statements: [0, 0], functions: [0, 0], branches: [0, 0] };

// Attribute the total's move to directories. With the total going from C0/N0
// to C1/N1, a directory going from c0/n0 to c1/n1 accounts for
//   ((c1 - c0) - (C0/N0) * (n1 - n0)) / N1
// These add up to exactly C1/N1 - C0/N0, and a directory whose counts did not
// change accounts for exactly zero. A directory that grows at an unchanged
// percentage still moves the total, which comparing its own percentages hides.
function coverageMovers(current: Baseline['coverageByDir'], baseline: Baseline | undefined): string[] {
  const lines = ['', '### Coverage movers by directory', ''];
  if (current === undefined) return [...lines, '_This run\'s report has no per-directory coverage._'];
  if (baseline === undefined) return [...lines, '_No baseline to compare per-directory coverage against._'];
  const previous = baseline.coverageByDir;
  if (previous === undefined) return [...lines, '_The baseline records no per-directory coverage; no comparison is possible._'];

  const totalOf = (dirs: Record<string, DirectoryCoverage>, metric: (typeof METRICS)[number]): CoveragePair =>
    [sumOf(Object.values(dirs).map((d) => d[metric][0])), sumOf(Object.values(dirs).map((d) => d[metric][1]))];
  const totals = METRICS.map((metric) => ({ metric, before: totalOf(previous, metric), after: totalOf(current, metric) }));
  const showPair = ([covered, total]: CoveragePair): string => total === 0 ? 'none' : `${covered}/${total}`;

  const rows = [...new Set([...Object.keys(current), ...Object.keys(previous)])].map((dir) => {
    let largestMove = 0;
    let changed = false;
    const cells = totals.map(({ metric, before, after }) => {
      const was = (previous[dir] ?? NO_COVERAGE)[metric];
      const now = (current[dir] ?? NO_COVERAGE)[metric];
      if (was[0] === now[0] && was[1] === now[1]) return '—';
      changed = true;
      let move = 'no rate';
      if (before[1] > 0 && after[1] > 0) {
        const points = 100 * ((now[0] - was[0]) - (before[0] / before[1]) * (now[1] - was[1])) / after[1];
        largestMove = Math.max(largestMove, Math.abs(points));
        move = Math.abs(points) < 0.005 ? '≈0pp' : pctDelta(points, 0);
      }
      return `${move}<br>${showPair(was)} → ${showPair(now)}`;
    });
    const presence = !(dir in previous) ? ' (not in baseline)' : !(dir in current) ? ' (only in baseline)' : '';
    return { dir, changed, largestMove, line: `| \`${dir}\`${presence} | ${cells.join(' | ')} |` };
  }).filter((row) => row.changed)
    .sort((a, b) => b.largestMove - a.largestMove || (a.dir < b.dir ? -1 : 1));

  if (rows.length === 0) return [...lines, '_No directory\'s coverage counts changed._'];
  lines.push('| directory | lines | statements | functions | branches |', '|---|---:|---:|---:|---:|', ...rows.map((row) => row.line));
  lines.push('', '_Each figure is the part of the total\'s move that the directory accounts for, with its covered/total counts before and after. Directories with unchanged counts are left out._');
  return lines;
}

// A warning per sharded file whose shards are not all present, worded so the
// figures that follow cannot be read as the whole file's.
function incompleteShardWarnings(folds: readonly ShardFold[]): string[] {
  return folds.filter((fold) => !isWhole(fold)).flatMap((fold) => {
    const found = fold.present > fold.expected
      ? `has results from ${fold.present} shards, where ${fold.expected} are declared.`
      : `has results from ${fold.present === 0 ? 'none' : fold.present} of its ${fold.expected} shards.`;
    const covers = fold.present === 0 ? ' None of its tests, failures, or time appear below.'
      : fold.present < fold.expected ? ` Its tests, failures, and time below cover ${fold.present === 1 ? 'that one' : `those ${fold.present}`} only.`
        : '';
    const repeats = fold.listed > fold.present ? ` The merged report lists it ${fold.listed} times, and ${fold.listed - fold.present} of those repeat another entry exactly.` : '';
    return [`> **Shard results incomplete.** \`${fold.file}\` ${found}${covers}${repeats}`, ''];
  });
}

// `sharded` is the declared shard count per file; 'unreadable' when the
// declaration could not be read, which leaves an absent shard undetectable.
export function renderSummary(merged: MergedResults | undefined, coverage: CoverageSummary | undefined, baseline?: Baseline, root: string = process.cwd(), sharded: readonly ShardedTestFile[] | 'unreadable' = []): string {
  const lines: string[] = ['## Test results', ''];

  if (merged === undefined) {
    lines.push('Merged test results unavailable (no readable `merged-results.json`).');
  } else {
    const { results, folds } = foldShards(merged, sharded === 'unreadable' ? [] : sharded, root);
    const unlike = notLikeForLike(folds, baseline, root);
    if (sharded === 'unreadable') {
      lines.push('> **Shard declarations unreadable** (`src/testing/sharded-tests.json`). A test file listed more than once is still folded, but a shard with no results at all cannot be detected.', '');
    }
    lines.push(...incompleteShardWarnings(folds));
    const skipped = results.numPendingTests + results.numTodoTests;
    if (baseline === undefined) {
      lines.push('| total | passed | failed | skipped |');
      lines.push('|---:|---:|---:|---:|');
      lines.push(`| ${results.numTotalTests} | ${results.numPassedTests} | ${results.numFailedTests} | ${skipped} |`);
      lines.push('', '_No baseline available for comparison (first run, or the baseline artefact has expired)._');
    } else {
      const b = baseline.tests;
      lines.push('| | total | passed | failed | skipped |');
      lines.push('|---|---:|---:|---:|---:|');
      lines.push(`| this run | ${results.numTotalTests} | ${results.numPassedTests} | ${results.numFailedTests} | ${skipped} |`);
      lines.push(`| vs \`${baseline.sha.slice(0, 8)}\` | ${countDelta(results.numTotalTests, b.total)} | ${countDelta(results.numPassedTests, b.passed)} | ${countDelta(results.numFailedTests, b.failed)} | ${countDelta(skipped, b.skipped)} |`);
    }
    for (const fold of folds.filter(isWhole)) {
      lines.push('', `\`${fold.file}\` ran in ${fold.present} shards: ${fold.results} results, ${fold.distinct} distinct tests. A test that several shards ran is counted once, and as failed if any of them failed it.`);
    }
    if (baseline !== undefined) {
      for (const [file, reason] of unlike) {
        lines.push('', `\`${file}\` is not like for like with the baseline${reason} Its tests are left out of the lists of tests added, removed, and changed, and its time out of the change in test time. The count changes above still include it.`);
      }
      if (baseline.cases !== undefined) {
        const compared = (key: string): boolean => !unlike.has(repoRelative(key.slice(0, Math.max(0, key.indexOf('::'))), root));
        lines.push(...caseComparison(caseStatuses(results), baseline.cases, compared));
      } else {
        lines.push('', '_The baseline predates per-test records; name-level differences are unavailable for this comparison._');
      }
    }
    const shardRuns = new Map(folds.map((fold) => [fold.name, fold.runs]));
    const failures = results.testResults
      .flatMap((f) => f.assertionResults.filter((a) => a.status === 'failed').map((a) => ({ file: f.name, test: a.fullName, run: shardRuns.get(f.name)?.get(a.fullName) })));
    if (failures.length > 0) {
      lines.push('', '### Failed');
      for (const f of failures.slice(0, MAX_FAILURES_LISTED)) {
        const inShards = f.run === undefined || f.run.ran < 2 ? '' : ` - failed in ${f.run.failed} of the ${f.run.ran} shards that ran it`;
        lines.push(`- \`${f.test}\` (${f.file})${inShards}`);
      }
      if (failures.length > MAX_FAILURES_LISTED) {
        lines.push(`- … and ${failures.length - MAX_FAILURES_LISTED} more`);
      }
    }
    lines.push(...durationSection(results, folds, unlike, baseline, root));
  }

  lines.push('', '## Coverage (merged)', '');
  if (coverage === undefined) {
    lines.push('Coverage summary unavailable (no readable `coverage-summary.json`).');
  } else {
    const t = coverage.total;
    const bc = baseline?.coverage;
    if (bc === undefined || baseline === undefined) {
      lines.push('| lines | statements | functions | branches |');
      lines.push('|---:|---:|---:|---:|');
      lines.push(`| ${t.lines.pct}% | ${t.statements.pct}% | ${t.functions.pct}% | ${t.branches.pct}% |`);
    } else {
      lines.push('| | lines | statements | functions | branches |');
      lines.push('|---|---:|---:|---:|---:|');
      lines.push(`| this run | ${t.lines.pct}% | ${t.statements.pct}% | ${t.functions.pct}% | ${t.branches.pct}% |`);
      lines.push(`| vs \`${baseline.sha.slice(0, 8)}\` | ${pctDelta(t.lines.pct, bc.lines)} | ${pctDelta(t.statements.pct, bc.statements)} | ${pctDelta(t.functions.pct, bc.functions)} | ${pctDelta(t.branches.pct, bc.branches)} |`);
    }
    lines.push(...coverageMovers(coverageByDirectory(coverage, root), baseline));
  }
  lines.push('');
  return lines.join('\n');
}

// Entry point. Default: print the summary markdown to stdout (the workflow
// appends it to $GITHUB_STEP_SUMMARY). `--write-baseline <file>`: write this
// run's baseline JSON instead, for upload as the comparison artefact.
if (process.argv[1] !== undefined && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop() ?? '')) {
  const results = readJson<MergedResults>('.vitest-reports/merged-results.json');
  const coverage = readJson<CoverageSummary>('coverage/coverage-summary.json');
  const sharded = readShardedTests('src/testing/sharded-tests.json');
  const flagIndex = process.argv.indexOf('--write-baseline');
  if (flagIndex >= 0) {
    const dest = process.argv[flagIndex + 1];
    if (dest === undefined) throw new Error('--write-baseline requires a destination path');
    const record = currentBaseline(results, coverage, process.env.GITHUB_SHA ?? 'unknown', {
      recordedAt: new Date().toISOString(),
      runId: process.env.GITHUB_RUN_ID,
      sharded,
    });
    if (record === undefined) throw new Error('cannot write a baseline: merged results are unavailable');
    fs.writeFileSync(dest, JSON.stringify(record, null, 2) + '\n');
  } else {
    const baseline = readJson<Baseline>('.ci-baseline/baseline.json');
    process.stdout.write(renderSummary(results, coverage, baseline, process.cwd(), sharded ?? 'unreadable'));
  }
}
