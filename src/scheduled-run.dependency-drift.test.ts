import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import { isBuiltin } from 'module';
import os from 'os';
import * as path from 'path';
import axios from 'axios';
import { detectDependencyDrift, handleDrift, type NotifyState } from './scheduled-run.ts';

// What reaches the operator's phone when a merged dependency update has been
// pulled to the host but not installed. Nothing leaves the process: the post is
// intercepted, and the topic URL is a placeholder.

interface Sent {
  priority: string;
  title: string;
  click: string | undefined;
  body: string;
}

interface Installed {
  version: string;
  dev?: boolean;
  optional?: boolean;
  devOptional?: boolean;
}

let root: string;
let sent: Sent[];

function writeJson(relative: string, value: unknown): void {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
}

function lock(packages: Record<string, Installed>): void {
  writeJson('package-lock.json', { packages });
}

function install(packages: Record<string, Installed>): void {
  for (const [key, { version }] of Object.entries(packages)) writeJson(`${key}/package.json`, { version });
  writeJson('node_modules/.package-lock.json', { packages });
}

function lockAxiosAt(version: string): void {
  lock({ 'node_modules/axios': { version } });
}

function installAxiosAt(version: string): void {
  install({ 'node_modules/axios': { version } });
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'dependency-drift-'));
  sent = [];
  vi.stubEnv('NTFY_TOPIC_URL', 'https://ntfy.example.com/topic');
  vi.spyOn(os, 'hostname').mockReturnValue('mirror-one');
  vi.spyOn(axios, 'post').mockImplementation((_url, body, config) => {
    const headers = config?.headers as Record<string, string>;
    sent.push({ priority: headers.Priority, title: headers.Title, click: headers.Click, body: String(body) });
    return Promise.resolve({});
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  fs.rmSync(root, { recursive: true, force: true });
});

async function tick(state: NotifyState): Promise<void> {
  await handleDrift(state, detectDependencyDrift(root), 'dependencies');
}

const hoursAgo = (hours: number): string => new Date(Date.now() - hours * 3_600_000).toISOString();

describe('dependency drift on a scheduled tick', { tags: ['unit'] }, () => {
  it('DependencyDrift_WhenAMergedFixIsPulledButNotInstalled_SendsOneLowAlertNamingTheHostThePackageAndTheSteps', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T16:30:00Z'));
    lockAxiosAt('1.21.0');
    installAxiosAt('1.20.0');
    await tick({ consecutiveFailures: 0 });

    expect(sent).toHaveLength(1);
    expect(sent[0].priority).toBe('2');
    expect(sent[0].title).toBe('Package install needed on mirror-one');
    expect(sent[0].click).toBe('https://github.com/MysterAitch/amateur-callsigns-file-watch/blob/main/README.md#install-packages');
    expect(sent[0].body).toContain('axios from 1.20.0 to 1.21.0');
    expect(sent[0].body).toContain('First seen Tue 1 Dec 16:30 GMT.');
    expect(sent[0].body).not.toMatch(/runuser|sudo|bash|npm /);
  });

  it('DependencyDrift_WhenReported_SaysNotToInstallDuringTheNextFetch', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    lockAxiosAt('1.21.0');
    installAxiosAt('1.20.0');
    vi.setSystemTime(new Date('2026-12-01T12:30:00Z'));
    await tick({ consecutiveFailures: 0 });
    expect(sent[0].body).toMatch(/Nothing urgent: install when convenient\. Not while a fetch window is open: the first after this was sent is \w{3} \d+ \w{3,4} \d\d:45 \S+ to \d\d:15 \w+\./);

    vi.setSystemTime(new Date('2026-12-01T14:05:00Z'));
    await tick({ consecutiveFailures: 0 });
    expect(sent[1].body).toMatch(/A fetch window is open until \w{3} \d+ \w{3,4} \d\d:15 \w+: wait until it closes\./);
    expect(sent[1].body).toContain('Whether this is a security matter is not known here.');
  });

  it('DependencyDrift_WhenUnchangedOverADayOfTicks_IsReportedOnceThenAgainAfter24HoursWithWhenItBegan', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    lockAxiosAt('1.21.0');
    installAxiosAt('1.20.0');
    const state: NotifyState = { consecutiveFailures: 0 };
    const start = new Date('2026-11-29T12:00:00Z').getTime();
    for (let minute = 0; minute < 24 * 60; minute += 5) {
      vi.setSystemTime(start + minute * 60_000);
      await tick(state);
    }
    expect(sent).toHaveLength(1);

    vi.setSystemTime(start + 24 * 3_600_000);
    await tick(state);
    expect(sent).toHaveLength(2);
    expect(sent[1].body).toContain('First seen Sun 29 Nov 12:00 GMT.');
  });

  it('DependencyDrift_WhenASecondUpdateArrivesWithinTheDay_IsReportedAtOnce', async () => {
    lockAxiosAt('1.21.0');
    installAxiosAt('1.20.0');
    const state: NotifyState = { consecutiveFailures: 0 };
    await tick(state);
    lockAxiosAt('1.21.1');
    await tick(state);
    expect(sent).toHaveLength(2);
    expect(sent[1].body).toContain('axios from 1.20.0 to 1.21.1');
  });

  it('DependencyDrift_OnceInstalled_ClearsSilentlyAndTheSameDriftAlertsAfresh', async () => {
    lockAxiosAt('1.21.0');
    installAxiosAt('1.20.0');
    const state: NotifyState = { consecutiveFailures: 0 };
    await tick(state);

    installAxiosAt('1.21.0');
    await tick(state);
    expect(sent).toHaveLength(1);
    expect(state).toEqual({ consecutiveFailures: 0 });

    installAxiosAt('1.20.0');
    await tick(state);
    expect(sent).toHaveLength(2);
  });

  it('DependencyDrift_WhenPackagesMatch_SendsNothing', async () => {
    lockAxiosAt('1.20.0');
    installAxiosAt('1.20.0');
    const state: NotifyState = { consecutiveFailures: 0 };
    await tick(state);
    expect(sent).toEqual([]);
    expect(state).toEqual({ consecutiveFailures: 0 });
  });

  it('DependencyDrift_WhenTheLockfileCannotBeRead_SendsNothingAndKeepsWhatWasKnown', async () => {
    lockAxiosAt('1.21.0');
    installAxiosAt('1.20.0');
    const state: NotifyState = { consecutiveFailures: 0 };
    await tick(state);
    const known = { ...state };

    fs.writeFileSync(path.join(root, 'package-lock.json'), '{"packages":');
    await tick(state);
    expect(sent).toHaveLength(1);
    expect(state).toEqual(known);
  });

  it('DependencyDrift_WhenHundredsOfPackagesDiffer_CountsThemFirstAndNamesThree', async () => {
    const keys = Array.from({ length: 300 }, (_, i) => `node_modules/package-${String(i).padStart(3, '0')}`);
    lock(Object.fromEntries(keys.map((key) => [key, { version: '2.0.0' }])));
    install(Object.fromEntries(keys.map((key) => [key, { version: '1.0.0' }])));
    await tick({ consecutiveFailures: 0 });
    expect(sent[0].body).toMatch(/^300 packages the mirror uses differ from the ones merged on GitHub: 300 at another version\.\n/);
    expect(sent[0].body).toContain('package-002 from 1.0.0 to 2.0.0, and 297 more');
    expect(sent[0].body).not.toContain('package-003');
    expect(sent[0].body.length).toBeLessThan(1000);
  });

  it('DependencyDrift_WhenInstalledFilesHoldTextNpmWouldNeverWrite_SendsNoneOfIt', async () => {
    const unusable = [`1.20.0${String.fromCharCode(27)}[2J`, '1.20.0\nTo fix, run this', `1.20.0-${'a'.repeat(5000)}`, 12, null];
    for (const version of unusable) {
      sent = [];
      lockAxiosAt('1.20.0');
      installAxiosAt('1.20.0');
      writeJson('node_modules/axios/package.json', { version });
      await tick({ consecutiveFailures: 0 });
      expect(sent, String(version)).toHaveLength(1);
      expect(sent[0].body).toMatch(/^1 package the mirror uses differs from the one merged on GitHub: 1 unreadable\.\naxios unreadable \(1\.20\.0 wanted\)\.\n/);
      expect(sent[0].body.length).toBeLessThan(700);
    }
  });

  it('DependencyDrift_WhenNodeModulesIsMissing_SaysTheNextRunCannotStart', async () => {
    lockAxiosAt('1.20.0');
    await tick({ consecutiveFailures: 0 });
    expect(sent).toHaveLength(1);
    expect(sent[0].priority).toBe('2');
    expect(sent[0].body).toMatch(/^The installed packages are missing\.\nThe next run cannot start without them\. Whether this is a security matter is not known here\.\nInstall before the next fetch window\. /);
  });

  it('DependencyDrift_WhenAnInstallDidNotFinish_SaysTheMirrorMayFail', async () => {
    lockAxiosAt('1.20.0');
    installAxiosAt('1.20.0');
    fs.rmSync(path.join(root, 'node_modules/.package-lock.json'));
    await tick({ consecutiveFailures: 0 });
    expect(sent[0].body).toMatch(/^The last package install did not finish\.\nThe mirror may fail at its next run\. Whether this is a security matter is not known here\.\n/);
  });

  it('DependencyDrift_WhenTheLockfileHoldsAnUnusableEntry_IsReportedBecauseItsUseCannotBeTold', async () => {
    lock({ 'node_modules/axios': { version: '1.20.0' }, 'node_modules/_odd': { version: '1.0.0', dev: true } });
    installAxiosAt('1.20.0');
    await tick({ consecutiveFailures: 0 });
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toMatch(/^The package lists hold a name or version that is not a usable one\.\n/);
    expect(sent[0].body).not.toContain('_odd');
  });

  it('DependencyDrift_WhenChecked_ChangesNothingInTheCheckout', () => {
    lockAxiosAt('1.21.0');
    installAxiosAt('1.20.0');
    const snapshot = (): string[] =>
      fs.readdirSync(root, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => path.join(entry.parentPath, entry.name))
        .map((file) => `${file} ${fs.statSync(file).mtimeMs} ${fs.readFileSync(file, 'utf8')}`)
        .sort();
    const before = snapshot();
    expect(before).toHaveLength(3);
    detectDependencyDrift(root);
    expect(snapshot()).toEqual(before);
  });
});

// A merged update to a development tool arrives on the host like any other, and
// the mirror runs none of it. On 2026-12-01 one such update sent an alert of 69
// differences that nobody needed to act on.
describe('development packages on a scheduled tick', { tags: ['unit'] }, () => {
  const AXIOS = { 'node_modules/axios': { version: '1.20.0' } };
  const dev = (version: string): Installed => ({ version, dev: true });

  it('DependencyDrift_WhenOnlyDevelopmentPackagesDiffer_SendsNothing', async () => {
    lock({ ...AXIOS, 'node_modules/vitest': dev('5.1.2'), 'node_modules/tinybench': dev('6.0.0'), 'node_modules/eslint': dev('10.0.0') });
    install({ ...AXIOS, 'node_modules/vitest': dev('4.1.10'), 'node_modules/@babel/code-frame': dev('7.0.0'), 'node_modules/@babel/code-frame/node_modules/js-tokens': dev('4.0.0'), 'node_modules/eslint': dev('10.0.0') });
    const state: NotifyState = { consecutiveFailures: 0 };
    await tick(state);
    expect(sent).toEqual([]);
    expect(state).toEqual({ consecutiveFailures: 0 });
  });

  // What makes silence about a development package safe. Every module the run
  // loads is followed, and every package any of them imports looked up. An
  // import inside a string (the load check's own text) is code for another
  // process, and is not followed.
  it('ScheduledRun_InEveryModuleItLoads_ImportsNoDevelopmentPackage', () => {
    const repoRoot = path.resolve(import.meta.dirname, '..');
    const lockfile: unknown = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package-lock.json'), 'utf8'));
    const { packages } = lockfile as { packages: Record<string, Installed | undefined> };
    const modules = new Set<string>();
    const imported = new Set<string>();
    const visit = (file: string): void => {
      if (modules.has(file)) return;
      modules.add(file);
      for (const [, specifier] of fs.readFileSync(file, 'utf8').matchAll(/^(?! *\/?[/*]|import type|export type)(?:.*\bfrom |import |.*(?<!["`])\bimport\()'([^']+)'/gm)) {
        if (specifier.startsWith('.')) visit(path.resolve(path.dirname(file), specifier));
        else if (!isBuiltin(specifier)) imported.add(specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/'));
      }
    };
    visit(path.join(repoRoot, 'src', 'scheduled-run.ts'));
    expect(modules.size).toBeGreaterThan(10);
    expect([...imported].sort()).toEqual(['axios', 'csv-parse', 'csv-stringify', 'dotenv', 'jsdom']);
    for (const name of imported) expect(packages[`node_modules/${name}`], name).not.toHaveProperty('dev');
  });

  it('DependencyDrift_WhenADevelopmentPackageIsUnreadable_SendsNothing', async () => {
    lock({ ...AXIOS, 'node_modules/vitest': dev('5.1.2') });
    install({ ...AXIOS, 'node_modules/vitest': dev('5.1.2') });
    fs.writeFileSync(path.join(root, 'node_modules/vitest/package.json'), '{');
    await tick({ consecutiveFailures: 0 });
    expect(sent).toEqual([]);
  });

  it('DependencyDrift_WhenBothKindsDiffer_NamesAndCountsOnlyWhatTheMirrorUses', async () => {
    lock({ 'node_modules/axios': { version: '1.21.0' }, 'node_modules/vitest': dev('5.1.2') });
    install({ ...AXIOS, 'node_modules/vitest': dev('4.1.10'), 'node_modules/left': dev('1.0.0') });
    await tick({ consecutiveFailures: 0 });
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toContain('1 package the mirror uses');
    expect(sent[0].body).not.toMatch(/vitest|left/);
  });

  it('DependencyDrift_WhenADevelopmentUpdateArrivesDuringARuntimeAlert_NeitherResendsNorClearsIt', async () => {
    lock({ 'node_modules/axios': { version: '1.21.0' }, 'node_modules/vitest': dev('5.1.2') });
    install({ ...AXIOS, 'node_modules/vitest': dev('5.1.2') });
    const state: NotifyState = { consecutiveFailures: 0 };
    await tick(state);
    const known = { ...state };

    lock({ 'node_modules/axios': { version: '1.21.0' }, 'node_modules/vitest': dev('5.2.0') });
    await tick(state);
    lock({ 'node_modules/axios': { version: '1.21.0' }, 'node_modules/vitest': dev('5.1.2') });
    await tick(state);
    expect(sent).toHaveLength(1);
    expect(state).toEqual(known);
  });

  it('DependencyDrift_WhenTheLeftoverWasARuntimePackage_IsReported', async () => {
    lock(AXIOS);
    install({ ...AXIOS, 'node_modules/debug': { version: '4.0.0' } });
    await tick({ consecutiveFailures: 0 });
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toMatch(/^1 package is left over from an earlier install, and the mirror may still load it: debug\.\n/);
    expect(sent[0].body).not.toContain('the mirror uses');
  });

  // Found before the locked copy by the package it sits under, whatever it is
  // marked as.
  it('DependencyDrift_WhenALeftoverSitsInsideARuntimePackage_IsReportedHoweverItIsMarked', async () => {
    lock(AXIOS);
    install({ ...AXIOS, 'node_modules/axios/node_modules/form-data': dev('1.0.0') });
    await tick({ consecutiveFailures: 0 });
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toContain('may still load it: axios/node_modules/form-data.');
  });

  // devOptional is npm's mark for a package the mirror's own packages may use
  // too, so it is not a development package.
  it('DependencyDrift_WhenAPackageIsMarkedDevOptionalOrOptional_IsReportedAtAnotherVersion', async () => {
    for (const mark of [{ devOptional: true }, { optional: true }]) {
      sent = [];
      lock({ ...AXIOS, 'node_modules/shared': { version: '2.0.0', ...mark } });
      install({ ...AXIOS, 'node_modules/shared': { version: '1.0.0', ...mark } });
      await tick({ consecutiveFailures: 0 });
      expect(sent, JSON.stringify(mark)).toHaveLength(1);
    }
  });

  it('DependencyDrift_WhenAPackageIsBothDevelopmentAndOptional_SendsNothing', async () => {
    lock({ ...AXIOS, 'node_modules/fsevents': { version: '2.0.0', dev: true, optional: true } });
    install({ ...AXIOS, 'node_modules/fsevents': { version: '1.0.0', dev: true, optional: true } });
    await tick({ consecutiveFailures: 0 });
    expect(sent).toEqual([]);
  });
});

// Fingerprints as the version before development packages were told apart wrote
// them, recorded from it for these same checkouts. It hashed every difference.
describe('state left by the previous version', { tags: ['unit'] }, () => {
  const VITEST = { 'node_modules/vitest': { version: '5.0.0', dev: true } };
  const OLD_VITEST = { 'node_modules/vitest': { version: '4.0.0', dev: true } };
  const alerted = (fingerprint: string, hours = 1): NotifyState =>
    ({ consecutiveFailures: 0, lastDependencyDriftFingerprint: fingerprint, lastDependencyDriftNotifiedAt: hoursAgo(hours) });

  it('StateUpgrade_WhenARuntimeAlertWasAlreadySent_IsNotRepeated', async () => {
    lock({ 'node_modules/axios': { version: '1.21.0' }, ...VITEST });
    install({ 'node_modules/axios': { version: '1.20.0' }, ...VITEST });
    await tick(alerted('2bcc2b81ff5d'));
    expect(sent).toEqual([]);
  });

  it('StateUpgrade_WhenAMixedAlertWasAlreadySent_IsNotRepeatedNowOrAfterTheDevelopmentPackagesAreInstalled', async () => {
    lock({ 'node_modules/axios': { version: '1.21.0' }, ...VITEST });
    install({ 'node_modules/axios': { version: '1.20.0' }, ...OLD_VITEST });
    const state = alerted('55ebed300e9c');
    await tick(state);
    install({ 'node_modules/axios': { version: '1.20.0' }, ...VITEST });
    await tick(state);
    expect(sent).toEqual([]);
  });

  it('StateUpgrade_WhenAMixedAlertIsADayOld_IsRepeatedOnceWithoutInventingWhenItBegan', async () => {
    lock({ 'node_modules/axios': { version: '1.21.0' }, ...VITEST });
    install({ 'node_modules/axios': { version: '1.20.0' }, ...OLD_VITEST });
    const state = alerted('55ebed300e9c', 25);
    await tick(state);
    await tick(state);
    expect(sent).toHaveLength(1);
    expect(sent[0].body).not.toContain('First seen');
  });

  it('StateUpgrade_WhenADevelopmentOnlyAlertWasSent_IsClearedSilently', async () => {
    lock({ 'node_modules/axios': { version: '1.20.0' }, ...VITEST });
    install({ 'node_modules/axios': { version: '1.20.0' }, ...OLD_VITEST });
    const state = alerted('b80c2eecdcc3');
    await tick(state);
    expect(sent).toEqual([]);
    expect(state).toEqual({ consecutiveFailures: 0 });
  });

  it('StateUpgrade_WhenStoredTimesAreUnreadable_AlertsOnceAndRecovers', async () => {
    lock({ 'node_modules/axios': { version: '1.21.0' }, ...VITEST });
    install({ 'node_modules/axios': { version: '1.20.0' }, ...VITEST });
    for (const odd of ['not a time', 7, null, {}]) {
      sent = [];
      const state = {
        consecutiveFailures: 0,
        lastDependencyDriftFingerprint: '2bcc2b81ff5d',
        lastDependencyDriftNotifiedAt: odd,
        lastDependencyDriftFirstSeenAt: odd,
      } as unknown as NotifyState;
      await tick(state);
      await tick(state);
      expect(sent, JSON.stringify(odd)).toHaveLength(1);
      expect(sent[0].body).not.toMatch(/First seen|Invalid|undefined|NaN/);
    }
  });
});
