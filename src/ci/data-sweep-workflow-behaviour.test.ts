import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { execFileSync, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { FOREIGN_PR_URL, GhStandIn, PR_URL, RUNS_HERE, git, requireBashAndJq, stepScript } from './sweep-step-harness.ts';

// Test names follow Subject_Scenario_Outcome per project convention.
//
// The data sweep's shell steps, EXECUTED: each step's script is lifted out of
// the workflow file and run by bash against real temporary git repositories,
// with a stand-in `gh` that answers from a state directory and records every
// call (sweep-step-harness.ts). The sibling structure test pins the scripts'
// text; this pins what they do, which is the only way to see a fault in
// their control flow.
//
// It exists because of the 22 September 2026 publication. `gh pr create`
// answered HTTP 502 after the pull request had been created, the step stopped
// there, and every later sweep saw an open pull request and moved on - so the
// pull request never had auto-merge enabled, an assignee, or a digest entry.
//
// One sweep is five stages here. The guard job's step comes first, though in
// the workflow it runs beside the rest and waits for none of them. Then, in
// the order the other jobs run them: the plan step; the step that merges a planned publication into main's tree,
// followed by a stand-in for the generators; the step that commits what was
// generated; and the step that opens pull requests. The generators themselves
// are not run: the stand-in writes files whose content is decided by the
// archive entries (and one input file) in the tree it is given, so every
// expected byte below was known before the sweep ran.

const WORKFLOW = path.join('.github', 'workflows', 'data-sweep.yml');
const ALLOWLIST = path.join('.github', 'scripts', 'data-sweep-allowlist.sh');

const GUARD_STEP = 'Withdraw auto-merge from branches that are no longer data';
const PLAN_STEP = 'Plan regeneration';
const MERGE_STEP = "Merge the publication into main's tree";
const COMMIT_STEP = 'Commit regenerated files to data branches';
const OPEN_STEP = 'Open PRs for data branches';

const FETCHER_SUBJECT = 'Update amateur callsigns CSV (2026-07-06)';
const BRANCH = 'data/2026-07-06';
// Stands for anything on main that reports are generated from and that is
// not itself a report.
const INPUT_FILE = 'reference-data/label.txt';

interface Planned {
  slot: string;
  branch: string;
  tip: string;
}

// The plan step's output, held to the shape the later jobs read it as.
function plannedFrom(json: string): Planned[] {
  const value: unknown = JSON.parse(json);
  if (!Array.isArray(value)) throw new Error(`the plan is not a list: ${json}`);
  return value.map((entry: unknown) => {
    if (typeof entry !== 'object' || entry === null) throw new Error(`a planned entry is not an object: ${json}`);
    const { slot, branch, tip } = entry as Record<string, unknown>;
    if (typeof slot !== 'string' || typeof branch !== 'string' || typeof tip !== 'string') {
      throw new Error(`a planned entry lacks a slot, a branch or a tip: ${json}`);
    }
    if (Object.keys(entry).length !== 3) throw new Error(`a planned entry carries more than a slot, a branch and a tip: ${json}`);
    return { slot, branch, tip };
  });
}

interface SweepRun {
  // The exit status of the step that opens pull requests, which is the one
  // that fails the job.
  status: number | null;
  output: string;
  planned: Planned[];
  // The guard job's step, which runs beside the others: its exit status and
  // what it asked of GitHub.
  guard: { status: number | null; calls: string[]; callLines: string[] };
}

interface SweepOptions {
  // The generators produce nothing for any branch.
  regenerationFails?: boolean;
  // Something extra to put among the generated files, relative to them.
  alsoGenerates?: string;
  // Run once the guard job's step has finished.
  afterGuard?: () => void;
  // Run after the files are generated and before they are committed.
  beforeCommit?: () => void;
  // Run after they are committed and before pull requests are opened.
  beforeOpen?: () => void;
}

// What the stand-in generators write for a tree: a pure function of the
// archive entries it holds and of the input file.
function expectedReadme(keys: string[]): string {
  return `# Reports\n\n${keys.map((key) => `- ${key}`).join('\n')}\n`;
}

function expectedStatus(keys: string[], label = ''): string {
  return `${keys.length} entries\n${label}`;
}

function generateInto(tree: string, out: string): void {
  const keys = fs.readdirSync(path.join(tree, 'archive')).sort();
  const labelFile = path.join(tree, INPUT_FILE);
  const label = fs.existsSync(labelFile) ? fs.readFileSync(labelFile, 'utf8') : '';
  fs.mkdirSync(path.join(out, 'reports', 'entries'), { recursive: true });
  fs.mkdirSync(path.join(out, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(out, 'reports', 'README.md'), expectedReadme(keys));
  for (const key of keys) fs.writeFileSync(path.join(out, 'reports', 'entries', `${key}.md`), `# ${key}\n`);
  fs.writeFileSync(path.join(out, 'docs', 'dataset-status.md'), expectedStatus(keys, label));
}

describe.skipIf(!RUNS_HERE)('data sweep steps, executed', { tags: ['unit'] }, () => {
  let root: string;
  let origin: string;
  let runner: string; // plays the checkout of main in the plan and sweep jobs
  let host: string; // plays the fetch host pushing data/* branches
  let gh: GhStandIn;
  let sweeps: number;

  beforeAll(requireBashAndJq);

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'callsigns-sweep-'));
    origin = path.join(root, 'origin.git');
    runner = path.join(root, 'runner');
    host = path.join(root, 'host');
    sweeps = 0;

    execFileSync('git', ['init', '--bare', '--initial-branch=main', origin], { stdio: 'pipe' });
    execFileSync('git', ['clone', origin, host], { stdio: 'pipe' });
    git(host, 'config', 'user.name', 'Fetch Host');
    git(host, 'config', 'user.email', 'host@test.invalid');
    fs.mkdirSync(path.join(host, 'archive', '2026-01-01'), { recursive: true });
    fs.writeFileSync(path.join(host, 'archive', '2026-01-01', 'raw.csv'), 'seed\n');
    // Main holds the reports and the status file its one entry generates, as
    // a main whose checks pass does, and the allowlist the steps call.
    generateInto(host, host);
    fs.mkdirSync(path.join(host, '.github', 'scripts'), { recursive: true });
    fs.copyFileSync(ALLOWLIST, path.join(host, ALLOWLIST));
    fs.mkdirSync(path.join(host, 'src'), { recursive: true });
    fs.writeFileSync(path.join(host, 'src', 'code.ts'), 'export const reviewed = "code that main was given through review";\n');
    fs.writeFileSync(path.join(host, 'README.md'), 'about\n');
    git(host, 'add', '-A');
    git(host, 'commit', '-m', 'seed');
    git(host, 'push', 'origin', 'main');
    execFileSync('git', ['clone', origin, runner], { stdio: 'pipe' });

    gh = new GhStandIn(root);
    for (const [file, step, job] of [
      ['guard.sh', GUARD_STEP, 'guard'],
      ['plan.sh', PLAN_STEP, 'plan'],
      ['merge.sh', MERGE_STEP, 'regenerate'],
      ['commit.sh', COMMIT_STEP, 'sweep'],
      ['open.sh', OPEN_STEP, 'sweep'],
    ]) {
      fs.writeFileSync(path.join(root, file), stepScript(WORKFLOW, job, step));
    }
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  function pushDataBranch(archiveKey: string, extraPath?: string): void {
    const entry = path.join(host, 'archive', archiveKey);
    fs.mkdirSync(entry, { recursive: true });
    fs.writeFileSync(path.join(entry, 'raw.csv'), `data-for-${archiveKey}\n`);
    if (extraPath !== undefined) {
      fs.mkdirSync(path.dirname(path.join(host, extraPath)), { recursive: true });
      fs.writeFileSync(path.join(host, extraPath), 'not data\n');
    }
    git(host, 'add', '-A');
    git(host, 'commit', '-m', `Update amateur callsigns CSV (${archiveKey})`);
    git(host, 'push', 'origin', `HEAD:refs/heads/data/${archiveKey}`);
    gh.setTip(git(host, 'rev-parse', 'HEAD'));
  }

  // A commit on top of whatever a branch holds now, pushed by something with
  // the access to do it.
  function pushOnto(branch: string, file: string, content: string): string {
    const clone = fs.mkdtempSync(path.join(root, 'pusher-'));
    execFileSync('git', ['clone', '--quiet', '--branch', branch, origin, clone], { stdio: 'pipe' });
    git(clone, 'config', 'user.name', 'Somebody');
    git(clone, 'config', 'user.email', 'somebody@test.invalid');
    fs.mkdirSync(path.dirname(path.join(clone, file)), { recursive: true });
    fs.writeFileSync(path.join(clone, file), content);
    git(clone, 'add', '-A');
    git(clone, 'commit', '-m', `later push of ${file}`);
    git(clone, 'push', 'origin', `HEAD:refs/heads/${branch}`);
    return git(clone, 'rev-parse', 'HEAD');
  }

  const commitToMain = (file: string, content: string): string => pushOnto('main', file, content);
  const branchTip = (branch: string): string => git(origin, 'rev-parse', `refs/heads/${branch}`);
  const fileOn = (rev: string, file: string): string => execFileSync('git', ['show', `${rev}:${file}`], { cwd: origin, encoding: 'utf8' });
  const filesChangedBy = (commit: string): string[] => git(origin, 'show', '--no-renames', '--name-only', '--format=', commit).split('\n').filter(Boolean).sort();
  const commitsOnTopOf = (base: string, branch: string): string[] => git(origin, 'rev-list', '--reverse', `${base}..refs/heads/${branch}`).split('\n').filter(Boolean);
  const reportsOn = (branch: string): string[] => git(origin, 'ls-tree', '-r', '--name-only', branch, 'reports/').split('\n').sort();

  // An open pull request whose head branch has the data branch's name. By
  // default it is the repository's own, at the branch tip. `fromAFork` makes
  // it someone else's branch of the same name, which a lookup by head name
  // also returns; `head` puts it at a commit other than the branch tip.
  function openPullRequest(fields: {
    autoMerge?: boolean;
    assignees?: string[];
    comments?: string[];
    fromAFork?: boolean;
    head?: string;
  }): void {
    gh.openPullRequest({ ...fields, head: fields.head ?? gh.tip() });
  }

  const flag = (name: string): void => gh.flag(name);
  // What the step that opens pull requests asked of GitHub.
  const calls = (): string[] => gh.calls();
  const callLines = (): string[] => gh.callLines();
  const callsNaming = (prUrl: string): string[] => gh.callsNaming(prUrl);

  function runStep(script: string, cwd: string, env: Record<string, string>): { status: number | null; output: string } {
    const result = spawnSync('bash', [path.join(root, script)], { cwd, encoding: 'utf8', env: { ...gh.env(), ...env } });
    return { status: result.status, output: `${result.stdout}\n${result.stderr}` };
  }

  // The regenerate job's checkout: main, as a clone of its own.
  function checkoutForRegeneration(name: string): string {
    const tree = path.join(root, name);
    execFileSync('git', ['clone', '--quiet', origin, tree], { stdio: 'pipe' });
    return tree;
  }

  function runSweep(options: SweepOptions = {}): SweepRun {
    sweeps += 1;
    const temp = path.join(root, `run-${sweeps}`);
    const derivedDir = path.join(temp, 'derived');
    fs.mkdirSync(derivedDir, { recursive: true });
    // A real run checks main out as each job starts, so its view of main is
    // current; the steps themselves fetch only data/*.
    git(runner, 'pull', '--quiet', '--ff-only');
    const main = git(runner, 'rev-parse', 'HEAD');
    let output = '';

    fs.writeFileSync(path.join(gh.stateDir, 'calls.log'), '');
    const guardStep = runStep('guard.sh', runner, {});
    output += guardStep.output;
    const guard = { status: guardStep.status, calls: gh.calls(), callLines: gh.callLines() };
    options.afterGuard?.();

    const outputFile = path.join(temp, 'plan-output');
    fs.writeFileSync(outputFile, '');
    const plan = runStep('plan.sh', runner, { GITHUB_OUTPUT: outputFile });
    output += plan.output;
    if (plan.status !== 0) throw new Error(`the plan step failed:\n${plan.output}`);
    const planLine = fs.readFileSync(outputFile, 'utf8').split('\n').find((line) => line.startsWith('branches='));
    if (planLine === undefined) throw new Error(`the plan step wrote no branches output:\n${plan.output}`);
    const planJson = planLine.slice('branches='.length);
    const planned = plannedFrom(planJson);

    for (const entry of planned) {
      const tree = checkoutForRegeneration(`run-${sweeps}-regenerate-${entry.slot}`);
      const merge = runStep('merge.sh', tree, { BRANCH: entry.branch, TIP: entry.tip });
      output += merge.output;
      if (merge.status !== 0 || options.regenerationFails === true) continue;
      const out = path.join(derivedDir, `derived-${entry.slot}`);
      generateInto(tree, out);
      if (options.alsoGenerates !== undefined) {
        fs.mkdirSync(path.dirname(path.join(out, options.alsoGenerates)), { recursive: true });
        fs.writeFileSync(path.join(out, options.alsoGenerates), 'not a generated file\n');
      }
    }

    options.beforeCommit?.();

    const readyFile = path.join(temp, 'regenerated-branches.txt');
    const commit = runStep('commit.sh', runner, {
      PLAN: planJson,
      DERIVED_DIR: derivedDir,
      READY_FILE: readyFile,
      WORK_DIR: path.join(temp, 'landing'),
      GITHUB_SHA: main,
    });
    output += commit.output;
    if (commit.status !== 0) throw new Error(`the commit step failed, and it is written never to:\n${commit.output}`);

    // A pull request created from here on is at whatever the branch holds
    // now, and only the last step's calls are what the tests below count.
    for (const entry of planned) gh.setTip(branchTip(entry.branch));
    options.beforeOpen?.();
    fs.writeFileSync(path.join(gh.stateDir, 'calls.log'), '');
    const open = runStep('open.sh', runner, { READY_FILE: readyFile });
    output += open.output;
    return { status: open.status, output, planned, guard };
  }

  const FINISHING_CALLS = ['pr merge', 'api repos/example/repo', 'pr edit', 'issue list', 'issue comment'];

  // The allowlist script alone, over entries written out by hand in the form
  // `git diff --raw` prints them, each with the answer decided beforehand.
  describe('what the allowlist takes for data', () => {
    const ID = 'a'.repeat(40);
    const NONE = '0'.repeat(40);
    const entry = (oldMode: string, newMode: string, status: string, file: string): string =>
      `:${oldMode} ${newMode} ${oldMode === '000000' ? NONE : ID} ${newMode === '000000' ? NONE : ID} ${status}\t${file}`;
    const judge = (lines: string[]): { status: number | null; refused: string } => {
      const result = spawnSync('bash', [ALLOWLIST], { input: `${lines.join('\n')}\n`, encoding: 'utf8' });
      return { status: result.status, refused: result.stderr };
    };

    it('Allowlist_WhenEveryEntryIsAPlainFileOnAnAllowedPath_TakesTheBranchForData', () => {
      const verdict = judge([
        entry('000000', '100644', 'A', 'archive/2026-07-06/raw.csv'),
        entry('100644', '100644', 'M', 'latest.json'),
        entry('100644', '100755', 'M', 'archive/2026-07-06/meta.json'),
        entry('100644', '000000', 'D', 'reports/entries/old.md'),
        entry('100644', '100644', 'M', 'docs/dataset-status.md'),
      ]);

      expect(verdict).toEqual({ status: 0, refused: '' });
    });

    it('Allowlist_WhenGivenNothing_TakesTheBranchForData', () => {
      expect(judge([])).toEqual({ status: 0, refused: '' });
    });

    it.each([
      ['a symbolic link on an allowed path', entry('100644', '120000', 'T', 'docs/dataset-status.md'), 'docs/dataset-status.md (mode 120000 is not a plain file)\n'],
      ['a new symbolic link in the archive', entry('000000', '120000', 'A', 'archive/2026-07-06/raw.csv'), 'archive/2026-07-06/raw.csv (mode 120000 is not a plain file)\n'],
      ['a submodule in the archive', entry('000000', '160000', 'A', 'archive/vendored'), 'archive/vendored (mode 160000 is not a plain file)\n'],
      ['a plain file off the list', entry('000000', '100644', 'A', 'src/planted.ts'), 'src/planted.ts\n'],
      ['a removal off the list', entry('100644', '000000', 'D', '.github/workflows/cicd.yaml'), '.github/workflows/cicd.yaml\n'],
      ['a path git had to quote', entry('000000', '100644', 'A', '"archive/a\\tb.csv"'), '"archive/a\\tb.csv"\n'],
      ['a bare path, as --name-only would give', 'archive/2026-07-06/raw.csv', 'unreadable entry: archive/2026-07-06/raw.csv\n'],
      [
        'a move out of the archive, as listed with rename detection on',
        `${entry('100644', '100644', 'R100', 'archive/2026-01-01/raw.csv')}\tsrc/planted.ts`,
        `unreadable entry: ${entry('100644', '100644', 'R100', 'archive/2026-01-01/raw.csv')}\tsrc/planted.ts\n`,
      ],
    ])('Allowlist_WhenOneEntryIs%s_RefusesTheBranchAndNamesIt', (_what, line, named) => {
      const verdict = judge([entry('000000', '100644', 'A', 'archive/2026-07-06/meta.json'), line, entry('100644', '100644', 'M', 'latest.json')]);

      expect(verdict).toEqual({ status: 1, refused: named });
    });
  });

  describe('regenerating before the pull request is opened', () => {
    it('Publication_WhenSwept_GainsItsReportsAndItsStatusFileAsTwoCommitsBeforeItsPullRequest', () => {
      pushDataBranch('2026-07-06');
      const fetched = branchTip(BRANCH);

      const run = runSweep();

      expect(run.status, run.output).toBe(0);
      expect(run.planned).toEqual([{ slot: '0', branch: BRANCH, tip: fetched }]);
      const added = commitsOnTopOf(fetched, BRANCH);
      expect(added, run.output).toHaveLength(2);
      expect(filesChangedBy(added[0])).toEqual(['reports/README.md', 'reports/entries/2026-07-06.md']);
      expect(filesChangedBy(added[1])).toEqual(['docs/dataset-status.md']);
      // The known answer: what the generators give for main's entry and the
      // publication's together, though the branch was committed without main.
      expect(fileOn(BRANCH, 'reports/README.md')).toBe(expectedReadme(['2026-01-01', '2026-07-06']));
      expect(fileOn(BRANCH, 'reports/entries/2026-07-06.md')).toBe('# 2026-07-06\n');
      expect(fileOn(BRANCH, 'docs/dataset-status.md')).toBe(expectedStatus(['2026-01-01', '2026-07-06']));
      // The fetch host's commit is still there, under the sweep's two.
      expect(git(origin, 'rev-parse', `${added[0]}^`)).toBe(fetched);
      expect(calls()).toEqual(['pr list', 'pr create', ...FINISHING_CALLS]);
      expect(callLines().find((l) => l.startsWith('pr create'))).toContain(`--title ${FETCHER_SUBJECT}`);
    });

    it('Publication_WhenAFileOffTheAllowlistRidesAlong_HasNothingGeneratedForIt', () => {
      pushDataBranch('2026-07-06', 'src/smuggled.ts');
      const fetched = branchTip(BRANCH);

      const run = runSweep();

      expect(run.planned).toEqual([]);
      expect(branchTip(BRANCH)).toBe(fetched);
      expect(run.output).toContain('nothing will be executed for it');
    });

    it('Publication_WhenAReviewedFileIsMovedIntoTheArchive_IsNotTakenForData', () => {
      // With rename detection on, git lists such a move under its new name
      // alone, and the new name is on the allowlist.
      fs.mkdirSync(path.join(host, 'archive', '2026-07-06'), { recursive: true });
      git(host, 'mv', 'src/code.ts', 'archive/2026-07-06/raw.csv');
      git(host, 'commit', '-m', FETCHER_SUBJECT);
      git(host, 'push', 'origin', `HEAD:refs/heads/${BRANCH}`);
      gh.setTip(git(host, 'rev-parse', 'HEAD'));
      expect(git(host, 'diff', '--name-only', 'origin/main...HEAD')).toBe('archive/2026-07-06/raw.csv');

      const run = runSweep();

      expect(run.planned).toEqual([]);
      expect(run.status, run.output).toBe(0);
      expect(calls()).toEqual(['pr list', 'pr create', 'pr comment']);
      expect(callLines().find((l) => l.startsWith('pr comment'))).toContain('needs human review');
    });

    it('Publication_WhenTheCommitToBeMergedIsNotDataOnly_IsRefusedBeforeAnythingRuns', () => {
      // The job that runs code judges the commit itself, whatever it was told.
      pushDataBranch('2026-07-06', 'src/smuggled.ts');
      const tree = checkoutForRegeneration('regenerate');

      const merge = runStep('merge.sh', tree, { BRANCH, TIP: branchTip(BRANCH) });

      expect(merge.status, merge.output).not.toBe(0);
      expect(merge.output).toContain('refusing to run anything over it');
      expect(fs.existsSync(path.join(tree, 'src', 'smuggled.ts'))).toBe(false);
    });

    it('Publication_WhenDataOnly_IsMergedIntoMainsTreeWithMainsCodeUntouched', () => {
      pushDataBranch('2026-07-06');
      const tree = checkoutForRegeneration('regenerate');

      const merge = runStep('merge.sh', tree, { BRANCH, TIP: branchTip(BRANCH) });

      expect(merge.status, merge.output).toBe(0);
      expect(fs.readFileSync(path.join(tree, 'archive', '2026-07-06', 'raw.csv'), 'utf8')).toBe('data-for-2026-07-06\n');
      expect(git(tree, 'diff', '--name-only', 'origin/main', '--', '.', ':(exclude)archive')).toBe('');
    });

    it('Publication_WhenTheBranchMovedSinceItWasJudged_IsNotMergedForRegeneration', () => {
      pushDataBranch('2026-07-06');
      const judged = branchTip(BRANCH);
      pushOnto(BRANCH, 'archive/2026-07-06/meta.json', '{}\n');
      const tree = checkoutForRegeneration('regenerate');

      const merge = runStep('merge.sh', tree, { BRANCH, TIP: judged });

      expect(merge.status, merge.output).not.toBe(0);
      expect(fs.existsSync(path.join(tree, 'archive', '2026-07-06'))).toBe(false);
    });

    it('Publication_WhenRegenerationFails_IsNotOpenedAndTheSweepFails', () => {
      pushDataBranch('2026-07-06');
      const fetched = branchTip(BRANCH);

      const run = runSweep({ regenerationFails: true });

      expect(run.status, run.output).not.toBe(0);
      expect(branchTip(BRANCH)).toBe(fetched);
      expect(calls()).toEqual(['pr list']);
      expect(run.output).toContain('No regenerated files arrived for data/2026-07-06');
    });

    it('Publication_WhenAnotherPublicationCannotBeRegenerated_StillLands', () => {
      pushDataBranch('2026-07-06');
      git(host, 'reset', '--hard', 'origin/main');
      pushDataBranch('2026-07-07');

      const run = runSweep({
        beforeCommit: () => fs.rmSync(path.join(root, 'run-1', 'derived', 'derived-0'), { recursive: true }),
      });

      expect(run.status, run.output).not.toBe(0);
      expect(run.planned.map((p) => p.branch)).toEqual([BRANCH, 'data/2026-07-07']);
      expect(calls()).toEqual(['pr list', 'pr list', 'pr create', ...FINISHING_CALLS]);
      expect(callLines().find((l) => l.startsWith('pr create'))).toContain('--head data/2026-07-07');
    });

    it('Publication_WhenThePushLandedAndThePullRequestWasNeverCreated_IsOpenedByTheNextSweepWithNoFurtherCommits', () => {
      pushDataBranch('2026-07-06');
      const fetched = branchTip(BRANCH);
      flag('create-fails');
      const first = runSweep();
      expect(first.status, first.output).not.toBe(0);
      const afterFirst = branchTip(BRANCH);
      expect(commitsOnTopOf(fetched, BRANCH)).toHaveLength(2);
      gh.unflag('create-fails');

      const second = runSweep();

      expect(second.status, second.output).toBe(0);
      expect(second.planned).toEqual([{ slot: '0', branch: BRANCH, tip: afterFirst }]);
      expect(branchTip(BRANCH)).toBe(afterFirst);
      expect(second.output).toContain('already holds the regenerated files');
      expect(calls()).toEqual(['pr list', 'pr create', ...FINISHING_CALLS]);
      expect(callLines().find((l) => l.startsWith('pr create'))).toContain(`--title ${FETCHER_SUBJECT}`);
    });

    it('Publication_WhenItsPullRequestIsOpen_IsNotRegeneratedAgain', () => {
      pushDataBranch('2026-07-06');
      runSweep();
      const landed = branchTip(BRANCH);
      openPullRequest({ autoMerge: true, assignees: ['the-owner'], head: landed });

      const run = runSweep();

      expect(run.status, run.output).toBe(0);
      expect(run.planned).toEqual([]);
      expect(branchTip(BRANCH)).toBe(landed);
      expect(calls()).toEqual(['pr list']);
    });

    it('Publication_WhenItsPullRequestWasClosedAfterMainChangedAnInput_IsRegeneratedOnTopAndOpenedAfresh', () => {
      // The way out that the notice on a pull request left behind describes.
      pushDataBranch('2026-07-06');
      runSweep();
      const landed = branchTip(BRANCH);
      commitToMain(INPUT_FILE, 'second edition\n');
      fs.writeFileSync(path.join(gh.stateDir, 'pr.json'), '[]\n');

      const run = runSweep();

      expect(run.status, run.output).toBe(0);
      expect(run.planned).toEqual([{ slot: '0', branch: BRANCH, tip: landed }]);
      const added = commitsOnTopOf(landed, BRANCH);
      expect(added, run.output).toHaveLength(1);
      expect(filesChangedBy(added[0])).toEqual(['docs/dataset-status.md']);
      expect(fileOn(BRANCH, 'docs/dataset-status.md')).toBe(expectedStatus(['2026-01-01', '2026-07-06'], 'second edition\n'));
      expect(calls()).toEqual(['pr list', 'pr create', ...FINISHING_CALLS]);
    });

    it('Publication_WhenItsBranchCarriesAReportTheGeneratorsDoNotWrite_HasItRemoved', () => {
      // reports/ is on the allowlist, so the fetch host's key can push one.
      pushDataBranch('2026-07-06', 'reports/entries/planted.md');
      expect(reportsOn(BRANCH)).toContain('reports/entries/planted.md');

      const run = runSweep();

      expect(run.status, run.output).toBe(0);
      expect(reportsOn(BRANCH)).toEqual(['reports/README.md', 'reports/entries/2026-01-01.md', 'reports/entries/2026-07-06.md']);
    });

    // Every allowed path is somewhere the sweep or a generator reads or
    // writes. A link there, or in place of a directory above there, would
    // have them read or write wherever it points - the status file is copied
    // onto its path by the job that holds the write token.
    it.each([
      ['docs/dataset-status.md', '../README.md'],
      ['reports/entries', '../src'],
      ['archive/2026-07-06/raw.csv', '../../src/code.ts'],
    ])('Publication_WhenItsBranchPutsALinkOnAnAllowedPath_IsNotTakenForDataAndHasNothingExecuted (%s)', (linkPath, target) => {
      fs.mkdirSync(path.join(host, 'archive', '2026-07-06'), { recursive: true });
      fs.writeFileSync(path.join(host, 'archive', '2026-07-06', 'meta.json'), '{}\n');
      fs.rmSync(path.join(host, linkPath), { recursive: true, force: true });
      fs.symlinkSync(target, path.join(host, linkPath));
      git(host, 'add', '-A');
      git(host, 'commit', '-m', FETCHER_SUBJECT);
      git(host, 'push', 'origin', `HEAD:refs/heads/${BRANCH}`);
      gh.setTip(git(host, 'rev-parse', 'HEAD'));
      const fetched = branchTip(BRANCH);
      expect(git(origin, 'ls-tree', BRANCH, linkPath)).toMatch(/^120000 /);

      const run = runSweep();

      expect(run.planned).toEqual([]);
      expect(branchTip(BRANCH)).toBe(fetched);
      expect(run.status, run.output).toBe(0);
      expect(calls()).toEqual(['pr list', 'pr create', 'pr comment']);
      expect(callLines().find((l) => l.startsWith('pr comment'))).toContain('needs human review');
    });

    it('Publication_WhenALinkSitsWhereTheStatusFileGoesAndTheAllowlistLetItBy_GetsAPlainFileAndNothingWrittenThroughTheLink', () => {
      // The job that holds the write token does not lean on the allowlist
      // having refused the link: main's allowlist here lets everything by.
      fs.writeFileSync(path.join(host, ALLOWLIST), '#!/usr/bin/env bash\ncat > /dev/null\nexit 0\n');
      git(host, 'add', '-A');
      git(host, 'commit', '-m', 'an allowlist that refuses nothing');
      git(host, 'push', 'origin', 'main');
      fs.mkdirSync(path.join(host, 'archive', '2026-07-06'), { recursive: true });
      fs.writeFileSync(path.join(host, 'archive', '2026-07-06', 'raw.csv'), 'data-for-2026-07-06\n');
      fs.rmSync(path.join(host, 'docs', 'dataset-status.md'));
      fs.symlinkSync('../README.md', path.join(host, 'docs', 'dataset-status.md'));
      git(host, 'add', '-A');
      git(host, 'commit', '-m', FETCHER_SUBJECT);
      git(host, 'push', 'origin', `HEAD:refs/heads/${BRANCH}`);
      gh.setTip(git(host, 'rev-parse', 'HEAD'));
      expect(git(origin, 'ls-tree', BRANCH, 'docs/dataset-status.md')).toMatch(/^120000 /);

      const run = runSweep();

      expect(run.planned.map((p) => p.branch), run.output).toEqual([BRANCH]);
      expect(git(origin, 'ls-tree', BRANCH, 'docs/dataset-status.md'), run.output).toMatch(/^100644 /);
      expect(fileOn(BRANCH, 'docs/dataset-status.md')).toBe(expectedStatus(['2026-01-01', '2026-07-06']));
      expect(fileOn(BRANCH, 'README.md')).toBe('about\n');
      // Nor in the directory the commits were made in, where a write through
      // the link would have landed without being committed.
      const landed = execFileSync('find', [path.join(root, 'run-1', 'landing'), '-name', 'README.md', '-not', '-path', '*/reports/*'], { encoding: 'utf8' }).split('\n').filter(Boolean);
      for (const readme of landed) expect(fs.readFileSync(readme, 'utf8')).toBe('about\n');
    });

    it.each([['src/planted.ts'], ['docs/other.md'], ['archive/2026-07-06/raw.csv']])(
      'Publication_WhenTheGeneratedFilesHoldAnythingButTheGeneratedPaths_HasNothingPushed (%s)',
      (extra) => {
        pushDataBranch('2026-07-06');
        const fetched = branchTip(BRANCH);

        const run = runSweep({ alsoGenerates: extra });

        expect(run.status, run.output).not.toBe(0);
        expect(branchTip(BRANCH)).toBe(fetched);
        expect(run.output).toContain('hold something other than reports/ and docs/dataset-status.md');
        expect(calls()).not.toContain('pr create');
      },
    );

    it('Publication_WhenTheGeneratedFilesHoldALink_HasNothingPushed', () => {
      pushDataBranch('2026-07-06');
      const fetched = branchTip(BRANCH);

      const run = runSweep({
        beforeCommit: () => fs.symlinkSync('/etc/hostname', path.join(root, 'run-1', 'derived', 'derived-0', 'reports', 'link.md')),
      });

      expect(run.status, run.output).not.toBe(0);
      expect(branchTip(BRANCH)).toBe(fetched);
      expect(run.output).toContain('hold something other than reports/ and docs/dataset-status.md');
    });

    it('Publication_WhenItsBranchMovesWhileBeingRegenerated_IsNotPushedOver', () => {
      pushDataBranch('2026-07-06');
      let moved = '';

      const run = runSweep({
        beforeCommit: () => {
          moved = pushOnto(BRANCH, 'archive/2026-07-06/meta.json', '{}\n');
        },
      });

      expect(run.status, run.output).not.toBe(0);
      expect(branchTip(BRANCH)).toBe(moved);
      expect(run.output).toContain('moved after it was judged');
      expect(calls()).not.toContain('pr create');
    });

    it('Publication_WhenMainRewroteTheSameReportAfterTheBranchLeftIt_IsHeldForAPerson', () => {
      // The generated files are right only if merging the branch gives them
      // back. Here main and the branch both rewrite the same lines.
      pushDataBranch('2026-07-06');
      const fetched = branchTip(BRANCH);
      commitToMain('reports/README.md', '# Reports\n\n- 2026-01-01, as a report sweep rewrote it\n');

      const run = runSweep();

      expect(run.status, run.output).not.toBe(0);
      expect(branchTip(BRANCH)).toBe(fetched);
      expect(run.output).toContain('does not merge into main cleanly');
      expect(calls()).not.toContain('pr create');
    });

    it('Publication_WhenMainChangedADifferentReportAfterTheBranchLeftIt_IsHeldForAPerson', () => {
      // No conflict, and still not the regenerated bytes after the merge:
      // main's later file would ride in beside them.
      pushDataBranch('2026-07-06');
      const fetched = branchTip(BRANCH);
      commitToMain('reports/entries/2026-01-01.md', '# 2026-01-01, as main now has it\n');

      const run = runSweep();

      expect(run.status, run.output).not.toBe(0);
      expect(branchTip(BRANCH)).toBe(fetched);
      expect(run.output).toContain('would not give the regenerated files byte for byte');
    });

    it('Publication_WhenMainMovedOnlyInUnrelatedFiles_StillLands', () => {
      pushDataBranch('2026-07-06');
      commitToMain('README.md', 'about, revised\n');

      const run = runSweep();

      expect(run.status, run.output).toBe(0);
      expect(calls()).toContain('pr create');
    });
  });

  describe('a pull request that is already open', () => {
    function landedAndOpen(): string {
      pushDataBranch('2026-07-06');
      const first = runSweep();
      expect(first.status, first.output).toBe(0);
      const landed = branchTip(BRANCH);
      openPullRequest({ autoMerge: true, assignees: ['the-owner'], head: landed });
      return landed;
    }

    it('OpenPullRequest_WhenANonDataFileIsPushedAfterAutoMergeWasEnabled_HasAutoMergeWithdrawnAndTheGuardFails', () => {
      landedAndOpen();
      const pushed = pushOnto(BRANCH, 'src/smuggled.ts', 'export {};\n');
      openPullRequest({ autoMerge: true, assignees: ['the-owner'], head: pushed });

      const run = runSweep();

      expect(run.guard.status, run.output).not.toBe(0);
      expect(run.guard.calls).toEqual(['pr list', 'pr merge', 'pr comment']);
      expect(run.guard.callLines.find((l) => l.startsWith('pr merge'))).toBe(`pr merge --disable-auto ${PR_URL}`);
      expect(run.guard.callLines.find((l) => l.startsWith('pr comment'))).toContain('auto-merge has been withdrawn');
      // The rest of the sweep leaves that pull request as it finds it.
      expect(calls()).toEqual(['pr list']);
    });

    it('OpenPullRequest_WhenALinkIsPushedOntoAnAllowedPathAfterAutoMergeWasEnabled_HasAutoMergeWithdrawn', () => {
      landedAndOpen();
      const clone = fs.mkdtempSync(path.join(root, 'pusher-'));
      execFileSync('git', ['clone', '--quiet', '--branch', BRANCH, origin, clone], { stdio: 'pipe' });
      git(clone, 'config', 'user.name', 'Somebody');
      git(clone, 'config', 'user.email', 'somebody@test.invalid');
      fs.rmSync(path.join(clone, 'docs', 'dataset-status.md'));
      fs.symlinkSync('../README.md', path.join(clone, 'docs', 'dataset-status.md'));
      git(clone, 'add', '-A');
      git(clone, 'commit', '-m', 'later push of a link');
      git(clone, 'push', 'origin', `HEAD:refs/heads/${BRANCH}`);
      openPullRequest({ autoMerge: true, assignees: ['the-owner'], head: git(clone, 'rev-parse', 'HEAD') });

      const run = runSweep();

      expect(run.guard.status, run.output).not.toBe(0);
      expect(run.guard.calls).toEqual(['pr list', 'pr merge', 'pr comment']);
    });

    it('OpenPullRequest_WhenMoreDataIsPushedAfterAutoMergeWasEnabled_KeepsAutoMerge', () => {
      landedAndOpen();
      const pushed = pushOnto(BRANCH, 'archive/2026-07-06/meta.json', '{}\n');
      openPullRequest({ autoMerge: true, assignees: ['the-owner'], head: pushed });

      const run = runSweep();

      expect(run.guard.status, run.output).toBe(0);
      expect(run.guard.calls).toEqual([]);
      expect(run.status, run.output).toBe(0);
      expect(calls()).toEqual(['pr list']);
    });

    it('OpenPullRequest_WhenANonDataFileIsPushedAndAutoMergeIsAlreadyOff_IsNotCommentedOnAgain', () => {
      landedAndOpen();
      const pushed = pushOnto(BRANCH, 'src/smuggled.ts', 'export {};\n');
      openPullRequest({ autoMerge: false, assignees: ['the-owner'], head: pushed });

      const run = runSweep();

      expect(run.guard.status, run.output).toBe(0);
      expect(run.guard.calls).toEqual(['pr list']);
      expect(calls()).toEqual(['pr list']);
    });

    it('OpenPullRequest_WhenAutoMergeCannotBeWithdrawn_FailsTheGuardWithoutSayingItWas', () => {
      landedAndOpen();
      const pushed = pushOnto(BRANCH, 'src/smuggled.ts', 'export {};\n');
      openPullRequest({ autoMerge: true, assignees: ['the-owner'], head: pushed });
      flag('merge-fails');

      const run = runSweep();

      expect(run.guard.status, run.output).not.toBe(0);
      expect(run.guard.calls).toEqual(['pr list', 'pr merge']);
      expect(run.output).toContain('Could not withdraw auto-merge');
    });

    it('OpenPullRequest_WhenAnEarlierBranchCannotBeLookedUp_StillHasAutoMergeWithdrawn', () => {
      // One branch's failure must not leave the next unjudged.
      pushDataBranch('2026-07-05', 'src/first.ts');
      git(host, 'reset', '--hard', 'origin/main');
      pushDataBranch('2026-07-06', 'src/smuggled.ts');
      openPullRequest({ autoMerge: true, assignees: ['the-owner'] });
      const lookupFails = path.join(gh.stateDir, 'list-fails-for');
      fs.writeFileSync(lookupFails, 'data/2026-07-05');

      const run = runSweep({ afterGuard: () => fs.rmSync(lookupFails) });

      expect(run.guard.status, run.output).not.toBe(0);
      expect(run.guard.calls).toEqual(['pr list', 'pr list', 'pr merge', 'pr comment']);
      expect(run.output).toContain('Could not list the pull requests of data/2026-07-05');
    });

    it('OpenPullRequest_WhenItsHeadIsNotTheBranchTip_StillHasAutoMergeWithdrawn', () => {
      // It merges whatever the branch holds when its checks pass, so where a
      // listing puts its head is no reason to leave auto-merge on.
      pushDataBranch('2026-07-06', 'src/smuggled.ts');
      openPullRequest({ autoMerge: true, head: '0000000000000000000000000000000000000000' });

      const run = runSweep();

      expect(run.guard.status, run.output).not.toBe(0);
      expect(run.guard.calls).toEqual(['pr list', 'pr merge', 'pr comment']);
    });

    it('OpenPullRequest_WhenItIsAForksOfTheSameBranchName_IsNotTouchedByTheGuard', () => {
      pushDataBranch('2026-07-06', 'src/smuggled.ts');
      openPullRequest({ autoMerge: true, fromAFork: true });

      const run = runSweep();

      expect(run.guard.status, run.output).toBe(0);
      expect(run.guard.calls).toEqual(['pr list']);
    });

    it('OpenPullRequest_WhenMainChangesWhatItsReportsAreMadeFrom_IsToldOnceAndNotAgain', () => {
      const landed = landedAndOpen();
      commitToMain('src/code.ts', 'export const reviewed = "a change to how reports are made";\n');

      const first = runSweep();

      expect(first.status, first.output).toBe(0);
      expect(first.planned).toEqual([]);
      expect(branchTip(BRANCH)).toBe(landed);
      expect(calls()).toEqual(['pr list', 'pr comment']);
      const said = callLines().find((l) => l.startsWith('pr comment')) ?? '';
      expect(said).toContain('<!-- data-sweep: main moved on -->');
      expect(said).toContain('close this pull request and leave its branch in place');

      openPullRequest({ autoMerge: true, assignees: ['the-owner'], head: landed, comments: [said] });
      const second = runSweep();

      expect(second.status, second.output).toBe(0);
      expect(calls()).toEqual(['pr list']);
      expect(second.output).toContain('main has changed what its reports are generated from');
    });

    it('OpenPullRequest_WhenMainChangesOnlyWhatReportsAreNotMadeFrom_IsNotTold', () => {
      landedAndOpen();
      commitToMain('README.md', 'about, revised\n');

      const run = runSweep();

      expect(run.status, run.output).toBe(0);
      expect(calls()).toEqual(['pr list']);
    });
  });

  describe('opening and finishing pull requests', () => {
    it('DataBranch_WhenNewAndDataOnly_IsOpenedAutoMergedAssignedAndRecorded', () => {
      pushDataBranch('2026-07-06');

      const run = runSweep();

      expect(run.status, run.output).toBe(0);
      expect(calls()).toEqual(['pr list', 'pr create', ...FINISHING_CALLS]);
      expect(callLines().find((l) => l.startsWith('pr merge'))).toBe(`pr merge --auto --merge --delete-branch ${PR_URL} --match-head-commit ${branchTip(BRANCH)}`);
      expect(callLines().find((l) => l.startsWith('pr edit'))).toBe(`pr edit ${PR_URL} --add-assignee the-owner`);
    });

    it('DataBranch_WhenItMovesBetweenBeingJudgedAndAutoMergeBeingEnabled_IsParkedWithoutAutoMerge', () => {
      // The pull request is created from the branch's name, so it is at
      // whatever the branch holds by then - which nothing has judged.
      pushDataBranch('2026-07-06');
      let judged = '';

      const run = runSweep({
        beforeOpen: () => {
          judged = branchTip(BRANCH);
          gh.setTip(pushOnto(BRANCH, 'src/smuggled.ts', 'export {};\n'));
        },
      });

      expect(run.status, run.output).not.toBe(0);
      expect(calls()).toEqual(['pr list', 'pr create', 'pr merge', 'pr comment']);
      expect(callLines().find((l) => l.startsWith('pr merge'))).toBe(`pr merge --auto --merge --delete-branch ${PR_URL} --match-head-commit ${judged}`);
      expect(callLines().find((l) => l.startsWith('pr comment'))).toContain('parked for attention');
    });

    it('DataBranch_WhenOpened_SaysThatItsChecksWaitForAnApproval', () => {
      pushDataBranch('2026-07-06');

      runSweep();

      expect(callLines().find((l) => l.startsWith('pr create'))).toContain('until a person approves the run');
    });

    it('DataBranch_WhenCreateReportsFailureButThePullRequestExists_IsStillFinished', () => {
      // 22 September 2026, sweep run 35754290502: HTTP 502 from the create call,
      // and the pull request was there all the same.
      pushDataBranch('2026-07-06');
      flag('create-fails-after-creating');

      const run = runSweep();

      expect(run.status, run.output).toBe(0);
      expect(calls()).toEqual(['pr list', 'pr create', 'pr list', ...FINISHING_CALLS]);
    });

    it('DataBranch_WhenCreateFailsAndNoPullRequestExists_FailsTheJobWithoutMerging', () => {
      pushDataBranch('2026-07-06');
      flag('create-fails');

      const run = runSweep();

      expect(run.status, run.output).not.toBe(0);
      expect(calls()).not.toContain('pr merge');
      expect(calls()).not.toContain('issue comment');
    });

    it('DataBranch_WhenAnOpenPullRequestWasNeverSetUp_IsFinishedByTheNextSweep', () => {
      // What every sweep after the 502 found: an open pull request with no
      // auto-merge, no assignee, and no comment.
      pushDataBranch('2026-07-06');
      openPullRequest({});

      const run = runSweep();

      expect(run.status, run.output).toBe(0);
      expect(calls()).toEqual(['pr list', ...FINISHING_CALLS]);
      expect(calls()).not.toContain('pr create');
    });

    it('DataBranch_WhenItsPullRequestAlreadyHasAutoMerge_IsLeftAlone', () => {
      pushDataBranch('2026-07-06');
      openPullRequest({ autoMerge: true, assignees: ['the-owner'] });

      const run = runSweep();

      expect(run.status, run.output).toBe(0);
      expect(calls()).toEqual(['pr list']);
    });

    it('DataBranch_WhenAPersonTurnedAutoMergeOff_IsNotTurnedBackOn', () => {
      // The assignee marks a pull request the sweep finished once. Someone who
      // then holds it by disabling auto-merge must not be overridden.
      pushDataBranch('2026-07-06');
      openPullRequest({ autoMerge: false, assignees: ['the-owner'] });

      const run = runSweep();

      expect(run.status, run.output).toBe(0);
      expect(calls()).toEqual(['pr list']);
    });

    it('DataBranch_WhenItsPullRequestWasParkedWithAComment_IsNotCommentedOnAgain', () => {
      pushDataBranch('2026-07-06');
      openPullRequest({ comments: ['Auto-merge could not be enabled - this data PR is parked for attention.'] });

      const run = runSweep();

      expect(run.status, run.output).toBe(0);
      expect(calls()).toEqual(['pr list']);
    });

    it('DataBranch_WhenAutoMergeCannotBeEnabled_IsParkedAndTheJobFails', () => {
      pushDataBranch('2026-07-06');
      flag('merge-fails');

      const run = runSweep();

      expect(run.status, run.output).not.toBe(0);
      expect(calls()).toEqual(['pr list', 'pr create', 'pr merge', 'pr comment']);
    });

    // The second path is what the Special Contest Calls sweep pushes, to a
    // branch this sweep also iterates because its name starts with data/.
    it.each([
      ['2026-07-06', 'src/smuggled.ts'],
      ['scc-2026-11-01', 'reference-data/rsgb-special-contest-calls.csv'],
    ])('DataBranch_WhenItTouchesANonDataPath_IsOpenedForReviewAndNeverAutoMerged (data/%s, %s)', (key, nonDataPath) => {
      pushDataBranch(key, nonDataPath);

      const run = runSweep();

      expect(run.status, run.output).toBe(0);
      expect(run.planned).toEqual([]);
      expect(calls()).toEqual(['pr list', 'pr create', 'pr comment']);
      expect(callLines().find((l) => l.startsWith('pr comment'))).toContain('needs human review');
    });

    it('DataBranch_WhenANonDataPullRequestWasNeverSetUp_GetsItsReviewCommentAndNoAutoMerge', () => {
      pushDataBranch('2026-07-06', 'src/smuggled.ts');
      openPullRequest({});

      const run = runSweep();

      expect(run.status, run.output).toBe(0);
      expect(calls()).toEqual(['pr list', 'pr comment']);
    });

    // The allowlist is judged on the repository's own data branch, so the sweep
    // may only ever act on a pull request that is that branch at that commit.
    // Anyone can open a pull request from a fork whose branch carries a data
    // branch's name, and a lookup by head name returns it.
    it('DataBranch_WhenAForkHoldsAPullRequestOfTheSameName_OpensItsOwnAndNeverMergesTheForks', () => {
      pushDataBranch('2026-07-06');
      openPullRequest({ fromAFork: true });

      const run = runSweep();

      expect(run.status, run.output).toBe(0);
      expect(run.planned.map((p) => p.branch)).toEqual([BRANCH]);
      expect(calls()).toEqual(['pr list', 'pr create', ...FINISHING_CALLS]);
      expect(callsNaming(FOREIGN_PR_URL)).toEqual([]);
      // The same search does find the sweep's own pull request, so the empty
      // result above is not a search that can find nothing.
      expect(callsNaming(PR_URL).length).toBeGreaterThan(0);
      expect(callLines().find((l) => l.startsWith('pr merge'))).toBe(`pr merge --auto --merge --delete-branch ${PR_URL} --match-head-commit ${branchTip(BRANCH)}`);
    });

    it('DataBranch_WhenOnlyAForksPullRequestExistsAndCreateFails_FailsTheJobWithoutMerging', () => {
      pushDataBranch('2026-07-06');
      openPullRequest({ fromAFork: true });
      flag('create-fails');

      const run = runSweep();

      expect(run.status, run.output).not.toBe(0);
      expect(calls()).toEqual(['pr list', 'pr create', 'pr list']);
      expect(callsNaming(FOREIGN_PR_URL)).toEqual([]);
    });

    it('DataBranch_WhenAnOpenPullRequestIsNotAtTheBranchTip_IsNotActedOn', () => {
      // What was judged against the allowlist is the tip; a pull request at any
      // other commit is not the thing that was judged.
      pushDataBranch('2026-07-06');
      openPullRequest({ head: '0000000000000000000000000000000000000000' });

      const run = runSweep();

      expect(run.status, run.output).not.toBe(0);
      expect(calls()).toEqual(['pr list']);
    });

    it('DataBranch_WhenAlreadyMergedIntoMain_IsDeletedWithoutTouchingPullRequests', () => {
      pushDataBranch('2026-07-06');
      git(host, 'push', 'origin', 'HEAD:refs/heads/main');

      const run = runSweep();

      expect(run.status, run.output).toBe(0);
      expect(run.planned).toEqual([]);
      expect(calls()).toEqual([]);
      expect(() => git(origin, 'rev-parse', '--verify', 'refs/heads/data/2026-07-06')).toThrow();
    });

    it('Sweep_WhenThereAreNoDataBranches_DoesNothing', () => {
      const run = runSweep();

      expect(run.status, run.output).toBe(0);
      expect(run.planned).toEqual([]);
      expect(calls()).toEqual([]);
    });
  });
});
