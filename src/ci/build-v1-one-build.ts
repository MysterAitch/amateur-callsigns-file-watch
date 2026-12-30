/**
 * Ties every script and stylesheet a page loads to one build (issue #1236).
 *
 * The host lets a browser keep each file for ten minutes, each on its own clock
 * and under a name that does not change. Just after a deploy a page could so run
 * a new script beside an old one it imports, fail, and drop to its served form.
 * Here each address, in the pages and in the scripts' own imports, is given
 * `?build=<id>`. A browser keeps `copy.js?build=a` and `copy.js?build=b` apart,
 * so a page asks for one set.
 *
 * The id comes from the contents of the scripts and stylesheets, not from the
 * commit, so a deploy that changes none of them costs a reader no new fetch.
 *
 * What it does not do: the old set is not kept on the host. A page kept from
 * before the deploy asks for the old id, and is sent the new file for any script
 * the browser no longer holds. The JSON files the scripts read are not covered.
 *
 * Every import must carry the id, because a script loaded under two addresses
 * runs twice. So an import this cannot read is refused, not skipped.
 *
 * It also names in each page, as a `modulepreload` link, every script that the
 * page's own scripts import, however many steps away. A browser otherwise learns of
 * each only from the one before it, and waits for an answer at every step. A script
 * imported on demand is left out, unless the page's source names it in such a link.
 *
 * Usage: node src/ci/build-v1-one-build.ts <deployRootDir>
 */

import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse, type DefaultTreeAdapterTypes } from 'parse5';
import ts from 'typescript';

/** An address a file loads: where it ends, and how it is loaded. */
interface Address {
  at: number;
  file: string;
  // 'always' for what the browser fetches of itself, whose own imports it must
  // fetch too; 'on demand' for an import() call; 'style' for a stylesheet.
  loaded: 'always' | 'on demand' | 'style';
  // Where the tag that holds it starts, for a page's own script.
  tag?: number;
}

const bare = (file: string): string => file.replace(/^\.\//, '');

const insertAll = (text: string, additions: { at: number; text: string }[]): string =>
  [...additions].sort((a, b) => b.at - a.at).reduce((out, { at, text: added }) => out.slice(0, at) + added + out.slice(at), text);

// Where each import in a script ends, just before its closing quote.
function importsIn(name: string, source: string): Address[] {
  const tree = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const found: Address[] = [];
  const add = (specifier: ts.Expression, loaded: Address['loaded']): void => {
    const end = specifier.getEnd() - 1;
    if (ts.isStringLiteral(specifier) || ts.isNoSubstitutionTemplateLiteral(specifier)) {
      found.push({ at: end, file: specifier.text, loaded });
    } else if (ts.isTemplateExpression(specifier) && specifier.head.text === './' && specifier.templateSpans.length === 1) {
      // `./${BASE}callsign.js`, where BASE is the root these files are served from.
      found.push({ at: end, file: `./${specifier.templateSpans[0].literal.text}`, loaded });
    } else {
      throw new Error(`build-v1-one-build: ${name} has an import whose address cannot be read: ${specifier.getText()}`);
    }
  };
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined) add(node.moduleSpecifier, 'always');
    else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) add(node.arguments[0], 'on demand');
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

// Where each script and stylesheet address in a page ends.
function assetsIn(name: string, html: string): Address[] {
  const found: Address[] = [];
  const visit = (node: DefaultTreeAdapterTypes.Node): void => {
    if ('attrs' in node) {
      const attribute = node.tagName === 'script' ? 'src' : 'href';
      const value = node.attrs.find(attr => attr.name === attribute)?.value;
      const rel = node.attrs.find(attr => attr.name === 'rel')?.value;
      if (value !== undefined && (node.tagName === 'script' || (node.tagName === 'link' && (rel === 'stylesheet' || rel === 'modulepreload')))) {
        const at = node.sourceCodeLocation?.attrs?.[attribute]?.endOffset;
        if (at === undefined || !/["']/.test(html[at - 1])) throw new Error(`build-v1-one-build: ${name} has an address with no quotes around it: ${value}`);
        const tag = node.tagName === 'script' ? node.sourceCodeLocation?.startOffset : undefined;
        found.push({ at: at - 1, file: value, loaded: rel === 'stylesheet' ? 'style' : 'always', ...(tag === undefined ? {} : { tag }) });
      }
    }
    if ('childNodes' in node) node.childNodes.forEach(visit);
  };
  visit(parse(html, { sourceCodeLocationInfo: true }));
  return found;
}

// The scripts a browser must fetch for a page beyond those the page names, the
// nearest first.
function furtherScripts(page: Address[], importsOf: ReadonlyMap<string, Address[]>): string[] {
  const named = page.filter(({ loaded }) => loaded === 'always').map(({ file }) => bare(file));
  const met = new Set(named);
  // A set walks what is added to it while it is being walked.
  for (const script of met) {
    for (const { file, loaded } of importsOf.get(script) ?? []) if (loaded === 'always') met.add(bare(file));
  }
  return [...met].slice(new Set(named).size);
}

export function stampOneBuild(root: string): { build: string; files: number } {
  const names = fs.readdirSync(root).sort();
  const assets = names.filter(name => /\.(?:js|css)$/.test(name));
  const pages = names.filter(name => name.endsWith('.html'));
  if (pages.length === 0) throw new Error(`build-v1-one-build: no pages in ${root}`);

  const served = new Set(assets);
  const hash = crypto.createHash('sha256');
  const found: { name: string; text: string; addresses: Address[] }[] = [];
  for (const name of [...assets, ...pages]) {
    const text = fs.readFileSync(path.join(root, name), 'utf8');
    if (!name.endsWith('.html')) hash.update(`${name}\0${text}\0`);
    if (name.endsWith('.css')) {
      if (text.includes('@import')) throw new Error(`build-v1-one-build: ${name} has an @import, which would not carry the build`);
      continue;
    }
    const addresses = name.endsWith('.js') ? importsIn(name, text) : assetsIn(name, text);
    for (const { file } of addresses) {
      if (file.includes('?build=')) throw new Error(`build-v1-one-build: ${name} already carries a build: ${file}`);
      if (!served.has(bare(file))) throw new Error(`build-v1-one-build: ${name} loads ${file}, which is not served beside it`);
    }
    if (addresses.length > 0) found.push({ name, text, addresses });
  }

  // Written only once every file has been read and accepted.
  const build = hash.digest('hex').slice(0, 10);
  const importsOf = new Map(found.filter(({ name }) => name.endsWith('.js')).map(({ name, addresses }) => [name, addresses]));
  for (const { name, text, addresses } of found) {
    const additions = addresses.map(({ at }) => ({ at, text: `?build=${build}` }));
    const firstScript = addresses.find(({ tag }) => tag !== undefined)?.tag;
    if (firstScript !== undefined) {
      const links = furtherScripts(addresses, importsOf).map(file => `<link rel="modulepreload" href="${file}?build=${build}">\n`);
      additions.push({ at: firstScript, text: links.join('') });
    }
    fs.writeFileSync(path.join(root, name), insertAll(text, additions));
  }
  return { build, files: found.length };
}

if (import.meta.main) {
  const [root] = process.argv.slice(2).filter(a => a.trim().length > 0);
  if (root === undefined) {
    console.error('usage: build-v1-one-build.ts <deployRootDir>');
    process.exit(1);
  }
  const { build, files } = stampOneBuild(root);
  console.log(`one build: ${files} pages and scripts in ${root} load build ${build}`);
}
