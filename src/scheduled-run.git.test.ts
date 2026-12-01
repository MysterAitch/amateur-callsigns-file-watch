import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import axios from 'axios';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  dataBranchName,
  detectHeldPublications,
  detectWorkingTreeDrift,
  gitCommitAndPush,
  handleDrift,
  handleFailure,
  handleGitOpOutcome,
  handleSuccess,
  tryFastForwardPull,
  type NotifyState,
} from './scheduled-run.ts';
import { DIRS } from './shared/constants.ts';
import { FILES } from './sources/ofcom-amateur/constants.ts';

// Test names follow Subject_Scenario_Outcome per project convention.
//
// These are scenario tests against real (local, temporary) git repositories:
// a bare "origin" plays GitHub, a clone plays the fetch host. They verify the
// PR-based landing contract from issue #14: publications are pushed to data/*
// branches, never directly to origin's main, and the fetch host's checkout
// converges cleanly once a data PR is merged with a merge commit.

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
}

// Every path that gitCommitAndPush stages must exist in the seed commit,
// because `git add` fails on pathspecs that match nothing.
function seedTrackedFiles(repo: string): void {
  const F = FILES;
  for (const f of [
    F.originalRawCsvFile,
    F.latestRawCsv,
    F.latestRawSortedCsv,
    F.latestJson,
    F.latestRawSortedJson,
    F.latestMeta,
    F.downloadMetadataFile,
  ]) {
    fs.writeFileSync(path.join(repo, f), '');
  }
  fs.mkdirSync(path.join(repo, DIRS.archive, '2026-01-01'), { recursive: true });
  fs.writeFileSync(path.join(repo, DIRS.archive, '2026-01-01', 'raw.csv'), 'seed\n');
}

// Simulate one Ofcom publication landing in the working tree: a new archive
// entry plus refreshed latest-* pointers.
function simulatePublication(repo: string, archiveKey: string): void {
  const entry = path.join(repo, DIRS.archive, archiveKey);
  fs.mkdirSync(entry, { recursive: true });
  fs.writeFileSync(path.join(entry, 'raw.csv'), `data-for-${archiveKey}\n`);
  fs.writeFileSync(path.join(entry, 'meta.json'), '{}\n');
  fs.writeFileSync(path.join(repo, FILES.latestRawCsv), `data-for-${archiveKey}\n`);
}

// A pristine origin+clone pair, seeded once. The seed is process-spawn heavy
// (init, clone, config, add, commit, push), so it runs a single time; each
// test gets its own isolated pair by cheaply copying this template.
let templateRoot: string;
let templateOrigin: string;
let templateClone: string;

let tmpRoot: string;
let origin: string; // bare repo standing in for GitHub
let clone: string; // checkout standing in for the fetch host
let originalCwd: string;
let originalSkipPush: string | undefined;

beforeAll(() => {
  templateRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'callsigns-git-template-'));
  templateOrigin = path.join(templateRoot, 'origin.git');
  templateClone = path.join(templateRoot, 'clone');

  execFileSync('git', ['init', '--bare', '--initial-branch=main', templateOrigin], { stdio: 'pipe' });
  execFileSync('git', ['clone', templateOrigin, templateClone], { stdio: 'pipe' });
  git(templateClone, 'config', 'user.name', 'Test Fetcher');
  git(templateClone, 'config', 'user.email', 'fetcher@test.invalid');
  seedTrackedFiles(templateClone);
  git(templateClone, 'add', '-A');
  git(templateClone, 'commit', '-m', 'seed');
  git(templateClone, 'push', 'origin', 'main');
});

afterAll(() => {
  fs.rmSync(templateRoot, { recursive: true, force: true });
});

beforeEach(() => {
  originalCwd = process.cwd();
  originalSkipPush = process.env.SKIP_PUSH;
  delete process.env.SKIP_PUSH;

  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'callsigns-git-test-'));
  origin = path.join(tmpRoot, 'origin.git');
  clone = path.join(tmpRoot, 'clone');

  // Copy the once-seeded pair rather than re-running the full init/clone/
  // commit/push sequence per test: a filesystem copy avoids ~7 git
  // subprocesses each time, while every test still gets a fully isolated,
  // pristine origin and checkout (so origin-mutating tests never leak into
  // the next test).
  fs.cpSync(templateOrigin, origin, { recursive: true });
  fs.cpSync(templateClone, clone, { recursive: true });
  // The copied checkout still names the template as its origin remote; retarget
  // it at this test's own origin so pushes and pulls stay isolated.
  git(clone, 'remote', 'set-url', 'origin', origin);

  process.chdir(clone);
});

afterEach(() => {
  process.chdir(originalCwd);
  if (originalSkipPush === undefined) delete process.env.SKIP_PUSH;
  else process.env.SKIP_PUSH = originalSkipPush;
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('dataBranchName', { tags: ['unit'] }, () => {
  it('DataBranchName_WhenArchiveKeyGiven_ReturnsDataPrefixedBranch', () => {
    expect(dataBranchName('2026-07-06')).toBe('data/2026-07-06');
  });
});

describe('gitCommitAndPush (PR-based landing, issue #14)', { tags: ['unit'] }, () => {
  it('Publication_WhenNewArchiveEntryCommitted_LandsOnDataBranchNotMain', () => {
    simulatePublication(clone, '2026-07-06');
    const mainBefore = git(origin, 'rev-parse', 'refs/heads/main');

    const result = gitCommitAndPush('Update amateur callsigns CSV', '2026-07-06');

    expect(result.committed).toBe(true);
    expect(result.pushed).toBe(true);
    // Origin gained the data branch, carrying the publication commit...
    const branchTip = git(origin, 'rev-parse', 'refs/heads/data/2026-07-06');
    expect(git(origin, 'log', '-1', '--format=%s', branchTip)).toBe('Update amateur callsigns CSV');
    // ...while origin's main is untouched (nothing lands without a PR).
    expect(git(origin, 'rev-parse', 'refs/heads/main')).toBe(mainBefore);
    // The fetch host's local checkout keeps the commit, so the next tick sees
    // the entry as already archived (no duplicate publication).
    expect(git(clone, 'log', '-1', '--format=%s')).toBe('Update amateur callsigns CSV');
    expect(git(clone, 'status', '--porcelain')).toBe('');
  });

  it('Publication_WhenWorkingTreeClean_NoCommitAndNoBranchPushed', () => {
    const result = gitCommitAndPush('should not be used', '2026-07-06');

    expect(result.committed).toBe(false);
    expect(result.pushed).toBe(false);
    expect(() => git(origin, 'rev-parse', 'refs/heads/data/2026-07-06')).toThrow();
  });

  it('Publication_WhenSkipPushEnvSet_CommitsLocallyWithoutPushing', () => {
    process.env.SKIP_PUSH = 'true';
    simulatePublication(clone, '2026-07-06');

    const result = gitCommitAndPush('local-only commit', '2026-07-06');

    expect(result.committed).toBe(true);
    expect(result.pushed).toBe(false);
    expect(() => git(origin, 'rev-parse', 'refs/heads/data/2026-07-06')).toThrow();
  });

  it('Publication_WhenPushFails_ReportsPushErrorAndKeepsLocalCommit', () => {
    simulatePublication(clone, '2026-07-06');
    // Point origin at a path that doesn't exist so the push (and pre-push
    // rebase fetch) cannot succeed.
    git(clone, 'remote', 'set-url', 'origin', path.join(tmpRoot, 'no-such-remote.git'));

    const result = gitCommitAndPush('publication with broken remote', '2026-07-06');

    expect(result.committed).toBe(true);
    expect(result.pushed).toBe(false);
    expect(result.pushError).toBeTruthy();
    expect(git(clone, 'log', '-1', '--format=%s')).toBe('publication with broken remote');
  });

  it('Publication_WhenSecondPublicationBeforeFirstMerged_SecondBranchCarriesBoth', () => {
    // Two publications in successive ticks with no PR merge in between: the
    // second data branch stacks on the first. Its PR diff shrinks to just the
    // second publication once the first PR merges; merging both is safe
    // because the trees are supersets, never conflicting.
    simulatePublication(clone, '2026-07-06');
    gitCommitAndPush('first publication', '2026-07-06');
    simulatePublication(clone, '2026-07-07');
    const result = gitCommitAndPush('second publication', '2026-07-07');

    expect(result.pushed).toBe(true);
    const subjects = git(origin, 'log', '--format=%s', 'refs/heads/data/2026-07-07');
    expect(subjects).toContain('second publication');
    expect(subjects).toContain('first publication');
  });
});

describe('fetch-host convergence after PR merge', { tags: ['unit'] }, () => {
  it('FetchHost_WhenDataBranchMergedViaMergeCommit_FastForwardPullConverges', () => {
    // The whole point of the merge-commit method: the pushed data commit
    // becomes a parent of the merge commit, so the fetch host's local main
    // (already containing that commit) fast-forwards cleanly - no divergence,
    // no rebase, no notification noise.
    simulatePublication(clone, '2026-07-06');
    gitCommitAndPush('publication to be merged', '2026-07-06');

    // Simulate GitHub merging the PR with a merge commit.
    const merger = path.join(tmpRoot, 'merger');
    execFileSync('git', ['clone', origin, merger], { stdio: 'pipe' });
    git(merger, 'config', 'user.name', 'GitHub');
    git(merger, 'config', 'user.email', 'noreply@github.test');
    git(merger, 'merge', '--no-ff', '-m', 'Merge pull request #99 from data/2026-07-06', 'origin/data/2026-07-06');
    git(merger, 'push', 'origin', 'main');

    const pull = tryFastForwardPull();

    expect(pull.success).toBe(true);
    expect(git(clone, 'rev-parse', 'HEAD')).toBe(git(origin, 'rev-parse', 'refs/heads/main'));
  });
});

// What a person is told when git stops part way with a publication, and whether
// the README's steps, as published, put it right. Each state is made by the
// runner itself in throwaway repositories, and the post is intercepted.
describe('a publication git stopped part way with', { tags: ['unit'] }, () => {
  const KEY = '2026-07-06';
  let sent: Array<{ title: string; click: string; body: string }>;
  let readme: string;

  beforeEach(() => {
    sent = [];
    readme = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'README.md'), 'utf8').replace(/\r\n/g, '\n');
    vi.stubEnv('NTFY_TOPIC_URL', 'https://ntfy.example.com/topic');
    vi.spyOn(axios, 'post').mockImplementation((_url, body, config) => {
      const headers = config?.headers as Record<string, string>;
      sent.push({ title: headers.Title, click: headers.Click, body: String(body) });
      return Promise.resolve({});
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  const result = (wasNewArchiveEntry: boolean): Parameters<typeof handleSuccess>[1] =>
    ({ archiveKey: KEY, wasNewArchiveEntry, recordCount: 10 });

  // Runs the git commands of the code block that follows `lead` in the README, as
  // they are written there, with the date filled in.
  function runReadmeSteps(lead: string): void {
    const at = readme.indexOf(lead);
    expect(at, lead).toBeGreaterThan(0);
    const block = /```bash\n([\s\S]*?)```/.exec(readme.slice(at))?.[1] ?? '';
    const commands = [...block.matchAll(/^\s*mirror git (.+?)(?:\s+#.*)?$/gm)].map(([, command]) => command);
    expect(commands.length, lead).toBeGreaterThan(1);
    for (const command of commands) {
      expect(command).not.toMatch(/--force|-f\b|\+/);
      git(clone, ...[...command.replaceAll('YYYY-MM-DD', KEY).matchAll(/"([^"]*)"|(\S+)/g)].map(([, quotedWords, word]) => quotedWords ?? word));
    }
  }

  // Main moves on with other content in a file every publication rewrites.
  function conflictOnOriginMain(): string {
    const dev = path.join(tmpRoot, 'conflicting');
    execFileSync('git', ['clone', origin, dev], { stdio: 'pipe' });
    git(dev, 'config', 'user.name', 'Dev');
    git(dev, 'config', 'user.email', 'dev@test.invalid');
    fs.writeFileSync(path.join(dev, FILES.latestRawCsv), 'something else\n');
    git(dev, 'commit', '-am', 'main moved');
    git(dev, 'push', 'origin', 'main');
    return dev;
  }

  it('RebaseConflict_WhenThePushOfTheWrongCommitSucceeds_IsNotAnnouncedAsOnGitHub', async () => {
    conflictOnOriginMain();
    simulatePublication(clone, KEY);
    const outcome = gitCommitAndPush('a publication', KEY);

    // The state this is about: git says the push worked, and the entry is not in it.
    expect(outcome).toMatchObject({ committed: true, pushed: true, rebaseFailed: true, stoppedPartWay: true });
    expect(git(origin, 'ls-tree', '-r', '--name-only', `data/${KEY}`)).not.toContain(`archive/${KEY}`);
    expect(detectHeldPublications()).toBeNull();

    await handleSuccess({ consecutiveFailures: 0 }, result(true), outcome);
    expect(sent).toHaveLength(1);
    expect(sent[0].body).not.toMatch(/It is on GitHub|Nothing to do|A reminder follows/);
    expect(sent[0].body).toContain('Put it right today');
    expect(sent[0].body).toContain('Do not wait for a reminder.');
    expect(sent[0].title).toContain(`Publication stuck ${KEY}`);
    expect(sent[0].body).toMatch(/^A new Ofcom publication may not have reached GitHub\.\n/);
    expect(sent[0].click).toContain('#a-publication-is-stuck');

    sent = [];
    await handleGitOpOutcome({ consecutiveFailures: 0 }, { op: 'git pull --rebase --autostash', success: false, message: 'error: no', stoppedPartWay: true });
    expect(sent[0].body).toContain('Put it right today');
  });

  // The fetch address fails and the push address works, as in a network failure
  // that is over a moment later.
  it('RebaseNetworkFailure_WhenThePushThenWorks_IsAnnouncedAsOnGitHub', async () => {
    git(clone, 'remote', 'set-url', '--push', 'origin', origin);
    git(clone, 'remote', 'set-url', 'origin', path.join(tmpRoot, 'no-such-remote.git'));
    simulatePublication(clone, KEY);
    const outcome = gitCommitAndPush('a publication', KEY);
    expect(outcome).toMatchObject({ committed: true, pushed: true, rebaseFailed: true, stoppedPartWay: false });
    expect(git(origin, 'ls-tree', '-r', '--name-only', `data/${KEY}`)).toContain(`archive/${KEY}/raw.csv`);

    await handleSuccess({ consecutiveFailures: 1 }, result(true), outcome);
    expect(sent.map(({ title }) => title.replace(/ on .*/, ''))).toEqual(['Mirror working again', `New Ofcom data ${KEY}`]);
    expect(sent[0].body).toContain('Nothing to do.');
    expect(sent[1].body).toContain('It is on GitHub');

    sent = [];
    await handleGitOpOutcome({ consecutiveFailures: 0 }, { op: 'git pull --rebase --autostash', success: false, message: 'fatal: no network', stoppedPartWay: false });
    expect(sent[0].body).not.toMatch(/today|reminder/);
    expect(sent[0].body).toContain('Nothing urgent');
  });

  it('RebaseNetworkFailure_WhenThePushFailsToo_IsStuck', async () => {
    git(clone, 'remote', 'set-url', 'origin', path.join(tmpRoot, 'no-such-remote.git'));
    simulatePublication(clone, KEY);
    const outcome = gitCommitAndPush('a publication', KEY);
    expect(outcome).toMatchObject({ pushed: false, rebaseFailed: true, stoppedPartWay: false });
    await handleSuccess({ consecutiveFailures: 0 }, result(true), outcome);
    expect(sent[0].title).toContain(`Publication stuck ${KEY}`);
    expect(sent[0].body).toMatch(/^A new Ofcom publication is not on GitHub: it could not be sent\.\n/);
  });

  // Long names, so that the list is larger than git's output is allowed by default.
  it('LocalChanges_WhenTheirNamesAreOverAMegabyte_AreStillCounted', async () => {
    const entry = path.join(clone, 'archive', KEY);
    fs.mkdirSync(entry, { recursive: true });
    for (let i = 0; i < 10_000; i += 1) fs.writeFileSync(path.join(entry, `${i}-${'n'.repeat(120)}`), '');
    await handleDrift({ consecutiveFailures: 0 }, detectWorkingTreeDrift(), 'working-tree');
    expect(sent[0].body).toMatch(/^10000 files in the checkout are not as merged on GitHub: 10000 new\.\n/);
  });

  it('RebaseConflict_FollowingTheReadme_ReachesGitHubAndTheHostConverges', () => {
    const dev = conflictOnOriginMain();
    simulatePublication(clone, KEY);
    gitCommitAndPush('a publication', KEY);

    runReadmeSteps('A rebase that stopped part way');
    expect(git(clone, 'status', '-sb')).toMatch(/^## main\.\.\.origin\/main \[ahead 1/);
    expect(git(origin, 'ls-tree', '-r', '--name-only', `data/${KEY}-recovered`)).toContain(`archive/${KEY}/raw.csv`);

    // Why the steps use another name: the obvious push is refused.
    expect(() => git(clone, 'push', 'origin', `HEAD:refs/heads/data/${KEY}`)).toThrow(/rejected/);

    // The conflict, settled in an ordinary clone as the README says: main merged
    // into the branch, with the publication's own files kept.
    git(dev, 'fetch', 'origin');
    git(dev, 'checkout', `data/${KEY}-recovered`);
    expect(() => git(dev, 'merge', 'origin/main')).toThrow();
    git(dev, 'checkout', '--ours', '--', FILES.latestRawCsv);
    git(dev, 'add', FILES.latestRawCsv);
    git(dev, 'commit', '-m', 'main merged in');
    git(dev, 'push', 'origin', 'HEAD');
    git(dev, 'checkout', 'main');
    git(dev, 'merge', '--no-ff', '-m', 'Merge the pull request', `data/${KEY}-recovered`);
    git(dev, 'push', 'origin', 'main');

    // The sweep deletes a branch with nothing on it that main lacks.
    expect(git(origin, 'rev-list', `main..data/${KEY}`)).toBe('');
    expect(tryFastForwardPull().success).toBe(true);
    expect(detectHeldPublications()).toEqual({ count: 0 });
  });

  it('CommitFailure_WhenTheNextRunWorks_IsNotAnnouncedAsNothingToDo', async () => {
    const hook = path.join(clone, '.git', 'hooks', 'pre-commit');
    fs.mkdirSync(path.dirname(hook), { recursive: true });
    fs.writeFileSync(hook, '#!/bin/sh\necho refused >&2\nexit 1\n', { mode: 0o755 });
    simulatePublication(clone, KEY);
    const state: NotifyState = { consecutiveFailures: 0 };
    let failure: unknown;
    try {
      gitCommitAndPush('a publication', KEY);
    } catch (err) {
      failure = err;
    }
    if (!(failure instanceof Error)) throw new Error('the commit did not fail');
    await handleFailure(state, failure);
    expect(sent[0].body).toContain('Reason: refused.');
    expect(sent[0].body).not.toContain('Command failed');

    // The entry is there, so the next run finds nothing new and works.
    await handleSuccess(state, result(false), { committed: false, pushed: false });
    expect(sent[1].title).toContain('Mirror working again');
    expect(sent[1].body).not.toContain('Nothing to do');
    expect(sent[1].body).toContain('2 files under archive are not committed, and may be the only copy of a publication.');
    expect(sent[1].body).toContain('Look today');
    expect(sent[1].click).toContain('#local-changes-in-the-checkout');

    fs.rmSync(hook);
    runReadmeSteps('A publication that was never committed');
    expect(git(origin, 'ls-tree', '-r', '--name-only', `data/${KEY}`)).toContain(`archive/${KEY}/raw.csv`);
    expect(git(clone, 'status', '--porcelain')).toBe('');
  });

  it('CommitFailure_WhenAnotherFailureFollowedAndTheFilesAreGone_IsStillNotNothingToDo', async () => {
    const state: NotifyState = { consecutiveFailures: 0 };
    await handleFailure(state, new Error('Command failed: git commit -m Update\n\nfatal: unable to write'));
    await handleFailure(state, new Error('the page was a challenge'));
    await handleSuccess(state, result(false), { committed: false, pushed: false });
    expect(sent[2].body).not.toContain('Nothing to do');
    expect(sent[2].body).toContain('Look today');

    // And it is forgotten once said.
    await handleFailure(state, new Error('the page was a challenge'));
    await handleSuccess(state, result(false), { committed: false, pushed: false });
    expect(sent[4].body).toContain('Nothing to do');
  });

  it('Recovery_WhenNothingIsLeftBehind_SaysNothingToDo', async () => {
    await handleSuccess({ consecutiveFailures: 2, lastErrorMessage: 'the page was a challenge' }, result(false), { committed: false, pushed: false });
    expect(sent[0].body).toContain('Nothing to do.');
  });

  it('Recovery_WhenThisRunsPushFailed_DoesNotSayNothingToDo', async () => {
    await handleSuccess({ consecutiveFailures: 1 }, result(true), { committed: true, pushed: false, pushError: 'no' });
    expect(sent[0].title).toContain('Mirror working again');
    expect(sent[0].body).not.toContain('Nothing to do');
  });

  it('Recovery_WhenGitCannotBeAsked_DoesNotSayNothingToDo', async () => {
    process.chdir(tmpRoot);
    await handleSuccess({ consecutiveFailures: 1 }, result(false), { committed: false, pushed: false });
    expect(sent[0].body).not.toContain('Nothing to do');
  });

  it('LocalChanges_WhenAnUncommittedPublicationIsAmongThem_SayLookTodayAndCountEveryFile', async () => {
    simulatePublication(clone, KEY);
    fs.writeFileSync(path.join(clone, 'stray.txt'), 'x');
    git(clone, 'add', `archive/${KEY}/meta.json`);
    const state: NotifyState = { consecutiveFailures: 0 };
    await handleDrift(state, detectWorkingTreeDrift(), 'working-tree');
    expect(sent[0].body).toMatch(/^4 files in the checkout are not as merged on GitHub: 1 changed, 2 new, 1 staged\.\n/);
    expect(sent[0].body).toContain('2 files under archive are not committed, and may be the only copy of a publication.');
    expect(sent[0].body).toContain('Look today');
    expect(sent[0].body.split('\n')[1]).toMatch(/^archive\//);
  });

  it('LocalChanges_WhenNoneIsUnderArchive_StayNothingUrgent', async () => {
    fs.writeFileSync(path.join(clone, 'stray.txt'), 'x');
    await handleDrift({ consecutiveFailures: 0 }, detectWorkingTreeDrift(), 'working-tree');
    expect(sent[0].body).toMatch(/^1 file in the checkout is not as merged on GitHub: 1 new\.\n/);
    expect(sent[0].body).toContain('Nothing urgent');
  });
});

// A publication the fetch host committed stays on its local main until the
// data pull request merges, so "what is held" is what local main has and
// origin's main does not. Each scenario fixes the commit's author date, which
// is the known answer the detection must report back.
describe('detectHeldPublications', { tags: ['unit'] }, () => {
  let originalAuthorDate: string | undefined;

  beforeEach(() => {
    originalAuthorDate = process.env.GIT_AUTHOR_DATE;
  });

  afterEach(() => {
    if (originalAuthorDate === undefined) delete process.env.GIT_AUTHOR_DATE;
    else process.env.GIT_AUTHOR_DATE = originalAuthorDate;
  });

  function publish(archiveKey: string, authoredAt: string): void {
    simulatePublication(clone, archiveKey);
    process.env.GIT_AUTHOR_DATE = authoredAt;
    gitCommitAndPush(`publication ${archiveKey}`, archiveKey);
  }

  function mergeOnOrigin(branch: string): void {
    const merger = path.join(tmpRoot, `merger-${branch.replace('/', '-')}`);
    execFileSync('git', ['clone', origin, merger], { stdio: 'pipe' });
    git(merger, 'config', 'user.name', 'GitHub');
    git(merger, 'config', 'user.email', 'noreply@github.test');
    git(merger, 'merge', '--no-ff', '-m', `Merge ${branch}`, `origin/${branch}`);
    git(merger, 'push', 'origin', 'main');
  }

  function commitUnrelatedChangeToOriginMain(): void {
    const dev = path.join(tmpRoot, 'dev');
    execFileSync('git', ['clone', origin, dev], { stdio: 'pipe' });
    git(dev, 'config', 'user.name', 'Dev');
    git(dev, 'config', 'user.email', 'dev@test.invalid');
    fs.writeFileSync(path.join(dev, 'NOTES.md'), 'a code change\n');
    git(dev, 'add', 'NOTES.md');
    git(dev, 'commit', '-m', 'a code change');
    git(dev, 'push', 'origin', 'main');
  }

  it('HeldPublications_WhenNothingAwaitsMerge_ReportsNone', () => {
    expect(detectHeldPublications()).toEqual({ count: 0 });
  });

  it('HeldPublications_WhenOnePublicationPushedButNotMerged_ReportsItWithItsAuthorDate', () => {
    publish('2026-07-06', '2026-07-06T10:00:00+00:00');

    expect(detectHeldPublications()).toEqual({
      count: 1,
      oldestSubject: 'publication 2026-07-06',
      oldestAuthoredAt: new Date('2026-07-06T10:00:00Z'),
    });
  });

  it('HeldPublications_WhenPushFailed_StillReportsTheLocalCommit', () => {
    // A publication that never left the host is the most held of all.
    git(clone, 'remote', 'set-url', 'origin', path.join(tmpRoot, 'no-such-remote.git'));
    publish('2026-07-06', '2026-07-06T10:00:00+00:00');

    expect(detectHeldPublications()).toMatchObject({ count: 1, oldestSubject: 'publication 2026-07-06' });
  });

  it('HeldPublications_WhenTwoAwaitMerge_CountsBothAndAgesFromTheOlder', () => {
    publish('2026-07-06', '2026-07-06T10:00:00+00:00');
    publish('2026-07-07', '2026-07-07T10:00:00+00:00');

    expect(detectHeldPublications()).toEqual({
      count: 2,
      oldestSubject: 'publication 2026-07-06',
      oldestAuthoredAt: new Date('2026-07-06T10:00:00Z'),
    });
  });

  it('HeldPublications_WhenMainMovedWithoutMergingIt_StillReportsIt', () => {
    // The state the 22 September 2026 publication sat in for two months:
    // main kept moving, the data commit never joined it, and the tick-start
    // pull could no longer fast-forward.
    publish('2026-07-06', '2026-07-06T10:00:00+00:00');
    commitUnrelatedChangeToOriginMain();
    tryFastForwardPull();

    expect(detectHeldPublications()).toMatchObject({
      count: 1,
      oldestAuthoredAt: new Date('2026-07-06T10:00:00Z'),
    });
  });

  it('HeldPublications_WhenMergedByMergeCommitAndPulled_ReportsNone', () => {
    publish('2026-07-06', '2026-07-06T10:00:00+00:00');
    mergeOnOrigin('data/2026-07-06');
    tryFastForwardPull();

    expect(detectHeldPublications()).toEqual({ count: 0 });
  });

  it('HeldPublications_WhenMergedAfterMainHadMoved_ReportsNone', () => {
    // Landed late, as September's did: main moved first, then a merge commit
    // carried the host's own commit in.
    publish('2026-07-06', '2026-07-06T10:00:00+00:00');
    commitUnrelatedChangeToOriginMain();
    mergeOnOrigin('data/2026-07-06');
    tryFastForwardPull();

    expect(detectHeldPublications()).toEqual({ count: 0 });
  });

  it('HeldPublications_WhenNotInAGitCheckout_ReturnsNull', () => {
    const notARepo = fs.mkdtempSync(path.join(os.tmpdir(), 'callsigns-not-a-repo-'));
    try {
      process.chdir(notARepo);
      expect(detectHeldPublications()).toBeNull();
    } finally {
      process.chdir(clone);
      fs.rmSync(notARepo, { recursive: true, force: true });
    }
  });
});
