import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { Baseline } from './ci-summary.ts';
import { fetchEarlier, renderTrend, TREND_DAYS, type Earlier, type RunGh } from './ci-trend.ts';

const NOW = new Date('2026-12-30T12:00:00Z');

// A run's record with `names` distinct tests, `minutes` of test time, and the
// coverage given.
function record(runId: string, recordedAt: string, names: number, minutes: number, coverage?: { lines: number; branches: number }): Baseline {
  return {
    sha: `${runId}abcdef0123456789`,
    runId,
    recordedAt,
    tests: { total: names, passed: names, failed: 0, skipped: 0 },
    cases: Object.fromEntries(Array.from({ length: names }, (_, i) => [`a.test.ts::Test_${i}`, 'passed'])),
    durations: { totalMs: minutes * 60_000, byFile: { 'a.test.ts': minutes * 60_000 } },
    ...(coverage === undefined ? {} : { coverage: { lines: coverage.lines, statements: coverage.lines, functions: coverage.lines, branches: coverage.branches } }),
  };
}

const current = record('90', '2026-12-30T11:55:00Z', 120, 10, { lines: 91.5, branches: 80 });
const rowsOf = (markdown: string): string[] => markdown.split('\n').filter(line => line.startsWith('| ') && !line.startsWith('| run'));

describe('the CI run summary trend', { tags: ['unit'] }, () => {
  it('Trend_WithEarlierRuns_ShowsEachWithItsAgeItsFiguresAndTheChangeSince', () => {
    const earlier: Earlier[] = [
      { days: 1, baseline: record('80', '2026-12-29T10:00:00Z', 118, 9, { lines: 91, branches: 80 }) },
      { days: 7, baseline: record('70', '2026-12-20T10:00:00Z', 130, 12, { lines: 92, branches: 79.5 }) },
    ];
    expect(rowsOf(renderTrend(current, earlier, NOW))).toEqual([
      '| this run | 120 | 10m 0s | 91.5% | 80% |',
      '| 29 December, 1 day ago (`80abcdef`) | 118 (+2 since) | 9m 0s (+1m 0s since) | 91% (▲ +0.5pp since) | 80% (— ±0pp since) |',
      '| 20 December, 10 days ago (`70abcdef`) | 130 (−10 since) | 12m 0s (−2m 0s since) | 92% (▼ −0.5pp since) | 79.5% (▲ +0.5pp since) |',
    ]);
  });

  it('Trend_WhenTwoWindowsReachTheSameRun_GivesItOneRowAtItsOwnAge', () => {
    // Main was quiet for a while, so 14 and 28 days back is the same run.
    const quiet = record('60', '2026-12-02T01:00:00Z', 100, 8);
    const rows = rowsOf(renderTrend(current, [{ days: 14, baseline: quiet }, { days: 28, baseline: quiet }], NOW));
    expect(rows).toHaveLength(2);
    expect(rows[1]).toContain('2 December, 28 days ago');
  });

  // A record that also holds a file run in shards: `names` of its tests, in
  // `minutes`, from `present` of its 4 shards, or from an unstated number.
  const withSharded = (base: Baseline, names: number, minutes: number, present?: number): Baseline => ({
    ...base,
    cases: { ...base.cases, ...Object.fromEntries(Array.from({ length: names }, (_, i) => [`big.test.ts::Test_${i}`, 'passed'])) },
    durations: { totalMs: 0, byFile: { ...base.durations?.byFile, 'big.test.ts': minutes * 60_000 } },
    ...(present === undefined ? {} : { shards: { 'big.test.ts': { present, expected: 4 } } }),
  });

  it('Trend_WhenAnOldRecordHoldsPartOfAShardedFile_LeavesThatFileOutOfEveryRow', () => {
    // Records from before 24 December 2026 hold one shard of the four, so the
    // file would look like tests and time added since.
    const now = withSharded(current, 40, 5, 4);
    const whole = withSharded(record('80', '2026-12-29T10:00:00Z', 118, 9), 38, 4, 4);
    const partial = withSharded(record('50', '2026-11-01T10:00:00Z', 110, 8), 10, 1);
    const markdown = renderTrend(now, [{ days: 1, baseline: whole }, { days: 56, baseline: partial }], NOW);
    expect(rowsOf(markdown).map(row => row.split(' | ').slice(1, 3))).toEqual([
      ['120', '10m 0s'], ['118 (+2 since)', '9m 0s (+1m 0s since)'], ['110 (+10 since)', '8m 0s (+2m 0s since)'],
    ]);
    expect(markdown).toContain('Tests and test time leave out `big.test.ts`: it runs in shards, and at least one of these runs did not record them all.');
  });

  it('Trend_WhenEveryRecordHoldsAllOfAShardedFile_CountsIt', () => {
    const now = withSharded(current, 40, 5, 4);
    const markdown = renderTrend(now, [{ days: 1, baseline: withSharded(record('80', '2026-12-29T10:00:00Z', 118, 9), 38, 4, 4) }], NOW);
    expect(rowsOf(markdown)[1]).toContain('| 156 (+4 since) | 13m 0s (+2m 0s since) |');
    expect(markdown).not.toContain('leave out');
  });

  it('Trend_WhenARecordLacksAFigure_SaysSoForThatFigureAlone', () => {
    const { cases: _cases, durations: _durations, ...bare } = record('40', '2026-12-23T10:00:00Z', 5, 5, { lines: 90, branches: 75 });
    void _cases; void _durations;
    expect(rowsOf(renderTrend(current, [{ days: 7, baseline: bare }], NOW))[1]).toBe(
      '| 23 December, 7 days ago (`40abcdef`) | not recorded | not recorded | 90% (▲ +1.5pp since) | 75% (▲ +5pp since) |',
    );
  });

  it('Trend_WhenARunIsUndated_IsShownUnderItsWindowRatherThanAMadeUpAge', () => {
    const { recordedAt: _recordedAt, ...undated } = record('30', 'x', 5, 5);
    void _recordedAt;
    expect(rowsOf(renderTrend(current, [{ days: 7, baseline: undated }], NOW))[1]).toMatch(/^\| at least 7 days ago, date not recorded /);
  });

  it('Trend_WhenNothingIsKeptThatFarBack_NamesTheWindowAndShowsNoRow', () => {
    const markdown = renderTrend(current, [{ days: 1, baseline: current }, { days: 56 }, { days: 84 }], NOW);
    expect(markdown).toContain('No figures found for a run at least 56 or 84 days old.');
    expect(rowsOf(markdown)).toHaveLength(2);
  });

  it('Trend_WhenThereIsNoEarlierRunAtAll_SaysSoAndDrawsNoTable', () => {
    const markdown = renderTrend(current, TREND_DAYS.map(days => ({ days })), NOW);
    expect(markdown).toContain('No figures from an earlier run could be read, so there is no trend to show.');
    expect(rowsOf(markdown)).toEqual([]);
  });

  it('Trend_WhenThisRunHasNoFigures_ShowsTheEarlierOnesWithNoChange', () => {
    const markdown = renderTrend(undefined, [{ days: 1, baseline: record('80', '2026-12-29T10:00:00Z', 118, 9) }], NOW);
    expect(rowsOf(markdown)).toEqual(['| 29 December, 1 day ago (`80abcdef`) | 118 | 9m 0s | not recorded | not recorded |']);
    expect(markdown).toContain('This run has no figures of its own');
  });

  it('Trend_WhenAJobOfThisRunFailed_WarnsThatItsFiguresMayBeShort', () => {
    const earlier = [{ days: 1, baseline: record('80', '2026-12-29T10:00:00Z', 118, 9) }];
    expect(renderTrend(current, earlier, NOW, true)).toContain('A job of this run failed, so its figures may be short');
    expect(renderTrend(current, earlier, NOW, false)).not.toContain('may be short');
  });
});

describe('fetching the figures the trend is drawn from', { tags: ['unit'] }, () => {
  const made: string[] = [];
  const scratch = (): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-trend-'));
    made.push(dir);
    return dir;
  };
  afterEach(() => { for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

  // GitHub as the runs given: each a run id, when it began, and its record, or
  // undefined where nothing is kept for it.
  function github(runs: { id: number; at: string; record?: string }[]): { gh: RunGh; asked: string[][] } {
    const asked: string[][] = [];
    const answer = (args: string[]): string => {
      asked.push(args);
      if (args[1] === 'list') {
        const limit = (args[args.indexOf('--created') + 1] ?? '').replace('<=', '');
        const found = runs.filter(run => run.at <= limit).sort((a, b) => (a.at < b.at ? 1 : -1))[0];
        return JSON.stringify(found === undefined ? [] : [{ databaseId: found.id }]);
      }
      const run = runs.find(r => String(r.id) === args[2]);
      if (run?.record === undefined) throw new Error('no artifact matches any of the names or patterns provided');
      fs.writeFileSync(path.join(args[args.indexOf('--dir') + 1] ?? '', 'baseline.json'), run.record);
      return '';
    };
    return { gh: args => new Promise((resolve) => { resolve(answer(args)); }), asked };
  }
  const kept = (id: number, at: string): { id: number; at: string; record: string } => ({ id, at, record: JSON.stringify(record(String(id), at, 3, 1)) });

  it('Fetch_ForEachWindow_ReadsTheNewestGoodMainRunAtLeastThatOld', async () => {
    const { gh, asked } = github([kept(3, '2026-12-30T11:00:00Z'), kept(2, '2026-12-28T12:00:00Z'), kept(1, '2026-12-20T12:00:00Z')]);
    const earlier = await fetchEarlier(gh, NOW, scratch(), [1, 7]);
    expect(earlier.map(({ days, baseline }) => [days, baseline?.runId])).toEqual([[1, '2'], [7, '1']]);
    for (const args of asked.filter(a => a[1] === 'list')) {
      expect(args.join(' ')).toContain('--branch main --status success');
    }
  });

  it('Fetch_WhenTwoWindowsReachOneRun_DownloadsItOnce', async () => {
    const { gh, asked } = github([kept(1, '2026-11-01T12:00:00Z')]);
    const earlier = await fetchEarlier(gh, NOW, scratch(), [14, 28]);
    expect(earlier.map(e => e.baseline?.runId)).toEqual(['1', '1']);
    expect(asked.filter(a => a[1] === 'download')).toHaveLength(1);
  });

  it('Fetch_WhenARunsFiguresHaveExpiredOrCannotBeRead_LeavesThatWindowEmptyAndKeepsTheRest', async () => {
    const { gh } = github([kept(3, '2026-12-28T12:00:00Z'), { id: 2, at: '2026-12-20T12:00:00Z', record: '{ cut off' }, { id: 1, at: '2026-09-11T12:00:00Z' }]);
    const earlier = await fetchEarlier(gh, NOW, scratch(), [1, 7, 84]);
    expect(earlier.map(e => e.baseline?.runId)).toEqual(['3', undefined, undefined]);
  });

  it('Fetch_WhenGitHubCannotBeReached_ReturnsEveryWindowEmptyRatherThanFailing', async () => {
    const earlier = await fetchEarlier(() => Promise.reject(new Error('connect ETIMEDOUT')), NOW, scratch(), [1, 7]);
    expect(earlier).toEqual([{ days: 1 }, { days: 7 }]);
  });

  it('Windows_EachFallInsideTheTimeTheFiguresAreKeptFor', () => {
    const wf = fs.readFileSync(path.join('.github', 'workflows', 'cicd.yaml'), 'utf8');
    const days = /name: ci-summary-baseline\s+path: baseline\.json\s+retention-days: (\d+)/.exec(wf)?.[1];
    expect(Number(days)).toBeGreaterThan(Math.max(...TREND_DAYS));
  });
});
