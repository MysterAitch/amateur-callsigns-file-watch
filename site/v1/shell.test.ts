// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { renderSiteBar, renderBreadcrumb, renderFooter, mountInto } from './shell.js';
import { expectPinnedMarkup } from '../../src/testing/pinned-markup.ts';

// The chrome every v1 page shares: the header bar, the breadcrumb, and the
// footer. It is built in the browser only, so no build output shows what it
// emits; the serialised form is pinned here instead. Test names follow
// Subject_Scenario_Outcome.

const FACTS = { date: '22 September 2026', count: 66 };

describe('v1 shell - the chrome as rendered', { tags: ['ui'] }, () => {
  it('SiteBar_OnTheTimelinePage_IsByteForByteItsPinnedMarkup', () => {
    expectPinnedMarkup('shell-site-bar', renderSiteBar('timeline', FACTS).outerHTML);
  });

  it('SiteBar_OnTheTimelinePage_MarksThatJourneyAndNoOtherAsCurrent', () => {
    const current = [...renderSiteBar('timeline', FACTS).querySelectorAll('nav a[aria-current]')];
    expect(current.map(a => a.getAttribute('href'))).toEqual(['timeline.html']);
  });

  it('SiteBar_OnAPageOutsideTheJourneys_MarksNoJourneyAsCurrent', () => {
    const bar = renderSiteBar('not-a-journey', FACTS);
    expect(bar.querySelectorAll('nav a').length).toBeGreaterThan(0);
    expect(bar.querySelector('nav a[aria-current]')).toBeNull();
  });

  it('SiteBar_AsRendered_LeadsWithTheSiteNameLinkedToTheFrontPage', () => {
    const first = renderSiteBar('timeline', FACTS).querySelector('a');
    expect(first?.textContent).toBe('UK amateur radio callsigns');
    expect(first?.getAttribute('href')).toBe('index.html');
    expect(first?.classList.contains('brand')).toBe(true);
  });

  it('SiteBar_AsRendered_OffersTheFrontPageOnceRatherThanAlsoAsAHomeLink', () => {
    const hrefs = [...renderSiteBar('timeline', FACTS).querySelectorAll('a')].map(a => a.getAttribute('href'));
    expect(hrefs.filter(h => h === 'index.html')).toEqual(['index.html']);
  });

  it('SiteBar_OnTheFrontPage_MarksTheSiteNameAndNoOtherLinkAsCurrent', () => {
    const current = [...renderSiteBar('home', FACTS).querySelectorAll('a[aria-current]')];
    expect(current.map(a => a.textContent)).toEqual(['UK amateur radio callsigns']);
  });

  it('SiteBar_AsRendered_HoldsOnlyLinksInItsNavSoNoSeparatorIsReadOut', () => {
    const nav = renderSiteBar('timeline', FACTS).querySelector('nav');
    const children = [...(nav?.children ?? [])];
    expect(children.length).toBeGreaterThan(1);
    expect(children.filter(c => c.tagName !== 'A')).toEqual([]);
  });

  it('SiteBar_OnAPageWithNoLookupOfItsOwn_OffersOneThatSendsTheCallsignToTheLookupPage', () => {
    const bar = renderSiteBar('timeline', FACTS);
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
    const form = renderSiteBar('timeline', FACTS).querySelector('form');
    const input = form?.querySelector('input');
    const label = form?.querySelector('label');
    expect(label?.textContent).toBe('Callsign');
    expect(input?.getAttribute('id')).toBeTruthy();
    expect(label?.getAttribute('for')).toBe(input?.getAttribute('id'));
    expect(input?.getAttribute('id')).not.toBe('csq');
  });

  it('SiteBar_OnTheFrontPageAndOnTheLookupPage_LeavesTheLookupToThePagesOwnForm', () => {
    expect(renderSiteBar('home', FACTS).querySelector('form')).toBeNull();
    expect(renderSiteBar('lookup', FACTS).querySelector('form')).toBeNull();
  });

  it('SiteBar_AsRendered_OffersTheLookupAsAFormAndNotAlsoAsALink', () => {
    for (const page of ['home', 'lookup', 'timeline']) {
      const hrefs = [...renderSiteBar(page, FACTS).querySelectorAll('nav a')].map(a => a.getAttribute('href'));
      expect(hrefs, page).not.toContain('callsign.html');
    }
  });

  it('SiteBar_AsRendered_CarriesNoIdentityStripBesideTheSiteName', () => {
    const bar = renderSiteBar('timeline', FACTS);
    expect(bar.querySelector('.topbar')).toBeNull();
    expect(bar.textContent).not.toContain('callsign-record');
    expect(bar.textContent).not.toContain('register mirror');
  });

  it('Footer_AsRendered_SaysInOneSentenceWhoDoesNotRunTheSite', () => {
    const text = renderFooter().textContent ?? '';
    expect(text).toContain('Not run by Ofcom');
    expect(text).not.toContain('callsign-record');
    expect(text).not.toContain('claim ledger');
  });

  it('SiteBar_GivenNoFacts_OmitsTheChipAndKeepsTheRest', () => {
    const bar = renderSiteBar('home', null);
    expect(bar.querySelector('.chip')).toBeNull();
    expectPinnedMarkup('shell-site-bar-no-chip', bar.outerHTML);
  });

  it('Breadcrumb_GivenATrail_LinksEveryCrumbButTheLast', () => {
    const nav = renderBreadcrumb([{ label: 'home', href: 'index.html' }, { label: 'lookup', href: 'callsign.html' }, { label: 'M7ABC', href: 'callsign.html?c=M7ABC' }]);
    expect([...nav.querySelectorAll('a')].map(a => a.getAttribute('href'))).toEqual(['index.html', 'callsign.html']);
    expect(nav.querySelector('b')?.textContent).toBe('M7ABC');
    expectPinnedMarkup('shell-breadcrumb', nav.outerHTML);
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

  it('Footer_AsRendered_IsByteForByteItsPinnedMarkup', () => {
    expectPinnedMarkup('shell-footer', renderFooter().outerHTML);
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
