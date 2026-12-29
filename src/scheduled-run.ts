#!/usr/bin/env node

/**
 * Scheduled-run orchestrator (Pattern 2).
 *
 * Invoked frequently by systemd (default: every 5 minutes) as a lightweight
 * wake-up. Reads `.notify-state.json` and decides whether to actually do work
 * this tick, based on a small pure decision function `shouldRunNow`. If it
 * decides to run, it invokes scrape + process, then commits and pushes any
 * new archive entry to git, and posts a notification via ntfy. Every
 * successful non-error tick also pings healthchecks as a dead-man's-switch
 * heartbeat, so the "the LXC is off / dead" case is caught externally.
 *
 * All external services are **soft-fail**: if `NTFY_TOPIC_URL` or
 * `HEALTHCHECKS_PING_URL` are unset, the corresponding action is logged and
 * skipped. If they are set but unreachable, the failure is logged and the
 * tick continues - a broken ntfy is not a broken mirror.
 *
 * ADR 0011 records why this host stays a minimal downloader, and ADR 0009 the
 * branch push it hands off through. Notable rules:
 *  - "Ofcom-touching" cadence is the source's policy in FETCH_POLICIES
 *    (shared/fetch-schedule.ts, with its rationale). The systemd timer
 *    fires every 5 min; the shouldRunNow gate decides whether a given tick
 *    actually does anything.
 *  - Failure escalation: LOW on the first consecutive failure, DEFAULT on
 *    the second, HIGH on the third and beyond. Ongoing failures are
 *    re-notified at most once per 24h to avoid nagging.
 *  - On recovery from any failure streak, a HIGH ntfy is sent so you know
 *    it fixed itself.
 */

import * as fsSync from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import axios from 'axios';
import './shared/load-env.ts';

import { runScrape } from './sources/ofcom-amateur/scrape.ts';
import { runProcess } from './sources/ofcom-amateur/process.ts';
import * as crypto from 'crypto';
import {
  logger,
  loadJsonFile,
  saveJsonFile,
  calculateFileHash,
  type DiffSummary,
  type ProcessResult,
  type ScrapeResult,
  errorMessage,
} from './shared/utils.ts';
import { DIRS } from './shared/constants.ts';
import {
  ALERTS,
  archiveChanges,
  changedSilentlyAlert,
  failureKind,
  fallbackAlert,
  gitAlert,
  heldAlert,
  localChangesAlert,
  newDataAlert,
  alertTime,
  nodeAlert,
  packageInstallFailedAlert,
  packagesAlert,
  packagesInstalledAlert,
  packagesWaitingAlert,
  publicationKeptAlert,
  recoveredAlert,
  runFailedAlert,
  serviceFilesAlert,
  storedTime,
  stuckDataAlert,
  thisHost,
  type Alert,
  type AlertContext,
  type AlertKind,
  type AlertPriority,
  type ArchiveChanges,
  type ChangedFile,
  type CheckoutOperation,
  type CheckoutProblem,
  type GitAlertKind,
  type InstallFailed,
  type NewData,
  type NodeDifference,
  type PackageProblem,
} from './shared/alerts.ts';
import { shortCommit } from './shared/checkout-commit.ts';
import { DEFAULT_FETCH_POLICY, FETCH_POLICIES, fetchWindowAt, type FetchPolicy } from './shared/fetch-schedule.ts';
import { localTimeZone, SET_ASIDE, STAGING, STATE_FILE } from './shared/host-deployment.ts';
import { checkInstalledPackages, problemLines } from './shared/installed-packages.ts';
import { checkNodePin } from './shared/node-pin.ts';
import { codepointCompare } from './shared/normalise.ts';
import {
  installKey,
  installPackages,
  npmInvocation,
  productionProblem,
  type InstallOptions,
  type InstallOutcome,
} from './shared/package-install.ts';
import { FILES, OFCOM_AMATEUR_SOURCE_KEY } from './sources/ofcom-amateur/constants.ts';
import {
  KEPT_BRANCH_DIR,
  KEPT_RAW_NAME,
  KEPT_RECORD_NAME,
  keptName,
  PublicationKept,
  type KeptPublicationRecord,
  type KeptReason,
} from './sources/ofcom-amateur/kept-publication.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

//
// State
//

export interface NotifyState {
  consecutiveFailures: number;
  lastErrorMessage?: string;
  lastErrorNotifiedAt?: string;
  // Whether git was what failed in any run of the current failure streak.
  gitFailedInStreak?: boolean;
  lastSuccessAt?: string;
  // Which of the Ofcom source's windows did we most recently execute for? Format is
  // `${YYYY-MM-DD}T${HH:MM}`. Prevents multiple wake-ups within the same window
  // from all running the full pipeline.
  lastRunWindowId?: string;

  // The zone the most recent tick read local time in. Only the runner's own
  // process can say: an operator's shell can resolve a different one.
  lastTickTimeZone?: string;

  // Fields used by the ?v= verification path (added in a subsequent commit).
  // Present here so state-file evolution is single-source.
  lastKnownV?: string;
  lastKnownVContentHash?: string;
  lastKnownVVerifiedAt?: string;

  // Drift notifications: fingerprints identify a specific drift state so we
  // re-notify when it changes (new commits touched the units) but not for the
  // same state within 24h. FirstSeenAt is when that state was first met (for Node,
  // when any was: see DRIFT_KINDS), and is absent where an earlier version
  // recorded the rest. All clear when drift resolves.
  lastSystemdDriftNotifiedAt?: string;
  lastSystemdDriftFingerprint?: string;
  lastSystemdDriftFirstSeenAt?: string;
  lastWorkingTreeDriftNotifiedAt?: string;
  lastWorkingTreeDriftFingerprint?: string;
  lastWorkingTreeDriftFirstSeenAt?: string;
  lastDependencyDriftNotifiedAt?: string;
  lastDependencyDriftFingerprint?: string;
  lastDependencyDriftFirstSeenAt?: string;
  // The last package drift reported as waiting for Node (handlePackages).
  lastDependencyWaitFingerprint?: string;
  lastNodeDriftNotifiedAt?: string;
  lastNodeDriftFingerprint?: string;
  lastNodeDriftFirstSeenAt?: string;

  // The last automatic package install: what it installed (the lockfile and the
  // Node, as one fingerprint), when it started, and how it ended. Saved before npm
  // starts, so an outcome that is absent means a tick stopped part way through
  // one. AlertedAt is the last failure alert for that same fingerprint.
  lastPackageInstallKey?: string;
  lastPackageInstallStartedAt?: string;
  lastPackageInstallOutcome?: 'installed' | 'failed';
  lastPackageInstallAlertedAt?: string;
  // What an install by the timer's entry point (scheduled-tick.ts) changed,
  // which could send nothing itself: the next tick that loads sends it.
  lastPackageInstallUnreported?: PackageProblem & { setAsideLeft?: boolean };

  // Persistent git-operation failure notifications: same shape as drift
  // (fingerprint + timestamp), clears on next successful git op. Fires only
  // when a git op we EXPECTED to succeed actually failed - transient noise
  // is suppressed by the fingerprint / 24h rate limit.
  lastGitFailureNotifiedAt?: string;
  lastGitFailureFingerprint?: string;
  lastGitFailureFirstSeenAt?: string;
  lastGitFailureMessage?: string;

  // When the held-publication reminder last fired. Cleared once nothing is
  // held, so the next publication's first reminder is not delayed by this one.
  lastHeldPublicationRemindedAt?: string;

  // The publication intake last refused and kept (kept-publication.ts), until
  // a publication is processed. It is what makes the refusal said once: the
  // same bytes refused again are recognised by their hash.
  keptPublication?: {
    sha256: string;
    reason: KeptReason;
    keptAt: string;
    // Where the host's copy is, relative to the checkout.
    directory: string;
    // Whether its branch is on GitHub. Where it is not, each run tries again.
    sent: boolean;
    // The checkout's commit when it was last judged: the publication is judged
    // again once the processing rules differ from that commit's.
    judgedByCommit: string | null;
    remindedAt?: string;
  };
}

async function loadState(): Promise<NotifyState> {
  const state = await loadJsonFile<NotifyState>(STATE_FILE);
  return state ?? { consecutiveFailures: 0 };
}

async function saveState(state: NotifyState): Promise<void> {
  await saveJsonFile(STATE_FILE, state);
}

//
// shouldRunNow - whether one source is due, in one pure function. Each source's
// slots and window width are in shared/fetch-schedule.ts. The state is that
// source's own: a window id does not say whose window it is.
//

interface RunDecision {
  action: 'run' | 'skip';
  reason: string;
  windowId?: string;
}

export function shouldRunNow(state: NotifyState, now: Date, policy: FetchPolicy = DEFAULT_FETCH_POLICY): RunDecision {
  const window = fetchWindowAt(now, [policy]);
  if (window === null) return { action: 'skip', reason: 'not within any scheduled window' };

  const { windowId } = window;
  if (state.lastRunWindowId === windowId) {
    return { action: 'skip', reason: `already ran in window ${windowId}` };
  }
  return { action: 'run', reason: `within ${policy.windowMin}min of window ${windowId}`, windowId };
}

// execSync failures carry the child process's stderr, which is far more
// diagnostic than the generic "Command failed" message - surface it when
// present.
function execErrorText(err: unknown): string {
  if (err !== null && typeof err === 'object' && 'stderr' in err) {
    const text = (err as { stderr?: { toString(): string } }).stderr?.toString();
    if (text) return text;
  }
  return errorMessage(err);
}

// Surface the actionable line of a git failure. Git emits warnings (e.g.
// "warning: fetch updated the current branch head" when a concurrent process
// moves the ref mid-fetch) BEFORE the fatal/error line, so the first stderr
// line is often a benign warning that masks the real cause. Prefer the first
// fatal:/error: line; fall back to the last non-empty line.
// git's "hint:" lines are advice, often a command, and not the right one for
// whoever reads an alert: they are never the line chosen.
export function summariseGitError(stderr: string): string {
  const lines = stderr.split('\n').map((line) => line.trim()).filter((line) => line !== '' && !/^hint:/i.test(line));
  const fatal = lines.find((line) => /^(fatal|error):/i.test(line));
  return fatal ?? lines[lines.length - 1] ?? '(no error message)';
}

//
// Notifications - ntfy client, soft-fail. What they say is in shared/alerts.ts.
//

// ntfy.sh's priority header takes a numeric value 1..5. We use 2/3/4 for our
// three logical levels; 1 (min) and 5 (max) are reserved so we've got headroom
// if we ever need "so low it's silent" or "so high it bypasses do-not-disturb".
const NTFY_PRIORITY_HEADER: Record<AlertPriority, string> = {
  low: '2',
  default: '3',
  high: '4',
};

// An alert that cannot be written is sent with less in it: neither the alert nor
// the tick is to be lost to its wording.
function compose(kind: AlertKind, write: (context: AlertContext) => Alert, priority: AlertPriority): Alert {
  const context: AlertContext = { now: new Date(), host: thisHost(), commit: null };
  try {
    return write({ ...context, commit: shortCommit(REPO_ROOT) });
  } catch (err) {
    logger.warn(`alert could not be written in full (${errorMessage(err)}); sending less.`);
    return fallbackAlert(kind, context, priority);
  }
}

// `usual` is given where an alert is not always sent at its kind's priority.
async function ntfy(
  kind: AlertKind,
  write: (context: AlertContext) => Alert,
  usual: AlertPriority = ALERTS[kind].priority,
): Promise<void> {
  const { priority, title, body, link, actions } = compose(kind, write, usual);
  const url = process.env.NTFY_TOPIC_URL;
  if (!url) {
    logger.info(`[ntfy skipped - NTFY_TOPIC_URL not set] [${priority}] ${title}: ${body.replaceAll('\n', ' ')}`);
    return;
  }
  try {
    await axios.post(url, body, {
      headers: {
        'Title': title,
        'Priority': NTFY_PRIORITY_HEADER[priority],
        'Click': link,
        ...(actions === undefined ? {} : { 'Actions': actions }),
      },
      timeout: 15_000,
    });
    logger.info(`ntfy sent: [${priority}] ${title}`);
  } catch (err) {
    // Deliberately do NOT propagate: a broken ntfy is not a broken mirror.
    logger.warn(`ntfy send failed (${errorMessage(err)}); continuing.`);
  }
}

//
// Healthchecks (dead-man's-switch), soft-fail
//

async function healthchecksPing(): Promise<void> {
  const url = process.env.HEALTHCHECKS_PING_URL;
  if (!url) {
    logger.debug('healthchecks skipped (HEALTHCHECKS_PING_URL not set)');
    return;
  }
  try {
    await axios.get(url, { timeout: 15_000 });
    logger.debug('healthchecks ping sent');
  } catch (err) {
    logger.warn(`healthchecks ping failed (${errorMessage(err)}); continuing.`);
  }
}

//
// Drift detection - flag kinds of "the host is running something that doesn't
// match the repo" that the runner does not repair itself:
//
// 1. Systemd unit drift: the deployed /etc/systemd/system/*.service files
//    differ from the docs/systemd/*.service files in the checkout. Needs
//    root to run docs/setup/update-service.sh to reconcile.
//
// 2. Working-tree drift: local unstaged changes exist in the checkout that
//    aren't ours. Suggests something is editing files on the LXC by hand,
//    or the auto-pull's `--autostash` had to stash local mods before rebase
//    (rare but shouldn't happen in normal operation).
//
// 3. Dependency drift: the installed packages differ from package-lock.json,
//    as they do from the tick that pulls a merged dependency update. The run
//    installs them itself where it can (handlePackages), and reports here only
//    where it will not. Development packages are left out: the mirror runs none
//    of them, so a difference there changes nothing.
//
// 4. Node drift: the Node running this differs from the exact version in
//    .nvmrc, as it does from the tick that pulls a merged Node update until the
//    host's configuration management installs it.
//
// Each is rate-limited to at most one notify per 24h per distinct drift state,
// with the priority ALERTS gives it. An automatic install's own notices are
// handlePackages'.
//

const SYSTEMD_DEPLOYED_DIR = '/etc/systemd/system';
const SYSTEMD_UNIT_FILES = [
  'amateur-callsigns-mirror.service',
  'amateur-callsigns-mirror.timer',
  'amateur-callsigns-mirror-notify-failure.service',
];

interface Drifted {
  drifted: true;
  fingerprint: string;   // stable identifier for this specific drift state
  // What an earlier version of this code called the same state.
  previousFingerprint?: string;
  // `seen` is when this state was first met, where that is known.
  alert: (context: AlertContext, seen: Date | null) => Alert;
  // The kind of alert that is, where it is not this drift's usual one.
  alertKind?: AlertKind;
  // For packages: what differs, as the alerts describe it.
  problem?: PackageProblem;
}

type DriftResult = { drifted: false; fingerprint: '' } | Drifted;

const NO_DRIFT: DriftResult = { drifted: false, fingerprint: '' };

function fingerprintOf(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 12);
}

// Compare the repo's docs/systemd/*.service files against the deployed copies
// under /etc/systemd/system/. Returns null on hosts where the check doesn't
// apply (Windows/macOS dev workstations, systems without systemd) - we don't
// want dev boxes to notify about drift they have no way to fix.
function detectSystemdDrift(): DriftResult | null {
  if (!fsSync.existsSync(SYSTEMD_DEPLOYED_DIR)) return null;

  const repoUnitsDir = path.resolve(import.meta.dirname, '..', 'docs', 'systemd');
  if (!fsSync.existsSync(repoUnitsDir)) return null;

  const changed: Array<{ name: string; repoHash: string }> = [];
  for (const name of SYSTEMD_UNIT_FILES) {
    const repoFile = path.join(repoUnitsDir, name);
    const deployedFile = path.join(SYSTEMD_DEPLOYED_DIR, name);
    if (!fsSync.existsSync(repoFile)) continue;         // not our unit yet
    if (!fsSync.existsSync(deployedFile)) {
      // File exists in repo but not deployed - drift (needs install)
      changed.push({ name, repoHash: calculateFileHash(repoFile) });
      continue;
    }
    const repoHash = calculateFileHash(repoFile);
    const deployedHash = calculateFileHash(deployedFile);
    if (repoHash !== deployedHash) changed.push({ name, repoHash });
  }

  if (changed.length === 0) return NO_DRIFT;

  const sorted = changed.sort((a, b) => codepointCompare(a.name, b.name));
  return {
    drifted: true,
    fingerprint: fingerprintOf(sorted.map(x => `${x.name}:${x.repoHash}`).join('\n')),
    alert: (context, seen) => serviceFilesAlert(context, sorted.map(x => x.name), seen),
  };
}

// Far longer than git takes, and far shorter than the service allows a tick.
const GIT_READ_TIMEOUT_MS = 15_000;
// What git may print: over a hundred thousand long names. Node's own limit is
// 1 MiB, which a directory of long names passes.
const GIT_READ_MAX_BYTES = 32 * 1024 * 1024;

// Asks git, changing nothing: not even the index's record of file times, which
// takes a lock that a read cut short by its timeout could leave behind. Throws
// where git cannot say.
function readGitWithin(timeoutMs: number, ...args: string[]): string {
  return execFileSync('git', ['--no-optional-locks', ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: timeoutMs,
    maxBuffer: GIT_READ_MAX_BYTES,
  });
}

function readGit(...args: string[]): string {
  return readGitWithin(GIT_READ_TIMEOUT_MS, ...args);
}

const MAIN_REF = 'refs/heads/main';

// Where git keeps a rebase that is not finished, and then everything else it
// keeps while an operation is, by what it is called. `sequencer` is all that is
// left between two picks of a series of cherry-picks or reverts.
const REBASE_STATE = ['rebase-merge', 'rebase-apply'];
const OPERATION_STATE: ReadonlyArray<readonly [path: string, operation: CheckoutOperation]> = [
  ...REBASE_STATE.map((name) => [name, 'rebase'] as const),
  ['MERGE_HEAD', 'merge'],
  ['CHERRY_PICK_HEAD', 'cherry-pick'],
  ['REVERT_HEAD', 'revert'],
  ['sequencer', 'cherry-pick or revert'],
  ['BISECT_LOG', 'bisection'],
];

function gitPath(name: string): string {
  return readGit('rev-parse', '--git-path', name).trim();
}

// Where the checkout is not on main with nothing unfinished: what it is instead,
// or `unknown` where git cannot say.
function checkoutProblem(): CheckoutProblem | null {
  try {
    const head = execFileSync('git', ['symbolic-ref', '--quiet', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: GIT_READ_TIMEOUT_MS,
    }).trim();
    const unfinished = OPERATION_STATE.find(([name]) => fsSync.existsSync(gitPath(name)));
    if (unfinished !== undefined) return { kind: 'unfinished', operation: unfinished[1] };
    return head === MAIN_REF ? null : { kind: 'elsewhere' };
  } catch (err) {
    // symbolic-ref says "no branch" by exiting 1 and printing nothing.
    if (err !== null && typeof err === 'object' && 'status' in err && err.status === 1) return { kind: 'elsewhere' };
    return { kind: 'unknown' };
  }
}

function isOnMainAtRest(): boolean {
  return checkoutProblem() === null;
}

function mainCommit(): string | null {
  try {
    return readGit('rev-parse', '--verify', '--quiet', MAIN_REF).trim();
  } catch {
    return null;
  }
}

// The contents of an archive entry on main, by git's name for them, or null where
// it is not there.
function entryOnMain(archiveKey: string): string | null {
  try {
    return readGit('rev-parse', '--verify', '--quiet', `${MAIN_REF}:${DIRS.archive}/${archiveKey}`).trim();
  } catch {
    return null;
  }
}

// Puts back a rebase that stopped part way, if it is the one this run began: of
// the commit this run made, where no rebase was before. Says whether what
// it put back was a conflict. A person's own rebase may stand there instead, and
// is theirs. No timeout: cut short, it would leave the checkout worse than it was.
function abortOwnRebase(commit: string | null): boolean {
  try {
    const directory = REBASE_STATE.map(gitPath).find((candidate) => fsSync.existsSync(candidate));
    if (directory === undefined || commit === null) return false;
    if (fsSync.readFileSync(path.join(directory, 'orig-head'), 'utf8').trim() !== commit) return false;
    const conflicted = readGit('ls-files', '--unmerged') !== '';
    execFileSync('git', ['rebase', '--abort'], { stdio: 'pipe' });
    logger.info('the rebase that stopped part way was put back.');
    return conflicted;
  } catch (err) {
    logger.warn(`a rebase that stopped part way could not be put back (${summariseGitError(execErrorText(err))}).`);
    return false;
  }
}

// Does GitHub's branch hold this commit? Asked where a push failed, since one can
// be taken and the connection lost before that is said.
function isPushed(branch: string, commit: string): boolean {
  try {
    return readGit('ls-remote', 'origin', `refs/heads/${branch}`).split('\t')[0] === commit;
  } catch {
    return false;
  }
}

// Every file that is not as committed, each untracked one by itself: git gives a
// new directory as one line unless asked. Throws where git cannot say.
function changedFiles(under: readonly string[] = [], timeoutMs: number = GIT_READ_TIMEOUT_MS): ChangedFile[] {
  return readGitWithin(timeoutMs, 'status', '--porcelain', '--untracked-files=all', '--no-renames', '-z', '--', ...under)
    .split('\0').filter(Boolean).map((entry) => ({ code: entry.slice(0, 2), file: entry.slice(3) }));
}

// The same, or null where git cannot say: too many to read, too slow, or no git.
function changedFilesIfKnown(...under: string[]): ChangedFile[] | null {
  try {
    return changedFiles(under);
  } catch (err) {
    logger.warn(`changed files could not be listed (${errorMessage(err)}).`);
    return null;
  }
}

function uncommittedArchiveFiles(): ArchiveChanges | null {
  const files = changedFilesIfKnown(DIRS.archive);
  return files === null ? null : archiveChanges(files);
}

// Detect any local unstaged changes in the checkout - things that would show
// as `M` under `git status`. In normal operation the runner only writes
// tracked files at controlled moments (archive/, latest-*, metadata sidecar),
// so persistent unstaged mods usually mean either someone edited on the LXC
// by hand OR the auto-pull's --autostash had to stash something before
// rebasing. Either way, worth a nudge.
//
// Also where the checkout is not on main, or something there is unfinished: the
// next publication would not be committed then, and this says so beforehand.
export function detectWorkingTreeDrift(timeoutMs: number = GIT_READ_TIMEOUT_MS): DriftResult | null {
  let files: ChangedFile[];
  try {
    files = changedFiles([], timeoutMs);
  } catch (err) {
    logger.warn(`changed files could not be listed (${errorMessage(err)}).`);
    // More than can be read, or slower than is waited for, is still a change, and
    // one to report.
    if (err instanceof Error && 'code' in err && (err.code === 'ENOBUFS' || err.code === 'ETIMEDOUT')) {
      return { drifted: true, fingerprint: fingerprintOf('not listed'), alert: (context, seen) => localChangesAlert(context, null, seen, null) };
    }
    // Not a git checkout, or git not available - no meaningful drift check.
    return null;
  }

  // Look ONLY at unstaged mods and untracked files. Staged changes are
  // ours (about to be committed by gitCommitAndPush) so skip anything with
  // only an index-side status letter.
  const drifted = files.filter(({ code }) => code === '??' || code[1] !== ' ');
  const checkout = checkoutProblem();
  if (drifted.length === 0 && checkout === null) return NO_DRIFT;
  return {
    drifted: true,
    fingerprint: fingerprintOf([
      ...(checkout === null ? [] : [JSON.stringify(checkout)]),
      ...drifted.map(({ code, file }) => `${code} ${file}`).sort(),
    ].join('\n')),
    alert: (context, seen) => localChangesAlert(context, files, seen, checkout),
  };
}

// Compare the installed packages the mirror uses with package-lock.json.
// Development packages are the status command's to show: a difference there is
// not drift here, and changes nothing about a drift that is. Returns null when
// this cannot be judged (no readable lockfile), which leaves any earlier report
// of drift standing rather than clearing it.
export function detectDependencyDrift(repoDir: string = REPO_ROOT): DriftResult | null {
  const check = checkInstalledPackages(repoDir);
  if (check.state === 'unknown') {
    logger.warn(`dependency drift not checked: ${check.reason}`);
    return null;
  }
  if (check.state === 'match') return NO_DRIFT;

  const problem = productionProblem(check);
  if (problem === null) return NO_DRIFT;
  const packages = check.differences.filter(({ development }) => !development);
  return {
    drifted: true,
    fingerprint: fingerprintOf(problemLines({ ...check, differences: packages }).join('\n')),
    previousFingerprint: fingerprintOf(problemLines(check).join('\n')),
    alert: (context, seen) => packagesAlert(context, problem, seen),
    problem,
  };
}

//
// Installing packages. Reverses the earlier rule that the run never installs
// (issue #1129, item 2), which held that an unattended install puts third-party
// code on the host unreviewed as it arrives, and that one failing mid-tick
// leaves the next tick nothing to run on. On the first: a lockfile reaches main
// through a pull request whose four required checks passed, with no approving
// review required, and an administrator can bypass both; npm runs no package's
// scripts (ADR 0012). That is the same gate the run's own code passes, which the
// host already ran on the tick after a merge, while its packages stayed behind
// and merged security fixes did not run until somebody installed them by hand.
// The second is answered by installing beside the packages in use and swapping
// only what has been shown to load (shared/package-install.ts), and, where code
// arrives needing a package not yet installed, by the timer's entry point
// installing it before the run loads (shared/package-recovery.ts).
//
// Node itself stays the host's configuration management's to install: a
// mismatched Node installs nothing here, and the Node drift alert says so.
//

// The unit's TimeoutStartSec (docs/systemd/amateur-callsigns-mirror.service),
// past which systemd kills the tick, npm included.
export const UNIT_TIMEOUT_MS = 300_000;
// What the install's own steps may take, and what is kept back after them for
// putting the old packages back, the alert, and the state.
const NPM_MAX_MS = 150_000;
const NPM_MIN_MS = 60_000;
const LOAD_CHECK_MS = 30_000;
const AFTER_INSTALL_MS = 60_000;
// One try per lockfile (and Node) in this many hours, however it ended. Keyed on
// tries rather than failures: an install that succeeds and still leaves the
// packages differing would otherwise run on every tick.
const INSTALL_RETRY_HOURS = 6;
// A failure for the same lockfile is alerted again at most this often.
const INSTALL_REALERT_HOURS = 24;

const NOTHING_KNOWN: PackageProblem = { install: [], packages: [], counts: '' };

// What the scheduled tick is given, where a test gives something else.
export interface PackageStep {
  root?: string;
  // The Node version running.
  running?: string;
  npm?: InstallOptions['npm'] | null;
  // How long this tick has run.
  elapsedMs?: number;
  limits?: { npmMs?: number; loadMs?: number };
  nodeArgs?: readonly string[];
  // Saves the state, and says whether it was saved.
  persist?: (state: NotifyState) => Promise<boolean>;
}

// `node` is given where what the install waits for is the pinned Node version.
type NotNow = { install: false; reason: string; alert: boolean; node?: NodeDifference };

// Whether to install now, and if not, why not and whether to say so. Where the
// reason is one that waiting removes (a window, the time left, a retry not yet
// due after a failure already alerted), nothing is sent.
function installDecision(
  state: NotifyState,
  step: Required<Pick<PackageStep, 'root' | 'running' | 'elapsedMs'>> & { npm: InstallOptions['npm'] | null },
  key: string,
  now: Date,
): NotNow | { install: true; npmMs: number; npm: InstallOptions['npm'] } {
  const window = fetchWindowAt(now);
  if (window !== null) return { install: false, reason: `a fetch window is open until ${window.closesAt.toISOString()}`, alert: false };

  let node: ReturnType<typeof checkNodePin> | null;
  try {
    node = checkNodePin(step.root, step.running);
  } catch (err) {
    logger.warn(`Node pin not read for the package install (${errorMessage(err)}).`);
    node = null;
  }
  if (node?.state === 'differs') {
    return { install: false, reason: 'the Node running is not the version merged on GitHub', alert: true, node };
  }
  if (node?.state !== 'match') {
    return { install: false, reason: 'the Node version merged on GitHub could not be read', alert: true };
  }
  if (fsSync.existsSync(path.join(step.root, SET_ASIDE))) {
    return { install: false, reason: 'packages set aside by an earlier install are still there', alert: true };
  }
  const npm = step.npm;
  if (npm === null) return { install: false, reason: 'the installer could not be found', alert: true };

  const startedAt = storedTime(state.lastPackageInstallStartedAt);
  if (state.lastPackageInstallKey === key && startedAt !== null && hoursSince(startedAt.toISOString(), now) < INSTALL_RETRY_HOURS) {
    const next = alertTime(new Date(startedAt.getTime() + INSTALL_RETRY_HOURS * 3_600_000));
    return state.lastPackageInstallOutcome === 'installed'
      ? { install: false, reason: `the same lockfile was installed automatically at ${alertTime(startedAt)}, and is tried again after ${next}`, alert: true }
      : { install: false, reason: `the same lockfile failed to install at ${alertTime(startedAt)}, and is tried again after ${next}`, alert: false };
  }

  const npmMs = Math.min(NPM_MAX_MS, UNIT_TIMEOUT_MS - AFTER_INSTALL_MS - LOAD_CHECK_MS - step.elapsedMs);
  if (npmMs < NPM_MIN_MS) return { install: false, reason: 'too little of this tick is left', alert: false };
  return { install: true, npmMs, npm };
}

// Once a day for the same lockfile, unless the old packages may not be in place:
// that is worse than what was alerted, and is always sent.
function shouldAlertInstallFailure(state: NotifyState, now: Date, restored: boolean | null): boolean {
  return restored !== true
    || state.lastPackageInstallAlertedAt === undefined
    || hoursSince(state.lastPackageInstallAlertedAt, now) >= INSTALL_REALERT_HOURS;
}

function markInstalled(state: NotifyState): void {
  state.lastPackageInstallOutcome = 'installed';
  state.lastPackageInstallAlertedAt = undefined;
  state.lastDependencyDriftFingerprint = undefined;
  state.lastDependencyDriftNotifiedAt = undefined;
  state.lastDependencyDriftFirstSeenAt = undefined;
}

export async function sendPackagesInstalled(problem: PackageProblem, setAsideLeft = false): Promise<void> {
  await ntfy('packages-installed', (context) => packagesInstalledAlert(context, problem, setAsideLeft));
}

export async function sendPackageInstallFailed(problem: PackageProblem, failed: InstallFailed): Promise<void> {
  await ntfy('package-install-failed', (context) => packageInstallFailedAlert(context, problem, failed));
}

async function reportInstallFailure(state: NotifyState, now: Date, problem: PackageProblem, failed: Omit<InstallFailed, 'nextTry'>): Promise<void> {
  state.lastPackageInstallOutcome = 'failed';
  if (!shouldAlertInstallFailure(state, now, failed.restored)) {
    logger.info(`package install failure (${failed.kind}) already alerted within ${INSTALL_REALERT_HOURS} hours.`);
    return;
  }
  const started = storedTime(state.lastPackageInstallStartedAt) ?? now;
  await sendPackageInstallFailed(problem, { ...failed, nextTry: new Date(started.getTime() + INSTALL_RETRY_HOURS * 3_600_000) });
  state.lastPackageInstallAlertedAt = new Date().toISOString();
}

// What a stored problem holds, as far as an alert needs it. Anything else in the
// state file is dropped rather than sent.
function storedProblem(value: unknown): (PackageProblem & { setAsideLeft?: boolean }) | null {
  if (value === null || typeof value !== 'object') return null;
  const { install, packages, counts, setAsideLeft } = value as Record<string, unknown>;
  if (!Array.isArray(install) || !Array.isArray(packages) || typeof counts !== 'string') return null;
  const named = packages.filter((entry): entry is PackageProblem['packages'][number] =>
    entry !== null && typeof entry === 'object' && typeof (entry as Record<string, unknown>).name === 'string'
    && typeof (entry as Record<string, unknown>).kind === 'string');
  return {
    install: install.filter((kind): kind is PackageProblem['install'][number] => kind === 'absent' || kind === 'unfinished' || kind === 'unusable'),
    packages: named,
    counts,
    setAsideLeft: setAsideLeft === true,
  };
}

// The timer's entry point installs when the run cannot load at all, and has no
// way to send anything: the first tick that loads afterwards says what it did.
async function reportRecoveredInstall(state: NotifyState): Promise<void> {
  if (state.lastPackageInstallUnreported === undefined) return;
  const problem = storedProblem(state.lastPackageInstallUnreported);
  state.lastPackageInstallUnreported = undefined;
  if (problem === null) return;
  logger.info('Packages were installed by the timer\'s entry point before this tick: saying so now.');
  await sendPackagesInstalled(problem, problem.setAsideLeft === true);
}

// A tick stopped part way through an install (the unit's timeout, the host
// restarting) saved that it had started and nothing after. Its staging is
// removed: nothing else uses it.
async function reportInterruptedInstall(state: NotifyState, root: string, now: Date, drift: DriftResult | null): Promise<void> {
  if (state.lastPackageInstallStartedAt === undefined || state.lastPackageInstallOutcome !== undefined) return;
  try {
    fsSync.rmSync(path.join(root, STAGING), { recursive: true, force: true });
  } catch (err) {
    logger.warn(`${STAGING} could not be removed: ${errorMessage(err)}`);
  }
  // Stopped after the install worked and before the state was saved: the
  // packages match, and there is nothing to report.
  if (drift !== null && !drift.drifted) {
    logger.info('The last package install finished before its tick was stopped: the packages match package-lock.json.');
    markInstalled(state);
    return;
  }
  logger.warn('The last package install did not finish: the tick running it was stopped part way.');
  // With nothing set aside, node_modules was never replaced. With it, this tick
  // loaded, so what is there loads, and the operator decides between the two.
  const restored = fsSync.existsSync(path.join(root, SET_ASIDE)) ? null : true;
  await reportInstallFailure(state, now, NOTHING_KNOWN, { kind: 'interrupted', restored });
}

// Install the packages merged on GitHub where they are not the ones installed.
// True where an install was tried, whatever came of it: the tick then ends, so
// the next one starts on whatever is installed, and nothing more is loaded by a
// process whose node_modules has been replaced.
export async function handlePackages(state: NotifyState, given: PackageStep = {}): Promise<boolean> {
  const step = {
    root: given.root ?? REPO_ROOT,
    running: given.running ?? process.versions.node,
    npm: given.npm === undefined ? npmInvocation() : given.npm,
    elapsedMs: given.elapsedMs ?? process.uptime() * 1000,
  };
  const persist = given.persist ?? ((current: NotifyState) => saveJsonFile(STATE_FILE, current));
  const now = new Date();

  const drift = detectDependencyDrift(step.root);
  await reportInterruptedInstall(state, step.root, now, drift);
  await reportRecoveredInstall(state);
  if (drift === null) return false;
  if (!drift.drifted) {
    logger.info('Packages match package-lock.json: nothing to install.');
    await handleDrift(state, drift, 'dependencies');
    return false;
  }
  const problem = drift.problem ?? NOTHING_KNOWN;

  const key = installKey(step.root, step.running);
  const decision = installDecision(state, step, key, now);
  if (!decision.install) {
    logger.info(`Packages differ from package-lock.json, and are not installed now: ${decision.reason}.`);
    const { node } = decision;
    if (node !== undefined) {
      // The first time these packages wait for Node, it is said at once: a LOW
      // notice about them earlier in the day does not hold it back. Once only,
      // or a reason that kept changing would send a notice at every change.
      if (state.lastDependencyWaitFingerprint !== drift.fingerprint) state.lastDependencyDriftNotifiedAt = undefined;
      await handleDrift(state, {
        ...drift,
        alertKind: 'packages-waiting',
        alert: (context, seen) => packagesWaitingAlert(context, problem, node, seen),
      }, 'dependencies');
      state.lastDependencyWaitFingerprint = drift.fingerprint;
    } else if (decision.alert) {
      await handleDrift(state, { ...drift, alert: (context, seen) => packagesAlert(context, { ...problem, notInstalled: decision.reason }, seen) }, 'dependencies');
    }
    return false;
  }

  const before = {
    lastPackageInstallKey: state.lastPackageInstallKey,
    lastPackageInstallStartedAt: state.lastPackageInstallStartedAt,
    lastPackageInstallOutcome: state.lastPackageInstallOutcome,
    lastPackageInstallAlertedAt: state.lastPackageInstallAlertedAt,
  };
  if (state.lastPackageInstallKey !== key) state.lastPackageInstallAlertedAt = undefined;
  state.lastPackageInstallKey = key;
  state.lastPackageInstallStartedAt = now.toISOString();
  state.lastPackageInstallOutcome = undefined;
  if (!(await persist(state))) {
    // Put back, so that a save at the end of this tick does not record an
    // install started and never finished, which the next tick would report.
    Object.assign(state, before);
    logger.warn('Packages not installed: the state could not be saved first, so an install cut short could not be told from one never tried.');
    return false;
  }

  logger.info(`Packages differ from package-lock.json: installing (${problem.counts || 'the install is incomplete'}) with ${[decision.npm.command, ...decision.npm.args].join(' ')}. This tick ends after it.`);
  let outcome: InstallOutcome;
  try {
    outcome = installPackages(step.root, {
      npm: decision.npm,
      npmTimeoutMs: given.limits?.npmMs ?? decision.npmMs,
      loadTimeoutMs: given.limits?.loadMs ?? LOAD_CHECK_MS,
      nodeArgs: given.nodeArgs ?? process.execArgv,
      log: (line) => logger.info(line),
    });
  } catch (err) {
    // installPackages catches its own errors; this is the last resort.
    logger.error(`package install stopped part way: ${errorMessage(err)}`);
    await reportInstallFailure(state, now, problem, { kind: 'unexpected', restored: null });
    return true;
  }

  if (outcome.installed) {
    logger.info('Packages installed, and the run\'s code loaded with them.');
    markInstalled(state);
    await sendPackagesInstalled(problem, outcome.setAsideLeft);
    return true;
  }
  await reportInstallFailure(state, now, problem, { kind: outcome.failure, exitCode: outcome.exitCode, restored: outcome.restored });
  return true;
}

// Compare the Node running this with the pin. Returns null when that cannot be
// judged, which leaves any earlier report standing rather than clearing it.
export function detectNodeDrift(
  repoDir: string = REPO_ROOT,
  running: string = process.versions.node,
): DriftResult | null {
  const check = checkNodePin(repoDir, running);
  if (check.state === 'unknown') {
    logger.warn(`Node drift not checked: ${check.reason}`);
    return null;
  }
  if (check.state === 'match') return NO_DRIFT;

  return {
    drifted: true,
    fingerprint: fingerprintOf(`${check.running} ${check.pin}`),
    alert: (context, seen) => nodeAlert(context, check, seen),
  };
}

// The kind of alert each git operation's failure sends. The operation's name is
// also part of the stored fingerprint.
const GIT_ALERTS = {
  'git pull --ff-only': 'git-pull',
  'git pull --rebase --autostash': 'git-rebase',
  'git push': 'git-push',
} as const satisfies Record<string, GitAlertKind>;

// Handle a git operation outcome: if it failed, LOW-notify (rate-limited
// per fingerprint of the failure message) so persistent SSH / network / auth
// issues surface within a tick or two of manifesting. If it succeeded and
// we were previously in a failure state, clear the state - resolution is
// silent (no dedicated "recovered" ntfy for git; that pattern is reserved
// for the main mirror-failure escalation ladder).
export async function handleGitOpOutcome(state: NotifyState, outcome: GitOpResult): Promise<void> {
  if (outcome.success) {
    if (state.lastGitFailureFingerprint) {
      logger.info('git operation recovered; clearing failure state.');
      state.lastGitFailureFingerprint = undefined;
      state.lastGitFailureNotifiedAt = undefined;
      state.lastGitFailureFirstSeenAt = undefined;
      state.lastGitFailureMessage = undefined;
    }
    return;
  }

  const message = outcome.message ?? '(no error message)';
  const fingerprint = fingerprintOf(`${outcome.op}\n${message}`);

  // Same decision shape as drift: notify if new fingerprint OR 24h has
  // passed since the last notify of this same fingerprint.
  const decision = shouldNotifyGitFailure(
    fingerprint,
    state.lastGitFailureFingerprint,
    state.lastGitFailureNotifiedAt,
    new Date(),
  );
  if (!decision.notify) {
    logger.debug(`git failure (${outcome.op}): ${decision.reason}`);
    return;
  }

  if (state.lastGitFailureFingerprint !== fingerprint) state.lastGitFailureFirstSeenAt = new Date().toISOString();
  const seen = storedTime(state.lastGitFailureFirstSeenAt);
  const kind = GIT_ALERTS[outcome.op];
  const rebase = outcome.conflicted ? 'conflicted' : outcome.stoppedPartWay === false ? 'not-started' : 'stopped-part-way';
  await ntfy(kind, (context) => gitAlert(context, kind, summariseGitError(message), seen, rebase));
  state.lastGitFailureFingerprint = fingerprint;
  state.lastGitFailureNotifiedAt = new Date().toISOString();
  state.lastGitFailureMessage = message;
}

// Pure decision helper for git-failure notification rate-limiting.
// Symmetric to shouldNotifyDrift.
export function shouldNotifyGitFailure(
  currentFingerprint: string,
  lastFingerprint: string | undefined,
  lastNotifiedAt: string | undefined,
  now: Date,
): { notify: boolean; reason: string } {
  if (lastFingerprint !== currentFingerprint) {
    return { notify: true, reason: 'new or changed failure' };
  }
  if (!lastNotifiedAt) return { notify: true, reason: 'no prior notify recorded' };
  const hoursAgo = hoursSince(lastNotifiedAt, now);
  if (hoursAgo >= 24) return { notify: true, reason: `${hoursAgo.toFixed(1)}h since last notify` };
  return { notify: false, reason: `same failure, notified ${hoursAgo.toFixed(1)}h ago (< 24h)` };
}

// A stored time that cannot be read is taken as long ago: it would otherwise
// silence its alert for ever.
function hoursSince(stored: string, now: Date): number {
  const hours = (now.getTime() - new Date(stored).getTime()) / 3_600_000;
  return Number.isNaN(hours) ? Number.POSITIVE_INFINITY : hours;
}

// Pure decision helper for drift-notification rate-limiting. Testable
// without any filesystem / systemd knowledge. Given the current drift
// state and the persisted last-notified state, decides whether to
// notify now.
export function shouldNotifyDrift(
  drift: { drifted: boolean; fingerprint: string },
  lastFingerprint: string | undefined,
  lastNotifiedAt: string | undefined,
  now: Date,
): { notify: boolean; reason: string } {
  if (!drift.drifted) return { notify: false, reason: 'no drift' };
  if (lastFingerprint !== drift.fingerprint) {
    return { notify: true, reason: 'new or changed drift state' };
  }
  if (!lastNotifiedAt) return { notify: true, reason: 'no prior notify recorded' };
  const hoursAgo = hoursSince(lastNotifiedAt, now);
  if (hoursAgo >= 24) return { notify: true, reason: `${hoursAgo.toFixed(1)}h since last notify` };
  return { notify: false, reason: `same drift, notified ${hoursAgo.toFixed(1)}h ago (< 24h)` };
}

// Where each kind of drift keeps its state, and the alert it sends.
//
// seenKept: whether the time it was first seen stands while the drift changes,
// and goes only when the drift does. It does for Node: a host behind a pin that
// keeps moving has one fault that lasts, not a new one with each version.
const DRIFT_KINDS = {
  'systemd': {
    fpField: 'lastSystemdDriftFingerprint',
    tsField: 'lastSystemdDriftNotifiedAt',
    seenField: 'lastSystemdDriftFirstSeenAt',
    alert: 'service-files',
    seenKept: false,
  },
  'working-tree': {
    fpField: 'lastWorkingTreeDriftFingerprint',
    tsField: 'lastWorkingTreeDriftNotifiedAt',
    seenField: 'lastWorkingTreeDriftFirstSeenAt',
    alert: 'local-changes',
    seenKept: false,
  },
  'dependencies': {
    fpField: 'lastDependencyDriftFingerprint',
    tsField: 'lastDependencyDriftNotifiedAt',
    seenField: 'lastDependencyDriftFirstSeenAt',
    alert: 'packages',
    seenKept: false,
  },
  'node': {
    fpField: 'lastNodeDriftFingerprint',
    tsField: 'lastNodeDriftNotifiedAt',
    seenField: 'lastNodeDriftFirstSeenAt',
    alert: 'node',
    seenKept: true,
  },
} as const;

// Fire a notification when we hit new drift, or refresh a 24h-stale
// notify for the same drift state. Clear state fields when drift resolves.
export async function handleDrift(
  state: NotifyState,
  drift: DriftResult | null,
  kind: keyof typeof DRIFT_KINDS,
): Promise<void> {
  const { fpField, tsField, seenField, alert, seenKept } = DRIFT_KINDS[kind];

  if (!drift) return;   // check doesn't apply on this host

  if (!drift.drifted) {
    // Resolution: clear state so next drift starts fresh
    if (state[fpField] || state[tsField] || state[seenField]) {
      logger.info(`${kind} drift resolved; clearing state.`);
      state[fpField] = undefined;
      state[tsField] = undefined;
      state[seenField] = undefined;
    }
    return;
  }

  // The same state under an earlier version's name is not a new one.
  if (drift.previousFingerprint !== undefined && state[fpField] === drift.previousFingerprint) {
    state[fpField] = drift.fingerprint;
  }

  const decision = shouldNotifyDrift(drift, state[fpField], state[tsField], new Date());
  if (!decision.notify) {
    logger.debug(`drift (${kind}): ${decision.reason}`);
    return;
  }

  // Reported already with no time kept: it is standing, for nobody knows how long.
  const standing = seenKept && (state[seenField] !== undefined || state[fpField] !== undefined);
  if (state[fpField] !== drift.fingerprint && !standing) state[seenField] = new Date().toISOString();
  const seen = storedTime(state[seenField]);
  await ntfy(drift.alertKind ?? alert, (context) => drift.alert(context, seen));
  state[fpField] = drift.fingerprint;
  state[tsField] = new Date().toISOString();
}

//
// Git operations - commit and push. Soft-fail on push (network flake shouldn't
// invalidate the tick), throws on commit failure (that IS a broken mirror).
//

interface GitResult {
  committed: boolean;
  pushed: boolean;
  pushError?: string;
  // Structured pull-rebase result so the tick can persist failure state
  // rather than only surfacing "still committed but push failed" as a
  // footnote in the update notification body.
  rebaseFailed?: boolean;
  rebaseError?: string;
  // Whether that rebase conflicted and was put back, so that the publication is
  // pushed as committed, and its pull request conflicts.
  conflicted?: boolean;
  // Whether the checkout was not, after the commit, on main with nothing
  // unfinished, so that nothing was pushed.
  stoppedPartWay?: boolean;
  // Whether main was there, and did not hold the entry as committed, so that
  // nothing was pushed.
  entryDiffers?: boolean;
}

// Result of a single git operation. `op` names the operation for
// human-readable notifications; `success` records whether the op did what we
// wanted. On failure, `message` carries the first line of git's stderr (or
// exception message) so downstream code can compose notifications and
// fingerprint the failure state.
interface GitOpResult {
  op: keyof typeof GIT_ALERTS;
  success: boolean;
  message?: string;
  // For a failed rebase: taken to be so where it is not given.
  stoppedPartWay?: boolean;
  conflicted?: boolean;
}

// Run fn; if it throws, invoke onRetry (to log and/or back off) then run it
// once more, propagating a second throw. Absorbs a transient git race - a
// concurrent process moving refs mid-fetch - without masking a persistent
// failure, which fails both attempts and surfaces normally.
export function retryOnce<T>(fn: () => T, onRetry: (err: unknown) => void): T {
  try {
    return fn();
  } catch (err) {
    onRetry(err);
    return fn();
  }
}

// Synchronous sleep for the rare git-retry path. The tick is synchronous
// around its git calls, so we cannot await; Atomics.wait is a dependency-free
// blocking sleep.
function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

const FF_PULL_RETRY_DELAY_MS = 1_000;

// Fast-forward pull at start of tick. Picks up any dev-pushed code changes
// (README, orchestrator logic, docs) so the LXC's copy stays current without
// manual `git pull` intervention. --ff-only means: never touch local commits
// (a data commit awaiting push counts) and never do a merge; only advance
// main if origin has moved and we have nothing local.
//
// Non-fatal by design: an unpushed local commit will cause this to fail
// cleanly, and we simply continue with local state. Returns a structured
// result so the caller can decide whether to notify - "no changes to pull"
// isn't a failure worth notifying about, but SSH auth errors are.
export function tryFastForwardPull(): GitOpResult {
  const attemptPull = (): GitOpResult => {
    // Compare HEAD before and after so we can log "already up to date" vs
    // "fetched N commits" distinctly, without relying on git's stdout text.
    const before = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    execFileSync('git', ['pull', '--ff-only'], { stdio: 'pipe' });
    const after = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    if (before === after) {
      logger.info('git pull --ff-only: already up to date');
    } else {
      logger.info(`git pull --ff-only: advanced ${before.slice(0, 7)} -> ${after.slice(0, 7)}`);
    }
    return { op: 'git pull --ff-only', success: true };
  };

  try {
    // A tick's pull can collide with a concurrent git operation - an operator
    // reconciling by hand, or an overlapping tick - that moves refs/heads/main
    // mid-fetch; git then warns "fetch updated the current branch head" and
    // exits non-zero. That race is transient, so retry once before treating it
    // as a real failure. A genuine failure (real divergence from an unpushed
    // commit, auth) fails both attempts and is still reported.
    return retryOnce(attemptPull, (err) => {
      const message = summariseGitError(execErrorText(err));
      logger.warn(
        `git pull --ff-only failed (${message}); retrying once after a possible concurrent-op race`,
      );
      sleepSync(FF_PULL_RETRY_DELAY_MS);
    });
  } catch (err) {
    const message = summariseGitError(execErrorText(err));
    logger.warn(`git pull --ff-only failed: ${message}`);
    return { op: 'git pull --ff-only', success: false, message };
  }
}

// Publications land on main via pull requests (issue #14): each new archive
// entry is pushed to its own data/* branch, and a scheduled sweep workflow
// opens the PR and enables auto-merge. The fetch host's credential therefore
// only ever needs to push branches - nothing it holds can write to main.
export function dataBranchName(archiveKey: string): string {
  return `data/${archiveKey}`;
}

export function gitCommitAndPush(message: string, archiveKey: string): GitResult {
  const result: GitResult = { committed: false, pushed: false };
  const status = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim();
  if (status.length === 0) return result;

  // A commit made anywhere else would go into whatever a person has under way, or
  // onto no branch. Left as it is, the entry stays as untracked files, which
  // neither finishing nor abandoning that removes; staged, abandoning it would.
  if (!isOnMainAtRest()) {
    logger.warn('the checkout is not on main, or something there is unfinished; the publication is left uncommitted.');
    return result;
  }

  // Stage explicitly: new archive entries and the latest-* pointer set, plus
  // the sidecar download-info metadata that scrape produces. We deliberately
  // do NOT `git add -A` to avoid accidentally committing anything else that
  // might have landed in the working tree.
  const F = FILES;
  const paths = [
    DIRS.archive,
    F.originalRawCsvFile, // legacy staging path, still tracked for continuity
    F.latestRawCsv,
    F.latestRawSortedCsv,
    F.latestJson,
    F.latestRawSortedJson,
    F.latestMeta,
    F.downloadMetadataFile,
  ];
  execFileSync('git', ['add', ...paths], { stdio: 'pipe' });

  const author = process.env.GIT_AUTHOR_NAME;
  const email = process.env.GIT_AUTHOR_EMAIL;
  const commitEnv: NodeJS.ProcessEnv = { ...process.env };
  if (author) commitEnv.GIT_AUTHOR_NAME = commitEnv.GIT_COMMITTER_NAME = author;
  if (email) commitEnv.GIT_AUTHOR_EMAIL = commitEnv.GIT_COMMITTER_EMAIL = email;

  execFileSync('git', ['commit', '-m', message], { stdio: 'pipe', env: commitEnv });

  result.committed = true;
  const commit = mainCommit();
  const entry = entryOnMain(archiveKey);

  if (process.env.SKIP_PUSH === 'true') {
    logger.info('Push skipped (SKIP_PUSH=true set).');
    return result;
  }

  // Rebase our just-created data commit onto origin/main before pushing, so
  // the data branch is based on the freshest main. Handles the "dev pushed a
  // code commit between our last tick and now" race, and drops any of our
  // older local data commits that have since been merged. Since data commits
  // only touch archive/latest-* and dev commits typically touch
  // src/README/docs, conflicts are essentially never expected.
  // --autostash guards against transient dirty state (there shouldn't be any
  // at this point since we just committed, but cheap defence).
  try {
    execFileSync('git', ['pull', '--rebase', '--autostash'], { stdio: 'pipe' });
    logger.debug('git pull --rebase --autostash succeeded before push');
  } catch (err) {
    const errMsg = summariseGitError(execErrorText(err));
    logger.warn(`git pull --rebase failed (${errMsg}).`);
    result.rebaseFailed = true;
    result.rebaseError = errMsg;
    result.stoppedPartWay = false;
    // Where the rebase conflicted, HEAD is left on one of main's own commits, and
    // a push of HEAD succeeds without the publication. Put back, main is the
    // publication as committed: pushed like that, its pull request conflicts,
    // and the data is on GitHub, not only here. Where the pull failed and left
    // nothing part way, as a network failure does, the push may still succeed.
    if (!isOnMainAtRest()) result.conflicted = abortOwnRebase(commit);
  }

  // Whatever happened above, main is pushed by name, and only where it holds
  // the entry as committed. That is not to say main holds nothing else: an
  // operator's commit not yet on GitHub goes with it, as it always has.
  const pushing = mainCommit();
  if (!isOnMainAtRest() || pushing === null) {
    logger.warn('the checkout is not on main, or something there is unfinished; nothing is pushed.');
    result.stoppedPartWay = true;
    result.conflicted = false;
    return result;
  }
  if (entry === null || entryOnMain(archiveKey) !== entry) {
    logger.warn('main does not hold the publication as it was committed; nothing is pushed.');
    result.entryDiffers = true;
    result.conflicted = false;
    return result;
  }

  // Push to a data/* branch, never to main, and never with force: a branch that
  // holds something else is left to hold it. The commit stays on the local
  // main too, which keeps the next tick idempotent (the archive entry is
  // present, so process won't re-create it). Once the PR merges with a merge
  // commit, our local commit is one of the merge's parents, so the tick-start
  // `git pull --ff-only` converges without any divergence handling.
  const branch = dataBranchName(archiveKey);
  try {
    execFileSync('git', ['push', 'origin', `${MAIN_REF}:refs/heads/${branch}`], { stdio: 'pipe' });
    result.pushed = true;
    return result;
  } catch (err) {
    const errMsg = execErrorText(err);
    if (isPushed(branch, pushing)) {
      logger.warn(`git push failed (${summariseGitError(errMsg)}), but the branch holds the publication.`);
      result.pushed = true;
      return result;
    }
    logger.warn(`git push failed: ${errMsg}`);
    result.pushError = errMsg;
    return result;
  }
}

//
// Held publications - a reminder that repeats until the data reaches main.
//
// The 22 September 2026 publication was fetched, pushed, and announced on the
// day, then sat in an unmerged pull request until 24 November: the landing
// notification fires once, and nothing after it said the data was still not
// live. This is the backstop for that. It asks one question - has every commit
// this host made reached origin's main? - which the host can answer from git
// alone, with no GitHub API access and whatever the reason for the hold.
//

// Hours a publication may wait before the first reminder, the wait at which
// reminders become HIGH, and the gap between reminders. Strict on purpose:
// loosen them on evidence that reminders arrive for pull requests that were
// about to merge anyway.
const HELD_FIRST_REMINDER_HOURS = 24;
const HELD_HIGH_PRIORITY_HOURS = 72;
const HELD_REMINDER_INTERVAL_HOURS = 24;

interface NothingHeld {
  count: 0;
}

interface SomethingHeld {
  count: number;
  oldestSubject: string;
  oldestAuthoredAt: Date;
}

export type HeldPublications = NothingHeld | SomethingHeld;

function isSomethingHeld(held: HeldPublications): held is SomethingHeld {
  return held.count > 0;
}

// Commits on the local branch that its upstream does not have. The age comes
// from the AUTHOR date: the pre-push rebase rewrites the committer date every
// time main moves, and the author date is when the publication was fetched.
// Returns null where the question cannot be asked (no git checkout, or no
// upstream configured).
export function detectHeldPublications(): HeldPublications | null {
  let log: string;
  try {
    log = execFileSync('git', ['log', '--format=%aI%x09%s', '@{upstream}..HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
  if (log.length === 0) return { count: 0 };

  const commits = log.split('\n').map((line) => {
    const tab = line.indexOf('\t');
    return { authoredAt: new Date(line.slice(0, tab)), subject: line.slice(tab + 1) };
  });
  const oldest = commits.reduce((a, b) => (b.authoredAt.getTime() < a.authoredAt.getTime() ? b : a));
  return { count: commits.length, oldestSubject: oldest.subject, oldestAuthoredAt: oldest.authoredAt };
}

type HeldReminderDecision =
  | { notify: false; reason: string }
  | { notify: true; priority: AlertPriority; reason: string };

export function decideHeldReminder(
  held: HeldPublications | null,
  lastRemindedAt: string | undefined,
  now: Date,
): HeldReminderDecision {
  if (held === null) return { notify: false, reason: 'held-publication check does not apply here' };
  if (!isSomethingHeld(held)) return { notify: false, reason: 'nothing held' };

  const heldHours = (now.getTime() - held.oldestAuthoredAt.getTime()) / 3_600_000;
  if (heldHours < HELD_FIRST_REMINDER_HOURS) {
    return { notify: false, reason: `held ${heldHours.toFixed(1)}h (< ${HELD_FIRST_REMINDER_HOURS}h)` };
  }

  // An unreadable stored time gives NaN, which fails the comparison and so
  // reminds: silence is the failure this exists to prevent.
  const sinceLastHours = lastRemindedAt === undefined
    ? Number.NaN
    : (now.getTime() - new Date(lastRemindedAt).getTime()) / 3_600_000;
  if (sinceLastHours < HELD_REMINDER_INTERVAL_HOURS) {
    return { notify: false, reason: `reminded ${sinceLastHours.toFixed(1)}h ago (< ${HELD_REMINDER_INTERVAL_HOURS}h)` };
  }

  return {
    notify: true,
    priority: heldHours >= HELD_HIGH_PRIORITY_HOURS ? 'high' : 'default',
    reason: `held ${heldHours.toFixed(1)}h`,
  };
}

export async function handleHeldPublications(state: NotifyState, held: HeldPublications | null, now: Date): Promise<void> {
  if (held !== null && !isSomethingHeld(held) && state.lastHeldPublicationRemindedAt) {
    logger.info('held publication reached main; clearing reminder state.');
    state.lastHeldPublicationRemindedAt = undefined;
  }

  const decision = decideHeldReminder(held, state.lastHeldPublicationRemindedAt, now);
  if (!decision.notify || held === null || !isSomethingHeld(held)) {
    logger.debug(`held publications: ${decision.reason}`);
    return;
  }

  const { priority } = decision;
  await ntfy('held', (context) => heldAlert({ ...context, now }, held, HELD_REMINDER_INTERVAL_HOURS, priority), priority);
  state.lastHeldPublicationRemindedAt = now.toISOString();
}

//
// Failure handling and escalation
//

export async function handleFailure(state: NotifyState, err: Error): Promise<void> {
  state.consecutiveFailures += 1;
  state.lastErrorMessage = errorMessage(err);
  if (isGitFailure(state.lastErrorMessage)) state.gitFailedInStreak = true;
  const failures = state.consecutiveFailures;
  const kind = failureKind(failures);

  // Beyond the escalation ladder, a persistent failure reminds at most once/24h.
  if (kind === 'run-still-failing' && state.lastErrorNotifiedAt && hoursSince(state.lastErrorNotifiedAt, new Date()) < 24) return;

  const lastSuccess = storedTime(state.lastSuccessAt);
  await ntfy(kind, (context) => runFailedAlert(context, { failures, reason: failureReason(err), lastSuccess }));
  state.lastErrorNotifiedAt = new Date().toISOString();
}

// A command the run itself started: they are all git's.
function isGitFailure(message: unknown): boolean {
  return typeof message === 'string' && /\bCommand failed: git\b|\bspawnSync git\b/.test(message);
}

// What a failed command printed is its reason. Its message is the command.
function failureReason(err: Error): string {
  const text = execErrorText(err);
  return text === err.message ? text : summariseGitError(text);
}

export async function handleSuccess(
  state: NotifyState,
  result: ProcessResult,
  git: GitResult,
  countUncommitted: () => ArchiveChanges | null = uncommittedArchiveFiles,
): Promise<void> {
  const failures = state.consecutiveFailures;
  const lastSuccess = storedTime(state.lastSuccessAt);
  // The last error as well, for a streak that an earlier version began.
  const gitFailed = state.gitFailedInStreak === true || isGitFailure(state.lastErrorMessage)
    || git.stoppedPartWay === true || (result.wasNewArchiveEntry && !git.pushed);
  state.consecutiveFailures = 0;
  state.gitFailedInStreak = undefined;
  state.lastSuccessAt = new Date().toISOString();

  if (failures > 0) {
    // A rebase that stopped part way leaves the publication's files staged, though
    // they are committed: that is git's failure to report, not theirs.
    const uncommitted = git.stoppedPartWay ? { added: 0, changed: 0 } : countUncommitted();
    await ntfy('recovered', (context) => recoveredAlert(context, { failures, lastSuccess }, { uncommitted, gitFailed }));
  }

  if (result.wasNewArchiveEntry) {
    const d = result.diffSummary;
    const columns = d === undefined ? undefined : columnChange(d);
    const data: NewData = {
      archiveKey: result.archiveKey,
      ofcomDate: result.ofcomReportedUpdate,
      records: result.recordCount,
      changes: d?.previousArchiveKey === undefined ? undefined : {
        since: d.previousArchiveKey,
        added: d.added ?? 0,
        removed: d.removed ?? 0,
        changed: d.fieldChanged ?? 0,
        examplesAdded: d.sampleAdded ?? [],
        ...(columns === undefined ? {} : { columns }),
      },
      ...(result.callsignColumnIdentifiedBy === 'values' ? { callsignColumnFoundByValues: true } : {}),
    };
    const stuck = git.stoppedPartWay ? 'stopped-part-way'
      : git.entryDiffers ? 'not-as-committed'
        : git.pushed ? null : git.committed ? 'not-sent' : 'not-committed';
    if (stuck === null) await ntfy('new-data', (context) => newDataAlert(context, data, git.conflicted === true));
    else await ntfy('stuck-data', (context) => stuckDataAlert(context, data, stuck));
  }
}

export async function handleSilentChange(state: NotifyState, version: string | undefined): Promise<void> {
  await ntfy('changed-silently', (context) => changedSilentlyAlert(context, version));
  state.lastKnownVVerifiedAt = new Date().toISOString();
}

//
// A publication kept and not processed
//
// Intake refuses a publication its rules do not fit, and keeps its bytes on the
// host (kept-publication.ts). What follows here is the run's part: the bytes go
// to GitHub, a person is told once, and the window is done. As first built the
// refusal was a failure of the run, so the window was never marked as run and
// every tick of every window downloaded the 13 MB file and failed again: seven
// times a window, 28 a day, climbing the failure alerts, with the only copy of
// the refused bytes in a staging file that the next download overwrites.
//

// Where the rules that decide whether a publication can be processed live. A
// kept publication is judged again when any of this differs from what judged it.
// The second is the list of bytes that can be read, which is shared with the
// disclosed files and so is not in the source's own folder.
const PROCESSING_RULES_PATHS = ['src/sources/ofcom-amateur', 'src/shared/source-text.ts'];
const KEPT_REMINDER_HOURS = 24;
// For each exchange with GitHub when a kept publication is sent: asking
// whether the branch exists, and the push of two files (one of some 13 MB).
// The service stops a run at UNIT_TIMEOUT_MS, and by then the run has fetched
// Ofcom's page, downloaded the file, and parsed it. Both of these at their
// limit, and the look afterwards for whether a failed push arrived all the
// same, take 105 seconds of it.
const KEPT_SEND_TIMEOUT_MS = 45_000;

export function keptBranchName(sha256: string): string {
  return dataBranchName(`kept-${keptName(sha256)}`);
}

// Sends the kept copy to GitHub on a branch of its own, and says whether
// GitHub has that branch.
//
// The commit is built beside the checkout and not in it: on top of main as
// GitHub has it, from the two kept files alone, through an index of its own.
// The host's main does not move. A commit on the host's main would never
// merge by itself, and until a person merged it the tick's fast-forward pull
// would fail as soon as GitHub's main moved - so the host could not receive
// the very rules the publication waits for - and every later publication's
// branch would carry the kept file with it.
//
// The bytes are stored without git's line-ending conversion, so the branch
// holds the download exactly. Never forced: a branch of that name that already
// exists is left as it is, and is taken to hold the publication, since its
// name is the publication's own hash.
//
// "Main as GitHub has it" is the host's record of it, which the pull at the
// start of the tick has just refreshed. Where the host has no such record the
// publication is not sent: built on the host's own main, the branch would
// publish whatever the host had committed and never sent.
//
// Each of the two exchanges with GitHub is given `remoteTimeoutMs`, and one
// that runs out is a send that failed: the copy stays on the host, the alert
// says so, and a later run tries again. Unbounded, a push that stalled held
// the run until the service stopped it (KEPT_SEND_TIMEOUT_MS), before any
// alert was sent or any state saved.
export function sendKeptPublication(kept: PublicationKept, remoteTimeoutMs: number = KEPT_SEND_TIMEOUT_MS): boolean {
  const branch = keptBranchName(kept.record.sha256);
  const scratch = fsSync.mkdtempSync(path.join(os.tmpdir(), 'kept-publication-'));
  try {
    if (readGitWithin(remoteTimeoutMs, 'ls-remote', 'origin', `refs/heads/${branch}`).trim() !== '') return true;
    const run = (env: NodeJS.ProcessEnv, ...args: string[]): string =>
      execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env, timeout: remoteTimeoutMs }).trim();
    const env: NodeJS.ProcessEnv = { ...process.env, GIT_INDEX_FILE: path.join(scratch, 'index') };
    const author = process.env.GIT_AUTHOR_NAME;
    const email = process.env.GIT_AUTHOR_EMAIL;
    if (author) env.GIT_AUTHOR_NAME = env.GIT_COMMITTER_NAME = author;
    if (email) env.GIT_AUTHOR_EMAIL = env.GIT_COMMITTER_EMAIL = email;

    const base = readGit('rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main^{commit}').trim();
    run(env, 'read-tree', base);
    for (const name of [KEPT_RAW_NAME, KEPT_RECORD_NAME]) {
      const blob = run(env, 'hash-object', '-w', '--no-filters', '--', path.join(kept.directory, name));
      run(env, 'update-index', '--add', '--cacheinfo', `100644,${blob},${KEPT_BRANCH_DIR}/${keptName(kept.record.sha256)}/${name}`);
    }
    const tree = run(env, 'write-tree');
    const message = `Keep a publication that was not processed (sha256 ${kept.record.sha256})\n\n${kept.record.detail}`;
    const commit = run(env, 'commit-tree', tree, '-p', base, '-m', message);
    try {
      run(env, 'push', 'origin', `${commit}:refs/heads/${branch}`);
      return true;
    } catch (err) {
      if (isPushed(branch, commit)) return true;
      throw err;
    }
  } catch (err) {
    logger.warn(`the kept publication could not be sent (${summariseGitError(execErrorText(err))}); it is on the host, and is tried again.`);
    return false;
  } finally {
    fsSync.rmSync(scratch, { recursive: true, force: true });
  }
}

// Puts the staged download and its sidecar back as committed: the last
// publication that was processed. Both are tracked, so a refused download
// left in place would be reported on every tick as an unexpected local
// change, and would be re-read by the next run as if it were new.
function restoreStagedDownload(): void {
  try {
    execFileSync('git', ['checkout', '--', FILES.originalRawCsvFile, FILES.downloadMetadataFile], { stdio: 'pipe' });
  } catch (err) {
    logger.warn(`the staged download could not be put back as committed (${summariseGitError(execErrorText(err))}).`);
  }
}

function headCommit(): string | null {
  try {
    return readGit('rev-parse', '--verify', '--quiet', 'HEAD').trim();
  } catch {
    return null;
  }
}

// Whether the processing rules differ from those at `commit`. Not known is
// "no": a download on every run is what this exists to prevent.
function processingRulesChangedSince(commit: string | null): boolean {
  if (commit === null) return false;
  try {
    execFileSync('git', ['--no-optional-locks', 'diff', '--quiet', commit, 'HEAD', '--', ...PROCESSING_RULES_PATHS], { stdio: 'ignore', timeout: GIT_READ_TIMEOUT_MS });
    return false;
  } catch (err) {
    return err !== null && typeof err === 'object' && 'status' in err && err.status === 1;
  }
}

// Records a refusal and says it, once for the same bytes: refused again (under
// a new version number, or by new rules that still do not fit), they are
// recognised by their hash and nothing more is said.
export async function handleKeptPublication(
  state: NotifyState,
  kept: PublicationKept,
  send: (kept: PublicationKept) => boolean = sendKeptPublication,
): Promise<void> {
  const { sha256, reason } = kept.record;
  const known = state.keptPublication?.sha256 === sha256 ? state.keptPublication : undefined;
  const sent = known?.sent === true || send(kept);
  state.keptPublication = {
    sha256,
    reason,
    keptAt: known?.keptAt ?? kept.record.keptAt,
    directory: kept.directory,
    sent,
    judgedByCommit: headCommit(),
    ...(known?.remindedAt === undefined ? {} : { remindedAt: known.remindedAt }),
  };
  if (known !== undefined) {
    logger.info('the publication refused is the one already kept; nothing more is said.');
    return;
  }
  const keptAt = storedTime(kept.record.keptAt);
  await ntfy('publication-kept', (context) => publicationKeptAlert(context, { reason, sent, keptAt, repeating: false }));
}

// While a kept publication is outstanding, at the start of each run: sends it
// if it has not been sent, and reminds once a day.
async function attendToKeptPublication(state: NotifyState, now: Date): Promise<void> {
  const kept = state.keptPublication;
  if (kept === undefined) return;
  if (!kept.sent) {
    const record = await loadJsonFile<KeptPublicationRecord>(path.join(kept.directory, KEPT_RECORD_NAME));
    if (record === null) logger.warn('the kept publication has no record on the host; it cannot be sent.');
    else kept.sent = sendKeptPublication(new PublicationKept(record, kept.directory));
  }
  if (hoursSince(kept.remindedAt ?? kept.keptAt, now) < KEPT_REMINDER_HOURS) return;
  kept.remindedAt = now.toISOString();
  const { reason, sent } = kept;
  const keptAt = storedTime(kept.keptAt);
  await ntfy('publication-kept', (context) => publicationKeptAlert({ ...context, now }, { reason, sent, keptAt, repeating: true }), 'default');
}

//
// The tick itself
//

export async function runTick(state: NotifyState, windowId: string): Promise<void> {
  await attendToKeptPublication(state, new Date());

  // A kept publication is not downloaded again while its version number stands,
  // which is what the version state below does for any publication. It is
  // downloaded and judged once more when the processing rules have changed
  // since it was judged: the version state is withheld from that one scrape.
  // The weekly re-download under a standing version number is told when the
  // file it remembers is the kept one (decideVerifiedDownload in scrape.ts).
  const judgeAgain = state.keptPublication !== undefined && processingRulesChangedSince(state.keptPublication.judgedByCommit);
  if (judgeAgain) logger.info('the processing rules have changed since a publication was kept; it is downloaded and judged again.');
  const scrape = await runScrape(judgeAgain ? {} : {
    lastKnownV: state.lastKnownV,
    lastKnownVContentHash: state.lastKnownVContentHash,
    lastKnownVVerifiedAt: state.lastKnownVVerifiedAt,
    lastKnownVWasRefused: state.keptPublication !== undefined && state.keptPublication.sha256 === state.lastKnownVContentHash,
  });
  logger.info(`Scrape action: ${scrape.action}`);

  // Anomaly: Ofcom republished under an unchanged ?v=. The staging file was
  // NOT overwritten, so process would just re-observe the previous good CSV.
  // Notify HIGH and record verifiedAt = now (so we don't burn a full download
  // re-verifying at the next tick), then bail out of the tick without
  // touching git or invoking process.
  if (scrape.action === 'anomaly-detected') {
    await handleSilentChange(state, scrape.currentV);
    state.lastRunWindowId = windowId;
    return;
  }

  let result: ProcessResult;
  try {
    result = await runProcess();
  } catch (err) {
    if (!(err instanceof PublicationKept)) throw err;
    // An outcome of the run, not a failure of it: the window is done, the
    // version is recorded so that the file is not downloaded again, and the
    // failure count is left alone.
    restoreStagedDownload();
    await handleKeptPublication(state, err);
    updateVersionState(state, scrape);
    state.lastRunWindowId = windowId;
    return;
  }

  if (state.keptPublication !== undefined) {
    if (result.wasNewArchiveEntry) {
      logger.info('a publication was processed; the one kept before it is no longer outstanding.');
      state.keptPublication = undefined;
    } else {
      // The scrape rewrote the sidecar for the version that was refused.
      restoreStagedDownload();
    }
  }

  let git: GitResult = { committed: false, pushed: false };
  if (result.wasNewArchiveEntry) {
    const commitMessage = buildCommitMessage(result);
    git = gitCommitAndPush(commitMessage, result.archiveKey);
    logger.info(`git commit=${git.committed} push=${git.pushed} branch=${dataBranchName(result.archiveKey)}`);

    // Feed the git-op outcomes into the same failure-notification path as
    // the tick-start fast-forward pull. Order matters: report rebase before
    // push, because a rebase failure typically causes the subsequent push
    // failure, and we want the ROOT-CAUSE notification to be the sticky one.
    if (git.rebaseFailed) {
      await handleGitOpOutcome(state, {
        op: 'git pull --rebase --autostash',
        success: false,
        message: git.rebaseError,
        stoppedPartWay: git.stoppedPartWay,
        conflicted: git.conflicted,
      });
    }
    // A push the runner chose not to make did not fail, and has no message: the
    // rebase above, or the stuck publication, says why.
    if (!git.pushed && git.committed && !git.stoppedPartWay && !git.entryDiffers) {
      await handleGitOpOutcome(state, {
        op: 'git push',
        success: false,
        message: git.pushError,
      });
    } else if (git.pushed) {
      // Successful push clears any lingering push-failure state
      await handleGitOpOutcome(state, { op: 'git push', success: true });
    }
  } else {
    logger.info('No new archive entry - skipping git commit/push.');
  }

  await handleSuccess(state, result, git);
  updateVersionState(state, scrape);
  state.lastRunWindowId = windowId;
}

// Fold the scrape outcome back into the persisted state so the next tick can
// take the fast-path when appropriate. Only fresh downloads bump lastKnownV
// and its hash; verification-passes only bump the verifiedAt timestamp.
function updateVersionState(state: NotifyState, scrape: ScrapeResult): void {
  const now = new Date().toISOString();
  if (scrape.action === 'downloaded' && scrape.currentV && scrape.contentHash) {
    state.lastKnownV = scrape.currentV;
    state.lastKnownVContentHash = scrape.contentHash;
    state.lastKnownVVerifiedAt = now;
  } else if (scrape.action === 'verified-unchanged') {
    state.lastKnownVVerifiedAt = now;
  }
  // 'fast-path-skipped' and 'anomaly-detected' leave lastKnownV state alone
  // (fast-path had no reason to update it; anomaly is handled above and does
  // its own timestamp bump so we don't loop on re-verifying).
}

// How a publication's columns differ from the previous one's, as counts, or
// undefined where they do not differ or are not known. The names stay in the
// entry's meta.json: they are the publisher's text, and neither a phone alert
// nor a commit message needs to carry it.
function columnChange(d: DiffSummary): { gained: number; lost: number; recordsDifferingOnlyInThat: number } | undefined {
  const gained = d.columnsAdded?.length ?? 0;
  const lost = d.columnsRemoved?.length ?? 0;
  if (gained === 0 && lost === 0) return undefined;
  return { gained, lost, recordsDifferingOnlyInThat: d.columnSetChangedOnly ?? 0 };
}

export function buildCommitMessage(result: ProcessResult): string {
  const dated = result.ofcomReportedUpdate === undefined
    ? `filed under ${result.archiveKey}; no date could be read from Ofcom's page`
    : `Ofcom updated: ${result.ofcomReportedUpdate}`;
  const parts = [`Update amateur callsigns CSV (${dated})`];
  const d = result.diffSummary;
  const columns = d === undefined ? undefined : columnChange(d);
  if (d && d.previousArchiveKey && (d.added || d.removed || d.fieldChanged || columns !== undefined)) {
    parts.push('');
    parts.push(
      `vs archive/${d.previousArchiveKey}/: ${d.added ?? 0} added, ${d.removed ?? 0} removed, ${d.fieldChanged ?? 0} field-changed` +
      (columns === undefined ? '' : `, ${columns.recordsDifferingOnlyInThat} changed only by the column set (${columns.gained} added, ${columns.lost} removed)`),
    );
  }
  return parts.join('\n');
}

//
// Entry point
//

async function main(): Promise<void> {
  const state = await loadState();
  const now = new Date();
  state.lastTickTimeZone = localTimeZone();

  // Fast-forward pull on EVERY tick (including skips) - not only when work
  // is being done. Otherwise dev-pushed code changes only reach the LXC
  // when a scheduled window happens to fall after the push, which could be
  // hours or (over a weekend) days. Cheap; safe (--ff-only touches no
  // local commits).
  const pullOutcome = tryFastForwardPull();
  await handleGitOpOutcome(state, pullOutcome);

  // After the pull, because this throws where London's time cannot be read: a
  // tick that ended here without pulling could never receive the fix.
  const decision = shouldRunNow(state, now, FETCH_POLICIES[OFCOM_AMATEUR_SOURCE_KEY]);

  // Drift checks run on EVERY tick (including skips) because they're the
  // signal that "the host is running a version of the systemd config that
  // doesn't match what's in the repo any more". Cheap - a couple of file
  // hashes and one `git status`. Rate-limited internally per drift state
  // so this doesn't spam. Runs AFTER the fast-forward pull so we're
  // comparing the freshly-pulled repo state against the deployed state.
  try {
    await handleDrift(state, detectSystemdDrift(), 'systemd');
    await handleDrift(state, detectWorkingTreeDrift(), 'working-tree');
  } catch (err) {
    logger.warn(`drift check failed (${errorMessage(err)}); continuing.`);
  }

  // In its own try, so that neither it nor the checks above can cost the other.
  // After the pull for the same reason they are: this is the tick that brings a
  // changed lockfile. A tick that tries an install ends with it.
  try {
    if (await handlePackages(state)) {
      await healthchecksPing();
      await saveState(state);
      return;
    }
  } catch (err) {
    logger.warn(`dependency drift check failed (${errorMessage(err)}); continuing.`);
  }

  // In its own try and after the pull, as the dependency check is.
  try {
    await handleDrift(state, detectNodeDrift(), 'node');
  } catch (err) {
    logger.warn(`Node drift check failed (${errorMessage(err)}); continuing.`);
  }

  // Every tick, and after the pull, so the comparison is with origin's main
  // as just fetched. A publication made later in this same tick is far below
  // the first-reminder threshold, so checking before the fetch loses nothing.
  try {
    await handleHeldPublications(state, detectHeldPublications(), now);
  } catch (err) {
    logger.warn(`held-publication check failed (${errorMessage(err)}); continuing.`);
  }

  if (decision.action === 'skip') {
    logger.debug(`Not running this tick: ${decision.reason}`);
    // Even on a skipped tick we heartbeat healthchecks. That way healthchecks
    // treats "the LXC is up and running the timer, just not scheduled to
    // fetch right now" as alive. If we ONLY pinged on real work ticks,
    // healthchecks would think the mirror was dead outside the daily slots.
    await healthchecksPing();
    await saveState(state);
    return;
  }

  logger.info(`Running this tick: ${decision.reason}`);

  try {
    await runTick(state, decision.windowId!);
    // Healthy tick: heartbeat. Note we deliberately do NOT ping on a failure -
    // absence of pings is a signal healthchecks can use for its own alert.
    await healthchecksPing();
  } catch (err) {
    await handleFailure(state, err instanceof Error ? err : new Error(String(err)));
    // NOTE: do not re-throw; the tick has done its job (notify on failure).
    // Exit code 0 keeps systemd's `Result=success` clean; the state file is
    // the authoritative record of what happened.
  } finally {
    await saveState(state);
  }
}

// One tick, as the timer's entry point (scheduled-tick.ts) starts it once this
// module has loaded.
export function runScheduledTick(): void {
  process.on('unhandledRejection', (reason: unknown) => {
    logger.error('Unhandled Rejection at:', reason);
    process.exit(1);
  });

  main().catch((err: Error) => {
    logger.error(`Scheduled-run failed at top level: ${errorMessage(err)}`, err);
    process.exit(1);
  });
}

if (import.meta.main) runScheduledTick();
