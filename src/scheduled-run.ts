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
 *  - "Ofcom-touching" cadence is SCHEDULED_HHMM, give or take WINDOW_MIN (both
 *    in shared/fetch-schedule.ts, with their rationale). The systemd timer
 *    fires every 5 min; the shouldRunNow gate decides whether a given tick
 *    actually does anything.
 *  - Failure escalation: LOW on the first consecutive failure, DEFAULT on
 *    the second, HIGH on the third and beyond. Ongoing failures are
 *    re-notified at most once per 24h to avoid nagging.
 *  - On recovery from any failure streak, a HIGH ntfy is sent so you know
 *    it fixed itself.
 */

import * as fsSync from 'fs';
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
  type ProcessResult,
  type ScrapeResult,
  errorMessage,
} from './shared/utils.ts';
import { DIRS } from './shared/constants.ts';
import { cleanText } from './shared/clean-text.ts';
import { fetchWindowAt, WINDOW_MIN } from './shared/fetch-schedule.ts';
import { localTimeZone, STATE_FILE, WHAT_TO_DO } from './shared/host-deployment.ts';
import { checkInstalledPackages } from './shared/installed-packages.ts';
import { NODE_PIN_FILE, checkNodePin } from './shared/node-pin.ts';
import { FILES } from './sources/ofcom-amateur/constants.ts';

//
// State
//

export interface NotifyState {
  consecutiveFailures: number;
  lastErrorMessage?: string;
  lastErrorNotifiedAt?: string;
  lastSuccessAt?: string;
  // Which scheduled window did we most recently execute for? Format is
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
  // same state within 24h. Both fields clear when drift resolves.
  lastSystemdDriftNotifiedAt?: string;
  lastSystemdDriftFingerprint?: string;
  lastWorkingTreeDriftNotifiedAt?: string;
  lastWorkingTreeDriftFingerprint?: string;
  lastDependencyDriftNotifiedAt?: string;
  lastDependencyDriftFingerprint?: string;
  lastNodeDriftNotifiedAt?: string;
  lastNodeDriftFingerprint?: string;

  // Persistent git-operation failure notifications: same shape as drift
  // (fingerprint + timestamp), clears on next successful git op. Fires only
  // when a git op we EXPECTED to succeed actually failed - transient noise
  // is suppressed by the fingerprint / 24h rate limit.
  lastGitFailureNotifiedAt?: string;
  lastGitFailureFingerprint?: string;
  lastGitFailureMessage?: string;

  // When the held-publication reminder last fired. Cleared once nothing is
  // held, so the next publication's first reminder is not delayed by this one.
  lastHeldPublicationRemindedAt?: string;
}

async function loadState(): Promise<NotifyState> {
  const state = await loadJsonFile<NotifyState>(STATE_FILE);
  return state ?? { consecutiveFailures: 0 };
}

async function saveState(state: NotifyState): Promise<void> {
  await saveJsonFile(STATE_FILE, state);
}

//
// shouldRunNow - the whole schedule policy in one pure function. The slots
// (SCHEDULED_HHMM) and the window width are in shared/fetch-schedule.ts.
//

interface RunDecision {
  action: 'run' | 'skip';
  reason: string;
  windowId?: string;
}

export function shouldRunNow(state: NotifyState, now: Date): RunDecision {
  const window = fetchWindowAt(now);
  if (window === null) return { action: 'skip', reason: 'not within any scheduled window' };

  const { windowId } = window;
  if (state.lastRunWindowId === windowId) {
    return { action: 'skip', reason: `already ran in window ${windowId}` };
  }
  return { action: 'run', reason: `within ${WINDOW_MIN}min of window ${windowId}`, windowId };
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

// Deployment layout on the LXC: the runner is checked out here and runs as this
// service user. `su - <user>` starts a LOGIN shell, which resets the working
// directory to the user's home - so any `cd` an operator needs MUST live inside
// `-c`, never before `su` (there it applies to the calling shell and is
// discarded, leaving git to run in the wrong directory). lxcServiceCommand
// builds a copy-pasteable command that respects this.
const LXC_REPO_DIR = '/opt/amateur-callsigns-file-watch';
const LXC_SERVICE_USER = 'callsign-data-mirror';

export function lxcServiceCommand(inner: string): string {
  return `su -s /bin/bash - ${LXC_SERVICE_USER} -c 'cd ${LXC_REPO_DIR} && ${inner}'`;
}

// Surface the actionable line of a git failure. Git emits warnings (e.g.
// "warning: fetch updated the current branch head" when a concurrent process
// moves the ref mid-fetch) BEFORE the fatal/error line, so the first stderr
// line is often a benign warning that masks the real cause. Prefer the first
// fatal:/error: line; fall back to the last non-empty line.
export function summariseGitError(stderr: string): string {
  const lines = stderr.split('\n').map((line) => line.trim()).filter(Boolean);
  const fatal = lines.find((line) => /^(fatal|error):/i.test(line));
  return fatal ?? lines[lines.length - 1] ?? '(no error message)';
}

//
// Notifications - ntfy client, soft-fail
//

type NtfyPriority = 'low' | 'default' | 'high';

// ntfy.sh's priority header takes a numeric value 1..5. We use 2/3/4 for our
// three logical levels; 1 (min) and 5 (max) are reserved so we've got headroom
// if we ever need "so low it's silent" or "so high it bypasses do-not-disturb".
const NTFY_PRIORITY_HEADER: Record<NtfyPriority, string> = {
  low: '2',
  default: '3',
  high: '4',
};

async function ntfy(priority: NtfyPriority, title: string, body: string): Promise<void> {
  const url = process.env.NTFY_TOPIC_URL;
  if (!url) {
    logger.info(`[ntfy skipped - NTFY_TOPIC_URL not set] [${priority}] ${title}: ${body}`);
    return;
  }
  try {
    await axios.post(url, body, {
      headers: {
        'Title': title,
        'Priority': NTFY_PRIORITY_HEADER[priority],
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
//    as they do from the tick that pulls a merged dependency update until an
//    operator installs it. The runner never installs: an
//    unattended install would put new third-party code on the host unreviewed
//    at the moment it arrives, and an install that failed mid-tick would leave
//    the next tick with nothing to run on.
//
// 4. Node drift: the Node running this differs from the exact version in
//    .nvmrc, as it does from the tick that pulls a merged Node update until the
//    host's configuration management installs it.
//
// All are informational, LOW priority, rate-limited to at most one notify
// per 24h per distinct drift state.
//

const SYSTEMD_DEPLOYED_DIR = '/etc/systemd/system';
const SYSTEMD_UNIT_FILES = [
  'amateur-callsigns-mirror.service',
  'amateur-callsigns-mirror.timer',
  'amateur-callsigns-mirror-notify-failure.service',
];

interface DriftResult {
  drifted: boolean;
  fingerprint: string;   // stable identifier for this specific drift state
  summary: string;       // short human-readable description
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

  if (changed.length === 0) {
    return { drifted: false, fingerprint: '', summary: '' };
  }

  const sorted = changed.sort((a, b) => a.name.localeCompare(b.name));
  const fingerprint = crypto
    .createHash('sha256')
    .update(sorted.map(x => `${x.name}:${x.repoHash}`).join('\n'))
    .digest('hex')
    .slice(0, 12);
  const summary = sorted.map(x => x.name).join(', ');
  return { drifted: true, fingerprint, summary };
}

// Detect any local unstaged changes in the checkout - things that would show
// as `M` under `git status`. In normal operation the runner only writes
// tracked files at controlled moments (archive/, latest-*, metadata sidecar),
// so persistent unstaged mods usually mean either someone edited on the LXC
// by hand OR the auto-pull's --autostash had to stash something before
// rebasing. Either way, worth a nudge.
function detectWorkingTreeDrift(): DriftResult | null {
  try {
    const status = execFileSync('git', ['status', '--porcelain'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (status.length === 0) return { drifted: false, fingerprint: '', summary: '' };

    // Look ONLY at unstaged mods and untracked files. Staged changes are
    // ours (about to be committed by gitCommitAndPush) so skip anything with
    // an index-side status letter.
    const lines = status.split('\n').filter(line => {
      // status --porcelain format: XY <path>; X = index status, Y = worktree.
      // We care about Y being non-space or lines starting with `??` (untracked).
      return line.startsWith('??') || (line.length >= 2 && line[1] !== ' ');
    });
    if (lines.length === 0) return { drifted: false, fingerprint: '', summary: '' };

    const fingerprint = crypto
      .createHash('sha256')
      .update(lines.sort().join('\n'))
      .digest('hex')
      .slice(0, 12);
    // Cap the summary in case a large number of files are in a bad state
    const summary = lines.slice(0, 5).map(l => l.trim()).join('; ') +
                    (lines.length > 5 ? ` ... (+${lines.length - 5} more)` : '');
    return { drifted: true, fingerprint, summary };
  } catch {
    // Not a git checkout, or git not available - no meaningful drift check.
    return null;
  }
}

// Compare the installed packages with package-lock.json. Returns null when that
// cannot be judged (no readable lockfile), which leaves any earlier report of
// drift standing rather than clearing it.
export function detectDependencyDrift(repoDir: string = path.resolve(import.meta.dirname, '..')): DriftResult | null {
  const check = checkInstalledPackages(repoDir);
  if (check.state === 'unknown') {
    logger.warn(`dependency drift not checked: ${check.reason}`);
    return null;
  }
  if (check.state === 'match') return { drifted: false, fingerprint: '', summary: '' };

  const { problems } = check;
  const fingerprint = crypto.createHash('sha256').update(problems.join('\n')).digest('hex').slice(0, 12);
  const summary = `${problems.length} difference${problems.length === 1 ? '' : 's'}: ` +
                  problems.slice(0, 5).map((problem) => cleanText(problem)).join('; ') +
                  (problems.length > 5 ? ` ... (+${problems.length - 5} more)` : '');
  return { drifted: true, fingerprint, summary };
}

// Compare the Node running this with the pin. Returns null when that cannot be
// judged, which leaves any earlier report standing rather than clearing it.
export function detectNodeDrift(
  repoDir: string = path.resolve(import.meta.dirname, '..'),
  running: string = process.versions.node,
): DriftResult | null {
  const check = checkNodePin(repoDir, running);
  if (check.state === 'unknown') {
    logger.warn(`Node drift not checked: ${check.reason}`);
    return null;
  }
  if (check.state === 'match') return { drifted: false, fingerprint: '', summary: '' };

  const fingerprint = crypto.createHash('sha256').update(`${check.running} ${check.pin}`).digest('hex').slice(0, 12);
  return {
    drifted: true,
    fingerprint,
    summary: `Node is ${check.running}, ${check.direction} than the ${check.pin} in ${NODE_PIN_FILE}`,
  };
}

// Handle a git operation outcome: if it failed, LOW-notify (rate-limited
// per fingerprint of the failure message) so persistent SSH / network / auth
// issues surface within a tick or two of manifesting. If it succeeded and
// we were previously in a failure state, clear the state - resolution is
// silent (no dedicated "recovered" ntfy for git; that pattern is reserved
// for the main mirror-failure escalation ladder).
async function handleGitOpOutcome(state: NotifyState, outcome: GitOpResult): Promise<void> {
  if (outcome.success) {
    if (state.lastGitFailureFingerprint) {
      logger.info('git operation recovered; clearing failure state.');
      state.lastGitFailureFingerprint = undefined;
      state.lastGitFailureNotifiedAt = undefined;
      state.lastGitFailureMessage = undefined;
    }
    return;
  }

  const message = outcome.message ?? '(no error message)';
  const fingerprint = crypto
    .createHash('sha256')
    .update(`${outcome.op}\n${message}`)
    .digest('hex')
    .slice(0, 12);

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

  await ntfy(
    'low',
    `Git operation failing: ${outcome.op}`,
    `${message}. The runner continues with local state; investigate on the LXC ` +
    `(${lxcServiceCommand(outcome.op)}).`,
  );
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
  const hoursAgo = (now.getTime() - new Date(lastNotifiedAt).getTime()) / 3_600_000;
  if (hoursAgo >= 24) return { notify: true, reason: `${hoursAgo.toFixed(1)}h since last notify` };
  return { notify: false, reason: `same failure, notified ${hoursAgo.toFixed(1)}h ago (< 24h)` };
}

// Pure decision helper for drift-notification rate-limiting. Testable
// without any filesystem / systemd knowledge. Given the current drift
// state and the persisted last-notified state, decides whether to
// notify now.
export function shouldNotifyDrift(
  drift: DriftResult,
  lastFingerprint: string | undefined,
  lastNotifiedAt: string | undefined,
  now: Date,
): { notify: boolean; reason: string } {
  if (!drift.drifted) return { notify: false, reason: 'no drift' };
  if (lastFingerprint !== drift.fingerprint) {
    return { notify: true, reason: 'new or changed drift state' };
  }
  if (!lastNotifiedAt) return { notify: true, reason: 'no prior notify recorded' };
  const hoursAgo = (now.getTime() - new Date(lastNotifiedAt).getTime()) / 3_600_000;
  if (hoursAgo >= 24) return { notify: true, reason: `${hoursAgo.toFixed(1)}h since last notify` };
  return { notify: false, reason: `same drift, notified ${hoursAgo.toFixed(1)}h ago (< 24h)` };
}

// A summary quotes file names and versions from the host, so it is cleaned and
// cut to this length before it reaches the log or a notification.
const MAX_DRIFT_SUMMARY = 1000;

// Where each kind of drift keeps its state, and what it tells the operator.
const DRIFT_KINDS = {
  'systemd': {
    fpField: 'lastSystemdDriftFingerprint',
    tsField: 'lastSystemdDriftNotifiedAt',
    title: 'Systemd units on LXC differ from repo',
    body: (summary: string) =>
      `Files differ: ${summary}. ` +
      `To reconcile, on the LXC as root: ` +
      `sudo bash /opt/amateur-callsigns-file-watch/docs/setup/update-service.sh`,
  },
  'working-tree': {
    fpField: 'lastWorkingTreeDriftFingerprint',
    tsField: 'lastWorkingTreeDriftNotifiedAt',
    title: 'LXC has unstaged local changes',
    body: (summary: string) =>
      `Working tree has unstaged changes: ${summary}. ` +
      `Investigate on the LXC: ${lxcServiceCommand('git status')}`,
  },
  'dependencies': {
    fpField: 'lastDependencyDriftFingerprint',
    tsField: 'lastDependencyDriftNotifiedAt',
    title: 'Installed packages on LXC differ from the lockfile',
    body: (summary: string) =>
      `${summary}. The mirror keeps running on what is installed. ${WHAT_TO_DO}`,
  },
  'node': {
    fpField: 'lastNodeDriftFingerprint',
    tsField: 'lastNodeDriftNotifiedAt',
    title: 'Node on LXC differs from the pinned version',
    body: (summary: string) =>
      `${summary}. The mirror keeps running on what is installed. ${WHAT_TO_DO}`,
  },
} as const;

// Fire a LOW notification when we hit new drift, or refresh a 24h-stale
// notify for the same drift state. Clear state fields when drift resolves.
export async function handleDrift(
  state: NotifyState,
  drift: DriftResult | null,
  kind: keyof typeof DRIFT_KINDS,
): Promise<void> {
  const { fpField, tsField, title, body } = DRIFT_KINDS[kind];

  if (!drift) return;   // check doesn't apply on this host

  if (!drift.drifted) {
    // Resolution: clear state so next drift starts fresh
    if (state[fpField] || state[tsField]) {
      logger.info(`${kind} drift resolved; clearing state.`);
      state[fpField] = undefined;
      state[tsField] = undefined;
    }
    return;
  }

  const decision = shouldNotifyDrift(drift, state[fpField], state[tsField], new Date());
  if (!decision.notify) {
    logger.debug(`drift (${kind}): ${decision.reason}`);
    return;
  }

  await ntfy('low', title, body(cleanText(drift.summary, MAX_DRIFT_SUMMARY)));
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
}

// Result of a single git operation. `op` names the operation for
// human-readable notifications; `success` records whether the op did what we
// wanted. On failure, `message` carries the first line of git's stderr (or
// exception message) so downstream code can compose notifications and
// fingerprint the failure state.
interface GitOpResult {
  op: string;
  success: boolean;
  message?: string;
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
    logger.warn(`git pull --rebase failed (${errMsg}); attempting push anyway.`);
    result.rebaseFailed = true;
    result.rebaseError = errMsg;
    // Continue - if rebase failed AND origin has actually diverged, the push
    // will fail below and be surfaced via the normal push-error notification
    // path. If rebase failed for a transient network reason, the push might
    // still succeed.
  }

  // Push to a data/* branch, never to main. The commit stays on the local
  // main too, which keeps the next tick idempotent (the archive entry is
  // present, so process won't re-create it). Once the PR merges with a merge
  // commit, our local commit is one of the merge's parents, so the tick-start
  // `git pull --ff-only` converges without any divergence handling.
  try {
    execFileSync('git', ['push', 'origin', `HEAD:refs/heads/${dataBranchName(archiveKey)}`], { stdio: 'pipe' });
    result.pushed = true;
    return result;
  } catch (err) {
    const errMsg = execErrorText(err);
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
  | { notify: true; priority: NtfyPriority; reason: string };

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

function plural(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

export function composeHeldReminder(held: SomethingHeld, now: Date): { title: string; body: string } {
  const totalHours = Math.floor((now.getTime() - held.oldestAuthoredAt.getTime()) / 3_600_000);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  const wait = hours === 0 ? plural(days, 'day') : `${plural(days, 'day')} ${plural(hours, 'hour')}`;

  const title = held.count === 1
    ? `Ofcom publication not on main after ${plural(days, 'day')}`
    : `${held.count} Ofcom publications not on main, the oldest after ${plural(days, 'day')}`;
  const lines = [
    `"${held.oldestSubject}" was fetched ${wait} ago and has not reached main, so the site does not show it.`,
    'Look at its data pull request: its checks may be failing, or auto-merge may never have been enabled.',
  ];
  if (held.count > 1) lines.push(`${held.count} publications are waiting; that one is the oldest.`);
  lines.push(`This repeats every ${HELD_REMINDER_INTERVAL_HOURS} hours until the host's commits are on main.`);
  return { title, body: lines.join('\n') };
}

async function handleHeldPublications(state: NotifyState, held: HeldPublications | null, now: Date): Promise<void> {
  if (held !== null && !isSomethingHeld(held) && state.lastHeldPublicationRemindedAt) {
    logger.info('held publication reached main; clearing reminder state.');
    state.lastHeldPublicationRemindedAt = undefined;
  }

  const decision = decideHeldReminder(held, state.lastHeldPublicationRemindedAt, now);
  if (!decision.notify || held === null || !isSomethingHeld(held)) {
    logger.debug(`held publications: ${decision.reason}`);
    return;
  }

  const message = composeHeldReminder(held, now);
  await ntfy(decision.priority, message.title, message.body);
  state.lastHeldPublicationRemindedAt = now.toISOString();
}

//
// Failure handling and escalation
//

async function handleFailure(state: NotifyState, err: Error): Promise<void> {
  state.consecutiveFailures += 1;
  state.lastErrorMessage = errorMessage(err);
  const failures = state.consecutiveFailures;

  const shouldNotifyAgain = (): boolean => {
    if (!state.lastErrorNotifiedAt) return true;
    const hoursAgo = (Date.now() - new Date(state.lastErrorNotifiedAt).getTime()) / 3_600_000;
    return hoursAgo >= 24;
  };

  if (failures === 1) {
    await ntfy('low', 'Ofcom mirror hiccup', `Transient failure: ${errorMessage(err)}`);
    state.lastErrorNotifiedAt = new Date().toISOString();
  } else if (failures === 2) {
    await ntfy('default', 'Ofcom mirror still failing', `Second consecutive failure: ${errorMessage(err)}`);
    state.lastErrorNotifiedAt = new Date().toISOString();
  } else if (failures === 3) {
    await ntfy('high', 'Ofcom mirror broken', `Third consecutive failure - needs intervention: ${errorMessage(err)}`);
    state.lastErrorNotifiedAt = new Date().toISOString();
  } else if (shouldNotifyAgain()) {
    // Persistent failure beyond the escalation ladder - remind at most once/24h.
    await ntfy('high', 'Ofcom mirror still broken', `${failures} consecutive failures. Most recent: ${errorMessage(err)}`);
    state.lastErrorNotifiedAt = new Date().toISOString();
  }
}

async function handleSuccess(state: NotifyState, result: ProcessResult, git: GitResult): Promise<void> {
  const previouslyFailingCount = state.consecutiveFailures;
  state.consecutiveFailures = 0;
  state.lastSuccessAt = new Date().toISOString();

  if (previouslyFailingCount > 0) {
    await ntfy('high', 'Ofcom mirror recovered',
      `Back online after ${previouslyFailingCount} consecutive failure${previouslyFailingCount === 1 ? '' : 's'}.`);
  }

  if (result.wasNewArchiveEntry) {
    const body = composeUpdateBody(result, git);
    await ntfy('high', `Ofcom callsigns updated (${result.ofcomReportedUpdate ?? result.archiveKey})`, body);
  }
}

function composeUpdateBody(result: ProcessResult, git: GitResult): string {
  const lines: string[] = [];
  lines.push(`Archive key: ${result.archiveKey}`);
  lines.push(`Records: ${result.recordCount.toLocaleString('en-GB')}`);
  const d = result.diffSummary;
  if (d && d.previousArchiveKey) {
    lines.push(`Diff vs ${d.previousArchiveKey}: ${d.added ?? 0} added, ${d.removed ?? 0} removed, ${d.fieldChanged ?? 0} field-changed`);
    if (d.sampleAdded && d.sampleAdded.length > 0) lines.push(`Added examples: ${d.sampleAdded.join(', ')}`);
    if (d.sampleRemoved && d.sampleRemoved.length > 0) lines.push(`Removed examples: ${d.sampleRemoved.join(', ')}`);
  }
  if (!git.pushed && git.committed) {
    lines.push(`(Committed locally but push failed${git.pushError ? `: ${git.pushError}` : ''}.)`);
  }
  return lines.join('\n');
}

//
// The tick itself
//

async function runTick(state: NotifyState, windowId: string): Promise<void> {
  const scrape = await runScrape({
    lastKnownV: state.lastKnownV,
    lastKnownVContentHash: state.lastKnownVContentHash,
    lastKnownVVerifiedAt: state.lastKnownVVerifiedAt,
  });
  logger.info(`Scrape action: ${scrape.action}`);

  // Anomaly: Ofcom republished under an unchanged ?v=. The staging file was
  // NOT overwritten, so process would just re-observe the previous good CSV.
  // Notify HIGH and record verifiedAt = now (so we don't burn a full download
  // re-verifying at the next tick), then bail out of the tick without
  // touching git or invoking process.
  if (scrape.action === 'anomaly-detected') {
    await ntfy('high', 'Ofcom cache-buster anomaly',
      scrape.anomalyMessage ?? 'Ofcom republished content under an unchanged ?v= - manual review needed.');
    state.lastKnownVVerifiedAt = new Date().toISOString();
    state.lastRunWindowId = windowId;
    return;
  }

  const result = await runProcess();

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
      });
    }
    if (!git.pushed && git.committed) {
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

function buildCommitMessage(result: ProcessResult): string {
  const dateStr = result.ofcomReportedUpdate ?? result.archiveKey;
  const parts = [`Update amateur callsigns CSV (Ofcom updated: ${dateStr})`];
  const d = result.diffSummary;
  if (d && d.previousArchiveKey && (d.added || d.removed || d.fieldChanged)) {
    parts.push('');
    parts.push(`vs archive/${d.previousArchiveKey}/: ${d.added ?? 0} added, ${d.removed ?? 0} removed, ${d.fieldChanged ?? 0} field-changed`);
  }
  return parts.join('\n');
}

//
// Entry point
//

async function main(): Promise<void> {
  const state = await loadState();
  const now = new Date();
  const decision = shouldRunNow(state, now);
  state.lastTickTimeZone = localTimeZone();

  // Fast-forward pull on EVERY tick (including skips) - not only when work
  // is being done. Otherwise dev-pushed code changes only reach the LXC
  // when a scheduled window happens to fall after the push, which could be
  // hours or (over a weekend) days. Cheap; safe (--ff-only touches no
  // local commits).
  const pullOutcome = tryFastForwardPull();
  await handleGitOpOutcome(state, pullOutcome);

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
  // changed lockfile.
  try {
    await handleDrift(state, detectDependencyDrift(), 'dependencies');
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

if (import.meta.main) {
  process.on('unhandledRejection', (reason: unknown) => {
    logger.error('Unhandled Rejection at:', reason);
    process.exit(1);
  });

  main().catch((err: Error) => {
    logger.error(`Scheduled-run failed at top level: ${errorMessage(err)}`, err);
    process.exit(1);
  });
}
