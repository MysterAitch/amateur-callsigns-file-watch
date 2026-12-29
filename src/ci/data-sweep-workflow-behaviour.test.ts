import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { execFileSync, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { FOREIGN_PR_URL, GhStandIn, PR_URL, RUNS_HERE, git, requireBashAndJq, stepScript } from './sweep-step-harness.ts';

// Test names follow Subject_Scenario_Outcome per project convention.
//
// The data sweep's shell step, EXECUTED: the step's script is lifted out of
// the workflow file and run by bash against real temporary git repositories,
// with a stand-in `gh` that answers from a state directory and records every
// call (sweep-step-harness.ts). The sibling structure test pins the script's
// text; this pins what the script does, which is the only way to see a fault
// in its control flow.
//
// It exists because of the 22 September 2026 publication. `gh pr create`
// answered HTTP 502 after the pull request had been created, the step stopped
// there, and every later sweep saw an open pull request and moved on - so the
// pull request never had auto-merge enabled, an assignee, or a digest entry.

const WORKFLOW = path.join('.github', 'workflows', 'data-sweep.yml');
const STEP_NAME = 'Open PRs for data branches';

describe.skipIf(!RUNS_HERE)('data sweep step, executed', { tags: ['unit'] }, () => {
  let root: string;
  let origin: string;
  let runner: string; // plays the workflow's checkout of main
  let host: string; // plays the fetch host pushing data/* branches
  let gh: GhStandIn;

  beforeAll(requireBashAndJq);

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'callsigns-sweep-'));
    origin = path.join(root, 'origin.git');
    runner = path.join(root, 'runner');
    host = path.join(root, 'host');

    execFileSync('git', ['init', '--bare', '--initial-branch=main', origin], { stdio: 'pipe' });
    execFileSync('git', ['clone', origin, host], { stdio: 'pipe' });
    git(host, 'config', 'user.name', 'Fetch Host');
    git(host, 'config', 'user.email', 'host@test.invalid');
    fs.mkdirSync(path.join(host, 'archive', '2026-01-01'), { recursive: true });
    fs.writeFileSync(path.join(host, 'archive', '2026-01-01', 'raw.csv'), 'seed\n');
    git(host, 'add', '-A');
    git(host, 'commit', '-m', 'seed');
    git(host, 'push', 'origin', 'main');
    execFileSync('git', ['clone', origin, runner], { stdio: 'pipe' });

    gh = new GhStandIn(root);
    fs.writeFileSync(path.join(root, 'sweep.sh'), stepScript(WORKFLOW, 'sweep', STEP_NAME));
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
  const calls = (): string[] => gh.calls();
  const callLines = (): string[] => gh.callLines();
  const callsNaming = (prUrl: string): string[] => gh.callsNaming(prUrl);

  function runSweep(): { status: number | null; output: string } {
    // A real run checks main out as the job starts, so its view of main is
    // current; the step itself fetches only data/*.
    git(runner, 'pull', '--quiet', '--ff-only');
    const result = spawnSync('bash', [path.join(root, 'sweep.sh')], {
      cwd: runner,
      encoding: 'utf8',
      env: gh.env(),
    });
    return { status: result.status, output: `${result.stdout}\n${result.stderr}` };
  }

  const FINISHING_CALLS = ['pr merge', 'api repos/example/repo', 'pr edit', 'issue list', 'issue comment'];

  it('DataBranch_WhenNewAndDataOnly_IsOpenedAutoMergedAssignedAndRecorded', () => {
    pushDataBranch('2026-07-06');

    const run = runSweep();

    expect(run.status, run.output).toBe(0);
    expect(calls()).toEqual(['pr list', 'pr create', ...FINISHING_CALLS]);
    expect(callLines().find((l) => l.startsWith('pr merge'))).toBe(`pr merge --auto --merge --delete-branch ${PR_URL}`);
    expect(callLines().find((l) => l.startsWith('pr edit'))).toBe(`pr edit ${PR_URL} --add-assignee the-owner`);
  });

  // The steps a publication still needs from a person are met only at the
  // moment it lands, months apart, so the pull request itself carries them.
  it('DataBranch_WhenOpenedAsAPullRequest_TellsItsReaderEveryStepThatStillNeedsAPerson', () => {
    pushDataBranch('2026-07-06');

    const run = runSweep();

    expect(run.status, run.output).toBe(0);
    const created = callLines().find((l) => l.startsWith('pr create')) ?? '';
    expect(created).toContain('Approve the workflow run');
    expect(created).toContain('regenerated-goldens');
    expect(created).toContain('npm run dataset:status');
    expect(created).toContain('run the CI/CD workflow on main by hand');
    expect(created).toContain('the site is not published until then');
    // In the order a person meets them: the publish step is after the merge.
    const order = ['Approve the workflow run', 'what changed in this list', 'regenerated-goldens', 'npm run dataset:status', 'After it merges', 'run the CI/CD workflow on main by hand']
      .map((step) => created.indexOf(step));
    expect(order).toEqual([...order].sort((a, b) => a - b));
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

  // The judgement is repeated on every sweep, not made once. Auto-merge was
  // enabled on a branch that was data-only when judged; the key that pushed it
  // can push again, and the pull request follows the branch.
  it('DataBranch_WhenItsAutoMergingPullRequestNowTouchesANonDataPath_HasAutoMergeWithdrawnAndSaysWhy', () => {
    pushDataBranch('2026-07-06', 'src/smuggled.ts');
    openPullRequest({ autoMerge: true, assignees: ['the-owner'] });

    const run = runSweep();

    expect(run.status, run.output).toBe(0);
    expect(calls()).toEqual(['pr list', 'pr merge', 'pr comment']);
    expect(callLines().find((l) => l.startsWith('pr merge'))).toBe(`pr merge --disable-auto ${PR_URL}`);
    expect(callLines().find((l) => l.startsWith('pr comment'))).toContain('auto-merge has been turned off');
  });

  // What a real publication gains after it is opened: the regenerated reports
  // and the status file, committed by hand, and main merged in to bring it up
  // to date. None of that ends auto-merge; what the sweep accepts under the
  // generated paths, and why, is stated in the workflow.

  // Main as a real one stands: reports and the status file already tracked,
  // with an entry report for the publication already held.
  function seedGeneratedFilesOnMain(): void {
    fs.mkdirSync(path.join(host, 'reports', 'entries'), { recursive: true });
    fs.mkdirSync(path.join(host, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(host, 'archive', '2026-01-01', 'meta.json'), '{}\n');
    fs.writeFileSync(path.join(host, 'reports', 'summary.md'), 'as of the first publication\n');
    fs.writeFileSync(path.join(host, 'reports', 'entries', '2026-01-01.md'), 'entry\n');
    fs.writeFileSync(path.join(host, 'docs', 'dataset-status.md'), 'one entry\n');
    git(host, 'add', '-A');
    git(host, 'commit', '-m', 'generated files on main');
    git(host, 'push', 'origin', 'main');
  }

  // A data branch for 2026-07-06 with an auto-merging pull request, then one
  // more commit made by `change` and pushed, as a person committing the
  // regenerated files would.
  function autoMergingBranchThenPushed(change: () => void): void {
    seedGeneratedFilesOnMain();
    pushDataBranch('2026-07-06');
    fs.writeFileSync(path.join(host, 'archive', '2026-07-06', 'meta.json'), '{}\n');
    change();
    git(host, 'add', '-A');
    git(host, 'commit', '-m', 'reports: regenerate');
    git(host, 'push', 'origin', 'HEAD:refs/heads/data/2026-07-06');
    gh.setTip(git(host, 'rev-parse', 'HEAD'));
    openPullRequest({ autoMerge: true, assignees: ['the-owner'] });
  }

  function expectLeftAlone(): void {
    const run = runSweep();
    expect(run.status, run.output).toBe(0);
    expect(calls()).toEqual(['pr list']);
  }

  function expectAutoMergeWithdrawn(): void {
    const run = runSweep();
    expect(run.status, run.output).toBe(0);
    expect(calls()).toEqual(['pr list', 'pr merge', 'pr comment']);
    expect(callLines().find((l) => l.startsWith('pr merge'))).toBe(`pr merge --disable-auto ${PR_URL}`);
  }

  // Known answer, the shape of the 24 December 2026 publication: existing
  // reports and the status file modified, and one file added, the entry report
  // of the publication this branch adds.
  it('DataBranch_WhenItsAutoMergingPullRequestGainsTheRegeneratedFiles_KeepsAutoMerge', () => {
    autoMergingBranchThenPushed(() => {
      fs.writeFileSync(path.join(host, 'reports', 'summary.md'), 'as of the second publication\n');
      fs.writeFileSync(path.join(host, 'reports', 'entries', '2026-01-01.md'), 'entry, now with a successor\n');
      fs.writeFileSync(path.join(host, 'reports', 'entries', '2026-07-06.md'), 'entry\n');
      fs.writeFileSync(path.join(host, 'docs', 'dataset-status.md'), 'two entries\n');
    });

    expectLeftAlone();
  });

  // The build's report check compares tracked files with what regeneration
  // writes, so it cannot see a file regeneration never writes. Each of these
  // would pass that check; the sweep is what refuses them.
  it.each([
    ['a report no regeneration writes', (): void => fs.writeFileSync(path.join(host, 'reports', 'extra.md'), 'not generated\n')],
    ['an entry report for a publication already on main', (): void => fs.writeFileSync(path.join(host, 'reports', 'entries', '2026-01-01--0a.md'), 'not generated\n')],
    ['an entry report for a publication that is not held', (): void => fs.writeFileSync(path.join(host, 'reports', 'entries', '2026-07-07.md'), 'not generated\n')],
    ['an entry report under a name that is not a publication key', (): void => fs.writeFileSync(path.join(host, 'reports', 'entries', 'notes.md'), 'not generated\n')],
    ['a report deleted', (): void => fs.rmSync(path.join(host, 'reports', 'summary.md'))],
    ['a report made executable', (): void => fs.chmodSync(path.join(host, 'reports', 'summary.md'), 0o755)],
    ['a report replaced by a link', (): void => {
      fs.rmSync(path.join(host, 'reports', 'summary.md'));
      fs.symlinkSync('../archive/2026-01-01/raw.csv', path.join(host, 'reports', 'summary.md'));
    }],
    ['a second file beside the status file', (): void => fs.writeFileSync(path.join(host, 'docs', 'other.md'), 'not generated\n')],
  ])('DataBranch_WhenItsAutoMergingPullRequestGains_%s_HasAutoMergeWithdrawn', (_what, change) => {
    autoMergingBranchThenPushed(change);

    expectAutoMergeWithdrawn();
  });

  // Known answer: two branches. The first has no history in common with main,
  // so it cannot be compared with it at all; the second is an auto-merging
  // pull request that no longer passes. The second must still be held.
  it('DataBranch_WhenAnEarlierBranchSharesNoHistoryWithMain_IsStillHeldInTheSameSweep', () => {
    git(host, 'checkout', '--quiet', '--orphan', 'unrelated');
    git(host, 'rm', '--quiet', '-rf', '.');
    fs.writeFileSync(path.join(host, 'alone.txt'), 'no parent\n');
    git(host, 'add', '-A');
    git(host, 'commit', '--quiet', '-m', 'unrelated history');
    git(host, 'push', 'origin', 'HEAD:refs/heads/data/2026-01-02');
    git(host, 'checkout', '--quiet', '-B', 'main', 'origin/main');
    pushDataBranch('2026-07-06', 'src/smuggled.ts');
    openPullRequest({ autoMerge: true, assignees: ['the-owner'] });

    runSweep();

    expect(callLines()).toContain(`pr merge --disable-auto ${PR_URL}`);
  });

  // Known answer: the first branch's pull request cannot be created, which
  // ends the handling of that branch with an error.
  it('DataBranch_WhenAnEarlierBranchsPullRequestCannotBeCreated_IsStillHeldInTheSameSweep', () => {
    git(host, 'checkout', '--quiet', '-B', 'earlier', 'origin/main');
    fs.mkdirSync(path.join(host, 'archive', '2026-01-02'), { recursive: true });
    fs.writeFileSync(path.join(host, 'archive', '2026-01-02', 'raw.csv'), 'earlier\n');
    git(host, 'add', '-A');
    git(host, 'commit', '-m', 'Update amateur callsigns CSV (2026-01-02)');
    git(host, 'push', 'origin', 'HEAD:refs/heads/data/2026-01-02');
    git(host, 'checkout', '--quiet', '-B', 'main', 'origin/main');
    pushDataBranch('2026-07-06', 'src/smuggled.ts');
    openPullRequest({ autoMerge: true, assignees: ['the-owner'] });
    flag('create-fails');

    const run = runSweep();

    expect(run.status, run.output).toBe(1);
    expect(callLines()).toContain(`pr merge --disable-auto ${PR_URL}`);
  });

  // Made a draft by an earlier sweep because auto-merge could not be turned
  // off. Turning it off is tried again every sweep; the comment is not.
  it('DataBranch_WhenAlreadyMadeADraftAndAutoMergeStillCannotBeWithdrawn_RetriesWithoutCommentingAgain', () => {
    pushDataBranch('2026-07-06', 'src/smuggled.ts');
    gh.openPullRequest({ autoMerge: true, assignees: ['the-owner'], draft: true, head: gh.tip() });
    flag('disable-auto-fails');

    const run = runSweep();

    expect(run.status, run.output).toBe(1);
    expect(calls()).toEqual(['pr list', 'pr merge']);
  });

  // Known answer: main gains a source file after the branch was cut, and the
  // branch merges main in. Merging the branch then changes only data on main.
  it('DataBranch_WhenItsAutoMergingPullRequestIsBroughtUpToDateWithMain_KeepsAutoMerge', () => {
    pushDataBranch('2026-07-06');
    const dataTip = git(host, 'rev-parse', 'HEAD');
    git(host, 'checkout', '--quiet', '-B', 'main', 'origin/main');
    fs.mkdirSync(path.join(host, 'src'), { recursive: true });
    fs.writeFileSync(path.join(host, 'src', 'reviewed.ts'), 'landed on main by review\n');
    git(host, 'add', '-A');
    git(host, 'commit', '-m', 'a reviewed change on main');
    git(host, 'push', 'origin', 'main');
    git(host, 'checkout', '--quiet', '--detach', dataTip);
    git(host, 'merge', '--quiet', '--no-ff', '-m', 'Merge main into the data branch', 'main');
    git(host, 'push', 'origin', 'HEAD:refs/heads/data/2026-07-06');
    gh.setTip(git(host, 'rev-parse', 'HEAD'));
    openPullRequest({ autoMerge: true, assignees: ['the-owner'] });

    const run = runSweep();

    expect(run.status, run.output).toBe(0);
    expect(calls()).toEqual(['pr list']);
  });

  // Known answer: as above, but the branch's merge quietly drops the file main
  // had gained. The branch's own commits list only data; merging it would take
  // the reviewed file off main.
  it('DataBranch_WhenItsUpdateFromMainUndoesAChangeOnMain_HasAutoMergeWithdrawn', () => {
    pushDataBranch('2026-07-06');
    const dataTip = git(host, 'rev-parse', 'HEAD');
    git(host, 'checkout', '--quiet', '-B', 'main', 'origin/main');
    fs.mkdirSync(path.join(host, 'src'), { recursive: true });
    fs.writeFileSync(path.join(host, 'src', 'reviewed.ts'), 'landed on main by review\n');
    git(host, 'add', '-A');
    git(host, 'commit', '-m', 'a reviewed change on main');
    git(host, 'push', 'origin', 'main');
    git(host, 'checkout', '--quiet', '--detach', dataTip);
    git(host, 'merge', '--quiet', '--no-ff', '--no-commit', 'main');
    git(host, 'rm', '--quiet', '-f', 'src/reviewed.ts');
    git(host, 'commit', '--quiet', '-m', 'Merge main into the data branch');
    git(host, 'push', 'origin', 'HEAD:refs/heads/data/2026-07-06');
    gh.setTip(git(host, 'rev-parse', 'HEAD'));
    openPullRequest({ autoMerge: true, assignees: ['the-owner'] });

    const run = runSweep();

    expect(run.status, run.output).toBe(0);
    expect(calls()).toEqual(['pr list', 'pr merge', 'pr comment']);
    expect(callLines().find((l) => l.startsWith('pr merge'))).toBe(`pr merge --disable-auto ${PR_URL}`);
  });

  // The wider list is for a pull request already judged once as a plain
  // publication. A branch that ARRIVES with reports is not one.
  it('DataBranch_WhenNewAndItAlreadyCarriesReports_IsOpenedForReviewAndNeverAutoMerged', () => {
    pushDataBranch('2026-07-06', 'reports/deep/summary.md');

    const run = runSweep();

    expect(run.status, run.output).toBe(0);
    expect(calls()).toEqual(['pr list', 'pr create', 'pr comment']);
  });

  // A publication the fetch host kept and did not process arrives on a data
  // branch that adds its two kept files and nothing else (sendKeptPublication
  // in scheduled-run.ts). It must reach a person and must never merge by
  // itself: that its path is outside the allowlist is the whole of what stops
  // it.
  function pushKeptBranch(...alsoChanging: string[]): void {
    const kept = path.join(host, 'kept-publications', 'abababababab');
    fs.mkdirSync(kept, { recursive: true });
    fs.writeFileSync(path.join(kept, 'raw.csv'), 'a refused publication\r\n');
    fs.writeFileSync(path.join(kept, 'refusal.json'), '{}\n');
    for (const file of alsoChanging) {
      fs.mkdirSync(path.dirname(path.join(host, file)), { recursive: true });
      fs.writeFileSync(path.join(host, file), 'something else\n');
    }
    git(host, 'add', '-A');
    git(host, 'commit', '-m', 'Keep a publication that was not processed (sha256 abab)', '-m', '2 columns hold values shaped like callsigns');
    git(host, 'push', 'origin', 'HEAD:refs/heads/data/kept-abababababab');
    gh.setTip(git(host, 'rev-parse', 'HEAD'));
  }

  it('DataBranch_WhenItHoldsOnlyAKeptPublication_IsOpenedForReviewAndNeverAutoMerged', () => {
    pushKeptBranch();

    const run = runSweep();

    expect(run.status, run.output).toBe(0);
    expect(calls()).toEqual(['pr list', 'pr create', 'pr comment']);
    expect(callLines().some((line) => line.startsWith('pr merge'))).toBe(false);
  });

  it('DataBranch_WhenItHoldsOnlyAKeptPublication_IsOpenedAsADraftThatSaysWhatItIsAndNotToMergeIt', () => {
    // Given a publication's own text, this pull request told its reader to
    // commit the reports, then merge and publish - for a file that was never
    // processed, and beside a README that says not to merge it.
    pushKeptBranch();

    const run = runSweep();

    expect(run.status, run.output).toBe(0);
    const created = callLines().find((line) => line.startsWith('pr create')) ?? '';
    expect(created).toContain('--draft');
    expect(created).toContain('--title Do not merge: a publication kept and not processed (abababababab)');
    for (const said of [
      'a file Ofcom published that the mirror could not process',
      '## Do not merge this',
      'kept-publications/abababababab/raw.csv',
      '## Why it was kept',
      '2 columns hold values shaped like callsigns',
      '## What to do',
      'Change the processing rules',
      'close this pull request without merging',
      '#a-publication-was-kept-and-not-processed',
    ]) expect(created, said).toContain(said);
    // None of a publication's steps: there is nothing here to merge or publish.
    for (const unsaid of ['Automated data publication', 'regenerated-goldens', 'npm run dataset:status', 'After it merges', 'Publish the site']) {
      expect(created, unsaid).not.toContain(unsaid);
    }
    const comment = callLines().find((line) => line.startsWith('pr comment')) ?? '';
    expect(comment).toContain('Do not merge');
  });

  it('DataBranch_WhenItHoldsOnlyAKeptPublication_IsLeftAsItIsByTheNextSweep', () => {
    // As the first sweep leaves it: open, with the sweep's comment on it.
    pushKeptBranch();
    openPullRequest({ comments: ['Do not merge this pull request.'] });

    const run = runSweep();

    expect(run.status, run.output).toBe(0);
    expect(calls()).toEqual(['pr list']);
  });

  it('DataBranch_WhenNamedAsKeptButChangingOtherPaths_IsNotGivenTheKeptTextAndIsHeldForReview', () => {
    // The name is the branch's to choose. Only a branch whose every change is
    // under kept-publications/ is described as a kept publication.
    pushKeptBranch('src/smuggled.ts');

    const run = runSweep();

    expect(run.status, run.output).toBe(0);
    const created = callLines().find((line) => line.startsWith('pr create')) ?? '';
    expect(created).not.toContain('a publication kept and not processed (abababababab)');
    expect(created).not.toContain('--draft');
    expect(callLines().some((line) => line.startsWith('pr merge'))).toBe(false);
    expect(callLines().find((line) => line.startsWith('pr comment')) ?? '').toContain('needs human review');
  });

  it('DataBranch_WhenAutoMergeCannotBeWithdrawn_IsMadeADraftSoItCannotMergeAndTheJobFails', () => {
    pushDataBranch('2026-07-06', 'src/smuggled.ts');
    openPullRequest({ autoMerge: true, assignees: ['the-owner'] });
    flag('disable-auto-fails');

    const run = runSweep();

    expect(run.status, run.output).toBe(1);
    expect(calls()).toEqual(['pr list', 'pr merge', 'pr ready', 'pr comment']);
    expect(callLines().find((l) => l.startsWith('pr ready'))).toBe(`pr ready --undo ${PR_URL}`);
    expect(run.output).toContain('could not be turned off');
  });

  it('DataBranch_WhenAutoMergeCanNeitherBeWithdrawnNorThePullRequestMadeADraft_FailsTheJobNamingIt', () => {
    pushDataBranch('2026-07-06', 'src/smuggled.ts');
    openPullRequest({ autoMerge: true, assignees: ['the-owner'] });
    flag('disable-auto-fails');
    flag('draft-fails');

    const run = runSweep();

    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${PR_URL} can still merge`);
  });

  // One branch's failure must not leave a later branch unjudged.
  it('DataBranch_WhenAnEarlierBranchCouldNotBeHeld_IsStillJudgedInTheSameSweep', () => {
    pushDataBranch('2026-07-06', 'src/smuggled.ts');
    openPullRequest({ autoMerge: true, assignees: ['the-owner'] });
    flag('disable-auto-fails');
    git(host, 'checkout', '--quiet', '-B', 'later', 'origin/main');
    fs.mkdirSync(path.join(host, 'archive', '2026-08-01'), { recursive: true });
    fs.writeFileSync(path.join(host, 'archive', '2026-08-01', 'raw.csv'), 'later\n');
    git(host, 'add', '-A');
    git(host, 'commit', '-m', 'Update amateur callsigns CSV (2026-08-01)');
    git(host, 'push', 'origin', 'HEAD:refs/heads/data/2026-08-01');

    const run = runSweep();

    expect(run.status, run.output).toBe(1);
    expect(callLines().filter((l) => l.startsWith('pr list --head data/2026-08-01'))).toHaveLength(1);
  });

  // Withdrawn once, then left: the comment is not repeated every hour.
  it('DataBranch_WhenItsNonDataPullRequestHasNoAutoMerge_IsNotActedOnAgain', () => {
    pushDataBranch('2026-07-06', 'src/smuggled.ts');
    openPullRequest({ comments: ['auto-merge has been turned off'] });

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
    expect(calls()).toEqual(['pr list', 'pr create', 'pr comment']);
    expect(callLines().find((l) => l.startsWith('pr comment'))).toContain('needs human review');
  });

  // Whoever can push a data branch can push a tag, and git reads a short name
  // as a tag before it reads it as a remote branch. The job's checkout fetches
  // tags, so a tag can stand in for main, or for the data branch, in any
  // command given the short name.
  function pushTag(name: string, commit: string): void {
    git(host, 'push', 'origin', `${commit}:refs/tags/${name}`);
    git(runner, 'fetch', '--quiet', '--tags', 'origin');
  }

  // Known answer: the branch is two commits ahead of main, the first adding
  // source code. A tag named like main sits on that first commit, so measured
  // from the tag the branch adds only data.
  it('DataBranch_WhenATagNamedLikeMainHidesItsNonDataCommit_IsStillOpenedForReviewAndNeverAutoMerged', () => {
    fs.mkdirSync(path.join(host, 'src'), { recursive: true });
    fs.writeFileSync(path.join(host, 'src', 'smuggled.ts'), 'not data\n');
    git(host, 'add', '-A');
    git(host, 'commit', '-m', 'not a publication');
    const hidden = git(host, 'rev-parse', 'HEAD');
    pushDataBranch('2026-07-06');
    pushTag('origin/main', hidden);

    const run = runSweep();

    expect(run.status, run.output).toBe(0);
    expect(calls()).toEqual(['pr list', 'pr create', 'pr comment']);
    expect(callLines().find((l) => l.startsWith('pr comment'))).toContain('needs human review');
  });

  // Known answer: the branch is one data commit ahead of main. A tag named
  // like main sits on the branch tip, so measured from the tag it is not ahead
  // at all, which is how a merged leftover looks.
  it('DataBranch_WhenATagNamedLikeMainSitsOnItsTip_IsNotDeletedAsALeftover', () => {
    pushDataBranch('2026-07-06');
    pushTag('origin/main', gh.tip());

    const run = runSweep();

    expect(run.status, run.output).toBe(0);
    expect(git(host, 'ls-remote', '--heads', 'origin', 'data/2026-07-06')).toContain(gh.tip());
    expect(calls()).toEqual(['pr list', 'pr create', ...FINISHING_CALLS]);
  });

  // The fetch host pushing between the sweep reading a branch and deleting it:
  // a `git` that lets the host's push land first, then does what was asked.
  function hostPushesAsTheSweepStartsToDelete(branch: string, commit: string): void {
    const real = execFileSync('bash', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
    fs.writeFileSync(path.join(gh.binDir, 'git'), [
      '#!/usr/bin/env bash',
      `if [ "$1" = push ]; then "${real}" -C "${host}" push --quiet origin "${commit}:refs/heads/${branch}"; fi`,
      `exec "${real}" "$@"`,
      '',
    ].join('\n'), { mode: 0o755 });
  }

  it('DataBranch_WhenFullyMergedIntoMain_IsDeleted', () => {
    git(host, 'push', 'origin', 'HEAD:refs/heads/data/2026-01-01');

    const run = runSweep();

    expect(run.status, run.output).toBe(0);
    expect(git(host, 'ls-remote', '--heads', 'origin', 'data/2026-01-01')).toBe('');
    expect(calls()).toEqual([]);
  });

  // Known answer: the branch is fully merged when it is read, and holds a new
  // publication by the time it would be deleted. Deleting it would lose that.
  it('DataBranch_WhenAPublicationLandsOnItJustBeforeItIsDeleted_IsKeptForTheNextSweep', () => {
    git(host, 'push', 'origin', 'HEAD:refs/heads/data/2026-01-01');
    fs.writeFileSync(path.join(host, 'archive', '2026-01-01', 'raw.csv'), 'a later publication\n');
    git(host, 'commit', '-a', '-m', 'Update amateur callsigns CSV (2026-01-01)');
    const late = git(host, 'rev-parse', 'HEAD');
    hostPushesAsTheSweepStartsToDelete('data/2026-01-01', late);

    const run = runSweep();

    expect(run.status, run.output).toBe(0);
    expect(git(host, 'ls-remote', '--heads', 'origin', 'data/2026-01-01')).toContain(late);
    expect(run.output).toContain('::warning::data/2026-01-01 was not deleted');
  });

  // Known answer: the branch takes a source file off main by moving it under
  // archive/. Read as a rename, only the archive path is listed; the deletion
  // of the source file is the half that matters.
  it('DataBranch_WhenItMovesASourceFileIntoTheArchive_IsOpenedForReviewAndNeverAutoMerged', () => {
    fs.mkdirSync(path.join(host, 'src'), { recursive: true });
    fs.writeFileSync(path.join(host, 'src', 'guard.ts'), 'export const guard = "a line long enough for git to pair the two paths as a rename";\n');
    git(host, 'add', '-A');
    git(host, 'commit', '-m', 'a source file on main');
    git(host, 'push', 'origin', 'main');
    fs.mkdirSync(path.join(host, 'archive', '2026-07-06'), { recursive: true });
    git(host, 'mv', 'src/guard.ts', 'archive/2026-07-06/guard.ts');
    pushDataBranch('2026-07-06');

    const run = runSweep();

    expect(run.status, run.output).toBe(0);
    expect(calls()).toEqual(['pr list', 'pr create', 'pr comment']);
    expect(callLines().find((l) => l.startsWith('pr comment'))).toContain('needs human review');
  });

  // Known answer: the branch touches only data paths, but one of its commits
  // is a merge. A merge can leave the branch with more than one merge base
  // against main, and then the listed changes are measured from whichever base
  // git picks, not from what merging the branch would do to main. The fetch
  // host rebases and never merges, so a merge is never a plain publication.
  it('DataBranch_WhenItsOwnHistoryHoldsAMergeCommit_IsOpenedForReviewAndNeverAutoMerged', () => {
    git(host, 'checkout', '--quiet', '-b', 'side');
    fs.mkdirSync(path.join(host, 'archive', '2026-07-05'), { recursive: true });
    fs.writeFileSync(path.join(host, 'archive', '2026-07-05', 'raw.csv'), 'side\n');
    git(host, 'add', '-A');
    git(host, 'commit', '-m', 'side data');
    git(host, 'checkout', '--quiet', 'main');
    git(host, 'merge', '--quiet', '--no-ff', '-m', 'a merge on the data branch', 'side');
    pushDataBranch('2026-07-06');

    const run = runSweep();

    expect(run.status, run.output).toBe(0);
    expect(calls()).toEqual(['pr list', 'pr create', 'pr comment']);
    expect(callLines().find((l) => l.startsWith('pr comment'))).toContain('needs human review');
  });

  // Known answer: one data-only branch. A tag carrying the branch's own short
  // name makes git print a longer short name for the branch, so a branch name
  // cut from it would be wrong.
  it('DataBranch_WhenATagCarriesItsShortName_IsStillOpenedUnderItsOwnBranchName', () => {
    pushDataBranch('2026-07-06');
    pushTag('origin/data/2026-07-06', git(host, 'rev-parse', 'origin/main'));

    const run = runSweep();

    expect(run.status, run.output).toBe(0);
    expect(callLines().find((l) => l.startsWith('pr create'))).toContain('--head data/2026-07-06 ');
    expect(calls()).toEqual(['pr list', 'pr create', ...FINISHING_CALLS]);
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
    expect(calls()).toEqual(['pr list', 'pr create', ...FINISHING_CALLS]);
    expect(callsNaming(FOREIGN_PR_URL)).toEqual([]);
    // The same search does find the sweep's own pull request, so the empty
    // result above is not a search that can find nothing.
    expect(callsNaming(PR_URL).length).toBeGreaterThan(0);
    expect(callLines().find((l) => l.startsWith('pr merge'))).toBe(`pr merge --auto --merge --delete-branch ${PR_URL}`);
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
    flag('create-fails');

    const run = runSweep();

    expect(run.status, run.output).not.toBe(0);
    expect(calls()).not.toContain('pr merge');
    expect(calls()).not.toContain('pr edit');
  });

  it('DataBranch_WhenAlreadyMergedIntoMain_IsDeletedWithoutTouchingPullRequests', () => {
    pushDataBranch('2026-07-06');
    git(host, 'push', 'origin', 'HEAD:refs/heads/main');

    const run = runSweep();

    expect(run.status, run.output).toBe(0);
    expect(calls()).toEqual([]);
    expect(() => git(origin, 'rev-parse', '--verify', 'refs/heads/data/2026-07-06')).toThrow();
  });

  it('Sweep_WhenThereAreNoDataBranches_DoesNothing', () => {
    const run = runSweep();

    expect(run.status, run.output).toBe(0);
    expect(calls()).toEqual([]);
  });
});
