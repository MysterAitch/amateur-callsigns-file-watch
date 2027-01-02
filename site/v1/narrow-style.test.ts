import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';

// A 375px phone at 200% browser zoom lays a page out 188px wide, and every page
// was wider than that (issue #1133). jsdom does no layout, so these hold the
// stylesheet to the rules that were measured to fit; the pull request has the
// measurements. Test names follow Subject_Scenario_Outcome.

const CSS = fs.readFileSync('site/v1/shell.css', 'utf8').replace(/\/\*[^]*?\*\//g, '');

/** The rules inside every block for screens up to a width. */
function rulesUpTo(width: string): string {
  const opens = [...CSS.matchAll(/@media\s*\(max-width:\s*([\d.]+(?:px|rem))\)\s*\{/g)].filter(m => m[1] === width);
  return opens.map(m => {
    const from = m.index + m[0].length;
    let depth = 1;
    let at = from;
    while (depth > 0 && at < CSS.length) { if (CSS[at] === '{') depth += 1; if (CSS[at] === '}') depth -= 1; at += 1; }
    return CSS.slice(from, at - 1);
  }).join('\n');
}

// A link too small to be 24px each way needs its neighbours 24px off, centre to
// centre (WCAG 2.2, 2.5.8). Links on lines above one another are as far apart as
// their lines, and those lines were 20 to 23px. A browser measured the result.
describe('Links on lines above one another', { tags: ['ui'] }, () => {
  /** What a property is set to by the last rule with exactly this selector. */
  const setTo = (selector: string, property: string): number => {
    const rules = [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(m => m[1].trim() === selector).map(m => m[2]);
    const values = rules.flatMap(body => [...body.matchAll(new RegExp(`(?:^|;)\\s*${property}:([\\d.]+)px`, 'g'))].map(m => Number(m[1])));
    return values.at(-1) ?? 0;
  };

  it('CallsignsOnThisDay_WhenTheyRunOntoMoreLines_HaveLinesFarEnoughApartToTap', () => {
    expect(setTo('.otd-calendar .evt .dsc', 'line-height')).toBeGreaterThanOrEqual(24);
  });

  it('Breadcrumb_WhenItRunsOntoASecondLine_HasLinesFarEnoughApartToTap', () => {
    expect(setTo('.crumbs', 'line-height')).toBeGreaterThanOrEqual(24);
  });

  it('ListedSources_OnTheGlossaryAndTimeline_AreFarEnoughApartToTap', () => {
    expect(setTo('.gloss-sources li+li', 'margin-top')).toBeGreaterThanOrEqual(4);
    expect(setTo('.tl-sources .tl-assert', 'line-height')).toBeGreaterThanOrEqual(24);
  });

  it('FooterLines_WhenALinkInOneWraps_LeaveRoomBeforeTheLinkBelow', () => {
    expect(setTo('.sitefoot .foot-prov+.foot-prov', 'margin-top')).toBeGreaterThanOrEqual(8);
  });
});

describe('Pages on the narrowest screens', { tags: ['ui'] }, () => {
  it('Header_OnAPhoneZoomedToTwiceTheSize_LetsTheSiteNameWrapAndTheSearchBoxShrink', () => {
    // The name wraps unless a rule stops it.
    expect(CSS).toMatch(/\.sitebar \.brand\{/);
    expect(CSS).not.toMatch(/\.brand\{[^}]*white-space:nowrap/);
    expect(rulesUpTo('560px')).toMatch(/\.bar-lookup\{[^}]*min-width:0/);
  });

  it('FileLink_OnAPhoneZoomedToTwiceTheSize_PutsItsPartsOneAboveTheOther', () => {
    // The link hides what overflows it, so on one line its date was cut off.
    expect(rulesUpTo('280px')).toMatch(/\.fileref\{[^}]*flex-direction:column/);
  });

  it('ListsOfFiles_OnAPhone_PutEachFileBesideItsDateAndTheRestTheWholeWidthUnderThem', () => {
    const phone = rulesUpTo('560px');
    expect(phone).toMatch(/\.file-list \.files-table tbody tr td\{[^}]*grid-column:1\/-1/);
    expect(phone).toMatch(/\.file-list \.files-table tbody tr td:last-child\{[^}]*grid-row:1/);
    // Zoomed to twice the size, a date and a long link do not fit side by side.
    expect(rulesUpTo('280px')).toMatch(/\.file-list \.files-table tbody tr td:last-child\{[^}]*grid-column:1\/-1/);
    // A release with nothing to note keeps no empty line for it.
    expect(phone).toMatch(/\.file-list \.files-table td:empty\{display:none\}/);
  });
});
