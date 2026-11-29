import * as fs from 'fs';
import * as path from 'path';
import { isPlainObject } from './json-shape.ts';

// Do the installed packages match package-lock.json? Read from disk alone: no
// npm, no network, no writes, and no package imported, so it can be asked on
// every scheduled tick and on a host whose node_modules is missing.
//
// Two records are compared with the lockfile. Each package's own package.json
// says which version is really there. npm's hidden lockfile, which npm writes
// last, says which archive it came from, what else was installed, and that the
// install finished.

export type PackageCheck =
  | { state: 'match'; devOmitted: boolean }
  | { state: 'differs'; problems: readonly string[] }
  | { state: 'unknown'; reason: string };

interface LockEntry {
  version?: string;
  integrity?: string;
  dev: boolean;
  // Absence is legitimate: npm leaves these out where the platform, or the
  // `--omit` in force, does not want them. Whether THIS platform should have
  // one is not evaluated, because npm also skips a wanted optional package
  // whose install failed, and an alert for that could never be cleared.
  optional: boolean;
}

const HIDDEN_LOCKFILE = 'node_modules/.package-lock.json';

// What these files say reaches the log, the operator's terminal, and a
// notification, and whoever controls the service user can write them. So only
// the shapes npm writes are repeated: a path of package names under
// node_modules, and a version number. Anything else is called unusable. That
// bounds what such a writer can show a reader, but not the words of a name.
const PACKAGE_NAME = '(?:@[a-z0-9~-][a-z0-9._~-]*/)?[a-z0-9~-][a-z0-9._~-]*';
const PACKAGE_PATH = new RegExp(`^node_modules/${PACKAGE_NAME}(?:/node_modules/${PACKAGE_NAME})*$`, 'i');
const VERSION = /^\d{1,9}\.\d{1,9}\.\d{1,9}(?:-[0-9A-Za-z.-]{1,60})?(?:\+[0-9A-Za-z.-]{1,60})?$/;
const MAX_PATH_LENGTH = 300;

function usableVersion(value: unknown): value is string {
  return typeof value === 'string' && VERSION.test(value);
}

function usablePath(key: string): boolean {
  return key.length <= MAX_PATH_LENGTH && PACKAGE_PATH.test(key);
}

// Ordinary files only: opening a pipe would wait for ever.
function readJson(file: string): unknown {
  if (!fs.statSync(file).isFile()) throw new Error('not an ordinary file');
  const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
  return parsed;
}

function record(value: unknown): Record<string, unknown> | null {
  return isPlainObject(value) ? (value as Record<string, unknown>) : null;
}

interface Lockfile {
  packages: Map<string, LockEntry>;
  // Whether it also held something under node_modules with an unusable name or
  // version.
  unusable: boolean;
}

// The packages a lockfile lists under node_modules, by their path. Links are
// left out: they point into the checkout. Null where this is not a lockfile npm
// 7 or later would write.
function readLockfile(file: string): Lockfile | null {
  const listed = record(record(readJson(file))?.packages);
  if (listed === null) return null;
  const packages = new Map<string, LockEntry>();
  let unusable = false;
  for (const [key, value] of Object.entries(listed)) {
    const entry = record(value);
    if (!key.startsWith('node_modules/') || entry?.link === true) continue;
    if (entry === null || !usablePath(key) || (entry.version !== undefined && !usableVersion(entry.version))) {
      unusable = true;
      continue;
    }
    packages.set(key, {
      version: entry.version,
      integrity: typeof entry.integrity === 'string' ? entry.integrity : undefined,
      dev: entry.dev === true,
      optional: entry.optional === true || entry.devOptional === true,
    });
  }
  return { packages, unusable };
}

// `absent` is a fact about the install; `unreadable` is a package whose manifest
// is there and cannot be used.
type InstalledVersion = { state: 'absent' } | { state: 'unreadable' } | { state: 'present'; version: string };

function versionOnDisk(root: string, key: string): InstalledVersion {
  const file = path.join(root, key, 'package.json');
  try {
    const version = record(readJson(file))?.version;
    return usableVersion(version) ? { state: 'present', version } : { state: 'unreadable' };
  } catch (err) {
    const code = err !== null && typeof err === 'object' && 'code' in err ? err.code : undefined;
    return { state: code === 'ENOENT' || code === 'ENOTDIR' ? 'absent' : 'unreadable' };
  }
}

export function checkInstalledPackages(root: string): PackageCheck {
  let lockfile: Lockfile | null;
  try {
    lockfile = readLockfile(path.join(root, 'package-lock.json'));
  } catch {
    return { state: 'unknown', reason: 'package-lock.json is missing or unreadable' };
  }
  if (lockfile === null || (lockfile.packages.size === 0 && !lockfile.unusable)) {
    return { state: 'unknown', reason: 'package-lock.json lists no packages' };
  }
  const locked = lockfile.packages;

  if (!fs.existsSync(path.join(root, 'node_modules'))) {
    return { state: 'differs', problems: ['node_modules is missing'] };
  }

  // A hidden lockfile that is there but unusable is an unfinished install too:
  // reinstalling is the answer to both.
  let hidden: Lockfile | null = null;
  try {
    hidden = readLockfile(path.join(root, HIDDEN_LOCKFILE));
  } catch {
    hidden = null;
  }

  // About the install as a whole, and listed first: a report shows only the first
  // few problems.
  const overall: string[] = [];
  const problems: string[] = [];
  // Reported rather than skipped: one odd entry must not switch the check off.
  if (lockfile.unusable) overall.push('package-lock.json lists a package with an unusable name or version');
  const missingDev: string[] = [];
  let devPresent = 0;
  for (const [key, entry] of locked) {
    const name = key.slice('node_modules/'.length);
    const installed = versionOnDisk(root, key);
    const wanted = `the lockfile has ${entry.version ?? 'it'}`;
    if (installed.state === 'absent') {
      if (entry.optional) continue;
      const problem = `${name} is not installed, ${wanted}`;
      if (entry.dev) missingDev.push(problem);
      else problems.push(problem);
      continue;
    }
    if (entry.dev && !entry.optional) devPresent += 1;
    if (installed.state === 'unreadable') {
      problems.push(`${name} is unreadable, ${wanted}`);
    } else if (entry.version !== undefined && installed.version !== entry.version) {
      problems.push(`${name} is ${installed.version}, ${wanted}`);
    } else {
      const from = hidden?.packages.get(key)?.integrity;
      if (from !== undefined && entry.integrity !== undefined && from !== entry.integrity) {
        problems.push(`${name} ${installed.version} was installed from a different archive than the lockfile names`);
      }
    }
  }

  // No development package at all is an `--omit=dev` install, which is complete
  // as it stands. Some but not all is an install that is missing something.
  const devOmitted = missingDev.length > 0 && devPresent === 0;
  if (!devOmitted) problems.push(...missingDev);

  if (hidden === null) {
    overall.push(`the last install did not finish (${HIDDEN_LOCKFILE} is missing)`);
  } else {
    if (hidden.unusable) overall.push(`${HIDDEN_LOCKFILE} lists a package with an unusable name or version`);
    for (const [key, entry] of hidden.packages) {
      if (locked.has(key) || entry.optional) continue;
      problems.push(`${key.slice('node_modules/'.length)} is installed but is not in the lockfile`);
    }
  }

  const all = [...overall, ...problems.sort()];
  return all.length > 0 ? { state: 'differs', problems: all } : { state: 'match', devOmitted };
}
