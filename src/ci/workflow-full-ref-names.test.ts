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
// workflow, including steps no harness executes.
//
// Comment lines are not read: they may name the short form to explain it.

const WORKFLOW_DIR = path.join(process.cwd(), '.github', 'workflows');

// A short remote-branch name used as a git revision: origin/<name> at the start
// of a quoted or bare word, or the format that prints short names.
const SHORT_REMOTE_NAME = /(^|[\s"'(=.])origin\/[A-Za-z$]|%\(refname:short\)/;

function shortRemoteNames(text: string): string[] {
  return text.split('\n')
    .map((line, index) => ({ line, number: index + 1 }))
    .filter(({ line }) => !line.trimStart().startsWith('#'))
    .filter(({ line }) => SHORT_REMOTE_NAME.test(line))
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

  it('Workflows_AsCommitted_NameNoRemoteBranchByItsShortName', () => {
    const files = assertNonEmpty(
      fs.readdirSync(WORKFLOW_DIR).filter((name) => /\.ya?ml$/.test(name)).sort(),
      'workflow files',
    );

    const found = files.flatMap((name) =>
      shortRemoteNames(fs.readFileSync(path.join(WORKFLOW_DIR, name), 'utf8')).map((hit) => `${name}:${hit}`));

    expect(found).toEqual([]);
  });
});
