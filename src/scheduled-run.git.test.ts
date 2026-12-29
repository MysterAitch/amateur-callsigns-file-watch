import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import axios from 'axios';
import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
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
  handleKeptPublication,
  handleSuccess,
  runTick,
  sendKeptPublication,
  shouldRunNow,
  tryFastForwardPull,
  type NotifyState,
} from './scheduled-run.ts';
import { CallsignColumnUndetermined } from './sources/ofcom-amateur/callsign-column.ts';
import { keepRefusedPublication, PublicationKept } from './sources/ofcom-amateur/kept-publication.ts';
import { validateLatestPointers } from './ci/validate-data.ts';
import { DIRS } from './shared/constants.ts';
import { logger } from './shared/utils.ts';
import { FILES } from './sources/ofcom-amateur/constants.ts';
import { runProcess } from './sources/ofcom-amateur/process.ts';
import { decideVerifiedDownload, decideVersionCheckPath, runScrape } from './sources/ofcom-amateur/scrape.ts';

// A whole run is given what it found, and contacts nobody.
vi.mock('./sources/ofcom-amateur/scrape.ts', async (original) => ({ ...await original<typeof import('./sources/ofcom-amateur/scrape.ts')>(), runScrape: vi.fn() }));
vi.mock('./sources/ofcom-amateur/process.ts', async (original) => ({ ...await original<typeof import('./sources/ofcom-amateur/process.ts')>(), runProcess: vi.fn() }));

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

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

  // The processing step as it is run, in the throwaway checkout.
  function processStaged(): void {
    execFileSync(process.execPath, [path.join(REPO_ROOT, 'src', 'sources', 'ofcom-amateur', 'process.ts')], { cwd: clone, stdio: 'pipe' });
  }

  // Runs the `mirror` commands of the code block that follows `lead` in the README,
  // as they are written there, with the date filled in.
  function runReadmeSteps(lead: string, key: string = KEY): void {
    const at = readme.indexOf(lead);
    expect(at, lead).toBeGreaterThan(0);
    const block = /```bash\n([\s\S]*?)```/.exec(readme.slice(at))?.[1] ?? '';
    const commands = [...block.matchAll(/^\s*mirror (.+?)(?:\s+#.*)?$/gm)].map(([, command]) => command.replaceAll('YYYY-MM-DD', key));
    expect(commands.length, lead).toBeGreaterThan(1);
    for (const command of commands) {
      const [program, ...args] = [...command.matchAll(/"([^"]*)"|(\S+)/g)].map(([, quotedWords, word]) => quotedWords ?? word);
      switch (program) {
        case 'git':
          expect(command).not.toMatch(/--force|-f\b|\+/);
          git(clone, ...args);
          break;
        case 'cp':
          expect(args).toHaveLength(2);
          fs.copyFileSync(path.join(clone, args[0]), path.join(clone, args[1]));
          break;
        case 'npm': {
          expect(args).toEqual(['run', 'process']);
          const manifest: unknown = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
          expect(manifest).toHaveProperty(['scripts', 'process'], 'node src/sources/ofcom-amateur/process.ts');
          processStaged();
          break;
        }
        case 'node':
          execFileSync(process.execPath, args, { cwd: clone, stdio: 'pipe' });
          break;
        default:
          throw new Error(`the README runs something this does not: ${command}`);
      }
    }
  }

  // A publication as a run archives it, from a file of so many rows.
  function stage(rows: number, date: string): void {
    // Real in shape (M0AAA, M0AAB, ...): intake reads the values to find the
    // callsign column, and refuses a file whose titled column holds none.
    const letters = (i: number): string => [Math.floor(i / 676) % 26, Math.floor(i / 26) % 26, i % 26].map((n) => String.fromCharCode(65 + n)).join('');
    const callsigns = Array.from({ length: rows }, (_, i) => `M0${letters(i)},Allocated\n`);
    fs.writeFileSync(path.join(clone, FILES.originalRawCsvFile), `Callsign,Status\n${callsigns.join('')}`);
    fs.writeFileSync(path.join(clone, FILES.downloadMetadataFile), JSON.stringify({ url: `https://ofcom.invalid/a.csv?v=${rows}`, linkText: 'Amateur radio call signs', ofcomReportedLastUpdate: date }));
    processStaged();
  }

  // The host as it is: a first publication of ten rows, on GitHub's main.
  function firstPublication(): void {
    fs.rmSync(path.join(clone, 'archive', '2026-01-01'), { recursive: true });
    // As the repository's own keeps raw files, whatever this machine's git does
    // with line endings.
    fs.writeFileSync(path.join(clone, '.gitattributes'), '* -text\n');
    stage(10, '1 July 2026');
    git(clone, 'add', '-A');
    git(clone, 'commit', '-m', 'the first publication');
    git(clone, 'push', 'origin', 'main');
  }

  // Everything kept beside the archive must be of this entry, and so many rows. The
  // repository's own check is asked too, but does not see the rows disagree.
  function pointersAgreeWith(key: string, rows: number): void {
    expect(validateLatestPointers()).toEqual([]);
    const read = (file: string): string => fs.readFileSync(path.join(clone, file), 'utf8');
    const json = (file: string): unknown => JSON.parse(read(file));
    expect(read(FILES.originalRawCsvFile)).toBe(read(`archive/${key}/raw.csv`));
    expect(read(FILES.latestRawCsv)).toBe(read(`archive/${key}/raw.csv`));
    expect(json(FILES.latestJson)).toHaveLength(rows);
    expect(json(FILES.latestRawSortedJson)).toHaveLength(rows);
    expect(read(FILES.latestRawSortedCsv).trim().split(/\r?\n/)).toHaveLength(rows + 1);
    const meta = json(`archive/${key}/meta.json`) as Record<string, unknown>;
    expect(json(FILES.downloadMetadataFile)).toEqual({ url: meta.sourceUrl, linkText: meta.linkText, ofcomReportedLastUpdate: meta.ofcomReportedUpdate });
    // And all of it is what was committed.
    expect(git(clone, 'status', '--porcelain')).toBe('');
  }

  // A file of the operator's that conflicts with main.
  function operatorsRebase(): void {
    fs.writeFileSync(path.join(clone, 'code.txt'), 'before\n');
    git(clone, 'add', 'code.txt');
    git(clone, 'commit', '-m', 'code');
    git(clone, 'push', 'origin', 'main');
    const dev = path.join(tmpRoot, 'operators');
    execFileSync('git', ['clone', origin, dev], { stdio: 'pipe' });
    git(dev, 'config', 'user.name', 'Dev');
    git(dev, 'config', 'user.email', 'dev@test.invalid');
    fs.writeFileSync(path.join(dev, 'code.txt'), 'main moved\n');
    git(dev, 'commit', '-am', 'main moved');
    git(dev, 'push', 'origin', 'main');
    fs.writeFileSync(path.join(clone, 'code.txt'), 'an operator\n');
    git(clone, 'commit', '-am', 'an operator');
    expect(() => git(clone, 'pull', '--rebase')).toThrow();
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

  function conflictFreeChangeOnOriginMain(): void {
    const dev = path.join(tmpRoot, 'conflict-free');
    execFileSync('git', ['clone', origin, dev], { stdio: 'pipe' });
    git(dev, 'config', 'user.name', 'Dev');
    git(dev, 'config', 'user.email', 'dev@test.invalid');
    fs.writeFileSync(path.join(dev, 'code.txt'), 'a code change\n');
    git(dev, 'add', 'code.txt');
    git(dev, 'commit', '-m', 'a code change');
    git(dev, 'push', 'origin', 'main');
  }

  const DATA = `refs/heads/data/${KEY}`;
  const dataBranches = (): string => git(origin, 'for-each-ref', '--format=%(refname)', 'refs/heads/data');
  const onGitHub = (): string => git(origin, 'ls-tree', '-r', '--name-only', DATA);
  // What must hold of every publication, whatever git did: main on GitHub is never
  // written to, and the entry is on the host.
  let mainOnGitHub: string;
  beforeEach(() => {
    mainOnGitHub = '';
  });
  function publication(): ReturnType<typeof gitCommitAndPush> {
    mainOnGitHub = git(origin, 'rev-parse', 'main');
    simulatePublication(clone, KEY);
    const outcome = gitCommitAndPush('a publication', KEY);
    expect(git(origin, 'rev-parse', 'main')).toBe(mainOnGitHub);
    expect(fs.existsSync(path.join(clone, 'archive', KEY, 'raw.csv')) || git(clone, 'ls-tree', '-r', '--name-only', 'main').includes(`archive/${KEY}/raw.csv`)).toBe(true);
    return outcome;
  }
  function hook(name: string, script: string): string {
    const file = path.join(clone, '.git', 'hooks', name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    return file;
  }
  const gitDir = (...parts: string[]): string => path.join(clone, '.git', ...parts);

  it('RebaseConflict_WhenItIsTheRunnersOwn_IsAbortedAndThePublicationReachesGitHubAsCommitted', async () => {
    conflictOnOriginMain();
    const outcome = publication();
    expect(outcome).toMatchObject({ committed: true, pushed: true, rebaseFailed: true, conflicted: true, stoppedPartWay: false });
    expect(onGitHub()).toContain(`archive/${KEY}/raw.csv`);
    expect(git(origin, 'rev-parse', DATA)).toBe(git(clone, 'rev-parse', 'main'));
    expect(git(clone, 'status', '-sb', '--porcelain')).toMatch(/^## main\.\.\.origin\/main \[ahead 1, behind 1\]$/);
    expect(fs.existsSync(gitDir('rebase-merge'))).toBe(false);
    // So the reminder works again, which it did not while the rebase stood.
    expect(detectHeldPublications()).toMatchObject({ count: 1 });

    await handleSuccess({ consecutiveFailures: 0 }, result(true), outcome);
    expect(sent[0].title).toContain(`New Ofcom data ${KEY}`);
    expect(sent[0].body).toContain('It is on GitHub, and conflicts with the latest changes there');
    expect(sent[0].body).not.toMatch(/Approve workflows|merges by itself/);
    expect(sent[0].body).toContain('Settle that within the week');
    expect(sent[0].click).toContain('#git-is-failing');

    sent = [];
    await handleGitOpOutcome({ consecutiveFailures: 0 }, { op: 'git pull --rebase --autostash', success: false, message: 'error: could not apply', stoppedPartWay: false, conflicted: true });
    expect(sent[0].body).toContain('conflicts with the latest changes from GitHub');
    expect(sent[0].body).toContain('Settle that within the week');
  });

  it('RebaseConflict_WhenAnOperatorHadChangedAFile_KeepsTheirChange', () => {
    conflictOnOriginMain();
    fs.writeFileSync(path.join(clone, 'tracked.txt'), 'as committed\n');
    git(clone, 'add', 'tracked.txt');
    git(clone, 'commit', '-m', 'a tracked file');
    fs.writeFileSync(path.join(clone, 'tracked.txt'), 'an operator was here\n');
    const outcome = publication();
    expect(outcome).toMatchObject({ pushed: true, conflicted: true });
    expect(fs.readFileSync(path.join(clone, 'tracked.txt'), 'utf8').trim()).toBe('an operator was here');
    expect(git(clone, 'stash', 'list')).toBe('');
  });

  it('Autostash_WhenItDoesNotReapply_StillSendsThePublicationAndLosesNothing', () => {
    fs.writeFileSync(path.join(clone, 'tracked.txt'), 'as committed\n');
    git(clone, 'add', 'tracked.txt');
    git(clone, 'commit', '-m', 'a tracked file');
    git(clone, 'push', 'origin', 'main');
    const dev = path.join(tmpRoot, 'dev');
    execFileSync('git', ['clone', origin, dev], { stdio: 'pipe' });
    git(dev, 'config', 'user.name', 'Dev');
    git(dev, 'config', 'user.email', 'dev@test.invalid');
    fs.writeFileSync(path.join(dev, 'tracked.txt'), 'main moved\n');
    git(dev, 'commit', '-am', 'main moved');
    git(dev, 'push', 'origin', 'main');
    fs.writeFileSync(path.join(clone, 'tracked.txt'), 'an operator was here\n');

    const outcome = publication();
    expect(outcome).toMatchObject({ committed: true, pushed: true });
    expect(outcome.stoppedPartWay ?? false).toBe(false);
    expect(onGitHub()).toContain(`archive/${KEY}/raw.csv`);
    expect(git(clone, 'stash', 'list')).not.toBe('');
    expect(git(clone, 'show', 'stash@{0}:tracked.txt')).toBe('an operator was here');
    // And the conflict it left is reported.
    expect(detectWorkingTreeDrift()?.drifted).toBe(true);
  });

  // git cannot put the checkout back while its index is locked.
  it('RebaseConflict_WhenItCannotBeAborted_SendsNothingAndIsStuck', async () => {
    conflictOnOriginMain();
    const locker = hook('post-checkout', 'touch "$(git rev-parse --git-dir)/index.lock"');
    const outcome = publication();
    expect(outcome).toMatchObject({ committed: true, pushed: false, rebaseFailed: true, stoppedPartWay: true });
    expect(dataBranches()).toBe('');

    await handleSuccess({ consecutiveFailures: 0 }, result(true), outcome);
    expect(sent).toHaveLength(1);
    expect(sent[0].title).toContain(`Publication stuck ${KEY}`);
    expect(sent[0].body).toMatch(/^A new Ofcom publication is not on GitHub: git stopped part way\.\n/);
    expect(sent[0].body).toContain('Put it right today: nothing does so by itself. Do not wait for a reminder.');
    expect(sent[0].click).toContain('#a-publication-is-stuck');
    sent = [];
    await handleGitOpOutcome({ consecutiveFailures: 0 }, { op: 'git pull --rebase --autostash', success: false, message: 'error: no', stoppedPartWay: true });
    expect(sent[0].body).toContain('Put it right today');

    fs.rmSync(locker);
    fs.rmSync(gitDir('index.lock'));
    runReadmeSteps('A rebase that stopped part way');
    expect(onGitHub()).toContain(`archive/${KEY}/raw.csv`);
  });

  // Begun by a person in the moment between this run's commit and its rebase, and
  // of an older commit, so that putting it back would take the publication off main.
  it('Rebase_WhenAnothersStandsInTheWay_IsNotAborted', () => {
    const older = git(clone, 'rev-parse', 'main');
    hook('pre-rebase', [
      'd="$(git rev-parse --git-dir)/rebase-merge"',
      'mkdir -p "$d"',
      `echo ${older} > "$d/orig-head"`,
      `echo ${older} > "$d/onto"`,
      'echo refs/heads/main > "$d/head-name"',
      'exit 1',
    ].join('\n'));
    conflictOnOriginMain();
    const outcome = publication();
    expect(outcome).toMatchObject({ committed: true, pushed: false, stoppedPartWay: true });
    expect(fs.readFileSync(gitDir('rebase-merge', 'orig-head'), 'utf8').trim()).toBe(older);
    expect(git(clone, 'ls-tree', '-r', '--name-only', 'main')).toContain(`archive/${KEY}/raw.csv`);
    expect(dataBranches()).toBe('');
  });

  it('Rebase_WhenItWorksButLeavesNoBranch_SendsNothing', () => {
    conflictFreeChangeOnOriginMain();
    hook('post-rewrite', 'git checkout -q --detach');
    const outcome = publication();
    expect(outcome).toMatchObject({ committed: true, pushed: false, stoppedPartWay: true });
    expect(dataBranches()).toBe('');
  });

  it('Rebase_WhenItWorks_SendsTheRebasedPublicationByName', () => {
    conflictFreeChangeOnOriginMain();
    const outcome = publication();
    expect(outcome).toMatchObject({ committed: true, pushed: true });
    expect(git(origin, 'rev-parse', DATA)).toBe(git(clone, 'rev-parse', 'main'));
    expect(git(origin, 'rev-parse', `${DATA}~1`)).toBe(git(origin, 'rev-parse', 'main'));
  });

  // Somebody else's work in the checkout, in each form it can take. Nothing of it
  // is to be committed to, concluded, or put back, and the entry stays as files.
  const OCCUPIED: Array<[string, () => void, () => unknown]> = [
    ['AnOperatorsRebase', () => {
      conflictOnOriginMain();
      fs.writeFileSync(path.join(clone, FILES.latestRawCsv), 'an operator\n');
      git(clone, 'commit', '-am', 'an operator');
      expect(() => git(clone, 'pull', '--rebase')).toThrow();
    }, () => fs.readFileSync(gitDir('rebase-merge', 'orig-head'), 'utf8')],
    ['ADetachedHead', () => { git(clone, 'checkout', '-q', '--detach'); }, () => git(clone, 'rev-parse', 'HEAD')],
    ['AnotherBranch', () => { git(clone, 'checkout', '-q', '-b', 'an-operators'); }, () => git(clone, 'rev-parse', 'an-operators')],
    ['AMergeInProgress', () => {
      git(clone, 'checkout', '-q', '-b', 'side');
      fs.writeFileSync(path.join(clone, 'side.txt'), 'x');
      git(clone, 'add', 'side.txt');
      git(clone, 'commit', '-m', 'side');
      git(clone, 'checkout', '-q', 'main');
      git(clone, 'merge', '--no-ff', '--no-commit', 'side');
    }, () => fs.readFileSync(gitDir('MERGE_HEAD'), 'utf8')],
    ['ACherryPickInProgress', () => {
      twoPicks();
      expect(() => git(clone, 'cherry-pick', 'side~1')).toThrow();
    }, () => fs.readFileSync(gitDir('CHERRY_PICK_HEAD'), 'utf8')],
    // Between two picks git keeps only its list of those to come.
    ['ASeriesOfCherryPicksBetweenTwo', () => {
      twoPicks();
      expect(() => git(clone, 'cherry-pick', 'side~1', 'side')).toThrow();
      fs.writeFileSync(path.join(clone, 'code.txt'), 'settled\n');
      git(clone, 'add', 'code.txt');
      git(clone, 'commit', '-m', 'settled');
      expect(fs.existsSync(gitDir('CHERRY_PICK_HEAD'))).toBe(false);
    }, () => fs.readFileSync(gitDir('sequencer', 'todo'), 'utf8')],
    ['ARevertInProgress', () => {
      twoPicks();
      fs.writeFileSync(path.join(clone, 'code.txt'), 'later\n');
      git(clone, 'commit', '-am', 'later');
      expect(() => git(clone, 'revert', '--no-edit', 'HEAD~1')).toThrow();
    }, () => fs.readFileSync(gitDir('REVERT_HEAD'), 'utf8')],
    ['ABisection', () => { git(clone, 'bisect', 'start'); }, () => fs.readFileSync(gitDir('BISECT_LOG'), 'utf8')],
  ];
  // Two commits beside main that do not apply to it.
  function twoPicks(): void {
    fs.writeFileSync(path.join(clone, 'code.txt'), 'before\n');
    git(clone, 'add', 'code.txt');
    git(clone, 'commit', '-m', 'code');
    git(clone, 'checkout', '-q', '-b', 'side');
    for (const text of ['one', 'two']) {
      fs.writeFileSync(path.join(clone, 'code.txt'), `${text}\n`);
      git(clone, 'commit', '-am', text);
    }
    git(clone, 'checkout', '-q', 'main');
    fs.writeFileSync(path.join(clone, 'code.txt'), 'main\n');
    git(clone, 'commit', '-am', 'main');
  }
  it.each(OCCUPIED)('Checkout_WhenItHolds%s_IsLeftAsItIsAndThePublicationIsStuck', async (_name, occupy, evidence) => {
    occupy();
    const before = { evidence: evidence(), head: git(clone, 'rev-parse', 'HEAD'), main: git(clone, 'rev-parse', 'main'), staged: git(clone, 'diff', '--cached', '--name-only') };
    const outcome = publication();
    expect(outcome).toMatchObject({ committed: false, pushed: false });
    expect({ evidence: evidence(), head: git(clone, 'rev-parse', 'HEAD'), main: git(clone, 'rev-parse', 'main'), staged: git(clone, 'diff', '--cached', '--name-only') }).toEqual(before);
    expect(fs.existsSync(path.join(clone, 'archive', KEY, 'raw.csv'))).toBe(true);
    expect(dataBranches()).toBe('');
    await handleSuccess({ consecutiveFailures: 0 }, result(true), outcome);
    expect(sent[0].title).toContain(`Publication stuck ${KEY}`);
    expect(sent[0].body).toMatch(/^A new Ofcom publication is not on GitHub: it was not committed\.\n/);
    sent = [];
    await handleDrift({ consecutiveFailures: 0 }, detectWorkingTreeDrift(), 'working-tree');
    expect(sent[0].body).toMatch(/^The checkout (?:is not on the main branch|has an unfinished [a-z -]+)\.\n/);
  });

  it('OperatorsRebase_OnceAbandoned_LeavesAPublicationTheReadmeCanSendWhole', () => {
    firstPublication();
    operatorsRebase();
    stage(12, '6 July 2026');
    expect(gitCommitAndPush('a publication', KEY)).toMatchObject({ committed: false, pushed: false });
    git(clone, 'rebase', '--abort');
    // What abandoning it lost, though the entry is still there.
    expect(fs.readFileSync(path.join(clone, FILES.originalRawCsvFile), 'utf8').trim().split(/\r?\n/)).toHaveLength(11);
    expect(fs.existsSync(path.join(clone, 'archive', KEY, 'raw.csv'))).toBe(true);

    runReadmeSteps('A publication that was never committed');
    pointersAgreeWith(KEY, 12);
    expect(onGitHub()).toContain(`archive/${KEY}/raw.csv`);
  });

  // A later run writes some of them again, from the file that was put back.
  it('OperatorsRebase_OnceAbandonedAndAFurtherRunMade_LeavesAPublicationTheReadmeCanSendWhole', () => {
    firstPublication();
    operatorsRebase();
    stage(12, '6 July 2026');
    gitCommitAndPush('a publication', KEY);
    git(clone, 'rebase', '--abort');
    processStaged();
    expect(JSON.parse(fs.readFileSync(path.join(clone, FILES.latestJson), 'utf8'))).toHaveLength(10);

    runReadmeSteps('A publication that was never committed');
    pointersAgreeWith(KEY, 12);
  });

  it('OperatorsRebase_WhenItIsToBeFinished_CanBeAsTheReadmeSays', () => {
    firstPublication();
    operatorsRebase();
    stage(12, '6 July 2026');
    gitCommitAndPush('a publication', KEY);
    fs.writeFileSync(path.join(clone, 'code.txt'), 'settled\n');
    git(clone, 'add', 'code.txt');
    expect(() => git(clone, '-c', 'core.editor=true', 'rebase', '--continue')).toThrow();

    runReadmeSteps('To finish it, or to go back to `main`');
    git(clone, '-c', 'core.editor=true', 'rebase', '--continue');
    expect(git(clone, 'symbolic-ref', 'HEAD')).toBe('refs/heads/main');
    runReadmeSteps('A publication that was never committed');
    pointersAgreeWith(KEY, 12);
  });

  it('RebaseThatStoppedPartWay_WithALaterPublicationRefused_LosesNeitherFollowingTheReadme', () => {
    const LATER = '2026-07-07';
    firstPublication();
    conflictOnOriginMain();
    const locker = hook('post-checkout', 'touch "$(git rev-parse --git-dir)/index.lock"');
    stage(12, '6 July 2026');
    expect(gitCommitAndPush('a publication', KEY)).toMatchObject({ committed: true, pushed: false, stoppedPartWay: true });
    fs.rmSync(locker);
    fs.rmSync(gitDir('index.lock'));
    stage(14, '7 July 2026');
    expect(gitCommitAndPush('a later publication', LATER)).toMatchObject({ committed: false, pushed: false });

    runReadmeSteps('A rebase that stopped part way');
    expect(onGitHub()).toContain(`archive/${KEY}/raw.csv`);
    expect(fs.existsSync(path.join(clone, 'archive', LATER, 'raw.csv'))).toBe(true);
    runReadmeSteps('A publication that was never committed', LATER);
    pointersAgreeWith(LATER, 14);
    expect(git(origin, 'ls-tree', '-r', '--name-only', `data/${LATER}`)).toContain(`archive/${LATER}/raw.csv`);
  });

  // What a machine that lost power can leave: git's record of a rebase, with
  // nothing in it, and HEAD where it should be.
  it.each(['rebase-merge', 'rebase-apply'])('Checkout_WhenItHoldsAnEmptyRecordOfARebase_IsReportedAndCanBeClearedAsTheReadmeSays %s', async (directory) => {
    firstPublication();
    fs.mkdirSync(gitDir(directory));
    const state: NotifyState = { consecutiveFailures: 0 };
    await handleDrift(state, detectWorkingTreeDrift(), 'working-tree');
    await handleDrift(state, detectWorkingTreeDrift(), 'working-tree');
    expect(sent).toHaveLength(1);
    expect(sent[0].title).toContain('Unexpected local changes');
    expect(sent[0].body).toMatch(/^The checkout has an unfinished rebase\.\n/);
    expect(sent[0].body).toContain('The next publication would not be committed.');
    expect(sent[0].body).toContain('Look today');
    expect(sent[0].body).not.toMatch(/\b0 files/);

    expect(() => git(clone, 'rebase', '--abort')).toThrow();
    runReadmeSteps('Only where the first line says `## main` and abandoning it fails');
    await handleDrift(state, detectWorkingTreeDrift(), 'working-tree');
    expect(state).toEqual({ consecutiveFailures: 0 });
    stage(12, '6 July 2026');
    expect(gitCommitAndPush('a publication', KEY)).toMatchObject({ committed: true, pushed: true });
  });

  it.each([
    ['ADetachedHead', (): void => { git(clone, 'checkout', '-q', '--detach'); }, 'The checkout is not on the main branch.'],
    ['AnotherBranch', (): void => { git(clone, 'checkout', '-q', '-b', 'other'); }, 'The checkout is not on the main branch.'],
  ])('Checkout_WhenItHolds%sAndNoFileIsChanged_IsReportedOnAnOrdinaryTick', async (_name, occupy, says) => {
    occupy();
    await handleDrift({ consecutiveFailures: 0 }, detectWorkingTreeDrift(), 'working-tree');
    expect(sent[0].body.split('\n')[0]).toBe(says);
    expect(sent[0].body).toContain('The next publication would not be committed.');
  });

  // main has the entry, and not as it was committed: GitHub's main already held a
  // file more under the same name, which a rebase takes without a conflict.
  it('Rebase_WhenMainThenHoldsTheEntryOtherwise_SendsNothingAndSaysSo', async () => {
    const dev = path.join(tmpRoot, 'dev');
    execFileSync('git', ['clone', origin, dev], { stdio: 'pipe' });
    git(dev, 'config', 'user.name', 'Dev');
    git(dev, 'config', 'user.email', 'dev@test.invalid');
    fs.mkdirSync(path.join(dev, 'archive', KEY), { recursive: true });
    fs.writeFileSync(path.join(dev, 'archive', KEY, 'extra.txt'), 'x');
    git(dev, 'add', '-A');
    git(dev, 'commit', '-m', 'a file more');
    git(dev, 'push', 'origin', 'main');

    const outcome = publication();
    expect(outcome).toMatchObject({ committed: true, pushed: false, entryDiffers: true });
    expect(outcome.stoppedPartWay ?? false).toBe(false);
    expect(dataBranches()).toBe('');
    await handleSuccess({ consecutiveFailures: 0 }, result(true), outcome);
    expect(sent[0].title).toContain(`Publication stuck ${KEY}`);
    expect(sent[0].body).toMatch(/^A new Ofcom publication is not on GitHub: main does not hold it as it was committed\.\n/);
    expect(sent[0].body).not.toContain('stopped part way');

    runReadmeSteps('Main does not hold it as committed');
    expect(onGitHub()).toContain(`archive/${KEY}/raw.csv`);
  });

  // A rebase that stops for a reason other than a conflict: a file in its way,
  // which is in the way of putting it back too.
  it('Rebase_WhenItStopsWithoutAConflict_IsNotSaidToConflict', async () => {
    conflictFreeChangeOnOriginMain();
    hook('post-checkout', `rm -- "$0"; mkdir -p archive/${KEY}; echo in the way > archive/${KEY}/raw.csv`);
    const outcome = publication();
    expect(outcome).toMatchObject({ committed: true, pushed: false, rebaseFailed: true, conflicted: false, stoppedPartWay: true });
    expect(dataBranches()).toBe('');
    await handleSuccess({ consecutiveFailures: 0 }, result(true), outcome);
    expect(sent[0].body).not.toContain('conflicts');
    expect(sent[0].body).toMatch(/^A new Ofcom publication is not on GitHub: git stopped part way\.\n/);
  });

  // The glue between what git did and what is sent, in a whole run.
  async function wholeRun(state: NotifyState): Promise<void> {
    vi.mocked(runScrape).mockResolvedValue({ action: 'downloaded', currentV: '2', contentHash: 'h' });
    vi.mocked(runProcess).mockImplementation(() => {
      simulatePublication(clone, KEY);
      return Promise.resolve(result(true));
    });
    await runTick(state, `${KEY}T10:00`);
  }
  const titles = (): string[] => sent.map(({ title }) => title.replace(/ on .*/, ''));

  it('WholeRun_WhenNothingWasPushedOnPurpose_DoesNotSayThePushFailed', async () => {
    conflictOnOriginMain();
    hook('post-checkout', 'touch "$(git rev-parse --git-dir)/index.lock"');
    const state: NotifyState = { consecutiveFailures: 0 };
    await wholeRun(state);
    expect(titles()).toEqual(['Git rebase failing', `Publication stuck ${KEY}`]);
    expect(state.lastGitFailureMessage).not.toBe('(no error message)');
    expect(sent[0].body).not.toMatch(/hint|git rebase --/);
  });

  it('WholeRun_WhenMainHoldsTheEntryOtherwise_DoesNotSayThePushFailed', async () => {
    const dev = path.join(tmpRoot, 'dev');
    execFileSync('git', ['clone', origin, dev], { stdio: 'pipe' });
    git(dev, 'config', 'user.name', 'Dev');
    git(dev, 'config', 'user.email', 'dev@test.invalid');
    fs.mkdirSync(path.join(dev, 'archive', KEY), { recursive: true });
    fs.writeFileSync(path.join(dev, 'archive', KEY, 'extra.txt'), 'x');
    git(dev, 'add', '-A');
    git(dev, 'commit', '-m', 'a file more');
    git(dev, 'push', 'origin', 'main');
    await wholeRun({ consecutiveFailures: 0 });
    expect(titles()).toEqual([`Publication stuck ${KEY}`]);
  });

  it('WholeRun_WhenThePushFailed_SaysSoAndWhy', async () => {
    git(clone, 'remote', 'set-url', '--push', 'origin', path.join(tmpRoot, 'no-such-remote.git'));
    await wholeRun({ consecutiveFailures: 0 });
    expect(titles()).toEqual(['Git push failing', `Publication stuck ${KEY}`]);
    expect(sent[0].body).not.toContain('no error message');
  });

  it('Push_WhenTheBranchHoldsSomethingElse_IsRefusedAndOverwritesNothing', async () => {
    const dev = path.join(tmpRoot, 'dev');
    execFileSync('git', ['clone', origin, dev], { stdio: 'pipe' });
    git(dev, 'config', 'user.name', 'Dev');
    git(dev, 'config', 'user.email', 'dev@test.invalid');
    git(dev, 'commit', '--allow-empty', '-m', 'something else');
    git(dev, 'push', 'origin', `HEAD:${DATA}`);
    const held = git(origin, 'rev-parse', DATA);

    const outcome = publication();
    expect(outcome).toMatchObject({ committed: true, pushed: false });
    expect(git(origin, 'rev-parse', DATA)).toBe(held);
    await handleSuccess({ consecutiveFailures: 0 }, result(true), outcome);
    expect(sent[0].body).toMatch(/^A new Ofcom publication is not on GitHub: it could not be sent\.\n/);

    runReadmeSteps('A branch of that name that holds something else');
    expect(git(origin, 'rev-parse', DATA)).toBe(held);
    expect(git(origin, 'ls-tree', '-r', '--name-only', `data/${KEY}-recovered`)).toContain(`archive/${KEY}/raw.csv`);
  });

  // The far end takes the branch, and the connection is lost before it says so.
  it('Push_WhenItHalfSucceeds_IsJudgedByWhatTheFarEndHolds', async () => {
    git(clone, 'config', 'remote.origin.receivepack', `sh -c 'git receive-pack "$1"; exit 1' --`);
    expect(() => git(clone, 'push', 'origin', 'main:refs/heads/probe')).toThrow();
    expect(git(origin, 'rev-parse', 'refs/heads/probe')).toBe(git(clone, 'rev-parse', 'main'));

    const outcome = publication();
    expect(outcome).toMatchObject({ committed: true, pushed: true });
    expect(onGitHub()).toContain(`archive/${KEY}/raw.csv`);
    await handleSuccess({ consecutiveFailures: 0 }, result(true), outcome);
    expect(sent[0].title).toContain(`New Ofcom data ${KEY}`);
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

  it('RebaseConflict_OnceItsPullRequestIsSettledAsTheReadmeSays_LetsTheHostMoveOn', () => {
    const dev = conflictOnOriginMain();
    publication();

    // The conflict, settled in an ordinary clone as the README says: main merged
    // into the branch, with the publication's own files kept.
    git(dev, 'fetch', 'origin');
    git(dev, 'checkout', `data/${KEY}`);
    expect(() => git(dev, 'merge', 'origin/main')).toThrow();
    git(dev, 'checkout', '--ours', '--', FILES.latestRawCsv);
    git(dev, 'add', FILES.latestRawCsv);
    git(dev, 'commit', '-m', 'main merged in');
    git(dev, 'push', 'origin', 'HEAD');
    git(dev, 'checkout', 'main');
    git(dev, 'merge', '--no-ff', '-m', 'Merge the pull request', `data/${KEY}`);
    git(dev, 'push', 'origin', 'main');
    expect(tryFastForwardPull().success).toBe(true);
    expect(detectHeldPublications()).toEqual({ count: 0 });
  });

  it('CommitFailure_WhenTheNextRunWorks_IsNotAnnouncedAsNothingToDo', async () => {
    firstPublication();
    const refuser = hook('pre-commit', 'echo refused >&2\nexit 1');
    stage(12, '6 July 2026');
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

    fs.rmSync(refuser);
    runReadmeSteps('A publication that was never committed');
    expect(git(origin, 'ls-tree', '-r', '--name-only', `data/${KEY}`)).toContain(`archive/${KEY}/raw.csv`);
    pointersAgreeWith(KEY, 12);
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

  it('LocalChanges_WhenOneTrackedFileIsChangedAndNothingElse_AreReportedOnceUntilTheyChange', async () => {
    fs.writeFileSync(path.join(clone, FILES.latestJson), 'changed by hand\n');
    const state: NotifyState = { consecutiveFailures: 0 };
    await handleDrift(state, detectWorkingTreeDrift(), 'working-tree');
    await handleDrift(state, detectWorkingTreeDrift(), 'working-tree');
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toMatch(/^1 file in the checkout is not as merged on GitHub: 1 changed\.\n/);
    git(clone, 'checkout', '--', FILES.latestJson);
    await handleDrift(state, detectWorkingTreeDrift(), 'working-tree');
    expect(state).toEqual({ consecutiveFailures: 0 });
  });

  it('LocalChanges_WhenOneTrackedFileIsDeletedAndNothingElse_AreReported', async () => {
    fs.rmSync(path.join(clone, 'archive', '2026-01-01', 'raw.csv'));
    await handleDrift({ consecutiveFailures: 0 }, detectWorkingTreeDrift(), 'working-tree');
    expect(sent[0].body).toContain('1 file already committed under archive is changed or deleted');
  });

  it('LocalChanges_WhenEverythingIsStagedOrNothingIsChanged_AreNotReported', () => {
    expect(detectWorkingTreeDrift()).toMatchObject({ drifted: false });
    fs.writeFileSync(path.join(clone, 'staged.txt'), 'x');
    git(clone, 'add', 'staged.txt');
    expect(detectWorkingTreeDrift()).toMatchObject({ drifted: false });
  });

  it('LocalChanges_WhenGitIsTooSlowToListThem_AreReportedAsUnlisted', async () => {
    vi.spyOn(logger, 'warn').mockImplementation(() => {});
    await handleDrift({ consecutiveFailures: 0 }, detectWorkingTreeDrift(1), 'working-tree');
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toMatch(/^The files that are not as merged on GitHub could not be listed\.\n/);
  });

  it('LocalChanges_WhenTheCheckoutIsNotGits_AreNotJudged', () => {
    process.chdir(tmpRoot);
    expect(detectWorkingTreeDrift()).toBeNull();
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

// A publication intake refuses because its callsign column cannot be
// determined: tick by tick, as the timer runs it, against a stand-in for
// Ofcom's page that serves one version of one file at a time. The mirror's own
// decision whether to download (decideVersionCheckPath) is the real one, so a
// download that the state would have prevented is counted as one.
describe('a publication kept and not processed', { tags: ['unit'] }, () => {
  // CRLF, as Ofcom serves it: a copy that passed through git's line-ending
  // conversion on the way would not be the download, and its hash would say so.
  const REFUSED = 'Callsign__c,Previous_Callsign__c\r\nG0AAA,G0BBB\r\n';
  const REFUSED_OTHERWISE = 'Callsign__c,Previous_Callsign__c\r\nG0AAA,G0CCC\r\n';
  const PROCESSABLE = 'Callsign,Status\nG0AAA,Allocated\n';
  const NEW_KEY = '2026-12-24';
  const sha256Of = (content: string | Buffer): string => createHash('sha256').update(content).digest('hex');
  const keptBranch = (content: string): string => `data/kept-${sha256Of(content).slice(0, 12)}`;

  let sent: Array<{ title: string; body: string }>;
  let state: NotifyState;
  let ofcom: { version: string; content: string };
  let downloads: number;
  let offeredToScrape: Array<string | undefined>;

  beforeEach(() => {
    sent = [];
    state = { consecutiveFailures: 0 };
    ofcom = { version: '7', content: REFUSED };
    downloads = 0;
    offeredToScrape = [];
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.stubEnv('NTFY_TOPIC_URL', 'https://ntfy.example.com/topic');
    vi.spyOn(axios, 'post').mockImplementation((_url, body, config) => {
      sent.push({ title: (config?.headers as Record<string, string>).Title.replace(/ on .*/, ''), body: String(body) });
      return Promise.resolve({});
    });
    for (const level of ['info', 'warn', 'debug'] as const) vi.spyOn(logger, level).mockImplementation(() => undefined);

    // The checkout ignores what the repository's own .gitignore ignores, so
    // that the rule keeping the host's copy out of git's sight is the real one.
    fs.copyFileSync(path.join(REPO_ROOT, '.gitignore'), path.join(clone, '.gitignore'));
    git(clone, 'add', '.gitignore');
    git(clone, 'commit', '-m', 'ignore rules');
    git(clone, 'push', 'origin', 'main');

    vi.mocked(runScrape).mockImplementation((options) => {
      offeredToScrape.push(options?.lastKnownV);
      const sidecar = (): void => fs.writeFileSync(FILES.downloadMetadataFile, `${JSON.stringify({ url: `https://example.test/list.csv?v=${ofcom.version}` })}\n`);
      const decision = decideVersionCheckPath(ofcom.version, options, new Date());
      if (decision === 'skip-fast-path') {
        sidecar();
        return Promise.resolve({ action: 'fast-path-skipped', currentV: ofcom.version });
      }
      downloads += 1;
      const contentHash = sha256Of(ofcom.content);
      // What a re-download under a standing version number means is the
      // mirror's own decision too.
      const verified = decision === 'download-and-verify' ? decideVerifiedDownload(contentHash, options) : 'downloaded';
      if (verified === 'anomaly-detected') return Promise.resolve({ action: 'anomaly-detected', currentV: ofcom.version, contentHash });
      if (verified === 'verified-unchanged') {
        sidecar();
        return Promise.resolve({ action: 'verified-unchanged', currentV: ofcom.version, contentHash });
      }
      fs.writeFileSync(FILES.originalRawCsvFile, ofcom.content);
      sidecar();
      return Promise.resolve({ action: 'downloaded', currentV: ofcom.version, contentHash });
    });
    // Intake, as far as these scenarios need it: the refusal itself is the real
    // one (it keeps the bytes and throws), and what leads to it is intake's own
    // to test.
    vi.mocked(runProcess).mockImplementation(() => {
      const staged = fs.readFileSync(FILES.originalRawCsvFile, 'utf8');
      if (staged.includes('Previous_Callsign__c')) {
        keepRefusedPublication(FILES.originalRawCsvFile, new CallsignColumnUndetermined('several', 'two columns hold callsigns'), { recordCount: 1, columnNames: [] });
      }
      if (staged === git(clone, 'show', `HEAD:${FILES.originalRawCsvFile}`)) {
        return Promise.resolve({ archiveKey: '2026-01-01', wasNewArchiveEntry: false, recordCount: 1 });
      }
      simulatePublication(clone, NEW_KEY);
      return Promise.resolve({ archiveKey: NEW_KEY, wasNewArchiveEntry: true, recordCount: 1 });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  // One tick of the timer, as main() orders it: pull, look for local changes,
  // decide whether a window is open and not yet run, and run. A pull that
  // fails or a local change is a fault in every scenario here, so each tick
  // checks for both.
  async function tick(at: string): Promise<'ran' | 'skipped'> {
    const now = new Date(at);
    vi.setSystemTime(now);
    expect(tryFastForwardPull(), at).toMatchObject({ success: true });
    expect(detectWorkingTreeDrift(), at).toMatchObject({ drifted: false });
    const decision = shouldRunNow(state, now);
    if (decision.action === 'skip' || decision.windowId === undefined) return 'skipped';
    await runTick(state, decision.windowId);
    return 'ran';
  }
  // The seven ticks of the window around a slot: a quarter of an hour either
  // side, five minutes apart.
  async function ticksOfWindow(day: string, slotHour: number): Promise<Array<'ran' | 'skipped'>> {
    const outcomes: Array<'ran' | 'skipped'> = [];
    for (let minute = -15; minute <= 15; minute += 5) {
      outcomes.push(await tick(new Date(Date.parse(`${day}T${String(slotHour).padStart(2, '0')}:00:00Z`) + minute * 60_000).toISOString()));
    }
    return outcomes;
  }
  const remoteBranches = (): string[] => git(origin, 'branch', '--list', 'data/*', '--format=%(refname:short)').split('\n').filter(Boolean);
  const changeOnOriginMain = (file: string): void => {
    const dev = fs.mkdtempSync(path.join(tmpRoot, 'dev-'));
    execFileSync('git', ['clone', origin, dev], { stdio: 'pipe' });
    git(dev, 'config', 'user.name', 'Dev');
    git(dev, 'config', 'user.email', 'dev@test.invalid');
    fs.mkdirSync(path.dirname(path.join(dev, file)), { recursive: true });
    fs.writeFileSync(path.join(dev, file), `changed ${Date.now()}\n`);
    git(dev, 'add', '-A');
    git(dev, 'commit', '-m', `change ${file}`);
    git(dev, 'push', 'origin', 'main');
  };

  it('KeptPublication_TickByTick_IsSaidOnceThenQuietThroughThatWindowAndTheNextUntilTheBytesChange', async () => {
    // Known answer: one download and one alert for the first publication,
    // however many ticks pass; a second of each when the bytes change.
    expect(await ticksOfWindow('2026-12-24', 10)).toEqual(['ran', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped']);
    expect(sent.map(({ title }) => title)).toEqual(['Publication kept, not processed']);
    expect(downloads).toBe(1);
    expect(state.consecutiveFailures).toBe(0);
    expect(remoteBranches()).toEqual([keptBranch(REFUSED)]);

    for (const hour of [14, 18]) {
      expect(await ticksOfWindow('2026-12-24', hour)).toEqual(['ran', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped']);
    }
    expect(sent).toHaveLength(1);
    expect(downloads).toBe(1);

    // Ofcom publishes again, and it is still not a file the rules fit. It is
    // judged for itself: kept beside the first, and said.
    ofcom = { version: '8', content: REFUSED_OTHERWISE };
    await ticksOfWindow('2026-12-25', 3);
    expect(sent.map(({ title }) => title)).toEqual(['Publication kept, not processed', 'Publication kept, not processed']);
    expect(downloads).toBe(2);
    expect(remoteBranches().sort()).toEqual([keptBranch(REFUSED), keptBranch(REFUSED_OTHERWISE)].sort());
  });

  it('KeptPublication_OnGitHub_IsTheDownloadByteForByteOnABranchOfItsOwnAndNothingElseMoves', async () => {
    const mainBefore = git(origin, 'rev-parse', 'main');
    await tick('2026-12-24T10:00:00Z');

    const branch = keptBranch(REFUSED);
    const directory = `kept-publications/${sha256Of(REFUSED).slice(0, 12)}`;
    const blob = execFileSync('git', ['cat-file', 'blob', `${branch}:${directory}/raw.csv`], { cwd: origin });
    expect(sha256Of(blob)).toBe(sha256Of(REFUSED));
    expect(JSON.parse(git(origin, 'show', `${branch}:${directory}/refusal.json`))).toMatchObject({ sha256: sha256Of(REFUSED), reason: 'several' });
    // The branch adds those two files to main as GitHub has it, and nothing
    // else: that is what the sweep reads to decide it is not a publication.
    expect(git(origin, 'diff', '--name-only', `main...${branch}`).split('\n').sort()).toEqual([`${directory}/raw.csv`, `${directory}/refusal.json`]);
    expect(git(origin, 'merge-base', 'main', branch)).toBe(mainBefore);
    // Neither main moved: not GitHub's, and not the host's, which would
    // otherwise carry the kept file into the next publication's branch.
    expect(git(origin, 'rev-parse', 'main')).toBe(mainBefore);
    expect(git(clone, 'rev-parse', 'main')).toBe(mainBefore);
    expect(detectHeldPublications()).toEqual({ count: 0 });
    // The host has its own copy, and git sees no change in the checkout.
    expect(sha256Of(fs.readFileSync(path.join(clone, '.kept-publications', sha256Of(REFUSED).slice(0, 12), 'raw.csv')))).toBe(sha256Of(REFUSED));
    expect(git(clone, 'status', '--porcelain')).toBe('');
  });

  it('KeptPublication_WhenMainMovesOnAfterwards_TheHostStillReceivesIt', async () => {
    await tick('2026-12-24T10:00:00Z');
    changeOnOriginMain('NOTES.md');
    expect(await tick('2026-12-24T10:05:00Z')).toBe('skipped');
    expect(git(clone, 'rev-parse', 'main')).toBe(git(origin, 'rev-parse', 'main'));
  });

  it('KeptPublication_WhenItCannotBeSent_IsWholeOnTheHostAndSentByALaterRunWithoutASecondAlert', async () => {
    git(clone, 'remote', 'set-url', '--push', 'origin', path.join(tmpRoot, 'no-such-remote.git'));
    await tick('2026-12-24T10:00:00Z');
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toContain('The file is whole on the host only');
    expect(remoteBranches()).toEqual([]);
    expect(sha256Of(fs.readFileSync(path.join(clone, '.kept-publications', sha256Of(REFUSED).slice(0, 12), 'raw.csv')))).toBe(sha256Of(REFUSED));

    git(clone, 'remote', 'set-url', '--push', 'origin', origin);
    await tick('2026-12-24T14:00:00Z');
    expect(remoteBranches()).toEqual([keptBranch(REFUSED)]);
    expect(state.keptPublication).toMatchObject({ sent: true });
    expect(sent).toHaveLength(1);
    expect(downloads).toBe(1);
  });

  it('KeptPublication_WhenTheSameBytesComeUnderANewVersion_AreDownloadedOnceMoreAndNotSaidAgain', async () => {
    await tick('2026-12-24T10:00:00Z');
    ofcom = { version: '8', content: REFUSED };
    await tick('2026-12-24T14:00:00Z');
    await tick('2026-12-24T18:00:00Z');
    expect(downloads).toBe(2);
    expect(sent).toHaveLength(1);
    expect(remoteBranches()).toEqual([keptBranch(REFUSED)]);
  });

  it('KeptPublication_WhenTheProcessingRulesChangeOnTheHost_IsDownloadedAndJudgedAfreshOnce', async () => {
    await tick('2026-12-24T10:00:00Z');
    // A change elsewhere in the code is not a change of rules.
    changeOnOriginMain('src/ci/elsewhere.ts');
    await tick('2026-12-24T14:00:00Z');
    expect(downloads).toBe(1);

    // New rules arrive, and still do not fit it: one more download, no more
    // said, and no download after that.
    changeOnOriginMain('src/sources/ofcom-amateur/normalise.ts');
    await tick('2026-12-24T18:00:00Z');
    expect(downloads).toBe(2);
    expect(offeredToScrape.at(-1)).toBeUndefined();
    await tick('2026-12-25T03:00:00Z');
    expect(downloads).toBe(2);
    expect(sent).toHaveLength(1);
  });

  it('KeptPublication_WhenTheReviewedBytesChangeOnTheHost_IsDownloadedAndJudgedAfresh', async () => {
    // The bytes the mirror can read are listed outside the source's own folder.
    // Watching that folder alone would leave a file kept for its bytes waiting
    // for ever after somebody had reviewed them.
    await tick('2026-12-24T10:00:00Z');
    changeOnOriginMain('src/shared/source-text.ts');
    await tick('2026-12-24T14:00:00Z');
    expect(downloads).toBe(2);
  });

  it('KeptPublication_WhenALaterPublicationIsProcessed_IsNoLongerOutstandingAndStaysOutOfItsCommit', async () => {
    await tick('2026-12-24T10:00:00Z');
    ofcom = { version: '8', content: PROCESSABLE };
    await tick('2026-12-24T14:00:00Z');
    expect(sent.map(({ title }) => title)).toEqual(['Publication kept, not processed', `New Ofcom data ${NEW_KEY}`]);
    expect(state.keptPublication).toBeUndefined();
    expect(git(origin, 'diff', '--name-only', `main...data/${NEW_KEY}`).split('\n').some((file) => file.includes('kept-publications'))).toBe(false);
    expect(git(origin, 'show', `data/${NEW_KEY}:${FILES.originalRawCsvFile}`)).toBe(PROCESSABLE.trim());
  });

  it('KeptPublication_WhileItIsOutstanding_IsRemindedOfOnceADayAtMost', async () => {
    await tick('2026-12-24T10:00:00Z');
    for (const at of ['2026-12-24T14:00:00Z', '2026-12-24T18:00:00Z', '2026-12-25T03:00:00Z']) await tick(at);
    expect(sent).toHaveLength(1);
    await tick('2026-12-25T10:00:00Z');
    expect(sent).toHaveLength(2);
    expect(sent[1].title).toBe('Publication kept, not processed');
    expect(sent[1].body).toContain('This repeats daily');
    for (const at of ['2026-12-25T14:00:00Z', '2026-12-25T18:00:00Z', '2026-12-26T03:00:00Z']) await tick(at);
    expect(sent).toHaveLength(2);
    expect(downloads).toBe(1);
  });

  // The next three: the file changes and its version number does not. The
  // weekly re-download is what sees it (nine days on, here), and what it does
  // depends on what the file it replaces was.
  it('KeptPublication_WhenOfcomCorrectsTheFileUnderTheSameVersion_IsArchivedAndNoLongerOutstanding', async () => {
    // Refusing the replacement because the bytes changed would refuse it every
    // week for ever: the remembered bytes are ones that were never accepted.
    await tick('2026-12-24T10:00:00Z');
    expect(state.lastKnownVContentHash).toBe(sha256Of(REFUSED));
    ofcom = { version: '7', content: PROCESSABLE };
    await tick('2027-01-02T10:00:00Z');
    // The second alert is the daily reminder, sent before the download.
    expect(sent.map(({ title }) => title)).toEqual(['Publication kept, not processed', 'Publication kept, not processed', `New Ofcom data ${NEW_KEY}`]);
    expect(state.keptPublication).toBeUndefined();
    expect(state.lastKnownVContentHash).toBe(sha256Of(PROCESSABLE));
    expect(remoteBranches().sort()).toEqual([`data/${NEW_KEY}`, keptBranch(REFUSED)].sort());
    expect(downloads).toBe(2);
  });

  it('KeptPublication_WhenOfcomReplacesItUnderTheSameVersionWithAnotherThatDoesNotFit_IsKeptBesideTheFirstAndSaidOnce', async () => {
    await tick('2026-12-24T10:00:00Z');
    ofcom = { version: '7', content: REFUSED_OTHERWISE };
    await tick('2027-01-02T10:00:00Z');
    for (const at of ['2027-01-02T14:00:00Z', '2027-01-02T18:00:00Z']) await tick(at);
    // Known answer: the first refusal, its daily reminder, the second
    // refusal - and two downloads, one for each file.
    expect(sent.map(({ body }) => body.includes('This repeats daily'))).toEqual([false, true, false]);
    expect(sent.every(({ title }) => title === 'Publication kept, not processed')).toBe(true);
    expect(remoteBranches().sort()).toEqual([keptBranch(REFUSED), keptBranch(REFUSED_OTHERWISE)].sort());
    expect(state.keptPublication).toMatchObject({ sha256: sha256Of(REFUSED_OTHERWISE) });
    expect(downloads).toBe(2);
  });

  it('KeptPublication_WhenTheWeeklyCheckFindsTheSameBytes_NothingNewIsKeptOrSaid', async () => {
    await tick('2026-12-24T10:00:00Z');
    await tick('2027-01-02T10:00:00Z');
    expect(sent.map(({ body }) => body.includes('This repeats daily'))).toEqual([false, true]);
    expect(remoteBranches()).toEqual([keptBranch(REFUSED)]);
    expect(state.keptPublication).toMatchObject({ sha256: sha256Of(REFUSED) });
    expect(downloads).toBe(2);
    expect(git(clone, 'status', '--porcelain')).toBe('');
  });

  it('ProcessedPublication_WhenOfcomReplacesItUnderTheSameVersion_IsStillReportedAsASilentChangeAndNotJudged', async () => {
    // A file that was accepted and archived is the one case the silent-change
    // refusal exists for; a kept publication before it changes nothing.
    await tick('2026-12-24T10:00:00Z');
    ofcom = { version: '8', content: PROCESSABLE };
    await tick('2026-12-24T14:00:00Z');
    ofcom = { version: '8', content: 'Callsign,Status\nG0BBB,Allocated\n' };
    await tick('2027-01-02T10:00:00Z');
    expect(sent.map(({ title }) => title)).toEqual(['Publication kept, not processed', `New Ofcom data ${NEW_KEY}`, 'Ofcom file changed silently']);
    expect(state.lastKnownVContentHash).toBe(sha256Of(PROCESSABLE));
  });

  // A kept publication as intake leaves it, for the scenarios that send it
  // without a tick.
  function keep(content: string): PublicationKept {
    const staged = path.join(tmpRoot, `staged-${sha256Of(content).slice(0, 12)}.csv`);
    fs.writeFileSync(staged, content);
    try {
      return keepRefusedPublication(staged, new CallsignColumnUndetermined('several', 'two columns hold callsigns'), { recordCount: 1, columnNames: [] });
    } catch (err) {
      if (err instanceof PublicationKept) return err;
      throw err;
    }
  }

  it('KeptPublication_WhenTheHostsMainHoldsACommitGitHubDoesNot_IsBuiltOnGitHubsMainWithoutIt', () => {
    // Known answer: the branch is ONE commit beyond GitHub's main. Built on
    // the host's own main it would be two, and would publish whatever the host
    // had committed and not sent.
    fs.writeFileSync(path.join(clone, 'HOST-ONLY.md'), 'committed on the host, never pushed\n');
    git(clone, 'add', 'HOST-ONLY.md');
    git(clone, 'commit', '-m', 'host only');

    expect(sendKeptPublication(keep(REFUSED))).toBe(true);

    const branch = keptBranch(REFUSED);
    expect(git(origin, 'rev-list', '--count', `main..${branch}`)).toBe('1');
    expect(git(origin, 'ls-tree', '-r', '--name-only', branch).split('\n')).not.toContain('HOST-ONLY.md');
    expect(git(origin, 'rev-parse', `${branch}^`)).toBe(git(origin, 'rev-parse', 'main'));
  });

  it('KeptPublication_WhenTheHostDoesNotKnowGitHubsMain_IsNotSentOnTheHostsOwnMain', () => {
    git(clone, 'update-ref', '-d', 'refs/remotes/origin/main');
    try {
      expect(sendKeptPublication(keep(REFUSED))).toBe(false);
      expect(remoteBranches()).toEqual([]);
    } finally {
      git(clone, 'fetch', 'origin');
    }
  });

  it('KeptPublication_WhenThePushStalls_IsGivenUpWithinItsBoundWithTheCopyWholeAndTheAlertSent', async () => {
    // A remote that accepts the connection and then says nothing, for longer
    // than the bound and then refuses - so that nothing arrives late. Without
    // a bound the run waits for it, and the service stops the run before any
    // alert is sent or any state saved.
    const STALLS_FOR_SECONDS = 12;
    const BOUND_MS = 2_000;
    const hook = path.join(origin, 'hooks', 'pre-receive');
    fs.mkdirSync(path.dirname(hook), { recursive: true });
    const stallOver = path.join(origin, 'stall-over');
    fs.writeFileSync(hook, `#!/bin/sh\nsleep ${STALLS_FOR_SECONDS}\necho over > stall-over\nexit 1\n`, { mode: 0o755 });
    const started = performance.now();
    try {
      await handleKeptPublication(state, keep(REFUSED), (kept) => sendKeptPublication(kept, BOUND_MS));
      const elapsedMs = performance.now() - started;

      expect(elapsedMs).toBeLessThan((STALLS_FOR_SECONDS - 3) * 1000);
      expect(state.keptPublication).toMatchObject({ sha256: sha256Of(REFUSED), sent: false });
      expect(sent).toHaveLength(1);
      expect(sent[0].body).toContain('The file is whole on the host only');
      expect(sha256Of(fs.readFileSync(path.join(clone, '.kept-publications', sha256Of(REFUSED).slice(0, 12), 'raw.csv')))).toBe(sha256Of(REFUSED));
      expect(git(clone, 'status', '--porcelain')).toBe('');
    } finally {
      // The remote's side of the stalled push outlives it, and the folder
      // cannot be removed until that has ended: it says when its stall is
      // over, and is given a moment more to go.
      const pause = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });
      for (let waited = 0; !fs.existsSync(stallOver) && waited < 40_000; waited += 250) await pause(250);
      await pause(3_000);
      fs.rmSync(hook, { force: true });
    }
    expect(remoteBranches()).toEqual([]);
  }, 60_000);

  it('OrdinaryFailure_OfProcessing_IsTriedAgainOnEveryTickOfTheWindowDownloadingEachTime', async () => {
    // Only a kept publication ends the window. Anything else intake throws is
    // a failure of the run, tried again by every tick: this is what a refusal
    // did while it was thrown as an ordinary error. Known answer for the seven
    // ticks of one window: seven runs and seven downloads.
    vi.mocked(runProcess).mockRejectedValue(new Error('Record count regression'));
    let runs = 0;
    for (let minute = -15; minute <= 15; minute += 5) {
      const now = new Date(Date.parse('2026-12-24T10:00:00Z') + minute * 60_000);
      vi.setSystemTime(now);
      const decision = shouldRunNow(state, now);
      if (decision.action === 'skip' || decision.windowId === undefined) continue;
      runs += 1;
      await runTick(state, decision.windowId).catch((err: unknown) => handleFailure(state, err instanceof Error ? err : new Error(String(err))));
    }
    expect({ runs, downloads, failures: state.consecutiveFailures }).toEqual({ runs: 7, downloads: 7, failures: 7 });
    expect(sent.map(({ title }) => title).slice(0, 3)).toEqual(['Mirror run failed once', 'Mirror run failed twice', 'Mirror run failed 3 times']);
    expect(state.keptPublication).toBeUndefined();
  });
});
