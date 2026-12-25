/**
 * Finds, by parsing the source, the two kinds of code whose answer depends on
 * an ordering nobody pinned (issue #1065, ADR 0010's consequences):
 *
 *  - host-collated comparisons: `localeCompare` called without a locale, which
 *    sorts by whatever collation the host happens to have;
 *  - positional reads: a field taken from a row, or a name taken from a header,
 *    by a fixed position, which means something else when the publisher
 *    reorders the columns.
 *
 * It uses the TypeScript checker rather than a text search, because a text
 * search cannot tell `a[0]` on a row from `a[0]` on a [key, count] pair, count
 * a call's arguments, or skip a comment.
 */

import * as path from 'path';
import ts from 'typescript';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

export interface OrderingSite {
  file: string;
  line: number;
  text: string;
}

export interface OrderingSites {
  hostCollated: OrderingSite[];
  positional: OrderingSite[];
}

// The separators a row is split on. Other splits (lines, paths, words) do not
// produce columns.
const FIELD_DELIMITERS = [',', '\t', '|'];

// Names that say a value is a row or a header, for the values whose origin
// cannot be followed (a parameter, or a call into another function).
const ROW_VALUE_NAME = /^(row|cells|fields|columns|headers?)$/i;
const ROW_FUNCTION_NAME = /(row|cells|fields|csvline)/i;

// Array methods that hand the same row on, possibly with fields changed.
const PASS_THROUGH_METHODS = new Set(['map', 'filter', 'slice', 'concat', 'toSorted']);

function toRepoPath(fileName: string): string {
  return path.relative(REPO_ROOT, fileName).split(path.sep).join('/');
}

// The files the main TypeScript project covers, tests and declarations left
// out: src/, and the site/ modules that src/ imports.
function isScanned(repoPath: string): boolean {
  return /^(src|site)\//.test(repoPath) && !/(\.test|\.d)\.ts$/.test(repoPath);
}

function unwrap(node: ts.Expression): ts.Expression {
  let current = node;
  while (
    ts.isParenthesizedExpression(current) || ts.isAsExpression(current)
    || ts.isNonNullExpression(current) || ts.isSatisfiesExpression(current)
  ) current = current.expression;
  // `split(',') ?? []` is still the split.
  if (ts.isBinaryExpression(current) && current.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) {
    return unwrap(current.left);
  }
  return current;
}

function fixedPosition(node: ts.Expression, checker: ts.TypeChecker): boolean {
  return checker.getTypeAtLocation(node).isNumberLiteral()
    || (ts.isPrefixUnaryExpression(node) && ts.isNumericLiteral(node.operand));
}

export function findOrderingSites(program: ts.Program): OrderingSites {
  const checker = program.getTypeChecker();

  const elementType = (type: ts.Type): ts.Type | undefined => {
    const array = checker.getNonNullableType(type);
    if (!checker.isArrayType(array) || checker.isTupleType(array)) return undefined;
    return checker.getTypeArguments(array as ts.TypeReference)[0];
  };
  const isStrings = (type: ts.Type): boolean => {
    const element = elementType(type);
    return element !== undefined && checker.typeToString(checker.getNonNullableType(element)) === 'string';
  };
  // A table: an array of arrays of strings, whose elements are rows.
  const isTable = (type: ts.Type): boolean => {
    const element = elementType(type);
    return element !== undefined && isStrings(element);
  };

  // Whether a loop variable or callback parameter stands for each row of a
  // table in turn: `for (const r of rows)`, `rows.map(r => ...)`. Pairs written
  // out in the loop itself are not a table: their order is there to be read.
  const isEachRowOfATable = (declaration: ts.Node): boolean => {
    const isTableValue = (node: ts.Expression): boolean =>
      !ts.isArrayLiteralExpression(unwrap(node)) && isTable(checker.getTypeAtLocation(node));
    if (ts.isVariableDeclaration(declaration)) {
      const loop = declaration.parent.parent;
      return ts.isForOfStatement(loop) && isTableValue(loop.expression);
    }
    if (!ts.isParameter(declaration)) return false;
    const call = declaration.parent.parent;
    return ts.isCallExpression(call) && ts.isPropertyAccessExpression(call.expression)
      && isStrings(checker.getTypeAtLocation(declaration))
      && isTableValue(call.expression.expression);
  };

  // `seen` stops a value defined in terms of itself from recursing for ever.
  const isRow = (expression: ts.Expression, seen = new Set<ts.Node>()): boolean => {
    const node = unwrap(expression);
    if (seen.has(node)) return false;
    seen.add(node);

    if (ts.isIdentifier(node)) {
      if (ROW_VALUE_NAME.test(node.text)) return true;
      const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration;
      if (declaration === undefined) return false;
      if (ts.isVariableDeclaration(declaration) && declaration.initializer !== undefined) {
        return isRow(declaration.initializer, seen);
      }
      return isEachRowOfATable(declaration);
    }
    if (ts.isElementAccessExpression(node)) {
      return isTable(checker.getTypeAtLocation(node.expression));
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (ts.isIdentifier(callee)) {
        return ROW_FUNCTION_NAME.test(callee.text) && isStrings(checker.getTypeAtLocation(node));
      }
      if (!ts.isPropertyAccessExpression(callee)) return false;
      const argument = node.arguments.at(0);
      const literal = argument !== undefined && ts.isStringLiteralLike(argument) ? argument.text : undefined;
      const method = callee.name.text;
      if (method === 'split') return literal !== undefined && FIELD_DELIMITERS.includes(literal);
      // The names of a parsed record's columns, in file order.
      if (method === 'keys') return callee.expression.getText() === 'Object';
      // The cells of an HTML table row.
      if (method === 'querySelectorAll') return literal !== undefined && /\bt[dh]\b/.test(literal);
      return PASS_THROUGH_METHODS.has(method) && isRow(callee.expression, seen);
    }
    return false;
  };

  const sites: OrderingSites = { hostCollated: [], positional: [] };
  for (const sourceFile of program.getSourceFiles()) {
    const file = toRepoPath(sourceFile.fileName);
    if (!isScanned(file)) continue;
    const siteAt = (node: ts.Node): OrderingSite => ({
      file,
      line: sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1,
      text: node.getText(sourceFile).replace(/\s+/g, ' '),
    });
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
        const method = node.expression.name.text;
        if (method === 'localeCompare' && node.arguments.length < 2) sites.hostCollated.push(siteAt(node));
        const [index] = node.arguments;
        if (method === 'at' && index !== undefined && fixedPosition(index, checker) && isRow(node.expression.expression)) {
          sites.positional.push(siteAt(node));
        }
      }
      if (ts.isElementAccessExpression(node) && fixedPosition(node.argumentExpression, checker) && isRow(node.expression)) {
        sites.positional.push(siteAt(node));
      }
      if ((ts.isVariableDeclaration(node) || ts.isParameter(node)) && ts.isArrayBindingPattern(node.name)
        && (node.initializer !== undefined ? isRow(node.initializer) : isEachRowOfATable(node))) {
        sites.positional.push(siteAt(node));
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }
  return sites;
}

function projectOptions(): ts.ParsedCommandLine {
  const configPath = path.join(REPO_ROOT, 'tsconfig.json');
  const parsed = ts.getParsedCommandLineOfConfigFile(configPath, {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: diagnostic => {
      throw new Error(`${configPath}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')}`);
    },
  });
  if (parsed === undefined) throw new Error(`${configPath} could not be read`);
  return parsed;
}

// The repository's own source, as the typecheck sees it.
export function repositoryProgram(): ts.Program {
  const { fileNames, options } = projectOptions();
  // Test files are not scanned; declaration files are what the rest resolves against.
  return ts.createProgram(fileNames.filter(name => !name.endsWith('.test.ts')), options);
}

// One module held in memory, checked under the repository's own options, for
// showing what the scan does and does not report.
export function programOf(sourceText: string): ts.Program {
  const { options } = projectOptions();
  const fileName = path.join(REPO_ROOT, 'src', 'in-memory-sample.ts').split(path.sep).join('/');
  const host = ts.createCompilerHost(options);
  const readFromDisk = host.getSourceFile.bind(host);
  host.getSourceFile = (name, languageVersion, ...rest) => name === fileName
    ? ts.createSourceFile(name, sourceText, languageVersion, true)
    : readFromDisk(name, languageVersion, ...rest);
  return ts.createProgram([fileName], options, host);
}
