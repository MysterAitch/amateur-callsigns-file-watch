import { describe, it, expect } from 'vitest';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { satisfiesMinimum } from '../host-status-report.ts';
import { majorOf, parseNodePin } from '../shared/node-pin.ts';
import { assertNonEmpty } from '../testing/non-vacuity.ts';

// .nvmrc is the only exact statement of the Node version. Everything else in the
// repository that names one either reads it or names the major, and is held to
// agree with it here, so that a bump is one file.

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

function read(relative: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relative), 'utf8');
}

function committedPin(): string {
  const pin = parseNodePin(read('.nvmrc'));
  if (pin === null) throw new Error('.nvmrc does not hold one exact version');
  return pin;
}

// Every major a file names in this form.
function majorsIn(relative: string, pattern: RegExp): number[] {
  const found = [...read(relative).matchAll(pattern)].map((match) => Number(match[1]));
  return assertNonEmpty(found, `${relative} matches of ${pattern.source}`);
}

describe('the Node version, wherever it is stated', { tags: ['unit'] }, () => {
  it('CommittedPin_AsTheHostReadsIt_IsOneVersionThatGitCannotGiveCarriageReturns', () => {
    // The host's reader takes one x.y.z and at most one final newline. What it
    // reads is the committed blob, so that is what is asked about: the working
    // file could be right while the blob was not.
    const git = (...args: string[]): string => execFileSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8' });
    expect(git('cat-file', 'blob', ':.nvmrc')).toMatch(/^[0-9]+\.[0-9]+\.[0-9]+\n?$/);
    expect(git('ls-files', '--eol', '.nvmrc')).toMatch(/^i\/lf +w\/lf +attr\/text eol=lf\b/);
    // With these, git turns CRLF into LF when the file is added.
    expect(git('check-attr', 'text', 'eol', '--', '.nvmrc')).toBe('.nvmrc: text: set\n.nvmrc: eol: lf\n');
  });

  it('HostsReader_OfEveryFileItRefuses_WouldAlsoBeRefusedHere', () => {
    for (const refused of ['26.13.1\r\n', 'v26.13.1\n', '26.13.1\n26.14.0\n', '26.13.1\n\n', '26\n', '']) {
      expect(parseNodePin(refused), JSON.stringify(refused)).toBeNull();
    }
  });

  it('EnginesRange_ForThePinnedNode_IsSatisfiedWithinItsMajor', () => {
    const manifest: unknown = JSON.parse(read('package.json'));
    const pin = committedPin();
    const major = majorOf(pin);
    expect(manifest).toMatchObject({ engines: { node: `>=${major}.0.0` } });
    expect(satisfiesMinimum(pin, `>=${major}.0.0`)).toBe(true);
    // The types are versioned by Node's major.
    expect(manifest).toHaveProperty(['devDependencies', '@types/node'], expect.stringMatching(new RegExp(`^\\^${major}\\.`)));
  });

  it('Workflows_WhereverTheySetNodeUp_ReadThePin', () => {
    const directory = '.github/workflows';
    const steps = fs.readdirSync(path.join(REPO_ROOT, directory))
      .flatMap((file) => read(`${directory}/${file}`).replace(/\r\n/g, '\n').split(/\n(?= *- )/).filter((step) => /uses: actions\/setup-node@/.test(step)));
    for (const step of assertNonEmpty(steps, 'steps that set Node up')) {
      expect(step).toMatch(/^ +node-version-file: \.nvmrc$/m);
      expect(step).not.toMatch(/^ +node-version:/m);
    }
  });

  it('Devcontainer_WhereItNamesNode_NamesThePinnedMajor', () => {
    const major = majorOf(committedPin());
    expect(majorsIn('.devcontainer/devcontainer.json', /"image": "node:(\d+)-bookworm"/g)).toEqual([major]);
    expect(majorsIn('.devcontainer/devcontainer.json', /\bNode (\d+)\b/g)).toEqual([major]);
  });

  it('Documentation_WhereItNamesNode_NamesThePinnedMajor', () => {
    const major = majorOf(committedPin());
    for (const [file, pattern] of [
      ['README.md', /deb\.nodesource\.com\/setup_(\d+)\.x/g],
      ['README.md', /\bRequires Node (\d+)/g],
      ['README.md', /\bnode:(\d+)-bookworm/g],
      ['README.md', /\bNode (\d+) (?:install path|from NodeSource)/g],
      ['README.md', /want v(\d+)\./g],
      ['docs/node-version.md', /\bnode_(\d+)\.x/g],
    ] as const) {
      for (const named of majorsIn(file, pattern)) expect(named, `${file} ${pattern.source}`).toBe(major);
    }
  });
});
