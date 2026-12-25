import { afterEach, describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { scanBuiltSite } from './scan-built-site.ts';
import { MARKUP_SPELT_CORPUS } from '../testing/link-target-corpus.ts';
import { assertNonEmpty } from '../testing/non-vacuity.ts';

// The deploy's last look at the pages it is about to publish. A site is laid
// out on disk the way the build assembles one, with pages whose link targets
// are known to be allowed or refused, and the scan is held to naming exactly
// the pages that carry something refused.
// Test names follow Subject_Scenario_Outcome.

const made: string[] = [];

function site(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-built-site-'));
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

const page = (body: string): string => `<!DOCTYPE html><html lang="en-GB"><head><title>t</title></head><body>${body}</body></html>`;

// A page as a template that interpolates a value with no escaping writes it.
const unescapedLink = (written: string): string => page(`<a href="${written}">link</a>`);

const ORDINARY = page('<a href="../index.html">up</a> <a href="https://www.ofcom.org.uk/">Ofcom</a> <img src="chart.png" alt="">');

describe('scan of the assembled site before it is published', { tags: ['unit'] }, () => {
  it('ScanBuiltSite_WhenEveryPageHoldsOnlyAllowedTargets_ReportsNothingAndCountsEachPage', () => {
    const dir = site({ 'index.html': ORDINARY, 'v0/datasets/index.html': ORDINARY, 'v0/datasets/foi/an-entry/index.html': ORDINARY });
    expect(scanBuiltSite(dir)).toEqual({ pagesScanned: 3, violations: [] });
  });

  it('ScanBuiltSite_WhenAPageDeepInTheTreeWritesAValueThatDecodesToARefusedTarget_NamesThatPage', () => {
    const decodeToRefused = assertNonEmpty(MARKUP_SPELT_CORPUS.filter(entry => entry.unescapedVerdict === 'refuse'), 'entries that decode to a refused target');
    for (const entry of decodeToRefused) {
      const dir = site({ 'index.html': ORDINARY, 'v0/datasets/foi/an-entry/index.html': unescapedLink(entry.written) });
      const { pagesScanned, violations } = scanBuiltSite(dir);
      expect(pagesScanned, entry.name).toBe(2);
      expect(violations, entry.name).toHaveLength(1);
      expect(violations[0], entry.name).toMatch(/^v0\/datasets\/foi\/an-entry\/index\.html: \[unsafe-url\] <a href=/);
    }
  });

  it('ScanBuiltSite_WhenAPageWritesAValueThatEndsItsAttributeAndAddsAnEventHandler_NamesThatPage', () => {
    const dir = site({
      'index.html': ORDINARY,
      'publishers/one/index.html': unescapedLink(valueNamed('allowed https value, then a double quote and an event-handler attribute')),
      'publishers/two/index.html': unescapedLink(valueNamed('same-site path, then a double quote and an event-handler attribute')),
    });
    expect(scanBuiltSite(dir).violations).toEqual([
      'publishers/one/index.html: [event-handler] <a onmouseover=…>',
      'publishers/two/index.html: [event-handler] <a onfocus=…>',
    ]);
  });

  it('ScanBuiltSite_WhenAPageCarriesAReviewedInlineScriptAndAnInlineImageIcon_ReportsNothing', () => {
    // Whether a page may carry an inline script depends on which page it is,
    // and that is asked of the build's own output by its test. This scan asks
    // only where a reader can be taken.
    const dir = site({ 'index.html': page('<link rel="icon" href="data:image/svg+xml,%3Csvg/%3E"><script>window.started = true;</script><a href="callsign.html">look up</a>') });
    expect(scanBuiltSite(dir)).toEqual({ pagesScanned: 1, violations: [] });
  });

  it('ScanBuiltSite_WhenAFileThatIsNotAPageHoldsARefusedTarget_LeavesItAlone', () => {
    const refused = valueNamed('script scheme with a named reference for its colon');
    const dir = site({ 'index.html': ORDINARY, 'data/notes.json': JSON.stringify({ html: unescapedLink(refused) }), 'data/readme.txt': unescapedLink(refused) });
    expect(scanBuiltSite(dir)).toEqual({ pagesScanned: 1, violations: [] });
  });

  it('ScanBuiltSite_WhenTheTreeHoldsNoPagesAtAll_RefusesRatherThanReportingAClean', () => {
    const dir = site({ 'data/version.txt': 'abc' });
    expect(() => scanBuiltSite(dir)).toThrow(/no pages/);
  });

  it('ScanBuiltSite_WhenTheDirectoryDoesNotExist_Refuses', () => {
    expect(() => scanBuiltSite(path.join(os.tmpdir(), 'scan-built-site-absent', 'nowhere'))).toThrow();
  });
});

describe('scan-built-site as the build runs it', { tags: ['unit'] }, () => {
  const run = (dir: string): { status: number | null; output: string } => {
    const result = spawnSync(process.execPath, [path.join('src', 'ci', 'scan-built-site.ts'), dir], { encoding: 'utf8' });
    return { status: result.status, output: `${result.stdout}${result.stderr}` };
  };

  it('ScanBuiltSiteCommand_WhenTheSiteIsClean_ExitsZeroAndSaysHowManyPagesItRead', () => {
    const { status, output } = run(site({ 'index.html': ORDINARY, 'v0/index.html': ORDINARY }));
    expect(output).toMatch(/2 pages/);
    expect(status).toBe(0);
  });

  it('ScanBuiltSiteCommand_WhenAPageCarriesARefusedTarget_ExitsNonZeroAndNamesThePage', () => {
    const { status, output } = run(site({ 'index.html': ORDINARY, 'v0/bad.html': unescapedLink(valueNamed('hexadecimal references for both slashes')) }));
    expect(output).toContain('v0/bad.html: [unsafe-url]');
    expect(status).toBe(1);
  });

  it('ScanBuiltSiteCommand_WhenGivenNoDirectory_ExitsNonZeroWithItsUsage', () => {
    const result = spawnSync(process.execPath, [path.join('src', 'ci', 'scan-built-site.ts')], { encoding: 'utf8' });
    expect(result.stderr).toContain('usage:');
    expect(result.status).toBe(1);
  });
});

function valueNamed(name: string): string {
  const entry = MARKUP_SPELT_CORPUS.find(candidate => candidate.name === name);
  if (entry === undefined) throw new Error(`no markup-spelt corpus entry named ${name}`);
  return entry.written;
}
