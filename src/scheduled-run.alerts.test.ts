import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as http from 'http';
import os from 'os';
import * as path from 'path';
import axios from 'axios';
import {
  detectNodeDrift,
  handleDrift,
  handleFailure,
  handleGitOpOutcome,
  handleHeldPublications,
  handleKeptPublication,
  handleSilentChange,
  handleSuccess,
  sendPackageInstallFailed,
  sendPackagesInstalled,
  type NotifyState,
} from './scheduled-run.ts';
import { ALERTS, fallbackAlert, hostLabel, localChangesAlert, packagesAlert, packagesWaitingAlert, serviceFilesAlert, unlinked, type AlertKind } from './shared/alerts.ts';
import { cleanText } from './shared/clean-text.ts';
import { logger } from './shared/utils.ts';
import { PublicationKept } from './sources/ofcom-amateur/kept-publication.ts';
import { assertNonEmpty } from './testing/non-vacuity.ts';

// What the reader of a phone gets, for every alert the scheduled run can send:
// each is sent by the code that sends it, the post intercepted, and held to one
// standard. The topic URL is a placeholder.

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const README_URL = 'https://github.com/MysterAitch/amateur-callsigns-file-watch/blob/main/README.md';

interface Sent {
  priority: string;
  title: string;
  click: string;
  actions: string | undefined;
  body: string;
}

let sent: Sent[];

beforeEach(() => {
  sent = [];
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-01T12:30:00Z'));
  vi.stubEnv('NTFY_TOPIC_URL', 'https://ntfy.example.com/topic');
  vi.spyOn(os, 'hostname').mockReturnValue('mirror-one');
  vi.spyOn(axios, 'post').mockImplementation((_url, body, config) => {
    const headers = config?.headers as Record<string, string>;
    expect(config?.timeout).toBe(15_000);
    sent.push({ priority: headers.Priority, title: headers.Title, click: headers.Click, actions: headers.Actions, body: String(body) });
    return Promise.resolve({});
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

// What an alert quotes from elsewhere, so that every alert can be sent with
// ordinary text and with hostile text.
interface Texts {
  error: string;
  git: string;
  file: string;
  pkg: string;
  subject: string;
  date: string;
  callsign: string;
  version: string;
  key: string;
}

const ORDINARY: Texts = {
  error: 'Downloaded file looks like an HTML/challenge page, not CSV. Aborting before overwriting good data.',
  git: 'fatal: Not possible to fast-forward, aborting.',
  file: 'latest-raw.csv',
  pkg: 'axios',
  subject: 'Update amateur callsigns CSV (Ofcom updated: 22 September 2026)',
  date: '22 September 2026',
  callsign: 'M7ZZZ',
  version: '412345',
  key: '2026-09-22',
};

// Text a phone would make a link of, and how it is to be shown instead.
function linkableTexts(): Array<{ given: string; shown: string }> {
  const parsed: unknown = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src/testing/linkable-text.json'), 'utf8'));
  return assertNonEmpty(parsed as Array<{ given: string; shown: string }>, 'linkable texts') as Array<{ given: string; shown: string }>;
}
const LINKABLE = linkableTexts();

const working = (): NotifyState => ({ consecutiveFailures: 0, lastSuccessAt: '2026-12-01T10:02:00Z' });
const failing = (failures: number): NotifyState => ({ ...working(), consecutiveFailures: failures });
const NOTHING_PUSHED = { committed: false, pushed: false };
const result = (texts: Texts, wasNewArchiveEntry: boolean): Parameters<typeof handleSuccess>[1] => ({
  archiveKey: texts.key,
  wasNewArchiveEntry,
  recordCount: 102_345,
  ofcomReportedUpdate: texts.date,
  diffSummary: { previousArchiveKey: '2026-06-23', currentRecordCount: 102_345, added: 1200, removed: 7, fieldChanged: 41, sampleAdded: Array<string>(50).fill(texts.callsign) },
});

// A publication intake refused, as intake reports it.
const keptPublication = (reason: 'none' | 'several' | 'unreadable', detail = 'The callsign column could not be determined.'): PublicationKept =>
  new PublicationKept({
    schemaVersion: 1,
    sha256: 'ab'.repeat(32),
    sizeBytes: 13_000_000,
    reason,
    detail,
    keptAt: '2026-12-01T12:30:00Z',
    recordCount: 158_000,
    columnNames: ['a', 'b'],
  }, '.kept-publications/abababababab');

// By kind, so that a kind added without being held to the standard does not
// compile.
const SEND: Record<AlertKind, (texts: Texts) => Promise<void>> = {
  'service-files': () => handleDrift(working(), {
    drifted: true,
    fingerprint: 'f',
    alert: (context, seen) => serviceFilesAlert(context, ['amateur-callsigns-mirror.service', 'amateur-callsigns-mirror.timer', 'amateur-callsigns-mirror-notify-failure.service'], seen),
  }, 'systemd'),
  'local-changes': (texts) => handleDrift(working(), {
    drifted: true,
    fingerprint: 'f',
    alert: (context, seen) => localChangesAlert(context, [
      ...Array.from({ length: 400 }, () => ({ code: ' M', file: texts.file })),
      { code: '??', file: texts.file },
      { code: 'A ', file: texts.file },
    ], seen, null),
  }, 'working-tree'),
  'packages': (texts) => handleDrift(working(), {
    drifted: true,
    fingerprint: 'f',
    alert: (context, seen) => packagesAlert(context, {
      install: ['unfinished', 'unusable'],
      packages: Array.from({ length: 400 }, () => ({ kind: 'version' as const, name: texts.pkg, installed: '1.20.0', wanted: '1.21.0' })),
      counts: '400 at another version',
    }, seen),
  }, 'dependencies'),
  'packages-waiting': (texts) => handleDrift(working(), {
    drifted: true,
    fingerprint: 'f',
    alertKind: 'packages-waiting',
    alert: (context, seen) => packagesWaitingAlert(context, {
      install: ['unfinished', 'unusable'],
      packages: Array.from({ length: 400 }, () => ({ kind: 'version' as const, name: texts.pkg, installed: '1.20.0', wanted: '1.21.0' })),
      counts: '400 at another version',
    }, { running: '26.15.0', pin: '26.15.1', direction: 'older' }, seen),
  }, 'dependencies'),
  'packages-installed': (texts) => sendPackagesInstalled({
    install: [],
    packages: [
      ...Array.from({ length: 400 }, () => ({ kind: 'version' as const, name: texts.pkg, installed: '1.20.0', wanted: '1.21.0' })),
      { kind: 'leftover' as const, name: texts.pkg },
    ],
    counts: '400 at another version',
  }),
  'package-install-failed': (texts) => sendPackageInstallFailed({
    install: ['unfinished'],
    packages: Array.from({ length: 400 }, () => ({ kind: 'version' as const, name: texts.pkg, installed: '1.20.0', wanted: '1.21.0' })),
    counts: '400 at another version',
  }, { kind: 'npm-failed', exitCode: 1, restored: true, nextTry: new Date('2026-12-01T18:30:00Z') }),
  'node': () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'alerts-'));
    fs.writeFileSync(path.join(root, '.nvmrc'), '26.14.0\n');
    const drift = detectNodeDrift(root, '26.13.1');
    fs.rmSync(root, { recursive: true, force: true });
    return handleDrift(working(), drift, 'node');
  },
  'git-pull': (texts) => handleGitOpOutcome(working(), { op: 'git pull --ff-only', success: false, message: texts.git }),
  'git-rebase': (texts) => handleGitOpOutcome(working(), { op: 'git pull --rebase --autostash', success: false, message: texts.git }),
  'git-push': (texts) => handleGitOpOutcome(working(), { op: 'git push', success: false, message: texts.git }),
  'held': (texts) => handleHeldPublications(working(), { count: 2, oldestSubject: texts.subject, oldestAuthoredAt: new Date('2026-09-22T13:45:00Z') }, new Date('2026-11-24T09:00:00Z')),
  'run-failed-once': (texts) => handleFailure(failing(0), new Error(texts.error)),
  'run-failed-twice': (texts) => handleFailure(failing(1), new Error(texts.error)),
  'run-failed-three-times': (texts) => handleFailure(failing(2), new Error(texts.error)),
  'run-still-failing': (texts) => handleFailure(failing(40), new Error(texts.error)),
  'recovered': (texts) => handleSuccess(failing(4), result(texts, false), NOTHING_PUSHED, () => ({ added: 0, changed: 0 })),
  'new-data': (texts) => handleSuccess(working(), result(texts, true), { committed: true, pushed: true }),
  'stuck-data': (texts) => handleSuccess(working(), result(texts, true), { committed: true, pushed: true, rebaseFailed: true, stoppedPartWay: true }),
  'changed-silently': (texts) => handleSilentChange(working(), texts.version),
  'publication-kept': (texts) => handleKeptPublication(working(), keptPublication('several', texts.error), () => true),
};

const KINDS = Object.keys(SEND) as AlertKind[];
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The alert's own title with what it fills in, then the machine.
function titlePattern(kind: AlertKind, host: string): RegExp {
  const title = escaped(ALERTS[kind].title).replace(/\bN$/, '\\d+').replace(/\bDATE$/, '[0-9A-Za-z-]{0,16}');
  return new RegExp(`^${title} on ${escaped(host)}$`);
}

// The name GitHub gives a heading's anchor.
function anchorOf(heading: string): string {
  return heading.toLowerCase().replace(/[^\w\- ]/g, '').replaceAll(' ', '-');
}

function readmeLines(): string[] {
  const lines: string[] = [];
  let fenced = false;
  for (const line of fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8').split(/\r?\n/)) {
    if (line.startsWith('```')) fenced = !fenced;
    else if (!fenced) lines.push(line);
  }
  return lines;
}

function readmeAnchors(): string[] {
  return assertNonEmpty(readmeLines().flatMap((line) => /^#+ (.+)$/.exec(line)?.[1] ?? []), 'README headings').map(anchorOf);
}

const COMMAND = /\b(?:sudo|runuser|su -|bash|systemctl|journalctl|npm |npx |apt |curl |rm -|mv -|chown|chmod|git (?:pull|push|status|fetch|reset|rebase) -)|\.sh\b|\/opt\/|&&|`|\$\(/;

const LINK = /:\/\/|[^\s.]\.(?!(?:csv|json|js|ts|service|timer)\b(?!\.?[\p{L}\p{N}/]))\p{L}|\d\.\d+\.\d+\.\d/u;

function holdsToTheStandard(alert: Sent, kind: AlertKind, host: string): void {
  // The machine and what is wrong, within what a phone shows, in a header that
  // can be sent.
  expect(alert.title, kind).toMatch(titlePattern(kind, host));
  expect(alert.title.length, alert.title).toBeLessThanOrEqual(60);
  for (const header of [alert.title, alert.click, alert.actions ?? '']) {
    expect(header).toMatch(/^[\x20-\x7e]*$/);
    expect(() => http.validateHeaderValue('x', header), header).not.toThrow();
  }

  // Lines of text, whole, and few enough to read and to be sent as a message.
  expect(alert.body.replaceAll('\n', ''), kind).not.toMatch(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u);
  expect(alert.body.length, alert.body).toBeLessThanOrEqual(1000);
  expect(Buffer.byteLength(alert.body), kind).toBeLessThan(4096);
  const lines = alert.body.split('\n');
  expect(lines.length, alert.body).toBeGreaterThanOrEqual(5);
  for (const line of lines) expect(line, kind).toMatch(/^\S.*[.!?]$/);
  // A conclusion, not a list: the first line is a sentence about the mirror.
  expect(lines[0], kind).toMatch(/^(?:The|A|An|Ofcom|\d+) [^;]+\.$/);
  expect(alert.body, kind).toContain(`Machine: ${host}.`);
  expect(lines.at(-1), kind).toMatch(/^Tap for the (?:steps|pull requests) on GitHub\.$/);
  expect(alert.body, kind).toMatch(/Nothing|Look|Install|Send|Put|Settle|Compare/);
  expect(alert.body, kind).not.toMatch(/undefined|NaN|Invalid|null|\[object/);
  // Nothing in it that a phone would make a link of. The systemd files' own names
  // end in no domain.
  expect(alert.body, kind).not.toMatch(LINK);
  // "Today" is a day a late reader can tell.
  expect(alert.body, kind).toMatch(/ Sent \w{3} \d+ \w{3,4} \d\d:\d\d \w+\.\n/);
  // Any clock time says its zone.
  for (const [time] of alert.body.matchAll(/\b\d\d:\d\d\b.{0,4}/g)) expect(time, alert.body).toMatch(/^\d\d:\d\d (?:GMT|BST)/);
}

describe('every alert, as it reaches a phone', { tags: ['unit'] }, () => {
  it.each(KINDS)('Alert_%s_SaysWhichMachineWhatItMeansAndWhatToDo', async (kind) => {
    await SEND[kind](ORDINARY);
    expect(sent).toHaveLength(1);
    holdsToTheStandard(sent[0], kind, 'mirror-one');
    expect(sent[0].body, kind).not.toMatch(COMMAND);
    expect(sent[0].body, kind).toMatch(/Commit: [0-9a-f]{7}\./);
    expect(sent[0].click).toBe(ALERTS[kind].link);
  });

  // Every place that quotes something is given the same hostile text. It is the
  // standard that must survive, so the words themselves are not what is checked.
  const HOSTILE: Array<[string, string]> = [
    ['Overlong', 'x'.repeat(100_000)],
    ['OverlongAndWide', String.fromCodePoint(0x1f4fb).repeat(50_000)],
    ['ControlCharacters', `a${String.fromCharCode(27)}[2J${String.fromCharCode(0)}b\r\nX-Injected: yes\n\nc`],
    ['DirectionOverride', `before${String.fromCharCode(0x202e)}after${String.fromCharCode(0x2028)}end`],
    ['NonAscii', `caf${String.fromCharCode(0xe9)} ${String.fromCharCode(0x65e5, 0x672c)}`],
    ['Empty', ''],
    ...LINKABLE.map(({ given }, i): [string, string] => [`Linkable${i}`, given]),
    ['AFailedCommand', 'Command failed: git commit -m Update\n\nmore of the message\nfatal: unable to write'],
    ['AFailedCommandWithoutAReason', 'Command failed: git push origin HEAD:refs/heads/data/x'],
  ];

  it.each(LINKABLE)('QuotedText_WhenAPhoneWouldLinkIt_IsBrokenVisibly $given', async ({ given, shown }) => {
    await SEND['run-failed-once']({ ...ORDINARY, error: given });
    expect(sent[0].body).toContain(`Reason: ${shown}`);
  });

  // Nothing may delay a tick, whatever a remote page or git prints. A pattern that
  // looks at a long run again from every place in it takes minutes at these sizes.
  const LONG: Array<[string, string]> = [
    ['Digits', '7'],
    ['Dots', '.'],
    ['DigitsAndDots', '1.'],
    ['Addresses', '192.0.2.10 '],
    ['Domains', 'example.invalid'],
    ['Urls', 'https://example.invalid/'],
    ['FileNames', 'latest.json/'],
    ['Spaces', ' '],
    ['Controls', `a${String.fromCharCode(0)}`],
    ['Lines', 'remote: noise\n'],
    ['FailedCommands', 'Command failed: git\n'],
  ];
  it.each([200_000, 4_000_000].flatMap((size) => LONG.map(([name, unit]) => ({ name, size, unit }))))(
    'AnyAlert_WhenWhatItQuotesIsVeryLong_IsWrittenAtOnceAndHoldsToTheStandard $size $name',
    async ({ size, unit }) => {
      const text = unit.repeat(Math.ceil(size / unit.length));
      const texts: Texts = { error: text, git: text, file: text, pkg: text, subject: text, date: text, callsign: text, version: text, key: text };
      for (const kind of KINDS) {
        sent = [];
        const started = performance.now();
        await SEND[kind](texts);
        // A slow machine's allowance, many times over.
        expect(performance.now() - started, kind).toBeLessThan(2000);
        holdsToTheStandard(sent[0], kind, 'mirror-one');
      }
    },
  );

  // The patterns themselves, without the cut that comes before them.
  it.each(LONG)('UnlinkingAndCleaning_WhenGivenMegabytesOf%s_TakeOneLook', (_name, unit) => {
    const text = unit.repeat(Math.ceil(4_000_000 / unit.length));
    const started = performance.now();
    const safe = unlinked(cleanText(text, Number.POSITIVE_INFINITY));
    expect(performance.now() - started).toBeLessThan(10_000);
    expect(LINK.test(safe.slice(0, 5000))).toBe(false);
    expect(LINK.test(safe.slice(-5000))).toBe(false);
  });

  it('Unlinking_HoweverLongTheGroupsOfAnAddressAre_BreaksIt', () => {
    expect(unlinked('0000192.00.0000002.00010 and 1.2.3.4.5')).toBe('0000192[.]00[.]0000002[.]00010 and 1[.]2[.]3[.]4[.]5');
    expect(unlinked(`${'9'.repeat(500)}.1.2.3`)).toMatch(/9\[\.\]1\[\.\]2\[\.\]3$/);
    expect(unlinked('1.20.0, 1..2..3..4, and 26.14.0.')).toBe('1.20.0, 1..2..3..4, and 26.14.0.');
  });

  // The text is cut before it is made safe and again after, and neither cut may
  // leave a link that the whole would not have had. Every cut there can be, with
  // text ahead of it that cleaning shrinks and text that it does not.
  it('QuotedText_WhereverItIsCut_IsLeftWithNoLink', async () => {
    const tails = ['https://example.invalid/x', 'www.example.invalid', '192.0.2.10', 'latest.json.example', 'x.csv.example/a'];
    const pads = ['x', ' ', String.fromCharCode(0), 'a ', `${String.fromCodePoint(0x1f4fb)}`];
    let cutInside = 0;
    for (const tail of tails) {
      for (const pad of pads) {
        for (const limit of [200, 800]) {
          for (let ahead = limit - tail.length - 4; ahead <= limit + 1; ahead += 1) {
            sent = [];
            await SEND['run-failed-once']({ ...ORDINARY, error: `${pad.repeat(Math.floor(ahead / pad.length))}${tail} and more`.padEnd(2000, 'y') });
            expect(sent[0].body, `${JSON.stringify(pad)} ${ahead} ${tail}`).not.toMatch(LINK);
            const shown = sent[0].body.split('\n')[1];
            if (shown.endsWith('...') && !shown.includes('and more') && shown.includes(tail.slice(0, 3))) cutInside += 1;
          }
        }
      }
    }
    // Both cuts did fall inside what would have been a link.
    expect(cutInside).toBeGreaterThan(50);
  });

  it('QuotedText_WhenItIsAFailedCommand_GivesTheReasonAndNotTheCommand', async () => {
    await SEND['run-failed-once']({ ...ORDINARY, error: 'Command failed: git commit -m Update\n\nmore of the message\nfatal: unable to write' });
    await SEND['run-failed-once']({ ...ORDINARY, error: 'Command failed: git push origin HEAD:refs/heads/data/x' });
    await SEND['git-push']({ ...ORDINARY, git: 'Command failed: git push origin HEAD:refs/heads/data/x' });
    expect(sent.map(({ body }) => body.split('\n')[1])).toEqual([
      'Reason: fatal: unable to write.',
      'Reason: a command failed and gave no reason.',
      'Git says: a command failed and gave no reason.',
    ]);
  });

  it.each(HOSTILE)('AnyAlert_WhenWhatItQuotesIs%s_StillHoldsToTheStandard', async (_name, text) => {
    const texts: Texts = { error: text, git: text, file: text, pkg: text, subject: text, date: text, callsign: text, version: text, key: text };
    for (const kind of KINDS) {
      sent = [];
      await SEND[kind](texts);
      expect(sent, kind).toHaveLength(1);
      holdsToTheStandard(sent[0], kind, 'mirror-one');
      expect(sent[0].click, kind).toBe(ALERTS[kind].link);
      expect(sent[0].actions ?? '', kind).not.toContain('example.invalid');
    }
  });

  it.each([
    ['', 'unnamed host'],
    ['   ', 'unnamed host'],
    ['---', 'unnamed host'],
    [String.fromCharCode(0x65e5, 0x672c), 'unnamed host'],
    [`m${String.fromCharCode(0xef)}rror`, 'mirror'],
    ['mirror-one.home.example', 'mirror-one'],
    ['192.0.2.10', '192-0-2-10'],
    ['9.example', '9-example'],
    [`mirror\r\nX-Injected: yes`, 'mirror-X-Injected-yes'],
    ['localhost', 'localhost'],
    ['a-long-name-for-a-small-box', 'a-long-name-for-a-smal...'],
    ['h'.repeat(5000), `${'h'.repeat(22)}...`],
  ])('AnyAlert_WhenTheMachineIsCalled %j_IsStillNamedWithinTheTitle', async (name, shown) => {
    expect(hostLabel(name)).toBe(shown);
    vi.mocked(os.hostname).mockReturnValue(name);
    for (const kind of KINDS) {
      sent = [];
      await SEND[kind](ORDINARY);
      holdsToTheStandard(sent[0], kind, shown);
    }
  });

  it('AnyAlert_WhenTheMachineCannotSayItsName_IsStillSent', async () => {
    vi.mocked(os.hostname).mockImplementation(() => { throw new Error('no name'); });
    await SEND.node(ORDINARY);
    expect(sent[0].title).toBe('Wrong Node version on unnamed host');
  });

  // Every part of it as long as it can be: what is cut is the middle, and never
  // what to do, the machine, or where to tap.
  it('PackageAlert_WithEverythingAtItsLongest_KeepsItsLastLines', async () => {
    const name = 'n'.repeat(300);
    const version = `999999999.999999999.999999999-${'9'.repeat(60)}`;
    const kinds = ['version', 'missing', 'unreadable', 'archive', 'leftover'] as const;
    vi.mocked(os.hostname).mockReturnValue('h'.repeat(200));
    await handleDrift(working(), {
      drifted: true,
      fingerprint: 'f',
      alert: (context, seen) => packagesAlert(context, {
        install: ['absent', 'unfinished', 'unusable'],
        packages: Array.from({ length: 5000 }, (_, i) => ({ kind: kinds[i % 5], name, installed: version, wanted: version })),
        counts: '1000 at another version, 1000 missing, 1000 unreadable, 1000 from another archive',
      }, seen),
    }, 'dependencies');
    holdsToTheStandard(sent[0], 'packages', `${'h'.repeat(22)}...`);
    expect(sent[0].body).toContain('...\nThe next run cannot start without them.');
    expect(sent[0].body).toContain('\nInstall before the next fetch window.');
    expect(sent[0].body).toContain('\nFirst seen ');
  });

  it('LocalChanges_WhenTheyCannotBeListed_SayThatAndAskForALookToday', async () => {
    await handleDrift(working(), { drifted: true, fingerprint: 'f', alert: (context, seen) => localChangesAlert(context, null, seen, null) }, 'working-tree');
    holdsToTheStandard(sent[0], 'local-changes', 'mirror-one');
    expect(sent[0].body).toMatch(/^The files that are not as merged on GitHub could not be listed\.\n/);
    expect(sent[0].body).toContain('Look today');
  });

  it.each([
    [{ kind: 'elsewhere' } as const, 'The checkout is not on the main branch.'],
    [{ kind: 'unfinished', operation: 'cherry-pick or revert' } as const, 'The checkout has an unfinished cherry-pick or revert.'],
    [{ kind: 'unknown' } as const, 'The checkout\'s branch could not be read.'],
  ])('LocalChanges_WhenTheCheckoutIsNotReadyForAPublication_SaySoFirst %j', async (checkout, first) => {
    await handleDrift(working(), { drifted: true, fingerprint: 'f', alert: (context, seen) => localChangesAlert(context, [{ code: '??', file: 'archive/2026-07-06/raw.csv' }], seen, checkout) }, 'working-tree');
    holdsToTheStandard(sent[0], 'local-changes', 'mirror-one');
    expect(sent[0].body.split('\n').slice(0, 3)).toEqual([first, '1 file in it is not as committed.', 'The next publication would not be committed. 1 file under archive is not committed, and may be the only copy of a publication.']);
  });

  it('LocalChanges_WhenACommittedArchiveFileIsChangedOrDeleted_GiveTheRightReason', async () => {
    const files = [{ code: ' D', file: 'archive/2026-06-23/raw.csv' }, { code: 'M ', file: 'archive/2026-06-23/meta.json' }];
    await handleDrift(working(), { drifted: true, fingerprint: 'f', alert: (context, seen) => localChangesAlert(context, files, seen, null) }, 'working-tree');
    expect(sent[0].body).toContain('2 files already committed under archive are changed or deleted, and the next publication would carry that.');
    expect(sent[0].body).not.toContain('only copy');
    expect(sent[0].body).toContain('Look today');
  });

  it('Recovery_WhenACommittedArchiveFileIsChanged_IsNotCalledTheOnlyCopy', async () => {
    await handleSuccess(failing(1), result(ORDINARY, false), NOTHING_PUSHED, () => ({ added: 0, changed: 1 }));
    expect(sent[0].body).toContain('1 file already committed under archive is changed or deleted, and the next publication would carry that.');
    expect(sent[0].body).toContain('Look today');
    expect(sent[0].body).not.toMatch(/only copy|Nothing to do/);
  });

  it('SeveralAlerts_InOneTick_EachStandAlone', async () => {
    const state = working();
    await SEND['service-files'](ORDINARY);
    await handleGitOpOutcome(state, { op: 'git pull --rebase --autostash', success: false, message: ORDINARY.git });
    await handleGitOpOutcome(state, { op: 'git push', success: false, message: 'error: failed to push some refs' });
    await SEND.node(ORDINARY);
    expect(sent.map(({ title }) => title)).toEqual([
      'Service files out of date on mirror-one',
      'Git rebase failing on mirror-one',
      'Git push failing on mirror-one',
      'Wrong Node version on mirror-one',
    ]);
    for (const { body } of sent) expect(body).toContain('Machine: mirror-one.');
  });

  // The means of noticing a command, shown to work on those alerts once gave.
  it('CommandCheck_OnCommandsAlertsOnceGave_WouldFailThem', () => {
    for (const text of [
      'on the LXC as root: sudo bash docs/setup/update-service.sh',
      "su -s /bin/bash - user -c 'cd somewhere && git status'",
      'Check: journalctl -u some.service',
      'run npm ci',
    ]) expect(text).toMatch(COMMAND);
  });

  it('Alert_WhenItCannotBeWritten_IsSentWithLessAndCostsTheTickNothing', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const state = working();
    await handleDrift(state, { drifted: true, fingerprint: 'f', alert: () => { throw new Error('bad wording'); } }, 'dependencies');
    expect(sent).toHaveLength(1);
    holdsToTheStandard(sent[0], 'packages', 'mirror-one');
    for (const kind of KINDS) {
      const { title, body } = fallbackAlert(kind, { now: new Date(), host: 'mirror-one', commit: null }, ALERTS[kind].priority);
      expect(title, kind).not.toMatch(/\bN\b|\bDATE\b/);
      expect(body, kind).toContain({ low: 'Look when you can.', default: 'Look within two days.', high: 'Look today.' }[ALERTS[kind].priority]);
      expect(body, kind).not.toContain('The mirror itself goes on');
    }
    expect(sent[0].click).toBe(ALERTS.packages.link);
    expect(state.lastDependencyDriftFingerprint).toBe('f');
    expect(warn.mock.calls.flat().join()).toContain('bad wording');
  });

  it('Alert_WhenNtfyCannotBeReached_CostsTheTickNothing', async () => {
    vi.spyOn(logger, 'warn').mockImplementation(() => {});
    vi.spyOn(axios, 'post').mockRejectedValue(new Error('no route'));
    for (const kind of KINDS) await expect(SEND[kind](ORDINARY), kind).resolves.toBeUndefined();
  });
});

describe('what particular alerts say', { tags: ['unit'] }, () => {
  it('NodeAlert_WhenTheHostIsBehind_SaysBothVersionsAndWhoInstallsIt', async () => {
    await SEND.node(ORDINARY);
    expect(sent[0].body).toContain('The mirror is running Node 26.13.1, older than the 26.14.0 merged on GitHub.');
    expect(sent[0].body).toContain("Nothing to do today: the host's configuration management installs 26.14.0 when it next runs.");
    expect(sent[0].body).toContain('Whether this is a security matter is not known here.');
  });

  it('RunFailure_WithinAWindow_SaysWhenItTriesAgain', async () => {
    vi.setSystemTime(new Date('2026-12-01T18:02:00Z'));
    await SEND['run-failed-once'](ORDINARY);
    expect(sent[0].priority).toBe('2');
    expect(sent[0].body).toMatch(/Nothing to do yet: you are told if it fails again\. It tries again by itself every 5 minutes until \w{3} \d+ \w{3,4} \d\d:15 \S+, then from \w{3} \d+ \w{3,4} \d\d:45 \S+\./);
    expect(sent[0].body).toContain('Last worked Tue 1 Dec 10:02 GMT.');
  });

  it('RunFailure_OnTheLastTickOfAWindow_PromisesNothingBeforeTheNextWindow', async () => {
    vi.setSystemTime(new Date('2026-12-01T18:14:00Z'));
    await SEND['run-failed-once'](ORDINARY);
    expect(sent[0].body).toMatch(/It tries again by itself from \w{3} \d+ \w{3,4} \d\d:45 \S+\./);
    expect(sent[0].body).not.toContain('every 5 minutes');
  });

  it('RunFailure_ThroughAStreak_RaisesItsPriorityThenRemindsDaily', async () => {
    const state = working();
    const start = Date.now();
    for (let hour = 0; hour < 60; hour += 1) {
      vi.setSystemTime(start + hour * 3_600_000);
      await handleFailure(state, new Error('down'));
    }
    expect(sent.map(({ priority, title }) => `${priority} ${title}`)).toEqual([
      '2 Mirror run failed once on mirror-one',
      '3 Mirror run failed twice on mirror-one',
      '4 Mirror run failed 3 times on mirror-one',
      '4 Mirror run still failing on mirror-one',
      '4 Mirror run still failing on mirror-one',
    ]);
    await handleSuccess(state, result(ORDINARY, false), NOTHING_PUSHED);
    expect(sent.at(-1)).toMatchObject({ priority: '4', title: 'Mirror working again on mirror-one' });
    expect(sent.at(-1)?.body).toMatch(/after 60 failures in a row\.\n/);
  });

  it('RunFailure_WhenTheStoredTimesAreUnreadable_IsStillSentWithoutThem', async () => {
    for (const odd of ['not a time', 12, null, {}]) {
      sent = [];
      await handleFailure({ consecutiveFailures: 9, lastErrorNotifiedAt: odd, lastSuccessAt: odd } as unknown as NotifyState, new Error('down'));
      expect(sent, JSON.stringify(odd)).toHaveLength(1);
      expect(sent[0].body).not.toContain('Last worked');
    }
  });

  it('GitPullAlert_WhenAPublicationMayBeHoldingItUp_SaysMergingItClearsIt', async () => {
    await SEND['git-pull'](ORDINARY);
    expect(sent[0].body).toContain('merging it clears this');
    sent = [];
    await SEND['git-pull']({ ...ORDINARY, git: 'fatal: Could not read from remote repository.' });
    expect(sent[0].body).not.toContain('merging it');
  });

  it('GitAlert_WhenItPersists_SaysWhenItBeganAndClearsSilently', async () => {
    const state = working();
    const failure = { op: 'git pull --ff-only', success: false, message: 'fatal: no' } as const;
    const start = new Date('2026-12-01T09:00:00Z').getTime();
    vi.setSystemTime(start);
    await handleGitOpOutcome(state, failure);
    vi.setSystemTime(start + 24 * 3_600_000);
    await handleGitOpOutcome(state, failure);
    expect(sent).toHaveLength(2);
    expect(sent[1].body).toContain('First seen Tue 1 Dec 09:00 GMT.');
    await handleGitOpOutcome(state, { op: 'git pull --ff-only', success: true });
    expect(state).toEqual(working());
    expect(sent).toHaveLength(2);
  });

  it('GitPushAlert_WhenGitPrintsPages_QuotesOneLineOfThem', async () => {
    const pages = `${'remote: some noise\n'.repeat(5000)}error: failed to push some refs\nhint: and more\n`;
    await SEND['git-push']({ ...ORDINARY, git: pages });
    expect(sent[0].body).toContain('Git says: error: failed to push some refs.\n');
    expect(sent[0].body).not.toMatch(/noise|hint/);
  });

  it('NewData_SaysWhetherItReachedGitHub', async () => {
    for (const [git, kind, first] of [
      [{ committed: true, pushed: true }, 'new-data', 'Ofcom published new callsign data'],
      [{ committed: true, pushed: true, rebaseFailed: true }, 'new-data', 'Ofcom published new callsign data'],
      [{ committed: true, pushed: false, pushError: 'no' }, 'stuck-data', 'A new Ofcom publication is not on GitHub: it could not be sent.'],
      [{ committed: false, pushed: false }, 'stuck-data', 'A new Ofcom publication is not on GitHub: it was not committed.'],
      [{ committed: true, pushed: true, rebaseFailed: true, stoppedPartWay: false, conflicted: true }, 'new-data', 'Ofcom published new callsign data'],
      [{ committed: true, pushed: false, rebaseFailed: true, stoppedPartWay: true }, 'stuck-data', 'A new Ofcom publication is not on GitHub: git stopped part way.'],
    ] as const) {
      sent = [];
      await handleSuccess(working(), result(ORDINARY, true), git);
      expect(sent).toHaveLength(1);
      holdsToTheStandard(sent[0], kind, 'mirror-one');
      expect(sent[0].priority).toBe('4');
      const lines = sent[0].body.split('\n');
      expect(lines[0]).toMatch(new RegExp(`^${escaped(first)}`));
      expect(lines.indexOf('Since 2026-06-23: 1,200 added, 7 removed, 41 changed.')).toBeGreaterThan(0);
      expect(sent[0].body.includes('It is on GitHub'), first).toBe(kind === 'new-data');
      expect(sent[0].title).toBe(`${kind === 'new-data' ? 'New Ofcom data' : 'Publication stuck'} 2026-09-22 on mirror-one`);
    }
  });

  // A publication that adds a column changes every record. The alert keeps the
  // records whose values changed apart from those that differ only in that, so
  // neither figure hides the other.
  const withColumns = (columns: { columnSetChangedOnly?: number; columnsAdded?: string[]; columnsRemoved?: string[] }): Parameters<typeof handleSuccess>[1] => {
    const ordinary = result(ORDINARY, true);
    return { ...ordinary, diffSummary: { currentRecordCount: 102_345, ...ordinary.diffSummary, ...columns } };
  };
  const columnLines = (): string[] => sent[0].body.split('\n').filter((line) => /column/.test(line));

  it('NewData_WhenThePublicationGainedAColumn_SaysHowManyRecordsDifferOnlyInThat', async () => {
    await handleSuccess(working(), withColumns({ columnSetChangedOnly: 151_795, columnsAdded: [ORDINARY.callsign], columnsRemoved: [] }), { committed: true, pushed: true });
    holdsToTheStandard(sent[0], 'new-data', 'mirror-one');
    const lines = sent[0].body.split('\n');
    const since = lines.indexOf('Since 2026-06-23: 1,200 added, 7 removed, 41 changed.');
    expect(since).toBeGreaterThan(0);
    expect(lines[since + 1]).toBe('The file gained 1 column: 151,795 more records differ only in that.');
  });

  it('NewData_WhenThePublicationLostOrBothGainedAndLostColumns_SaysWhich', async () => {
    await handleSuccess(working(), withColumns({ columnSetChangedOnly: 9, columnsAdded: [], columnsRemoved: ['a', 'b'] }), { committed: true, pushed: true });
    expect(columnLines()).toEqual(['The file lost 2 columns: 9 more records differ only in that.']);
    sent = [];
    await handleSuccess(working(), withColumns({ columnSetChangedOnly: 1, columnsAdded: ['c'], columnsRemoved: ['a', 'b'] }), { committed: true, pushed: true });
    expect(columnLines()).toEqual(['The file gained 1 column and lost 2 columns: 1 more record differs only in that.']);
  });

  it('NewData_WhenTheColumnsAreThePreviousOnes_SaysNothingAboutColumns', async () => {
    await handleSuccess(working(), withColumns({ columnSetChangedOnly: 0, columnsAdded: [], columnsRemoved: [] }), { committed: true, pushed: true });
    expect(columnLines()).toEqual([]);
    expect(sent[0].body).toContain('Since 2026-06-23: 1,200 added, 7 removed, 41 changed.');
  });

  it('NewData_WhenTheColumnsOfAnEmptyPublicationAreNotKnown_SaysNothingAboutColumns', async () => {
    await handleSuccess(working(), withColumns({ columnSetChangedOnly: 0 }), { committed: true, pushed: true });
    expect(columnLines()).toEqual([]);
  });

  it('NewData_WhenAColumnNameIsHostile_QuotesNoneOfIt', async () => {
    // Column names are the publisher's text. The alert counts them and never
    // shows them.
    const name = `see https://columns.test/x${String.fromCharCode(27)}[2J`;
    await handleSuccess(working(), withColumns({ columnSetChangedOnly: 3, columnsAdded: [name], columnsRemoved: [] }), { committed: true, pushed: true });
    holdsToTheStandard(sent[0], 'new-data', 'mirror-one');
    expect(sent[0].body).not.toMatch(/columns\.test|2J/);
    expect(columnLines()).toEqual(['The file gained 1 column: 3 more records differ only in that.']);
  });

  it('NewData_WhenOfcomsDateCouldNotBeRead_SaysSoAndWhatItIsFiledUnder', async () => {
    const line = 'No date could be read from Ofcom\'s page, so it is filed under the day it was fetched. Look at the page.';
    await handleSuccess(working(), { ...result(ORDINARY, true), ofcomReportedUpdate: undefined }, { committed: true, pushed: true });
    holdsToTheStandard(sent[0], 'new-data', 'mirror-one');
    expect(sent[0].body.split('\n')).toContain(line);
    sent = [];
    await handleSuccess(working(), result(ORDINARY, true), { committed: true, pushed: true });
    expect(sent[0].body).not.toContain(line);
  });

  it('NewData_WhenItsCallsignColumnWasFoundByItsValues_SaysSoAndThatItsShapeIsNew', async () => {
    await handleSuccess(working(), { ...result(ORDINARY, true), callsignColumnIdentifiedBy: 'values' }, { committed: true, pushed: true });
    holdsToTheStandard(sent[0], 'new-data', 'mirror-one');
    expect(sent[0].body.split('\n')).toContain('No column title was recognised: the callsign column was found by its values. Look that the figures are sensible.');
  });

  it('NewData_WhenItsCallsignColumnWasFoundByItsTitle_SaysNothingAboutHowItWasFound', async () => {
    await handleSuccess(working(), { ...result(ORDINARY, true), callsignColumnIdentifiedBy: 'title' }, { committed: true, pushed: true });
    expect(sent[0].body).not.toMatch(/by its values/);
  });

  // A publication whose callsign column could not be determined: kept, not
  // processed, and said once. The whole text is held, because it is what a
  // person acts on months after anybody last read the code.
  it('KeptPublication_WhenNoCallsignColumnCouldBeDetermined_SaysKeptNotProcessedWhyWhereAndWhatIsNeeded', async () => {
    await handleKeptPublication(working(), keptPublication('none'), () => true);
    holdsToTheStandard(sent[0], 'publication-kept', 'mirror-one');
    expect(sent[0].priority).toBe('4');
    expect(sent[0].title).toBe('Publication kept, not processed on mirror-one');
    expect(sent[0].body.split('\n')).toEqual([
      'Ofcom published a file that was kept and not processed.',
      'No callsign column could be determined in it.',
      'The file is whole on GitHub, on a branch of its own, and on the host.',
      'The archive and the site still hold the last good data.',
      'Look within the week: new processing rules are needed for this file. It is not downloaded again until the file or the rules change.',
      'Kept Tue 1 Dec 12:30 GMT.',
      expect.stringMatching(/^Machine: mirror-one\. Commit: [0-9a-f]{7}\. Sent Tue 1 Dec 12:30 GMT\.$/),
      'Tap for the steps on GitHub.',
    ]);
  });

  it('KeptPublication_WhenMoreThanOneColumnCouldBeTheCallsignColumn_SaysThat', async () => {
    await handleKeptPublication(working(), keptPublication('several'), () => true);
    holdsToTheStandard(sent[0], 'publication-kept', 'mirror-one');
    expect(sent[0].body.split('\n')[1]).toBe('More than one of its columns could be the callsign column, and nothing says which.');
  });

  it('KeptPublication_WhenItHoldsAByteNobodyHasReviewed_SaysThatItCouldNotBeRead', async () => {
    await handleKeptPublication(working(), keptPublication('unreadable'), () => true);
    holdsToTheStandard(sent[0], 'publication-kept', 'mirror-one');
    expect(sent[0].priority).toBe('4');
    expect(sent[0].body.split('\n')[1]).toBe('It holds a character the mirror cannot read, and nothing says which character it is.');
  });

  it('KeptPublication_WhenItCouldNotBeSentToGitHub_SaysItIsOnTheHostOnly', async () => {
    const state = working();
    await handleKeptPublication(state, keptPublication('none'), () => false);
    holdsToTheStandard(sent[0], 'publication-kept', 'mirror-one');
    expect(sent[0].body.split('\n')[2]).toBe('The file is whole on the host only: sending it to GitHub failed, and is tried again.');
    expect(state.keptPublication).toMatchObject({ sent: false });
  });

  it('KeptPublication_WhenTheSameBytesAreRefusedAgain_SaysNothingMore', async () => {
    const state = working();
    await handleKeptPublication(state, keptPublication('none'), () => true);
    await handleKeptPublication(state, keptPublication('none'), () => { throw new Error('sent a second time'); });
    expect(sent).toHaveLength(1);
  });

  it('KeptPublication_WhenTheDetailIsHostile_QuotesNoneOfIt', async () => {
    // The alert is written from the reason alone. The detail is in the log and
    // in the kept record.
    const kept = keptPublication('none', `see https://columns.test/x${String.fromCharCode(27)}[2J`);
    await handleKeptPublication(working(), kept, () => true);
    holdsToTheStandard(sent[0], 'publication-kept', 'mirror-one');
    expect(sent[0].body).not.toMatch(/columns\.test|2J/);
  });

  // GitHub holds the checks of a pull request a workflow opened (ADR 0002, update
  // of 2026-12-01), so a publication does not land without anybody.
  it('NewData_WhenOnGitHub_AsksForTheApprovalItWaitsFor', async () => {
    await SEND['new-data'](ORDINARY);
    expect(sent[0].body).not.toMatch(/Nothing to do|opens and merges by itself/);
    expect(sent[0].body).toContain('the site does not show it until its pull request is merged.');
    expect(sent[0].body).toContain('Nothing urgent. When the pull request appears, usually within hours, open it and choose "Approve workflows to run".');
    expect(sent[0].body).toContain('GitHub documents that it holds the checks until somebody does, and has been seen to.');
    expect(sent[0].body).toContain('It then merges by itself if they pass and it changes only data.');
    expect(sent[0].click).toBe('https://github.com/MysterAitch/amateur-callsigns-file-watch/pulls');
  });

  it('HeldPublication_SaysFirstToLookForARunWaitingForApproval', async () => {
    await SEND.held(ORDINARY);
    const action = sent[0].body.split('\n').find((line) => line.startsWith('Look ')) ?? '';
    expect(action).toMatch(/^Look today\. First look for a pull request waiting for "Approve workflows to run": a run that waits over 30 days fails\. Or its checks failed, or it was never pushed\./);
  });

  it('HeldPublication_ThroughItsHandler_KeepsItsPriorities', async () => {
    const held = { count: 1, oldestSubject: ORDINARY.subject, oldestAuthoredAt: new Date('2026-11-01T12:00:00Z') };
    await handleHeldPublications(working(), held, new Date('2026-11-02T12:00:00Z'));
    await handleHeldPublications(working(), held, new Date('2026-11-04T12:00:00Z'));
    expect(sent.map(({ priority, title }) => `${priority} ${title}`)).toEqual([
      '3 Publication not live, day 1 on mirror-one',
      '4 Publication not live, day 3 on mirror-one',
    ]);
  });
});

describe('the README the alerts lead to', { tags: ['unit'] }, () => {
  it('AlertLinks_LeadToOneRealHeadingEachOrToAFixedPage', () => {
    const anchors = readmeAnchors();
    for (const kind of KINDS) {
      const { link } = ALERTS[kind];
      if (link.startsWith(`${README_URL}#`)) {
        const anchor = link.slice(README_URL.length + 1);
        expect(anchors.filter((candidate) => candidate === anchor), `${kind}: #${anchor}`).toHaveLength(1);
      } else {
        expect(link, kind).toBe('https://github.com/MysterAitch/amateur-callsigns-file-watch/pulls');
      }
    }
  });

  it('ReadmeLinks_WithinThePage_LeadToRealHeadings', () => {
    const anchors = readmeAnchors();
    const links = readmeLines().flatMap((line) => [...line.matchAll(/\]\(#([^)]+)\)/g)].map(([, anchor]) => anchor));
    for (const anchor of assertNonEmpty(links, 'links within the README')) expect(anchors, anchor).toContain(anchor);
  });

  // The row for an alert: its title, what it means, what to do, and how urgent.
  function rows(): string[][] {
    const lines = readmeLines();
    const start = lines.indexOf('### Notifications');
    const end = lines.findIndex((line, i) => i > start && line.startsWith('### '));
    return assertNonEmpty(
      lines.slice(start, end).filter((line) => line.startsWith('| ')).map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim())),
      'rows of the Notifications table',
    ).slice(1);
  }

  function failureUnitTitle(): string {
    const unit = fs.readFileSync(path.join(REPO_ROOT, 'docs/systemd/amateur-callsigns-mirror-notify-failure.service'), 'utf8');
    const title = /"Title: (.+) on \$\(hostname\)"/.exec(unit)?.[1];
    if (title === undefined) throw new Error('the failure unit gives no title');
    return title;
  }

  it('NotificationsTable_HasOneRowForEveryAlertAndNoOther', () => {
    const titles = rows().map(([title]) => title);
    expect([...titles].sort()).toEqual([...KINDS.map((kind) => ALERTS[kind].title), failureUnitTitle()].sort());
    for (const row of rows()) {
      expect(row, row[0]).toHaveLength(4);
      for (const cell of row) expect(cell, row[0]).not.toBe('');
    }
  });

  it('NotificationsTable_GivesEachAlertsPriorityAndLeadsWhereItDoes', () => {
    for (const kind of KINDS) {
      const { title, priority, link } = ALERTS[kind];
      const row = rows().find(([name]) => name === title) ?? [];
      expect(row[3], title).toMatch(new RegExp(`^${priority.toUpperCase()}\\b`));
      const target = link.startsWith(README_URL) ? link.slice(README_URL.length) : link;
      expect(row[2], title).toContain(`](${target})`);
    }
  });
});
