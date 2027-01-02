// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { renderSiteBar, renderFooter, isPlace, mountInto } from './shell.js';
import { expectPinnedMarkup } from '../../src/testing/pinned-markup.ts';

// The chrome every v1 page shares: the header bar and the footer. The
// serialised form is pinned here. Test names follow Subject_Scenario_Outcome.

const FACTS = { date: '22 September 2026', count: 66 };

describe('v1 shell - the chrome as rendered', { tags: ['ui'] }, () => {
  it('SiteBar_OnTheTimelinePage_IsByteForByteItsPinnedMarkup', () => {
    expectPinnedMarkup('shell-site-bar', renderSiteBar('timeline').outerHTML);
  });

  /** A row's links: what each says, where it goes, and how it is marked. */
  const row = (place: string, selector: string): (string | null)[][] =>
    [...renderSiteBar(place).querySelectorAll(`${selector} a`)].map(a => [a.textContent, a.getAttribute('href'), a.getAttribute('aria-current')]);

  it('Menu_OnThePageOfClubCallsigns_MarksItsSectionAndShowsThePagesOfThatSectionBelow', () => {
    expect(row('clubs', 'nav.journeys')).toEqual([
      ['Callsigns', 'callsign.html', null],
      ['Data', 'ofcom-open-data.html', null],
      ['Summaries', 'callsign-series.html', 'true'],
    ]);
    expect(row('clubs', 'nav.section-pages')).toEqual([
      ['Series', 'callsign-series.html', null],
      ['Clubs', 'club-callsigns.html', 'page'],
      ['Timeline', 'timeline.html', null],
      ['On this day', 'on-this-day.html', null],
    ]);
  });

  it('Menu_OnAPageOfCallsignsOrData_ShowsThatSectionsPagesAndNotAnothers', () => {
    expect(row('withheld', 'nav.section-pages')).toEqual([
      ['Look up', 'callsign.html', null],
      ['Anatomy', 'anatomy.html', null],
      ['Contest', 'contest-callsigns.html', null],
      ['Withheld suffixes', 'withheld-suffixes.html', 'page'],
      ['Glossary', 'glossary.html', null],
    ]);
    expect(row('using', 'nav.section-pages')).toEqual([
      ['Ofcom open data', 'ofcom-open-data.html', null],
      ['Ofcom FOI responses', 'ofcom-foi-responses.html', null],
      ['Reference tables', 'reference-tables.html', null],
      ['Using the data', 'using-the-data.html', 'page'],
    ]);
  });

  it('Menu_OnThePageOfARelease_MarksTheSectionItIsInButNoPage', () => {
    // A release has no link of its own in the menu.
    expect(row('release', 'nav.journeys').filter(([, , current]) => current !== null)).toEqual([['Data', 'ofcom-open-data.html', 'true']]);
    expect(row('release', 'nav.section-pages').length).toBeGreaterThan(1);
    expect(row('release', 'nav.section-pages').filter(([, , current]) => current !== null)).toEqual([]);
  });

  it('Menu_OnThePageOfACallsignLookedUp_MarksLookUpAmongThePagesOfCallsigns', () => {
    expect(row('lookup', 'nav.journeys').filter(([, , current]) => current !== null)).toEqual([['Callsigns', 'callsign.html', 'true']]);
    expect(row('lookup', 'nav.section-pages').filter(([, , current]) => current !== null)).toEqual([['Look up', 'callsign.html', 'page']]);
  });

  it.each(['home', 'not-found'])('Menu_OnAPageInNoSection_%s_MarksNoneAndHasNoSecondRow', (place) => {
    expect(row(place, 'nav.journeys').map(([, , current]) => current)).toEqual([null, null, null]);
    expect(renderSiteBar(place).querySelector('.section-pages')).toBeNull();
  });

  it('Menu_WithTwoRows_GivesEachItsOwnNameForAScreenReader', () => {
    const names = [...renderSiteBar('clubs').querySelectorAll('nav')].map(nav => nav.getAttribute('aria-label'));
    expect(names).toEqual(['Main', 'Summaries']);
  });

  it('Places_TheMenuKnows_AreTellableFromOnesItDoesNot', () => {
    for (const place of ['home', 'clubs', 'release', 'lookup']) expect(isPlace(place), place).toBe(true);
    for (const place of ['nowhere', 'not-found', '', 'Callsigns']) expect(isPlace(place), place).toBe(false);
  });

  it('SiteBar_AsRendered_LeadsWithTheSiteNameLinkedToTheFrontPage', () => {
    const first = renderSiteBar('timeline').querySelector('a');
    expect(first?.textContent).toBe('UK amateur radio callsigns');
    expect(first?.getAttribute('href')).toBe('index.html');
    expect(first?.classList.contains('brand')).toBe(true);
  });

  it('SiteBar_AsRendered_OffersTheFrontPageOnceRatherThanAlsoAsAHomeLink', () => {
    const hrefs = [...renderSiteBar('timeline').querySelectorAll('a')].map(a => a.getAttribute('href'));
    expect(hrefs.filter(h => h === 'index.html')).toEqual(['index.html']);
  });

  it('SiteBar_OnTheFrontPage_MarksTheSiteNameAndNoOtherLinkAsCurrent', () => {
    const current = [...renderSiteBar('home').querySelectorAll('a[aria-current]')];
    expect(current.map(a => a.textContent)).toEqual(['UK amateur radio callsigns']);
  });

  it('SiteBar_AsRendered_HoldsOnlyLinksInItsNavSoNoSeparatorIsReadOut', () => {
    for (const nav of renderSiteBar('timeline').querySelectorAll('nav')) {
      expect(nav.children.length).toBeGreaterThan(1);
      expect([...nav.children].filter(c => c.tagName !== 'A')).toEqual([]);
    }
  });

  it('SiteBar_OnAPageWithNoLookupOfItsOwn_OffersOneThatSendsTheCallsignToTheLookupPage', () => {
    const bar = renderSiteBar('timeline');
    const forms = [...bar.querySelectorAll('form')];
    expect(forms).toHaveLength(1);
    const form = forms[0];
    expect(form.getAttribute('action')).toBe('callsign.html');
    expect(form.getAttribute('method')).toBe('get');
    expect(form.getAttribute('role')).toBe('search');
    // The lookup page reads the callsign from ?c=, as the front page's form sends it.
    const inputs = [...form.querySelectorAll('input')];
    expect(inputs.map(i => i.getAttribute('name'))).toEqual(['c']);
    expect(form.querySelector('button[type="submit"]')?.textContent).toBe('Look up');
  });

  it('SiteBar_LookupForm_NamesItsBoxWithAVisibleLabelAndAnIdNoPageFormUses', () => {
    // The front page and the lookup page each hold a form whose box is #csq.
    // The header's box must not share that id, or a label would name the wrong one.
    const form = renderSiteBar('timeline').querySelector('form');
    const input = form?.querySelector('input');
    const label = form?.querySelector('label');
    expect(label?.textContent).toBe('Callsign');
    expect(input?.getAttribute('id')).toBeTruthy();
    expect(label?.getAttribute('for')).toBe(input?.getAttribute('id'));
    expect(input?.getAttribute('id')).not.toBe('csq');
  });

  it('SiteBar_OnTheFrontPageAndOnTheLookupPage_LeavesTheLookupToThePagesOwnForm', () => {
    expect(renderSiteBar('home').querySelector('form')).toBeNull();
    expect(renderSiteBar('lookup').querySelector('form')).toBeNull();
  });

  it('SiteBar_AsRendered_CarriesNoIdentityStripBesideTheSiteName', () => {
    const bar = renderSiteBar('timeline');
    expect(bar.querySelector('.topbar')).toBeNull();
    expect(bar.textContent).not.toContain('callsign-record');
    expect(bar.textContent).not.toContain('register mirror');
  });

  it('Footer_AsRendered_SaysInOneSentenceWhoDoesNotRunTheSite', () => {
    const text = renderFooter().textContent ?? '';
    expect(text).toContain('Not run by Ofcom');
    expect(text).toContain('For a licensing decision, ask Ofcom.');
    expect(text).not.toContain('callsign-record');
    expect(text).not.toContain('claim ledger');
  });

  it('Footer_OnEveryPage_SaysTheFilesAreOfcomsCopyrightAndLinksToTheTermsForReuse', () => {
    // Ofcom lets its files be copied if its copyright is acknowledged.
    const foot = renderFooter();
    expect(foot.textContent).toContain('Ofcom’s files are © Ofcom.');
    expect(foot.querySelector('a')?.getAttribute('href')).toBe('using-the-data.html');
  });

  it('Footer_OnEveryPage_LinksToAFormForReportingAMistake', () => {
    const report = [...renderFooter().querySelectorAll('a')].find(a => a.textContent === 'Report a mistake on GitHub');
    const address = new URL(report?.getAttribute('href') ?? '');
    expect(address.origin + address.pathname).toBe('https://github.com/MysterAitch/amateur-callsigns-file-watch/issues/new');
    // GitHub shows an empty issue, and no error, for a form that is not there.
    expect(fs.existsSync(path.join('.github', 'ISSUE_TEMPLATE', address.searchParams.get('template') ?? ''))).toBe(true);
    expect(address.searchParams.get('template')).toMatch(/\.yml$/);
  });

  it('Footer_GivenTheFigures_SaysHowManyPublicationsAreHeldAndUpToWhen', () => {
    expect(renderFooter(FACTS).querySelector('.chip')?.textContent).toBe('66 Ofcom publications, up to 22 September 2026');
  });

  it('Footer_GivenNoFigures_LeavesThatLineOutAndKeepsTheRest', () => {
    const [withFigures, without] = [renderFooter(FACTS), renderFooter(null)];
    expect(without.querySelector('.chip')).toBeNull();
    withFigures.querySelector('.chip')?.remove();
    expect(without.outerHTML).toBe(withFigures.outerHTML);
  });

  it('Footer_AsRendered_IsByteForByteItsPinnedMarkup', () => {
    expectPinnedMarkup('shell-footer', renderFooter(FACTS).outerHTML);
  });

  it('MountInto_WhenThePlaceholderIsAbsent_DoesNothing', () => {
    document.body.replaceChildren();
    expect(() => mountInto('no-such-placeholder', renderFooter())).not.toThrow();
    expect(document.body.children.length).toBe(0);
  });

  it('MountInto_WhenThePlaceholderExists_ReplacesItsFallbackContent', () => {
    const host = document.createElement('div');
    host.id = 'site-foot';
    host.textContent = 'fallback';
    document.body.replaceChildren(host);
    mountInto('site-foot', renderFooter());
    expect(host.textContent).not.toContain('fallback');
    expect(host.querySelector('footer.sitefoot')).not.toBeNull();
  });
});
