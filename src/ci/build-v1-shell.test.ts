import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { JSDOM } from 'jsdom';
import { humaniseIsoDate, datedFactsFromHoldings, stampRecordFacts, shellPage, buildV1Shell } from './build-v1-shell.ts';
import { V1_COPY } from '../../site/v1/copy.js';

// The header and the footer, written into every page at the site's root. The
// figures here are invented, and in none of the source, so a pass cannot come
// from the defaults committed in record-facts.js. Test names follow
// Subject_Scenario_Outcome.

const PAGE = (place: string): string => `<!DOCTYPE html><html><head>
<meta charset="utf-8">
<script type="module" src="a-page.js"></script>
</head><body>
<div id="sitebar">
<!-- v1-header: ${place} -->
<!-- /v1-header -->
</div>
<main id="main">the page</main>
<div id="sitefooter">
<!-- v1-footer -->
<!-- /v1-footer -->
</div>
</body></html>`;
const FACTS = { date: '16 March 2027', count: 4323 };
const FACTS_JS = "export const RECORD_FACTS = { date: '1 January 2000', count: 1 };\n";
const HOLDINGS = { count: 4323, latestYear: 2027, latestDateIso: '2027-03-16' };

const read = (html: string): Document => new JSDOM(html).window.document;
const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();

function site(pages: Record<string, string>, holdings: object = HOLDINGS): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v1-shell-'));
  fs.writeFileSync(path.join(dir, 'holdings.json'), JSON.stringify(holdings));
  fs.writeFileSync(path.join(dir, 'record-facts.js'), FACTS_JS);
  for (const [name, html] of Object.entries(pages)) fs.writeFileSync(path.join(dir, name), html);
  return dir;
}

describe('the date and count in the footer',{ tags: ['unit'] }, () => {
  it('HumaniseIsoDate_FullDate_RendersDayMonthYear_MonthOnlyReturnsNull', () => {
    expect(humaniseIsoDate('2026-06-23')).toBe('23 June 2026');
    expect(humaniseIsoDate('2026-06')).toBeNull();
  });

  it('DatedFactsFromHoldings_FullNewestDate_HumanisesItWithTheCount', () => {
    expect(datedFactsFromHoldings({ count: 65, latestDateIso: '2026-06-23', latestYear: 2026 }))
      .toEqual({ date: '23 June 2026', count: 65 });
  });

  it('DatedFactsFromHoldings_MonthOnlyNewestVintage_FallsBackToTheYearNeverAFabricatedDay', () => {
    expect(datedFactsFromHoldings({ count: 40, latestDateIso: null, latestYear: 2025 }))
      .toEqual({ date: '2025', count: 40 });
  });

  it('DatedFactsFromHoldings_NoDatesAtAll_DegradesToAnHonestBlankNotABareDash', () => {
    expect(datedFactsFromHoldings({ count: 0, latestDateIso: null, latestYear: null }))
      .toEqual({ date: '(date not recorded)', count: 0 });
  });

  it('StampRecordFacts_RewritesTheSingleLiteral_ToTheDerivedFacts', () => {
    const { js, replaced } = stampRecordFacts(FACTS_JS, { date: '23 June 2026', count: 65 });
    expect(replaced).toBe(1);
    expect(js).toBe('export const RECORD_FACTS = { date: "23 June 2026", count: 65 };\n');
  });
});

describe('the header and footer of one page', { tags: ['unit'] }, () => {
  it('Page_InAPlaceInTheHeader_IsMarkedThereAndNowhereElse', () => {
    const doc = read(shellPage(PAGE('timeline'), FACTS, 'a page'));
    const current = [...doc.querySelectorAll('header.sitebar [aria-current="page"]')].map((a) => a.getAttribute('href'));
    expect(current).toEqual(['timeline.html']);
    expect(doc.querySelectorAll('nav.journeys a')).toHaveLength(3);
    expect(doc.querySelector('header.sitebar form')?.getAttribute('action')).toBe('callsign.html');
  });

  it('Page_WithAPlace_StatesTheFiguresGivenAndNotTheCommittedOnes', () => {
    const chip = read(shellPage(PAGE('files'), FACTS, 'a page')).querySelector('footer .chip');
    expect(norm(chip?.textContent)).toBe('4323 Ofcom publications, up to 16 March 2027');
    expect(chip?.getAttribute('title')).toContain('16 March 2027');
  });

  it('CallsignPage_AsBuilt_IsMarkedInTheMenuAndLeavesTheLookupFormToThePage', () => {
    const doc = read(shellPage(PAGE('lookup'), FACTS, 'a page'));
    expect([...doc.querySelectorAll('[aria-current="page"]')].map(a => a.getAttribute('href'))).toEqual(['callsign.html']);
    expect(doc.querySelector('header form')).toBeNull();
    expect(doc.querySelector('footer .chip')).not.toBeNull();
  });

  it('NotFoundPage_AsServed_DoesNotSayHowManyFilesAreHeld', () => {
    const doc = read(shellPage(PAGE('not-found'), FACTS, 'a page'));
    expect(doc.querySelector('.chip')).toBeNull();
    expect(doc.querySelectorAll('nav.journeys a')).toHaveLength(3);
    expect(doc.querySelector('header form')).not.toBeNull();
  });

  it('Page_WhateverItsPlace_EndsWithTheFooterAndKeepsItsOwnContent', () => {
    const doc = read(shellPage(PAGE('home'), FACTS, 'a page'));
    expect(norm(doc.querySelector('#sitefooter footer')?.textContent))
      .toBe(`4323 Ofcom publications, up to 16 March 2027${V1_COPY.footer.line}${V1_COPY.footer.owner} ${V1_COPY.footer.reuse}${V1_COPY.footer.report}`);
    expect(doc.querySelector('main')?.textContent).toBe('the page');
  });

  it('Page_WrittenTwice_IsTheSameToTheByte_AndTakesTheNewFigures', () => {
    const once = shellPage(PAGE('files'), FACTS, 'a page');
    expect(shellPage(once, FACTS, 'a page')).toBe(once);
    expect(shellPage(once, { date: '1 April 2028', count: 9 }, 'a page')).not.toContain('4323');
  });

  it.each([
    ['PlaceThatIsNoPartOfTheSite', PAGE('nowhere'), /"nowhere" is not a place in the site/],
    ['NoHeaderPlace', PAGE('files').replace('<!-- v1-header: files -->', ''), /header/],
    ['TwoHeaderPlaces', PAGE('files').replace('<main', '<!-- v1-header: home --><!-- /v1-header --><main'), /header/],
    ['HeaderNeverClosed', PAGE('files').replace('<!-- /v1-header -->', ''), /header/],
    ['NoFooterPlace', PAGE('files').replace('<!-- v1-footer -->', ''), /footer/],
    ['FooterNeverClosed', PAGE('files').replace('<!-- /v1-footer -->', ''), /footer/],
  ])('Page_With%s_IsRefusedRatherThanServedWithoutItsNavigation', (_what, page, why) => {
    expect(() => shellPage(page, FACTS, 'the page about it')).toThrow(why);
    expect(() => shellPage(page, FACTS, 'the page about it')).toThrow(/the page about it/);
  });
});

describe('the scripts a page may run', { tags: ['unit'] }, () => {
  const policies = (html: string): (string | null)[] =>
    [...read(html).querySelectorAll('meta[http-equiv="Content-Security-Policy"]')].map(meta => meta.getAttribute('content'));

  it('Page_AsServed_AllowsOnlyScriptsFromItsOwnSite_AndSaysSoBeforeAnyScript', () => {
    // A browser applies the rule only to what comes after it in the page.
    const served = shellPage(PAGE('files'), FACTS, 'a page');
    expect(policies(served)).toEqual(["script-src 'self'; object-src 'none'; base-uri 'self'"]);
    const head = [...read(served).head.children].map(node => node.tagName);
    expect(head).toEqual(['META', 'META', 'SCRIPT']);
  });

  it('Page_WrittenTwice_HasTheRuleOnce', () => {
    expect(policies(shellPage(shellPage(PAGE('files'), FACTS, 'a page'), FACTS, 'a page'))).toHaveLength(1);
  });

  it('NotFoundPage_WhichSetsItsOwnBaseAddress_IsAllowedTo', () => {
    // It is served at any address, however deep, and finds its stylesheets and
    // links by a base address. A rule that refused every base would break it.
    const page = fs.readFileSync('site/v1/404.html', 'utf8');
    expect(read(page).querySelector('base')).not.toBeNull();
    expect(policies(shellPage(page, FACTS, '404.html'))[0]).toContain("base-uri 'self'");
  });

  // The browser would not run these, and would say so only in its console.
  it.each([
    ['AScriptWrittenInIt', PAGE('files').replace('</main>', '<script>document.title = "x";</script></main>'), /script/],
    ['AnEventHandlerAttribute', PAGE('files').replace('<main', '<main onclick="go()"'), /onclick/],
    ['AScriptFromAnotherSite', PAGE('files').replace('src="a-page.js"', 'src="https://elsewhere.example/a.js"'), /elsewhere\.example/],
    ['NoPlaceForTheRule', PAGE('files').replace('<meta charset="utf-8">', ''), /charset/],
  ])('Page_With%s_IsRefused', (_what, page, why) => {
    expect(() => shellPage(page, FACTS, 'the page about it')).toThrow(why);
    expect(() => shellPage(page, FACTS, 'the page about it')).toThrow(/the page about it/);
  });
});

describe('every page at the root of the site', { tags: ['unit'] }, () => {
  it('Site_FromItsHoldings_HasTheFiguresInEveryPageAndInTheScript', () => {
    const dir = site({ 'index.html': PAGE('home'), 'file-open-data-2027-03-16.html': PAGE('release') });
    const { facts, pages } = buildV1Shell(dir);
    expect(facts).toEqual(FACTS);
    expect(pages).toEqual(['file-open-data-2027-03-16.html', 'index.html']);
    for (const page of pages) {
      expect(norm(read(fs.readFileSync(path.join(dir, page), 'utf8')).querySelector('footer .chip')?.textContent), page).toBe('4323 Ofcom publications, up to 16 March 2027');
    }
    expect(fs.readFileSync(path.join(dir, 'record-facts.js'), 'utf8')).toContain('date: "16 March 2027", count: 4323');
  });

  it('Site_WithAPageThatHasNoPlaceForAHeader_StopsTheBuildAndChangesNothing', () => {
    // A page added and not marked would otherwise ship with no way off it.
    const dir = site({ 'index.html': PAGE('home'), 'new.html': '<!DOCTYPE html><html><body>new</body></html>' });
    expect(() => buildV1Shell(dir)).toThrow(/new\.html/);
    expect(fs.readFileSync(path.join(dir, 'index.html'), 'utf8')).toBe(PAGE('home'));
  });

  it('Site_WithNoPagesYet_StopsTheBuild', () => {
    expect(() => buildV1Shell(site({}))).toThrow(/no pages/);
  });

  it('Site_WithNoFactsScript_StopsTheBuild', () => {
    const dir = site({ 'index.html': PAGE('home') });
    fs.rmSync(path.join(dir, 'record-facts.js'));
    expect(() => buildV1Shell(dir)).toThrow(/record-facts\.js not found/);
  });

  it('Site_WhoseHoldingsHaveNoCount_StopsTheBuildRatherThanStampingNaN', () => {
    expect(() => buildV1Shell(site({ 'index.html': PAGE('home') }, { ...HOLDINGS, count: 'lots' }))).toThrow(/no finite count/);
  });
});
