import { afterEach, describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { scanBuiltLinks } from './scan-built-links.ts';

// Sites laid out on disk the way the build assembles one, with links whose ends
// are known to be there or not.
// Test names follow Subject_Scenario_Outcome.

const SITE_URL = 'https://site.test/project/';
const made: string[] = [];

function site(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-built-links-'));
  made.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), content);
  }
  return dir;
}

afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true });
});

const page = (body: string, head = ''): string =>
  `<!DOCTYPE html><html lang="en-GB"><head><title>t</title>${head}</head><body>${body}</body></html>`;
const link = (to: string): string => page(`<a href="${to}">link</a>`);
const deadIn = (files: Record<string, string>): string[] => scanBuiltLinks(site(files), SITE_URL).dead;

describe('scan of the assembled site for links that lead nowhere', { tags: ['unit'] }, () => {
  it('BuiltSite_WithOneMissingPageAndOneMissingAnchor_NamesBothAndNothingElse', () => {
    const result = scanBuiltLinks(site({
      'index.html': page('<h1 id="top-of-page">t</h1><a href="files/one/">a</a> <a href="files/two/">b</a> <a href="#top-of-page">c</a>'),
      'files/one/index.html': page('<a href="../../index.html#gone">up</a> <a href="../../index.html#top-of-page">up</a>'),
    }), SITE_URL);

    expect(result).toEqual({
      pagesScanned: 2,
      linksChecked: 5,
      dead: [
        'index.html#gone has no such place on it: linked from files/one/index.html',
        'files/two/ is not there: linked from index.html',
      ],
    });
  });

  it('DeadLink_OnManyPages_IsNamedOnceWithHowManyPagesHoldIt', () => {
    expect(deadIn({ 'a.html': link('gone.html'), 'b.html': link('gone.html'), 'c.html': link('gone.html') }))
      .toEqual(['gone.html is not there: linked from a.html and 2 more pages']);
  });

  it.each([
    ['a folder without its slash', { 'index.html': link('files'), 'files/index.html': page('') }],
    ['a query', { 'index.html': link('other.html?c=M7TEE&amp;x=1'), 'other.html': page('') }],
    ['the site’s own full address', { 'v0/index.html': link('https://site.test/project/other.html'), 'other.html': page('') }],
    ['an address from the root of the host', { 'v0/index.html': link('/project/other.html'), 'other.html': page('') }],
    ['a name with a space in it', { 'index.html': link('a%20file.csv'), 'a file.csv': '' }],
    ['a place named by an old-style anchor', { 'index.html': page('<a name="here"></a><a href="#here">x</a>') }],
    ['a place with an encoded name', { 'index.html': page('<h2 id="caf\u00e9">x</h2><a href="#caf%C3%A9">x</a>') }],
    ['the top of the page', { 'index.html': page('<a href="#">x</a><a href="#top">x</a>') }],
    ['a place in a file that is not a page', { 'index.html': link('list.csv#row=2'), 'list.csv': '' }],
    ['another site', { 'index.html': link('https://www.ofcom.org.uk/nowhere.html') }],
    ['a link to send mail', { 'index.html': link('mailto:someone@site.test') }],
    ['text in a script that looks like a link', { 'index.html': page('<script>const a = \'<a href="gone.html">\';</script>') }],
  ])('BuiltSite_WithALinkTo_%s_IsNotReported', (_what, files: Record<string, string>) => {
    // Beside a page with one good link, since a site with none is refused.
    expect(deadIn({ ...files, 'beside.html': link('beside.html') })).toEqual([]);
  });

  it.each([
    ['a script', page('<script src="gone.js"></script>'), 'gone.js is not there: linked from index.html'],
    ['a stylesheet', page('', '<link rel="stylesheet" href="gone.css">'), 'gone.css is not there: linked from index.html'],
    ['an image', page('<img src="gone.png" alt="">'), 'gone.png is not there: linked from index.html'],
    ['a page in the wrong case', link('Index.html'), 'Index.html is not there: linked from index.html'],
    ['a page above the site', link('../other-project/'), 'https://site.test/other-project/ is outside the site: linked from index.html'],
    ['its own full address', link('https://site.test/project/gone.html'), 'gone.html is not there: linked from index.html'],
    ['something only a page without scripts shows', page('<noscript><a href="gone.html">x</a></noscript>'), 'gone.html is not there: linked from index.html'],
    ['an address that cannot be read', link('https://['), '"https://[" is not an address: linked from index.html'],
  ])('BuiltSite_WithADeadLinkTo_%s_NamesIt', (_what, html, said) => {
    expect(deadIn({ 'index.html': html })).toEqual([said]);
  });

  it('BuiltSite_WithABaseAddress_FollowsItsLinksFromThere', () => {
    expect(deadIn({ '404.html': page('<a href="index.html">x</a><a href="gone.html">x</a>', '<base href="/project/sub/">'), 'sub/index.html': page('') }))
      .toEqual(['sub/gone.html is not there: linked from 404.html']);
  });

  it('BuiltSite_WithNoPages_IsRefusedAndNotCalledClean', () => {
    expect(() => scanBuiltLinks(site({ 'data.csv': 'x' }), SITE_URL)).toThrow(/no pages/);
  });

  // Every page of the site has a header with links in it, so finding none means
  // that they were not read.
  it('BuiltSite_WithPagesButNoLinkWithinTheSite_IsRefusedAndNotCalledClean', () => {
    expect(() => scanBuiltLinks(site({ 'index.html': link('https://www.ofcom.org.uk/') }), SITE_URL)).toThrow(/no links/);
  });

  describe('run as the build runs it', () => {
    const run = (dir: string): { status: number | null; said: string } => {
      const result = spawnSync(process.execPath, ['src/ci/scan-built-links.ts', dir, SITE_URL], { encoding: 'utf8' });
      return { status: result.status, said: result.stdout + result.stderr };
    };

    it('Build_WhenALinkIsDead_FailsAndNamesIt', () => {
      const { status, said } = run(site({ 'index.html': link('gone.html') }));
      expect(status, said).toBe(1);
      expect(said).toContain('gone.html is not there: linked from index.html');
    });

    it('Build_WhenEveryLinkLeadsSomewhere_PassesAndSaysHowManyItChecked', () => {
      const { status, said } = run(site({ 'index.html': link('index.html') }));
      expect(status, said).toBe(0);
      expect(said).toContain('1 link on 1 page');
    });
  });
});
