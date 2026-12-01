#!/usr/bin/env node

/**
 * Which Node release should .nvmrc pin next? The decision behind
 * .github/workflows/node-pin.yml, which does the writing: this reads two public
 * indexes and hands plain values to the workflow's later steps.
 *
 * A release is offered only where both have it: nodejs.org, which CI installs
 * from, and NodeSource's amd64 package repository, which the fetch host does.
 * The pin moves forwards only, and never to another major.
 *
 * No package is imported, so the workflow can run it without an install. What
 * the indexes say is data: nothing of theirs is handed on but a version or a
 * date that matched a strict shape, and anything in an unexpected shape fails
 * the run, because a daily check that reads nothing must not look like one that
 * found nothing.
 */

import * as fs from 'fs';
import * as path from 'path';
import { NODE_PIN_FILE, compareVersions, isExactVersion, majorOf, parseNodePin } from '../shared/node-pin.ts';
import { isPlainObject } from '../shared/json-shape.ts';

export const DIST_INDEX_URL = 'https://nodejs.org/dist/index.json';

export function packagesUrl(major: number): string {
  return `https://deb.nodesource.com/node_${major}.x/dists/nodistro/main/binary-amd64/Packages`;
}

//
// The two indexes
//

interface Release {
  version: string;
  date: string;
  security: boolean;
  hasLinuxBuild: boolean;
}

const RELEASE_VERSION = /^v([0-9.]+)$/;
const PRERELEASE_VERSION = /^v[0-9]+\.[0-9]+\.[0-9]+-[0-9A-Za-z.-]+$/;

function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  // Parsing alone would take 31 February as 3 March.
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

function parseDistIndex(text: string): Release[] {
  const refuse = (why: string): Error => new Error(`The nodejs.org index is not usable: ${why}`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw refuse('it is not JSON');
  }
  if (!Array.isArray(parsed) || parsed.length === 0) throw refuse('it is not a list of releases');

  const releases: Release[] = [];
  const seen = new Set<string>();
  for (const entry of parsed as unknown[]) {
    if (!isPlainObject(entry)) throw refuse('an entry is not an object');
    const { version: tag, date, security, files } = entry as Record<string, unknown>;
    if (typeof tag !== 'string') throw refuse('an entry has no version');
    if (seen.has(tag)) throw refuse('a version is listed twice');
    seen.add(tag);
    if (PRERELEASE_VERSION.test(tag)) continue;
    const version = RELEASE_VERSION.exec(tag)?.[1] ?? '';
    if (!isExactVersion(version)) throw refuse('a version is in an unknown form');
    if (!isDate(date)) throw refuse(`${version} has no usable date`);
    if (typeof security !== 'boolean') throw refuse(`${version} does not say whether it is a security release`);
    if (!Array.isArray(files) || !files.every((file) => typeof file === 'string')) throw refuse(`${version} has no list of builds`);
    releases.push({ version, date, security, hasLinuxBuild: files.includes('linux-x64') });
  }
  return releases;
}

const PACKAGE_VERSION = /^([0-9.]+)-[0-9]{1,4}nodesource[0-9]{1,4}$/;
const FIELD = /^([A-Za-z0-9-]+):(?: (.*))?$/;

// The versions of the amd64 `nodejs` package in an apt Packages index.
function parsePackages(text: string): Set<string> {
  const refuse = (why: string): Error => new Error(`The NodeSource index is not usable: ${why}`);
  const versions = new Set<string>();
  for (const stanza of text.split(/\n{2,}/).filter((part) => part.trim() !== '')) {
    const fields = new Map<string, string>();
    for (const line of stanza.split('\n')) {
      // Continuation lines carry the rest of a description.
      if (line === '' || line.startsWith(' ') || line.startsWith('\t')) continue;
      const field = FIELD.exec(line);
      if (field === null) throw refuse('a line is not a field');
      if (fields.has(field[1])) throw refuse('a package has a field twice');
      fields.set(field[1], field[2] ?? '');
    }
    const name = fields.get('Package');
    const architecture = fields.get('Architecture');
    if (name === undefined || architecture === undefined) throw refuse('a package has no name or architecture');
    if (name !== 'nodejs' || architecture !== 'amd64') continue;
    const version = PACKAGE_VERSION.exec(fields.get('Version') ?? '')?.[1] ?? '';
    if (!isExactVersion(version)) throw refuse('a nodejs package has no version in the known form');
    versions.add(version);
  }
  if (versions.size === 0) throw refuse('it lists no amd64 nodejs package');
  return versions;
}

//
// The decision
//

export interface Decision {
  pin: string;
  // The newest release offered that is newer than the pin.
  target: string | null;
  // Whether the target is due in its own right: the weekly condition, or a
  // person asking.
  due: boolean;
  // Whether a pull request cannot wait for that: the pin lacks a security release,
  // or is no longer offered.
  urgent: boolean;
  // Where urgent, the candidates that answer it. An open pull request for one of
  // these is left alone until the target is due.
  enough: string[];
  // Every release offered that is newer than the pin: what an open pull request
  // may propose without being out of date.
  candidates: string[];
  // Security releases the target brings.
  security: string[];
  // What a person must know. Any of these makes the run red.
  alarms: string[];
}

export interface DecisionInput {
  pin: string;
  distText: string;
  packagesText: string;
  today: string;
  // Run by a person rather than the schedule.
  asked: boolean;
}

// A release this old has been through every day of the week, so one that is
// still not proposed missed its Monday. It is also how old a security release may
// be, counted from its release, before not having it pinned turns the run red.
const WEEK_DAYS = 7;
const MONDAY = 1;

// How long a release may be on nodejs.org and not be installable, nor any later
// one. On 2026-11-29 NodeSource had all 21 releases of 26.x, the newest within
// three days.
const BEHIND_DAYS = 14;

// Longer than a supported major goes without a release: the longest gap in the
// release dates of 14, 16, 18, 20, 22, 24, and 26 was 126 days (2026-12-01). Past
// this, either the major has reached its end of life or the index has stopped,
// and neither would otherwise show.
const SILENT_DAYS = 150;

function ageInDays(date: string, today: string): number {
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86_400_000);
}

export function decideNodePin({ pin, distText, packagesText, today, asked }: DecisionInput): Decision {
  if (!isExactVersion(pin)) throw new Error('The pin is not an exact version');
  if (!isDate(today)) throw new Error('Today is not a date');
  const major = majorOf(pin);
  const releases = parseDistIndex(distText)
    .filter((release) => majorOf(release.version) === major)
    .sort((a, b) => compareVersions(b.version, a.version));
  const packaged = parsePackages(packagesText);

  const offered = releases.filter((release) => release.hasLinuxBuild && packaged.has(release.version));
  if (offered.length === 0) throw new Error(`nodejs.org and NodeSource share no ${major}.x release`);

  const isNewer = (release: Release): boolean => compareVersions(release.version, pin) > 0;
  const candidates = offered.filter(isNewer);
  const target = candidates.at(0) ?? null;
  const reach = target?.version ?? pin;
  const pinOffered = offered.some((release) => release.version === pin);

  const newerSecurity = releases.filter((release) => release.security && isNewer(release));
  const brought = newerSecurity.filter((release) => compareVersions(release.version, reach) <= 0);
  const outOfReach = newerSecurity.filter((release) => compareVersions(release.version, reach) > 0);

  const urgent = target !== null && (brought.length > 0 || !pinOffered);
  const newestFix = brought.at(0)?.version ?? pin;
  const enough = urgent ? candidates.filter((release) => compareVersions(release.version, newestFix) >= 0) : [];
  const weekly = target !== null && (new Date(`${today}T00:00:00Z`).getUTCDay() === MONDAY || ageInDays(target.date, today) >= WEEK_DAYS);

  const alarms: string[] = [];
  for (const { version, date, hasLinuxBuild } of outOfReach) {
    alarms.push(`Node ${version} (${date}) is a security release ${hasLinuxBuild
      ? 'that NodeSource does not offer for amd64 yet, so it cannot be pinned: the fetch host could not install it.'
      : 'whose Linux build is not on nodejs.org yet, so it cannot be pinned: CI could not install it.'}`);
  }
  for (const { version, date } of brought) {
    if (ageInDays(date, today) < WEEK_DAYS) continue;
    alarms.push(`The pin is still ${pin}, without the security release ${version} of ${date}. Approve the CI run held on the pull request that changes it and merge that, or change it by hand.`);
  }
  const behind = releases.find((release) => compareVersions(release.version, reach) > 0 && !release.security && ageInDays(release.date, today) >= BEHIND_DAYS);
  if (behind !== undefined) {
    alarms.push(`Node ${behind.version} has been on nodejs.org since ${behind.date} and neither it nor a later ${major}.x can be pinned: its Linux build or its NodeSource amd64 package is missing.`);
  }
  const newest = releases[0];
  if (ageInDays(newest.date, today) >= SILENT_DAYS) {
    alarms.push(`The newest Node ${major}.x, ${newest.version}, is of ${newest.date}. Either this major no longer gets releases, security releases included, or the nodejs.org index has stopped.`);
  }
  if (target === null && !pinOffered) {
    alarms.push(`The pinned Node ${pin} is not offered by both nodejs.org and NodeSource, and nothing newer is: a fresh host could not install it.`);
  }

  return {
    pin,
    target: target?.version ?? null,
    due: target !== null && (weekly || asked),
    urgent,
    enough: enough.map((release) => release.version),
    candidates: candidates.map((release) => release.version),
    security: brought.map((release) => release.version),
    alarms,
  };
}

// The text of a pull request for one candidate. Its first line is how a later run
// tells that the text it finds is of this change.
function renderPullRequestBody({ pin, security }: Decision, version: string): string {
  const brings = security.filter((fix) => compareVersions(fix, version) <= 0);
  return [
    `<!-- node-pin ${pin} to ${version} -->`,
    `Pins Node ${version} in place of ${pin}, for CI and for the fetch host. Opened by the daily Node pin check, and moved by it if a newer release should replace it. Never merged automatically.`,
    '',
    '## What',
    '',
    `- **${version}** is of the same major, and both nodejs.org and NodeSource (amd64) offer it.`,
    brings.length > 0
      ? `- **It brings a security release** (${brings.join(', ')}), so it did not wait for the weekly condition.`
      : '- **It brings no security release** that the pin lacked.',
    '',
    '## Evidence',
    '',
    `- Release notes: https://nodejs.org/en/blog/release/v${version}`,
    '- The CI run on this pull request, once approved, installs this version: its jobs print it when they set Node up.',
    '',
    '## Before merging',
    '',
    'A person must approve the CI run that GitHub holds on this pull request ("Approve workflows to run" in the merge box). Until it has run, the required checks are missing and merging is blocked. If this is moved to a newer release, the new commit is held again.',
    '',
    '## After merging',
    '',
    'Merging installs nothing. The host\'s configuration management installs the pinned version when it next runs, and until then each day brings a LOW notification that Node differs from the pin. The contract is `docs/node-version.md`.',
    '',
  ].join('\n');
}

//
// Reading the indexes
//

// The indexes were 339 kB and 32 kB on 2026-11-29.
const MAX_INDEX_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 30_000;
const ATTEMPTS = 3;
const WAIT_MS = 10_000;

interface FetchOptions {
  fetcher?: typeof fetch;
  wait?: () => Promise<void>;
  maxBytes?: number;
}

// Worth asking again: the server or the connection failed, rather than the
// answer being the wrong one.
class TryAgain extends Error {}

async function readBounded(response: Response, maxBytes: number): Promise<string> {
  const chunks: Uint8Array[] = [];
  let length = 0;
  const reader = (response.body ?? new Blob([]).stream()).getReader();
  for (;;) {
    const part = await reader.read().catch((err: unknown) => {
      throw new TryAgain(String(err));
    });
    if (part.done) break;
    length += part.value.byteLength;
    if (length > maxBytes) {
      await reader.cancel();
      throw new Error(`it is larger than ${maxBytes} bytes`);
    }
    chunks.push(part.value);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
  } catch {
    throw new Error('it is not UTF-8 text');
  }
}

async function readOnce(url: string, fetcher: typeof fetch, maxBytes: number): Promise<string> {
  const response = await fetcher(url, { redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) }).catch((err: unknown) => {
    throw new TryAgain(String(err));
  });
  if (response.status === 429 || response.status >= 500) throw new TryAgain(`HTTP ${response.status}`);
  if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
  return readBounded(response, maxBytes);
}

export async function fetchText(url: string, options: FetchOptions = {}): Promise<string> {
  const { fetcher = fetch, maxBytes = MAX_INDEX_BYTES, wait = () => new Promise((resolve) => setTimeout(resolve, WAIT_MS)) } = options;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await readOnce(url, fetcher, maxBytes);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!(err instanceof TryAgain) || attempt >= ATTEMPTS) throw new Error(`${url} could not be read: ${message}`, { cause: err });
    }
    await wait();
  }
}

//
// The daily check
//

export interface NodePinCheckRun {
  root: string;
  // Where GitHub Actions reads a step's outputs from.
  outputFile: string;
  // Where a pull request text for each candidate is left for the next step.
  bodyDir: string;
  event: string;
  today: string;
  read: (url: string) => Promise<string>;
  say: (line: string) => void;
}

export async function runNodePinCheck({ root, outputFile, bodyDir, event, today, read, say }: NodePinCheckRun): Promise<void> {
  const pin = parseNodePin(fs.readFileSync(path.join(root, NODE_PIN_FILE), 'utf8'));
  if (pin === null) throw new Error(`${NODE_PIN_FILE} does not hold one x.y.z version and a newline`);
  const distText = await read(DIST_INDEX_URL);
  const packagesText = await read(packagesUrl(majorOf(pin)));
  const decision = decideNodePin({ pin, distText, packagesText, today, asked: event === 'workflow_dispatch' });

  const { target, due, urgent, enough, candidates, alarms } = decision;
  say(`Pinned: ${pin}. Newest both sources offer in this major: ${target ?? pin}.`);
  if (target !== null && urgent) say(`Needed now, any of: ${enough.join(', ')}.`);
  if (target !== null && !due) say(`${target} is not due in its own right: it is not a week old, and it is not Monday.`);
  fs.mkdirSync(bodyDir, { recursive: true });
  for (const version of candidates) fs.writeFileSync(path.join(bodyDir, `${version}.md`), renderPullRequestBody(decision, version));
  for (const alarm of alarms) say(`Alarm: ${alarm}`);

  fs.appendFileSync(outputFile, [
    `pin=${pin}`,
    `target=${target ?? ''}`,
    `due=${due}`,
    `urgent=${urgent}`,
    `enough=${enough.join(' ')}`,
    `candidates=${candidates.join(' ')}`,
    `alarm=${alarms.join(' ')}`,
    '',
  ].join('\n'));
}

if (import.meta.main) {
  const { GITHUB_OUTPUT: outputFile, BODY_DIR: bodyDir, GITHUB_EVENT_NAME: event } = process.env;
  if (!outputFile || !bodyDir || !event) throw new Error('GITHUB_OUTPUT, BODY_DIR, and GITHUB_EVENT_NAME are required');
  await runNodePinCheck({
    root: path.resolve(import.meta.dirname, '..', '..'),
    outputFile,
    bodyDir,
    event,
    today: new Date().toISOString().slice(0, 10),
    read: (url) => fetchText(url),
    say: (line) => {
      console.log(line);
    },
  });
}
