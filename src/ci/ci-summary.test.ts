import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { renderSummary, currentBaseline, readShardedTests } from './ci-summary.ts';

const results = {
  numTotalTests: 100,
  numPassedTests: 97,
  numFailedTests: 2,
  numPendingTests: 1,
  numTodoTests: 0,
  testResults: [
    {
      name: 'src/shared/perf.test.ts',
      status: 'failed',
      assertionResults: [
        { fullName: 'PerfReport_WhenDestinationUnwritable_ThrowsAfterStderrBreakdown', status: 'failed' },
        { fullName: 'PerfReport_WhenFlagOff_WritesNothing', status: 'passed' },
      ],
    },
    {
      name: 'src/ci/value-catalogue.test.ts',
      status: 'failed',
      assertionResults: [{ fullName: 'ValueCatalogue_RealArchive_Renders', status: 'failed' }],
    },
  ],
};

const coverage = {
  total: {
    lines: { pct: 31.2 },
    statements: { pct: 31.4 },
    functions: { pct: 25.9 },
    branches: { pct: 27.8 },
  },
};

describe('the CI run summary renderer', { tags: ['unit'] }, () => {
  it('Summary_WithResultsAndCoverage_RendersTotalsAndNamesEveryFailure', () => {
    const md = renderSummary(results, coverage);
    expect(md).toContain('| 100 | 97 | 2 | 1 |');
    expect(md).toContain('PerfReport_WhenDestinationUnwritable_ThrowsAfterStderrBreakdown');
    expect(md).toContain('ValueCatalogue_RealArchive_Renders');
    expect(md).toContain('| 31.2% | 31.4% | 25.9% | 27.8% |');
  });

  it('Summary_WithManyFailures_ListsTwentyThenElides', () => {
    const many = {
      ...results,
      testResults: [
        {
          name: 'src/big.test.ts',
          status: 'failed',
          assertionResults: Array.from({ length: 25 }, (_, i) => ({ fullName: `Case_${i}_Fails`, status: 'failed' })),
        },
      ],
    };
    const md = renderSummary(many, coverage);
    expect(md).toContain('Case_19_Fails');
    expect(md).not.toContain('Case_20_Fails');
    expect(md).toContain('… and 5 more');
  });

  it('Summary_WithMissingInputs_DegradesToExplicitUnavailableLines', () => {
    const md = renderSummary(undefined, undefined);
    expect(md).toContain('Merged test results unavailable');
    expect(md).toContain('Coverage summary unavailable');
  });

  it('Summary_WithAllPassing_OmitsTheFailedSection', () => {
    const passing = { ...results, numFailedTests: 0, testResults: [] };
    const md = renderSummary(passing, coverage);
    expect(md).not.toContain('### Failed');
  });

  it('Summary_WithBaseline_ShowsSignedDeltasForEveryFigure', () => {
    const baseline = {
      sha: 'abcdef0123456789',
      tests: { total: 95, passed: 95, failed: 0, skipped: 0 },
      coverage: { lines: 30.6, statements: 31.4, functions: 26.2, branches: 27.8 },
    };
    const md = renderSummary(results, coverage, baseline);
    expect(md).toContain('vs `abcdef01`');
    expect(md).toContain('| +5 | +2 | +2 | +1 |');
    expect(md).toContain('▲ +0.6pp');
    expect(md).toContain('— ±0pp');
    expect(md).toContain('▼ −0.3pp');
  });

  it('Summary_WithBaselineAndUnchangedCounts_ShowsExplicitZeroDeltas', () => {
    const baseline = {
      sha: 'abcdef0123456789',
      tests: { total: 100, passed: 97, failed: 2, skipped: 1 },
    };
    const md = renderSummary(results, coverage, baseline);
    expect(md).toContain('| ±0 | ±0 | ±0 | ±0 |');
  });

  it('Summary_WithoutBaseline_SaysSoRatherThanOmittingSilently', () => {
    const md = renderSummary(results, coverage);
    expect(md).toContain('No baseline available for comparison');
  });

  it('CurrentBaseline_FromRunOutputs_RecordsShaCountsAndCoverage', () => {
    const b = currentBaseline(results, coverage, 'deadbeefcafe');
    expect(b).toMatchObject({
      sha: 'deadbeefcafe',
      tests: { total: 100, passed: 97, failed: 2, skipped: 1 },
      coverage: { lines: 31.2, statements: 31.4, functions: 25.9, branches: 27.8 },
    });
  });

  it('CurrentBaseline_WithoutMergedResults_YieldsNothingToUpload', () => {
    expect(currentBaseline(undefined, coverage, 'deadbeef')).toBeUndefined();
  });

  it('CurrentBaseline_WithTimedFiles_RecordsPerFileAndTotalDurations', () => {
    const timed = {
      ...results,
      testResults: [
        { name: 'src/a.test.ts', status: 'passed', assertionResults: [], startTime: 1000, endTime: 3500 },
        { name: 'src/b.test.ts', status: 'passed', assertionResults: [], startTime: 2000, endTime: 2600.4 },
        { name: 'src/untimed.test.ts', status: 'passed', assertionResults: [] },
      ],
    };
    const b = currentBaseline(timed, coverage, 'deadbeef');
    expect(b?.durations).toEqual({ totalMs: 3100, byFile: { 'src/a.test.ts': 2500, 'src/b.test.ts': 600 } });
  });

  it('CurrentBaseline_WithPerFileCoverage_RollsUpToDirectoriesAsExactPairs', () => {
    const perFile = {
      total: coverage.total,
      'C:\\repo\\src\\ci\\one.ts': {
        lines: { pct: 50, covered: 5, total: 10 },
        statements: { pct: 50, covered: 5, total: 10 },
        functions: { pct: 100, covered: 2, total: 2 },
        branches: { pct: 0, covered: 0, total: 4 },
      },
      'C:\\repo\\src\\ci\\two.ts': {
        lines: { pct: 100, covered: 10, total: 10 },
        statements: { pct: 100, covered: 10, total: 10 },
        functions: { pct: 100, covered: 1, total: 1 },
        branches: { pct: 100, covered: 4, total: 4 },
      },
      'C:\\repo\\site\\app.js': {
        lines: { pct: 25, covered: 1, total: 4 },
        statements: { pct: 25, covered: 1, total: 4 },
        functions: { pct: 0, covered: 0, total: 1 },
        branches: { pct: 0, covered: 0, total: 0 },
      },
    };
    const b = currentBaseline(results, perFile, 'deadbeef', { root: 'C:\\repo' });
    expect(b?.coverageByDir).toEqual({
      'src/ci': { lines: [15, 20], statements: [15, 20], functions: [3, 3], branches: [4, 8] },
      site: { lines: [1, 4], statements: [1, 4], functions: [0, 1], branches: [0, 0] },
    });
  });

  it('CurrentBaseline_WithContext_StampsRecordedAtAndRunId', () => {
    const b = currentBaseline(results, coverage, 'deadbeef', { recordedAt: '2026-07-17T11:00:00.000Z', runId: '12345' });
    expect(b?.recordedAt).toBe('2026-07-17T11:00:00.000Z');
    expect(b?.runId).toBe('12345');
  });

  it('CurrentBaseline_FromRunOutputs_RecordsEveryCaseWithItsStatus', () => {
    const b = currentBaseline(results, coverage, 'deadbeef');
    expect(b?.cases).toEqual({
      'src/shared/perf.test.ts::PerfReport_WhenDestinationUnwritable_ThrowsAfterStderrBreakdown': 'failed',
      'src/shared/perf.test.ts::PerfReport_WhenFlagOff_WritesNothing': 'passed',
      'src/ci/value-catalogue.test.ts::ValueCatalogue_RealArchive_Renders': 'failed',
    });
  });

  it('Summary_WithPerTestBaseline_ShowsAddedAndRemovedByNameNotJustNet', () => {
    // Net count: 3 current vs 3 baseline = ±0 — but two were removed and two
    // added; the name-level sections must surface that granularity.
    const baseline = {
      sha: 'abcdef0123456789',
      tests: { total: 3, passed: 3, failed: 0, skipped: 0 },
      cases: {
        'src/shared/perf.test.ts::PerfReport_WhenFlagOff_WritesNothing': 'passed',
        'src/old.test.ts::OldFeature_WhenExercised_StillWorks': 'passed',
        'src/old.test.ts::OldFeature_WhenRetired_IsGone': 'passed',
      },
    };
    const md = renderSummary(results, coverage, baseline);
    expect(md).toContain('### Tests added (2) / removed (2)');
    expect(md).toContain('PerfReport_WhenDestinationUnwritable_ThrowsAfterStderrBreakdown');
    expect(md).toContain('OldFeature_WhenRetired_IsGone');
    expect(md).toContain('A renamed test appears as one removal plus one addition');
  });

  it('Summary_WithPerTestBaseline_ReportsNewlyFailingAndFixedTransitions', () => {
    const baseline = {
      sha: 'abcdef0123456789',
      tests: { total: 3, passed: 1, failed: 2, skipped: 0 },
      cases: {
        'src/shared/perf.test.ts::PerfReport_WhenDestinationUnwritable_ThrowsAfterStderrBreakdown': 'passed',
        'src/shared/perf.test.ts::PerfReport_WhenFlagOff_WritesNothing': 'failed',
        'src/ci/value-catalogue.test.ts::ValueCatalogue_RealArchive_Renders': 'failed',
      },
    };
    const md = renderSummary(results, coverage, baseline);
    expect(md).toContain('### Newly failing vs baseline (1)');
    expect(md).toContain('### Fixed vs baseline (1)');
    expect(md).toContain('PerfReport_WhenFlagOff_WritesNothing');
  });

  it('Summary_WithSkipTransitions_SurfacesNewlySkippedAndUnskipped', () => {
    const current = {
      ...results,
      testResults: [
        {
          name: 'src/a.test.ts',
          status: 'passed',
          assertionResults: [
            { fullName: 'Feature_WhenQuietlyDisabled_StopsRunning', status: 'skipped' },
            { fullName: 'Feature_WhenReenabled_RunsAgain', status: 'passed' },
          ],
        },
      ],
    };
    const baseline = {
      sha: 'abcdef0123456789',
      tests: { total: 2, passed: 1, failed: 0, skipped: 1 },
      cases: {
        'src/a.test.ts::Feature_WhenQuietlyDisabled_StopsRunning': 'passed',
        'src/a.test.ts::Feature_WhenReenabled_RunsAgain': 'skipped',
      },
    };
    const md = renderSummary(current, coverage, baseline);
    expect(md).toContain('### Newly skipped (1)');
    expect(md).toContain('### No longer skipped (1)');
  });

  it('Summary_WithCountOnlyBaseline_SaysNameLevelDiffUnavailable', () => {
    const baseline = {
      sha: 'abcdef0123456789',
      tests: { total: 100, passed: 97, failed: 2, skipped: 1 },
    };
    const md = renderSummary(results, coverage, baseline);
    expect(md).toContain('name-level differences are unavailable');
  });
});

const ROOT = '/runner/repo';
const inRepo = (file: string): string => `${ROOT}/${file}`;

// Results whose files each span exactly the given number of milliseconds.
function timedResults(files: readonly (readonly [file: string, ms: number])[]) {
  return {
    ...results,
    testResults: files.map(([file, ms]) => ({ name: inRepo(file), status: 'passed', assertionResults: [], startTime: 1_000, endTime: 1_000 + ms })),
  };
}

const plainBaseline = { sha: 'abcdef0123456789', tests: { total: 100, passed: 97, failed: 2, skipped: 1 } };

function timedBaseline(files: Record<string, number>) {
  const byFile = Object.fromEntries(Object.entries(files).map(([file, ms]) => [inRepo(file), ms]));
  // totalMs is deliberately not the sum: records exist in which it counts one
  // shard of a sharded file once per shard, so a renderer that trusts it
  // reports a false change.
  return { ...plainBaseline, durations: { totalMs: 9_999_999, byFile } };
}

describe('the CI run summary test durations', { tags: ['unit'] }, () => {
  it('SuiteDuration_WithTimedBaseline_ShowsTheSignedChangeInSummedFileTime', () => {
    const md = renderSummary(
      timedResults([['src/a.test.ts', 90_000], ['src/b.test.ts', 30_000]]), coverage,
      timedBaseline({ 'src/a.test.ts': 60_000, 'src/b.test.ts': 31_500 }), ROOT,
    );
    expect(md).toContain('| this run | 2m 0s | 2 |');
    expect(md).toContain('| vs `abcdef01` | +28.5s | ±0 |');
    expect(md).toContain('| `src/a.test.ts` | 1m 30s | +30.0s |');
    expect(md).toContain('| `src/b.test.ts` | 30.0s | −1.5s |');
  });

  it('SuiteDuration_WithoutBaseline_ShowsThisRunAndSaysThereIsNothingToCompare', () => {
    const md = renderSummary(timedResults([['src/a.test.ts', 2_000]]), coverage, undefined, ROOT);
    expect(md).toContain('| this run | 2.0s | 1 |');
    expect(md).toContain('No baseline to compare durations against');
    expect(md).toContain('| `src/a.test.ts` | 2.0s |\n');
  });

  it.each([
    ['PredatingDurations', plainBaseline],
    ['HoldingNoTimedFiles', timedBaseline({})],
  ])('SuiteDuration_WithBaseline%s_SaysSoRatherThanShowingAChangeFromZero', (_label, baseline) => {
    const md = renderSummary(timedResults([['src/a.test.ts', 2_000]]), coverage, baseline, ROOT);
    expect(md).toContain('| this run | 2.0s | 1 |');
    expect(md).toContain('The baseline records no test durations');
    expect(md).not.toContain('+2.0s');
  });

  it('SuiteDuration_WhenThisRunHasNoTimings_SaysUnavailableRatherThanZero', () => {
    const md = renderSummary(results, coverage, timedBaseline({ 'src/a.test.ts': 2_000 }), ROOT);
    expect(md).toContain('Test durations unavailable');
    expect(md).not.toContain('0.0s');
    expect(md).not.toContain('Slowest test files');
  });

  it('SuiteDuration_WhenTheFileSetsDiffer_SaysHowMuchTimeIsNotLikeForLike', () => {
    const md = renderSummary(
      timedResults([['src/kept.test.ts', 10_000], ['src/new.test.ts', 4_000]]), coverage,
      timedBaseline({ 'src/kept.test.ts': 10_000, 'src/gone1.test.ts': 2_000, 'src/gone2.test.ts': 1_000 }), ROOT,
    );
    expect(md).toContain('| vs `abcdef01` | +1.0s | −1 |');
    expect(md).toContain('Test files only in this run: 1 (4.0s). Only in the baseline: 2 (3.0s).');
    expect(md).toContain('| `src/new.test.ts` | 4.0s | not in baseline |');
  });

  it('SlowestFiles_WhenTimesTieAcrossTheCutOff_ListsTenInNameOrder', () => {
    const names = Array.from({ length: 12 }, (_, i) => `src/tie-${String(i).padStart(2, '0')}.test.ts`);
    const md = renderSummary(timedResults([...names].reverse().map((n) => [n, 5_000])), coverage, undefined, ROOT);
    expect(md).toContain('### Slowest test files (10 of 12)');
    const listed = [...md.matchAll(/^\| `(src\/tie-\d+\.test\.ts)`/gm)].map((m) => m[1]);
    expect(listed).toEqual(names.slice(0, 10));
  });

  it('Durations_AtUnitBoundaries_NeverRenderSixtySecondsOrAFalseZero', () => {
    const md = renderSummary(
      timedResults([['src/carry.test.ts', 119_700], ['src/minute.test.ts', 59_960], ['src/instant.test.ts', 20]]), coverage,
      timedBaseline({ 'src/carry.test.ts': 119_680, 'src/minute.test.ts': 59_960, 'src/instant.test.ts': 20 }), ROOT,
    );
    expect(md).toContain('| `src/carry.test.ts` | 2m 0s | ≈0s |');
    expect(md).toContain('| `src/minute.test.ts` | 1m 0s | ±0 |');
    expect(md).toContain('| `src/instant.test.ts` | under 0.1s | ±0 |');
  });
});

// A file run in four shards, beside one run whole. The known answers:
//
//   shard 1: FIXED, only(1), SECOND_IN_SHARD_1, SHARED    10s
//   shard 2: FIXED, only(2)                               20s
//   shard 3: FIXED, only(3), SHARED                       30s
//   shard 4: FIXED, only(4)                               45s
//
// 11 results, 7 distinct tests (FIXED in every shard, SHARED in two, five in one
// shard each), 105s = 1m 45s. The whole file adds 2 tests and 8s: 9 tests, 1m 53s.
const SHARDED = 'src/sharded.test.ts';
const WHOLE = 'src/whole.test.ts';
const DECLARED = [{ file: SHARDED, shards: 4 }];
const FIXED = 'Normaliser_OnTheDeclaredAxes_CanonicalisesEqual';
const SHARED = 'Corpus_SourceWhoseTitleAnotherShares_Reconstructs';
const SECOND_IN_SHARD_1 = 'Corpus_SecondSourceOnlyInShard1_Reconstructs';
const only = (shard: number): string => `Corpus_SourceOnlyInShard${shard}_Reconstructs`;
const SHARD_CASES = [[FIXED, only(1), SECOND_IN_SHARD_1, SHARED], [FIXED, only(2)], [FIXED, only(3), SHARED], [FIXED, only(4)]];
const SHARD_MS = [10_000, 20_000, 30_000, 45_000];
const WHOLE_CASES = ['Whole_WhenRun_Passes', 'Whole_WhenRunAgain_Passes'];
const SHARD_NUMBERS = [1, 2, 3, 4];

type Statuses = Record<string, string>;

function entry(file: string, cases: readonly string[], startTime: number, ms: number, statuses: Statuses = {}) {
  const assertionResults = cases.map((fullName) => ({ fullName, status: statuses[fullName] ?? 'passed' }));
  return { name: inRepo(file), status: assertionResults.some((a) => a.status === 'failed') ? 'failed' : 'passed', assertionResults, startTime, endTime: startTime + ms };
}

// One shard's entry as the merge reports it. `statuses` overrides a test's
// status in this shard alone.
const shardEntry = (shard: number, statuses: Statuses = {}) => entry(SHARDED, SHARD_CASES[shard - 1], 1_000 * shard, SHARD_MS[shard - 1], statuses);

// A merged report over the given entries, with the totals the test runner
// writes: every listed result counted, repeats included.
function mergedOf(entries: readonly ReturnType<typeof entry>[]) {
  const all = entries.flatMap((e) => e.assertionResults);
  const count = (status: string): number => all.filter((a) => a.status === status).length;
  return {
    numTotalTests: all.length, numPassedTests: count('passed'), numFailedTests: count('failed'),
    numPendingTests: count('skipped'), numTodoTests: count('todo'), testResults: [...entries],
  };
}

// The four shards plus the whole file. `perShard` gives a shard's status overrides.
function shardedRun(perShard: Record<number, Statuses> = {}, wholeStatuses: Statuses = {}) {
  return mergedOf([...SHARD_NUMBERS.map((shard) => shardEntry(shard, perShard[shard])), entry(WHOLE, WHOLE_CASES, 500, 8_000, wholeStatuses)]);
}

const withoutShard = (missing: number) =>
  mergedOf([...SHARD_NUMBERS.filter((shard) => shard !== missing).map((shard) => shardEntry(shard)), entry(WHOLE, WHOLE_CASES, 500, 8_000)]);

const summaryOf = (run: ReturnType<typeof mergedOf>, baseline?: Parameters<typeof renderSummary>[2], sharded = DECLARED): string =>
  renderSummary(run, coverage, baseline, ROOT, sharded);

describe('the CI run summary for a test file run in shards', { tags: ['unit'] }, () => {
  it('ShardedFile_WhenEveryShardReports_CountsEachDistinctTestOnce', () => {
    const md = summaryOf(shardedRun());
    expect(md).toContain('| 9 | 9 | 0 | 0 |');
    expect(md).toContain('`src/sharded.test.ts` ran in 4 shards: 11 results, 7 distinct tests.');
    expect(md).not.toContain('Shard results incomplete');
  });

  it.each(SHARD_NUMBERS)('ShardedFile_WhenATestOnlyShard%iRunsFails_NamesItUnderFailed', (shard) => {
    const md = summaryOf(shardedRun({ [shard]: { [only(shard)]: 'failed' } }));
    expect(md).toContain('### Failed');
    expect(md).toContain(`- \`${only(shard)}\` (${inRepo(SHARDED)})`);
    expect(md).toContain('| 9 | 8 | 1 | 0 |');
  });

  it.each(SHARD_NUMBERS)('ShardedFile_WhenATestEveryShardRunsFailsInShard%iOnly_ReportsItFailedOnceAndInHowManyShards', (shard) => {
    const md = summaryOf(shardedRun({ [shard]: { [FIXED]: 'failed' } }));
    expect(md).toContain(`- \`${FIXED}\` (${inRepo(SHARDED)}) - failed in 1 of the 4 shards that ran it`);
    expect(md).toContain('| 9 | 8 | 1 | 0 |');
  });

  it('ShardedFile_WhenATestFailsInBothShardsThatRanIt_SaysTwoOfTwo', () => {
    const md = summaryOf(shardedRun({ 1: { [SHARED]: 'failed' }, 3: { [SHARED]: 'failed' } }));
    expect(md).toContain(`- \`${SHARED}\` (${inRepo(SHARDED)}) - failed in 2 of the 2 shards that ran it`);
    expect(md).toContain('| 9 | 8 | 1 | 0 |');
  });

  it('ShardedFile_WhenATestIsSkippedInOneShardAndPassesInAnother_CountsItPassed', () => {
    const md = summaryOf(shardedRun({ 1: { [SHARED]: 'skipped' } }));
    expect(md).toContain('| 9 | 9 | 0 | 0 |');
  });

  it('ShardedFile_WhenATestIsSkippedInEveryShardThatRanIt_CountsItSkippedOnce', () => {
    const md = summaryOf(shardedRun({ 1: { [SHARED]: 'skipped' }, 3: { [SHARED]: 'skipped' } }));
    expect(md).toContain('| 9 | 8 | 0 | 1 |');
  });

  it('ShardedFile_WhenEveryShardReports_ShowsTheSumOfItsShardsAndCountsItInTheTotal', () => {
    const md = summaryOf(shardedRun());
    expect(md).toContain('| this run | 1m 53s | 2 |');
    expect(md).toContain('| `src/sharded.test.ts` | 1m 45s (sum of 4 shards) |');
    expect(md).not.toContain('Left out of the total');
  });

  it.each(SHARD_NUMBERS)('ShardedFile_WhenShard%iReportIsMissing_SaysThreeOfFourAndNeverShowsAWholeFile', (missing) => {
    const md = summaryOf(withoutShard(missing));
    expect(md).toContain('> **Shard results incomplete.** `src/sharded.test.ts` has results from 3 of its 4 shards.');
    expect(md).toContain(`| \`src/sharded.test.ts\` | ${['1m 35s', '1m 25s', '1m 15s', '1m 0s'][missing - 1]} (3 of 4 shards) |`);
    expect(md).not.toContain('sum of 4 shards');
    expect(md).not.toContain('ran in 4 shards');
    // The warning comes before the first figure a reader could take as whole.
    expect(md.indexOf('Shard results incomplete')).toBeLessThan(md.indexOf('| total |'));
  });

  it('ShardedFile_WhenTheMergedReportRepeatsOneShardFourTimes_SaysOneOfFourAndCountsItOnce', () => {
    // What a merge gives when the shards share one identity: the last shard's
    // result under every entry. Four entries are not four shards.
    const repeated = shardEntry(2);
    const md = summaryOf(mergedOf([repeated, repeated, entry(WHOLE, WHOLE_CASES, 500, 8_000), repeated, repeated]));
    expect(md).toContain('`src/sharded.test.ts` has results from 1 of its 4 shards.');
    expect(md).toContain('The merged report lists it 4 times, and 3 of those repeat another entry exactly.');
    // Shard 2's 2 tests and the whole file's 2, and a failure for each of the
    // three shards with no results of their own.
    expect(md).toContain('| 7 | 4 | 3 | 0 |');
    expect(md).toContain('- `src/sharded.test.ts`: 3 of its 4 shards have no results');
    expect(md).toContain('| `src/sharded.test.ts` | 20.0s (1 of 4 shards) |');
    expect(md).toContain('| this run | 28.0s | 2 |');
  });

  it('ShardedFile_WhenNoShardReports_SaysNoneOfFour', () => {
    const md = summaryOf(mergedOf([entry(WHOLE, WHOLE_CASES, 500, 8_000)]));
    expect(md).toContain('> **Shard results incomplete.** `src/sharded.test.ts` has results from none of its 4 shards.');
    // The whole file's 2 tests, and a failure for each of the four absent shards.
    expect(md).toContain('| 6 | 2 | 4 | 0 |');
  });

  it('ShardedFile_WhenMoreShardsReportThanAreDeclared_SaysTheCountsDisagree', () => {
    const md = summaryOf(shardedRun(), undefined, [{ file: SHARDED, shards: 3 }]);
    expect(md).toContain('> **Shard results incomplete.** `src/sharded.test.ts` has results from 4 shards, where 3 are declared.');
  });

  it('ShardedFile_WhenListedTwiceWithNoDeclaration_IsStillFoldedAndCountedOnce', () => {
    const md = summaryOf(mergedOf([shardEntry(2), shardEntry(4)]), undefined, []);
    expect(md).toContain('| 3 | 3 | 0 | 0 |');
    expect(md).toContain('`src/sharded.test.ts` ran in 2 shards: 4 results, 3 distinct tests.');
    expect(md).toContain('| `src/sharded.test.ts` | 1m 5s (sum of 2 shards) |');
  });

  it('UnshardedFile_BesideAShardedOne_KeepsItsOwnCountTimeAndFailure', () => {
    const md = summaryOf(shardedRun({}, { [WHOLE_CASES[1]]: 'failed' }));
    expect(md).toContain(`- \`${WHOLE_CASES[1]}\` (${inRepo(WHOLE)})\n`);
    expect(md).toContain('| `src/whole.test.ts` | 8.0s |\n');
    expect(md).toContain('| 9 | 8 | 1 | 0 |');
    // The same file with no sharded file in the run renders the same row and list entry.
    const alone = summaryOf(mergedOf([entry(WHOLE, WHOLE_CASES, 500, 8_000, { [WHOLE_CASES[1]]: 'failed' })]), undefined, []);
    expect(alone).toContain(`- \`${WHOLE_CASES[1]}\` (${inRepo(WHOLE)})\n`);
    expect(alone).toContain('| `src/whole.test.ts` | 8.0s |\n');
  });

  it('CurrentBaseline_WithAShardedFile_RecordsDistinctTestsSummedTimeAndTheShardsPresent', () => {
    const b = currentBaseline(shardedRun({ 3: { [FIXED]: 'failed' } }), coverage, 'deadbeef', { sharded: DECLARED, root: ROOT });
    expect(b?.tests).toEqual({ total: 9, passed: 8, failed: 1, skipped: 0 });
    expect(Object.keys(b?.cases ?? {})).toHaveLength(9);
    expect(b?.cases?.[`${inRepo(SHARDED)}::${FIXED}`]).toBe('failed');
    expect(b?.durations).toEqual({ totalMs: 113_000, byFile: { [inRepo(SHARDED)]: 105_000, [inRepo(WHOLE)]: 8_000 } });
    expect(b?.shards).toEqual({ [inRepo(SHARDED)]: { present: 4, expected: 4 } });
  });

  it('CurrentBaseline_WhenAShardIsMissing_RecordsThreeOfFour', () => {
    const b = currentBaseline(withoutShard(4), coverage, 'deadbeef', { sharded: DECLARED, root: ROOT });
    expect(b?.shards).toEqual({ [inRepo(SHARDED)]: { present: 3, expected: 4 } });
  });

  it('Comparison_WhenTheBaselineRecordsEveryShard_ComparesTheFileLikeForLike', () => {
    // Baseline: the same run with shard 4 ten seconds quicker and only(4) absent.
    const before = mergedOf([shardEntry(1), shardEntry(2), shardEntry(3), entry(SHARDED, [FIXED], 4_000, 35_000), entry(WHOLE, WHOLE_CASES, 500, 8_000)]);
    const baseline = currentBaseline(before, coverage, 'abcdef0123456789', { sharded: DECLARED, root: ROOT });
    const md = summaryOf(shardedRun(), baseline);
    expect(md).toContain('| vs `abcdef01` | +1 | +1 | ±0 | ±0 |');
    expect(md).toContain('### Tests added (1) / removed (0)');
    expect(md).toContain(`- \`${only(4)}\``);
    expect(md).toContain('| vs `abcdef01` | +10.0s | ±0 |');
    expect(md).toContain('| `src/sharded.test.ts` | 1m 45s (sum of 4 shards) | +10.0s |');
    expect(md).not.toContain('not like for like');
  });

  it('Comparison_WhenTheBaselineHoldsOneShardOnly_LeavesTheFileOutRatherThanReportingFalseAdditions', () => {
    // A baseline written from a merged report that kept shard 2 alone, four times.
    const repeated = shardEntry(2);
    const baseline = currentBaseline(mergedOf([repeated, repeated, repeated, repeated, entry(WHOLE, WHOLE_CASES, 500, 8_000)]), coverage, 'abcdef0123456789', { root: ROOT });
    const md = summaryOf(shardedRun(), baseline);
    expect(md).not.toContain('### Tests added');
    expect(md).toContain('`src/sharded.test.ts` is not like for like with the baseline, which does not record all of its shards.');
    expect(md).toContain('| `src/sharded.test.ts` | 1m 45s (sum of 4 shards) | not comparable |');
    expect(md).toContain('| vs `abcdef01` | ±0 | ±0 |');
  });

  it('ShardDeclarations_FromTheRepositorysOwnFile_AreReadAsDeclared', () => {
    const declaredHere = readShardedTests('src/testing/sharded-tests.json');
    expect(declaredHere).toEqual(JSON.parse(fs.readFileSync('src/testing/sharded-tests.json', 'utf8')));
    expect(declaredHere?.length).toBeGreaterThan(0);
  });

  it.each([
    ['IsNotAList', '{"file":"src/a.test.ts","shards":4}'],
    ['HasAnEntryWithNoShardCount', '[{"file":"src/a.test.ts"}]'],
    ['HasAShardCountBelowOne', '[{"file":"src/a.test.ts","shards":0}]'],
    ['IsNotJson', '[{"file":'],
  ])('ShardDeclarations_WhenTheFile%s_AreUnreadableRatherThanEmpty', (_label, content) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sharded-tests-'));
    try {
      const file = path.join(dir, 'sharded-tests.json');
      fs.writeFileSync(file, content);
      expect(readShardedTests(file)).toBeUndefined();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('ShardDeclarations_WhenTheFileIsAbsent_AreUnreadableRatherThanEmpty', () => {
    expect(readShardedTests(path.join(os.tmpdir(), 'no-such-directory-for-sharded-tests', 'sharded-tests.json'))).toBeUndefined();
  });

  it('Summary_WhenShardDeclarationsAreUnreadable_SaysAnAbsentShardCannotBeDetectedAndStillFolds', () => {
    const md = renderSummary(shardedRun(), coverage, undefined, ROOT, 'unreadable');
    expect(md).toContain('> **Shard declarations unreadable**');
    expect(md).toContain('| 9 | 9 | 0 | 0 |');
  });

  it('Comparison_WhenThisRunIsMissingAShard_DoesNotListThatShardsTestsAsRemoved', () => {
    const baseline = currentBaseline(shardedRun(), coverage, 'abcdef0123456789', { sharded: DECLARED, root: ROOT });
    const md = summaryOf(withoutShard(4), baseline);
    expect(md).not.toContain('### Tests added');
    expect(md).not.toContain(only(4));
    expect(md).toContain('`src/sharded.test.ts` is not like for like with the baseline: this run is missing shards.');
    expect(md).toContain('(3 of 4 shards) | not comparable |');
  });
});

// Reports captured from a real merge, not written by hand: a miniature of the
// CI fan-out, run on 2026-12-24 with the test runner this repository pins and
// the workflow's own reporters and merge command. One file ran as four
// labelled shards and one file ran whole:
//
//   src/mini-sharded.test.ts   every shard: Fixed_One_Holds, Fixed_Two_Holds
//                              shard i:     Source_s<k>_Reconstructs, k % 4 = i - 1
//                              (8 sources, so 2 per shard: 16 results, 10 distinct)
//   src/mini-whole.test.ts     3 tests
//
// Each capture plants one fault, named by the file and stated in its `about`
// with the answer known before the merge ran. `mergedResults` is the json
// reporter's file and `shardLabels` the label reporter's, as written, with two
// changes: the directory the miniature ran in reads `/runner/repo`, and a
// failure message keeps its first line only.
const CAPTURED_SHARDED = 'src/mini-sharded.test.ts';
const CAPTURED_WHOLE = 'src/mini-whole.test.ts';
const CAPTURED_DECLARED = [{ file: CAPTURED_SHARDED, shards: 4 }];

interface Capture {
  shardLabels: NonNullable<Parameters<typeof renderSummary>[5]>;
  mergedResults: NonNullable<Parameters<typeof renderSummary>[0]>;
}

function capture(name: string): Capture {
  const file = path.join('src', 'ci', 'ci-summary-fixtures', `${name}.json`);
  const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (typeof parsed !== 'object' || parsed === null || !('shardLabels' in parsed) || !('mergedResults' in parsed)) throw new Error(`${file} is not a capture`);
  const { shardLabels, mergedResults } = parsed;
  if (!Array.isArray(shardLabels) || typeof mergedResults !== 'object' || mergedResults === null || !('testResults' in mergedResults)) throw new Error(`${file} is not a capture`);
  return { shardLabels: shardLabels as Capture['shardLabels'], mergedResults: mergedResults as Capture['mergedResults'] };
}

// The summary of a capture. `labels: false` renders it as a merge that wrote no
// shard labels would leave it.
function capturedSummary(name: string, options: { labels?: boolean; baseline?: Parameters<typeof renderSummary>[2] } = {}): string {
  const { shardLabels, mergedResults } = capture(name);
  return renderSummary(mergedResults, coverage, options.baseline, ROOT, CAPTURED_DECLARED, options.labels === false ? undefined : shardLabels);
}

const headline = (md: string): string | undefined => md.split('\n').find((line) => /^\| \d+ \| \d+ \| \d+ \| \d+ \|$/.test(line));
// Whatever stands above the first figure of the summary.
const aboveTheFigures = (md: string): string => md.slice(0, md.indexOf('| total |'));
const failedSection = (md: string): string => md.slice(md.indexOf('### Failed'), md.indexOf('## Test duration'));

// Lines that present the sharded file as complete. None may appear when a
// shard did not run its tests or sent no report.
function expectNothingReadsAsWhole(md: string): void {
  expect(md).not.toContain('ran in 4 shards');
  expect(md).not.toContain('sum of 4 shards');
  expect(md).toContain('> **Shard results incomplete.**');
  expect(md.indexOf('> **Shard results incomplete.**')).toBeLessThan(md.indexOf('| total |'));
}

describe('the CI run summary over reports captured from a real merge', { tags: ['unit'] }, () => {
  it('CapturedRun_WhenEveryShardPasses_ReadsAsItDidBeforeShardsWereNamed', () => {
    // Known answer: 10 distinct tests in the sharded file and 3 in the whole one.
    const md = capturedSummary('healthy');
    expect(headline(md)).toBe('| 13 | 13 | 0 | 0 |');
    expect(md).toContain('`src/mini-sharded.test.ts` ran in 4 shards: 16 results, 10 distinct tests.');
    expect(md).toContain('| `src/mini-sharded.test.ts` | under 0.1s (sum of 4 shards) |');
    expect(md).not.toContain('Shard results incomplete');
    expect(md).not.toContain('### Failed');
    expect(md).not.toContain('not a failed test');
    // With every shard healthy, naming the shards changes nothing on the page.
    expect(md).toBe(capturedSummary('healthy', { labels: false }).replace(/\n_Shard labels unavailable[^\n]*\n/, ''));
  });

  it('CapturedRun_WhenOneShardErrorsWhileLoading_NamesThatShardAboveTheFirstFigureAndCountsAFailure', () => {
    // Known answer: shard 2 ran nothing and its job exited 1. Shards 1, 3, and 4
    // ran 8 distinct tests; with the whole file's 3 that is 11 passed.
    const md = capturedSummary('load-one');
    expectNothingReadsAsWhole(md);
    expect(aboveTheFigures(md)).toContain('`src/mini-sharded.test.ts` has results from 3 of its 4 shards.');
    expect(aboveTheFigures(md)).toContain('Shard 2 failed without running any of its tests (`archive source s9 could not be resolved`).');
    expect(headline(md)).toBe('| 12 | 11 | 1 | 0 |');
    expect(failedSection(md)).toContain('- `src/mini-sharded.test.ts` shard 2 of 4 did not run its tests: `archive source s9 could not be resolved`');
    expect(md).toContain('| `src/mini-sharded.test.ts` | under 0.1s (3 of 4 shards) |');
  });

  it('CapturedRun_WhenEveryShardErrorsWhileLoading_NamesAllFourAndNeverSaysOneShardRan', () => {
    // Known answer: no test of the sharded file ran; the whole file's 3 passed.
    // The four entries are identical in the merged report, which once read as
    // one shard listed four times.
    const md = capturedSummary('load-all');
    expectNothingReadsAsWhole(md);
    expect(aboveTheFigures(md)).toContain('`src/mini-sharded.test.ts` has results from none of its 4 shards.');
    for (const shard of [1, 2, 3, 4]) {
      expect(aboveTheFigures(md)).toContain(`Shard ${shard} failed without running any of its tests`);
      expect(failedSection(md)).toContain(`- \`src/mini-sharded.test.ts\` shard ${shard} of 4 did not run its tests`);
    }
    expect(md).not.toContain('repeat another entry');
    expect(md).not.toContain('1 of its 4 shards');
    expect(headline(md)).toBe('| 7 | 3 | 4 | 0 |');
  });

  it('CapturedRun_WhenAShardFailsInBeforeAll_NamesThatShardAndCountsAFailureThoughItsTestsOnlyShowSkipped', () => {
    // Known answer: shard 3 ran none of its 4 tests. The runner lists them as
    // skipped, fails the file entry, and gives no message. The two only shard 3
    // runs stay skipped; the two fixed ones passed elsewhere. 8 + 3 passed.
    const md = capturedSummary('beforeall-one');
    expectNothingReadsAsWhole(md);
    expect(aboveTheFigures(md)).toContain('Shard 3 failed without running any of its tests (the merged report gives no error message: see the job log).');
    expect(headline(md)).toBe('| 14 | 11 | 1 | 2 |');
    expect(failedSection(md)).toContain('- `src/mini-sharded.test.ts` shard 3 of 4 did not run its tests');
    // A test skipped only because its shard never started is not a mixed result.
    expect(md).not.toContain('skipped in some shards');
  });

  it('CapturedRun_WhenAShardIsKilledBeforeItWritesAReport_NamesTheShardWithNoReportAndCountsAFailure', () => {
    // Known answer: shard 4's runner was killed while the file loaded, so three
    // reports reached the merge. 8 distinct tests + 3.
    const md = capturedSummary('killed-one');
    expectNothingReadsAsWhole(md);
    expect(aboveTheFigures(md)).toContain('`src/mini-sharded.test.ts` has results from 3 of its 4 shards.');
    expect(aboveTheFigures(md)).toContain('There is no report from shard 4.');
    expect(headline(md)).toBe('| 12 | 11 | 1 | 0 |');
    expect(failedSection(md)).toContain('- `src/mini-sharded.test.ts` shard 4 of 4 sent no report');
  });

  it('CapturedRun_WhenOneShardErrorsWhileLoadingAndAnotherSendsNoReport_SaysWhichIsWhich', () => {
    // Known answer: shard 2 threw at load, shard 4 was killed. Shards 1 and 3
    // ran 6 distinct tests. This capture holds no file run whole (its `about`
    // says why), so those 6 and the two failures are the whole headline.
    const md = capturedSummary('load-and-killed');
    expectNothingReadsAsWhole(md);
    expect(aboveTheFigures(md)).toContain('`src/mini-sharded.test.ts` has results from 2 of its 4 shards.');
    expect(aboveTheFigures(md)).toContain('Shard 2 failed without running any of its tests');
    expect(aboveTheFigures(md)).toContain('There is no report from shard 4.');
    expect(headline(md)).toBe('| 8 | 6 | 2 | 0 |');
  });

  it('CapturedRun_WhenAShardFailsInAfterAll_CountsAFailureAndNamesTheShardThoughEveryTestPassed', () => {
    // Known answer: all 16 results passed, and shard 3's job exited 1 on its
    // teardown. Every shard ran its tests, so the file is whole.
    const md = capturedSummary('afterall-one');
    expect(headline(md)).toBe('| 14 | 13 | 1 | 0 |');
    expect(md).toContain('`src/mini-sharded.test.ts` ran in 4 shards: 16 results, 10 distinct tests.');
    expect(failedSection(md)).toContain('- `src/mini-sharded.test.ts` shard 3 of 4 failed outside its tests');
  });

  it('CapturedRun_WhenATestFailsInOneShard_SaysWhichShard', () => {
    // Known answer: one extra test, in shard 3 alone, fails. 11 distinct + 3.
    const md = capturedSummary('test-one');
    expect(headline(md)).toBe('| 14 | 13 | 1 | 0 |');
    expect(failedSection(md)).toContain('- `mini oracle Planted_InShard3_Fails` (/runner/repo/src/mini-sharded.test.ts) - ran in shard 3 only');
  });

  it('CapturedRun_WhenATestIsSkippedInOneShardAndPassesInTheOthers_CountsItPassedAndSaysWhereItWasSkipped', () => {
    // Known answer: Fixed_Two_Holds is skipped in shard 1 and passes in 2 to 4.
    const md = capturedSummary('skip-one');
    expect(headline(md)).toBe('| 13 | 13 | 0 | 0 |');
    expect(md).toContain('1 test of `src/mini-sharded.test.ts` was skipped in some shards and run in others, and is counted by the shards that ran it: `mini oracle Fixed_Two_Holds` (skipped in shard 1).');
  });

  it('CapturedRun_WhenTwoTestsOfOneNameFailInAShard_CountsBothFailures', () => {
    // Known answer: shard 2 has two tests named Duplicate_Name_Fails, and both
    // fail. 10 + 2 distinct tests in the sharded file, + 3.
    const md = capturedSummary('dupfail-one');
    expect(headline(md)).toBe('| 15 | 13 | 2 | 0 |');
    expect(failedSection(md).split('`mini oracle Duplicate_Name_Fails`')).toHaveLength(3);
    expect(md).toContain('`src/mini-sharded.test.ts` ran in 4 shards: 18 results, 12 distinct tests.');
  });

  it('CapturedRun_WhenAFileRunWholeErrorsWhileLoading_NamesItAboveTheFirstFigureAndCountsAFailure', () => {
    // Known answer: the whole file ran nothing and its job exited 1; the
    // sharded file's 10 tests passed.
    const md = capturedSummary('whole-load');
    expect(aboveTheFigures(md)).toContain('> **Test file did not run its tests.** `src/mini-whole.test.ts` failed without running any of its tests (`the whole file could not load`).');
    expect(headline(md)).toBe('| 11 | 10 | 1 | 0 |');
    expect(failedSection(md)).toContain('- `src/mini-whole.test.ts` did not run its tests: `the whole file could not load`');
    expect(md).toContain('`src/mini-sharded.test.ts` ran in 4 shards: 16 results, 10 distinct tests.');
  });

  it('CapturedRun_WhenAFailureIsCountedThatIsNotATest_SaysSoUnderTheHeadline', () => {
    expect(capturedSummary('load-one')).toContain('_Failed and total each include 1 that is not a failed test:');
    expect(capturedSummary('load-all')).toContain('_Failed and total each include 4 that are not failed tests:');
  });

  it('CapturedRun_WhenTheMergeWroteNoShardLabels_StillCountsTheFailureAndSaysTheShardCannotBeNamed', () => {
    const md = capturedSummary('load-one', { labels: false });
    expectNothingReadsAsWhole(md);
    expect(aboveTheFigures(md)).toContain('A shard failed without running any of its tests (`archive source s9 could not be resolved`); it cannot be named, because the shard labels are unavailable.');
    expect(headline(md)).toBe('| 12 | 11 | 1 | 0 |');
    expect(md).not.toContain('Shard 2');
  });

  it('CapturedRun_WhenEveryShardErrorsAndThereAreNoLabels_SaysAtLeastOneRatherThanClaimingAShardRan', () => {
    // Without labels the four identical entries cannot be told apart from one
    // entry listed four times, so one failure is certain and three shards are
    // unaccounted for: 1 + 3 failures, and the whole file's 3 tests.
    const md = capturedSummary('load-all', { labels: false });
    expectNothingReadsAsWhole(md);
    expect(aboveTheFigures(md)).toContain('has results from none of its 4 shards.');
    expect(headline(md)).toBe('| 7 | 3 | 4 | 0 |');
  });

  it.each([
    ['ListAnEntryFewer', (labels: Capture['shardLabels']) => labels.slice(1)],
    ['NameADifferentFile', (labels: Capture['shardLabels']) => labels.map((l, i) => i === 0 ? { ...l, name: '/runner/repo/src/other.test.ts' } : l)],
    ['CountDifferentTests', (labels: Capture['shardLabels']) => labels.map((l, i) => i === 0 ? { ...l, tests: l.tests + 1 } : l)],
  ])('CapturedRun_WhenTheShardLabels%s_TreatsThemAsUnavailableRatherThanNamingTheWrongShard', (_label, spoil) => {
    const { shardLabels, mergedResults } = capture('load-one');
    const md = renderSummary(mergedResults, coverage, undefined, ROOT, CAPTURED_DECLARED, spoil(shardLabels));
    expect(md).toContain('it cannot be named, because the shard labels are unavailable.');
    expect(md).not.toContain('Shard 2');
    expect(headline(md)).toBe('| 12 | 11 | 1 | 0 |');
  });

  it('CapturedRun_WhenAShardDidNotRun_IsNotComparedWithABaselineThatHasEveryShard', () => {
    const healthy = capture('healthy');
    const baseline = currentBaseline(healthy.mergedResults, coverage, 'abcdef0123456789', { sharded: CAPTURED_DECLARED, root: ROOT, labels: healthy.shardLabels });
    const md = capturedSummary('load-one', { baseline });
    // Left to a plain comparison, shard 2's own tests would be listed as removed.
    expect(md).not.toContain('### Tests added');
    expect(md).not.toContain('Source_s1_Reconstructs');
    expect(md).toContain('`src/mini-sharded.test.ts` is not like for like with the baseline: this run is missing shards.');
    expect(md).toContain('(3 of 4 shards) | not comparable |');
  });

  it('CurrentBaseline_WhenAShardDidNotRunItsTests_RecordsThreeOfFourShardsAndTheFailure', () => {
    const { shardLabels, mergedResults } = capture('load-one');
    const b = currentBaseline(mergedResults, coverage, 'deadbeef', { sharded: CAPTURED_DECLARED, root: ROOT, labels: shardLabels });
    expect(b?.shards).toEqual({ [`${ROOT}/${CAPTURED_SHARDED}`]: { present: 3, expected: 4 } });
    expect(b?.tests).toEqual({ total: 12, passed: 11, failed: 1, skipped: 0 });
  });

  it('CurrentBaseline_WhenEveryShardPasses_RecordsTheSameFiguresWithOrWithoutLabels', () => {
    const { shardLabels, mergedResults } = capture('healthy');
    const context = { sharded: CAPTURED_DECLARED, root: ROOT, recordedAt: '2026-12-24T00:00:00.000Z' };
    const withLabels = currentBaseline(mergedResults, coverage, 'deadbeef', { ...context, labels: shardLabels });
    expect(withLabels).toEqual(currentBaseline(mergedResults, coverage, 'deadbeef', context));
    expect(withLabels?.tests).toEqual({ total: 13, passed: 13, failed: 0, skipped: 0 });
    expect(withLabels?.shards).toEqual({ [`${ROOT}/${CAPTURED_SHARDED}`]: { present: 4, expected: 4 } });
    expect(Object.keys(withLabels?.durations?.byFile ?? {})).toEqual([`${ROOT}/${CAPTURED_SHARDED}`, `${ROOT}/${CAPTURED_WHOLE}`]);
  });
});

type Pair = [covered: number, total: number];
interface DirPairs { lines: Pair; statements: Pair; functions: Pair; branches: Pair }

// The same pair for every metric unless overridden.
const pairs = (all: Pair, overrides: Partial<DirPairs> = {}): DirPairs => ({ lines: all, statements: all, functions: all, branches: all, ...overrides });

// One covered file per directory, carrying that directory's exact counts.
function coverageOf(dirs: Record<string, DirPairs>) {
  const metric = ([covered, total]: Pair) => ({ pct: 0, covered, total });
  return {
    ...coverage,
    ...Object.fromEntries(Object.entries(dirs).map(([dir, p]) => [inRepo(`${dir}/file.ts`), {
      lines: metric(p.lines), statements: metric(p.statements), functions: metric(p.functions), branches: metric(p.branches),
    }])),
  };
}

const movers = (current: Record<string, DirPairs>, previous: Record<string, DirPairs>): string =>
  renderSummary(results, coverageOf(current), { ...plainBaseline, coverageByDir: previous }, ROOT);

const rowFor = (md: string, dir: string): string | undefined => md.split('\n').find((line) => line.startsWith(`| \`${dir}\``));

describe('the CI run summary coverage movers', { tags: ['unit'] }, () => {
  it('CoverageMovers_WhenDirectoriesMoveOppositeWays_SplitTheTotalsMoveExactly', () => {
    // Total 100/200 (50%) -> 105/200 (52.5%): +5 from src/up, -2.5 from src/down.
    // Averaging the directories' own percentages would say +10 and -5.
    const md = movers(
      { 'src/down': pairs([45, 100]), 'src/up': pairs([60, 100]) },
      { 'src/down': pairs([50, 100]), 'src/up': pairs([50, 100]) },
    );
    expect(rowFor(md, 'src/up')).toContain('▲ +5pp<br>50/100 → 60/100');
    expect(rowFor(md, 'src/down')).toContain('▼ −2.5pp<br>50/100 → 45/100');
    expect(md.indexOf('`src/up`')).toBeLessThan(md.indexOf('`src/down`'));
  });

  it('CoverageMovers_WhenADirectoryGrowsAtTheSamePercentage_CreditsItWithTheTotalsMove', () => {
    // src/big stays at 90% while doubling; the total goes 100/200 -> 190/300.
    const md = movers(
      { 'src/big': pairs([180, 200]), 'src/still': pairs([10, 100]) },
      { 'src/big': pairs([90, 100]), 'src/still': pairs([10, 100]) },
    );
    expect(rowFor(md, 'src/big')).toContain('▲ +13.33pp<br>90/100 → 180/200');
    expect(rowFor(md, 'src/still')).toBeUndefined();
  });

  it('CoverageMovers_WhenDirectoriesAppearAndDisappear_LabelsThemAndCountsTheirEffect', () => {
    // Total 100/200 -> 80/200: src/new brings 30/100, src/gone takes 50/100.
    const md = movers(
      { 'src/kept': pairs([50, 100]), 'src/new': pairs([30, 100]) },
      { 'src/kept': pairs([50, 100]), 'src/gone': pairs([50, 100]) },
    );
    expect(rowFor(md, 'src/new')).toContain('(not in baseline) | ▼ −10pp<br>none → 30/100');
    // At exactly the old average, its removal moves nothing by itself.
    expect(rowFor(md, 'src/gone')).toContain('(only in baseline) | ≈0pp<br>50/100 → none');
  });

  it('CoverageMovers_WithZeroTotals_ShowNoRateRatherThanZeroOrNaN', () => {
    const md = movers(
      { 'src/a': pairs([6, 10], { functions: [1, 2], branches: [0, 0] }) },
      { 'src/a': pairs([5, 10], { functions: [0, 0], branches: [0, 0] }) },
    );
    expect(rowFor(md, 'src/a')).toBe('| `src/a` | ▲ +10pp<br>5/10 → 6/10 | ▲ +10pp<br>5/10 → 6/10 | no rate<br>none → 1/2 | — |');
    expect(md).not.toContain('NaN');
    expect(md).not.toContain('Infinity');
  });

  it('CoverageMovers_WhenNoCountsChanged_SaysSo', () => {
    const md = movers({ 'src/a': pairs([5, 10]) }, { 'src/a': pairs([5, 10]) });
    expect(md).toContain('No directory\'s coverage counts changed');
  });

  it('CoverageMovers_WithoutBaseline_SaysThereIsNothingToCompare', () => {
    const md = renderSummary(results, coverageOf({ 'src/a': pairs([5, 10]) }), undefined, ROOT);
    expect(md).toContain('No baseline to compare per-directory coverage against');
  });

  it('CoverageMovers_WithBaselinePredatingDirectoryCounts_SaysSo', () => {
    const md = renderSummary(results, coverageOf({ 'src/a': pairs([5, 10]) }), plainBaseline, ROOT);
    expect(md).toContain('The baseline records no per-directory coverage');
  });

  it('CoverageMovers_WhenThisRunHasNoPerFileCoverage_SaysSoRatherThanReportingEveryDirectoryGone', () => {
    const md = renderSummary(results, coverage, { ...plainBaseline, coverageByDir: { 'src/a': pairs([5, 10]) } }, ROOT);
    expect(md).toContain('This run\'s report has no per-directory coverage');
    expect(md).not.toContain('only in baseline');
  });
});
