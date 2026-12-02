import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import os from 'os';
import * as path from 'path';
import { SET_ASIDE, STAGING } from './host-deployment.ts';
import { installPackages, LOAD_CHECK, type InstallOptions } from './package-install.ts';
import { installedVersion as versionIn, readNpmCalls, writeFakeNpm, type FakeNpmMode } from '../testing/fake-npm.ts';

// The fetch host installing its own packages, against a checkout built for each
// scenario and an npm that does what the scenario needs. Every outcome is known
// before the run: the old packages are at 1.0.0 and the lockfile wants 2.0.0, so
// the version installed afterwards says which tree the checkout holds.

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

let work: string;
let root: string;
let calls: string;

function writeIn(relative: string, value: unknown): void {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
}

function installedVersion(name: string): string | null {
  return versionIn(path.join(root, 'node_modules', name, 'package.json'));
}

// Every file under node_modules, with its contents: the old tree is either
// exactly as it was or it is not.
function tree(): string[] {
  const dir = path.join(root, 'node_modules');
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name))
    .map((file) => `${path.relative(dir, file)} ${fs.readFileSync(file, 'utf8')}`)
    .sort();
}

function options(mode: FakeNpmMode, more: Partial<InstallOptions> = {}): InstallOptions {
  return {
    npm: { command: process.execPath, args: [writeFakeNpm(work, mode, calls)] },
    npmTimeoutMs: 30_000,
    loadTimeoutMs: 30_000,
    log: () => {},
    ...more,
  };
}

beforeEach(() => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'package-install-'));
  root = path.join(work, 'checkout');
  calls = path.join(work, 'npm-calls.jsonl');
  writeIn('package.json', { type: 'module' });
  writeIn('package-lock.json', {
    packages: {
      '': {},
      'node_modules/fake-pkg': { version: '2.0.0' },
      'node_modules/dev-tool': { version: '1.0.0', dev: true },
    },
  });
  writeIn('.npmrc', 'ignore-scripts=true\n');
  // What the load check imports: it loads the one package.
  writeIn('src/scheduled-run.ts', "import 'fake-pkg';\n");
  writeIn('node_modules/fake-pkg/package.json', { name: 'fake-pkg', version: '1.0.0', type: 'module', main: 'index.js' });
  writeIn('node_modules/fake-pkg/index.js', 'export default 1;');
  writeIn('node_modules/.package-lock.json', { packages: { 'node_modules/fake-pkg': { version: '1.0.0' } } });
});

afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(work, { recursive: true, force: true });
});

describe('installing packages on the fetch host', { tags: ['unit'] }, () => {
  it('PackageInstall_WhenNpmSucceedsAndTheCodeLoads_ReplacesThePackagesAndLeavesNothingBehind', () => {
    const outcome = installPackages(root, options('install'));
    expect(outcome).toEqual({ installed: true, setAsideLeft: false });
    expect(installedVersion('fake-pkg')).toBe('2.0.0');
    expect(fs.existsSync(path.join(root, SET_ASIDE))).toBe(false);
    expect(fs.existsSync(path.join(root, STAGING))).toBe(false);
  });

  it('PackageInstall_Always_AsksForTheProductionPackagesOnlyWithoutScriptsAwayFromTheCheckout', () => {
    vi.stubEnv('npm_config_local_prefix', root);
    installPackages(root, options('install'));
    const [call] = readNpmCalls(calls);
    expect(call.args[0]).toBe('ci');
    expect(call.args).toEqual(expect.arrayContaining(['--omit=dev', '--ignore-scripts']));
    // Its cache too: under the unit, only the checkout can be written to.
    const cache = call.args[call.args.indexOf('--cache') + 1];
    expect(path.relative(path.join(root, STAGING), cache)).not.toMatch(/^\.\.|^$/);
    expect(path.isAbsolute(cache)).toBe(true);
    // npm's own variables, set by the npm that started the tick, would point a
    // second npm at the checkout.
    expect(call.npmVariables).toEqual([]);
    expect(path.resolve(call.cwd).toLowerCase()).toBe(path.resolve(root, STAGING).toLowerCase());
    expect(installedVersion('dev-tool')).toBeNull();
    expect(installedVersion('fake-pkg')).toBe('2.0.0');
  });

  it('PackageInstall_WhenNpmFails_LeavesTheOldPackagesExactlyAsTheyWere', () => {
    const before = tree();
    const outcome = installPackages(root, options('fail'));
    expect(outcome).toMatchObject({ installed: false, failure: 'npm-failed', exitCode: 1, restored: true });
    expect(tree()).toEqual(before);
    expect(fs.existsSync(path.join(root, STAGING))).toBe(false);
    expect(fs.existsSync(path.join(root, SET_ASIDE))).toBe(false);
  });

  it('PackageInstall_WhenNpmRunsPastItsTime_StopsItAndLeavesTheOldPackages', () => {
    const before = tree();
    const started = Date.now();
    const outcome = installPackages(root, options('hang', { npmTimeoutMs: 2_000 }));
    expect(Date.now() - started).toBeLessThan(20_000);
    expect(outcome).toMatchObject({ installed: false, failure: 'npm-timed-out', restored: true });
    expect(tree()).toEqual(before);
  });

  it('PackageInstall_WhenNpmSaysItSucceededButInstalledNothing_LeavesTheOldPackages', () => {
    const before = tree();
    const outcome = installPackages(root, options('nothing'));
    expect(outcome).toMatchObject({ installed: false, failure: 'incomplete', restored: true });
    expect(tree()).toEqual(before);
  });

  it('PackageInstall_WhenTheNewPackagesDoNotLoad_PutsTheOldOnesBack', () => {
    const before = tree();
    const outcome = installPackages(root, options('broken'));
    expect(outcome).toMatchObject({ installed: false, failure: 'load-failed', restored: true });
    expect(tree()).toEqual(before);
    expect(fs.existsSync(path.join(root, SET_ASIDE))).toBe(false);
    expect(fs.existsSync(path.join(root, STAGING))).toBe(false);
  });

  // Node exits 0 when a module waits for ever as it loads: only the printed line
  // tells the two apart.
  it('PackageInstall_WhenTheCodeNeverFinishesLoading_PutsTheOldOnesBack', () => {
    writeIn('src/scheduled-run.ts', "import 'fake-pkg';\nawait new Promise(() => {});\n");
    const before = tree();
    const outcome = installPackages(root, options('install'));
    expect(outcome).toMatchObject({ installed: false, failure: 'load-failed', restored: true });
    expect(tree()).toEqual(before);
  });

  it('PackageInstall_WhenLoadingRunsPastItsTime_PutsTheOldOnesBack', () => {
    writeIn('src/scheduled-run.ts', "import 'fake-pkg';\nsetInterval(() => {}, 1000);\n");
    const before = tree();
    const outcome = installPackages(root, options('install', { loadTimeoutMs: 2_000 }));
    expect(outcome).toMatchObject({ installed: false, failure: 'load-timed-out', restored: true });
    expect(tree()).toEqual(before);
  });

  it('PackageInstall_WhenOldPackagesAreAlreadySetAside_ChangesNothingAndStartsNoNpm', () => {
    writeIn(`${SET_ASIDE}/fake-pkg/package.json`, { version: '0.9.0' });
    const before = tree();
    const outcome = installPackages(root, options('install'));
    expect(outcome).toMatchObject({ installed: false, failure: 'set-aside-present', restored: true });
    expect(tree()).toEqual(before);
    expect(fs.readFileSync(path.join(root, SET_ASIDE, 'fake-pkg/package.json'), 'utf8')).toContain('0.9.0');
    expect(readNpmCalls(calls)).toEqual([]);
  });

  it('PackageInstall_WhenAnEarlierAttemptLeftItsStagingBehind_StartsAfreshAndInstalls', () => {
    writeIn(`${STAGING}/node_modules/stale/package.json`, { version: '0.0.1' });
    const outcome = installPackages(root, options('install'));
    expect(outcome).toEqual({ installed: true, setAsideLeft: false });
    expect(installedVersion('stale')).toBeNull();
    expect(fs.existsSync(path.join(root, STAGING))).toBe(false);
  });

  // As old packages left root-owned by an npm run as root are, to the service user.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'PackageInstall_WhenTheOldPackagesCannotAllBeRemoved_StillCountsAsInstalledAndLeavesThemSetAside',
    () => {
      const locked = path.join(root, 'node_modules', 'fake-pkg');
      fs.chmodSync(locked, 0o555);
      try {
        const outcome = installPackages(root, options('install'));
        expect(outcome).toEqual({ installed: true, setAsideLeft: true });
        expect(installedVersion('fake-pkg')).toBe('2.0.0');
        expect(fs.existsSync(path.join(root, SET_ASIDE, 'fake-pkg', 'package.json'))).toBe(true);
      } finally {
        if (fs.existsSync(path.join(root, SET_ASIDE, 'fake-pkg'))) fs.chmodSync(path.join(root, SET_ASIDE, 'fake-pkg'), 0o755);
      }
    },
  );

  // A load check that cannot start (no Node there, no memory, no processes left)
  // has shown nothing: the new packages must not stay unchecked.
  it('PackageInstall_WhenTheLoadCheckCannotStart_PutsTheOldOnesBackAndSaysSo', () => {
    const before = tree();
    const outcome = installPackages(root, options('install', { node: path.join(work, 'no-such-node') }));
    expect(outcome).toMatchObject({ installed: false, failure: 'load-did-not-start', restored: true });
    expect(tree()).toEqual(before);
    expect(fs.existsSync(path.join(root, SET_ASIDE))).toBe(false);
    expect(fs.existsSync(path.join(root, STAGING))).toBe(false);
  });

  it('PackageInstall_WhenTheOldPackagesAreRemoved_SaysNoneWereLeftSetAside', () => {
    expect(installPackages(root, options('install'))).toEqual({ installed: true, setAsideLeft: false });
  });

  it('PackageInstall_WhenNpmCannotBeStarted_LeavesTheOldPackages', () => {
    const before = tree();
    const outcome = installPackages(root, options('install', { npm: { command: path.join(work, 'no-such-npm'), args: [] } }));
    expect(outcome).toMatchObject({ installed: false, failure: 'npm-did-not-start', restored: true });
    expect(tree()).toEqual(before);
  });

  it('LoadCheck_AsTheInstallRunsIt_IsTheOneDocumentedForTheHost', () => {
    const note = fs.readFileSync(path.join(REPO_ROOT, 'docs/node-version.md'), 'utf8');
    expect(note).toContain(`node -e "${LOAD_CHECK}"`);
  });
});
