import os from 'os';
import { cleanText } from './clean-text.ts';
import { fetchWindowAt, nextFetchWindow } from './fetch-schedule.ts';
import { REQUIRED_TIME_ZONE, formatTime } from './host-deployment.ts';

// Every notification the scheduled run sends, written to be read on a phone by
// somebody with nothing else in front of them. On 2026-12-01 an alert listed five
// of 69 package names and said to find a README section: it did not say which
// machine, whether it mattered, or what to do by when.
//
// The title says what is wrong and on which machine. The body says, in short
// sentences and in this order, what happened, what it means now, what to do and
// by when, and the facts for tracing it. Tapping opens the steps.
//
// Three rules hold for all of them:
//  - No commands. The reader is an administrator and whoever controls the service
//    user can change this text, so commands are read from the README on GitHub.
//  - Links are constants. Nothing read on the host goes into one.
//  - Whatever was read on the host, or came from git or a remote page, is cleaned
//    and cut short before it is quoted.

const REPOSITORY = 'https://github.com/MysterAitch/amateur-callsigns-file-watch';
const PULL_REQUESTS = `${REPOSITORY}/pulls`;
const NODE_PIN_HISTORY = `${REPOSITORY}/commits/main/.nvmrc`;

function readme<Heading extends string>(heading: Heading): `${typeof REPOSITORY}/blob/main/README.md#${Heading}` {
  return `${REPOSITORY}/blob/main/README.md#${heading}`;
}

export type AlertPriority = 'low' | 'default' | 'high';

interface AlertEntry {
  // In capitals, what is filled in each time. The README's table has these
  // titles, one row each, and a test holds the two to agree.
  title: string;
  priority: AlertPriority;
  link: string;
  // One more place to go, as a button: its label and where it leads.
  button?: readonly [label: string, url: string];
}

export const ALERTS = {
  'service-files': {
    title: 'Service files out of date',
    priority: 'low',
    link: readme('7-install-and-later-update-systemd-units'),
  },
  'local-changes': {
    title: 'Unexpected local changes',
    priority: 'low',
    link: readme('local-changes-in-the-checkout'),
  },
  'packages': {
    title: 'Package install needed',
    priority: 'low',
    link: readme('install-packages'),
  },
  'node': {
    title: 'Wrong Node version',
    priority: 'low',
    link: readme('install-node'),
    button: ['What changed', NODE_PIN_HISTORY],
  },
  'git-pull': {
    title: 'Git pull failing',
    priority: 'low',
    link: readme('git-is-failing'),
    button: ['Pull requests', PULL_REQUESTS],
  },
  'git-rebase': {
    title: 'Git rebase failing',
    priority: 'low',
    link: readme('git-is-failing'),
  },
  'git-push': {
    title: 'Git push failing',
    priority: 'low',
    link: readme('git-is-failing'),
  },
  'held': {
    title: 'Publication not live, day N',
    priority: 'default',
    link: readme('a-publication-is-not-live'),
    button: ['Pull requests', PULL_REQUESTS],
  },
  'run-failed-once': {
    title: 'Mirror run failed once',
    priority: 'low',
    link: readme('a-run-is-failing'),
  },
  'run-failed-twice': {
    title: 'Mirror run failed twice',
    priority: 'default',
    link: readme('a-run-is-failing'),
  },
  'run-failed-three-times': {
    title: 'Mirror run failed 3 times',
    priority: 'high',
    link: readme('a-run-is-failing'),
  },
  'run-still-failing': {
    title: 'Mirror run still failing',
    priority: 'high',
    link: readme('a-run-is-failing'),
  },
  'recovered': {
    title: 'Mirror working again',
    priority: 'high',
    link: readme('a-run-is-failing'),
  },
  'new-data': {
    title: 'New Ofcom data DATE',
    priority: 'high',
    link: PULL_REQUESTS,
  },
  'changed-silently': {
    title: 'Ofcom file changed silently',
    priority: 'high',
    link: readme('ofcom-changed-its-file-silently'),
  },
} as const satisfies Record<string, AlertEntry>;

export type AlertKind = keyof typeof ALERTS;

export interface Alert {
  kind: AlertKind;
  priority: AlertPriority;
  title: string;
  body: string;
  link: string;
  // ntfy's short format for the buttons under a notification.
  actions?: string;
}

// The limits a phone sets. ntfy's own are far above: a title of 1 KB, and a body
// of 4,096 bytes, beyond which it sends a file instead of a message.
export const MAX_TITLE_LENGTH = 60;
export const MAX_BODY_LENGTH = 1000;
const MAX_HOST_LENGTH = 25;

//
// The facts every alert carries
//

export interface AlertContext {
  now: Date;
  host: string;
  // The checkout's commit, shortened, where it is known.
  commit: string | null;
}

// A machine's name as it can go in a title: the first part of it, in characters
// an HTTP header can carry.
export function hostLabel(name: string): string {
  const plain = name.slice(0, 255).normalize('NFKD').replace(/\p{M}+/gu, '').replace(/[^A-Za-z0-9._-]+/g, '-');
  // The part before the first dot, unless that is a number: an address has no
  // part that is a name.
  const first = plain.split('.')[0];
  const label = /^[0-9]*$/.test(first) ? plain : first;
  if (!/[A-Za-z0-9]/.test(label)) return 'unnamed host';
  return label.length > MAX_HOST_LENGTH ? `${label.slice(0, MAX_HOST_LENGTH - 3)}...` : label;
}

export function thisHost(): string {
  try {
    return hostLabel(os.hostname());
  } catch {
    return 'unnamed host';
  }
}

//
// Wording
//

// London time, since that is what the schedule is written for, whatever zone the
// host is set to: "Tue 1 Dec 18:00 GMT".
export function alertTime(date: Date): string {
  return formatTime(date, REQUIRED_TIME_ZONE).replace(/ \d{4} /, ' ');
}

function clock(date: Date): string {
  return alertTime(date).split(' ').slice(-2).join(' ');
}

// A moment from the state file, or null where it holds no such thing.
export function storedTime(value: unknown): Date | null {
  const date = typeof value === 'string' ? new Date(value) : null;
  return date === null || Number.isNaN(date.getTime()) ? null : date;
}

// Text from elsewhere, safe to quote.
function quoted(text: string, maxLength: number): string {
  return cleanText(text, maxLength) || '(nothing given)';
}

// The same, ending a sentence.
function quotedLast(text: string, maxLength: number): string {
  const line = quoted(text, maxLength);
  return /[.!?]$/.test(line) ? line : `${line}.`;
}

function plural(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? '' : 's'}`;
}

// What an operator must not do while the mirror is fetching.
function notDuringAFetch(now: Date): string {
  const open = fetchWindowAt(now);
  if (open !== null) return `It is fetching now: wait until ${clock(open.closesAt)}.`;
  const next = nextFetchWindow(now);
  return `Not during a fetch: the next is ${alertTime(next.opensAt)} to ${clock(next.closesAt)}.`;
}

const TICK_MINUTES = 5;

// A failed run is tried again by every tick while its window is open.
function nextTry(now: Date): string {
  const open = fetchWindowAt(now);
  const next = `from ${alertTime(nextFetchWindow(now).opensAt)}`;
  return open !== null && open.closesAt.getTime() - now.getTime() >= TICK_MINUTES * 60_000
    ? `It tries again by itself every ${TICK_MINUTES} minutes until ${clock(open.closesAt)}, then ${next}.`
    : `It tries again by itself ${next}.`;
}

interface Wording {
  // What the capitals in the title stand for this time.
  titleAs?: string;
  priority?: AlertPriority;
  happened: readonly string[];
  effect: string;
  action: readonly string[];
  since?: string;
}

function write(kind: AlertKind, context: AlertContext, wording: Wording): Alert {
  const entry: AlertEntry = ALERTS[kind];
  const body = [
    wording.happened.join('\n'),
    wording.effect,
    wording.action.join(' '),
    ...(wording.since === undefined ? [] : [wording.since]),
    `Machine: ${context.host}.${context.commit === null ? '' : ` Commit: ${context.commit}.`}`,
    `Tap for ${entry.link === PULL_REQUESTS ? 'the pull requests' : 'the steps'} on GitHub.`,
  ].join('\n');
  const button = entry.button;
  return {
    kind,
    priority: wording.priority ?? entry.priority,
    title: `${wording.titleAs ?? entry.title} on ${context.host}`.slice(0, MAX_TITLE_LENGTH),
    body: body.length > MAX_BODY_LENGTH ? `${body.slice(0, MAX_BODY_LENGTH - 3)}...` : body,
    link: entry.link,
    ...(button === undefined ? {} : { actions: `view, ${button[0]}, ${button[1]}` }),
  };
}

function firstSeen(date: Date | null): string | undefined {
  return date === null ? undefined : `First seen ${alertTime(date)}.`;
}

// What is sent where an alert cannot be written: less, rather than nothing.
export function fallbackAlert(kind: AlertKind, context: AlertContext): Alert {
  return write(kind, context, {
    happened: ['The details of this alert could not be written.'],
    effect: 'The mirror itself goes on.',
    action: ['Look at the host when you can.'],
  });
}

//
// The host differs from the repository
//

export function serviceFilesAlert(context: AlertContext, names: readonly string[], seen: Date | null): Alert {
  return write('service-files', context, {
    happened: [
      `${plural(names.length, 'systemd file')} on the host ${names.length === 1 ? 'is' : 'are'} not the ${names.length === 1 ? 'one' : 'ones'} merged on GitHub.`,
      quotedLast(names.join(', '), 160),
    ],
    effect: 'The mirror still runs, on the files it has.',
    action: ['Nothing urgent: reinstall them when convenient.', notDuringAFetch(context.now)],
    since: firstSeen(seen),
  });
}

export function localChangesAlert(
  context: AlertContext,
  files: { changed: readonly string[]; untracked: readonly string[] },
  seen: Date | null,
): Alert {
  const names = [...files.changed, ...files.untracked];
  const shown = names.slice(0, 3).map((name) => quoted(name, 60));
  const more = names.length - shown.length;
  const counts = [
    ...(files.changed.length > 0 ? [`${files.changed.length} changed`] : []),
    ...(files.untracked.length > 0 ? [`${files.untracked.length} new`] : []),
  ].join(', ');
  return write('local-changes', context, {
    happened: [
      `${plural(names.length, 'file')} in the checkout ${names.length === 1 ? 'is' : 'are'} not as merged on GitHub: ${counts}.`,
      `${shown.join(', ')}${more > 0 ? `, and ${more} more` : ''}.`,
    ],
    effect: 'The mirror still fetches. Updates from GitHub stop if one of them changes the same file.',
    action: ['Nothing urgent: find out where they came from when convenient.'],
    since: firstSeen(seen),
  });
}

export interface PackageProblem {
  // About the install as a whole.
  install: ReadonlyArray<'absent' | 'unfinished' | 'unusable'>;
  // Only packages the mirror uses.
  packages: ReadonlyArray<{ kind: 'version' | 'missing' | 'leftover' | 'unreadable' | 'archive'; name: string; installed?: string; wanted?: string }>;
  // Their counts by meaning, as words.
  counts: string;
}

function describePackage({ kind, name, installed, wanted }: PackageProblem['packages'][number]): string {
  const label = quoted(name, 60);
  switch (kind) {
    case 'version': return `${label} from ${installed ?? 'unknown'} to ${wanted ?? 'unknown'}`;
    case 'missing': return `${label} missing (${wanted ?? 'any version'} wanted)`;
    case 'unreadable': return `${label} unreadable (${wanted ?? 'any version'} wanted)`;
    case 'archive': return `${label} ${installed ?? ''} from another archive`;
    case 'leftover': return `${label} left over`;
  }
}

export function packagesAlert(context: AlertContext, problem: PackageProblem, seen: Date | null): Alert {
  const { install, packages } = problem;
  const absent = install.includes('absent');
  const happened: string[] = [];
  if (absent) happened.push('The installed packages are missing.');
  if (install.includes('unfinished')) happened.push('The last package install did not finish.');
  if (install.includes('unusable')) happened.push('The package lists hold a name or version that is not a usable one.');
  if (packages.length > 0) {
    happened.push(
      packages.length === 1
        ? `1 package the mirror uses differs from the one merged on GitHub: ${problem.counts}.`
        : `${packages.length} packages the mirror uses differ from the ones merged on GitHub: ${problem.counts}.`,
    );
    const shown = packages.slice(0, 3).map(describePackage);
    const more = packages.length - shown.length;
    happened.push(`${shown.join('; ')}${more > 0 ? `, and ${more} more` : ''}.`);
  }

  const mayFail = install.length > 0 || packages.some(({ kind }) => kind === 'missing' || kind === 'unreadable');
  return write('packages', context, {
    happened,
    effect: absent
      ? 'The next run cannot start without them.'
      : mayFail ? 'The mirror may fail at its next run.' : 'The mirror still runs, on the packages it has.',
    action: [
      mayFail ? 'Install before the next fetch.' : 'Nothing urgent: install when convenient.',
      notDuringAFetch(context.now),
    ],
    since: firstSeen(seen),
  });
}

export function nodeAlert(
  context: AlertContext,
  node: { running: string; pin: string; direction: 'older' | 'newer' },
  seen: Date | null,
): Alert {
  return write('node', context, {
    happened: [`The mirror is running Node ${node.running}, ${node.direction} than the ${node.pin} merged on GitHub.`],
    effect: `The mirror still runs, on Node ${node.running}. Whether this is a security matter is not known here.`,
    action: [
      `Nothing to do today: the host's configuration management installs ${node.pin} when it next runs.`,
      'If this comes back tomorrow, find out why it has not.',
    ],
    since: firstSeen(seen),
  });
}

//
// Git
//

export type GitAlertKind = 'git-pull' | 'git-rebase' | 'git-push';

const GIT_WORDING: Record<GitAlertKind, { happened: string; effect: string; action: string }> = {
  'git-pull': {
    happened: 'The host cannot bring in the latest changes from GitHub.',
    effect: 'The mirror still fetches from Ofcom, on the code it has.',
    action: 'Nothing urgent: it tries again every 5 minutes. Look if this comes back tomorrow.',
  },
  'git-rebase': {
    happened: 'A new publication could not be put on top of the latest changes from GitHub.',
    effect: 'The publication is saved on the host. It was sent to GitHub anyway; another alert says if that failed too.',
    action: 'Look today: it is not tried again until the next publication.',
  },
  'git-push': {
    happened: 'A new publication could not be sent to GitHub.',
    effect: 'The publication is saved on the host, and the site does not show it.',
    action: 'Send it today: it is not tried again until the next publication.',
  },
};

// `message` is git's own line about the failure.
export function gitAlert(context: AlertContext, kind: GitAlertKind, message: string, seen: Date | null): Alert {
  const { happened, effect, action } = GIT_WORDING[kind];
  // A publication that has not been merged is a commit only the host has, and
  // git will not fast-forward past one.
  const waiting = kind === 'git-pull' && /fast-forward|diverg/i.test(message)
    ? ['If a publication is waiting to be merged, merging it clears this.']
    : [];
  return write(kind, context, {
    happened: [happened, `Git says: ${quotedLast(message, 200)}`],
    effect,
    action: [...waiting, action],
    since: firstSeen(seen),
  });
}

//
// Publications
//

export function heldAlert(
  context: AlertContext,
  held: { count: number; oldestSubject: string; oldestAuthoredAt: Date },
  repeatHours: number,
  priority: AlertPriority,
): Alert {
  const hours = Math.floor((context.now.getTime() - held.oldestAuthoredAt.getTime()) / 3_600_000);
  const days = Math.floor(hours / 24);
  const wait = hours % 24 === 0 ? plural(days, 'day') : `${plural(days, 'day')} ${plural(hours % 24, 'hour')}`;
  return write('held', context, {
    titleAs: ALERTS.held.title.replace('N', String(days)),
    priority,
    happened: [
      held.count === 1
        ? `An Ofcom publication fetched ${wait} ago has not been merged.`
        : `${held.count} Ofcom publications have not been merged, the oldest after ${wait}.`,
      `${held.count === 1 ? 'It' : 'The oldest'} is "${quoted(held.oldestSubject, 100)}".`,
    ],
    effect: `The site does not show ${held.count === 1 ? 'it' : 'them'}. The host has the data.`,
    action: [
      `Look ${priority === 'high' ? 'today' : 'within two days'} at its pull request: its checks may be failing, or auto-merge may never have been enabled.`,
      `This repeats every ${repeatHours} hours until it is merged.`,
    ],
    since: `Fetched ${alertTime(held.oldestAuthoredAt)}.`,
  });
}

export interface NewData {
  archiveKey: string;
  ofcomDate?: string;
  records: number;
  changes?: { since: string; added: number; removed: number; changed: number; examplesAdded: readonly string[] };
  landing: 'pushed' | 'push-failed' | 'not-committed';
}

export function newDataAlert(context: AlertContext, data: NewData): Alert {
  const key = data.archiveKey.replace(/[^0-9A-Za-z-]/g, '').slice(0, 16);
  const count = (n: number): string => n.toLocaleString('en-GB');
  const happened = [`Ofcom published new callsign data${data.ofcomDate === undefined ? '' : `, which it dates ${quoted(data.ofcomDate, 40)}`}: ${count(data.records)} records.`];
  if (data.changes !== undefined) {
    const { since, added, removed, changed, examplesAdded } = data.changes;
    happened.push(`Since ${quoted(since, 40)}: ${count(added)} added, ${count(removed)} removed, ${count(changed)} changed.`);
    if (examplesAdded.length > 0) {
      happened.push(`Added, for example: ${examplesAdded.slice(0, 3).map((callsign) => quoted(callsign, 20)).join(', ')}.`);
    }
  }
  return write('new-data', context, {
    titleAs: ALERTS['new-data'].title.replace('DATE', key),
    happened,
    ...{
      'pushed': {
        effect: 'It is on GitHub, and reaches the site once its pull request is merged.',
        action: ['Nothing to do: the pull request opens and merges by itself. A reminder follows if it has not within a day.'],
      },
      'push-failed': {
        effect: 'It is saved on the host but is not on GitHub, so the site does not show it.',
        action: ['Send it today: it is not tried again until the next publication. The alert about git says why.'],
      },
      'not-committed': {
        effect: 'It is in the checkout, but was not committed.',
        action: ['Look today: nothing else will send it to GitHub.'],
      },
    }[data.landing],
  });
}

// Ofcom's file changed, but the version in its address did not.
export function changedSilentlyAlert(context: AlertContext, version: string | undefined): Alert {
  return write('changed-silently', context, {
    happened: [
      'Ofcom changed the callsign file without changing its version number.',
      `The version is still ${quotedLast(version ?? 'unknown', 40)}`,
    ],
    effect: 'The changed file was not kept. The archive and the site still hold the last good data.',
    action: ['Compare the two within the week: the mirror does not take the new file until the version changes.'],
  });
}

//
// The run itself
//

interface Streak {
  // As stored: the state file can hold anything.
  failures: number;
  reason: string;
  lastSuccess: Date | null;
}

type FailureKind = 'run-failed-once' | 'run-failed-twice' | 'run-failed-three-times' | 'run-still-failing';

export function failureKind(failures: number): FailureKind {
  if (failures === 1) return 'run-failed-once';
  if (failures === 2) return 'run-failed-twice';
  return failures === 3 ? 'run-failed-three-times' : 'run-still-failing';
}

const FAILURE_ACTION: Record<FailureKind, string> = {
  'run-failed-once': 'Nothing to do yet: you are told if it fails again.',
  'run-failed-twice': 'Nothing urgent: you are told if it fails a third time.',
  'run-failed-three-times': 'Look today.',
  'run-still-failing': 'Look today.',
};

export function runFailedAlert(context: AlertContext, streak: Streak): Alert {
  const kind = failureKind(streak.failures);
  const times = Number.isSafeInteger(streak.failures) ? `${streak.failures} times` : 'many times';
  return write(kind, context, {
    happened: [
      `The run that checks Ofcom for new data failed${streak.failures === 1 ? '' : `, ${times} in a row`}.`,
      `Reason: ${quotedLast(streak.reason, 200)}`,
    ],
    effect: 'The archive and the site still hold the last good data.',
    action: [FAILURE_ACTION[kind], nextTry(context.now)],
    since: streak.lastSuccess === null ? undefined : `Last worked ${alertTime(streak.lastSuccess)}.`,
  });
}

export function recoveredAlert(context: AlertContext, streak: Omit<Streak, 'reason'>): Alert {
  const failures = Number.isSafeInteger(streak.failures) ? plural(streak.failures, 'failure') : 'many failures';
  return write('recovered', context, {
    happened: [`The run that checks Ofcom for new data worked, after ${failures}${streak.failures === 1 ? '' : ' in a row'}.`],
    effect: 'New data is being looked for again.',
    action: ['Nothing to do.'],
    since: streak.lastSuccess === null ? undefined : `Before that it last worked ${alertTime(streak.lastSuccess)}.`,
  });
}
