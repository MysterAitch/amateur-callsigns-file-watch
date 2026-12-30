import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { RunGh } from './ci-trend.ts';
import { FEWEST_RUNS, RUNS_JUDGED, fetchRecentCoverage, judgeFloor, reportOf, type Coverage } from './coverage-floor-check.ts';

const FLOOR: Coverage = { statements: 85, branches: 77, functions: 90, lines: 86 };
// Read from main's own logs, December 2026: the same code, first where the
// SQLite build came from the cache, then where it was built again.
const CACHED: Coverage = { statements: 88.32, branches: 81.01, functions: 92.85, lines: 89.41 };
const REBUILT: Coverage = { statements: 88.85, branches: 81.25, functions: 93.28, lines: 89.96 };

const runs = (...given: Coverage[]): Coverage[] => Array.from({ length: Math.max(FEWEST_RUNS, given.length) }, (_, i) => given[i % given.length] ?? FLOOR);

describe('whether the coverage floor is due a raise', { tags: ['unit'] }, () => {
  it('CoverageFloor_WhenEveryMetricHasGrownMoreThanTwoPoints_IsDueAtMeasuredMinusOneRoundedDown', () => {
    expect(judgeFloor(FLOOR, runs(CACHED))).toEqual({
      outcome: 'due',
      lowest: CACHED,
      raise: { statements: 87, branches: 80, functions: 91, lines: 88 },
    });
  });

  it('CoverageFloor_WhenARebuildReadsHigherThanACachedRun_IsJudgedOnTheLower', () => {
    expect(judgeFloor(FLOOR, runs(REBUILT, CACHED, REBUILT))).toMatchObject({ outcome: 'due', lowest: CACHED });
  });

  it('CoverageFloor_WhenOneRecentRunHadNotGrown_IsNotDueYet', () => {
    const before: Coverage = { statements: 86.36, branches: 78.42, functions: 91.45, lines: 87.43 };
    expect(judgeFloor(FLOOR, runs(CACHED, CACHED, before))).toEqual({ outcome: 'not due', lowest: before });
  });

  it('CoverageFloor_WhenMeasuredIsExactlyTwoPointsAbove_IsNotDue', () => {
    expect(judgeFloor(FLOOR, runs({ statements: 87, branches: 79, functions: 92, lines: 88 })).outcome).toBe('not due');
  });

  it('CoverageFloor_WhenOnlyOneMetricHasGrown_RaisesThatOneAlone', () => {
    expect(judgeFloor(FLOOR, runs({ statements: 86, branches: 79.01, functions: 91, lines: 87 }))).toMatchObject({
      outcome: 'due',
      raise: { branches: 78 },
    });
    expect(judgeFloor(FLOOR, runs({ statements: 86, branches: 79.01, functions: 91, lines: 87 }))).not.toHaveProperty('raise.lines');
  });

  it('CoverageFloor_WhenMeasuredIsBelowIt_IsNeverToldToGoDown', () => {
    expect(judgeFloor(FLOOR, runs({ statements: 80, branches: 70, functions: 85, lines: 81 }))).toMatchObject({ outcome: 'not due' });
  });

  it('CoverageFloor_WhenTooFewRunsCouldBeRead_CannotBeJudged', () => {
    expect(judgeFloor(FLOOR, runs(CACHED).slice(1))).toEqual({ outcome: 'cannot tell', read: FEWEST_RUNS - 1 });
    expect(judgeFloor(FLOOR, [])).toEqual({ outcome: 'cannot tell', read: 0 });
  });
});

describe('what the coverage floor check says', { tags: ['unit'] }, () => {
  it('Report_WhenARaiseIsDue_FailsAndGivesTheNewNumbers', () => {
    const { failed, text } = reportOf(FLOOR, judgeFloor(FLOOR, runs(CACHED)));
    expect(failed).toBe(true);
    expect(text).toContain('| branches | 77% | 81.01% | 80% |');
    expect(text).toContain('src/testing/coverage-floor.ts');
  });

  it('Report_WhenOneMetricIsDue_LeavesTheOthersAsTheyAre', () => {
    const { text } = reportOf(FLOOR, judgeFloor(FLOOR, runs({ statements: 86, branches: 79.01, functions: 91, lines: 87 })));
    expect(text).toContain('| branches | 77% | 79.01% | 78% |');
    expect(text).toContain('| lines | 86% | 87% | no change |');
  });

  it('Report_WhenNoRaiseIsDue_Passes', () => {
    expect(reportOf(FLOOR, judgeFloor(FLOOR, runs(FLOOR))).failed).toBe(false);
  });

  it('Report_WhenTheFiguresCannotBeRead_FailsRatherThanLookingLikeNothingToDo', () => {
    const { failed, text } = reportOf(FLOOR, judgeFloor(FLOOR, []));
    expect(failed).toBe(true);
    expect(text).toContain('could not be judged');
  });
});

describe('reading the coverage of recent runs on main', { tags: ['unit'] }, () => {
  const made: string[] = [];
  afterEach(() => { for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
  const scratch = (): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coverage-floor-'));
    made.push(dir);
    return dir;
  };

  // Answers as the GitHub CLI does: a list of runs, then one record per run.
  // A run whose record is undefined has none to download.
  const ghWith = (records: Record<string, object | undefined>, asked: string[][] = []): RunGh => (args) => {
    asked.push(args);
    if (args[1] === 'list') return Promise.resolve(JSON.stringify(Object.keys(records).map(id => ({ databaseId: Number(id) }))));
    const record = records[args[2] ?? ''];
    if (record === undefined) return Promise.reject(new Error('no artifact matches'));
    fs.writeFileSync(path.join(args[args.indexOf('--dir') + 1] ?? '', 'baseline.json'), JSON.stringify(record));
    return Promise.resolve('');
  };

  it('RecentCoverage_FromRunsThatRecordedIt_ReadsOnlyMainRunsThatPassed', async () => {
    const asked: string[][] = [];
    const read = await fetchRecentCoverage(ghWith({ 2: { sha: 'b', coverage: CACHED }, 3: { sha: 'c', coverage: REBUILT } }, asked), scratch());
    expect(read).toEqual([CACHED, REBUILT]);
    const list = asked[0]?.join(' ');
    expect(list).toContain('--branch main');
    expect(list).toContain('--status success');
    expect(list).toContain(`--limit ${RUNS_JUDGED}`);
  });

  it('RecentCoverage_WhenARunHasNoRecordOrNoCoverage_LeavesItOut', async () => {
    const read = await fetchRecentCoverage(ghWith({ 4: undefined, 3: { sha: 'c' }, 2: { sha: 'b', coverage: { lines: 90 } }, 1: { sha: 'a', coverage: CACHED } }), scratch());
    expect(read).toEqual([CACHED]);
  });
});
