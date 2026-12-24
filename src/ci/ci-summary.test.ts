import { describe, it, expect } from 'vitest';
import { renderSummary, currentBaseline } from './ci-summary.ts';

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
  // totalMs is deliberately not the sum: a real record counts a sharded file
  // once per shard there, so a renderer that trusts it reports a false change.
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

  it('SuiteDuration_WhenAFileRanInShards_LeavesItOutOfTheTotalAndSaysItsTimeIsOneShards', () => {
    // The merged report's shape for a file split four ways: one shard's result
    // repeated four times, the other three shards' times lost. Neither 40s nor
    // 160s is the file's cost, and the baseline may hold a different shard.
    const shard = ['src/sharded.test.ts', 40_000] as const;
    const md = renderSummary(
      timedResults([shard, shard, ['src/whole.test.ts', 10_000], shard, shard]), coverage,
      timedBaseline({ 'src/sharded.test.ts': 70_000, 'src/whole.test.ts': 8_000 }), ROOT,
    );
    expect(md).toContain('| this run | 10.0s | 1 |');
    expect(md).toContain('| vs `abcdef01` | +2.0s | ±0 |');
    expect(md).toContain('Left out of the total: `src/sharded.test.ts` (4 shards)');
    expect(md).toContain('| `src/sharded.test.ts` | 40.0s (one of 4 shards) | not comparable |');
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
