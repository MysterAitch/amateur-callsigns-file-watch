import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { renderInline, renderMarkdown, scanEffort } from './render-markdown.ts';
import { renderInChild, timeInChild } from './render-markdown.child-process.ts';
import {
  ADDRESS_TIMING_SHAPES,
  DISCLOSURE_TIMING_SHAPES,
  LINK_TIMING_SHAPES,
  MALFORMED_DISCLOSURE,
  OUTSIDE_THE_DISCLOSURE_SET,
  READS_PER_CHARACTER_AT_MOST,
  TIMING_ATTEMPTS,
  TIMING_BUDGET,
  TIMING_FROM,
  TIMING_GROWTH,
  TIMING_READINGS,
  TIMING_WINDOW_MS,
  type TimingShape,
} from './render-markdown.safety-corpus.ts';
import { assertNonEmpty } from '../testing/non-vacuity.ts';

// How much work the markdown renderer does on text written to make it slow.
// The renderer runs in the build over archived third-party text, and the
// build sets no time limit of its own, so one line that takes minutes stops
// publishing. Two measures, whose figures and reasons are beside
// READS_PER_CHARACTER_AT_MOST in the corpus: the characters the link scans
// read, counted, which is the same on every machine; and the growth in time
// between two sizes of the same shape, for the work that cannot be counted.
// Every timed render happens in a child process that is killed if it does not
// return.
// Test names follow Subject_Scenario_Outcome.

const render = (shape: TimingShape, markdown: string): string => (shape.entry === 'renderInline' ? renderInline(markdown) : renderMarkdown(markdown));

function expectProportionateGrowth(shape: TimingShape): void {
  const small = shape.build(shape.repeats * TIMING_FROM);
  const large = shape.build(shape.repeats * TIMING_FROM * TIMING_GROWTH);
  const taken: string[] = [];
  for (let attempt = 0; attempt < TIMING_ATTEMPTS; attempt += 1) {
    const timings = timeInChild([{ entry: shape.entry, small, large }], TIMING_WINDOW_MS, TIMING_READINGS);
    // A render that had to be killed will not return on a second asking.
    expect(timings, `${shape.name}: rendering ${small.length} then ${large.length} characters did not return and was killed`).not.toBeNull();
    const [timing] = timings ?? [];
    if (timing.largeMs / timing.smallMs <= TIMING_BUDGET) return;
    taken.push(`${timing.smallMs.toFixed(2)} ms then ${timing.largeMs.toFixed(2)} ms (${(timing.largeMs / timing.smallMs).toFixed(1)} times)`);
  }
  expect.fail(
    `${shape.name}: ${small.length} then ${large.length} characters took ${taken.join('; ')}. `
    + `${TIMING_GROWTH} times the input may take at most ${TIMING_BUDGET} times as long, and every one of ${TIMING_ATTEMPTS} attempts took more`,
  );
}

function expectAFewReadsOfEachCharacter(shape: TimingShape): void {
  for (const repeats of [shape.repeats, shape.repeats * TIMING_GROWTH]) {
    const markdown = shape.build(repeats);
    const before = scanEffort.charactersRead;
    render(shape, markdown);
    const perCharacter = (scanEffort.charactersRead - before) / markdown.length;
    const said = `${shape.name}: the link scans read ${perCharacter.toFixed(2)} characters for each of the ${markdown.length} given`;
    expect(perCharacter, said).toBeLessThanOrEqual(READS_PER_CHARACTER_AT_MOST);
    // Both scans read the whole text at least once between them. Less means
    // the count is no longer being kept, and the bound above proves nothing.
    expect(perCharacter, `${said}; the scans are not being counted`).toBeGreaterThanOrEqual(1);
  }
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

const entryName = (shape: TimingShape): string => (shape.entry === 'renderInline' ? 'RenderInline' : 'RenderMarkdown');

describe('markdown renderer - work done on markdown links begun and not finished', { tags: ['unit'] }, () => {
  for (const shape of assertNonEmpty(LINK_TIMING_SHAPES, 'link timing shapes')) {
    it(`${entryName(shape)}_Given${pascal(shape.name)}AtTwoSizes_ReadsEachCharacterAFewTimesAtMost`, () => {
      expectAFewReadsOfEachCharacter(shape);
    });

    it(`${entryName(shape)}_Given${pascal(shape.name)}AtTwoSizes_TakesTimeInProportionToItsLength`, () => {
      expectProportionateGrowth(shape);
    });
  }
});

describe('markdown renderer - work done on bare addresses that cannot end', { tags: ['unit'] }, () => {
  for (const shape of assertNonEmpty(ADDRESS_TIMING_SHAPES, 'address timing shapes')) {
    it(`${entryName(shape)}_Given${pascal(shape.name)}AtTwoSizes_ReadsEachCharacterAFewTimesAtMost`, () => {
      expectAFewReadsOfEachCharacter(shape);
    });

    it(`${entryName(shape)}_Given${pascal(shape.name)}AtTwoSizes_TakesTimeInProportionToItsLength`, () => {
      expectProportionateGrowth(shape);
    });
  }
});

// A shape name as the scenario part of a test name.
function pascal(name: string): string {
  return name.replace(/[^A-Za-z0-9]+(.)?/g, (_, next: string | undefined) => (next ?? '').toUpperCase()).replace(/^./, first => first.toUpperCase());
}
