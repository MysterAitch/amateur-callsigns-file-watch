import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { JSDOM } from 'jsdom';
import { assertNonEmpty } from '../testing/non-vacuity.ts';
import {
  buildRootDiscovery,
  rootDiscoveryUrls,
  renderRootSitemap,
  renderRobots,
  SITE_INDEXABLE,
} from './build-root-discovery.ts';
import { entryPage, htmlPage } from './render/page.ts';

// Root discovery files for the v1 launch (issue #921): the slim root sitemap +
// robots.txt that advertise the v1 pages now owning the deploy root,
// distinct from the preserved /v0/sitemap.xml. Test names follow
// Subject_Scenario_Outcome.

const BASE = 'https://example.test/mirror';

const V1_DIR = path.join('site', 'v1');

function htmlPagesIn(dir: string): string[] {
  return assertNonEmpty(fs.readdirSync(dir).filter(name => name.endsWith('.html')).sort(), `the pages in ${dir}`);
}

// A deploy root holding the committed v1 pages, as the deploy's copy step leaves it.
function deployRoot(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'root-discovery-'));
  for (const page of htmlPagesIn(V1_DIR)) fs.copyFileSync(path.join(V1_DIR, page), path.join(dir, page));
  return dir;
}

// Every robots directive a served page carries, read from the parsed document.
function robotsDirectives(dir: string, page: string): (string | null)[] {
  const { document } = new JSDOM(fs.readFileSync(path.join(dir, page), 'utf8')).window;
  return [...document.querySelectorAll('head > meta[name="robots"]')].map(meta => meta.getAttribute('content'));
}

function pagesServedWith(dir: string, directive: string): string[] {
  return htmlPagesIn(dir).filter(page => robotsDirectives(dir, page).join() === directive);
}

function build(indexable?: boolean): { dir: string; sitemap: string; robots: string } {
  const dir = deployRoot();
  buildRootDiscovery(dir, BASE, indexable);
  return {
    dir,
    sitemap: fs.readFileSync(path.join(dir, 'sitemap.xml'), 'utf8'),
    robots: fs.readFileSync(path.join(dir, 'robots.txt'), 'utf8'),
  };
}

describe('root discovery files', { tags: ['unit'] }, () => {
  it('RootSitemap_ListsTheV1Urls_AsAbsoluteLocations', () => {
    const urls = rootDiscoveryUrls(BASE);
    expect(urls).toEqual([
      'https://example.test/mirror/',
      'https://example.test/mirror/files.html',
      'https://example.test/mirror/on-this-day.html',
      'https://example.test/mirror/timeline.html',
      'https://example.test/mirror/how-to-get-the-raw-data.html',
      'https://example.test/mirror/glossary.html',
      'https://example.test/mirror/anatomy.html',
    ]);
    const sitemap = renderRootSitemap(BASE);
    for (const url of urls) expect(sitemap).toContain(`<loc>${url}</loc>`);
  });

  it('RootSitemap_WhenAPageEntersTheNav_ItJoinsTheCrawlableUniverse', () => {
    // A nav-advertised page must be discoverable — not silently absent from the
    // sitemap the launch flip advertises. The glossary (issue #930) and the
    // anatomy structure-reference page (issue #931) each enter the nav, so each
    // joins the crawlable universe.
    expect(rootDiscoveryUrls(BASE)).toContain('https://example.test/mirror/glossary.html');
    expect(rootDiscoveryUrls(BASE)).toContain('https://example.test/mirror/anatomy.html');
  });

  it('RootSitemap_LeavesTheV0SitemapAlone_AdvertisingNoV0Urls', () => {
    // The v0 sitemap lives at /v0/sitemap.xml and is built elsewhere; the root
    // sitemap must advertise only the launched v1 front door, no /v0/ deep link.
    const sitemap = renderRootSitemap(BASE);
    expect(sitemap).not.toContain('/v0/');
  });

  it('Robots_WhenSiteNotIndexable_DisallowsEverythingAndOmitsTheSitemapLine', () => {
    // Pre-launch state (the current SITE_INDEXABLE value): withhold the whole
    // site, and never advertise the sitemap.
    const robots = renderRobots(BASE, false);
    expect(robots).toBe('User-agent: *\nDisallow: /\n');
    expect(robots).not.toContain('Sitemap:');
  });

  it('Robots_WhenSiteIndexable_AllowsAndAdvertisesTheSitemap', () => {
    // The launch state, reached by flipping SITE_INDEXABLE — one line, no
    // half-apply: this asserts exactly what the flip must produce.
    const robots = renderRobots(BASE, true);
    expect(robots).toBe('User-agent: *\nAllow: /\nSitemap: https://example.test/mirror/sitemap.xml\n');
  });

  it('SiteIndexable_IsFalsePreLaunch_SoTheDefaultBuildWithholdsTheSite', () => {
    // Launching is a decision (issue #462), so the flag's value is pinned here and
    // the flip edits this line with it. The sitemap is still written pre-launch.
    expect(SITE_INDEXABLE).toBe(false);
    const { dir, robots } = build();
    expect(robots).toBe('User-agent: *\nDisallow: /\n');
    expect(fs.existsSync(path.join(dir, 'sitemap.xml'))).toBe(true);
  });

  it('BuildRootDiscovery_WritesBothFiles_IntoTheDeployRoot', () => {
    const { dir, sitemap, robots } = build();
    expect(fs.existsSync(path.join(dir, 'sitemap.xml'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'robots.txt'))).toBe(true);
    expect(sitemap).toContain('<urlset');
    expect(robots).toContain('User-agent:');
  });

  it('BuildRootDiscovery_BuiltTwiceOverTheSameBase_IsByteIdentical', () => {
    const a = build();
    const b = build();
    expect(fs.readFileSync(path.join(a.dir, 'sitemap.xml')).equals(fs.readFileSync(path.join(b.dir, 'sitemap.xml')))).toBe(true);
    expect(fs.readFileSync(path.join(a.dir, 'robots.txt')).equals(fs.readFileSync(path.join(b.dir, 'robots.txt')))).toBe(true);
  });
});

const V0_SOURCE_DIR = 'site';

// A deploy root whose /v0/ tree holds one page of each kind the deploy puts
// there: a hand-authored page, and one from each generated-page template.
function deployRootWithPreviousVersion(): { dir: string; below: string[] } {
  const dir = deployRoot();
  const pages: [string, string][] = [
    ['v0/statistics.html', fs.readFileSync(path.join(V0_SOURCE_DIR, 'statistics.html'), 'utf8')],
    ['v0/reports/index.html', htmlPage('Reports', 1, ['<p>body</p>'])],
    ['v0/datasets/foi/example/index.html', entryPage('An entry', ['<p>body</p>'])],
  ];
  for (const [rel, html] of pages) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), html);
  }
  return { dir, below: pages.map(([rel]) => rel) };
}

describe('pages below the deploy root (issue #1185)', { tags: ['unit'] }, () => {
  it('PreviousVersionSourcePages_AsCommitted_EachCarryExactlyOneNoindexMeta', () => {
    for (const page of htmlPagesIn(V0_SOURCE_DIR)) {
      expect(robotsDirectives(V0_SOURCE_DIR, page), page).toEqual(['noindex']);
    }
  });

  it.each([
    ['htmlPage', () => htmlPage('A page', 1, ['<p>body</p>'])],
    ['entryPage', () => entryPage('An entry', ['<p>body</p>'])],
  ])('GeneratedPage_FromThe%sTemplate_CarriesExactlyOneNoindexMeta', (_template, render) => {
    const { document } = new JSDOM(render()).window;
    expect([...document.querySelectorAll('head > meta[name="robots"]')].map(meta => meta.getAttribute('content'))).toEqual(['noindex']);
  });

  it.each([
    ['BeforeLaunch', false],
    ['AtLaunch', true],
  ])('PagesBelowTheRoot_%s_AreLeftByteIdenticalAndNoindex', (_scenario, indexable) => {
    const { dir, below } = deployRootWithPreviousVersion();
    const before = below.map(rel => fs.readFileSync(path.join(dir, rel), 'utf8'));
    buildRootDiscovery(dir, BASE, indexable);
    expect(below.map(rel => fs.readFileSync(path.join(dir, rel), 'utf8'))).toEqual(before);
    for (const rel of below) expect(robotsDirectives(dir, rel), rel).toEqual(['noindex']);
  });

  it.each([
    ['NoRobotsMeta', ''],
    ['TwoRobotsMetas', '<meta name="robots" content="noindex"><meta name="robots" content="noindex">'],
    ['AMetaSayingIndex', '<meta name="robots" content="index">'],
    // Text that reads as the meta and is not one to a crawler.
    ['ItsOnlyRobotsMetaInsideAComment', '<!-- <meta name="robots" content="noindex"> -->'],
    ['ItsOnlyRobotsMetaInsideATemplate', '<template><meta name="robots" content="noindex"></template>'],
    // A second directive a crawler reads, spelt so that a search for the first does not see it.
    ['ASecondRobotsMetaSpeltAnotherWay', '<meta name="robots" content="noindex"><meta content="index" name="ROBOTS">'],
    ['ACrawlerSpecificMetaBesideIt', '<meta name="robots" content="noindex"><meta name="googlebot" content="index">'],
  ])('Build_WhenAPageBelowTheRootCarries%s_FailsNamingThePageAndWritesNothing', (_scenario, replacement) => {
    const { dir } = deployRootWithPreviousVersion();
    const rel = 'v0/datasets/foi/example/index.html';
    const file = path.join(dir, rel);
    const html = fs.readFileSync(file, 'utf8');
    expect(html).toContain('<meta name="robots" content="noindex">');
    fs.writeFileSync(file, html.replace('<meta name="robots" content="noindex">', replacement));
    expect(() => buildRootDiscovery(dir, BASE, true)).toThrow(/v0\/datasets\/foi\/example\/index\.html/);
    expect(fs.existsSync(path.join(dir, 'sitemap.xml'))).toBe(false);
    expect(pagesServedWith(dir, 'index')).toEqual([]);
  });

  it('Build_WhenSeveralPagesBelowTheRootAreExposed_NamesEveryOne', () => {
    const { dir } = deployRootWithPreviousVersion();
    for (const rel of ['v0/added.html', 'v0/series/deep/added.html']) {
      fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      fs.writeFileSync(path.join(dir, rel), '<!DOCTYPE html><html><head><title>t</title></head><body></body></html>');
    }
    expect(() => buildRootDiscovery(dir, BASE, false)).toThrow(/v0\/added\.html[\s\S]*v0\/series\/deep\/added\.html/);
  });

  it('Build_WhenAnExposedPageBelowTheRootHasAnotherHtmlExtension_NamesIt', () => {
    const { dir } = deployRootWithPreviousVersion();
    for (const rel of ['v0/OLD.HTML', 'v0/older.htm', 'v0/oldest.xhtml']) {
      fs.writeFileSync(path.join(dir, rel), '<!DOCTYPE html><html><head><title>t</title></head><body></body></html>');
    }
    expect(() => buildRootDiscovery(dir, BASE, false)).toThrow(/v0\/OLD\.HTML[\s\S]*v0\/older\.htm\n[\s\S]*v0\/oldest\.xhtml/);
  });

  it('Build_OverATreeWithPagesBelowTheRoot_ReportsHowManyItChecked', () => {
    const { dir, below } = deployRootWithPreviousVersion();
    expect(buildRootDiscovery(dir, BASE, false)).toBe(below.length);
  });

  it('Build_WhenPagesBelowTheRootAreExpectedAndThereAreNone_IsRefused', () => {
    // The deploy always has the previous version below the root, so none found
    // there means the step was pointed at the wrong tree or run too early.
    expect(() => buildRootDiscovery(deployRoot(), BASE, false, { expectPagesBelowRoot: true })).toThrow(/no pages below/);
    expect(buildRootDiscovery(deployRoot(), BASE, false)).toBe(0);
  });
});

describe('per-page indexability', { tags: ['unit'] }, () => {
  it('ServedPages_BeforeLaunch_AreByteIdenticalToTheCommittedPagesAndAllNoindex', () => {
    const { dir } = build(false);
    for (const page of htmlPagesIn(V1_DIR)) {
      expect(robotsDirectives(dir, page), page).toEqual(['noindex']);
      expect(fs.readFileSync(path.join(dir, page)).equals(fs.readFileSync(path.join(V1_DIR, page))), page).toBe(true);
    }
  });

  it('ServedPages_AtLaunch_OnlyTheNotFoundAndLookupPagesStayNoindex', () => {
    const { dir } = build(true);
    expect(pagesServedWith(dir, 'noindex')).toEqual(['404.html', 'callsign.html']);
    expect(pagesServedWith(dir, 'index')).toEqual(htmlPagesIn(V1_DIR).filter(page => page !== '404.html' && page !== 'callsign.html'));
  });

  it('RootSitemap_AtLaunch_ListsExactlyThePagesServedAsIndexable', () => {
    // A sitemap entry whose page says noindex gives a crawler two opposite answers.
    const { dir, sitemap } = build(true);
    const listed = [...sitemap.matchAll(/<loc>https:\/\/example\.test\/mirror\/([^<]*)<\/loc>/g)]
      .map(([, file]) => (file === '' ? 'index.html' : file));
    expect(listed.sort()).toEqual(assertNonEmpty(pagesServedWith(dir, 'index'), 'indexable pages'));
  });

  it('LaunchBuild_RunAgainOverItsOwnOutput_ChangesNothing', () => {
    const { dir } = build(true);
    const first = htmlPagesIn(dir).map(page => fs.readFileSync(path.join(dir, page), 'utf8'));
    buildRootDiscovery(dir, BASE, true);
    expect(htmlPagesIn(dir).map(page => fs.readFileSync(path.join(dir, page), 'utf8'))).toEqual(first);
  });

  it('Build_WhenAPageHasNoDeclaredIntent_FailsNamingThePageAndWritesNothing', () => {
    const dir = deployRoot();
    fs.copyFileSync(path.join(dir, 'glossary.html'), path.join(dir, 'newly-added.html'));
    expect(() => buildRootDiscovery(dir, BASE, true)).toThrow(/newly-added\.html/);
    expect(fs.existsSync(path.join(dir, 'sitemap.xml'))).toBe(false);
    expect(pagesServedWith(dir, 'index')).toEqual([]);
  });

  it('Build_WhenADeclaredPageDoesNotExist_FailsNamingThePage', () => {
    const dir = deployRoot();
    fs.rmSync(path.join(dir, 'timeline.html'));
    expect(() => buildRootDiscovery(dir, BASE, true)).toThrow(/timeline\.html/);
  });

  it.each([
    ['NoRobotsMeta', ''],
    ['TwoRobotsMetas', '<meta name="robots" content="noindex">\n<meta name="robots" content="noindex">'],
    ['AnUnrecognisedDirective', '<meta name="robots" content="none">'],
  ])('Build_WhenAPageCarries%s_FailsNamingThePageAndWritesNothing', (_scenario, replacement) => {
    const dir = deployRoot();
    const file = path.join(dir, 'glossary.html');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('<meta name="robots" content="noindex">', replacement));
    expect(() => buildRootDiscovery(dir, BASE, true)).toThrow(/glossary\.html/);
    expect(fs.existsSync(path.join(dir, 'sitemap.xml'))).toBe(false);
    expect(pagesServedWith(dir, 'index')).toEqual([]);
  });
});
