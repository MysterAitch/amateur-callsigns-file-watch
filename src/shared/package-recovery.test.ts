import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import os from 'os';
import * as path from 'path';
import { SET_ASIDE, STATE_FILE } from './host-deployment.ts';
import { EXIT_NOT_RECOVERED, EXIT_RECOVERED, recoverPackages, type RecoveryOptions } from './package-recovery.ts';
import { installedVersion, readNpmCalls, writeFakeNpm, type FakeNpmMode } from '../testing/fake-npm.ts';

// The timer's entry point putting packages right when the run cannot load,
// called directly. The checkout's packages are at 1.0.0, its lockfile wants
// 2.0.0, and the npm it is given does what the scenario needs. The checkout is
// not a git repository, so the pull it tries first fails, as one with no
// network would, and changes nothing.

const NOW = new Date('2026-12-01T14:05:00Z');

let work: string;
let root: string;
let calls: string;
let logged: string[];

function writeIn(relative: string, value: unknown): void {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
}

function recover(mode: FakeNpmMode, more: Partial<RecoveryOptions> = {}): number {
  return recoverPackages(root, {
    npm: { command: process.execPath, args: [writeFakeNpm(work, mode, calls)] },
    nodeArgs: [],
    now: NOW,
    log: (line) => logged.push(line),
    ...more,
  });
}

const fakePkg = (): string | null => installedVersion(path.join(root, 'node_modules/fake-pkg/package.json'));
const state = (): Record<string, unknown> => {
  const parsed: unknown = JSON.parse(fs.readFileSync(path.join(root, STATE_FILE), 'utf8'));
  return parsed as Record<string, unknown>;
};

beforeEach(() => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'package-recovery-'));
  root = path.join(work, 'checkout');
  calls = path.join(work, 'npm-calls.jsonl');
  logged = [];
  writeIn('package.json', { type: 'module' });
  writeIn('.nvmrc', `${process.versions.node}\n`);
  writeIn('package-lock.json', { packages: { '': {}, 'node_modules/fake-pkg': { version: '2.0.0' } } });
  writeIn('src/scheduled-run.ts', "import 'fake-pkg';\n");
  writeIn('node_modules/fake-pkg/package.json', { name: 'fake-pkg', version: '1.0.0', type: 'module', main: 'index.js' });
  writeIn('node_modules/fake-pkg/index.js', 'export default 1;');
  writeIn('node_modules/.package-lock.json', { packages: { 'node_modules/fake-pkg': { version: '1.0.0' } } });
});

afterEach(() => {
  fs.rmSync(work, { recursive: true, force: true });
});

describe('the timer entry point putting packages right', { tags: ['unit'] }, () => {
  it('PackageRecovery_WhenThePackagesDiffer_InstallsThemAndLeavesTheNoticeForTheNextTick', () => {
    expect(recover('install')).toBe(EXIT_RECOVERED);
    expect(fakePkg()).toBe('2.0.0');
    expect(state()).toMatchObject({ lastPackageInstallOutcome: 'installed', lastPackageInstallStartedAt: NOW.toISOString() });
    expect(state().lastPackageInstallUnreported).toMatchObject({ counts: '1 at another version' });
  });

  it('PackageRecovery_WhenNodeIsNotThePinnedVersion_InstallsNothingAndSaysWhy', () => {
    writeIn('.nvmrc', '0.0.1\n');
    expect(recover('install')).toBe(EXIT_NOT_RECOVERED);
    expect(readNpmCalls(calls)).toEqual([]);
    expect(fakePkg()).toBe('1.0.0');
    expect(logged.join('\n')).toContain('the Node running is not the version merged on GitHub');
  });

  it('PackageRecovery_WhenOldPackagesAreSetAside_InstallsNothingAndTouchesNeither', () => {
    writeIn(`${SET_ASIDE}/fake-pkg/package.json`, { version: '0.9.0' });
    expect(recover('install')).toBe(EXIT_NOT_RECOVERED);
    expect(readNpmCalls(calls)).toEqual([]);
    expect(fakePkg()).toBe('1.0.0');
    expect(installedVersion(path.join(root, SET_ASIDE, 'fake-pkg/package.json'))).toBe('0.9.0');
    // Before a try is recorded: the install refuses too, but by then the state
    // says one was tried, and the hour's wait would begin for nothing.
    expect(logged.join('\n')).toContain(`Packages not installed: ${SET_ASIDE} is there`);
    expect(fs.existsSync(path.join(root, STATE_FILE))).toBe(false);
  });

  it('PackageRecovery_WhenThePackagesMatch_InstallsNothingBecauseThatIsNotWhatIsWrong', () => {
    writeIn('package-lock.json', { packages: { '': {}, 'node_modules/fake-pkg': { version: '1.0.0' } } });
    expect(recover('install')).toBe(EXIT_NOT_RECOVERED);
    expect(readNpmCalls(calls)).toEqual([]);
  });

  it('PackageRecovery_WhenNoInstallerCanBeFound_InstallsNothing', () => {
    expect(recover('install', { npm: null })).toBe(EXIT_NOT_RECOVERED);
    expect(logged.join('\n')).toContain('the installer could not be found');
  });

  it('PackageRecovery_AfterAFailedTry_WaitsAnHourForTheSameLockfile', () => {
    expect(recover('fail')).toBe(EXIT_NOT_RECOVERED);
    expect(recover('install', { now: new Date(NOW.getTime() + 59 * 60_000) })).toBe(EXIT_NOT_RECOVERED);
    expect(readNpmCalls(calls)).toHaveLength(1);
    expect(recover('install', { now: new Date(NOW.getTime() + 60 * 60_000) })).toBe(EXIT_RECOVERED);
    expect(readNpmCalls(calls)).toHaveLength(2);
  });

  it('PackageRecovery_WhenThereWereNoPackagesToPutBack_DoesNotSayItPutThemBack', () => {
    fs.rmSync(path.join(root, 'node_modules'), { recursive: true });
    expect(recover('fail')).toBe(EXIT_NOT_RECOVERED);
    expect(logged.join('\n')).not.toMatch(/were put back/);
    expect(logged.join('\n')).toContain('Packages not installed (npm-failed)');
  });
});
