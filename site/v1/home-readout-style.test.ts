import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';

// The home page's "at a glance" figures on the narrowest screens. One of them is
// a whole ISO date in large type. Firefox does not break it at its hyphens, so
// two columns of it made the page 28px wider than a 320px screen (Chromium and
// WebKit do break it, and did not overflow). jsdom does no layout, so this holds
// the stylesheet to the rule; the pull request measured it in three engines.
// Test names follow Subject_Scenario_Outcome.

const CSS = fs.readFileSync('site/v1/shell.css', 'utf8').replace(/\/\*[^]*?\*\//g, '');

describe('Home figures stylesheet', { tags: ['ui'] }, () => {
  it('HomeFigures_OnTheNarrowestScreens_TakeOneColumnAfterTheTwoColumnRule', () => {
    const two = CSS.lastIndexOf('.readout{grid-template-columns:1fr 1fr}');
    const one = /@media\s*\(max-width:22\.5rem\)\s*\{\s*\.readout\{grid-template-columns:1fr\}/.exec(CSS);
    expect(two).toBeGreaterThan(-1);
    // Later in the file, or the two-column rule would win where both apply.
    expect(one?.index ?? -1).toBeGreaterThan(two);
  });
});
