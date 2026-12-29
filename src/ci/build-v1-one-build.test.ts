import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { deployV1SharedModules } from './build-v1-shared-modules.ts';
import { stampOneBuild } from './build-v1-one-build.ts';

// A browser keeps each script for ten minutes on its own clock, so just after a
// deploy a page could run new scripts beside old ones (issue #1236).
describe('every script of a page comes from one build (issue #1236)', { tags: ['unit'] }, () => {
  let root: string;
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'one-build-')); });
  afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

  const write = (name: string, text: string): void => { fs.writeFileSync(path.join(root, name), text); };
  const read = (name: string): string => fs.readFileSync(path.join(root, name), 'utf8');
  const smallSite = (copy = 'export const COPY = 1;\n'): void => {
    write('index.html', '<!doctype html><link rel="stylesheet" href="shell.css"><script type="module" src="home.js"></script><p>src="home.js"</p>');
    write('shell.css', 'p { color: red }');
    write('home.js', "import { COPY } from './copy.js';\nexport { el } from './el.js';\nconst BASE = './';\nexport const later = () => import(`./${BASE}late.js`);\n// see './copy.js'\nexport const said = \"./copy.js\" + COPY;\n");
    write('copy.js', copy);
    write('el.js', 'export const el = 1;\n');
    write('late.js', "import './el.js';\n");
  };

  it('Page_WhenStamped_AsksForItsScriptsAndStylesByBuild', () => {
    smallSite();
    const { build } = stampOneBuild(root);
    expect(build).toMatch(/^[0-9a-f]{10}$/);
    expect(read('index.html')).toBe(`<!doctype html><link rel="stylesheet" href="shell.css?build=${build}"><script type="module" src="home.js?build=${build}"></script><p>src="home.js"</p>`);
  });

  it('Script_WhenStamped_ImportsEveryOtherScriptFromTheSameBuild_AndNothingElseInItChanges', () => {
    smallSite();
    const { build } = stampOneBuild(root);
    expect(read('home.js')).toBe(`import { COPY } from './copy.js?build=${build}';\nexport { el } from './el.js?build=${build}';\nconst BASE = './';\nexport const later = () => import(\`./\${BASE}late.js?build=${build}\`);\n// see './copy.js'\nexport const said = "./copy.js" + COPY;\n`);
    expect(read('late.js')).toBe(`import './el.js?build=${build}';\n`);
  });

  it('Build_WhenAnyScriptChanges_IsAnotherBuild_AndIsTheSameWhenNoneDoes', () => {
    smallSite();
    const first = stampOneBuild(root).build;
    smallSite();
    expect(stampOneBuild(root).build).toBe(first);
    smallSite('export const COPY = 2;\n');
    expect(stampOneBuild(root).build).not.toBe(first);
  });

  it('Page_WhenItsWordsChangeAndNoScriptDoes_KeepsTheBuildSoNothingIsFetchedAgain', () => {
    smallSite();
    const first = stampOneBuild(root).build;
    smallSite();
    write('index.html', read('index.html').replace('<p>', '<p>New. '));
    expect(stampOneBuild(root).build).toBe(first);
  });

  it('Site_WhenStampedTwice_IsRefused', () => {
    smallSite();
    stampOneBuild(root);
    expect(() => stampOneBuild(root)).toThrow(/already/);
  });

  it('Script_WhenItImportsWhatIsNotServed_IsRefusedAndNothingIsWritten', () => {
    smallSite();
    write('late.js', "import './gone.js';\n");
    const before = read('index.html');
    expect(() => stampOneBuild(root)).toThrow(/late\.js.*gone\.js/);
    expect(read('index.html')).toBe(before);
  });

  it('Script_WhenAnImportCannotBeRead_IsRefused', () => {
    smallSite();
    write('late.js', 'export const load = (name) => import(name);\n');
    expect(() => stampOneBuild(root)).toThrow(/late\.js.*import/);
  });

  it('Stylesheet_WhenItImportsAnother_IsRefused', () => {
    smallSite();
    write('shell.css', '@import "tokens.css";');
    expect(() => stampOneBuild(root)).toThrow(/shell\.css.*@import/);
  });

  it('Site_WhenItHasNoPages_IsRefused', () => {
    expect(() => stampOneBuild(root)).toThrow(/no pages/);
  });

  // The site as it is served, less what the other steps write into its pages.
  it('RealSite_WhenStamped_EveryScriptAndStyleAPageCanReachCarriesTheBuild', () => {
    for (const name of fs.readdirSync('site/v1').filter(f => /\.(?:html|css)$/.test(f) || (f.endsWith('.js') && !f.includes('.test.')))) {
      fs.copyFileSync(path.join('site/v1', name), path.join(root, name));
    }
    deployV1SharedModules('site', root);
    const { build } = stampOneBuild(root);

    const names = fs.readdirSync(root);
    const pages = names.filter(name => name.endsWith('.html'));
    expect(pages.length).toBeGreaterThan(10);
    for (const page of pages) {
      const addresses = [...read(page).matchAll(/<(?:script|link rel="stylesheet")[^>]* (?:src|href)="([^"]+)"/g)].map(m => m[1]);
      expect(addresses.length, page).toBeGreaterThan(1);
      for (const address of addresses) expect(address, page).toContain(`?build=${build}`);
    }
    // Asked with a pattern, not the parser the step uses, so that a kind of
    // import the parser walk missed would show here.
    for (const script of names.filter(name => name.endsWith('.js'))) {
      const code = read(script).replace(/\/\*[\s\S]*?\*\//g, '');
      const left = [...code.matchAll(/(?:from|import)\s*\(?\s*['"`]([^'"`]*\.js)['"`]/g)].map(m => m[1]);
      expect(left, script).toEqual([]);
    }
    expect(read('callsign-page.js').match(new RegExp(`import\\(\`[^\`]+\\?build=${build}\`\\)`, 'g'))).toHaveLength(5);
  });
});
