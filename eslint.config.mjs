// Type-aware lint (issue #15's linter slot). The high-value rules for this
// codebase are the async-correctness ones - no-floating-promises especially:
// the orchestrator is async end-to-end and a dropped promise means a silently
// skipped notification or state save.
import tseslint from 'typescript-eslint';
import globals from 'globals';
import { noUnseenCharacters } from './src/ci/lint/no-unseen-characters.ts';

// Rules written for this repository. Each rule's rationale is in its own file.
const localPlugin = {
  rules: {
    'no-unseen-characters': noUnseenCharacters,
  },
};

// Parse-safety boundary (#812): `JSON.parse(...) as SomeType` lets tsc and
// type-aware lint both stay silent while a null/string/array reaches a field
// access downstream and throws unlocated - the assertion tells the compiler
// to trust a shape nothing has checked. The fix is always the same shape:
// `const parsed: unknown = JSON.parse(...)` (a type ANNOTATION, which does
// not suppress checking, rather than an assertion, which does) followed by a
// runtime guard (see src/shared/json-shape.ts) and only then an earned cast.
//
// Two selectors, not one: TypeScript has two assertion syntaxes over the same
// AST shape (both wrap the call in `.expression`) - `JSON.parse(...) as T`
// (TSAsExpression) and the angle-bracket `<T>JSON.parse(...)` (TSTypeAssertion,
// legal in a plain .ts file with no JSX). Banning only the former leaves the
// latter as an unflagged escape hatch to the exact same defect.
const jsonParseAssertionMessage =
  'Do not assert the shape of JSON.parse output - assign to `const x: unknown = JSON.parse(...)` and validate the shape before use (see src/shared/json-shape.ts). A cast here defeats both tsc and type-aware lint.';
const noAssertedJsonParseRules = [
  {
    selector: "TSAsExpression[expression.callee.object.name='JSON'][expression.callee.property.name='parse']",
    message: jsonParseAssertionMessage,
  },
  {
    selector: "TSTypeAssertion[expression.callee.object.name='JSON'][expression.callee.property.name='parse']",
    message: jsonParseAssertionMessage,
  },
];

// `expect(row?.querySelector(...)).not.toBeNull()` passes when `row` itself was
// never found: the chain gives undefined, which is not null. A test of the
// claim ledger's link to the glossary passed that way with the whole page read
// as empty.
//
// Only a check against null is banned. `.not.toBe('')` and the like have the
// same gap, but can sit beside an assertion that the parent was found, and
// `.toBeUndefined()` on a chain can mean "absent either way" on purpose.
const missingParentMessage =
  'This passes when the thing before `?.` is missing, because undefined is not null. Use `.toBeTruthy()`, or a check of the value itself.';
const missingParentCall = "[callee.object.property.name='not'][callee.object.object.callee.name='expect'][callee.object.object.arguments.0.type='ChainExpression']";
const noMissingParentRules = [
  {
    selector: `CallExpression[callee.property.name='toBeNull']${missingParentCall}`,
    message: missingParentMessage,
  },
  {
    selector: `CallExpression[callee.property.name='toBe'][arguments.0.raw='null']${missingParentCall}`,
    message: missingParentMessage,
  },
];

// The rules shared between the node-side pipeline (src/) and the browser
// runtime (site/): both are type-checked (the latter via checkJs + JSDoc,
// #530) so the same rules apply to both equally.
const sharedTypeAwareRules = {
  // any is forbidden (issue #40): caught values are unknown, narrowed via
  // errorMessage()/type guards. A legitimately unavoidable any needs a
  // single-line disable pragma with a justification comment.
  '@typescript-eslint/no-explicit-any': 'error',
  '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true, allowBoolean: true }],
  // Shared, not per-tree: applied to src/ alone it left two assertions in a
  // site/ test unreported while lint stayed green (lint-config.test.ts).
  // A JSDoc cast in a .js file is neither selector's node and is not covered.
  'no-restricted-syntax': ['error', ...noAssertedJsonParseRules, ...noMissingParentRules],
  // Shared for the same reason. Exercised per tree by
  // src/ci/lint/no-unseen-characters.test.ts.
  'local/no-unseen-characters': 'error',
};

export default tseslint.config(
  {
    ignores: ['dist/', 'node_modules/', 'archive/', 'docs/', '*.mjs'],
  },
  ...tseslint.configs.recommendedTypeChecked,
  {
    plugins: { local: localPlugin },
  },
  {
    // The node-side pipeline (src/): one tsc program (tsconfig.json), so
    // typescript-eslint's project service can auto-discover it per file.
    files: ['src/**/*.ts'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      ...sharedTypeAwareRules,
      // Disagrees with tsc about csv-parse assertion necessity - tsc wins.
      '@typescript-eslint/no-unnecessary-type-assertion': 'off',
    },
  },
  {
    // The browser runtime (site/), everything except the worker scripts: a
    // second, DOM-scoped tsc program (tsconfig.site.json, issue #464/#530).
    // It is a differently-named, non-referenced tsconfig, so the project
    // service (which only auto-discovers files literally named tsconfig.json)
    // cannot find it - the classic explicit `project` path is used instead.
    // Test files (site/**/*.test.ts) and global.d.ts share this program (the
    // tsconfig's include is site/**/*), so they get the same rules as the
    // .js modules, matching how src/**/*.test.ts get no special treatment.
    files: ['site/**/*.js', 'site/**/*.ts'],
    ignores: ['site/sw.js', 'site/v1/sw.js', 'site/database-worker.js'],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.site.json'],
        projectService: false,
        tsconfigRootDir: import.meta.dirname,
      },
      globals: globals.browser,
    },
    rules: sharedTypeAwareRules,
  },
  {
    // site/sw.js: the service-worker global scope, its own tsc program
    // (tsconfig.site-worker.json) for the same reason it cannot share a
    // program with the DOM-scoped one (see that tsconfig for the lib clash).
    files: ['site/sw.js', 'site/v1/sw.js'],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.site-worker.json'],
        projectService: false,
        tsconfigRootDir: import.meta.dirname,
      },
      globals: globals.serviceworker,
    },
    rules: sharedTypeAwareRules,
  },
  {
    // The database worker: the same program as the service workers, with the
    // globals of an ordinary worker.
    files: ['site/database-worker.js'],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.site-worker.json'],
        projectService: false,
        tsconfigRootDir: import.meta.dirname,
      },
      globals: globals.worker,
    },
    rules: sharedTypeAwareRules,
  },
);
