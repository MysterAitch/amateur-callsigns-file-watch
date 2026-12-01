import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { execFileSync, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { FOREIGN_PR_URL, GhStandIn, PR_URL, RUNS_HERE, git, requireBashAndJq, stepScript } from './sweep-step-harness.ts';

// Test names follow Subject_Scenario_Outcome per project convention.
//
// The Node pin check's writing step, EXECUTED against real temporary git
// repositories and the stand-in `gh` (sweep-step-harness.ts), and the shape of
// the workflow around it.

const WORKFLOW = path.join('.github', 'workflows', 'node-pin.yml');
const STEP_NAME = 'Open or move the pull request';
const ALARM_STEP_NAME = 'Fail the run while somebody must act';
const BRANCH = 'node-pin/update';
const TOKEN = 'stand-in-token';
const PUSH_URL = `https://x-access-token:${TOKEN}@github.com/example/repo.git`;

interface Proposal {
  target?: string;
  due?: boolean;
  urgent?: boolean;
  enough?: string;
  candidates?: string;
  pin?: string;
}

describe.skipIf(!RUNS_HERE)('Node pin check pull request step, executed', { tags: ['unit'] }, () => {
  let root: string;
  let origin: string;
  let seed: string; // plays everyone else who can push
  let runner: string; // plays the workflow's checkout of main
  let gh: GhStandIn;

  beforeAll(requireBashAndJq);

  // As the workflow checks out, afresh for every run: main, its whole history, and
  // no credential. The step leaves its checkout on the branch it pushed, so a
  // second run in the same one would not be a run that can happen.
  function checkOutRunner(): void {
    fs.rmSync(runner, { recursive: true, force: true });
    execFileSync('git', ['clone', `file://${origin}`, runner], { stdio: 'pipe' });
    git(runner, 'config', `url.file://${origin}.insteadOf`, PUSH_URL);
  }

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'callsigns-node-pin-'));
    origin = path.join(root, 'origin.git');
    seed = path.join(root, 'seed');
    runner = path.join(root, 'runner');

    execFileSync('git', ['init', '--bare', '--initial-branch=main', origin], { stdio: 'pipe' });
    execFileSync('git', ['clone', origin, seed], { stdio: 'pipe' });
    git(seed, 'config', 'user.name', 'Seed');
    git(seed, 'config', 'user.email', 'seed@test.invalid');
    fs.writeFileSync(path.join(seed, 'other.txt'), 'first\n');
    git(seed, 'add', '-A');
    git(seed, 'commit', '-m', 'first');
    fs.writeFileSync(path.join(seed, '.nvmrc'), '26.13.1\n');
    git(seed, 'add', '-A');
    git(seed, 'commit', '-m', 'seed');
    git(seed, 'push', 'origin', 'HEAD:refs/heads/main');

    gh = new GhStandIn(root);
    fs.writeFileSync(path.join(root, 'step.sh'), stepScript(WORKFLOW, 'check', STEP_NAME));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  function runStep(proposal: Proposal): { status: number | null; output: string } {
    const { pin = '26.13.1', target = '', due = false, urgent = false, candidates = target, enough = urgent ? target : '' } = proposal;
    checkOutRunner();
    const bodyDir = path.join(root, 'bodies');
    fs.mkdirSync(bodyDir, { recursive: true });
    for (const version of candidates.split(' ').filter((name) => /^[0-9.]+$/.test(name))) {
      fs.writeFileSync(path.join(bodyDir, `${version}.md`), textOf(version, pin));
    }
    const result = spawnSync('bash', [path.join(root, 'step.sh')], {
      cwd: runner,
      encoding: 'utf8',
      env: {
        ...gh.env(),
        GH_TOKEN: TOKEN,
        BRANCH,
        BODY_DIR: bodyDir,
        PIN: pin,
        TARGET: target,
        DUE: String(due),
        URGENT: String(urgent),
        ENOUGH: enough,
        CANDIDATES: candidates,
      },
    });
    return { status: result.status, output: `${result.stdout}\n${result.stderr}` };
  }

  // The text of a proposal, with the first line the decision step gives it.
  function textOf(version: string, pin = '26.13.1'): string {
    return `<!-- node-pin ${pin} to ${version} -->\nwhat it brings\n`;
  }

  // Somebody changes the pin on main by hand.
  function pinChangedByHand(version: string): void {
    git(seed, 'checkout', '-q', '-B', 'by-hand', 'origin/main');
    fs.writeFileSync(path.join(seed, '.nvmrc'), `${version}\n`);
    git(seed, 'add', '-A');
    git(seed, 'commit', '-m', 'by hand');
    git(seed, 'push', 'origin', 'HEAD:refs/heads/main');
  }

  function conflictsWithMain(): boolean {
    return spawnSync('git', ['merge-tree', '--write-tree', 'main', BRANCH], { cwd: origin }).status !== 0;
  }

  // A branch an earlier run, or somebody else, pushed.
  function pushBranch(files: Record<string, string>): string {
    git(seed, 'checkout', '-q', '-B', BRANCH, 'origin/main');
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(seed, name), text);
    git(seed, 'add', '-A');
    git(seed, 'commit', '-m', 'earlier');
    git(seed, 'push', '--force', 'origin', `HEAD:refs/heads/${BRANCH}`);
    return git(seed, 'rev-parse', 'HEAD');
  }

  function openedEarlier(version: string, options: { assigned?: boolean; started?: boolean; extra?: Record<string, string> } = {}): string {
    const { assigned = true, started = true, extra = {} } = options;
    const files = { '.nvmrc': `${version}\n`, ...extra };
    const head = pushBranch(files);
    gh.openPullRequest({ head, headName: BRANCH, title: `chore(node): pin Node ${version}`, body: textOf(version), assignees: assigned ? ['the-owner'] : [] });
    gh.startedRuns(...(started ? ['success'] : []));
    return head;
  }

  function branchHead(): string {
    return git(origin, 'for-each-ref', '--format=%(objectname)', `refs/heads/${BRANCH}`);
  }

  function proposed(): string {
    return git(origin, 'show', `${BRANCH}:.nvmrc`);
  }

  const OWNER = 'api repos/example/repo';
  const COMMENTS = 'api repos/example/repo/issues/7/comments?per_page=100';
  const COMMENT = 'api repos/example/repo/issues/7/comments';
  const FINISHING = ['pr edit', 'pr view', 'run list', 'workflow run'];
  const ASSIGNING = `pr edit ${PR_URL} --add-assignee the-owner`;

  it('NodePin_WhenNothingIsNewer_OpensNothing', () => {
    const run = runStep({});
    expect(run.status, run.output).toBe(0);
    expect(gh.calls()).toEqual(['pr list']);
    expect(branchHead()).toBe('');
  });

  it('NodePin_WhenAnOrdinaryReleaseIsNotDue_OpensNothing', () => {
    const run = runStep({ target: '26.14.0', due: false });
    expect(run.status, run.output).toBe(0);
    expect(gh.calls()).toEqual(['pr list']);
    expect(branchHead()).toBe('');
  });

  it('NodePin_WhenAReleaseIsDue_OpensOneAssignedPullRequestWithItsChecksStarted', () => {
    const run = runStep({ target: '26.14.0', due: true });
    expect(run.status, run.output).toBe(0);
    expect(gh.calls()).toEqual(['pr list', 'pr list', OWNER, 'pr create', ...FINISHING]);
    expect(gh.callLines().find((line) => line.startsWith('pr create'))).toContain(`--head ${BRANCH} --base main --title chore(node): pin Node 26.14.0 --body-file`);
    expect(gh.callLines()).toContain(`workflow run cicd.yaml --ref ${BRANCH}`);
    expect(gh.callLines()).toContain(ASSIGNING);
    expect(gh.callLines().find((line) => line.startsWith('run list'))).toContain(`--commit ${branchHead()}`);
    // Exactly the pin, on top of main as it is.
    expect(git(origin, 'diff', '--name-only', 'main', BRANCH)).toBe('.nvmrc');
    expect(git(origin, 'rev-parse', `${BRANCH}^`)).toBe(git(origin, 'rev-parse', 'main'));
    expect(execFileSync('git', ['show', `${BRANCH}:.nvmrc`], { cwd: origin, encoding: 'utf8' })).toBe('26.14.0\n');
  });

  it('NodePin_WhenItAlreadyProposesTheRelease_ChangesNothing', () => {
    const head = openedEarlier('26.14.0');
    for (const due of [true, false]) {
      const run = runStep({ target: '26.14.0', due });
      expect(run.status, run.output).toBe(0);
    }
    const looking = ['pr list', OWNER, 'pr view', 'run list'];
    expect(gh.calls()).toEqual([...looking, ...looking]);
    expect(branchHead()).toBe(head);
  });

  it('NodePin_WhenAnEarlierRunStoppedBeforeFinishing_FinishesItWhetherOrNotDue', () => {
    for (const due of [true, false]) {
      openedEarlier('26.14.0', { assigned: false, started: false });
      const run = runStep({ target: '26.14.0', due });
      expect(run.status, run.output).toBe(0);
      expect(gh.callLines()).toContain(ASSIGNING);
    }
    expect(gh.calls()).toEqual(['pr list', OWNER, ...FINISHING, 'pr list', OWNER, ...FINISHING]);
  });

  it('NodePin_WhenTheChecksWereNeverStartedOrOnlyCancelled_StartsThem', () => {
    for (const conclusions of [[], ['cancelled'], ['cancelled', 'cancelled']]) {
      const before = gh.calls().length;
      openedEarlier('26.14.0');
      gh.startedRuns(...conclusions);
      const run = runStep({ target: '26.14.0', due: true });
      expect(run.status, run.output).toBe(0);
      expect(gh.calls().slice(before), conclusions.join()).toEqual(['pr list', OWNER, 'pr view', 'run list', 'workflow run']);
    }
  });

  it('NodePin_WhenTheChecksAreRunningOrFailed_DoesNotStartThemAgain', () => {
    for (const conclusions of [[''], ['failure'], ['cancelled', '']]) {
      openedEarlier('26.14.0');
      gh.startedRuns(...conclusions);
      const run = runStep({ target: '26.14.0', due: true });
      expect(run.status, run.output).toBe(0);
    }
    expect(gh.calls()).not.toContain('workflow run');
  });

  it('NodePin_WhenANewerOrdinaryReleaseIsDue_MovesTheSamePullRequestQuietly', () => {
    const before = openedEarlier('26.14.0');
    gh.startedRuns();
    const run = runStep({ target: '26.15.0', due: true, candidates: '26.15.0 26.14.0' });
    expect(run.status, run.output).toBe(0);
    expect(gh.calls()).toEqual(['pr list', OWNER, 'pr view', 'pr edit', 'run list', 'workflow run']);
    expect(gh.callLines()[3]).toContain(`pr edit ${PR_URL} --title chore(node): pin Node 26.15.0 --body-file`);
    expect(gh.pullRequestsNow()).toContain('node-pin 26.13.1 to 26.15.0');
    expect(branchHead()).not.toBe(before);
    expect(proposed()).toBe('26.15.0');
    expect(git(origin, 'diff', '--name-only', 'main', BRANCH)).toBe('.nvmrc');
  });

  describe('when the release cannot wait', () => {
    const SECURITY = { target: '26.14.1', urgent: true, candidates: '26.14.1 26.14.0' };
    const SAID = '<!-- node-pin notice 26.14.1 -->\n@the-owner Node 26.14.1 is needed now';

    it('NodePin_WhenASecurityReleaseMovesAnOpenPullRequest_TellsTheOwnerOnce', () => {
      openedEarlier('26.14.0');
      const first = runStep(SECURITY);
      expect(first.status, first.output).toBe(0);
      expect(proposed()).toBe('26.14.1');
      expect(gh.noticesNow()).toContain(JSON.stringify(SAID).slice(1, -1));

      gh.listedAt(branchHead());
      const second = runStep(SECURITY);
      expect(second.status, second.output).toBe(0);
      expect(gh.calls().filter((call) => call === COMMENTS)).toHaveLength(2);
      expect(gh.calls().filter((call) => call === COMMENT)).toHaveLength(1);
    });

    it('NodePin_WhenASecurityReleaseIsProposedFresh_AlsoTellsTheOwner', () => {
      const run = runStep(SECURITY);
      expect(run.status, run.output).toBe(0);
      expect(gh.calls()).toContain('pr create');
      expect(gh.callLines()).toContain(ASSIGNING);
      expect(gh.calls()).toContain(COMMENT);
    });

    it('NodePin_WhenTellingTheOwnerFailsAfterThePush_IsRedAndDoneByTheNextRun', () => {
      openedEarlier('26.14.0', { assigned: false, started: false });
      gh.flag('notice-fails');
      expect(runStep(SECURITY).status).not.toBe(0);
      expect(proposed()).toBe('26.14.1');
      expect(gh.noticesNow().trim()).toBe('[]');
      // Everything else was done first, so only the comment is missing.
      expect(gh.calls().at(-1)).toBe(COMMENT);
      expect(gh.callLines()).toContain(ASSIGNING);
      expect(gh.callLines()).toContain(`workflow run cicd.yaml --ref ${BRANCH}`);
      expect(gh.pullRequestsNow()).toContain('pin Node 26.14.1');
      expect(gh.pullRequestsNow()).toContain('node-pin 26.13.1 to 26.14.1');

      gh.unflag('notice-fails');
      gh.listedAt(branchHead());
      const next = runStep(SECURITY);
      expect(next.status, next.output).toBe(0);
      expect(gh.noticesNow()).toContain('node-pin notice 26.14.1');
    });

    it('NodePin_WhenItSaidSoOfAnEarlierVersion_SaysSoAgainOfThisOne', () => {
      openedEarlier('26.14.1');
      gh.notices({ login: 'github-actions[bot]', body: SAID });
      const run = runStep({ target: '26.14.2', urgent: true, candidates: '26.14.2 26.14.1' });
      expect(run.status, run.output).toBe(0);
      expect(gh.noticesNow()).toContain('node-pin notice 26.14.2');
    });

    it('NodePin_WhenSomebodyElseWroteTheSameMark_StillTellsTheOwner', () => {
      openedEarlier('26.14.1');
      gh.notices({ login: 'somebody', body: SAID }, { login: 'github-actions[bot]', body: `quoting: ${SAID}` });
      const run = runStep(SECURITY);
      expect(run.status, run.output).toBe(0);
      expect(gh.calls()).toContain(COMMENT);
    });

    it('NodePin_WhenAnOrdinaryReleaseFollowsTheFix_LeavesTheOpenFixUntilThatIsDue', () => {
      const head = openedEarlier('26.14.1');
      gh.notices({ login: 'github-actions[bot]', body: SAID });
      const followed = { target: '26.15.0', urgent: true, enough: '26.15.0 26.14.1', candidates: '26.15.0 26.14.1' };
      const midweek = runStep(followed);
      expect(midweek.status, midweek.output).toBe(0);
      expect(branchHead()).toBe(head);
      expect(gh.calls()).not.toContain(COMMENT);

      const monday = runStep({ ...followed, due: true });
      expect(monday.status, monday.output).toBe(0);
      expect(proposed()).toBe('26.15.0');
    });

    it('NodePin_WhenItWasDeclined_FailsTheRun', () => {
      gh.closedPullRequest({ head: 'a'.repeat(40), headName: BRANCH, title: 'chore(node): pin Node 26.14.1' }, null);
      const run = runStep(SECURITY);
      expect(run.status).toBe(1);
      expect(run.output).toContain('26.14.1 is needed now');
    });

    it('NodePin_WhenSomebodyAddedToThePullRequestItMustMove_Fails', () => {
      const head = openedEarlier('26.14.0', { extra: { 'other.txt': 'a fix this Node needs\n' } });
      const run = runStep(SECURITY);
      expect(run.status).toBe(1);
      expect(run.output).toContain('changes more than .nvmrc');
      expect(branchHead()).toBe(head);
    });
  });

  it('NodePin_WhenThePinIsChangedByHandWhileOneIsOpen_RebuildsItOnTheNewPin', () => {
    const cases = [
      { byHand: '26.14.0', open: '26.15.0', proposal: { target: '26.15.0', candidates: '26.15.0' }, expected: '26.15.0' },
      { byHand: '26.13.0', open: '26.15.0', proposal: { target: '26.16.0', candidates: '26.16.0 26.15.0' }, expected: '26.16.0' },
    ];
    for (const { byHand, open, proposal, expected } of cases) {
      openedEarlier(open);
      pinChangedByHand(byHand);
      expect(conflictsWithMain(), byHand).toBe(true);
      const run = runStep({ ...proposal, pin: byHand });
      expect(run.status, run.output).toBe(0);
      expect(proposed()).toBe(expected);
      expect(conflictsWithMain(), byHand).toBe(false);
      expect(gh.pullRequestsNow()).toContain(`node-pin ${byHand} to ${expected}`);
    }
  });

  it('NodePin_WhenThePinIsChangedByHandUnderSomebodysWork_Fails', () => {
    const head = openedEarlier('26.15.0', { extra: { 'other.txt': 'a fix this Node needs\n' } });
    pinChangedByHand('26.14.0');
    const run = runStep({ pin: '26.14.0', target: '26.15.0' });
    expect(run.status).toBe(1);
    expect(run.output).toContain('was built when main pinned another version');
    expect(branchHead()).toBe(head);
  });

  it('NodePin_WhenMainMovedWithoutChangingThePin_LeavesTheOpenOneAsItIs', () => {
    const head = openedEarlier('26.14.0');
    git(seed, 'checkout', '-q', '-B', 'other', 'origin/main');
    fs.writeFileSync(path.join(seed, 'other.txt'), 'second\n');
    git(seed, 'commit', '-a', '-m', 'unrelated');
    git(seed, 'push', 'origin', 'HEAD:refs/heads/main');
    const run = runStep({ target: '26.14.0', due: true });
    expect(run.status, run.output).toBe(0);
    expect(branchHead()).toBe(head);
  });

  it('NodePin_WhenAMoveStoppedBeforeItsText_PutsTheTextRightWhetherOrNotDue', () => {
    openedEarlier('26.14.0');
    gh.flag('text-edit-fails');
    expect(runStep({ target: '26.15.0', due: true, candidates: '26.15.0 26.14.0' }).status).not.toBe(0);
    expect(proposed()).toBe('26.15.0');
    expect(gh.pullRequestsNow()).toContain('pin Node 26.14.0');

    gh.unflag('text-edit-fails');
    gh.listedAt(branchHead());
    const next = runStep({ target: '26.15.0', due: false, candidates: '26.15.0 26.14.0' });
    expect(next.status, next.output).toBe(0);
    expect(gh.pullRequestsNow()).toContain('pin Node 26.15.0');
    expect(gh.pullRequestsNow()).toContain('node-pin 26.13.1 to 26.15.0');
  });

  it('NodePin_WhenTheTitleIsAnotherVersions_PutsItRight', () => {
    const head = pushBranch({ '.nvmrc': '26.14.0\n' });
    gh.openPullRequest({ head, headName: BRANCH, title: 'chore(node): pin Node 26.15.0', body: textOf('26.14.0'), assignees: ['the-owner'] });
    const run = runStep({ target: '26.15.0', due: false, candidates: '26.15.0 26.14.0' });
    expect(run.status, run.output).toBe(0);
    expect(gh.pullRequestsNow()).toContain('pin Node 26.14.0');
    expect(branchHead()).toBe(head);
  });

  it('NodePin_WhenANewerReleaseIsNotDue_LeavesTheOpenOneAsItIs', () => {
    const before = openedEarlier('26.14.0');
    const run = runStep({ target: '26.14.1', due: false, candidates: '26.14.1 26.14.0' });
    expect(run.status, run.output).toBe(0);
    expect(branchHead()).toBe(before);
  });

  it('NodePin_WhenSomebodyAddedToThePullRequest_FailsRatherThanReplacingTheirWork', () => {
    const before = openedEarlier('26.14.0', { extra: { 'other.txt': 'a fix this Node needs\n' } });
    const run = runStep({ target: '26.14.1', due: true, candidates: '26.14.1 26.14.0' });
    expect(run.status).toBe(1);
    expect(run.output).toContain('changes more than .nvmrc');
    expect(branchHead()).toBe(before);
  });

  it('NodePin_WhenTheOpenProposalWasWithdrawnAndNothingReplacesIt_FailsUntilItIsClosed', () => {
    openedEarlier('26.14.0');
    const run = runStep({ target: '' });
    expect(run.status).toBe(1);
    expect(run.output).toContain(`${PR_URL} proposes 26.14.0, which is not both newer than the pin and still offered. Close it.`);
  });

  it('NodePin_WhenTheOpenProposalWasWithdrawnAndAnotherReplacesIt_MovesIt', () => {
    openedEarlier('26.14.0');
    const run = runStep({ target: '26.15.0', candidates: '26.15.0' });
    expect(run.status, run.output).toBe(0);
    expect(proposed()).toBe('26.15.0');
  });

  it('NodePin_WhenTheOpenBranchHoldsSomethingElse_Fails', () => {
    const head = pushBranch({ '.nvmrc': '26.14.0 $(echo x)\n' });
    gh.openPullRequest({ head, headName: BRANCH });
    const run = runStep({ target: '26.14.0', due: true });
    expect(run.status).toBe(1);
    expect(run.output).toContain('does not propose one exact version');
    expect(branchHead()).toBe(head);
  });

  it('NodePin_WhenTheBranchMovedSinceTheListing_Fails', () => {
    openedEarlier('26.14.0');
    gh.openPullRequest({ head: 'a'.repeat(40), headName: BRANCH, assignees: ['the-owner'] });
    const run = runStep({ target: '26.14.0', due: true });
    expect(run.status).toBe(1);
    expect(run.output).toContain('its branch has moved');
  });

  it('NodePin_WhenAForkHasABranchOfTheSameName_IgnoresItsPullRequest', () => {
    gh.openPullRequest({ head: 'a'.repeat(40), headName: BRANCH, fromAFork: true });
    const run = runStep({ target: '26.14.0', due: true });
    expect(run.status, run.output).toBe(0);
    expect(gh.calls()).toContain('pr create');
    expect(gh.callsNaming(FOREIGN_PR_URL)).toEqual([]);
  });

  it('NodePin_WhenABranchIsLeftFromAClosedPullRequest_ReplacesIt', () => {
    pushBranch({ '.nvmrc': '26.13.9\n' });
    const run = runStep({ target: '26.14.0', due: true });
    expect(run.status, run.output).toBe(0);
    expect(proposed()).toBe('26.14.0');
    expect(gh.calls()).toContain('pr create');
  });

  it('NodePin_WhenAnOrdinaryReleaseWasDeclined_IsNotProposedAgain', () => {
    gh.closedPullRequest({ head: 'a'.repeat(40), headName: BRANCH, title: 'chore(node): pin Node 26.14.0' }, null);
    const declined = runStep({ target: '26.14.0', due: true });
    expect(declined.status, declined.output).toBe(0);
    expect(declined.output).toContain('not proposing it again');
    expect(branchHead()).toBe('');

    const next = runStep({ target: '26.15.0', due: true });
    expect(next.status, next.output).toBe(0);
    expect(proposed()).toBe('26.15.0');
  });

  it('NodePin_WhenTheSameReleaseWasMergedAndThenUndone_IsProposedAgain', () => {
    gh.closedPullRequest({ head: 'a'.repeat(40), headName: BRANCH, title: 'chore(node): pin Node 26.14.0' }, '2026-12-01T00:00:00Z');
    const run = runStep({ target: '26.14.0', due: true });
    expect(run.status, run.output).toBe(0);
    expect(gh.calls()).toContain('pr create');
  });

  it('NodePin_WhenCreateReportsFailureButThePullRequestExists_IsStillFinished', () => {
    gh.flag('create-fails-after-creating');
    const run = runStep({ target: '26.14.0', due: true });
    expect(run.status, run.output).toBe(0);
    expect(gh.calls()).toEqual(['pr list', 'pr list', OWNER, 'pr create', 'pr list', ...FINISHING]);
    expect(gh.callLines()).toContain(ASSIGNING);
  });

  it('NodePin_WhenAnyPartOfItFails_FailsTheRun', () => {
    for (const flag of ['create-fails', 'assign-fails', 'dispatch-fails']) {
      gh = new GhStandIn(fs.mkdtempSync(path.join(root, `${flag}-`)));
      gh.flag(flag);
      const run = runStep({ target: '26.14.0', due: true });
      expect(run.status, flag).not.toBe(0);
    }
  });

  it('NodePin_WhenHandedAnythingButAVersionOfThePinnedMajor_RefusesBeforeDoingAnything', () => {
    for (const target of ['27.0.0', '26.14', 'v26.14.0', '26.14.0 x', '$(echo 26.14.0)', '']) {
      const run = runStep({ target, due: true });
      expect(run.status, target).toBe(1);
    }
    expect(runStep({ target: '26.14.0', pin: '26', due: true }).status).toBe(1);
    expect(gh.calls()).toEqual([]);
    expect(branchHead()).toBe('');
  });

  it('NodePin_WhenThereIsAnAlarm_FailsTheRunSayingSo', () => {
    const script = path.join(root, 'alarm.sh');
    fs.writeFileSync(script, stepScript(WORKFLOW, 'check', ALARM_STEP_NAME));
    const run = spawnSync('bash', [script], { encoding: 'utf8', env: { ...process.env, ALARM: 'Node 26.14.1 is a security release' } });
    expect(run.status).toBe(1);
    expect(run.stdout).toContain('::error::Node 26.14.1 is a security release');
  });
});

describe('the Node pin check workflow', { tags: ['unit'] }, () => {
  interface Step { id?: string; name?: string; uses?: string; run?: string; if?: string; env?: Record<string, string>; with?: Record<string, unknown>; 'timeout-minutes'?: number; 'continue-on-error'?: unknown }
  interface Workflow {
    on: { schedule: Array<{ cron: string }> };
    permissions: Record<string, string>;
    jobs: Record<string, { if?: string; permissions: Record<string, string>; steps: Step[]; 'timeout-minutes'?: number; 'continue-on-error'?: unknown }>;
  }

  const workflow = yaml.load(fs.readFileSync(WORKFLOW, 'utf8')) as Workflow;
  const { steps } = workflow.jobs.check;

  it('NodePinWorkflow_Always_RunsDailyFromMainWithinATimeLimit', () => {
    expect(workflow.on.schedule).toHaveLength(1);
    expect(workflow.on.schedule[0].cron).toMatch(/^\d+ \d+ \* \* \*$/);
    expect(workflow.jobs.check.if).toBe("github.ref == 'refs/heads/main'");
    expect(workflow.jobs.check['timeout-minutes']).toBe(20);
    // Each script that can hang has its own, shorter limit: running out of the
    // job's may count as cancelled, which is not red.
    const limits = steps.filter((step) => step.run !== undefined && step.name !== ALARM_STEP_NAME).map((step) => step['timeout-minutes']);
    expect(limits).toEqual([6, 6]);
  });

  it('NodePinWorkflow_Always_HoldsOnlyTheWritesItNeedsAndNoStoredCredential', () => {
    expect(workflow.permissions).toEqual({ contents: 'read' });
    expect(workflow.jobs.check.permissions).toEqual({ contents: 'write', 'pull-requests': 'write', actions: 'write' });
    expect(steps[0].with?.['persist-credentials']).toBe(false);
  });

  it('NodePinWorkflow_Always_ReadsTheNetworkWithoutATokenAndInstallsNothing', () => {
    expect(steps.filter((step) => step.env?.GH_TOKEN !== undefined).map((step) => step.name)).toEqual([STEP_NAME]);
    expect(steps.find((step) => step.id === 'decide')?.run).toBe('node src/ci/node-pin-update.ts');
    expect(steps.some((step) => /\bnpm\b/.test(step.run ?? ''))).toBe(false);
  });

  it('NodePinWorkflow_Always_UsesOnlyGitHubsOwnActionsAtFullCommits', () => {
    const used = steps.map((step) => step.uses).filter((uses) => uses !== undefined);
    expect(used).toHaveLength(2);
    for (const uses of used) expect(uses).toMatch(/^actions\/[a-z-]+@[0-9a-f]{40}$/);
  });

  it('NodePinWorkflow_Always_InterpolatesNothingIntoAScriptAndNeverMerges', () => {
    const scripts = steps.map((step) => step.run ?? '').filter((run) => run !== '');
    expect(scripts).toHaveLength(3);
    for (const script of scripts) {
      expect(script).not.toContain('${{');
      expect(script).not.toMatch(/pr merge|--auto\b/);
    }
  });

  it('NodePinWorkflow_WhenAStepFails_HidesNothing', () => {
    expect(workflow.jobs.check['continue-on-error']).toBeUndefined();
    for (const step of steps) expect(step['continue-on-error']).toBeUndefined();
    expect(stepScript(WORKFLOW, 'check', STEP_NAME)).not.toMatch(/\|\| (true|echo)/);
    // The alarm is raised whatever became of the pull request step.
    expect(steps.at(-1)?.name).toBe(ALARM_STEP_NAME);
    expect(steps.at(-1)?.if).toBe("${{ always() && steps.decide.outputs.alarm != '' }}");
  });
});
