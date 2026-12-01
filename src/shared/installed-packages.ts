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
  // `install` is about the install as a whole, and `differences` about single
  // packages. Never both empty.
  | { state: 'differs'; install: readonly InstallProblem[]; differences: readonly PackageDifference[] }
  | { state: 'unknown'; reason: string };

export interface InstallProblem {
  kind: 'absent' | 'unfinished' | 'unusable';
  text: string;
}

// What each kind of difference is called where they are counted, in that order.
const MEANINGS = {
  version: 'at another version',
  missing: 'missing',
  leftover: 'left over',
  unreadable: 'unreadable',
  archive: 'from another archive',
} as const;

export interface PackageDifference {
  kind: keyof typeof MEANINGS;
  // The path of package names under node_modules.
  name: string;
  installed?: string;
  wanted?: string;
  // The mirror runs none of it. See `developmentOnly`.
  development: boolean;
  text: string;
}

// Every difference as one line of text, the install as a whole first.
export function problemLines(check: PackageCheck & { state: 'differs' }): string[] {
  return [...check.install, ...check.differences].map(({ text }) => text);
}

// "2 at another version, 1 missing".
export function countByMeaning(differences: readonly PackageDifference[]): string {
  return Object.entries(MEANINGS)
    .map(([kind, meaning]) => ({ meaning, count: differences.filter((difference) => difference.kind === kind).length }))
    .filter(({ count }) => count > 0)
    .map(({ meaning, count }) => `${count} ${meaning}`)
    .join(', ');
}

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

// Does the mirror run none of this package? Only where npm says so: `dev` marks
// a package that is strictly a development one, and `devOptional` one that the
// mirror's own packages may use too. Whatever sits inside a package the mirror
// does run is found before the copy that package should get, so its own mark is
// not enough. Anything doubtful counts as run by the mirror, and is reported.
function developmentOnly(key: string, entry: LockEntry, locked: ReadonlyMap<string, LockEntry>): boolean {
  if (!entry.dev) return false;
  for (let end = key.lastIndexOf('/node_modules/'); end > 0; end = key.lastIndexOf('/node_modules/', end - 1)) {
    if (locked.get(key.slice(0, end))?.dev === false) return false;
  }
  return true;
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
    return { state: 'differs', install: [{ kind: 'absent', text: 'node_modules is missing' }], differences: [] };
  }

  // A hidden lockfile that is there but unusable is an unfinished install too:
  // reinstalling is the answer to both.
  let hidden: Lockfile | null = null;
  try {
    hidden = readLockfile(path.join(root, HIDDEN_LOCKFILE));
  } catch {
    hidden = null;
  }

  const install: InstallProblem[] = [];
  const differences: PackageDifference[] = [];
  // Reported rather than skipped: one odd entry must not switch the check off.
  if (lockfile.unusable) install.push({ kind: 'unusable', text: 'package-lock.json lists a package with an unusable name or version' });
  const missingDev: PackageDifference[] = [];
  let devPresent = 0;
  for (const [key, entry] of locked) {
    const name = key.slice('node_modules/'.length);
    const installed = versionOnDisk(root, key);
    const wanted = `the lockfile has ${entry.version ?? 'it'}`;
    const about = { name, wanted: entry.version, development: developmentOnly(key, entry, locked) };
    if (installed.state === 'absent') {
      if (entry.optional) continue;
      const missing: PackageDifference = { ...about, kind: 'missing', text: `${name} is not installed, ${wanted}` };
      if (entry.dev) missingDev.push(missing);
      else differences.push(missing);
      continue;
    }
    if (entry.dev && !entry.optional) devPresent += 1;
    if (installed.state === 'unreadable') {
      differences.push({ ...about, kind: 'unreadable', text: `${name} is unreadable, ${wanted}` });
    } else if (entry.version !== undefined && installed.version !== entry.version) {
      differences.push({ ...about, kind: 'version', installed: installed.version, text: `${name} is ${installed.version}, ${wanted}` });
    } else {
      const from = hidden?.packages.get(key)?.integrity;
      if (from !== undefined && entry.integrity !== undefined && from !== entry.integrity) {
        differences.push({
          ...about,
          kind: 'archive',
          installed: installed.version,
          text: `${name} ${installed.version} was installed from a different archive than the lockfile names`,
        });
      }
    }
  }

  // No development package at all is an `--omit=dev` install, which is complete
  // as it stands. Some but not all is an install that is missing something.
  const devOmitted = missingDev.length > 0 && devPresent === 0;
  if (!devOmitted) differences.push(...missingDev);

  if (hidden === null) {
    install.push({ kind: 'unfinished', text: `the last install did not finish (${HIDDEN_LOCKFILE} is missing)` });
  } else {
    if (hidden.unusable) install.push({ kind: 'unusable', text: `${HIDDEN_LOCKFILE} lists a package with an unusable name or version` });
    for (const [key, entry] of hidden.packages) {
      if (locked.has(key) || entry.optional) continue;
      const name = key.slice('node_modules/'.length);
      // The lockfile cannot say what a leftover was for; npm's own record of the
      // install can.
      differences.push({
        kind: 'leftover',
        name,
        installed: entry.version,
        development: developmentOnly(key, entry, locked),
        text: `${name} is installed but is not in the lockfile`,
      });
    }
  }

  if (install.length === 0 && differences.length === 0) return { state: 'match', devOmitted };
  // In order of code unit, whatever the locale: the order is part of a drift
  // alert's fingerprint.
  differences.sort((a, b) => (a.text < b.text ? -1 : a.text > b.text ? 1 : 0));
  return { state: 'differs', install, differences };
}
