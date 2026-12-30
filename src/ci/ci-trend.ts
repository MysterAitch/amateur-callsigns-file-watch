/**
 * Render how the tests, their time, and their coverage have moved over the past
 * weeks, as markdown for the Actions run summary (#705).
 *
 * For each window in TREND_DAYS this reads the record (`ci-summary-baseline`,
 * written by `ci-summary.ts --write-baseline`) of the newest successful main run
 * at least that many days old. Main can be quiet for weeks, so two windows may
 * reach the same run, and a row gives the run's own age, never its window's.
 *
 * It holds one series, whose every point comes from a run that passed. A series
 * recorded only now and then, such as the build timings, needs its own walk
 * back through the runs for each thing timed: there, no record means it was not
 * rebuilt.
 *
 * Meta-reporting, as in `ci-summary.ts`: whatever cannot be read is said to be
 * absent, and nothing here fails the job.
 */

import { execFile } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { promisify } from 'util';
import { parseJsonArray } from '../shared/json-shape.ts';
import { countDelta, durationDelta, formatDuration, pctDelta, readJson, repoRelative, type Baseline } from './ci-summary.ts';

// The longest is inside the 90 days the records are kept for.
export const TREND_DAYS: readonly number[] = [1, 3, 7, 14, 28, 56, 84];

export interface Earlier { days: number; baseline?: Baseline }
/** Runs the GitHub CLI and gives what it printed; rejects if it fails. */
export type RunGh = (args: string[]) => Promise<string>;

const DAY_MS = 86_400_000;

async function newestRunBefore(gh: RunGh, now: Date, days: number): Promise<number | undefined> {
  const before = new Date(now.getTime() - days * DAY_MS).toISOString().slice(0, 19) + 'Z';
  const listed = parseJsonArray(await gh([
    'run', 'list', '--workflow', 'cicd.yaml', '--branch', 'main', '--status', 'success',
    '--created', `<=${before}`, '--limit', '1', '--json', 'databaseId',
  ]), 'the list of runs') as { databaseId?: number }[];
  return listed[0]?.databaseId;
}

async function recordOf(gh: RunGh, run: number, dir: string): Promise<Baseline | undefined> {
  const into = path.join(dir, String(run));
  fs.mkdirSync(into, { recursive: true });
  await gh(['run', 'download', String(run), '--name', 'ci-summary-baseline', '--dir', into]);
  return readJson<Baseline>(path.join(into, 'baseline.json'));
}

export async function fetchEarlier(gh: RunGh, now: Date, dir: string, windows: readonly number[] = TREND_DAYS): Promise<Earlier[]> {
  // One failure is one absent row. The reason goes to the job's log.
  const orAbsent = <T>(work: Promise<T | undefined>, what: string): Promise<T | undefined> =>
    work.catch((error: unknown) => {
      console.error(`trend: ${what}: ${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    });
  const records = new Map<number, Promise<Baseline | undefined>>();
  return Promise.all(windows.map(async (days) => {
    const run = await orAbsent(newestRunBefore(gh, now, days), `no run found for ${days} days`);
    if (run === undefined) return { days };
    const wanted = records.get(run) ?? orAbsent(recordOf(gh, run, dir), `no figures for run ${run}`);
    records.set(run, wanted);
    const baseline = await wanted;
    return baseline === undefined ? { days } : { days, baseline };
  }));
}

interface Figures { tests?: number; ms?: number; lines?: number; branches?: number }

// The files run in shards that some record holds only in part. Records from
// before 24 December 2026 hold one shard of four, and count it up to four
// times, so the file's tests and time cannot be set beside a later run's.
function heldInPart(records: readonly Baseline[]): Set<string> {
  const sharded = new Set(records.flatMap(({ shards }) => Object.keys(shards ?? {})));
  return new Set([...sharded].filter(file => records.some(({ durations, cases, shards }) => {
    const listed = durations?.byFile[file] !== undefined || Object.keys(cases ?? {}).some(key => key.startsWith(`${file}::`));
    return listed && (shards?.[file] === undefined || shards[file].present !== shards[file].expected);
  })));
}

// Counted from the names and the files, never from a record's own totals,
// which hold what `leftOut` names.
function figuresOf(baseline: Baseline | undefined, leftOut: ReadonlySet<string>): Figures {
  const times = Object.entries(baseline?.durations?.byFile ?? {}).filter(([file]) => !leftOut.has(file));
  return {
    tests: baseline?.cases === undefined ? undefined : Object.keys(baseline.cases).filter(key => !leftOut.has(key.slice(0, key.indexOf('::')))).length,
    ms: times.length === 0 ? undefined : times.reduce((sum, [, ms]) => sum + ms, 0),
    lines: baseline?.coverage?.lines,
    branches: baseline?.coverage?.branches,
  };
}

function cell(then: number | undefined, now: number | undefined, shown: (value: number) => string, delta?: (now: number, then: number) => string): string {
  if (then === undefined) return 'not recorded';
  return now === undefined || delta === undefined ? shown(then) : `${shown(then)} (${delta(now, then)} since)`;
}

function whenOf({ days, baseline }: Earlier, now: Date): string {
  const at = new Date(baseline?.recordedAt ?? NaN);
  if (Number.isNaN(at.getTime())) return `at least ${days} ${days === 1 ? 'day' : 'days'} ago, date not recorded`;
  const age = Math.round((now.getTime() - at.getTime()) / DAY_MS);
  const day = at.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  return `${day}, ${age} ${age === 1 ? 'day' : 'days'} ago`;
}

export function renderTrend(current: Baseline | undefined, earlier: readonly Earlier[], now: Date, aJobFailed = false): string {
  const lines = ['## Trend', ''];
  const rows = new Map<string, Earlier>();
  for (const each of earlier) {
    if (each.baseline === undefined) continue;
    const run = each.baseline.runId ?? each.baseline.sha;
    if (!rows.has(run)) rows.set(run, each);
  }
  if (rows.size === 0) {
    lines.push('No figures from an earlier run could be read, so there is no trend to show.', '');
    return lines.join('\n');
  }
  const leftOut = heldInPart([current, ...[...rows.values()].map(({ baseline }) => baseline)].filter(record => record !== undefined));
  const own = figuresOf(current, leftOut);
  const percent = (value: number): string => `${value}%`;
  lines.push('| run | distinct tests | test time | lines covered | branches covered |', '|---|---:|---:|---:|---:|');
  if (current !== undefined) {
    lines.push(`| this run | ${cell(own.tests, undefined, String)} | ${cell(own.ms, undefined, formatDuration)} | ${cell(own.lines, undefined, percent)} | ${cell(own.branches, undefined, percent)} |`);
  }
  for (const each of rows.values()) {
    const then = figuresOf(each.baseline, leftOut);
    lines.push(`| ${whenOf(each, now)} (\`${each.baseline?.sha.slice(0, 8) ?? ''}\`) | ${cell(then.tests, own.tests, String, countDelta)} | ${cell(then.ms, own.ms, formatDuration, durationDelta)} | ${cell(then.lines, own.lines, percent, pctDelta)} | ${cell(then.branches, own.branches, percent, pctDelta)} |`);
  }
  if (current === undefined) lines.push('', 'This run has no figures of its own, so no change is shown.');
  else if (aJobFailed) lines.push('', '> A job of this run failed, so its figures may be short and the changes with them.');
  for (const file of leftOut) {
    lines.push('', `Tests and test time leave out \`${repoRelative(file, process.cwd())}\`: it runs in shards, and at least one of these runs did not record them all.`);
  }
  const absent = earlier.filter(({ baseline }) => baseline === undefined).map(({ days }) => String(days));
  if (absent.length > 0) {
    lines.push('', `No figures found for a run at least ${new Intl.ListFormat('en-GB', { type: 'disjunction' }).format(absent)} days old.`);
  }
  lines.push('', '_Each row is a run on main that passed, and its brackets give the change from then to this run. Tests are counted by file and name, so two of the same name in one file are one. Test time is summed as under Test duration, and runner speed moves it._', '');
  return lines.join('\n');
}

// Entry point: node ci-trend.ts <this run's record> <a folder for the others>
if (process.argv[1] !== undefined && import.meta.url.endsWith('/ci-trend.ts') && process.argv[1].replace(/\\/g, '/').endsWith('/ci-trend.ts')) {
  const [record, dir] = process.argv.slice(2);
  if (record === undefined || dir === undefined) throw new Error('usage: ci-trend.ts <record> <folder>');
  const run = promisify(execFile);
  const gh: RunGh = async (args) => (await run('gh', args, { timeout: 60_000 })).stdout;
  const now = new Date();
  process.stdout.write(renderTrend(readJson<Baseline>(record), await fetchEarlier(gh, now, dir), now, process.env.A_JOB_FAILED === 'true'));
}
