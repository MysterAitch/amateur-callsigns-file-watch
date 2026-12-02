import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { checkInstalledPackages, problemLines, type PackageDifference } from './installed-packages.ts';

// Each case builds a checkout whose difference from its lockfile is known
// before the check runs: `lock` is what package-lock.json asks for, `installed`
// is what is on disk, and the hidden lockfile npm leaves behind is written from
// the latter unless a case says otherwise.

interface Entry {
  version?: string;
  integrity?: string;
  dev?: boolean;
  optional?: boolean;
  devOptional?: boolean;
  os?: string[];
  link?: boolean;
}

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'installed-packages-'));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function writeJson(relative: string, value: unknown): void {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
}

function lock(packages: Record<string, Entry>): void {
  writeJson('package-lock.json', { lockfileVersion: 3, packages: { '': { version: '1.0.0' }, ...packages } });
}

function install(packages: Record<string, Entry>): void {
  for (const [key, entry] of Object.entries(packages)) writeJson(`${key}/package.json`, { version: entry.version });
  writeJson('node_modules/.package-lock.json', { lockfileVersion: 3, packages });
}

const PRODUCTION = {
  'node_modules/axios': { version: '1.20.0', integrity: 'sha512-axios' },
  'node_modules/jsdom': { version: '30.0.1', integrity: 'sha512-jsdom' },
  'node_modules/jsdom/node_modules/entities': { version: '6.0.0', integrity: 'sha512-entities' },
};
const DEV = {
  'node_modules/vitest': { version: '4.1.10', integrity: 'sha512-vitest', dev: true },
  'node_modules/eslint': { version: '10.10.0', integrity: 'sha512-eslint', dev: true },
};
// The shapes the real lockfile holds: platform bindings that name an OS, and
// WebAssembly support packages that are optional without naming one.
const PLATFORM_OPTIONAL = {
  'node_modules/fsevents': { version: '2.3.3', dev: true, optional: true, os: ['darwin'] },
  'node_modules/@emnapi/core': { version: '1.5.0', dev: true, optional: true },
  'node_modules/@rolldown/binding-linux-x64-gnu': { version: '1.0.0', dev: true, optional: true, os: ['linux'] },
};

function problems(): readonly string[] {
  const check = checkInstalledPackages(root);
  if (check.state !== 'differs') throw new Error(`expected a difference, got ${JSON.stringify(check)}`);
  return problemLines(check);
}

function differences(): readonly PackageDifference[] {
  const check = checkInstalledPackages(root);
  return check.state === 'differs' ? check.differences : [];
}

describe('checkInstalledPackages', { tags: ['unit'] }, () => {
  it('InstalledPackages_AfterAFullInstall_Match', () => {
    lock({ ...PRODUCTION, ...DEV, ...PLATFORM_OPTIONAL });
    install({ ...PRODUCTION, ...DEV, 'node_modules/@rolldown/binding-linux-x64-gnu': PLATFORM_OPTIONAL['node_modules/@rolldown/binding-linux-x64-gnu'] });
    expect(checkInstalledPackages(root)).toEqual({ state: 'match', devOmitted: false });
  });

  it('InstalledPackages_WhenNoPlatformOptionalPackageIsInstalled_Match', () => {
    lock({ ...PRODUCTION, ...DEV, ...PLATFORM_OPTIONAL });
    install({ ...PRODUCTION, ...DEV });
    expect(checkInstalledPackages(root).state).toBe('match');
  });

  it('InstalledPackages_AfterAnOmitDevInstall_MatchAndSaySo', () => {
    lock({ ...PRODUCTION, ...DEV, ...PLATFORM_OPTIONAL });
    install(PRODUCTION);
    expect(checkInstalledPackages(root)).toEqual({ state: 'match', devOmitted: true });
  });

  it('InstalledPackages_WhenAMergedFixWasNeverInstalled_NameThePackageAndBothVersions', () => {
    lock({ ...PRODUCTION, 'node_modules/axios': { version: '1.21.0', integrity: 'sha512-fixed' } });
    install(PRODUCTION);
    expect(problems()).toEqual(['axios is 1.20.0, the lockfile has 1.21.0']);
  });

  it('InstalledPackages_WhenAMergedFixWasNeverInstalledOnAnOmitDevHost_AreStillReported', () => {
    lock({ ...PRODUCTION, ...DEV, 'node_modules/axios': { version: '1.21.0' } });
    install(PRODUCTION);
    expect(problems()).toEqual(['axios is 1.20.0, the lockfile has 1.21.0']);
  });

  it('InstalledPackages_WhenANestedCopyIsStale_NameItsPath', () => {
    lock({ ...PRODUCTION, 'node_modules/jsdom/node_modules/entities': { version: '6.0.1' } });
    install(PRODUCTION);
    expect(problems()).toEqual(['jsdom/node_modules/entities is 6.0.0, the lockfile has 6.0.1']);
  });

  it('InstalledPackages_WhenARequiredPackageIsMissing_NameIt', () => {
    lock(PRODUCTION);
    install(PRODUCTION);
    fs.rmSync(path.join(root, 'node_modules/jsdom/package.json'));
    expect(problems()).toEqual(['jsdom is not installed, the lockfile has 30.0.1']);
  });

  it('InstalledPackages_WhenOneDevPackageIsMissingFromAFullInstall_NameIt', () => {
    lock({ ...PRODUCTION, ...DEV });
    install({ ...PRODUCTION, 'node_modules/vitest': DEV['node_modules/vitest'] });
    expect(problems()).toEqual(['eslint is not installed, the lockfile has 10.10.0']);
  });

  it('InstalledPackages_WhenAnInstalledOptionalPackageIsStale_NameIt', () => {
    lock({ ...PRODUCTION, 'node_modules/fsevents': { version: '2.4.0', optional: true } });
    install({ ...PRODUCTION, 'node_modules/fsevents': { version: '2.3.3', optional: true } });
    expect(problems()).toEqual(['fsevents is 2.3.3, the lockfile has 2.4.0']);
  });

  it('InstalledPackages_WhenAPackageWasRemovedFromTheLockfileButNotTheHost_NameIt', () => {
    lock(PRODUCTION);
    install({ ...PRODUCTION, 'node_modules/left-behind': { version: '1.0.0' } });
    expect(problems()).toEqual(['left-behind is installed but is not in the lockfile']);
  });

  it('InstalledPackages_WhenThePlatformAddedAnOptionalPackageTheLockfileLacks_Match', () => {
    lock(PRODUCTION);
    install({ ...PRODUCTION, 'node_modules/@emnapi/core': { version: '1.5.0', optional: true } });
    expect(checkInstalledPackages(root).state).toBe('match');
  });

  it('InstalledPackages_WhenTheSameVersionCameFromADifferentArchive_NameIt', () => {
    lock(PRODUCTION);
    install({ ...PRODUCTION, 'node_modules/axios': { version: '1.20.0', integrity: 'sha512-other' } });
    expect(problems()).toEqual(['axios 1.20.0 was installed from a different archive than the lockfile names']);
  });

  it('InstalledPackages_WhenAnInstallWasInterrupted_SayItDidNotFinish', () => {
    lock(PRODUCTION);
    install(PRODUCTION);
    fs.rmSync(path.join(root, 'node_modules/.package-lock.json'));
    expect(problems()).toEqual(['the last install did not finish (node_modules/.package-lock.json is missing)']);
  });

  it('InstalledPackages_WhenNodeModulesIsMissing_SayOnlyThat', () => {
    lock({ ...PRODUCTION, ...DEV });
    expect(problems()).toEqual(['node_modules is missing']);
  });

  it('InstalledPackages_WhenAnInstalledManifestIsCorrupt_NameIt', () => {
    lock(PRODUCTION);
    install(PRODUCTION);
    fs.writeFileSync(path.join(root, 'node_modules/axios/package.json'), '{"version":');
    expect(problems()).toEqual(['axios is unreadable, the lockfile has 1.20.0']);
  });

  it('InstalledPackages_WhenTheLockfileIsMissingOrNotALockfile_CannotBeJudged', () => {
    install(PRODUCTION);
    expect(checkInstalledPackages(root).state).toBe('unknown');
    for (const text of ['{"packages":', '[]', 'null', '{"packages":[]}', '{"lockfileVersion":1}', '{"packages":{"":{}}}']) {
      fs.writeFileSync(path.join(root, 'package-lock.json'), text);
      expect(checkInstalledPackages(root).state, text).toBe('unknown');
    }
  });

  it('InstalledPackages_WhenALockfileEntryIsAWorkspaceOrALink_IgnoreIt', () => {
    lock({ ...PRODUCTION, 'packages/local': { version: '9.9.9' }, 'node_modules/local': { link: true } });
    install(PRODUCTION);
    expect(checkInstalledPackages(root).state).toBe('match');
  });

  // Names and versions npm would never write, which somebody able to write these
  // files could. None of them may be repeated in what the check says.
  const UNUSABLE_VERSIONS: Array<[string, unknown]> = [
    ['a control character', `1.20.0${String.fromCharCode(27)}[2J`],
    ['a line break', '1.20.0\nTo fix, run this'],
    ['a sentence', 'call this number'],
    ['an overlong version', `1.20.0-${'a'.repeat(5000)}`],
    ['a number', 1.2],
    ['a list', ['1.20.0']],
    ['nothing', null],
  ];

  it.each(UNUSABLE_VERSIONS)('InstalledPackages_WhenAnInstalledVersionIs %s_CallItUnreadableWithoutRepeatingIt', (_name, version) => {
    lock(PRODUCTION);
    install(PRODUCTION);
    writeJson('node_modules/axios/package.json', { version });
    expect(problems()).toEqual(['axios is unreadable, the lockfile has 1.20.0']);
  });

  it.each(UNUSABLE_VERSIONS)('InstalledPackages_WhenALockfileVersionIs %s_SayOneIsUnusableWithoutRepeatingIt', (_name, version) => {
    writeJson('package-lock.json', { packages: { ...PRODUCTION, 'node_modules/odd': { version } } });
    install(PRODUCTION);
    expect(problems()).toEqual(['package-lock.json lists a package with an unusable name or version']);
  });

  it('InstalledPackages_WhenOneLockfileEntryIsUnusable_AreStillCompared', () => {
    writeJson('package-lock.json', { packages: { ...PRODUCTION, 'node_modules/axios': { version: '1.21.0' }, 'node_modules/_odd': { version: '1.0.0' } } });
    install(PRODUCTION);
    expect(problems()).toEqual([
      'package-lock.json lists a package with an unusable name or version',
      'axios is 1.20.0, the lockfile has 1.21.0',
    ]);
  });

  it('InstalledPackages_WhenAnInterruptedInstallLeftLittle_SayItDidNotFinishBeforeListingWhatIsMissing', () => {
    lock({ ...PRODUCTION, 'node_modules/aaa': { version: '1.0.0' } });
    fs.mkdirSync(path.join(root, 'node_modules/half'), { recursive: true });
    expect(problems()[0]).toBe('the last install did not finish (node_modules/.package-lock.json is missing)');
    expect(problems()).toHaveLength(5);
  });

  const UNUSABLE_NAMES: Array<[string, string]> = [
    ['leads outside node_modules', 'node_modules/../../elsewhere'],
    ['holds a control character', `node_modules/a${String.fromCharCode(27)}[2J`],
    ['holds a line break', 'node_modules/a\nb'],
    ['holds a space', 'node_modules/call this number'],
    ['is overlong', `node_modules/${'a'.repeat(5000)}`],
    ['is empty', 'node_modules/'],
  ];

  it.each(UNUSABLE_NAMES)('InstalledPackages_WhenALockfileName %s_SayOneIsUnusableWithoutRepeatingIt', (_name, key) => {
    lock({ ...PRODUCTION, [key]: { version: '1.0.0' } });
    install(PRODUCTION);
    expect(problems()).toEqual(['package-lock.json lists a package with an unusable name or version']);
  });

  it.each(UNUSABLE_NAMES)('InstalledPackages_WhenAnInstalledName %s_SayOneIsUnusableWithoutRepeatingIt', (_name, key) => {
    lock(PRODUCTION);
    install(PRODUCTION);
    writeJson('node_modules/.package-lock.json', { packages: { ...PRODUCTION, [key]: { version: '1.0.0' } } });
    expect(problems()).toEqual(['node_modules/.package-lock.json lists a package with an unusable name or version']);
  });

  it('InstalledPackages_WhenVersionsCarryPrereleaseOrBuildParts_AreCompared', () => {
    lock({ 'node_modules/@scope/pkg': { version: '1.0.0-beta.2+build.7' } });
    install({ 'node_modules/@scope/pkg': { version: '1.0.0-beta.1+build.7' } });
    expect(problems()).toEqual(['@scope/pkg is 1.0.0-beta.1+build.7, the lockfile has 1.0.0-beta.2+build.7']);
  });

  it('InstalledPackages_InTheRealLockfile_AllHaveUsableNamesAndVersions', () => {
    fs.copyFileSync(path.resolve(import.meta.dirname, '..', '..', 'package-lock.json'), path.join(root, 'package-lock.json'));
    expect(problems()).toEqual(['node_modules is missing']);
  });

  // With an empty node_modules, every package the lockfile requires is missing,
  // so each one's kind shows.
  it('InstalledPackages_InTheRealLockfile_TellTheMirrorsOwnPackagesFromDevelopmentOnes', () => {
    fs.copyFileSync(path.resolve(import.meta.dirname, '..', '..', 'package-lock.json'), path.join(root, 'package-lock.json'));
    const manifest: unknown = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '..', '..', 'package.json'), 'utf8'));
    const { dependencies, devDependencies } = manifest as Record<'dependencies' | 'devDependencies', Record<string, string>>;
    // One development package present, so that this is not an install without any.
    writeJson('node_modules/vitest/package.json', { version: '0.0.0' });
    const found = new Map(differences().map(({ name, development }) => [name, development]));
    for (const name of Object.keys(dependencies)) expect(found.get(name), name).toBe(false);
    // parse5 is asked for by both, so the mirror runs it.
    for (const name of Object.keys(devDependencies)) expect(found.get(name), name).toBe(name !== 'parse5');
    expect([...found.values()].filter((development) => !development).length).toBeGreaterThan(50);
  });

  // A real npm install on the CI platform. Not run elsewhere, where a checkout
  // pulled but not yet reinstalled is ordinary.
  it.runIf(process.env.CI)('InstalledPackages_InThisCheckoutAsInstalledByNpm_Match', () => {
    const here = path.resolve(import.meta.dirname, '..', '..');
    expect(checkInstalledPackages(here)).toEqual({ state: 'match', devOmitted: false });
  });
});
