// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assertNonEmpty } from '../../src/testing/non-vacuity.ts';

// Two pages were renamed. Their old addresses may be in somebody's bookmarks or
// on another site, so each still answers, and sends the reader on. Test names
// follow Subject_Scenario_Outcome.

const V1 = path.join('site', 'v1');
const MOVED = [
  ['files.html', 'ofcom-open-data.html'],
  ['how-to-get-the-raw-data.html', 'using-the-data.html'],
] as const;
const read = (page: string): string => fs.readFileSync(path.join(V1, page), 'utf8');

describe('pages that have moved', { tags: ['ui'] }, () => {
  it.each(MOVED)('OldAddress_%s_SendsTheReaderOnToThePageThatReplacedIt', (from, to) => {
    const doc = new DOMParser().parseFromString(read(from), 'text/html');
    expect(doc.querySelector('meta[http-equiv="refresh"]')?.getAttribute('content')).toBe(`0; url=${to}`);
    // A browser may be set not to move by itself, so the page says where to go.
    expect([...doc.querySelectorAll('main a')].map((a) => a.getAttribute('href'))).toEqual([to]);
    expect(doc.querySelector('main h1')?.textContent).toMatch(/has moved$/);
    expect(fs.existsSync(path.join(V1, to))).toBe(true);
  });

  it('OldAddresses_InEveryPageScriptAndReadme_AreLinkedFromNone', () => {
    const old = MOVED.map(([from]) => from);
    const served = fs.readdirSync(V1).filter((name) => /\.(?:html|js|css)$/.test(name) && !old.some((page) => page === name)).map((name) => path.join(V1, name));
    const linking = [...assertNonEmpty(served, 'served files of site/v1'), 'README.md', path.join('archive', 'LICENSE.md')]
      .filter((file) => old.some((page) => new RegExp(`(?<![\\w-])${page.replace('.', '\\.')}`).test(fs.readFileSync(file, 'utf8'))));
    expect(linking).toEqual([]);
  });
});
