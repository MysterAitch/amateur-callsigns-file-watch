/**
 * The host status report, run through host-status.ts. It states facts and gives
 * no commands; WHAT_TO_DO says why, and where they are.
 *
 * It starts no git, so that reading the commit needs no particular user and no
 * exception to git's ownership rule. It asks npm nothing because npm writes logs
 * and checks for updates. It imports no package, so it works with node_modules
 * missing.
 */

import * as fs from 'fs';
import * as path from 'path';
import { cleanText as clean } from './shared/clean-text.ts';
import { SCHEDULED_HHMM, WINDOW_MIN, fetchWindowAt, nextFetchWindow } from './shared/fetch-schedule.ts';
import { REQUIRED_TIME_ZONE, SERVICE_USER, STATE_FILE, WHAT_TO_DO, localTimeZone } from './shared/host-deployment.ts';
import { checkInstalledPackages } from './shared/installed-packages.ts';
import { isPlainObject } from './shared/json-shape.ts';
import { NODE_PIN_FILE, checkNodePin } from './shared/node-pin.ts';

const PROBLEMS_SHOWN = 10;

// Where the README's install steps put the old packages meanwhile. In the
// checkout because the service user can rename them there even when they are
// root's, and ignored by git so that they are not taken for local changes.
const SET_ASIDE = '.install-previous';

// Three of the timer's five-minute ticks, and allowance for one that fetches.
const TICK_OVERDUE_MIN = 20;

function errorCode(err: unknown): string {
  return err !== null && typeof err === 'object' && 'code' in err ? String(err.code) : '';
}

// Ordinary files only: opening a pipe would wait for ever.
function readText(file: string): string | null {
  try {
    return fs.statSync(file).isFile() ? fs.readFileSync(file, 'utf8') : null;
  } catch {
    return null;
  }
}

function readObject(file: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(readText(file) ?? '');
    return isPlainObject(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

//
// The checkout
//

// The commit and branch, read from git's own files. A worktree keeps its HEAD
// apart from the refs, so both directories are looked in.
export function describeCommit(root: string): string {
  let gitDir = path.join(root, '.git');
  const pointer = readText(gitDir);
  if (pointer?.startsWith('gitdir:')) gitDir = path.resolve(root, pointer.slice('gitdir:'.length).trim());
  const head = readText(path.join(gitDir, 'HEAD'))?.trim();
  if (head === undefined) return 'unknown (not a git checkout)';

  const isCommit = (text: string | undefined): text is string => text !== undefined && /^[0-9a-f]{40,64}$/.test(text);
  if (isCommit(head)) return `${head} (detached)`;
  const ref = /^ref: (refs\/[^\s]+)$/.exec(head)?.[1];
  if (ref === undefined || ref.split('/').includes('..')) return 'unknown (unrecognised HEAD)';

  const branch = clean(ref.replace(/^refs\/heads\//, ''));
  const common = path.resolve(gitDir, readText(path.join(gitDir, 'commondir'))?.trim() ?? '.');
  for (const dir of [gitDir, common]) {
    const loose = readText(path.join(dir, ref))?.trim();
    if (isCommit(loose)) return `${loose} (${branch})`;
  }
  for (const line of readText(path.join(common, 'packed-refs'))?.split('\n') ?? []) {
    const [commit, name] = line.trim().split(' ');
    if (name === ref && isCommit(commit)) return `${commit} (${branch})`;
  }
  return `unknown (${branch} has no commit)`;
}

interface Users {
  nameOf(uid: number): string;
  uidOf(name: string): number | null;
}

export function parseUsers(passwd: string | null): Users {
  const byUid = new Map<number, string>();
  const byName = new Map<string, number>();
  for (const line of passwd?.split('\n') ?? []) {
    const fields = line.split(':');
    const uid = Number(fields[2]);
    if (fields.length < 3 || fields[2] === '' || !Number.isInteger(uid)) continue;
    if (!byUid.has(uid)) byUid.set(uid, fields[0]);
    byName.set(fields[0], uid);
  }
  return {
    nameOf: (uid) => byUid.get(uid) ?? `uid ${uid}`,
    uidOf: (name) => byName.get(name) ?? null,
  };
}

// Entries in the checkout's node_modules that `expectedUid` does not own, at any
// depth. A root `npm ci` leaves node_modules itself alone and everything below it
// root's, so the top level alone says nothing.
export function wrongOwners(
  root: string,
  expectedUid: number,
  uidOf: (stat: fs.Stats) => number = (stat) => stat.uid,
): { count: number; unreadable: number; first: string | null } {
  const result: { count: number; unreadable: number; first: string | null } = { count: 0, unreadable: 0, first: null };
  const visit = (relative: string): void => {
    const full = path.join(root, relative);
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(full);
    } catch (err) {
      if (errorCode(err) !== 'ENOENT') result.unreadable += 1;
      return;
    }
    if (uidOf(stat) !== expectedUid) {
      result.count += 1;
      result.first ??= relative;
    }
    if (!stat.isDirectory()) return;
    let names: string[];
    try {
      names = fs.readdirSync(full);
    } catch {
      result.unreadable += 1;
      return;
    }
    for (const name of names) visit(`${relative}/${name}`);
  };
  visit('node_modules');
  return result;
}

//
// Time
//

function formatTime(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    timeZoneName: 'short',
  }).format(date).replaceAll(',', '');
}

// Local time with its zone and, where local is not the zone the schedule is
// written for, the time there as well.
export function timeInBothZones(date: Date, zone: string): string {
  if (Number.isNaN(date.getTime())) return 'an unreadable time';
  let local: string;
  try {
    local = formatTime(date, zone);
  } catch {
    local = date.toISOString();
  }
  return zone === REQUIRED_TIME_ZONE ? local : `${local} (London: ${formatTime(date, REQUIRED_TIME_ZONE)})`;
}

export interface ZoneFacts {
  // The zone times are computed in, and where that came from.
  zone: string;
  recordedByRunner: boolean;
  shellZone: string;
}

// Switches this process to the zone the runner's last tick recorded, so that the
// schedule below is the runner's own. Must come before any local time is read.
export function adoptRunnerZone(root: string): ZoneFacts {
  const shellZone = localTimeZone();
  const recorded = readObject(path.join(root, STATE_FILE))?.lastTickTimeZone;
  if (typeof recorded !== 'string') return { zone: shellZone, recordedByRunner: false, shellZone };
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: recorded });
  } catch {
    return { zone: shellZone, recordedByRunner: false, shellZone };
  }
  if (recorded !== shellZone) process.env.TZ = recorded;
  return { zone: localTimeZone(), recordedByRunner: localTimeZone() === recorded, shellZone };
}

//
// Sections
//

function fetchWindowLines(now: Date, zones: ZoneFacts): string[] {
  const { zone, recordedByRunner, shellZone } = zones;
  const show = (date: Date): string => timeInBothZones(date, zone);
  const lines = [
    `  Time zone  ${clean(zone)} (${recordedByRunner ? "recorded by the runner's last tick" : "this shell's: the runner has not recorded a usable one"})`,
  ];
  if (zone !== REQUIRED_TIME_ZONE) {
    lines.push(
      `  WARNING    the schedule is written for ${REQUIRED_TIME_ZONE}; in ${clean(zone)} the slots fall at other times in London`,
    );
  }
  if (recordedByRunner && zone !== shellZone) {
    lines.push(`  Note       this shell's zone is ${clean(shellZone)}; the times here are in the runner's.`);
  } else if (!recordedByRunner) {
    lines.push("  Note       the service's zone can differ from this shell's.");
  }

  lines.push(`  Slots      ${SCHEDULED_HHMM.join(', ')} local, each open ${WINDOW_MIN} minutes either side`);
  if (zone !== REQUIRED_TIME_ZONE) {
    const inLondon = SCHEDULED_HHMM.map((hhmm) => {
      const [h, m] = hhmm.split(':').map(Number);
      return formatTime(new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m), REQUIRED_TIME_ZONE)
        .split(' ').slice(-2).join(' ');
    });
    lines.push(`             today in London: ${inLondon.join(', ')}`);
  }

  const open = fetchWindowAt(now);
  lines.push(`  Now        ${show(now)}: ${open === null ? 'no window open' : `WINDOW OPEN for ${open.windowId}`}`);
  if (open !== null) lines.push(`  Closes     ${show(open.closesAt)}`);
  const next = nextFetchWindow(now);
  lines.push(`  Next       opens ${show(next.opensAt)}`, `             closes ${show(next.closesAt)}`);
  return lines;
}

function lastRunLines(root: string, now: Date, zone: string): string[] {
  const file = path.join(root, STATE_FILE);
  const text = readText(file);
  if (text === null) {
    return fs.existsSync(file)
      ? [`  WARNING    ${STATE_FILE} cannot be read by this user`]
      : [`  No ${STATE_FILE}: no tick has finished in this checkout`];
  }
  const state = readObject(file);
  if (state === null) {
    return [`  WARNING    ${STATE_FILE} is corrupt; the next tick starts a new one, so the history is lost`];
  }

  // Every tick saves its state, whether or not it fetches.
  const saved = fs.statSync(file).mtime;
  const minutes = Math.floor((now.getTime() - saved.getTime()) / 60_000);
  const lines = [
    `  Last tick  ${timeInBothZones(saved, zone)}`,
    ...(minutes > TICK_OVERDUE_MIN
      ? [`  WARNING    no tick has finished for ${minutes} minutes; the timer may be stopped`]
      : []),
  ];
  const success = typeof state.lastSuccessAt === 'string' ? new Date(state.lastSuccessAt) : null;
  lines.push(`  Success    ${success === null ? 'none recorded' : Number.isNaN(success.getTime()) ? 'recorded at an unreadable time' : timeInBothZones(success, zone)}`);
  lines.push(`  Window     ${typeof state.lastRunWindowId === 'string' ? `${clean(state.lastRunWindowId)} was the last one run` : 'none recorded'}`);
  const failures = state.consecutiveFailures;
  if (typeof failures !== 'number' || !Number.isSafeInteger(failures) || failures < 0) {
    lines.push('  WARNING    the failure count is unreadable');
  } else if (failures === 0) {
    lines.push('  Failures   none since the last success');
  } else {
    const message = typeof state.lastErrorMessage === 'string' ? `: ${clean(state.lastErrorMessage)}` : '';
    lines.push(`  WARNING    ${failures} consecutive failure${failures === 1 ? '' : 's'}${message}`);
  }
  return lines;
}

// Only the `>=x.y.z` form package.json uses. Null for anything else, rather than
// a guess.
export function satisfiesMinimum(version: string, range: string): boolean | null {
  const minimum = /^>=(\d+)\.(\d+)\.(\d+)$/.exec(range.trim());
  const actual = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (minimum === null || actual === null) return null;
  for (let i = 1; i <= 3; i += 1) {
    const difference = Number(actual[i]) - Number(minimum[i]);
    if (difference !== 0) return difference > 0;
  }
  return true;
}

// The npm the service runs (/usr/bin/npm), else the first on PATH, else the one
// beside this Node. Found by its own package.json, without starting it.
function npmVersion(): string | null {
  const binaries = ['/usr/bin/npm', ...(process.env.PATH ?? '').split(path.delimiter).map((dir) => path.join(dir, 'npm'))];
  const candidates: string[] = [];
  for (const binary of binaries) {
    try {
      candidates.push(path.join(path.dirname(fs.realpathSync(binary)), '..', 'package.json'));
    } catch {
      // Not there; try the next.
    }
  }
  candidates.push(path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'package.json'));
  for (const candidate of candidates) {
    const manifest = readObject(candidate);
    if (manifest?.name === 'npm' && typeof manifest.version === 'string') return manifest.version;
  }
  return null;
}

// A fact, never a warning: the scheduled run is what alerts, and a Node newer
// than the pin is not a fault.
function nodePinLine(root: string): string {
  const check = checkNodePin(root, process.versions.node);
  switch (check.state) {
    case 'unknown': return `  Node pin   not compared: ${check.reason}`;
    case 'match': return `  Node pin   ${check.pin} in ${NODE_PIN_FILE}, which is the version running`;
    case 'differs': return `  Node pin   ${check.pin} in ${NODE_PIN_FILE}; the Node running is ${check.direction}`;
  }
}

function versionLines(root: string): string[] {
  const engines = readObject(path.join(root, 'package.json'))?.engines;
  const required = isPlainObject(engines) ? (engines as Record<string, unknown>).node : undefined;
  const lines: string[] = [];
  if (typeof required !== 'string') {
    lines.push(`  Node       ${process.version} (${process.execPath}); the required version could not be read from package.json`);
  } else {
    const ok = satisfiesMinimum(process.version, required);
    lines.push(`  Node       ${process.version} (${process.execPath}); requires ${clean(required)}${ok === true ? '' : ok === false ? ': WARNING, TOO OLD' : ': not compared'}`);
  }
  lines.push(nodePinLine(root));
  lines.push(`  npm        ${clean(npmVersion() ?? 'not found')}; use the one that comes with Node, and ignore its upgrade notices`);
  return lines;
}

function packageLines(root: string): string[] {
  const check = checkInstalledPackages(root);
  if (check.state === 'unknown') return [`  WARNING    not compared: ${clean(check.reason)}`];
  if (check.state === 'match') {
    return [`  Installed  match package-lock.json${check.devOmitted ? ' (development packages left out)' : ''}`];
  }
  const { problems } = check;
  return [
    `  WARNING    ${problems.length} difference${problems.length === 1 ? '' : 's'} between the installed packages and package-lock.json`,
    ...problems.slice(0, PROBLEMS_SHOWN).map((problem) => `             ${clean(problem)}`),
    ...(problems.length > PROBLEMS_SHOWN ? [`             and ${problems.length - PROBLEMS_SHOWN} more`] : []),
  ];
}

// The user the checkout should belong to: the service user where the host has
// one, else whoever owns the checkout. Null where files have no owner.
function expectedOwner(root: string, users: Users): { uid: number; name: string } | null {
  if (process.getuid === undefined) return null;
  const serviceUid = users.uidOf(SERVICE_USER);
  if (serviceUid !== null) return { uid: serviceUid, name: SERVICE_USER };
  const { uid } = fs.statSync(root);
  return { uid, name: users.nameOf(uid) };
}

export function ownerLines(root: string, users: Users): string[] {
  const owner = expectedOwner(root, users);
  if (owner === null) return ['  Owners     not checked on this platform'];
  const lines: string[] = [];
  const checkoutUid = fs.statSync(root).uid;
  if (checkoutUid !== owner.uid) {
    lines.push(`  WARNING    the checkout belongs to ${clean(users.nameOf(checkoutUid))}, not ${owner.name}`);
  }
  const wrong = wrongOwners(root, owner.uid);
  if (wrong.count > 0 && wrong.first !== null) {
    lines.push(
      `  WARNING    ${wrong.count} entr${wrong.count === 1 ? 'y' : 'ies'} under node_modules not owned by ${owner.name}, for example ${clean(wrong.first)}`,
      '             npm as the service user cannot change them',
    );
  }
  if (wrong.unreadable > 0) lines.push(`  WARNING    ${wrong.unreadable} entries under node_modules could not be looked at by this user`);
  if (lines.length === 0) lines.push(`  Owners     everything under node_modules belongs to ${clean(owner.name)}`);
  return lines;
}

// What an install left behind.
function setAsideLines(root: string): string[] {
  return fs.existsSync(path.join(root, SET_ASIDE)) ? [`  Note       ${SET_ASIDE} holds old packages set aside by an install`] : [];
}

export function renderHostStatus(root: string, now: Date, zones: ZoneFacts): string {
  const users = parseUsers(readText('/etc/passwd'));
  return [
    'Ofcom amateur callsigns mirror: host status (read-only)',
    '',
    'Checkout',
    `  Path       ${root}`,
    `  Commit     ${describeCommit(root)}`,
    '',
    'Fetch windows',
    ...fetchWindowLines(now, zones),
    '',
    'Last runs',
    ...lastRunLines(root, now, zones.zone),
    '',
    'Versions',
    ...versionLines(root),
    '',
    'Packages',
    ...packageLines(root),
    ...ownerLines(root, users),
    ...setAsideLines(root),
    '',
    WHAT_TO_DO,
    '',
  ].join('\n');
}

// What host-status.ts runs.
export function printHostStatus(): void {
  const root = path.resolve(import.meta.dirname, '..');
  const zones = adoptRunnerZone(root);
  console.log(renderHostStatus(root, new Date(), zones));
}
