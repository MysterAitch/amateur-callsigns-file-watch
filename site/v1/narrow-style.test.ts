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

describe('Pages on the narrowest screens', { tags: ['ui'] }, () => {
  it('Header_OnAPhoneZoomedToTwiceTheSize_LetsTheSiteNameWrapAndTheSearchBoxShrink', () => {
    const narrow = rulesUpTo('280px');
    expect(narrow).toMatch(/nav\.journeys a\.brand\{[^}]*white-space:normal/);
    expect(rulesUpTo('560px')).toMatch(/\.bar-lookup\{[^}]*min-width:0/);
  });

  it('FileLink_OnAPhoneZoomedToTwiceTheSize_PutsItsPartsOneAboveTheOther', () => {
    // The link hides what overflows it, so on one line its date was cut off.
    expect(rulesUpTo('280px')).toMatch(/\.fileref\{[^}]*flex-direction:column/);
  });

  it('FilesLists_OnAPhone_GiveEachNoteTheWholeWidthUnderItsRelease', () => {
    const phone = rulesUpTo('560px');
    expect(phone).toMatch(/#published td:last-child\{[^}]*grid-column:1\/-1/);
    // A list with nothing to note keeps no empty line for it.
    expect(phone).toMatch(/#published td:empty\{display:none\}/);
    expect(phone).toMatch(/#on-request td:nth-child\(2\)\{[^}]*grid-column:1\/-1/);
  });
});
