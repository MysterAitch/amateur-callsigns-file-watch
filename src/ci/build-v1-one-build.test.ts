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
    expect(read('index.html')).toBe(`<!doctype html><link rel="stylesheet" href="shell.css?build=${build}">${preloads(build, 'copy.js', 'el.js')}<script type="module" src="home.js?build=${build}"></script><p>src="home.js"</p>`);
  });

  // Left to find them for itself, a browser asks for a script only once it has
  // read the one that imports it, and waits its turn for each.
  const preloads = (build: string, ...files: string[]): string => files.map(file => `<link rel="modulepreload" href="${file}?build=${build}">\n`).join('');

  it('Page_WhenItsScriptImportsOthersInTurn_NamesThemAllOnceSoTheyAreAskedForTogether', () => {
    smallSite();
    // Three deep, with one reached twice and a loop back to the start.
    write('copy.js', "import './el.js';\nimport './words.js';\nexport const COPY = 1;\n");
    write('words.js', "import './home.js';\nexport { el } from './el.js';\n");
    const { build } = stampOneBuild(root);
    expect(read('index.html')).toContain(`${preloads(build, 'copy.js', 'el.js', 'words.js')}<script type="module"`);
    expect(read('index.html').match(/modulepreload/g)).toHaveLength(3);
  });

  it('Page_WhenAScriptIsLoadedOnlyOnDemand_DoesNotAskForItUnlessThePageItselfNamesIt', () => {
    smallSite();
    write('late.js', "import './deep.js';\n");
    write('deep.js', 'export const deep = 1;\n');
    expect(stampOneBuild(root).build).toBeTruthy();
    expect(read('index.html')).not.toMatch(/late\.js|deep\.js/);

    smallSite();
    write('late.js', "import './deep.js';\n");
    write('index.html', read('index.html').replace('<script', '<link rel="modulepreload" href="late.js"><script'));
    const { build } = stampOneBuild(root);
    expect(read('index.html')).toContain(`<link rel="modulepreload" href="late.js?build=${build}">${preloads(build, 'deep.js', 'copy.js', 'el.js')}<script`);
  });

  it('Page_WithNoScriptOfItsOwn_IsGivenNoneToAskFor', () => {
    smallSite();
    write('plain.html', '<!doctype html><link rel="stylesheet" href="shell.css"><p>Words.</p>');
    const { build } = stampOneBuild(root);
    expect(read('plain.html')).toBe(`<!doctype html><link rel="stylesheet" href="shell.css?build=${build}"><p>Words.</p>`);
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
    const onDemand = [...read('callsign-page.js').matchAll(new RegExp(`import\\(\`\\./\\$\\{SHARED_MODULE_BASE\\}([^\`]+\\?build=${build})\`\\)`, 'g'))].map(m => m[1]);
    expect(onDemand).toHaveLength(5);
    // A lookup always needs those five, so its page asks for them at the start,
    // and for each script once.
    const asked = [...read('callsign.html').matchAll(/<link rel="modulepreload" href="([^"]+)"/g)].map(m => m[1]);
    expect(asked).toEqual(expect.arrayContaining(onDemand));
    expect(new Set(asked).size).toBe(asked.length);
    // Everything a listed script imports outright is listed too: nothing is left to find.
    for (const file of asked) {
      const imports = [...read(file.replace(/\?.*/, '')).matchAll(/^(?:import|export)\b[^;]*?from '\.\/([^']+)'/gm)].map(m => m[1]);
      expect([...asked, `callsign-page.js?build=${build}`], file).toEqual(expect.arrayContaining(imports));
    }
  });
});
