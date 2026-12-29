import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { assertNonEmpty } from '../testing/non-vacuity.ts';

// Test names follow Subject_Scenario_Outcome per project convention.
//
// Workflows name remote branches in full (refs/remotes/origin/main), never by
// a short name (origin/main). Git reads a short name as a tag before it reads
// it as a remote branch, and the key that pushes data branches can push tags,
// so a short name lets a tag stand in for the branch in whatever is being
// judged. What that did to the data sweep is executed in
// data-sweep-workflow-behaviour.test.ts; this holds the whole class, in every
// workflow, and in the actions and shell scripts beside them, including steps no
// harness executes. It reads text, so a name put together from parts in some
// way not listed below still passes, and so does one in TypeScript.
//
// Comment lines are not read: they may name the short form to explain it.

const GITHUB_DIR = path.join(process.cwd(), '.github');

const SHORT_REMOTE_NAMES: readonly RegExp[] = [
  // origin/<name> anywhere but after a slash, a letter, or a dash.
  /(^|[^\w/-])origin\/[A-Za-z$]/,
  // The same with the remote in a variable: $remote/main, ${BASE_REMOTE}/main.
  /\$\{?\w*remote\w*\}?\//i,
  // The commands that print short names, for a later command to read.
  /%\(\w+:(?:short|lstrip|rstrip|strip)\b/,
  /--abbrev-ref\b/,
  /\bsymbolic-ref\b.*\s--short\b/,
  /\bgit branch\b.*\s(?:-r|-a|--remotes|--all)\b/,
];

function shortRemoteNames(text: string): string[] {
  return text.split('\n')
    .map((line, index) => ({ line, number: index + 1 }))
    .filter(({ line }) => !line.trimStart().startsWith('#'))
    .filter(({ line }) => SHORT_REMOTE_NAMES.some((shape) => shape.test(line)))
    .map(({ line, number }) => `${number}: ${line.trim()}`);
}

describe('workflows name remote branches in full', { tags: ['unit'] }, () => {
  it('ShortRemoteNames_OnConstructedLines_FindsTheShortFormsAndPassesTheFullOnes', () => {
    const text = [
      'git diff "origin/main...$ref"',
      'git rev-list origin/$GITHUB_BASE_REF..HEAD',
      "git for-each-ref --format='%(refname:short)' refs/remotes/origin/data/*",
      'git diff "refs/remotes/origin/main...$ref"',
      "git fetch origin '+refs/heads/data/*:refs/remotes/origin/data/*'",
      'git push origin --delete "$branch"',
      '# a comment may say origin/main',
    ].join('\n');

    expect(shortRemoteNames(text).map((found) => found.split(':')[0])).toEqual(['1', '2', '3']);
  });

  it.each([
    ['after a caret', 'git rev-list "$ref" ^origin/main'],
    ['after a colon', 'git fetch . "$ref:origin/main"'],
    ['after a plus', 'git fetch . +origin/main:refs/heads/x'],
    ['inside braces', 'git diff {origin/main,"$ref"}'],
    ['after a comma', 'git diff {"$ref",origin/main}'],
    ['inside backquotes', 'base=`git rev-parse HEAD`;git diff `echo x`origin/main'],
    ['the remote held in a variable', 'git diff "$remote/main...$ref"'],
    ['the remote held in a braced variable', 'git diff "${BASE_REMOTE}/main...$ref"'],
    ['part of the name stripped', "git for-each-ref --format='%(refname:lstrip=2)' refs/remotes"],
    ['a short upstream name', "git for-each-ref --format='%(upstream:short)' refs/heads"],
    ['an abbreviated name', 'git rev-parse --abbrev-ref "$ref"'],
    ['a short symbolic name', 'git symbolic-ref --short refs/remotes/origin/HEAD'],
    ['a listing of remote branches', 'git branch -r --contains "$ref"'],
    ['a listing of every branch', 'git branch --all'],
  ])('ShortRemoteNames_WithAShortName_%s_FindsIt', (_where, line) => {
    expect(shortRemoteNames(line)).toEqual([`1: ${line}`]);
  });

  it.each([
    ['a forced full name', "git fetch origin '+refs/heads/main:refs/remotes/origin/main'"],
    ['a full name after a caret', 'git rev-list "$ref" ^refs/remotes/origin/main'],
    ['full names printed', "git for-each-ref --format='%(refname)' refs/remotes/origin"],
    ['a full symbolic name', 'git symbolic-ref HEAD'],
    ['a new local branch', 'git branch -m report-refresh'],
    ['an address', 'curl https://github.com/origin/main'],
  ])('ShortRemoteNames_WithNoShortName_%s_PassesIt', (_what, line) => {
    expect(shortRemoteNames(line)).toEqual([]);
  });

  it('WhatRunsInABuild_AsCommitted_NamesNoRemoteBranchByItsShortName', () => {
    const files = assertNonEmpty(
      fs.readdirSync(GITHUB_DIR, { recursive: true, encoding: 'utf8' }).filter((name) => /\.(?:ya?ml|sh)$/.test(name)).sort(),
      'workflow, action, and script files',
    );
    // One of each kind, so that a folder moved elsewhere is noticed.
    for (const kind of [/^workflows\b/, /^actions\b/, /^scripts\b/]) expect(files.some((name) => kind.test(name)), String(kind)).toBe(true);

    const found = files.flatMap((name) =>
      shortRemoteNames(fs.readFileSync(path.join(GITHUB_DIR, name), 'utf8')).map((hit) => `${name}:${hit}`));

    expect(found).toEqual([]);
  });
});
