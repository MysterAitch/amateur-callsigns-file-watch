import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { execFileSync, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { RUNS_HERE, git, requireBashAndJq, stepScript } from './sweep-step-harness.ts';

// Test names follow Subject_Scenario_Outcome per project convention.
//
// The data-validation step, EXECUTED against a real temporary git repository
// with a stand-in for the validator, which writes down what it was given. The
// step names the archive entries a pull request touches, and those are the
// entries whose files are read in full.

const STEP = stepScript(path.join('.github', 'workflows', 'cicd.yaml'), 'data-validation', 'Validate archive entries and latest-* pointers');

describe.skipIf(!RUNS_HERE)('data validation step, executed', { tags: ['unit'] }, () => {
  let root: string;
  let repo: string;

  beforeAll(requireBashAndJq);

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'callsigns-validation-step-'));
    repo = path.join(root, 'repo');
    execFileSync('git', ['init', '--initial-branch=work', repo], { stdio: 'pipe' });
    git(repo, 'config', 'user.name', 'Seed');
    git(repo, 'config', 'user.email', 'seed@test.invalid');
    fs.mkdirSync(path.join(repo, 'src', 'ci'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'src', 'ci', 'validate-data.ts'),
      "import * as fs from 'fs';\nfs.writeFileSync('given.txt', process.argv.slice(2).join('\\n'));\n");
    commit('seed');
    git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    fs.writeFileSync(path.join(root, 'step.sh'), STEP);
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  function commit(message: string): void {
    git(repo, 'add', '-A');
    git(repo, 'commit', '-m', message);
  }

  function addEntry(key: string): void {
    fs.mkdirSync(path.join(repo, 'archive', key), { recursive: true });
    fs.writeFileSync(path.join(repo, 'archive', key, 'raw.csv'), 'Callsign\n');
  }

  function givenTo(base: string | undefined): string[] {
    const env: NodeJS.ProcessEnv = { ...process.env };
    delete env.GITHUB_BASE_REF;
    if (base !== undefined) env.GITHUB_BASE_REF = base;
    const run = spawnSync('bash', [path.join(root, 'step.sh')], { cwd: repo, encoding: 'utf8', env });
    expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0);
    return fs.readFileSync(path.join(repo, 'given.txt'), 'utf8').split('\n').filter((key) => key !== '');
  }

  it('ValidationStep_WhenAPullRequestAddsTwoEntries_NamesBoth', () => {
    addEntry('2026-01-14');
    addEntry('2026-02-14');
    commit('two entries');
    expect(givenTo('main')).toEqual(['2026-01-14', '2026-02-14']);
  });

  it('ValidationStep_WhenAnEntryIsNamedWithASpaceOrAPattern_NamesItWhole', () => {
    // Split at the space, the first name would stand for a different entry; as
    // a pattern, the second would stand for every file in the repository.
    addEntry('2026-01-14 copy');
    addEntry('*');
    commit('two odd names');
    expect(givenTo('main')).toEqual(['*', '2026-01-14 copy']);
  });

  it.each([['a pull request that touches no entry', 'main'], ['a push to main', undefined]])('ValidationStep_WhenNoEntryIsTouched_NamesNone: %s', (_case, base) => {
    fs.writeFileSync(path.join(repo, 'README.md'), 'words\n');
    commit('no entry');
    expect(givenTo(base)).toEqual([]);
  });
});
