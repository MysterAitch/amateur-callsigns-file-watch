/**
 * The least merged coverage a run may have, in percent, and how it is raised.
 *
 * `vitest.config.ts` fails the merged report below it, and
 * `src/ci/coverage-floor-check.ts` says when it is due to go up.
 */

export const METRICS = ['statements', 'branches', 'functions', 'lines'] as const;
export type Coverage = Record<(typeof METRICS)[number], number>;

// Never lowered without a written reason. It once stood at 28/26/23/28 while
// measured coverage tripled (issue #1004): a floor that far below reads as
// enforcement while permitting a fall of some 58 points.
export const COVERAGE_FLOOR: Coverage = {
  statements: 87,
  branches: 79,
  functions: 91,
  lines: 88,
};

// A metric is due a raise once it is measured MORE than this far above its
// floor, and goes to the measured value less RAISED_TO_WITHIN, rounded down.
export const SLACK_ALLOWED = 2;
export const RAISED_TO_WITHIN = 1;
