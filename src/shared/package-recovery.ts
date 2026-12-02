import * as fs from 'fs';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { SET_ASIDE, STATE_FILE } from './host-deployment.ts';
import { checkInstalledPackages } from './installed-packages.ts';
import { checkNodePin } from './node-pin.ts';
import { installKey, installPackages, npmInvocation, productionProblem, type InstallOptions } from './package-install.ts';

// What the timer's entry point (scheduled-tick.ts) does when the run's own code
// cannot load, and its packages differ from the lockfile. The case it exists for:
// a tick pulls code that needs a package, and its install is put off (a fetch
// window), fails, or is not tried (a pull made by hand). Every later tick would
// then fail at its first import, before the run's own install could start, and
// nothing would install the package without a person.
//
// Imports only Node's own modules and files that do the same, because the
// packages are what is broken. For the same reason it sends nothing: it says
// what it did in the log, records it for the first tick that loads to send, and
// exits non-zero where it could not put things right, so that the unit's
// OnFailure= alert fires.
//
// It installs whatever the window: a run that cannot load cannot fetch either.
// It keeps every other rule of the run's own install (scheduled-run.ts,
// handlePackages): Node must be the pinned version, nothing may be set aside,
// and npm must be found.

// One try per lockfile (and Node) in this many hours, however it ended. Shorter
// than the run's own six: here the mirror is not running at all.
export const RECOVERY_RETRY_HOURS = 1;
const NPM_MS = 150_000;
const LOAD_CHECK_MS = 30_000;
const PULL_MS = 60_000;

export const EXIT_RECOVERED = 0;
export const EXIT_NOT_RECOVERED = 1;

export interface RecoveryOptions {
  running?: string;
  npm?: InstallOptions['npm'] | null;
  nodeArgs?: readonly string[];
  now?: Date;
  limits?: { npmMs?: number; loadMs?: number };
  log: (line: string) => void;
}

function readState(file: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? { ...(parsed as Record<string, unknown>) } : {};
  } catch {
    return {};
  }
}

function saveState(file: string, state: Record<string, unknown>): boolean {
  try {
    fs.writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`);
    return true;
  } catch {
    return false;
  }
}

// Brings the code up to date first, so that a fix merged since is what is
// installed for. A failure here changes nothing: the install is for what is
// checked out.
function pull(root: string, log: (line: string) => void): void {
  try {
    execFileSync('git', ['pull', '--ff-only'], { cwd: root, stdio: 'pipe', timeout: PULL_MS });
  } catch (err) {
    log(`git pull --ff-only before the install did not succeed; installing for what is checked out (${String(err).split('\n')[0]})`);
  }
}

// Returns the exit code the tick should end with.
export function recoverPackages(root: string, options: RecoveryOptions): number {
  const { log } = options;
  const now = options.now ?? new Date();
  const stateFile = path.join(root, STATE_FILE);

  pull(root, log);

  const check = checkInstalledPackages(root);
  if (check.state !== 'differs') {
    log(check.state === 'match'
      ? 'Its packages match package-lock.json, so a package install cannot put this right.'
      : `Its packages could not be compared with the lockfile (${check.reason}).`);
    return EXIT_NOT_RECOVERED;
  }
  const problem = productionProblem(check);
  if (problem === null) {
    log('Only development packages differ from package-lock.json, so a package install cannot put this right.');
    return EXIT_NOT_RECOVERED;
  }

  const running = options.running ?? process.versions.node;
  if (checkNodePin(root, running).state !== 'match') {
    log('Packages not installed: the Node running is not the version merged on GitHub, or that version could not be read.');
    return EXIT_NOT_RECOVERED;
  }
  if (fs.existsSync(path.join(root, SET_ASIDE))) {
    log(`Packages not installed: ${SET_ASIDE} is there, and which copy works is not this run's to judge.`);
    return EXIT_NOT_RECOVERED;
  }
  const npm = options.npm === undefined ? npmInvocation() : options.npm;
  if (npm === null) {
    log('Packages not installed: the installer could not be found.');
    return EXIT_NOT_RECOVERED;
  }

  const state = readState(stateFile);
  const key = installKey(root, running);
  const started = typeof state.lastPackageInstallStartedAt === 'string' ? new Date(state.lastPackageInstallStartedAt).getTime() : Number.NaN;
  const hours = (now.getTime() - started) / 3_600_000;
  if (state.lastPackageInstallKey === key && hours >= 0 && hours < RECOVERY_RETRY_HOURS) {
    log(`Packages not installed: the same lockfile was tried at ${new Date(started).toISOString()}, and is tried again after ${RECOVERY_RETRY_HOURS} hour.`);
    return EXIT_NOT_RECOVERED;
  }

  if (state.lastPackageInstallKey !== key) delete state.lastPackageInstallAlertedAt;
  state.lastPackageInstallKey = key;
  state.lastPackageInstallStartedAt = now.toISOString();
  delete state.lastPackageInstallOutcome;
  if (!saveState(stateFile, state)) {
    log('Packages not installed: the state could not be saved first.');
    return EXIT_NOT_RECOVERED;
  }

  log(`Installing the packages package-lock.json names (${problem.counts || 'the install is incomplete'}) before the run starts.`);
  const outcome = installPackages(root, {
    npm,
    npmTimeoutMs: options.limits?.npmMs ?? NPM_MS,
    loadTimeoutMs: options.limits?.loadMs ?? LOAD_CHECK_MS,
    nodeArgs: options.nodeArgs ?? process.execArgv,
    log,
  });

  if (outcome.installed) {
    state.lastPackageInstallOutcome = 'installed';
    state.lastPackageInstallUnreported = { ...problem, setAsideLeft: outcome.setAsideLeft };
    for (const field of ['lastPackageInstallAlertedAt', 'lastDependencyDriftFingerprint', 'lastDependencyDriftNotifiedAt', 'lastDependencyDriftFirstSeenAt']) {
      delete state[field];
    }
    saveState(stateFile, state);
    log('Packages installed, and the run\'s code loaded with them: the next tick runs on them.');
    return EXIT_RECOVERED;
  }
  state.lastPackageInstallOutcome = 'failed';
  saveState(stateFile, state);
  log(`Packages not installed (${outcome.failure}); ${outcome.restored
    ? 'node_modules is as it was before the install'
    : 'what was in node_modules before could not be put back'}.`);
  return EXIT_NOT_RECOVERED;
}
