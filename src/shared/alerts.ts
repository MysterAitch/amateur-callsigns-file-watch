import os from 'os';
import { cleanText } from './clean-text.ts';
import { fetchWindowAt, nextFetchWindow } from './fetch-schedule.ts';
import { REQUIRED_TIME_ZONE, formatTime } from './host-deployment.ts';
import type { InstallFailure } from './package-install.ts';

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
//  - Whatever was read on the host, or came from git or a remote page, is cleaned,
//    cut short, and left with nothing a phone would make a link of.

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
  'packages-waiting': {
    title: 'Update waiting for Node',
    priority: 'default',
    link: readme('install-node'),
    button: ['What changed', NODE_PIN_HISTORY],
  },
  'packages-installed': {
    title: 'Packages installed',
    priority: 'low',
    link: readme('install-packages'),
  },
  'package-install-failed': {
    title: 'Package install failed',
    priority: 'high',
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
  'stuck-data': {
    title: 'Publication stuck DATE',
    priority: 'high',
    link: readme('a-publication-is-stuck'),
  },
  'changed-silently': {
    title: 'Ofcom file changed silently',
    priority: 'high',
    link: readme('ofcom-changed-its-file-silently'),
  },
  'publication-kept': {
    title: 'Publication kept, not processed',
    priority: 'high',
    link: readme('a-publication-was-kept-and-not-processed'),
    button: ['Pull requests', PULL_REQUESTS],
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
  const label = /^[0-9]*$/.test(first) ? plain.replaceAll('.', '-') : first;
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

// Breaks whatever a phone would make a link of, so that it shows as broken. A
// name ending in one of the file extensions here is left whole: none is a
// top-level domain. The characters in the second pattern are other scripts' dots,
// which an address may be written with.
//
// Each pattern here looks at a place in the text once. One that matched groups of
// digits and dots took a minute and a half over 200,000 digits on 2026-12-01,
// trying again from each of them, so whole runs of digits and dots are taken
// instead and what is in them is counted.
export function unlinked(text: string): string {
  return text
    .replaceAll('://', '[:]//')
    .replace(/[․。．｡]/g, '.')
    .replace(/(?<=\S)\.(?=\p{L})(?!(?:csv|json|js|ts)(?![\p{L}\p{N}_/-])(?!\.\p{L}))/gu, '[.]')
    .replace(/[\p{Nd}.]+/gu, (run) => {
      const broken = run.replace(/(?<=\p{Nd})\.(?=\p{Nd})/gu, '[.]');
      // Three dots between digits, however many digits, are an address. Two are a
      // version.
      return broken.length - run.length >= 3 * 2 ? broken : run;
    });
}

// How much of a text is looked at, for each character of it that may be shown:
// cleaning shortens a text, so more than is shown must be read. What is cut off
// cannot have been all that kept a link from showing, because every rule above
// breaks a link at what is in it, and a name left whole is not one by itself.
const READ_PER_SHOWN = 4;

// Text from elsewhere, safe to quote. Cut first, so that its length costs
// nothing, then cleaned, so that nothing invisible hides a link, then broken.
function quoted(text: string, maxLength: number): string {
  const read = text.slice(0, maxLength * READ_PER_SHOWN);
  const line = cleanText(unlinked(cleanText(read, read.length)), maxLength);
  if (read.length === text.length || line.endsWith('...')) return line || '(nothing given)';
  return line === '' ? '(nothing readable given)' : `${line}...`;
}

// The same, ending a sentence.
function quotedLast(text: string, maxLength: number): string {
  const line = quoted(text, maxLength);
  return /[.!?]$/.test(line) ? line : `${line}.`;
}

// Why something failed. Node's message for a command that failed is the command,
// with its arguments, and then what it printed: only the last is the reason.
function reason(text: string): string {
  const at = text.indexOf('Command failed:');
  if (at < 0) return quotedLast(text, 200);
  const printed = text.slice(at).split('\n').slice(1).map((line) => line.trim());
  return quotedLast(printed.find((line) => /^(?:fatal|error):/i.test(line)) ?? 'a command failed and gave no reason', 200);
}

function plural(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? '' : 's'}`;
}

// What an operator must not do while the mirror is fetching.
function notDuringAFetch(now: Date): string {
  const open = fetchWindowAt(now);
  if (open !== null) return `A fetch window is open until ${alertTime(open.closesAt)}: wait until it closes.`;
  const next = nextFetchWindow(now);
  return `Not while a fetch window is open: the first after this was sent is ${alertTime(next.opensAt)} to ${clock(next.closesAt)}.`;
}

const TICK_MINUTES = 5;

// A failed run is tried again by every tick while its window is open.
function nextTry(now: Date): string {
  const open = fetchWindowAt(now);
  const next = `from ${alertTime(nextFetchWindow(now).opensAt)}`;
  return open !== null && open.closesAt.getTime() - now.getTime() >= TICK_MINUTES * 60_000
    ? `It tries again by itself every ${TICK_MINUTES} minutes until ${alertTime(open.closesAt)}, then ${next}.`
    : `It tries again by itself ${next}.`;
}

interface Wording {
  // What the capitals in the title stand for this time.
  titleAs?: string;
  priority?: AlertPriority;
  // Where it leads, if not where this kind of alert usually does.
  link?: (typeof ALERTS)[AlertKind]['link'];
  happened: readonly string[];
  effect: string;
  action: readonly string[];
  since?: string;
}

function write(kind: AlertKind, context: AlertContext, wording: Wording): Alert {
  const entry: AlertEntry = ALERTS[kind];
  const link = wording.link ?? entry.link;
  const rest = [
    wording.effect,
    wording.action.join(' '),
    ...(wording.since === undefined ? [] : [wording.since]),
    `Machine: ${context.host}.${context.commit === null ? '' : ` Commit: ${context.commit}.`} Sent ${alertTime(context.now)}.`,
    `Tap for ${link === PULL_REQUESTS ? 'the pull requests' : 'the steps'} on GitHub.`,
  ].join('\n');
  // Where it is too long, what gives way is the end of what happened, which is
  // the middle of the whole: never what to do, the machine, or where to tap.
  const happened = wording.happened.join('\n');
  const room = MAX_BODY_LENGTH - rest.length - 1;
  const shown = happened.length > room ? `${happened.slice(0, room - 3).replace(/[\p{Cs}\s]$/u, '')}...` : happened;
  const body = `${shown}\n${rest}`;
  const button = entry.button;
  return {
    kind,
    priority: wording.priority ?? entry.priority,
    title: `${wording.titleAs ?? entry.title} on ${context.host}`.slice(0, MAX_TITLE_LENGTH),
    body,
    link,
    ...(button === undefined ? {} : { actions: `view, ${button[0]}, ${button[1]}` }),
  };
}

function firstSeen(date: Date | null): string | undefined {
  return date === null ? undefined : `First seen ${alertTime(date)}.`;
}

// What is sent where an alert cannot be written: less, rather than nothing.
export function fallbackAlert(kind: AlertKind, context: AlertContext, priority: AlertPriority): Alert {
  return write(kind, context, {
    priority,
    titleAs: ALERTS[kind].title.replace(/, day N$| DATE$/, ''),
    happened: ['The details of this alert could not be written.'],
    effect: 'Whether the mirror still works is not known here.',
    action: [{ low: 'Look when you can.', default: 'Look within two days.', high: 'Look today.' }[priority]],
  });
}

//
// The host differs from the repository
//

export function serviceFilesAlert(context: AlertContext, names: readonly string[], seen: Date | null): Alert {
  return write('service-files', context, {
    happened: [
      `${plural(names.length, 'systemd file')} on the host ${names.length === 1 ? 'is' : 'are'} not the ${names.length === 1 ? 'one' : 'ones'} merged on GitHub.`,
      `${names.join(', ')}.`,
    ],
    effect: 'The mirror still runs, on the files it has.',
    action: ['Nothing urgent: reinstall them when convenient.', notDuringAFetch(context.now)],
    since: firstSeen(seen),
  });
}

const ARCHIVE = 'archive/';

export interface ChangedFile {
  // Git's two letters: the index, then the working tree.
  code: string;
  file: string;
}

// Files under archive/: those that were never committed, and those that were and
// have since been changed or deleted.
export interface ArchiveChanges {
  added: number;
  changed: number;
}

export function archiveChanges(files: readonly ChangedFile[]): ArchiveChanges {
  const archived = files.filter(({ file }) => file.startsWith(ARCHIVE));
  const added = archived.filter(({ code }) => code === '??' || code.startsWith('A')).length;
  return { added, changed: archived.length - added };
}

// What either means, or null where there are none. A run stages all of archive/
// when it has a publication to commit, so a deletion there goes with it.
function aboutArchive({ added, changed }: ArchiveChanges): string | null {
  const be = (count: number): string => (count === 1 ? 'is' : 'are');
  const sentences = [
    ...(added > 0 ? [`${plural(added, 'file')} under archive ${be(added)} not committed, and may be the only copy of a publication.`] : []),
    ...(changed > 0 ? [`${plural(changed, 'file')} already committed under archive ${be(changed)} changed or deleted, and the next publication would carry that.`] : []),
  ];
  return sentences.length === 0 ? null : sentences.join(' ');
}

export type CheckoutOperation = 'rebase' | 'merge' | 'cherry-pick' | 'revert' | 'cherry-pick or revert' | 'bisection';

// Where the checkout is not on main with nothing unfinished.
export type CheckoutProblem =
  | { kind: 'elsewhere' }
  | { kind: 'unfinished'; operation: CheckoutOperation }
  | { kind: 'unknown' };

function aboutCheckout(problem: CheckoutProblem): string {
  switch (problem.kind) {
    case 'elsewhere': return 'The checkout is not on the main branch.';
    case 'unfinished': return `The checkout has an unfinished ${problem.operation}.`;
    case 'unknown': return 'The checkout\'s branch could not be read.';
  }
}

// `files` is null where git could not list them, and `checkout` says what is
// wrong with where it is, if anything.
export function localChangesAlert(
  context: AlertContext,
  files: readonly ChangedFile[] | null,
  seen: Date | null,
  checkout: CheckoutProblem | null,
): Alert {
  const lookToday = ['Look today, and keep a copy before changing anything.'];
  if (files === null) {
    return write('local-changes', context, {
      happened: ['The files that are not as merged on GitHub could not be listed.'],
      effect: 'Some may be under archive, and may be the only copy of a publication.',
      action: lookToday,
      since: firstSeen(seen),
    });
  }
  const shownFiles = files.filter(({ code }) => code === '??' || code[1] !== ' ');
  if (checkout !== null) {
    const archive = aboutArchive(archiveChanges(files));
    return write('local-changes', context, {
      happened: [
        aboutCheckout(checkout),
        ...(shownFiles.length === 0 ? [] : [`${plural(files.length, 'file')} in it ${files.length === 1 ? 'is' : 'are'} not as committed.`]),
      ],
      effect: `The next publication would not be committed.${archive === null ? '' : ` ${archive}`}`,
      action: ['Look today, before a publication needs it. Keep a copy of anything under archive before changing anything.'],
      since: firstSeen(seen),
    });
  }
  const isArchived = ({ file }: ChangedFile): boolean => file.startsWith(ARCHIVE);
  const shown = [...files.filter(isArchived), ...files.filter((file) => !isArchived(file))].slice(0, 3).map(({ file }) => quoted(file, 60));
  const more = files.length - shown.length;
  const counts = Object.entries({
    changed: files.filter(({ code }) => code !== '??' && code[1] !== ' ').length,
    new: files.filter(({ code }) => code === '??').length,
    staged: files.filter(({ code }) => code[1] === ' ').length,
  }).filter(([, count]) => count > 0).map(([meaning, count]) => `${count} ${meaning}`).join(', ');
  const archive = aboutArchive(archiveChanges(files));
  return write('local-changes', context, {
    happened: [
      `${plural(files.length, 'file')} in the checkout ${files.length === 1 ? 'is' : 'are'} not as merged on GitHub: ${counts}.`,
      `${shown.join(', ')}${more > 0 ? `, and ${more} more` : ''}.`,
    ],
    effect: archive ?? 'The mirror still fetches. Updates from GitHub stop if one of them changes the same file.',
    action: archive === null ? ['Nothing urgent: find out where they came from when convenient.'] : lookToday,
    since: firstSeen(seen),
  });
}

export interface PackageProblem {
  // About the install as a whole.
  install: ReadonlyArray<'absent' | 'unfinished' | 'unusable'>;
  // Only packages the mirror uses.
  packages: ReadonlyArray<{ kind: 'version' | 'missing' | 'leftover' | 'unreadable' | 'archive'; name: string; installed?: string; wanted?: string }>;
  // The counts by meaning, as words, of all but the leftovers.
  counts: string;
  // Why the scheduled run did not install them itself, where it did not.
  notInstalled?: string;
}

function describePackage({ kind, name, installed, wanted }: PackageProblem['packages'][number]): string {
  const label = quoted(name, 60);
  // A version's last part is free text, as far as it can be.
  const from = quoted(installed ?? 'unknown', 40);
  const to = quoted(wanted ?? 'any version', 40);
  switch (kind) {
    case 'version': return `${label} from ${from} to ${to}`;
    case 'missing': return `${label} missing (${to} wanted)`;
    case 'unreadable': return `${label} unreadable (${to} wanted)`;
    case 'archive': return `${label} ${from} from another archive`;
    case 'leftover': return label;
  }
}

function listed(packages: PackageProblem['packages'], separator: string): string {
  const shown = packages.slice(0, 3).map(describePackage);
  const more = packages.length - shown.length;
  return `${shown.join(separator)}${more > 0 ? `, and ${more} more` : ''}`;
}

// What differs between the packages installed and those merged, and what that
// means for the next run.
function aboutPackages(problem: PackageProblem): { happened: string[]; effect: string; mayFail: boolean } {
  const { install } = problem;
  const packages = problem.packages.filter(({ kind }) => kind !== 'leftover');
  const leftovers = problem.packages.filter(({ kind }) => kind === 'leftover');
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
    happened.push(`${listed(packages, '; ')}.`);
  }
  if (leftovers.length > 0) {
    happened.push(
      `${plural(leftovers.length, 'package')} ${leftovers.length === 1 ? 'is' : 'are'} left over from an earlier install, ` +
      `and the mirror may still load ${leftovers.length === 1 ? 'it' : 'them'}: ${listed(leftovers, ', ')}.`,
    );
  }
  const mayFail = install.length > 0 || packages.some(({ kind }) => kind === 'missing' || kind === 'unreadable');
  return {
    happened,
    effect: `${absent
      ? 'The next run cannot start without them.'
      : mayFail ? 'The mirror may fail at its next run.' : 'The mirror still runs, on the packages it has.'
    } Whether this is a security matter is not known here.`,
    mayFail,
  };
}

export function packagesAlert(context: AlertContext, problem: PackageProblem, seen: Date | null): Alert {
  const { happened, effect, mayFail } = aboutPackages(problem);
  return write('packages', context, {
    happened: problem.notInstalled === undefined ? happened : [...happened, `It was not installed automatically: ${problem.notInstalled}.`],
    effect,
    action: [
      mayFail ? 'Install before the next fetch window.' : 'Nothing urgent: install when convenient.',
      notDuringAFetch(context.now),
    ],
    since: firstSeen(seen),
  });
}

export interface NodeDifference {
  running: string;
  pin: string;
  direction: 'older' | 'newer';
}

// The packages are not installed because the Node running is not the one merged.
// Node comes first: the list of packages is what is cut where there are many.
export function packagesWaitingAlert(context: AlertContext, problem: PackageProblem, node: NodeDifference, seen: Date | null): Alert {
  const { happened, effect, mayFail } = aboutPackages(problem);
  return write('packages-waiting', context, {
    happened: [
      `The mirror cannot update its packages until it runs Node ${node.pin}. It is running ${node.running}, which is ${node.direction}.`,
      ...happened,
    ],
    effect,
    action: [
      `${mayFail ? `Install Node ${node.pin} before the next fetch window` : 'Look within two days'}, ` +
      `unless the host's configuration management has installed ${mayFail ? 'it' : `Node ${node.pin}`} by then.`,
      'Once it is there, the mirror installs the packages itself, or says why it cannot.',
      notDuringAFetch(context.now),
    ],
    since: firstSeen(seen),
  });
}

// The scheduled run installed the packages merged on GitHub itself.
// `setAsideLeft`: the packages it replaced could not all be removed.
export function packagesInstalledAlert(context: AlertContext, problem: PackageProblem, setAsideLeft = false): Alert {
  const packages = problem.packages.filter(({ kind }) => kind !== 'leftover');
  const leftovers = problem.packages.filter(({ kind }) => kind === 'leftover');
  const happened = packages.length === 0
    ? ['The packages the mirror uses were installed again, to match the ones merged on GitHub.']
    : [
        packages.length === 1
          ? `1 package the mirror uses was installed to match the one merged on GitHub: ${problem.counts}.`
          : `${packages.length} packages the mirror uses were installed to match the ones merged on GitHub: ${problem.counts}.`,
        `${listed(packages, '; ')}.`,
      ];
  if (leftovers.length > 0) {
    happened.push(`${plural(leftovers.length, 'package')} left over from an earlier install ${leftovers.length === 1 ? 'was' : 'were'} removed: ${listed(leftovers, ', ')}.`);
  }
  if (setAsideLeft) happened.push('The packages they replaced could not all be removed, and are still set aside.');
  return write('packages-installed', context, {
    happened,
    effect: `The mirror runs on them from its next run, and loaded with them before this was sent.${setAsideLeft
      ? ' Until the old packages are removed, it installs no later update by itself.'
      : ''} Whether this was a security matter is not known here.`,
    action: [setAsideLeft ? 'Look when convenient, and remove the old packages as the steps say.' : 'Nothing to do.'],
  });
}

// How an automatic install ended, where it did not install.
export type InstallFailureKind = InstallFailure | 'interrupted';

export interface InstallFailed {
  kind: InstallFailureKind;
  exitCode?: number | null;
  // Whether the packages the run had before are in place: null where that is
  // not known.
  restored: boolean | null;
  // When it is next tried with the same lockfile.
  nextTry: Date;
}

function whyNotInstalled({ kind, exitCode }: InstallFailed): string {
  switch (kind) {
    case 'set-aside-present': return 'packages set aside by an earlier install were found';
    case 'npm-did-not-start': return 'the installer could not be started';
    case 'npm-failed': return typeof exitCode === 'number' ? `the installer ended with exit code ${exitCode}` : 'the installer was stopped';
    case 'npm-timed-out': return 'the installer did not finish in time, and was stopped';
    case 'incomplete': return 'what it installed did not match the lockfile';
    case 'swap-failed': return 'the new packages could not be moved into place';
    case 'load-did-not-start': return 'the check that the mirror\'s code loads with the new packages could not be started';
    case 'load-failed': return 'the mirror\'s code did not load with the new packages';
    case 'unexpected': return 'an error that the install does not expect, which the log of the run gives';
    case 'load-timed-out': return 'the mirror\'s code did not finish loading with the new packages in time';
    case 'interrupted': return 'it was stopped part way, before it could say how it ended';
  }
}

// Nothing that the installer printed is quoted: it gives commands and links, and
// the log has it.
export function packageInstallFailedAlert(context: AlertContext, problem: PackageProblem, failed: InstallFailed): Alert {
  const packages = problem.packages.filter(({ kind }) => kind !== 'leftover');
  const effect = {
    true: 'The packages it had before were put back. Where the mirror\'s code needs the new ones, the next run tries again before it starts; otherwise it runs on these.',
    false: 'The packages it had before could not be put back, and the next run may not start.',
    null: 'Whether the packages it had before are still in place is not known here: the status command says.',
  }[String(failed.restored) as 'true' | 'false' | 'null'];
  return write('package-install-failed', context, {
    happened: [
      `An automatic install of the packages merged on GitHub failed: ${whyNotInstalled(failed)}.`,
      ...(packages.length === 0 ? [] : [`It was to change ${listed(packages, '; ')}.`]),
    ],
    effect: `${effect} Whether this is a security matter is not known here.`,
    action: [
      failed.restored === true ? 'Look today: the log of the run says why.' : 'Look today, before the next fetch window.',
      `It tries again by itself after ${alertTime(failed.nextTry)}, or sooner once a newer lockfile is merged.`,
      notDuringAFetch(context.now),
    ],
  });
}

// `stored` is when the Node running was first found not to be the one merged,
// whichever version that was then. Null where it cannot be read, which is taken
// as long ago: a fault that goes on must not be reported as one just begun. So
// is a time still to come, which a clock once set wrong leaves behind.
//
// It stops at DEFAULT, and does not go on to HIGH, because the mirror still runs.
// Where it holds packages back, packagesWaitingAlert says so.
export function nodeAlert(
  context: AlertContext,
  node: NodeDifference,
  stored: Date | null,
): Alert {
  const since = stored !== null && stored <= context.now ? stored : null;
  const days = since === null ? null : Math.floor((context.now.getTime() - since.getTime()) / 86_400_000);
  const justBegun = days !== null && days < 1;
  return write('node', context, {
    priority: justBegun ? 'low' : 'default',
    happened: [`The mirror is running Node ${node.running}, ${node.direction} than the ${node.pin} merged on GitHub.`],
    effect: `The mirror still runs, on Node ${node.running}. Whether this is a security matter is not known here.`,
    action: justBegun
      ? [
        `Nothing to do today: the host's configuration management installs ${node.pin} when it next runs.`,
        'If this comes back tomorrow, find out why it has not.',
      ]
      : [
        `The host has not been seen on the version merged for ${days === null ? 'some time' : plural(days, 'day')}, though that version may have changed since.`,
        'Look within two days at why its configuration management has not caught up.',
      ],
    ...(since === null ? {} : { since: `Wrong since at least ${alertTime(since)}.` }),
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
    effect: 'The publication is saved in git on the host, and was not sent to GitHub.',
    action: 'Put it right today: nothing does so by itself. Do not wait for a reminder.',
  },
  'git-push': {
    happened: 'A new publication could not be sent to GitHub.',
    effect: 'The publication is saved on the host, and the site does not show it.',
    action: 'Send it today: it is not tried again until the next publication.',
  },
};

// How a rebase failed: put back after a conflict, with nothing part way (as a
// network failure is), or left part way.
export type RebaseFailure = 'conflicted' | 'not-started' | 'stopped-part-way';

const REBASE_WORDING: Record<RebaseFailure, { happened: string; effect: string; action: string }> = {
  'conflicted': {
    happened: 'A new publication conflicts with the latest changes from GitHub.',
    effect: 'It is saved in git on the host, and was sent as it is. Another alert says if that failed.',
    action: 'Settle that within the week, in its pull request: it cannot merge until then.',
  },
  'not-started': {
    happened: 'The latest changes from GitHub could not be brought in before a new publication was sent.',
    effect: 'The publication is saved in git on the host, and was sent without them. Another alert says if that failed.',
    action: 'Nothing urgent: look if the next publication does the same.',
  },
  'stopped-part-way': GIT_WORDING['git-rebase'],
};

// `message` is git's own line about the failure.
export function gitAlert(
  context: AlertContext,
  kind: GitAlertKind,
  message: string,
  seen: Date | null,
  rebase: RebaseFailure,
): Alert {
  const { happened, effect, action } = kind === 'git-rebase' ? REBASE_WORDING[rebase] : GIT_WORDING[kind];
  // A publication that has not been merged is a commit only the host has, and
  // git will not fast-forward past one.
  const waiting = kind === 'git-pull' && /fast-forward|diverg/i.test(message)
    ? ['If a publication is waiting to be merged, merging it clears this.']
    : [];
  return write(kind, context, {
    happened: [happened, `Git says: ${reason(message)}`],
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
        ? `An Ofcom publication is not on the main branch, ${wait} after it was fetched.`
        : `${held.count} Ofcom publications are not on the main branch, the oldest ${wait} after it was fetched.`,
      `${held.count === 1 ? 'It' : 'The oldest'} is "${quoted(held.oldestSubject, 100)}".`,
    ],
    effect: `The site does not show ${held.count === 1 ? 'it' : 'them'}. The host has the data.`,
    action: [
      `Look ${priority === 'high' ? 'today' : 'within two days'}. First look for a pull request waiting for "Approve workflows to run": a run that waits over 30 days fails.`,
      'Or its checks failed, or it was never pushed.',
      `This repeats every ${repeatHours} hours until it is on the main branch.`,
    ],
    since: `Fetched ${alertTime(held.oldestAuthoredAt)}.`,
  });
}

export interface NewData {
  archiveKey: string;
  ofcomDate?: string;
  records: number;
  // `changed` counts records with a value altered in a column both publications
  // have. `columns` is given where the publication's columns are not the
  // previous one's: how many it gained and lost, and how many records differ in
  // that alone. Counts only - a column name is the publisher's text, and nothing
  // here needs to show it.
  changes?: {
    since: string; added: number; removed: number; changed: number; examplesAdded: readonly string[];
    columns?: { gained: number; lost: number; recordsDifferingOnlyInThat: number };
  };
  // True where intake recognised no column title and found the callsign column
  // by its values (callsign-column.ts): the publication's shape is new, and
  // the figures rest on that reading.
  callsignColumnFoundByValues?: boolean;
}

// What has to be done about a publication that is not on GitHub.
export type Stuck = 'stopped-part-way' | 'not-as-committed' | 'not-sent' | 'not-committed';

const STUCK_WORDING: Record<Stuck, { problem: string; effect: string; action: string }> = {
  'not-as-committed': {
    problem: 'A new Ofcom publication is not on GitHub: main does not hold it as it was committed.',
    effect: 'GitHub\'s main already held files under its name. Nothing was sent, and the site does not show it.',
    action: 'Look today: decide which is to stay. Nothing does so by itself.',
  },
  'stopped-part-way': {
    problem: 'A new Ofcom publication is not on GitHub: git stopped part way.',
    effect: 'It is saved in git on the host, and the site does not show it.',
    action: 'Put it right today: nothing does so by itself. Do not wait for a reminder.',
  },
  'not-sent': {
    problem: 'A new Ofcom publication is not on GitHub: it could not be sent.',
    effect: 'It is saved in git on the host, and the site does not show it.',
    action: 'Send it today: it is not tried again until the next publication. The alert about git says why.',
  },
  'not-committed': {
    problem: 'A new Ofcom publication is not on GitHub: it was not committed.',
    effect: 'It is in the checkout, and the site does not show it.',
    action: 'Look today: nothing else will send it to GitHub.',
  },
};

// The archive key as it can go in a title, beside words of this length.
function titleKey(archiveKey: string, length: number): string {
  return archiveKey.slice(0, 100).replace(/[^0-9A-Za-z-]/g, '').slice(0, length);
}

export function stuckDataAlert(context: AlertContext, data: NewData, stuck: Stuck): Alert {
  const { problem, effect, action } = STUCK_WORDING[stuck];
  return write('stuck-data', context, {
    titleAs: ALERTS['stuck-data'].title.replace('DATE', titleKey(data.archiveKey, 13)),
    happened: [problem, ...newDataLines(data)],
    effect,
    action: [action],
  });
}

// `conflicts` is whether it conflicts with the latest changes on GitHub: then its
// pull request has no checks to approve until somebody settles that.
export function newDataAlert(context: AlertContext, data: NewData, conflicts: boolean): Alert {
  const common = {
    titleAs: ALERTS['new-data'].title.replace('DATE', titleKey(data.archiveKey, 16)),
    happened: newDataLines(data),
  };
  if (conflicts) {
    return write('new-data', context, {
      ...common,
      link: ALERTS['git-rebase'].link,
      effect: 'It is on GitHub, and conflicts with the latest changes there, so its pull request cannot merge and the site does not show it.',
      action: ['Settle that within the week. A reminder follows after a day.'],
    });
  }
  return write('new-data', context, {
    ...common,
    effect: 'It is on GitHub, and the site does not show it until its pull request is merged.',
    // ADR 0002, update of 2026-12-01: the sweep opens it with the workflow's own
    // token.
    action: [
      'Nothing urgent. When the pull request appears, usually within hours, open it and choose "Approve workflows to run".',
      'GitHub documents that it holds the checks until somebody does, and has been seen to.',
      'It then merges by itself if they pass and it changes only data.',
      'A reminder follows if it has not within a day.',
    ],
  });
}

function newDataLines(data: NewData): string[] {
  const count = (n: number): string => n.toLocaleString('en-GB');
  const lines = [`Ofcom published new callsign data${data.ofcomDate === undefined ? '' : `, which it dates ${quoted(data.ofcomDate, 40)}`}: ${count(data.records)} records.`];
  if (data.ofcomDate === undefined) {
    lines.push('No date could be read from Ofcom\'s page, so it is filed under the day it was fetched. Look at the page.');
  }
  if (data.callsignColumnFoundByValues === true) {
    lines.push('No column title was recognised: the callsign column was found by its values. Look that the figures are sensible.');
  }
  if (data.changes !== undefined) {
    const { since, added, removed, changed, examplesAdded, columns } = data.changes;
    lines.push(`Since ${quoted(since, 40)}: ${count(added)} added, ${count(removed)} removed, ${count(changed)} changed.`);
    // A new column changes every record. Folded into "changed" it once made a
    // publication read as 158,054 changed records where 6,259 had a value
    // altered, so the two are said apart.
    if (columns !== undefined) {
      const moved = [
        ...(columns.gained > 0 ? [`gained ${plural(columns.gained, 'column')}`] : []),
        ...(columns.lost > 0 ? [`lost ${plural(columns.lost, 'column')}`] : []),
      ].join(' and ');
      const only = columns.recordsDifferingOnlyInThat;
      lines.push(`The file ${moved}: ${count(only)} more ${only === 1 ? 'record differs' : 'records differ'} only in that.`);
    }
    if (examplesAdded.length > 0) {
      lines.push(`Added, for example: ${examplesAdded.slice(0, 3).map((callsign) => quoted(callsign, 20)).join(', ')}.`);
    }
  }
  return lines;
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

// A publication intake refused: kept whole, and not processed. Written from
// the reason alone, never from intake's own detail or the file's header, which
// are the publisher's text; those are in the log and beside the kept file.
export function publicationKeptAlert(
  context: AlertContext,
  kept: { reason: 'none' | 'several' | 'unreadable'; sent: boolean; keptAt: Date | null; repeating: boolean },
): Alert {
  const why = {
    none: 'No callsign column could be determined in it.',
    several: 'More than one of its columns could be the callsign column, and nothing says which.',
    unreadable: 'It holds a character the mirror cannot read, and nothing says which character it is.',
  };
  return write('publication-kept', context, {
    priority: kept.repeating ? 'default' : 'high',
    happened: [
      'Ofcom published a file that was kept and not processed.',
      why[kept.reason],
      kept.sent
        ? 'The file is whole on GitHub, on a branch of its own, and on the host.'
        : 'The file is whole on the host only: sending it to GitHub failed, and is tried again.',
    ],
    effect: 'The archive and the site still hold the last good data.',
    action: [
      'Look within the week: new processing rules are needed for this file.',
      kept.repeating
        ? 'This repeats daily until a publication is processed.'
        : 'It is not downloaded again until the file or the rules change.',
    ],
    since: kept.keptAt === null ? undefined : `Kept ${alertTime(kept.keptAt)}.`,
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
      `Reason: ${reason(streak.reason)}`,
    ],
    effect: 'The archive and the site still hold the last good data.',
    action: [FAILURE_ACTION[kind], nextTry(context.now)],
    since: streak.lastSuccess === null ? undefined : `Last worked ${alertTime(streak.lastSuccess)}.`,
  });
}

// What may have been left behind by a streak of failures. A run works again, and
// finds nothing new, when the publication a failed commit left is in the checkout.
export interface LeftBehind {
  // Files under archive/ that are not committed, or null where git cannot say.
  uncommitted: ArchiveChanges | null;
  // Whether a commit or a push failed, in the streak or in the run that ended it.
  gitFailed: boolean;
}

export function recoveredAlert(context: AlertContext, streak: Omit<Streak, 'reason'>, left: LeftBehind): Alert {
  const failures = Number.isSafeInteger(streak.failures) ? plural(streak.failures, 'failure') : 'many failures';
  const { uncommitted, gitFailed } = left;
  const archive = uncommitted === null ? 'Whether a publication was left uncommitted could not be read.' : aboutArchive(uncommitted);
  const doubt = archive
    ?? (gitFailed ? 'A commit or a push may have failed, so a publication may not have reached GitHub.' : null);
  return write('recovered', context, {
    happened: [`The run that checks Ofcom for new data worked, after ${failures}${streak.failures === 1 ? '' : ' in a row'}.`],
    ...(doubt === null
      ? { effect: 'New data is being looked for again.', action: ['Nothing to do.'] }
      : {
          link: archive === null ?ALERTS['git-push'].link : ALERTS['local-changes'].link,
          effect: doubt,
          action: ['Look today: check that everything under archive is committed, and that GitHub has it. Keep a copy before changing anything.'],
        }),
    since: streak.lastSuccess === null ? undefined : `Before that it last worked ${alertTime(streak.lastSuccess)}.`,
  });
}
