import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { passesSchemeAllowlist } from './render/html.ts';
import { renderSeriesGaps, type Series } from './build-data-status.ts';
import { renderHoldingsMap } from './build-front-door.ts';
import type { Holding } from './build-publisher-pages.ts';
import { findUnsafeSinks } from './output-safety-scan.ts';
import { LINK_TARGET_CORPUS, MARKUP_SPELT_CORPUS } from '../testing/link-target-corpus.ts';
import { assertNonEmpty } from '../testing/non-vacuity.ts';

// Page builders outside the shared render helpers that write a link target
// from a value they are handed, judged from the reader's side as the helpers
// are in render/link-targets.test.ts: the markup is parsed as a page, and what
// is asserted is the link the browser holds. Covered here are two builders
// whose render function takes its data as an argument; the on-this-day page is
// covered the same way in its own test file. The withheld-suffix page takes
// its history as an argument too and is not probed. The home aggregates and
// the inter-dataset statistics read the archive themselves, so a hostile value
// cannot be handed to them; they rest on the helper they call and on the scan
// of the assembled site.
// Test names follow Subject_Scenario_Outcome.

interface Probe {
  name: string;
  value: string;
  expectedHref: string;
}

const PROBES: readonly Probe[] = [
  ...LINK_TARGET_CORPUS.map(entry => ({ name: entry.name, value: entry.value, expectedHref: entry.verdict === 'allow' ? entry.value : '#' })),
  ...MARKUP_SPELT_CORPUS.map(entry => ({ name: entry.name, value: entry.written, expectedHref: entry.guarded === 'as-written' ? entry.written : '#' })),
];

const PAGE = 'https://record.example/data-status.html';

function parsed(html: string): Document {
  return new JSDOM(`<!doctype html><body>${html}</body>`, { url: PAGE }).window.document;
}

// Attribute names the element under test carries when given an ordinary
// value: anything beyond them is something a hostile value added.
function attributeNamesOf(html: string, selector: string): string[] {
  return [...parsed(html).querySelectorAll(selector)].flatMap(element => element.getAttributeNames()).sort();
}

describe('page builders handed a link target - the link the browser reads back', { tags: ['unit'] }, () => {
  const series = (href: string): Series[] => [{
    label: 'Register snapshots',
    classKey: 'register-snapshot',
    vintages: [{ key: '2026-06-23', vintage: '2026-06-23', href }],
    latest: '2026-06-23',
    earliest: '2026-06-23',
    gaps: [],
    knownAbsentCount: 0,
  }];

  it('SeriesTimeline_GivenAnyCorpusValueAsAVintageTarget_HandsTheBrowserTheValueOrTheInertHash', () => {
    const ordinary = attributeNamesOf(renderSeriesGaps(series('datasets/open-data/2026-06-23/index.html')), 'a.vpill');
    expect(ordinary).toEqual(['class', 'href', 'title']);
    const disagreements: string[] = [];
    for (const probe of assertNonEmpty(PROBES, 'link-target probes')) {
      const html = renderSeriesGaps(series(probe.value));
      const faults: string[] = [];
      const pills = [...parsed(html).querySelectorAll('a.vpill')];
      if (pills.length !== 1) faults.push(`${pills.length} vintage links where one was built`);
      if (attributeNamesOf(html, 'a').join(',') !== ordinary.join(',')) faults.push('a link carries attributes the value added');
      if (pills[0]?.getAttribute('href') !== probe.expectedHref) faults.push('the browser holds a different href from the one judged');
      if (findUnsafeSinks(html, { allowInlineScripts: false }).length > 0) faults.push('the output scan reports an unsafe sink');
      if (faults.length > 0) disagreements.push(`${probe.name}: ${faults.join('; ')}`);
    }
    expect(disagreements).toEqual([]);
  });
});

describe('page builders that build a target around a key - the key stays a piece of a same-site address', { tags: ['unit'] }, () => {
  const holding = (key: string, lane: Holding['lane']): Holding => ({
    authorId: 'ofcom',
    sourceKey: 'ofcom',
    witnessPublisherIds: [],
    witnessAgreementByPublisher: {},
    unresolvedChannels: [],
    key,
    lane,
    title: 'A dataset',
    datasetClasses: ['register-snapshot'],
    vintage: '2026-06-23',
    recordCount: 1,
  });

  it('HoldingsMap_GivenAnyCorpusValueAsADatasetKey_LinksEachCellToAnEntryPageOnThisSite', () => {
    const ordinary = attributeNamesOf(renderHoldingsMap([holding('2026-06-23', 'open-data')]), 'a.hold-cell');
    const disagreements: string[] = [];
    for (const probe of assertNonEmpty(PROBES, 'link-target probes')) {
      for (const lane of ['open-data', 'foi'] as const) {
        const html = renderHoldingsMap([holding(probe.value, lane)]);
        const cells = [...parsed(html).querySelectorAll<HTMLAnchorElement>('a.hold-cell')];
        const faults: string[] = [];
        if (cells.length !== 1) faults.push(`${cells.length} cells where one was built`);
        if (attributeNamesOf(html, 'a.hold-cell').join(',') !== ordinary.join(',')) faults.push('the cell carries attributes the value added');
        for (const cell of cells) {
          if (!passesSchemeAllowlist(cell.getAttribute('href') ?? '')) faults.push('the cell holds a target the guard refuses');
          if (cell.origin !== new URL(PAGE).origin) faults.push(`the cell resolves to ${cell.origin}`);
        }
        if (findUnsafeSinks(html, { allowInlineScripts: false }).length > 0) faults.push('the output scan reports an unsafe sink');
        if (faults.length > 0) disagreements.push(`${probe.name} (${lane}): ${faults.join('; ')}`);
      }
    }
    expect(disagreements).toEqual([]);
  });
});
