import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { renderInline } from './render-markdown.ts';
import { renderInChild, timeInChild } from './render-markdown.child-process.ts';
import {
  ADDRESS_TIMING_SHAPES,
  DISCLOSURE_TIMING_SHAPES,
  LINK_TIMING_SHAPES,
  MALFORMED_DISCLOSURE,
  OUTSIDE_THE_DISCLOSURE_SET,
  TIMING_BUDGET,
  TIMING_FLOOR_MS,
  TIMING_GROWTH,
  type TimingShape,
} from './render-markdown.safety-corpus.ts';
import { assertNonEmpty } from '../testing/non-vacuity.ts';

// How long the markdown renderer takes on text written to make it slow. The
// renderer runs in the build over archived third-party text, and the build
// sets no time limit of its own, so one line that takes minutes stops
// publishing. The measure is the growth between two sizes of the same shape
// (the figures and their reasons are beside TIMING_GROWTH in the corpus), which
// a slow machine does not change; every render here happens in a child process
// that is killed if it does not return.
// Test names follow Subject_Scenario_Outcome.

function expectProportionateGrowth(shape: TimingShape): void {
  const small = shape.build(shape.repeats);
  const large = shape.build(shape.repeats * TIMING_GROWTH);
  const timings = timeInChild([{ entry: shape.entry, small, large }]);
  expect(timings, `${shape.name}: rendering ${small.length} then ${large.length} characters did not return and was killed`).not.toBeNull();
  const [timing] = timings ?? [];
  const ratio = Math.max(timing.largeMs, TIMING_FLOOR_MS) / Math.max(timing.smallMs, TIMING_FLOOR_MS);
  expect(
    ratio,
    `${shape.name}: ${small.length} characters took ${timing.smallMs.toFixed(1)} ms and ${large.length} took ${timing.largeMs.toFixed(1)} ms; `
    + `${TIMING_GROWTH} times the input may take at most ${TIMING_BUDGET} times as long`,
  ).toBeLessThanOrEqual(TIMING_BUDGET);
}

// The disclosures the value catalogue report holds today, as written.
function trackedDisclosures(): string[] {
  const report = readFileSync(fileURLToPath(new URL('../../reports/value-catalogue.md', import.meta.url)), 'utf8');
  return report.match(/<details><summary>Per-publication counts<\/summary>[^|\n]*?<\/details>/g) ?? [];
}

describe('markdown renderer - time taken on a sparkline disclosure', { tags: ['unit'] }, () => {
  for (const shape of assertNonEmpty(DISCLOSURE_TIMING_SHAPES, 'disclosure timing shapes')) {
    it(`RenderInline_Given${pascal(shape.name)}AtTwoSizes_TakesTimeInProportionToItsLength`, () => {
      expectProportionateGrowth(shape);
    });
  }

  it('RenderInline_GivenAShortDisclosureWithACharacterOutsideTheAllowedSet_ReturnsItAsEscapedText', () => {
    const outputs = renderInChild([{ entry: 'renderInline', markdown: MALFORMED_DISCLOSURE.markdown }]);
    expect(outputs, 'the render did not return and was killed').not.toBeNull();
    expect(outputs).toEqual([MALFORMED_DISCLOSURE.html]);
  });

  it('RenderInline_GivenEachDisclosureInTheTrackedValueCatalogue_RendersItAsTheLiveDisclosureItWasWrittenAs', () => {
    for (const disclosure of assertNonEmpty(trackedDisclosures(), 'disclosures in the tracked value catalogue')) {
      expect(renderInline(disclosure)).toBe(disclosure);
    }
  });

  it('RenderInline_GivenEachTrackedDisclosureWithOneCharacterChanged_ReturnsAndLeavesItAsEscapedText', () => {
    // The middle character of each real disclosure is swapped for one its body
    // may not hold. Only the line breaks, which are allowed through on their
    // own account, stay live.
    const broken = assertNonEmpty(trackedDisclosures(), 'disclosures in the tracked value catalogue').map((disclosure) => {
      const middle = Math.floor(disclosure.length / 2);
      return `${disclosure.slice(0, middle)}${OUTSIDE_THE_DISCLOSURE_SET}${disclosure.slice(middle + 1)}`;
    });
    const outputs = renderInChild(broken.map(markdown => ({ entry: 'renderInline' as const, markdown })));
    expect(outputs, 'the render did not return and was killed').not.toBeNull();
    expect(outputs).toEqual(broken.map(markdown => markdown.replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('&lt;br&gt;', '<br>')));
  });
});

describe('markdown renderer - time taken on markdown links begun and not finished', { tags: ['unit'] }, () => {
  for (const shape of assertNonEmpty(LINK_TIMING_SHAPES, 'link timing shapes')) {
    it(`${shape.entry === 'renderInline' ? 'RenderInline' : 'RenderMarkdown'}_Given${pascal(shape.name)}AtTwoSizes_TakesTimeInProportionToItsLength`, () => {
      expectProportionateGrowth(shape);
    });
  }
});

describe('markdown renderer - time taken on bare addresses that cannot end', { tags: ['unit'] }, () => {
  for (const shape of assertNonEmpty(ADDRESS_TIMING_SHAPES, 'address timing shapes')) {
    it(`RenderInline_Given${pascal(shape.name)}AtTwoSizes_TakesTimeInProportionToItsLength`, () => {
      expectProportionateGrowth(shape);
    });
  }
});

// A shape name as the scenario part of a test name.
function pascal(name: string): string {
  return name.replace(/[^A-Za-z0-9]+(.)?/g, (_, next: string | undefined) => (next ?? '').toUpperCase()).replace(/^./, first => first.toUpperCase());
}
