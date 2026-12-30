/**
 * Finds, by parsing the source, the places that read or rewrite markup with a
 * pattern in place of a parser (issue #993):
 *
 *  - a regular expression that holds a tag, an attribute with its quote, or a
 *    run up to the next angle bracket;
 *  - a string handed to `replace`, `replaceAll`, or `split` that holds one.
 *
 * Such a pattern fails where its author does not look. One guard refused every
 * angle bracket in a title to protect a pattern that only broke on a much rarer
 * shape, so ordinary titles would have failed the build (#986).
 *
 * It sees a pattern written where it is used or named by a constant. One put
 * together from parts that each look harmless is not seen, nor is a search
 * with `indexOf`.
 */

import * as fs from 'fs';
import * as path from 'path';
import ts from 'typescript';

export interface HtmlPatternSite { line: number; text: string }

const TAG = /<(?:\\?\/)?(?:[a-z!]|\(|\[a-z)/i;
const ATTRIBUTE = /\b(?:href|src|id|class|content|name|title|style|data-[a-z-]+|aria-[a-z-]+)=\\?["']/i;
const RUN_TO_BRACKET = /\[\^[^\]]*[<>][^\]]*\]/;
const REWRITES = new Set(['replace', 'replaceAll', 'split']);

// `(?<name>` and `(?<!` open a group, and are no tag.
const isMarkup = (text: string): boolean => {
  const plain = text.replace(/\(\?<(?:[=!]|\w+>)/g, '(');
  return TAG.test(plain) || ATTRIBUTE.test(plain);
};
const isMarkupPattern = (text: string): boolean => isMarkup(text) || RUN_TO_BRACKET.test(text);

export function htmlPatternSites(file: string, source: string): HtmlPatternSite[] {
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('.js') ? ts.ScriptKind.JS : ts.ScriptKind.TS);
  const sites: HtmlPatternSite[] = [];
  const found = (node: ts.Node): void => {
    sites.push({ line: parsed.getLineAndCharacterOfPosition(node.getStart()).line + 1, text: node.getText() });
  };
  const visit = (node: ts.Node): void => {
    if (ts.isRegularExpressionLiteral(node)) {
      // Without its own slashes: in `/</g` the closing one is no part of a tag.
      if (isMarkupPattern(node.text.slice(1, node.text.lastIndexOf('/')))) found(node);
    } else if ((ts.isNewExpression(node) || ts.isCallExpression(node)) && node.expression.getText() === 'RegExp') {
      const pattern = node.arguments?.[0];
      if (pattern !== undefined && isMarkupPattern(pattern.getText())) found(pattern);
    } else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && REWRITES.has(node.expression.name.text)) {
      const sought = node.arguments.at(0);
      if (sought !== undefined && (ts.isStringLiteralLike(sought) || ts.isTemplateExpression(sought)) && isMarkup(sought.getText())) found(sought);
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  return sites;
}

/** Every script of the build and the site, by path from the root; tests, declarations, and copies of others' code left out. */
export function scriptsToRead(root: string): string[] {
  const scripts = ['src', 'site'].flatMap(top => fs.readdirSync(path.join(root, top), { recursive: true, encoding: 'utf8' })
    .map(file => `${top}/${file.split(path.sep).join('/')}`));
  return scripts.filter(file => /\.(?:ts|js|mjs)$/.test(file) && !/(?:\.test|\.d)\.ts$/.test(file) && !/(?:^|\/)vendor\//.test(file)).sort();
}
