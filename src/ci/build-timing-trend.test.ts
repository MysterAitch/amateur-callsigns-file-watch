import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { type PerfReportJson } from '../shared/perf.ts';
import { fetchTimings, renderTimings, TIMED_BUILDS, type BuildTimings } from './build-timing-trend.ts';
import { type RunGh } from './ci-trend.ts';

const NOW = new Date('2026-12-30T12:00:00Z');
const SITE = 'perf-reports-site-build';

function report(entrypoint: string, steps: Record<string, number | [seconds: number, items: number]>): PerfReportJson {
  const rows = Object.entries(steps).map(([label, took]) => {
    const [seconds, size] = typeof took === 'number' ? [took, 0] : took;
    return { label, calls: 1, totalMs: seconds * 1000, size };
  });
  return { schema: 'perf-report/v1', entrypoint, generatedAt: 'x', node: 'v26', totalMs: 0, rows };
}
const rowsOf = (markdown: string): string[] => markdown.split('\n').filter(line => line.startsWith('| ') && !line.startsWith('| run on main'));

describe('the build timings on a CI run summary', { tags: ['unit'] }, () => {
  const pages = (timings: BuildTimings['timings'], absentDays: number[] = []): BuildTimings[] => [{ build: 'build-dataset-pages', timings, absentDays }];
  const newest = { sha: 'aaaaaaaa1', at: '2026-12-30T10:00:00Z', report: report('build-dataset-pages', { 'pages:entries': 30, 'pages:index': [4, 12_300_000] }) };

  it('Timings_WithAnEarlierBuild_ShowEachStepsTimeAndTheChangeSince', () => {
    const older = { sha: 'bbbbbbbb1', at: '2026-12-16T10:00:00Z', report: report('build-dataset-pages', { 'pages:entries': 45, 'pages:index': [3, 9_000_000] }) };
    const markdown = renderTimings(pages([newest, older]), NOW);
    expect(markdown).toContain('| run on main | `pages:entries` | `pages:index` |');
    expect(rowsOf(markdown)).toEqual([
      '| 30 December, today (`aaaaaaaa`) | 30.0s | 4.0s, 12,300,000 items |',
      '| 16 December, 14 days ago (`bbbbbbbb`) | 45.0s (−15.0s since) | 3.0s, 9,000,000 items (+1.0s since) |',
    ]);
  });

  it('Timings_WhenTheEarlierBuildHadNoSuchStep_SaySoRatherThanGiveZero', () => {
    const older = { sha: 'bbbbbbbb1', at: '2026-12-16T10:00:00Z', report: report('build-dataset-pages', { 'pages:index': 3 }) };
    expect(rowsOf(renderTimings(pages([newest, older]), NOW))[1]).toContain('| no such step | 3.0s (+1.0s since) |');
  });

  it('Timings_WhenABuildHasMoreThanFiveSteps_ShowItsFiveLongest', () => {
    const many = { ...newest, report: report('build-dataset-pages', { a: 1, b: 6, c: 5, d: 4, e: 3, f: 2 }) };
    expect(renderTimings(pages([many]), NOW)).toContain('| run on main | `b` | `c` | `d` | `e` | `f` |');
  });

  // An older timing can still be in the table: each age looks at a few runs only.
  it('Timings_WhenNoneIsFoundForAnAge_NameTheAgeAndHowManyRunsWereLookedAt', () => {
    expect(renderTimings(pages([newest], [3, 84]), NOW)).toContain('Nothing to show for 3 and 84 days: of the runs at least that old, the newest 8 were looked at.');
  });

  it('Timings_WhenNothingCouldBeRead_SaySoAndDrawNoTable', () => {
    const markdown = renderTimings(pages([], [0, 1]), NOW);
    expect(markdown).toContain('No build timings from main could be read.');
    expect(rowsOf(markdown)).toEqual([]);
  });
});

describe('fetching the build timings', { tags: ['unit'] }, () => {
  const made: string[] = [];
  const scratch = (): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'build-timings-'));
    made.push(dir);
    return dir;
  };
  afterEach(() => { for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

  interface Run { id: number; at: string; builds: string[] | 'unreadable' }
  // GitHub as the site builds given. The report builds have no records.
  function github(runs: Run[]): { gh: RunGh; downloads: number[]; listings: string[] } {
    const downloads: number[] = [];
    const listings: string[] = [];
    const answer = (args: string[]): string => {
      if (args[0] === 'api') {
        const url = new URL(args[1] ?? '', 'https://host/');
        listings.push(args.join(' '));
        const size = Number(url.searchParams.get('per_page'));
        const from = (Number(url.searchParams.get('page')) - 1) * size;
        const page = url.searchParams.get('name') === SITE ? runs.slice(from, from + size) : [];
        return JSON.stringify({ listed: page.length, kept: page.map(({ id, at }) => ({ run: id, sha: `sha${id}`, at })) });
      }
      const run = runs.find(({ id }) => String(id) === args[2]);
      downloads.push(run?.id ?? NaN);
      if (run === undefined || run.builds === 'unreadable') throw new Error('download failed');
      for (const build of run.builds) {
        fs.writeFileSync(path.join(args[args.indexOf('--dir') + 1] ?? '', `${build}.json`), JSON.stringify(report(build, { step: run.id })));
      }
      return '';
    };
    return { gh: args => new Promise((resolve) => { resolve(answer(args)); }), downloads, listings };
  }
  const ALL = ['build-ledger-db-compact', 'build-sqlite', 'build-dataset-pages'];
  const found = async (runs: Run[], windows: number[]): Promise<Record<string, { runs: string[]; absent: number[] }>> =>
    Object.fromEntries((await fetchTimings(github(runs).gh, NOW, scratch(), windows))
      .map(({ build, timings, absentDays }) => [build, { runs: timings.map(({ sha }) => sha), absent: absentDays }]));

  it('Fetch_WhenANewerRunReusedTheDatabases_TakesTheirTimingFromTheRunThatBuiltThem', async () => {
    const result = await found([
      { id: 3, at: '2026-12-30T11:00:00Z', builds: ['build-dataset-pages'] },
      { id: 2, at: '2026-12-30T09:00:00Z', builds: ALL },
      { id: 1, at: '2026-12-20T09:00:00Z', builds: ALL },
    ], [0, 7]);
    expect(result['build-dataset-pages']).toEqual({ runs: ['sha3', 'sha1'], absent: [] });
    expect(result['build-ledger-db-compact']).toEqual({ runs: ['sha2', 'sha1'], absent: [] });
  });

  it('Fetch_WhenTwoWindowsReachTheSameBuild_GivesItOnceAndReadsItOnce', async () => {
    const { gh, downloads } = github([{ id: 1, at: '2026-12-01T09:00:00Z', builds: ALL }]);
    const timings = await fetchTimings(gh, NOW, scratch(), [1, 7]);
    expect(timings.find(({ build }) => build === 'build-sqlite')?.timings).toHaveLength(1);
    expect(downloads).toEqual([1]);
  });

  it('Fetch_WhenNoRecentRunBuiltIt_StopsLookingAndNamesTheAge', async () => {
    const reused = Array.from({ length: 30 }, (_, i): Run => ({ id: 100 - i, at: '2026-12-30T09:00:00Z', builds: ['build-dataset-pages'] }));
    const { gh, downloads } = github([...reused, { id: 1, at: '2026-12-30T08:00:00Z', builds: ALL }]);
    const timings = await fetchTimings(gh, NOW, scratch(), [0]);
    expect(timings.find(({ build }) => build === 'build-sqlite')).toMatchObject({ timings: [], absentDays: [0] });
    expect(downloads.length).toBeLessThan(10);
  });

  it('Fetch_WhenOneRecordCannotBeRead_GoesOnToTheRunBefore', async () => {
    const result = await found([
      { id: 2, at: '2026-12-30T11:00:00Z', builds: 'unreadable' },
      { id: 1, at: '2026-12-30T10:00:00Z', builds: ALL },
    ], [0]);
    expect(result['build-sqlite']).toEqual({ runs: ['sha1'], absent: [] });
  });

  it('Fetch_WhenTheRecordsFillMoreThanOnePage_ReadsTheLaterPages', async () => {
    const recent = Array.from({ length: 150 }, (_, i): Run => ({ id: 1000 - i, at: '2026-12-30T09:00:00Z', builds: ALL }));
    expect((await found([...recent, { id: 1, at: '2026-11-01T09:00:00Z', builds: ALL }], [28]))['build-sqlite'].runs).toEqual(['sha1']);
  });

  it('Fetch_AsksForRecordsOfMainInThisRepositoryAlone', async () => {
    const { gh, listings } = github([]);
    await fetchTimings(gh, NOW, scratch(), [0]);
    for (const listing of listings) {
      expect(listing).toContain('.workflow_run.head_branch == "main" and .workflow_run.head_repository_id == .workflow_run.repository_id');
    }
    expect(listings).toHaveLength(new Set(TIMED_BUILDS.map(({ record }) => record)).size);
  });

  it('Fetch_WhenGitHubDoesNotAnswer_GivesNoTimingsAndDoesNotFail', async () => {
    const timings = await fetchTimings(() => Promise.reject(new Error('no network')), NOW, scratch(), [0]);
    expect(timings.map(({ build }) => build)).toEqual(TIMED_BUILDS.map(({ build }) => build));
    expect(timings.every(({ timings: got }) => got.length === 0)).toBe(true);
  });
});
