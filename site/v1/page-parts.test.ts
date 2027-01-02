// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { callsignLink, fill, inFigures, link, pageHead, renderBreadcrumb, sideSection, withLink, withoutHyphens } from './page-parts.js';
import { LINK_TARGET_CORPUS } from '../../src/testing/link-target-corpus.ts';
import { assertNonEmpty } from '../../src/testing/non-vacuity.ts';
import { expectPinnedMarkup } from '../../src/testing/pinned-markup.ts';

// The small pieces every page is put together from. Each had between two and
// eight copies, and the copies of `fill` did not agree with one another.

describe('v1 page parts - a link inside a sentence', { tags: ['unit'] }, () => {
  const shown = (parts: Array<string | HTMLElement>): string => {
    const p = document.createElement('p');
    p.append(...parts);
    return p.innerHTML;
  };

  it('WithLink_GivenAPhraseInTheSentence_LinksThePhraseAndKeepsEveryOtherWord', () => {
    expect(shown(withLink('A letter of 2017 says so.', 'letter of 2017', 'https://example.org/l.pdf')))
      .toBe('A <a href="https://example.org/l.pdf">letter of 2017</a> says so.');
    expect(shown(withLink('Letter first', 'Letter', 'https://example.org/'))).toBe('<a href="https://example.org/">Letter</a> first');
  });

  it('WithLink_WhenThePhraseIsAbsentOrThereTwice_Refuses', () => {
    // A reworded sentence must not quietly lose its source.
    expect(() => withLink('A letter says so.', 'letter of 2017', 'https://example.org/')).toThrow(/letter of 2017/);
    expect(() => withLink('One list, and another list.', 'list', 'https://example.org/')).toThrow(/list/);
    expect(() => withLink('Any sentence.', '', 'https://example.org/')).toThrow();
  });
});

describe('v1 page parts - filling in a sentence', { tags: ['unit'] }, () => {
  it('Fill_GivenAValueForEachBlank_PutsEachInItsPlaceHoweverOftenItAppears', () => {
    expect(fill('{count} files, {first} to {last}; {count} in all', { count: 67, first: '2013', last: '2026' }))
      .toBe('67 files, 2013 to 2026; 67 in all');
  });

  it('Fill_WhenAValueItselfHoldsABlank_LeavesTheValueAsItWasGiven', () => {
    // The order the values are given in must not matter either: a copy that
    // filled one name after another read the first value as wording.
    expect(fill('{title}: {says}', { title: 'a file named {says}', says: 'allocated' })).toBe('a file named {says}: allocated');
    expect(fill('{title}: {says}', { says: 'allocated', title: 'a file named {says}' })).toBe('a file named {says}: allocated');
  });

  it('Fill_WhenAValueIsMissing_LeavesTheBlankInSight', () => {
    expect(fill('{count} files since {first}', { count: 67 })).toBe('67 files since {first}');
  });

  it('Fill_WhenABlankIsNamedAfterSomethingEveryObjectHas_LeavesItInSight', () => {
    expect(fill('{constructor} and {toString}', {})).toBe('{constructor} and {toString}');
  });

  it('Fill_GivenZeroOrAnEmptyValue_SaysZeroOrNothing', () => {
    expect(fill('{n} left{more}', { n: 0, more: '' })).toBe('0 left');
  });

  it('Fill_GivenAValueWithDollarSigns_CarriesItUnchanged', () => {
    expect(fill('<{x}>', { x: "$& $1 $' $$" })).toBe("<$& $1 $' $$>");
  });

  it('InFigures_GivenAThousandOrMore_PutsACommaBetweenThousands', () => {
    expect([0, 999, 1000, 159653].map(inFigures)).toEqual(['0', '999', '1,000', '159,653']);
  });

  it('WithoutHyphens_GivenALaneWrittenEitherWay_GivesTheSameWord', () => {
    expect(withoutHyphens('open-data')).toBe(withoutHyphens('opendata'));
  });
});

describe('v1 page parts - links and headings', { tags: ['ui'] }, () => {
  it('Link_WithNoClass_CarriesItsDestinationAndLabelAndNoClassAttribute', () => {
    const a = link('callsign.html?c=M7ABC', 'M7ABC');
    expect(a.getAttribute('href')).toBe('callsign.html?c=M7ABC');
    expect(a.textContent).toBe('M7ABC');
    expect(a.getAttributeNames()).toEqual(['href']);
    expectPinnedMarkup('history-link-plain', a.outerHTML);
  });

  it('Link_WithAClass_CarriesTheClassAheadOfTheDestination', () => {
    expectPinnedMarkup('history-link-classed', link('#d-10-18', '2 entries', 'cs').outerHTML);
  });

  it('Link_WithAnEmptyOrNullClass_CarriesNoClassAttribute', () => {
    expect(link('#x', 'label', '').hasAttribute('class')).toBe(false);
    expect(link('#x', 'label', null).hasAttribute('class')).toBe(false);
  });

  it('Link_WithALongerNameForAScreenReader_ShowsTheLabelAndSaysTheName', () => {
    const a = link('list.csv', 'CSV', null, 'CSV, 1 December 2026');
    expect(a.textContent).toBe('CSV');
    expect(a.getAttribute('aria-label')).toBe('CSV, 1 December 2026');
  });

  it('Link_WhoseLabelCarriesMarkupCharacters_RendersThemAsText', () => {
    const a = link('#x', '<b>bold</b> & "quoted"');
    expect(a.children.length).toBe(0);
    expect(a.textContent).toBe('<b>bold</b> & "quoted"');
    expectPinnedMarkup('history-link-markup-in-label', a.outerHTML);
  });

  it('Link_GivenADestinationTheCorpusRefuses_LeadsNowhere', () => {
    for (const entry of assertNonEmpty(LINK_TARGET_CORPUS.filter(e => e.verdict === 'refuse'), 'corpus entries to refuse')) {
      expect(link(entry.value, 'label').getAttribute('href'), entry.name).toBe('#');
    }
  });

  it('Link_GivenADestinationTheCorpusAllows_CarriesItUnchanged', () => {
    for (const entry of assertNonEmpty(LINK_TARGET_CORPUS.filter(e => e.verdict === 'allow'), 'corpus entries to allow')) {
      expect(link(entry.value, 'label').getAttribute('href'), entry.name).toBe(entry.value);
    }
  });

  it('Link_GivenAnAddressTheSiteWritesOrAnEmptyOne_CarriesItUnchanged', () => {
    for (const destination of ['callsign.html?c=M7ABC', '#d-10-18', 'glossary.html#event-time', 'https://example.org/a?b=c', '']) {
      expect(link(destination, 'label').getAttribute('href'), JSON.stringify(destination)).toBe(destination);
    }
  });

  it('CallsignLink_GivenACallsign_ShowsItAndLeadsToItsOwnPage', () => {
    expect(callsignLink('M7TEE').outerHTML).toBe('<a class="cs" href="callsign.html?c=M7TEE">M7TEE</a>');
  });

  it('CallsignLink_GivenCharactersAnAddressGivesAMeaning_CarriesThemAsPartOfTheCallsign', () => {
    const typed = 'M/M7TEE&x=<b>#1';
    const a = callsignLink(typed);
    expect(a.textContent).toBe(typed);
    const leads = new URL(a.getAttribute('href') ?? '', 'https://example.org/site/');
    expect(leads.pathname).toBe('/site/callsign.html');
    expect([...leads.searchParams]).toEqual([['c', typed]]);
    expect(leads.hash).toBe('');
  });

  it('PageHead_GivenAPageUnderFiles_ShowsTheWayBackAndTheTitle', () => {
    const head = pageHead('A release', [{ label: 'Files', href: 'files.html' }, { label: 'On request', href: 'files.html#on-request' }]);
    expect(head.outerHTML).toBe('<header class="head"><nav class="crumbs" aria-label="Breadcrumb"><a href="files.html">Files</a><span class="arw">→</span><a href="files.html#on-request">On request</a></nav><h1>A release</h1></header>');
  });

  it('PageHead_GivenNoTrail_IsTheTitleAlone', () => {
    expect(pageHead('Withheld suffixes').outerHTML).toBe('<header class="head"><h1>Withheld suffixes</h1></header>');
  });

  it('Breadcrumb_GivenATrail_LinksEachStepWithAnAddressAndShowsWhereYouAreAsText', () => {
    const nav = renderBreadcrumb([{ label: 'home', href: 'index.html' }, { label: 'lookup', href: 'callsign.html' }, { label: 'M7ABC' }]);
    expect([...nav.querySelectorAll('a')].map(a => a.getAttribute('href'))).toEqual(['index.html', 'callsign.html']);
    expect(nav.querySelector('b')?.textContent).toBe('M7ABC');
    expectPinnedMarkup('shell-breadcrumb', nav.outerHTML);
  });

  it('Breadcrumb_WhoseLastStepIsAPageAbove_StillLinksIt', () => {
    // A release's page is not named in its own trail: its heading, just below,
    // can be a sentence long. The last step is the group it is listed in.
    const nav = renderBreadcrumb([{ label: 'Files', href: 'files.html' }, { label: 'On request', href: 'files.html#on-request' }]);
    expect([...nav.querySelectorAll('a')].map(a => a.getAttribute('href'))).toEqual(['files.html', 'files.html#on-request']);
  });

  it('Breadcrumb_WhoseCrumbHasNoDestination_ShowsItAsTextRatherThanADeadLink', () => {
    const nav = renderBreadcrumb([{ label: 'somewhere' }, { label: 'here' }]);
    expect(nav.querySelector('a')).toBeNull();
    expect(nav.outerHTML).toBe('<nav class="crumbs" aria-label="Breadcrumb"><b>somewhere</b><span class="arw">→</span><b>here</b></nav>');
  });

  it('Breadcrumb_GivenNoCrumbs_IsAnEmptyTrail', () => {
    expect(renderBreadcrumb([]).outerHTML).toBe('<nav class="crumbs" aria-label="Breadcrumb"></nav>');
  });

  it('Breadcrumb_WhoseDestinationWouldRunScript_IsNeutralisedToAnInertFragment', () => {
    const nav = renderBreadcrumb([{ label: 'x', href: 'javascript:alert(1)' }, { label: 'here' }]);
    expect(nav.querySelector('a')?.getAttribute('href')).toBe('#');
  });

  it('SideSection_GivenWordsAndALink_IsAHeadingAndOneParagraph', () => {
    const section = sideSection('Source', 'From ', link('https://example.org/', 'the table'), '.');
    expect(section.outerHTML).toBe('<section><h2>Source</h2><p>From <a href="https://example.org/">the table</a>.</p></section>');
  });
});

// A second copy is how the four behaviours came about, so one is refused here.
describe('v1 page parts are written once', { tags: ['unit'] }, () => {
  const V1 = path.join('site', 'v1');
  const PARTS = ['fill', 'fillTemplate', 'inFigures', 'link', 'anchor', 'pageHead', 'sideSection', 'withoutHyphens', 'callsignHref', 'callsignLink'];
  // Where a callsign leads. On the older pages it was two places, chosen by
  // which script had drawn the page.
  const addressesACallsign = /\.html\?(?:c|q|callsign)=/;
  const definesAPart = new RegExp(`^(?:export\\s+)?(?:const\\s+(?:${PARTS.join('|')})\\s*=|function\\s+(?:${PARTS.join('|')})\\s*\\()`, 'm');
  const fillsBlanks = /\.replace\(\/\\\{\(\\w\+\)\\\}\/g/;

  it('PageParts_AcrossTheV1Modules_AreDefinedInOneModule', () => {
    const modules = assertNonEmpty(fs.readdirSync(V1).filter(name => name.endsWith('.js')).sort(), 'v1 modules');
    const read = (name: string): string => fs.readFileSync(path.join(V1, name), 'utf8');
    expect(modules.filter(name => definesAPart.test(read(name)))).toEqual(['page-parts.js']);
    expect(modules.filter(name => fillsBlanks.test(read(name)))).toEqual(['page-parts.js']);
    expect(modules.filter(name => addressesACallsign.test(read(name)))).toEqual(['page-parts.js']);
  });

  it('TheSearch_GivenEachFormACopyHasTaken_FindsIt', () => {
    for (const source of [
      'function fill(template, values) {',
      'export function fill(template, values) {',
      'const fillTemplate = (tpl, vars) =>',
      'export const link = (href, label, cls) =>',
      'function anchor(href, label) {',
    ]) expect(definesAPart.test(source), source).toBe(true);
    expect(definesAPart.test("  const link = el('a');")).toBe(false);
    expect(fillsBlanks.test('return template.replace(/\\{(\\w+)\\}/g, () => 1);')).toBe(true);
  });
});
