import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { passesSchemeAllowlist } from './html.ts';
import { downloadSlot } from './download.ts';
import { datasetLabel, breakdownRows } from './tables.ts';
import { breadcrumbHtml, entryPage, htmlPage } from './page.ts';
import { examineTrail } from './show-working.ts';
import { reportAffordance, reportIssueUrl } from './report.ts';
import { callsignField } from './callsign.ts';
import { prefixSeriesField } from './prefix-series.ts';
import { suffixField } from './suffix.ts';
import { findUnsafeSinks } from '../output-safety-scan.ts';
import { LINK_TARGET_CORPUS, MARKUP_SPELT_CORPUS } from '../../testing/link-target-corpus.ts';
import { assertNonEmpty } from '../../testing/non-vacuity.ts';

// Every build-side helper that writes a link target into markup, judged from
// the reader's side: the markup each one emits is parsed as a page would be,
// and what is asserted is the link the browser then holds. Two kinds of helper
// are covered, and each is given every value of both corpora:
//
//   - those handed a link target by their caller, which must hand the browser
//     that value or the inert '#', and never anything a value was able to add;
//   - those that build the target themselves around a piece of data (a
//     callsign, a prefix series, a suffix), where the data must stay a piece of
//     a same-site address whatever it holds.
// Test names follow Subject_Scenario_Outcome.

// Every value in both corpora, with what a guarded and escaping emitter must
// hand the browser for it.
interface Probe {
  name: string;
  value: string;
  expectedHref: string;
}

const PROBES: readonly Probe[] = [
  ...LINK_TARGET_CORPUS.map(entry => ({ name: entry.name, value: entry.value, expectedHref: entry.verdict === 'allow' ? entry.value : '#' })),
  ...MARKUP_SPELT_CORPUS.map(entry => ({ name: entry.name, value: entry.written, expectedHref: entry.guarded === 'as-written' ? entry.written : '#' })),
];

const PAGE = 'https://record.example/datasets/foi/entry/index.html';

function parsed(html: string): Document {
  return new JSDOM(html.startsWith('<!DOCTYPE') ? html : `<!doctype html><body>${html}</body>`, { url: PAGE }).window.document;
}

// The attribute names an element may carry in the markup these helpers emit.
// A name outside it on any element is something a value added.
const EXPECTED_ATTRIBUTE_NAMES = new Set([
  'aria-current', 'aria-hidden', 'aria-label', 'charset', 'class', 'content', 'href', 'id', 'lang', 'name', 'rel', 'style', 'target', 'title',
]);

// What is wrong with emitted markup, given the anchors it is meant to hold:
// how many, and the href of the one under test.
function faultsOf(html: string, anchors: number, hrefOf: (document: Document) => string | null, expectedHref: string | null): string[] {
  const document = parsed(html);
  const faults: string[] = [];
  const found = [...document.querySelectorAll('a')];
  if (found.length !== anchors) faults.push(`${found.length} anchors where ${anchors} were built`);
  for (const element of document.querySelectorAll('body *')) {
    for (const name of element.getAttributeNames()) {
      if (!EXPECTED_ATTRIBUTE_NAMES.has(name)) faults.push(`<${element.localName}> carries ${name}`);
    }
  }
  const held = hrefOf(document);
  if (expectedHref !== null && held !== expectedHref) faults.push('the browser holds a different href from the one judged');
  for (const anchor of found) {
    if (!passesSchemeAllowlist(anchor.getAttribute('href') ?? '')) faults.push('an href the browser holds is one the guard refuses');
  }
  if (findUnsafeSinks(html, { allowInlineScripts: false }).length > 0) faults.push('the output scan reports an unsafe sink');
  return faults;
}

function disagreements(emit: (value: string) => string, anchors: number, hrefOf: (document: Document) => string | null): string[] {
  return assertNonEmpty(PROBES, 'link-target probes')
    .map(probe => ({ name: probe.name, faults: faultsOf(emit(probe.value), anchors, hrefOf, probe.expectedHref) }))
    .filter(result => result.faults.length > 0)
    .map(result => `${result.name}: ${[...new Set(result.faults)].join('; ')}`);
}

const firstAnchorHref = (document: Document): string | null => document.querySelector('a')?.getAttribute('href') ?? null;
const hrefOfAnchorWith = (selector: string) => (document: Document): string | null => document.querySelector(selector)?.getAttribute('href') ?? null;

describe('build-side helpers handed a link target - the link the browser reads back', { tags: ['unit'] }, () => {
  it('DownloadSlot_GivenAnyCorpusValueAsItsTarget_HandsTheBrowserTheValueOrTheInertHash', () => {
    expect(disagreements(value => downloadSlot('raw.csv', value, 'CSV 1 KB', 'the file as published'), 1, firstAnchorHref)).toEqual([]);
  });

  it('DatasetLabel_GivenAnyCorpusValueAsItsTarget_HandsTheBrowserTheValueOrTheInertHash', () => {
    expect(disagreements(value => datasetLabel('Publication of 23 June 2026', '2026-06-23', { href: value }), 1, firstAnchorHref)).toEqual([]);
  });

  it('DatasetLabel_GivenNoTarget_BuildsNoLink', () => {
    expect(parsed(datasetLabel('Publication of 23 June 2026', '2026-06-23')).querySelectorAll('a')).toHaveLength(0);
  });

  it('BreakdownRows_GivenAnyCorpusValueAsARowTarget_HandsTheBrowserTheValueOrTheInertHash', () => {
    expect(disagreements(value => breakdownRows([['Full', 3]], 3, () => value), 1, firstAnchorHref)).toEqual([]);
  });

  it('Breadcrumb_GivenAnyCorpusValueAsAnAncestorTarget_HandsTheBrowserTheValueOrTheInertHash', () => {
    expect(disagreements(value => breadcrumbHtml([['Datasets', value], ['This entry', undefined]]), 1, firstAnchorHref)).toEqual([]);
  });

  it('ExamineTrail_GivenAnyCorpusValueAsAnOnSiteHop_HandsTheBrowserTheValueOrTheInertHash', () => {
    expect(disagreements(value => examineTrail([{ href: value, label: 'working' }]), 1, firstAnchorHref)).toEqual([]);
  });

  it('ExamineTrail_GivenAnyCorpusValueAsAHopThatLeavesTheSite_HandsTheBrowserTheValueOrTheInertHash', () => {
    expect(disagreements(value => examineTrail([{ href: value, label: 'source line 12', external: true }]), 1, firstAnchorHref)).toEqual([]);
  });

  it('EntryPage_GivenAnyCorpusValueAsItsMetaTarget_HandsTheBrowserTheValueOrTheInertHash', () => {
    const footerLink = hrefOfAnchorWith('footer a');
    const withoutTarget = parsed(entryPage('An entry', ['<p>body</p>'])).querySelectorAll('a').length;
    expect(disagreements(value => entryPage('An entry', ['<p>body</p>'], { metaJsonHref: value }), withoutTarget + 1, footerLink)).toEqual([]);
  });

  it('HtmlPage_GivenAnyCorpusValueAsItsSourcePath_KeepsTheSourceLinkOnTheRepositoryHost', () => {
    const withoutSource = parsed(htmlPage('A page', 1, ['<p>body</p>'])).querySelectorAll('a').length;
    for (const probe of assertNonEmpty(PROBES, 'link-target probes')) {
      const html = htmlPage('A page', 1, ['<p>body</p>'], { sourcePath: probe.value });
      expect(faultsOf(html, withoutSource + 1, () => null, null), probe.name).toEqual([]);
      const link = parsed(html).querySelector<HTMLAnchorElement>('footer a');
      // '#' where markup cannot carry the value; otherwise the fixed prefix
      // decides the host and the value can only be a path beneath it.
      if (link?.getAttribute('href') !== '#') expect(link?.origin, probe.name).toBe('https://github.com');
    }
  });

  it('ReportAffordance_GivenAnyCorpusValueAsTheRecordAndThePage_KeepsBothLinksWhereTheyWereBuiltToGo', () => {
    for (const probe of assertNonEmpty(PROBES, 'link-target probes')) {
      const html = reportAffordance({ surface: 'the dataset entry page', subject: probe.value, datasetKey: probe.value, pageUrl: probe.value }, 3);
      expect(faultsOf(html, 3, () => null, null), probe.name).toEqual([]);
      const issue = parsed(html).querySelector<HTMLAnchorElement>('a');
      expect(issue?.origin, probe.name).toBe('https://github.com');
      // The pre-filled issue names the record exactly as given: nothing was
      // decoded or dropped on the way into the address.
      expect(new URL(issue?.href ?? '').searchParams.get('title'), probe.name).toBe(`Data report: ${probe.value}`);
      // And the markup is the markup this link has always had: the address is
      // percent-encoded, so its separators are the only characters to escape.
      const context = { surface: 'the dataset entry page', subject: probe.value, datasetKey: probe.value, pageUrl: probe.value };
      expect(html, probe.name).toContain(`<a href="${reportIssueUrl(context).replace(/&/g, '&amp;')}" target="_blank"`);
    }
  });
});

describe('build-side helpers that build a target around data - the data stays a piece of a same-site address', { tags: ['unit'] }, () => {
  const sameSite = (emit: (value: string) => string): string[] => assertNonEmpty(PROBES, 'link-target probes')
    .filter(probe => probe.value !== '')
    .flatMap((probe) => {
      const html = emit(probe.value);
      const faults = faultsOf(html, 1, () => null, null);
      const anchor = parsed(html).querySelector<HTMLAnchorElement>('a');
      if (anchor !== null && anchor.origin !== new URL(PAGE).origin) faults.push(`resolves to ${anchor.origin}`);
      return faults.length === 0 ? [] : [`${probe.name}: ${[...new Set(faults)].join('; ')}`];
    });

  it('CallsignField_GivenAnyCorpusValueAsTheCallsign_LinksToALookupOnThisSite', () => {
    expect(sameSite(value => callsignField(value, { lookup: { depthToRoot: 3 } }))).toEqual([]);
  });

  it('PrefixSeriesField_GivenAnyCorpusValueAsTheSeries_LinksToASeriesPageOnThisSite', () => {
    expect(sameSite(value => prefixSeriesField(`${value}x`, { link: { depthToRoot: 1 } }))).toEqual([]);
  });

  it('SuffixField_GivenAnyCorpusValueAsTheSuffix_LinksToASuffixPageOnThisSite', () => {
    for (const from of ['index', 'disclosure', 'suffix'] as const) {
      expect(sameSite(value => suffixField(value, { link: { from } })), from).toEqual([]);
    }
  });
});
