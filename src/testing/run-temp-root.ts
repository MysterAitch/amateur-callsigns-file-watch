/**
 * One temporary folder per test run, removed when the run ends (issue #1217).
 *
 * Roughly two hundred call sites make a temporary directory for a test, and
 * most never remove it. One file alone left about 160 MB behind on every run,
 * and a development machine reached 98% full on that. Asking each test to tidy
 * up was the arrangement that failed, so the run owns the tidying instead:
 * every test's temporary files land under one root, and the root is deleted.
 *
 * A run that is killed never reaches its own clean-up, and runs here are killed
 * routinely, by timeouts and by memory pressure. So each new run also removes
 * the roots of runs that are no longer alive.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export const RUN_TEMP_ROOT_PREFIX = 'acfw-test-run-';

// Names the claimed root to the clean-up that runs when the test run ends.
export const RUN_TEMP_ROOT_ENV = 'ACFW_TEST_RUN_TEMP_ROOT';

// The fallback for a root whose owner cannot be shown to be dead: its process
// id is unreadable, or has since been given to an unrelated program. No test
// run lasts a day.
export const ABANDONED_AFTER_MS = 24 * 60 * 60 * 1000;

// The variables os.tmpdir() reads, across Windows and POSIX.
const TEMP_ENV_NAMES = ['TEMP', 'TMP', 'TMPDIR'];

// A root is named acfw-test-run-<process id of the run that owns it>-<random>.
const RUN_TEMP_ROOT_RE = /^acfw-test-run-(\d+)-[A-Za-z0-9_-]+$/;

/** The process id of the run that made `dir`, or undefined when it is not a run root. */
export function runTempRootOwner(dir: string): number | undefined {
  const match = RUN_TEMP_ROOT_RE.exec(path.basename(dir));
  return match === null ? undefined : Number(match[1]);
}

function processIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM means the process exists and belongs to somebody else.
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export interface SweepOptions {
  now?: number;
  isAlive?: (pid: number) => boolean;
}

/** Remove the roots under `base` whose run is no longer alive; returns their names. */
export function sweepAbandonedRunTempRoots(base: string, { now = Date.now(), isAlive = processIsAlive }: SweepOptions = {}): string[] {
  const swept: string[] = [];
  for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith(RUN_TEMP_ROOT_PREFIX)) continue;
    const dir = path.join(base, entry.name);
    const owner = runTempRootOwner(dir);
    const ownerIsDead = owner !== undefined && !isAlive(owner);
    const pastTheLimit = now - fs.statSync(dir).mtimeMs >= ABANDONED_AFTER_MS;
    if (!ownerIsDead && !pastTheLimit) continue;
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
      swept.push(entry.name);
    } catch {
      // A root another process still holds open stays for a later run to remove.
    }
  }
  return swept.sort();
}

export interface ClaimOptions extends SweepOptions {
  base?: string;
  env?: NodeJS.ProcessEnv;
  pid?: number;
}

/**
 * Give this run a root under `base` and point the temporary-folder variables
 * of `env` at it, sweeping abandoned roots first. Call it before anything
 * reads os.tmpdir(): a module that has already built a path from the old
 * folder will disagree with the test workers about where that path is.
 *
 * A root already named in `env` is reused, so a configuration file loaded
 * twice, or a test run started from inside another, does not make a second
 * root that nothing would release.
 */
export function claimRunTempRoot({ base = os.tmpdir(), env = process.env, pid = process.pid, now, isAlive }: ClaimOptions = {}): string {
  const inherited = env[RUN_TEMP_ROOT_ENV];
  if (inherited !== undefined && runTempRootOwner(inherited) !== undefined && fs.existsSync(inherited)) return inherited;
  sweepAbandonedRunTempRoots(base, { now, isAlive });
  const root = fs.mkdtempSync(path.join(base, `${RUN_TEMP_ROOT_PREFIX}${pid}-`));
  for (const name of TEMP_ENV_NAMES) env[name] = root;
  env[RUN_TEMP_ROOT_ENV] = root;
  return root;
}

export type ReleaseOutcome = 'removed' | 'not-ours' | 'still-held';

/**
 * Delete a run's root and everything tests left in it.
 *
 * - 'not-ours': another process owns the root (this run was started inside
 *   that one), so it is left for its owner.
 * - 'still-held': the folder could not be removed, and stderr says why. A file
 *   held open on Windows must not turn a passing run red; the next run sweeps
 *   the root once this process has exited.
 */
export function releaseRunTempRoot(root: string, pid: number = process.pid): ReleaseOutcome {
  const owner = runTempRootOwner(root);
  // The path arrives through an environment variable, so refuse anything that
  // is not a root this module made before deleting it recursively.
  if (owner === undefined) {
    throw new Error(`releaseRunTempRoot: refusing to delete ${root}: it is not named as a test run's temporary folder`);
  }
  if (owner !== pid) return 'not-ours';
  try {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
    return 'removed';
  } catch (err) {
    process.stderr.write(`[temp] could not remove this run's temporary folder ${root}: ${(err as Error).message}\n`);
    return 'still-held';
  }
}
