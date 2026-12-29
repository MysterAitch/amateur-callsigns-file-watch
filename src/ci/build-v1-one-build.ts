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
 * Usage: node src/ci/build-v1-one-build.ts <deployRootDir>
 */

import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse, type DefaultTreeAdapterTypes } from 'parse5';
import ts from 'typescript';

interface Insertion { at: number; file: string }

const insertAll = (text: string, insertions: Insertion[], addition: string): string =>
  [...insertions].sort((a, b) => b.at - a.at).reduce((out, { at }) => out.slice(0, at) + addition + out.slice(at), text);

// Where each import in a script ends, just before its closing quote.
function importsIn(name: string, source: string): Insertion[] {
  const tree = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const found: Insertion[] = [];
  const add = (specifier: ts.Expression): void => {
    const end = specifier.getEnd() - 1;
    if (ts.isStringLiteral(specifier) || ts.isNoSubstitutionTemplateLiteral(specifier)) {
      found.push({ at: end, file: specifier.text });
    } else if (ts.isTemplateExpression(specifier) && specifier.head.text === './' && specifier.templateSpans.length === 1) {
      // `./${BASE}callsign.js`, where BASE is the root these files are served from.
      found.push({ at: end, file: `./${specifier.templateSpans[0].literal.text}` });
    } else {
      throw new Error(`build-v1-one-build: ${name} has an import whose address cannot be read: ${specifier.getText()}`);
    }
  };
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined) add(node.moduleSpecifier);
    else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) add(node.arguments[0]);
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

// Where each script and stylesheet address in a page ends.
function assetsIn(name: string, html: string): Insertion[] {
  const found: Insertion[] = [];
  const visit = (node: DefaultTreeAdapterTypes.Node): void => {
    if ('attrs' in node) {
      const attribute = node.tagName === 'script' ? 'src' : 'href';
      const value = node.attrs.find(attr => attr.name === attribute)?.value;
      const rel = node.attrs.find(attr => attr.name === 'rel')?.value;
      if (value !== undefined && (node.tagName === 'script' || (node.tagName === 'link' && (rel === 'stylesheet' || rel === 'modulepreload')))) {
        const at = node.sourceCodeLocation?.attrs?.[attribute]?.endOffset;
        if (at === undefined || !/["']/.test(html[at - 1])) throw new Error(`build-v1-one-build: ${name} has an address with no quotes around it: ${value}`);
        found.push({ at: at - 1, file: value });
      }
    }
    if ('childNodes' in node) node.childNodes.forEach(visit);
  };
  visit(parse(html, { sourceCodeLocationInfo: true }));
  return found;
}

export function stampOneBuild(root: string): { build: string; files: number } {
  const names = fs.readdirSync(root).sort();
  const assets = names.filter(name => /\.(?:js|css)$/.test(name));
  const pages = names.filter(name => name.endsWith('.html'));
  if (pages.length === 0) throw new Error(`build-v1-one-build: no pages in ${root}`);

  const served = new Set(assets);
  const hash = crypto.createHash('sha256');
  const found: { name: string; text: string; insertions: Insertion[] }[] = [];
  for (const name of [...assets, ...pages]) {
    const text = fs.readFileSync(path.join(root, name), 'utf8');
    if (!name.endsWith('.html')) hash.update(`${name}\0${text}\0`);
    if (name.endsWith('.css')) {
      if (text.includes('@import')) throw new Error(`build-v1-one-build: ${name} has an @import, which would not carry the build`);
      continue;
    }
    const insertions = name.endsWith('.js') ? importsIn(name, text) : assetsIn(name, text);
    for (const { file } of insertions) {
      if (file.includes('?build=')) throw new Error(`build-v1-one-build: ${name} already carries a build: ${file}`);
      if (!served.has(file.replace(/^\.\//, ''))) throw new Error(`build-v1-one-build: ${name} loads ${file}, which is not served beside it`);
    }
    if (insertions.length > 0) found.push({ name, text, insertions });
  }

  // Written only once every file has been read and accepted.
  const build = hash.digest('hex').slice(0, 10);
  for (const { name, text, insertions } of found) fs.writeFileSync(path.join(root, name), insertAll(text, insertions, `?build=${build}`));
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
