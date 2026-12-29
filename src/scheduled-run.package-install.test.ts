import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import os from 'os';
import * as path from 'path';
import axios from 'axios';
import { handlePackages, UNIT_TIMEOUT_MS, type NotifyState, type PackageStep } from './scheduled-run.ts';
import { SET_ASIDE, STAGING } from './shared/host-deployment.ts';
import { logger } from './shared/utils.ts';
import { installedVersion as versionIn, readNpmCalls, writeFakeNpm, type FakeNpmMode } from './testing/fake-npm.ts';

// A scheduled tick finding that the packages merged on GitHub are not the ones
// installed, and installing them itself. The checkout is built for each
// scenario: its packages are at 1.0.0, its lockfile wants 2.0.0, and the npm it
// is given does what the scenario needs. Nothing leaves the process: the post is
// intercepted, and the topic URL is a placeholder.

interface Sent {
  priority: string;
  title: string;
  click: string | undefined;
  body: string;
}

const README = 'https://github.com/MysterAitch/amateur-callsigns-file-watch/blob/main/README.md';
// In winter, when London's clocks show UTC.
const OUTSIDE_A_WINDOW = new Date('2026-12-01T12:30:00Z');
const INSIDE_A_WINDOW = new Date('2026-12-01T14:05:00Z');
const HOUR = 3_600_000;

let work: string;
let root: string;
let calls: string;
let sent: Sent[];
let saved: NotifyState[];

function writeIn(relative: string, value: unknown): void {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
}

function lockAt(version: string, more: Record<string, unknown> = {}): void {
  writeIn('package-lock.json', { packages: { '': {}, 'node_modules/fake-pkg': { version }, ...more } });
}

function installedVersion(): string | null {
  return versionIn(path.join(root, 'node_modules/fake-pkg/package.json'));
}

function step(mode: FakeNpmMode, more: Partial<PackageStep> = {}): PackageStep {
  return {
    root,
    npm: { command: process.execPath, args: [writeFakeNpm(work, mode, calls)] },
    elapsedMs: 1_000,
    nodeArgs: [],
    persist: (state) => {
      saved.push(structuredClone(state));
      return Promise.resolve(true);
    },
    ...more,
  };
}

const npmRuns = (): number => readNpmCalls(calls).length;
const at = (date: Date | number): void => { vi.setSystemTime(date); };

beforeEach(() => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'tick-install-'));
  root = path.join(work, 'checkout');
  calls = path.join(work, 'npm-calls.jsonl');
  sent = [];
  saved = [];
  writeIn('package.json', { type: 'module' });
  writeIn('.nvmrc', `${process.versions.node}\n`);
  lockAt('2.0.0');
  writeIn('src/scheduled-run.ts', "import 'fake-pkg';\n");
  writeIn('node_modules/fake-pkg/package.json', { name: 'fake-pkg', version: '1.0.0', type: 'module', main: 'index.js' });
  writeIn('node_modules/fake-pkg/index.js', 'export default 1;');
  writeIn('node_modules/.package-lock.json', { packages: { 'node_modules/fake-pkg': { version: '1.0.0' } } });
  vi.useFakeTimers({ toFake: ['Date'] });
  at(OUTSIDE_A_WINDOW);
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
  fs.rmSync(work, { recursive: true, force: true });
});

describe('a tick installing the packages merged on GitHub', { tags: ['unit'] }, () => {
  it('PackageInstall_WhenAMergedUpdateIsPulledOutsideAWindow_InstallsItEndsTheTickAndSendsOneLowNotice', async () => {
    const state: NotifyState = { consecutiveFailures: 0 };
    expect(await handlePackages(state, step('install'))).toBe(true);
    expect(installedVersion()).toBe('2.0.0');
    expect(sent).toHaveLength(1);
    expect(sent[0].priority).toBe('2');
    expect(sent[0].title).toBe('Packages installed on mirror-one');
    expect(sent[0].click).toBe(`${README}#install-packages`);
    expect(sent[0].body).toMatch(/^1 package the mirror uses was installed to match the one merged on GitHub: 1 at another version\.\nfake-pkg from 1\.0\.0 to 2\.0\.0\.\n/);
    expect(state.lastPackageInstallOutcome).toBe('installed');
  });

  it('PackageInstall_BeforeNpmStarts_HasSavedThatAnInstallIsUnderWay', async () => {
    await handlePackages({ consecutiveFailures: 0 }, step('install'));
    expect(saved).toHaveLength(1);
    expect(saved[0].lastPackageInstallStartedAt).toBe(OUTSIDE_A_WINDOW.toISOString());
    expect(saved[0].lastPackageInstallOutcome).toBeUndefined();
  });

  it('PackageInstall_WhenAFetchWindowIsOpen_InstallsNothingAndSendsNothing', async () => {
    at(INSIDE_A_WINDOW);
    expect(await handlePackages({ consecutiveFailures: 0 }, step('install'))).toBe(false);
    expect(npmRuns()).toBe(0);
    expect(installedVersion()).toBe('1.0.0');
    expect(sent).toEqual([]);
  });

  // A tick that skips because its window has already run is still inside it.
  it('PackageInstall_WhenThisWindowHasAlreadyRunButIsStillOpen_InstallsNothing', async () => {
    at(INSIDE_A_WINDOW);
    const state: NotifyState = { consecutiveFailures: 0, lastRunWindowId: '2026-12-01T14:00' };
    expect(await handlePackages(state, step('install'))).toBe(false);
    expect(npmRuns()).toBe(0);
  });

  it('PackageInstall_WhenTheWindowHasClosed_InstallsAtTheNextTick', async () => {
    at(INSIDE_A_WINDOW);
    const state: NotifyState = { consecutiveFailures: 0 };
    await handlePackages(state, step('install'));
    at(new Date('2026-12-01T14:20:00Z'));
    expect(await handlePackages(state, step('install'))).toBe(true);
    expect(installedVersion()).toBe('2.0.0');
  });

  it('PackageInstall_WhenNpmFails_KeepsTheOldPackagesAndSendsOneHighAlertWithNoneOfWhatNpmPrinted', async () => {
    const state: NotifyState = { consecutiveFailures: 0 };
    expect(await handlePackages(state, step('fail'))).toBe(true);
    expect(installedVersion()).toBe('1.0.0');
    expect(sent).toHaveLength(1);
    expect(sent[0].priority).toBe('4');
    expect(sent[0].title).toBe('Package install failed on mirror-one');
    expect(sent[0].click).toBe(`${README}#install-packages`);
    expect(sent[0].body).toMatch(/^An automatic install of the packages merged on GitHub failed: the installer ended with exit code 1\.\n/);
    expect(sent[0].body).toContain('The packages it had before were put back. Where the mirror\'s code needs the new ones, the next run tries again before it starts; otherwise it runs on these.');
    expect(sent[0].body).not.toMatch(/rm -rf|--force|example|_logs|callsign-data-mirror|notarget|ETARGET/);
    expect(state.lastPackageInstallOutcome).toBe('failed');
  });

  it('PackageInstall_WhenTheNewPackagesDoNotLoad_PutsTheOldOnesBackAndSaysSo', async () => {
    expect(await handlePackages({ consecutiveFailures: 0 }, step('broken'))).toBe(true);
    expect(installedVersion()).toBe('1.0.0');
    expect(fs.existsSync(path.join(root, SET_ASIDE))).toBe(false);
    expect(sent[0].body).toMatch(/^An automatic install of the packages merged on GitHub failed: the mirror's code did not load with the new packages\.\n/);
  });

  it('PackageInstall_WhenNpmRunsTooLong_StopsItKeepsTheOldPackagesAndSaysSo', async () => {
    expect(await handlePackages({ consecutiveFailures: 0 }, step('hang', { limits: { npmMs: 2_000 } }))).toBe(true);
    expect(installedVersion()).toBe('1.0.0');
    expect(sent[0].body).toMatch(/^An automatic install of the packages merged on GitHub failed: the installer did not finish in time, and was stopped\.\n/);
  });

  it('PackageInstall_AfterAFailure_TriesTheSameLockfileAgainOnlyAfterSixHoursAndAlertsAgainOnlyAfterADay', async () => {
    const state: NotifyState = { consecutiveFailures: 0 };
    const start = OUTSIDE_A_WINDOW.getTime();
    // Outside the windows at each of these.
    for (const [hours, runs, alerts] of [[0, 1, 1], [5 / 60, 1, 1], [5, 1, 1], [6, 2, 1], [12, 3, 1], [24, 4, 2], [24 + 5 / 60, 4, 2]] as const) {
      at(start + hours * HOUR);
      await handlePackages(state, step('fail'));
      expect([npmRuns(), sent.length], `${hours} hours`).toEqual([runs, alerts]);
    }
    expect(sent.every(({ priority }) => priority === '4')).toBe(true);
  });

  it('PackageInstall_AfterAFailure_TriesANewlyMergedLockfileAtOnce', async () => {
    const state: NotifyState = { consecutiveFailures: 0 };
    await handlePackages(state, step('fail'));
    lockAt('2.0.1');
    at(OUTSIDE_A_WINDOW.getTime() + 5 * 60_000);
    expect(await handlePackages(state, step('install'))).toBe(true);
    expect(installedVersion()).toBe('2.0.1');
    expect(sent.map(({ priority }) => priority)).toEqual(['4', '2']);
  });

  // npm saying it succeeded is not enough: a tree that does not match would be
  // found again by the next tick, and installed again, every five minutes.
  it('PackageInstall_WhenNpmInstallsSomethingOtherThanTheLockfile_KeepsTheOldPackagesAndDoesNotTryAgainEveryTick', async () => {
    const state: NotifyState = { consecutiveFailures: 0 };
    await handlePackages(state, step('nothing'));
    at(OUTSIDE_A_WINDOW.getTime() + 5 * 60_000);
    expect(await handlePackages(state, step('nothing'))).toBe(false);
    expect(npmRuns()).toBe(1);
    expect(installedVersion()).toBe('1.0.0');
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toMatch(/failed: what it installed did not match the lockfile\./);
  });

  it('PackageInstall_WhenTheLastTickStoppedPartWayThroughAnInstall_SaysSoAtHighAndWaitsBeforeTryingAgain', async () => {
    await handlePackages({ consecutiveFailures: 0 }, step('install'));
    // What a tick killed while npm ran leaves: the state saved before it started.
    const left = saved[0];
    sent = [];
    fs.rmSync(calls);
    lockAt('2.0.0');
    writeIn('node_modules/fake-pkg/package.json', { name: 'fake-pkg', version: '1.0.0', type: 'module', main: 'index.js' });
    writeIn('node_modules/.package-lock.json', { packages: { 'node_modules/fake-pkg': { version: '1.0.0' } } });
    at(OUTSIDE_A_WINDOW.getTime() + 5 * 60_000);
    expect(await handlePackages(left, step('install'))).toBe(false);
    expect(npmRuns()).toBe(0);
    expect(sent).toHaveLength(1);
    expect(sent[0].priority).toBe('4');
    expect(sent[0].body).toMatch(/^An automatic install of the packages merged on GitHub failed: it was stopped part way, before it could say how it ended\.\n/);
    expect(left.lastPackageInstallOutcome).toBe('failed');
  });

  // An install that ended as installed and still leaves a difference (here, made
  // by hand after it) is not tried again on every tick, and says why at LOW.
  it('PackageInstall_WhenAnInstallSucceededAndThePackagesStillDiffer_DoesNotTryAgainForSixHours', async () => {
    const state: NotifyState = { consecutiveFailures: 0 };
    await handlePackages(state, step('install'));
    writeIn('node_modules/fake-pkg/package.json', { name: 'fake-pkg', version: '1.0.0', type: 'module', main: 'index.js' });
    at(OUTSIDE_A_WINDOW.getTime() + 5 * 60_000);
    expect(await handlePackages(state, step('install'))).toBe(false);
    expect(npmRuns()).toBe(1);
    expect(sent.map(({ title }) => title)).toEqual(['Packages installed on mirror-one', 'Package install needed on mirror-one']);
    expect(sent[1].body).toMatch(/It was not installed automatically: the same lockfile was installed automatically at .*, and is tried again after /);
  });

  // Stopped after the install worked and before the state was saved: a good
  // install, which is not reported as put back.
  it('PackageInstall_WhenTheLastTickStoppedAfterItsInstallWorked_SendsNothingAndRecordsItInstalled', async () => {
    await handlePackages({ consecutiveFailures: 0 }, step('install'));
    const left = saved[0];
    sent = [];
    at(OUTSIDE_A_WINDOW.getTime() + 5 * 60_000);
    expect(await handlePackages(left, step('install'))).toBe(false);
    expect(sent).toEqual([]);
    expect(left.lastPackageInstallOutcome).toBe('installed');
    expect(npmRuns()).toBe(1);
  });

  // A worse outcome than the one alerted is sent, whatever the daily limit.
  it('PackageInstall_WhenALaterFailureMayHaveLostTheOldPackages_AlertsWithinTheDay', async () => {
    const state: NotifyState = { consecutiveFailures: 0 };
    await handlePackages(state, step('fail'));
    // A later try of the same lockfile stopped part way, after the swap.
    state.lastPackageInstallOutcome = undefined;
    state.lastPackageInstallStartedAt = new Date(OUTSIDE_A_WINDOW.getTime() + 6 * HOUR).toISOString();
    writeIn(`${SET_ASIDE}/fake-pkg/package.json`, { version: '1.0.0' });
    at(OUTSIDE_A_WINDOW.getTime() + 6 * HOUR + 5 * 60_000);
    await handlePackages(state, step('install'));
    expect(sent.map(({ priority }) => priority)).toEqual(['4', '4', '2']);
    expect(sent[1].body).toContain('Whether the packages it had before are still in place is not known here');
  });

  // As old packages left root-owned by an npm run as root are, to the service user.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'PackageInstall_WhenTheOldPackagesCannotBeRemoved_SaysSoAndThatLaterUpdatesWaitForThem',
    async () => {
      fs.chmodSync(path.join(root, 'node_modules/fake-pkg'), 0o555);
      try {
        expect(await handlePackages({ consecutiveFailures: 0 }, step('install'))).toBe(true);
        expect(sent[0].title).toBe('Packages installed on mirror-one');
        expect(sent[0].body).toContain('Until the old packages are removed, it installs no later update by itself.');
        expect(sent[0].body).not.toContain('Nothing to do.');
      } finally {
        fs.chmodSync(path.join(root, SET_ASIDE, 'fake-pkg'), 0o755);
      }
    },
  );

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'PackageInstall_WhenAnInterruptedInstallsStagingCannotBeRemoved_StillReportsTheInterruption',
    async () => {
      await handlePackages({ consecutiveFailures: 0 }, step('fail'));
      const left = { ...saved[0] };
      sent = [];
      writeIn(`${STAGING}/locked/file`, 'x');
      fs.chmodSync(path.join(root, STAGING, 'locked'), 0o555);
      try {
        at(OUTSIDE_A_WINDOW.getTime() + 5 * 60_000);
        await handlePackages(left, step('install'));
        expect(sent).toHaveLength(1);
        expect(sent[0].body).toContain('it was stopped part way');
      } finally {
        fs.chmodSync(path.join(root, STAGING, 'locked'), 0o755);
      }
    },
  );

  it('PackageInstall_WhenTheStateCannotBeSavedBeforehand_InstallsNothing', async () => {
    const warn = vi.spyOn(logger, 'warn');
    const state: NotifyState = { consecutiveFailures: 0 };
    expect(await handlePackages(state, step('install', { persist: () => Promise.resolve(false) }))).toBe(false);
    expect(npmRuns()).toBe(0);
    expect(installedVersion()).toBe('1.0.0');
    expect(warn.mock.calls.flat().join(' ')).toMatch(/not installed: the state could not be saved first/);
    // Saved at the end of the tick, it must not read as an install cut short.
    expect(state).toEqual({ consecutiveFailures: 0 });
    at(OUTSIDE_A_WINDOW.getTime() + 5 * 60_000);
    expect(await handlePackages(state, step('install'))).toBe(true);
    expect(sent.map(({ priority }) => priority)).toEqual(['2']);
  });

  it('PackageInstall_WhenOldPackagesAreStillSetAside_InstallsNothingTouchesNeitherAndSaysWhyAtLow', async () => {
    writeIn(`${SET_ASIDE}/fake-pkg/package.json`, { version: '0.9.0' });
    expect(await handlePackages({ consecutiveFailures: 0 }, step('install'))).toBe(false);
    expect(npmRuns()).toBe(0);
    expect(installedVersion()).toBe('1.0.0');
    expect(fs.readFileSync(path.join(root, SET_ASIDE, 'fake-pkg/package.json'), 'utf8')).toContain('0.9.0');
    expect(sent).toHaveLength(1);
    expect(sent[0].priority).toBe('2');
    expect(sent[0].title).toBe('Package install needed on mirror-one');
    expect(sent[0].body).toContain('It was not installed automatically: packages set aside by an earlier install are still there.');
  });

  // On 24 December 2026 a package update for a security alert waited more than
  // seven hours for a Node version that had been merged three days before, and
  // both notices about it were LOW.
  it('PackageInstall_WhenNodeIsNotThePinnedVersion_InstallsNothingAndSaysAtDefaultWhatIsWaitingForWhat', async () => {
    writeIn('.nvmrc', '26.15.1\n');
    expect(await handlePackages({ consecutiveFailures: 0 }, step('install', { running: '26.15.0' }))).toBe(false);
    expect(npmRuns()).toBe(0);
    expect(installedVersion()).toBe('1.0.0');
    expect(sent).toHaveLength(1);
    expect(sent[0].priority).toBe('3');
    expect(sent[0].title).toBe('Update waiting for Node on mirror-one');
    expect(sent[0].click).toBe(`${README}#install-node`);
    expect(sent[0].body).toContain('The mirror cannot update its packages until it runs Node 26.15.1. It is running 26.15.0, which is older.');
    expect(sent[0].body).toContain('fake-pkg from 1.0.0 to 2.0.0.');
    expect(sent[0].body).toContain('Once it is there, the mirror installs the packages itself, or says why it cannot.');
  });

  it('PackageInstall_WhenThePinIsOlderThanTheNodeRunning_SaysItIsNewer', async () => {
    writeIn('.nvmrc', '26.15.0\n');
    await handlePackages({ consecutiveFailures: 0 }, step('install', { running: '26.15.1' }));
    expect(sent[0].body).toContain('until it runs Node 26.15.0. It is running 26.15.1, which is newer.');
  });

  it('PackageInstall_WhenAMissingPackageWaitsForNode_AsksForNodeBeforeTheNextFetch', async () => {
    writeIn('.nvmrc', '26.15.1\n');
    lockAt('1.0.0', { 'node_modules/second-pkg': { version: '3.0.0' } });
    await handlePackages({ consecutiveFailures: 0 }, step('install', { running: '26.15.0' }));
    expect(sent[0].priority).toBe('3');
    expect(sent[0].body).toContain('second-pkg missing (3.0.0 wanted).');
    expect(sent[0].body).toContain('The mirror may fail at its next run.');
    expect(sent[0].body).toContain('Install Node 26.15.1 before the next fetch window');
  });

  it('PackageInstall_WhenTheSameUpdateWasReportedAtLowEarlierToday_StillSaysAtOnceThatItWaitsForNode', async () => {
    const state: NotifyState = { consecutiveFailures: 0 };
    await handlePackages(state, step('install', { npm: null }));
    writeIn('.nvmrc', '26.15.1\n');
    at(OUTSIDE_A_WINDOW.getTime() + 5 * 60_000);
    await handlePackages(state, step('install', { running: '26.15.0' }));
    expect(sent.map(({ priority, title }) => [priority, title])).toEqual([
      ['2', 'Package install needed on mirror-one'],
      ['3', 'Update waiting for Node on mirror-one'],
    ]);
    // The packages have been waiting since the first, whatever they waited for.
    expect(sent[1].body).toContain('First seen Tue 1 Dec 12:30 GMT.');
  });

  it('PackageInstall_WhenTheReasonKeepsChanging_StillSendsNoMoreThanOneExtraNoticeADay', async () => {
    const state: NotifyState = { consecutiveFailures: 0 };
    for (let tick = 0; tick < 12; tick += 1) {
      writeIn('.nvmrc', tick % 2 === 0 ? '26.15.1\n' : 'latest\n');
      at(OUTSIDE_A_WINDOW.getTime() + tick * 5 * 60_000);
      await handlePackages(state, step('install', { running: '26.15.0' }));
    }
    expect(sent.map(({ title }) => title)).toEqual(['Update waiting for Node on mirror-one']);
  });

  it('PackageInstall_WhenAnotherNodeIsPinnedDuringTheWait_KeepsWhenItBeganAndTheDailyLimit', async () => {
    writeIn('.nvmrc', '26.15.1\n');
    const state: NotifyState = { consecutiveFailures: 0 };
    await handlePackages(state, step('install', { running: '26.15.0' }));
    writeIn('.nvmrc', '26.15.2\n');
    at(OUTSIDE_A_WINDOW.getTime() + HOUR);
    await handlePackages(state, step('install', { running: '26.15.0' }));
    expect(sent).toHaveLength(1);
    at(OUTSIDE_A_WINDOW.getTime() + 24 * HOUR);
    await handlePackages(state, step('install', { running: '26.15.0' }));
    expect(sent).toHaveLength(2);
    expect(sent[1].body).toContain('until it runs Node 26.15.2.');
    expect(sent[1].body).toContain('First seen Tue 1 Dec 12:30 GMT.');
  });

  it('PackageInstall_WhileTheUpdateGoesOnWaitingForNode_IsSaidOnceADayWithWhenItBegan', async () => {
    writeIn('.nvmrc', '26.15.1\n');
    const state: NotifyState = { consecutiveFailures: 0 };
    for (const hours of [0, 1, 23]) {
      at(OUTSIDE_A_WINDOW.getTime() + hours * HOUR);
      await handlePackages(state, step('install', { running: '26.15.0' }));
    }
    expect(sent).toHaveLength(1);
    at(OUTSIDE_A_WINDOW.getTime() + 24 * HOUR);
    await handlePackages(state, step('install', { running: '26.15.0' }));
    expect(sent).toHaveLength(2);
    expect(sent[1].body).toContain('First seen Tue 1 Dec 12:30 GMT.');
  });

  it('PackageInstall_OnceThePinnedNodeIsRunning_InstallsWhatWasWaitingAndForgetsTheWait', async () => {
    writeIn('.nvmrc', '26.15.1\n');
    const state: NotifyState = { consecutiveFailures: 0 };
    await handlePackages(state, step('install', { running: '26.15.0' }));
    at(OUTSIDE_A_WINDOW.getTime() + 5 * 60_000);
    expect(await handlePackages(state, step('install', { running: '26.15.1' }))).toBe(true);
    expect(installedVersion()).toBe('2.0.0');
    expect(sent.map(({ title }) => title)).toEqual(['Update waiting for Node on mirror-one', 'Packages installed on mirror-one']);
    expect(state.lastDependencyDriftFingerprint).toBeUndefined();
  });

  it('PackageInstall_WhenThePinnedVersionCannotBeRead_InstallsNothingAndSaysWhyAtLow', async () => {
    writeIn('.nvmrc', 'latest\n');
    expect(await handlePackages({ consecutiveFailures: 0 }, step('install'))).toBe(false);
    expect(npmRuns()).toBe(0);
    expect(sent.map(({ priority, title }) => [priority, title])).toEqual([['2', 'Package install needed on mirror-one']]);
    expect(sent[0].body).toContain('It was not installed automatically: the Node version merged on GitHub could not be read.');
  });

  it('PackageInstall_WhenNoInstallerCanBeFound_InstallsNothingAndSaysWhyAtLow', async () => {
    expect(await handlePackages({ consecutiveFailures: 0 }, step('install', { npm: null }))).toBe(false);
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toContain('It was not installed automatically: the installer could not be found.');
  });

  it('PackageInstall_WhenTooLittleOfTheTickIsLeft_WaitsForTheNextTickSilently', async () => {
    expect(await handlePackages({ consecutiveFailures: 0 }, step('install', { elapsedMs: 200_000 }))).toBe(false);
    expect(npmRuns()).toBe(0);
    expect(sent).toEqual([]);
  });

  // The time an install may take is reckoned from the unit's limit, past which
  // systemd kills the tick with npm in it.
  it('PackageInstall_TimeAllowed_IsReckonedFromTheUnitsOwnLimit', () => {
    const unit = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'docs/systemd/amateur-callsigns-mirror.service'), 'utf8');
    expect(/^TimeoutStartSec=(\d+)$/m.exec(unit)?.[1]).toBe(String(UNIT_TIMEOUT_MS / 1000));
  });

  it('PackageInstall_WhenPackagesMatch_DoesNothingAndLogsThatItChecked', async () => {
    lockAt('1.0.0');
    const info = vi.spyOn(logger, 'info');
    expect(await handlePackages({ consecutiveFailures: 0 }, step('install'))).toBe(false);
    expect(npmRuns()).toBe(0);
    expect(sent).toEqual([]);
    expect(info.mock.calls.flat()).toContain('Packages match package-lock.json: nothing to install.');
  });

  it('PackageInstall_WhenOnlyDevelopmentPackagesDiffer_DoesNothing', async () => {
    lockAt('1.0.0', { 'node_modules/dev-tool': { version: '5.0.0', dev: true } });
    writeIn('node_modules/dev-tool/package.json', { version: '4.0.0' });
    writeIn('node_modules/.package-lock.json', {
      packages: { 'node_modules/fake-pkg': { version: '1.0.0' }, 'node_modules/dev-tool': { version: '4.0.0', dev: true } },
    });
    expect(await handlePackages({ consecutiveFailures: 0 }, step('install'))).toBe(false);
    expect(npmRuns()).toBe(0);
    expect(sent).toEqual([]);
  });
});
