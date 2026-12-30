/**
 * Render how long the slow builds have taken over the past weeks, step by step,
 * as markdown for the Actions run summary (#705).
 *
 * A build is timed only on a run that did it: when its inputs have not changed,
 * its output comes from a cache and nothing is recorded. So each build has its
 * own walk back through the runs on main. A run without a timing is passed over,
 * and is never taken for a fast build.
 *
 * No total is given. The steps of a build may lie inside one another (see
 * `shared/perf.ts`), so their sum counts some of the time twice.
 *
 * Meta-reporting, as in `ci-trend.ts`: whatever cannot be read is said to be
 * absent, and nothing here fails the job.
 */

import { execFile } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { promisify } from 'util';
import { parseJsonObject } from '../shared/json-shape.ts';
import { type PerfReportJson } from '../shared/perf.ts';
import { durationDelta, formatDuration, readJson } from './ci-summary.ts';
import { TREND_DAYS, type RunGh } from './ci-trend.ts';

/** The builds timed, and the name of the record that holds their timings. */
export const TIMED_BUILDS: readonly { build: string; does: string; record: string }[] = [
  { build: 'build-ledger-db-compact', does: 'The claim ledger', record: 'perf-reports-site-build' },
  { build: 'build-sqlite', does: 'The databases for download', record: 'perf-reports-site-build' },
  { build: 'build-dataset-pages', does: 'The pages for each file', record: 'perf-reports-site-build' },
  { build: 'report-sweep', does: 'The reports', record: 'perf-reports-golden-master' },
];

// How many runs are read for one window. In December 2026 about one site build
// in three had rebuilt the databases.
const RUNS_READ = 8;
const PAGE = 100;
const PAGES_READ = 15;
const STEPS_SHOWN = 5;
const DAY_MS = 86_400_000;

interface KeptRecord { run: number; sha: string; at: string }
export interface Timing { sha: string; at: string; report: PerfReportJson }
export interface BuildTimings {
  build: string;
  /** Newest first, each run once. */
  timings: Timing[];
  /** The windows, in days, for which no timing was found. */
  absentDays: number[];
}

const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

async function listRecords(gh: RunGh, name: string): Promise<KeptRecord[]> {
  // A fork may have a branch called main as well.
  const onMain = '.workflow_run.head_branch == "main" and .workflow_run.head_repository_id == .workflow_run.repository_id';
  const found: KeptRecord[] = [];
  for (let page = 1; page <= PAGES_READ; page += 1) {
    const { listed, kept } = parseJsonObject(await gh([
      'api', `repos/{owner}/{repo}/actions/artifacts?name=${name}&per_page=${PAGE}&page=${page}`,
      '--jq', `{listed: (.artifacts | length), kept: [.artifacts[] | select(.expired | not) | select(${onMain}) | {run: .workflow_run.id, sha: .workflow_run.head_sha, at: .created_at}]}`,
    ]), `the list of ${name}`) as { listed: number; kept: KeptRecord[] };
    found.push(...kept);
    if (listed < PAGE) break;
  }
  return found.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

async function reportsOf(gh: RunGh, name: string, run: number, dir: string): Promise<PerfReportJson[]> {
  const into = path.join(dir, name, String(run));
  fs.mkdirSync(into, { recursive: true });
  await gh(['run', 'download', String(run), '--name', name, '--dir', into]);
  return fs.readdirSync(into).sort()
    .map(file => readJson<PerfReportJson>(path.join(into, file)))
    .filter(report => report !== undefined);
}

export async function fetchTimings(gh: RunGh, now: Date, dir: string, windows: readonly number[] = [0, ...TREND_DAYS]): Promise<BuildTimings[]> {
  const byRecord = await Promise.all([...new Set(TIMED_BUILDS.map(({ record }) => record))].map(async (name) => {
    const records = await listRecords(gh, name).catch((error: unknown) => {
      console.error(`build timings: no list of ${name}: ${reasonOf(error)}`);
      return [];
    });
    const read = new Map<number, Promise<PerfReportJson[]>>();
    const readOnce = (run: number): Promise<PerfReportJson[]> => {
      const reports = read.get(run) ?? reportsOf(gh, name, run, dir).catch((error: unknown) => {
        console.error(`build timings: ${name} of run ${run}: ${reasonOf(error)}`);
        return [];
      });
      read.set(run, reports);
      return reports;
    };
    const builds = TIMED_BUILDS.filter(({ record }) => record === name).map(({ build }) => build);
    const found = builds.map((build): BuildTimings => ({ build, timings: [], absentDays: [] }));
    await Promise.all(windows.map(async (days) => {
      const old = records.filter(({ at }) => Date.parse(at) <= now.getTime() - days * DAY_MS).slice(0, RUNS_READ);
      const missing = new Set(builds);
      for (const { run, sha, at } of old) {
        if (missing.size === 0) break;
        for (const report of await readOnce(run)) {
          const of = found.find(({ build }) => build === report.entrypoint);
          if (of === undefined || !missing.delete(of.build)) continue;
          if (!of.timings.some(timing => timing.sha === sha && timing.at === at)) of.timings.push({ sha, at, report });
        }
      }
      for (const of of found) if (missing.has(of.build)) of.absentDays.push(days);
    }));
    for (const of of found) {
      of.timings.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
      of.absentDays.sort((a, b) => a - b);
    }
    return found;
  }));
  return byRecord.flat();
}

const compact = new Intl.NumberFormat('en-GB', { notation: 'compact', maximumFractionDigits: 1 });

function whenOf(at: string, now: Date): string {
  const age = Math.round((now.getTime() - Date.parse(at)) / DAY_MS);
  const day = new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  return `${day}, ${age === 0 ? 'today' : `${age} ${age === 1 ? 'day' : 'days'} ago`}`;
}

export function renderTimings(all: readonly BuildTimings[], now: Date): string {
  const lines = ['## Build timings', ''];
  if (all.every(({ timings }) => timings.length === 0)) {
    lines.push('No build timings from main could be read.', '');
    return lines.join('\n');
  }
  for (const { build, timings, absentDays } of all) {
    const newest = timings[0];
    lines.push(`### ${TIMED_BUILDS.find(timed => timed.build === build)?.does ?? build} (\`${build}\`)`, '');
    if (newest === undefined) {
      lines.push('No timing found.', '');
      continue;
    }
    const steps = [...newest.report.rows].sort((a, b) => b.totalMs - a.totalMs).slice(0, STEPS_SHOWN).map(({ label }) => label);
    lines.push(`| run on main | ${steps.map(step => `\`${step}\``).join(' | ')} |`, `|---|${steps.map(() => '---:|').join('')}`);
    for (const { sha, at, report } of timings) {
      const cells = steps.map((step) => {
        const then = report.rows.find(({ label }) => label === step);
        if (then === undefined) return 'no such step';
        const latest = newest.report.rows.find(({ label }) => label === step);
        const amount = then.size > 0 ? `, ${compact.format(then.size)} items` : '';
        const since = report === newest.report || latest === undefined ? '' : ` (${durationDelta(latest.totalMs, then.totalMs)} since)`;
        return `${formatDuration(then.totalMs)}${amount}${since}`;
      });
      lines.push(`| ${whenOf(at, now)} (\`${sha.slice(0, 8)}\`) | ${cells.join(' | ')} |`);
    }
    lines.push('');
    const absent = absentDays.filter(days => days > 0).map(String);
    if (absent.length > 0) {
      lines.push(`No timing found from at least ${new Intl.ListFormat('en-GB', { type: 'disjunction' }).format(absent)} days ago.`, '');
    }
  }
  lines.push(`_The ${STEPS_SHOWN} longest steps of each build's newest timing on main; this run is not in the tables. A build is timed only when it is done again, so a run without one is left out. A step may lie inside another, so they are not added up. A step takes longer with more to do, slower code, or a slower runner._`, '');
  return lines.join('\n');
}

// Entry point: node build-timing-trend.ts <a folder for the records>
if (process.argv[1] !== undefined && import.meta.url.endsWith('/build-timing-trend.ts') && process.argv[1].replace(/\\/g, '/').endsWith('/build-timing-trend.ts')) {
  const dir = process.argv[2];
  if (dir === undefined) throw new Error('usage: build-timing-trend.ts <folder>');
  const run = promisify(execFile);
  const gh: RunGh = async (args) => (await run('gh', args, { timeout: 60_000 })).stdout;
  const now = new Date();
  process.stdout.write(renderTimings(await fetchTimings(gh, now, dir), now));
}
