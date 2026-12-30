/**
 * Say whether the coverage floor is due a raise, from the runs on main that
 * passed (#704). Run weekly by `.github/workflows/coverage-floor.yml`, which goes
 * red when it is. It is no part of a pull request's checks: a change that adds
 * good tests must not be stopped for having added them.
 *
 * It judges the LOWEST figure of the recent runs, never the newest. The same code
 * reads up to 0.75 points lower when the SQLite build is restored from the cache,
 * because most of `src/ci/build-sqlite.ts` then does not run, and a floor taken
 * from the higher reading loses that much of its margin on every cached run. If
 * every recent run happened to rebuild, the lower reading is not seen.
 */

import { execFile } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { promisify } from 'util';
import { parseJsonArray } from '../shared/json-shape.ts';
import { COVERAGE_FLOOR, METRICS, RAISED_TO_WITHIN, SLACK_ALLOWED, type Coverage } from '../testing/coverage-floor.ts';
import { recordOf, type RunGh } from './ci-trend.ts';

export type { Coverage };

export const RUNS_JUDGED = 10;
// Fewer than this and one odd run could decide it.
export const FEWEST_RUNS = 3;

export type Verdict =
  | { outcome: 'due'; lowest: Coverage; raise: Partial<Coverage> }
  | { outcome: 'not due'; lowest: Coverage }
  | { outcome: 'cannot tell'; read: number };

export function judgeFloor(floor: Coverage, recent: readonly Coverage[]): Verdict {
  if (recent.length < FEWEST_RUNS) return { outcome: 'cannot tell', read: recent.length };
  const lowestOf = (metric: keyof Coverage): number => Math.min(...recent.map(run => run[metric]));
  const lowest: Coverage = {
    statements: lowestOf('statements'), branches: lowestOf('branches'), functions: lowestOf('functions'), lines: lowestOf('lines'),
  };
  const raise: Partial<Coverage> = {};
  for (const metric of METRICS) {
    if (lowest[metric] > floor[metric] + SLACK_ALLOWED) raise[metric] = Math.floor(lowest[metric] - RAISED_TO_WITHIN);
  }
  return Object.keys(raise).length === 0 ? { outcome: 'not due', lowest } : { outcome: 'due', lowest, raise };
}

export function reportOf(floor: Coverage, verdict: Verdict): { failed: boolean; text: string } {
  const lines = ['## Coverage floor', ''];
  if (verdict.outcome === 'cannot tell') {
    lines.push(`The floor could not be judged: coverage was read from ${verdict.read} of the last ${RUNS_JUDGED} runs on main that passed, and ${FEWEST_RUNS} are needed. The log says what could not be read.`, '');
    return { failed: true, text: lines.join('\n') };
  }
  const { lowest } = verdict;
  const raise: Partial<Coverage> = verdict.outcome === 'due' ? verdict.raise : {};
  lines.push(verdict.outcome === 'due'
    ? 'A raise is due. Change `src/testing/coverage-floor.ts` in its own pull request, naming the work the growth came from (`CONTRIBUTING.md`, "Coverage is a by-product").'
    : `No raise is due: nothing is more than ${SLACK_ALLOWED} points above its floor.`);
  lines.push('', '| metric | floor | lowest in recent runs | raise to |', '|---|---:|---:|---:|');
  for (const metric of METRICS) {
    const to = raise[metric];
    lines.push(`| ${metric} | ${floor[metric]}% | ${lowest[metric]}% | ${to === undefined ? 'no change' : `${to}%`} |`);
  }
  lines.push('');
  return { failed: verdict.outcome === 'due', text: lines.join('\n') };
}

function wholeCoverage(given: Partial<Coverage> | undefined): Coverage | undefined {
  const { statements, branches, functions, lines } = given ?? {};
  if (![statements, branches, functions, lines].every(value => Number.isFinite(value))) return undefined;
  return { statements, branches, functions, lines } as Coverage;
}

/** The coverage of main's newest passing runs, leaving out those that recorded none. */
export async function fetchRecentCoverage(gh: RunGh, dir: string): Promise<Coverage[]> {
  const listed = parseJsonArray(await gh([
    'run', 'list', '--workflow', 'cicd.yaml', '--branch', 'main', '--status', 'success',
    '--limit', String(RUNS_JUDGED), '--json', 'databaseId',
  ]), 'the list of runs') as { databaseId?: number }[];
  const read = await Promise.all(listed.map(async ({ databaseId }) => {
    if (databaseId === undefined) return undefined;
    try {
      const coverage = wholeCoverage((await recordOf(gh, databaseId, dir))?.coverage);
      if (coverage === undefined) console.error(`coverage floor: run ${databaseId} recorded no whole coverage`);
      return coverage;
    } catch (error) {
      console.error(`coverage floor: run ${databaseId}: ${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    }
  }));
  return read.filter(coverage => coverage !== undefined);
}

// Entry point: node coverage-floor-check.ts <a folder for the runs' records>
if (process.argv[1]?.replace(/\\/g, '/').endsWith('/coverage-floor-check.ts') === true) {
  const dir = process.argv[2];
  if (dir === undefined) throw new Error('usage: coverage-floor-check.ts <folder>');
  fs.mkdirSync(path.resolve(dir), { recursive: true });
  const run = promisify(execFile);
  const gh: RunGh = async (args) => (await run('gh', args, { timeout: 60_000 })).stdout;
  const { failed, text } = reportOf(COVERAGE_FLOOR, judgeFloor(COVERAGE_FLOOR, await fetchRecentCoverage(gh, dir)));
  process.stdout.write(text);
  if (failed) process.exitCode = 1;
}
