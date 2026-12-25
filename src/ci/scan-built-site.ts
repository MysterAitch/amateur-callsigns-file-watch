/**
 * The deploy's scan of the assembled site (issue #1204): every page in the
 * tree that is about to be published is parsed as a browser parses it, and the
 * build fails if any carries a link target the scheme allowlist refuses or an
 * inline event handler.
 *
 * It exists because a guard at the point of emission can only vouch for the
 * emitters that call it. externalLink judged its target as text and wrote it
 * unescaped, so a target spelt with character references passed the guard and
 * was decoded by the page into one the guard refuses - and most templates in
 * the build write their targets with no guard at all. The scan that reads the
 * finished markup (output-safety-scan.ts) would have caught each of those, but
 * ran only from a test, over one builder's output in a scratch directory, and
 * never over the pages the later builders and stamps write. Here it runs over
 * the tree itself, whichever code wrote each page.
 *
 * It asks one question: where can a reader be taken, and what runs when they
 * get there. Whether a page may carry an inline script depends on which page
 * it is (the hand-authored pages carry reviewed ones, generated pages must
 * carry none); that is asked of the build's own output by
 * build-dataset-pages.test.ts and is not asked again here.
 *
 * Usage: node src/ci/scan-built-site.ts <siteDir>
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { listFilesRelative } from './internal-link-crawl.ts';
import { findUnsafeSinks } from './output-safety-scan.ts';

export interface BuiltSiteScan {
  pagesScanned: number;
  // One line per refused sink: the page, relative to the site root, and what
  // was found on it.
  violations: string[];
}

// Each page is read, parsed, and let go before the next, so the scan holds one
// page at a time however large the tree is. A tree with no pages is refused
// outright: a scan pointed at the wrong directory would otherwise report a
// clean site.
export function scanBuiltSite(siteDir: string): BuiltSiteScan {
  const pages = listFilesRelative(siteDir).filter(rel => rel.endsWith('.html')).sort();
  if (pages.length === 0) throw new Error(`scan-built-site: no pages found under ${siteDir} - refusing to report an empty tree as clean`);
  const violations: string[] = [];
  for (const rel of pages) {
    const html = fs.readFileSync(path.join(siteDir, rel), 'utf8');
    for (const sink of findUnsafeSinks(html, { allowInlineScripts: true })) {
      violations.push(`${rel}: [${sink.kind}] ${sink.detail}`);
    }
  }
  return { pagesScanned: pages.length, violations };
}

if (import.meta.main) {
  const [siteDir] = process.argv.slice(2).filter(a => a.trim().length > 0);
  if (siteDir === undefined) {
    console.error('usage: scan-built-site.ts <siteDir>');
    process.exit(1);
  }
  const started = performance.now();
  const { pagesScanned, violations } = scanBuiltSite(siteDir);
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  if (violations.length > 0) {
    console.error(`scan-built-site: ${violations.length} refused link targets or event handlers across ${pagesScanned} pages in ${siteDir} (${seconds}s):`);
    for (const violation of violations) console.error(`  ${violation}`);
    process.exit(1);
  }
  console.log(`scan-built-site: ${pagesScanned} pages in ${siteDir} carry no refused link target and no event handler (${seconds}s)`);
}
