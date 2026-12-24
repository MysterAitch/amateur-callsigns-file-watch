import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assertNonEmpty } from '../../src/testing/non-vacuity.ts';

// One construction primitive (issue #966; ADR 0022). The v1 surface grew
// several module-local helpers all called `el` but taking (tag, cls, txt),
// against the foundation's (tag, attrs, ...children). Two helpers sharing a
// name and disagreeing about their second argument fail in opposite ways: a
// class string handed to the foundation throws, but an attributes object handed
// to a local helper quietly becomes a class of "[object Object]". And only the
// foundation carries the guards on element categories, attribute names and URL
// schemes. So a second `el` is refused here rather than left to review.

const V1 = path.join('site', 'v1');

// Modules still carrying a local helper, awaiting their own migration. This
// list only shrinks: a module is removed when it moves to the foundation, and
// the test below fails if one is listed that no longer needs to be.
const AWAITING_MIGRATION: readonly string[] = [
  'callsign-sections.js',
  'glossary-sections.js',
  'glossary.js',
  'home-sections.js',
  'shell.js',
];

const DEFINES_EL = /^\s*(?:export\s+)?(?:(?:const|let|var)\s+el\s*=|function\s+el\s*\()/m;
const IMPORTS_EL = /^\s*import\s*\{([^}]*)\}\s*from\s*'([^']+)'/gm;

function v1Modules(): string[] {
  return assertNonEmpty(
    fs.readdirSync(V1).filter(name => name.endsWith('.js')).sort(),
    'v1 modules',
  );
}

function read(name: string): string {
  return fs.readFileSync(path.join(V1, name), 'utf8');
}

describe('v1 has one el() construction primitive', { tags: ['unit'] }, () => {
  it('ElHelper_AcrossTheV1Modules_IsDefinedOnlyByTheFoundationAndTheModulesAwaitingMigration', () => {
    const defining = v1Modules().filter(name => DEFINES_EL.test(read(name)));
    expect(defining).toEqual(['el.js', ...AWAITING_MIGRATION].sort());
  });

  it('ElHelper_WhereverItIsImported_ComesFromTheFoundationAndNowhereElse', () => {
    const offenders: string[] = [];
    let importsSeen = 0;
    for (const name of v1Modules()) {
      for (const match of read(name).matchAll(IMPORTS_EL)) {
        const names = (match[1] ?? '').split(',').map(part => part.trim().split(/\s+as\s+/)[0]);
        if (!names.includes('el')) continue;
        importsSeen += 1;
        if (match[2] !== './el.js') offenders.push(`${name} imports el from ${match[2] ?? ''}`);
      }
    }
    expect(importsSeen).toBeGreaterThan(0);
    expect(offenders).toEqual([]);
  });

  it('DefinitionPattern_GivenEachFormALocalHelperHasTaken_RecognisesIt', () => {
    for (const source of [
      'const el = (tag, cls, txt) => {',
      'export const el = (tag, cls, txt) => {',
      'function el(tag) {',
      '  export function el (tag) {',
      'let el = make();',
    ]) {
      expect(DEFINES_EL.test(source), source).toBe(true);
    }
    for (const source of ['const elements = [];', 'const label = el("span");', '// const el = old', 'const fillEl = el("div");']) {
      expect(DEFINES_EL.test(source), source).toBe(false);
    }
  });
});
