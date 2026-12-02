import * as fs from 'fs';
import * as path from 'path';
import { spawnSync, type SpawnSyncReturns } from 'child_process';
import { SET_ASIDE, STAGING } from './host-deployment.ts';
import { checkInstalledPackages } from './installed-packages.ts';

// The fetch host installing the packages its lockfile names, unattended. The
// scheduled run decides when (scheduled-run.ts, handlePackages); this is how.
//
// The new packages are installed beside the checkout's, in STAGING, and swapped
// in only once npm has finished and its tree matches the lockfile. The run
// cannot repair what it cannot load: its own packages are imported before any of
// its code runs, so a tick killed while node_modules was half-written would
// leave every later tick failing at its first line. Installing in place, as an
// operator does by hand, has that window for as long as npm runs; staging
// narrows it to the moments between two renames and the load check.
//
// Imports only Node's own modules and files that do the same: while it runs,
// node_modules may be moved, and nothing may be loaded from it.

// The load check of docs/node-version.md, exactly as written there. A test holds
// the two to agree.
export const LOAD_CHECK = "import('./src/scheduled-run.ts').then(() => console.log('loaded'))";

export type InstallFailure =
  | 'set-aside-present'
  | 'npm-did-not-start'
  | 'npm-failed'
  | 'npm-timed-out'
  | 'incomplete'
  | 'swap-failed'
  | 'load-failed'
  | 'load-timed-out';

export type InstallOutcome =
  | { installed: true }
  // `restored` says whether the packages the run had before are in node_modules.
  | { installed: false; failure: InstallFailure; exitCode?: number | null; restored: boolean };

export interface InstallOptions {
  // How to start npm: a program and the arguments before npm's own.
  npm: { command: string; args: readonly string[] };
  npmTimeoutMs: number;
  loadTimeoutMs: number;
  // Node's own options for the load check: those the run was started with, so
  // that it loads as the run does.
  nodeArgs?: readonly string[];
  log: (line: string) => void;
}

const LOADED = /^loaded\r?\n$/;

// npm's own variables, which the npm that started the tick sets: among them the
// checkout as npm's prefix, which would point a second npm at it.
function withoutNpmVariables(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !/^npm_/i.test(name)));
}

function timedOut(run: SpawnSyncReturns<unknown>): boolean {
  return (run.error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT';
}

// Does the staged tree hold every package the mirror uses, as the lockfile names
// them? Development packages are left out by --omit=dev, and are not judged.
function productionMatches(dir: string): boolean {
  const check = checkInstalledPackages(dir);
  if (check.state === 'match') return true;
  if (check.state === 'unknown') return false;
  return check.install.length === 0 && check.differences.every(({ development }) => development);
}

function remove(target: string): void {
  fs.rmSync(target, { recursive: true, force: true, maxRetries: 3 });
}

export function installPackages(root: string, options: InstallOptions): InstallOutcome {
  const current = path.join(root, 'node_modules');
  const setAside = path.join(root, SET_ASIDE);
  const staging = path.join(root, STAGING);
  const notInstalled = (failure: InstallFailure, more: { exitCode?: number | null } = {}): InstallOutcome =>
    ({ installed: false, failure, ...more, restored: true });

  // Somebody's install by hand, or one of these that could not finish: either
  // way it may be the only copy that works, and it is not this run's to judge.
  if (fs.existsSync(setAside)) return notInstalled('set-aside-present');

  try {
    remove(staging);
    fs.mkdirSync(staging);
    for (const file of ['package.json', 'package-lock.json', '.npmrc']) {
      if (fs.existsSync(path.join(root, file))) fs.copyFileSync(path.join(root, file), path.join(staging, file));
    }

    // --ignore-scripts as well as .npmrc's ignore-scripts=true (ADR 0012): it
    // must hold however this directory's configuration is read.
    const npm = spawnSync(options.npm.command, [
      ...options.npm.args,
      'ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--no-update-notifier',
      '--cache', path.join(staging, '.npm-cache'),
    ], {
      cwd: staging,
      env: withoutNpmVariables(process.env),
      stdio: ['ignore', 'inherit', 'inherit'],
      timeout: options.npmTimeoutMs,
      killSignal: 'SIGKILL',
    });
    if (timedOut(npm)) {
      options.log(`package install stopped after ${options.npmTimeoutMs / 1000} seconds`);
      return notInstalled('npm-timed-out');
    }
    if (npm.error !== undefined) {
      options.log(`package install could not start: ${npm.error.message}`);
      return notInstalled('npm-did-not-start');
    }
    if (npm.status !== 0) {
      options.log(`package install ended with exit code ${npm.status ?? `signal ${npm.signal ?? 'unknown'}`}`);
      return notInstalled('npm-failed', { exitCode: npm.status });
    }
    if (!productionMatches(staging)) {
      options.log('package install finished, and what it installed does not match package-lock.json');
      return notInstalled('incomplete');
    }

    // The swap. Until the second rename, the old packages are where they were.
    const hadPackages = fs.existsSync(current);
    if (hadPackages) fs.renameSync(current, setAside);
    try {
      fs.renameSync(path.join(staging, 'node_modules'), current);
    } catch (err) {
      options.log(`the new packages could not be moved into place: ${String(err)}`);
      if (hadPackages) fs.renameSync(setAside, current);
      return notInstalled('swap-failed');
    }

    const load = spawnSync(process.execPath, [...(options.nodeArgs ?? []), '-e', LOAD_CHECK], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: options.loadTimeoutMs,
      killSignal: 'SIGKILL',
    });
    if (load.status === 0 && LOADED.test(load.stdout)) {
      // Old packages the service user cannot remove (root's, from an npm run as
      // root) do not undo an install that worked: they stay, and are reported
      // as set aside.
      if (hadPackages) {
        try {
          remove(setAside);
        } catch (err) {
          options.log(`the old packages could not all be removed from ${SET_ASIDE}: ${String(err)}`);
        }
      }
      return { installed: true };
    }

    const failure: InstallFailure = timedOut(load) ? 'load-timed-out' : 'load-failed';
    options.log(`the run's code did not load with the new packages (${failure}): ${load.stderr.trim().split('\n').slice(-3).join(' | ')}`);
    // Back as they were: the new tree goes into staging, to be removed with it.
    try {
      fs.renameSync(current, path.join(staging, 'rejected'));
      if (hadPackages) fs.renameSync(setAside, current);
    } catch (err) {
      options.log(`the old packages could not be put back: ${String(err)}`);
      return { installed: false, failure, restored: false };
    }
    return { installed: false, failure, restored: true };
  } finally {
    try {
      remove(staging);
    } catch (err) {
      options.log(`${STAGING} could not be removed: ${String(err)}`);
    }
  }
}
