import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach } from 'vitest';
import { execFileSync, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { thisHost } from './shared/alerts.ts';

// The real runner, started as systemd starts it, from a copy of its source in a
// checkout whose packages and lockfile the scenario chooses. Two things keep it
// from contacting anybody. It runs in a zone where the time is always six in the
// morning, hours from any slot, so it does not fetch. And every connection it
// tries to open throws, whatever the zone.

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const NO_CONNECTIONS = 'import net from "node:net"; net.Socket.prototype.connect = () => { throw new Error("CONNECTION ATTEMPTED"); };';
// The copy resolves packages from the real install. Its own node_modules is the
// scenario's, and holds manifests only.
const PACKAGES_FROM_THE_REAL_INSTALL = `
  import { registerHooks } from 'node:module';
  const parentURL = ${JSON.stringify(pathToFileURL(path.join(REPO_ROOT, 'package.json')).href)};
  registerHooks({ resolve: (specifier, context, next) =>
    /^[a-z@]/.test(specifier) && !specifier.includes(':') && context.parentURL?.includes('/src/') && !context.parentURL.includes('/node_modules/')
      ? next(specifier, { ...context, parentURL })
      : next(specifier, context) });
`;

// A package check that loads and then fails.
const BROKEN_PACKAGE_CHECK = `
  export function checkInstalledPackages() { throw new Error('broken check'); }
  export const countByMeaning = () => '';
  export const problemLines = () => [];
`;

const asDataUrl = (code: string): string => `data:text/javascript,${encodeURIComponent(code)}`;

// Etc/GMT+N is N hours BEHIND UTC, and Etc/GMT+0 is called UTC.
function zoneWhereItIsSix(utcHour: number): string {
  const behind = (utcHour - 6 + 24) % 24;
  if (behind === 0) return 'UTC';
  return behind <= 12 ? `Etc/GMT+${behind}` : `Etc/GMT-${24 - behind}`;
}

let template: string;
let checkout: string;

function writeIn(relative: string, value: unknown): void {
  const file = path.join(checkout, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
}

function tick(): { status: number | null; output: string; zone: string; state: Record<string, unknown> } {
  const zone = zoneWhereItIsSix(new Date().getUTCHours());
  // A git hook's environment would point the copy's git at another repository.
  const git = Object.fromEntries(Object.keys(process.env).filter((name) => name.startsWith('GIT_')).map((name) => [name, undefined]));
  const run = spawnSync(
    process.execPath,
    ['--import', asDataUrl(NO_CONNECTIONS), '--import', asDataUrl(PACKAGES_FROM_THE_REAL_INSTALL), 'src/scheduled-run.ts'],
    { cwd: checkout, encoding: 'utf8', timeout: 120_000, env: { ...process.env, ...git, TZ: zone, NTFY_TOPIC_URL: '', HEALTHCHECKS_PING_URL: '' } },
  );
  const stateFile = path.join(checkout, '.notify-state.json');
  const state: unknown = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : {};
  return { status: run.status, output: run.stdout + run.stderr, zone, state: state as Record<string, unknown> };
}

beforeAll(() => {
  template = fs.mkdtempSync(path.join(os.tmpdir(), 'tick-template-'));
  for (const part of ['src/scheduled-run.ts', 'src/shared', 'src/sources', 'src/v2']) {
    fs.cpSync(path.join(REPO_ROOT, part), path.join(template, part), {
      recursive: true,
      filter: (source) => !source.endsWith('.test.ts'),
    });
  }
});

afterAll(() => {
  fs.rmSync(template, { recursive: true, force: true });
});

beforeEach(() => {
  checkout = fs.mkdtempSync(path.join(os.tmpdir(), 'tick-'));
  fs.cpSync(template, checkout, { recursive: true });
  writeIn('package.json', { type: 'module' });
  writeIn('.nvmrc', `${process.versions.node}\n`);
  writeIn('package-lock.json', { packages: { 'node_modules/axios': { version: '1.0.0' } } });
  writeIn('node_modules/axios/package.json', { version: '1.0.0' });
  writeIn('node_modules/.package-lock.json', { packages: { 'node_modules/axios': { version: '1.0.0' } } });
  execFileSync('git', ['init', '-q', checkout]);
});

afterEach(() => {
  fs.rmSync(checkout, { recursive: true, force: true });
});

describe('a whole scheduled tick', { tags: ['unit'] }, () => {
  it('TestZone_AtEveryHourOfTheDay_IsSixInTheMorningUnderItsOwnName', () => {
    for (let hour = 0; hour < 24; hour += 1) {
      const zone = zoneWhereItIsSix(hour);
      const format = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' });
      expect(format.resolvedOptions().timeZone, String(hour)).toBe(zone);
      expect(format.format(new Date(Date.UTC(2026, 10, 29, hour, 30))), String(hour)).toBe('06');
    }
  });

  it('Tick_WhenAMergedUpdateIsNotInstalled_ReportsItAndRemembersHavingDoneSo', () => {
    writeIn('package-lock.json', { packages: { 'node_modules/axios': { version: '1.0.1' } } });
    const run = tick();
    expect(run.status, run.output).toBe(0);
    expect(run.output).toContain(
      `[low] Package install needed on ${thisHost()}: 1 package the mirror uses differs from the one merged on GitHub: 1 at another version. axios from 1.0.0 to 1.0.1.`,
    );
    expect(run.state.lastDependencyDriftFingerprint).toMatch(/^[0-9a-f]{12}$/);
    expect(run.state.lastDependencyDriftFirstSeenAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(fs.readFileSync(path.join(checkout, 'node_modules/axios/package.json'), 'utf8')).toContain('1.0.0');

    const second = tick();
    expect(second.output).not.toContain('Package install needed');
  });

  it('Tick_WhenPackagesMatch_ReportsNoDependencyDrift', () => {
    const run = tick();
    expect(run.status, run.output).toBe(0);
    expect(run.output).not.toContain('Package install needed');
    expect(run.state.lastDependencyDriftFingerprint).toBeUndefined();
  });

  it('Tick_WhenOnlyADevelopmentPackageDiffers_ReportsNoDependencyDrift', () => {
    const axios = { 'node_modules/axios': { version: '1.0.0' } };
    writeIn('package-lock.json', { packages: { ...axios, 'node_modules/vitest': { version: '5.0.0', dev: true } } });
    writeIn('node_modules/vitest/package.json', { version: '4.0.0' });
    writeIn('node_modules/.package-lock.json', { packages: { ...axios, 'node_modules/vitest': { version: '4.0.0', dev: true } } });
    const run = tick();
    expect(run.status, run.output).toBe(0);
    expect(run.output).not.toContain('Package install needed');
    expect(run.state.lastDependencyDriftFingerprint).toBeUndefined();
  });

  it('Tick_WhenSeveralThingsAreWrong_ReportsEachOnItsOwn', () => {
    writeIn('package-lock.json', { packages: { 'node_modules/axios': { version: '1.0.1' } } });
    writeIn('.nvmrc', '0.0.1\n');
    const run = tick();
    expect(run.status, run.output).toBe(0);
    for (const title of ['Package install needed', 'Wrong Node version']) expect(run.output).toContain(`[low] ${title} on ${thisHost()}: `);
  });

  it('Tick_Always_RecordsTheZoneItsOwnProcessUses', () => {
    const run = tick();
    expect(run.state.lastTickTimeZone).toBe(run.zone);
  });

  it('Tick_WhenTheDependencyCheckItselfBreaks_FinishesAndSavesItsState', () => {
    writeIn('src/shared/installed-packages.ts', BROKEN_PACKAGE_CHECK);
    const run = tick();
    expect(run.status, run.output).toBe(0);
    expect(run.output).toContain('dependency drift check failed (broken check); continuing.');
    expect(run.state.consecutiveFailures).toBe(0);
  });

  it('Tick_WhenAMergedNodeUpdateIsNotInstalled_ReportsItAndRemembersHavingDoneSo', () => {
    const running = process.versions.node;
    const pin = `${Number(running.split('.')[0]) + 1}.0.0`;
    writeIn('.nvmrc', `${pin}\n`);
    const run = tick();
    expect(run.status, run.output).toBe(0);
    expect(run.output).toContain(`[low] Wrong Node version on ${thisHost()}: The mirror is running Node ${running}, older than the ${pin} merged on GitHub.`);
    expect(run.state.lastNodeDriftFingerprint).toMatch(/^[0-9a-f]{12}$/);
    expect(run.state.lastDependencyDriftFingerprint).toBeUndefined();

    expect(tick().output).not.toContain('Wrong Node version');
  });

  it('Tick_WhenNodeIsThePinnedVersion_ReportsNoNodeDrift', () => {
    const run = tick();
    expect(run.status, run.output).toBe(0);
    expect(run.output).not.toContain('Wrong Node version');
    expect(run.output).not.toContain('Node drift not checked');
    expect(run.state.lastNodeDriftFingerprint).toBeUndefined();
  });

  it('Tick_WhenThePinIsMalformed_WarnsInTheLogAndFinishes', () => {
    writeIn('.nvmrc', '26\n');
    const run = tick();
    expect(run.status, run.output).toBe(0);
    expect(run.output).toContain('Node drift not checked: .nvmrc does not hold one x.y.z version and a newline');
    expect(run.output).not.toContain('Wrong Node version');
    expect(run.state.consecutiveFailures).toBe(0);
  });

  it('Tick_WhenTheNodeCheckItselfBreaks_StillReportsPackagesAndSavesItsState', () => {
    writeIn('src/shared/node-pin.ts', "export const NODE_PIN_FILE = '.nvmrc'; export function checkNodePin() { throw new Error('broken check'); }");
    writeIn('package-lock.json', { packages: { 'node_modules/axios': { version: '1.0.1' } } });
    const run = tick();
    expect(run.status, run.output).toBe(0);
    expect(run.output).toContain('Node drift check failed (broken check); continuing.');
    expect(run.output).toContain('Package install needed');
    expect(run.state.consecutiveFailures).toBe(0);
  });

  it('Tick_WhenTheDependencyCheckBreaks_StillReportsNode', () => {
    writeIn('src/shared/installed-packages.ts', BROKEN_PACKAGE_CHECK);
    writeIn('.nvmrc', '0.0.1\n');
    const run = tick();
    expect(run.status, run.output).toBe(0);
    expect(run.output).toContain('newer than the 0.0.1 merged on GitHub');
  });

  // The load check promised in docs/node-version.md, exactly as it is written
  // there: whoever installs a Node on the host runs it before letting a tick run.
  // Under Node's permission model, so that a write, a started process, or (where
  // this Node can refuse one) a connection fails it, anywhere and not only here.
  function loadCheck(packagesResolve: boolean): { status: number | null; output: string } {
    const run = spawnSync(
      process.execPath,
      [
        '--permission', '--allow-fs-read=*',
        '--import', asDataUrl(NO_CONNECTIONS),
        ...(packagesResolve ? ['--import', asDataUrl(PACKAGES_FROM_THE_REAL_INSTALL)] : []),
        '-e', documentedLoadCheck(),
      ],
      { cwd: checkout, encoding: 'utf8', timeout: 120_000 },
    );
    return { status: run.status, output: run.stdout + run.stderr };
  }

  function documentedLoadCheck(): string {
    const note = fs.readFileSync(path.join(REPO_ROOT, 'docs/node-version.md'), 'utf8');
    const script = /^node -e "(.+)"\r?$/m.exec(note)?.[1];
    if (script === undefined) throw new Error('docs/node-version.md gives no load check');
    return script;
  }

  function everyFile(): string[] {
    return fs.readdirSync(checkout, { recursive: true, withFileTypes: true })
      .map((entry) => path.join(entry.parentPath, entry.name))
      .map((file) => `${file} ${fs.statSync(file).mtimeMs} ${fs.statSync(file).size}`)
      .sort();
  }

  it('LoadCheck_WhenEverythingLoads_SaysOnlyThatWithoutRunningATick', () => {
    const before = everyFile();
    expect(before.length).toBeGreaterThan(50);
    const run = loadCheck(true);
    expect(run.status, run.output).toBe(0);
    expect(run.output).toBe('loaded\n');
    expect(everyFile()).toEqual(before);
    expect(fs.existsSync(path.join(checkout, '.notify-state.json'))).toBe(false);
  });

  // This checkout's own node_modules holds manifests and no code.
  it('LoadCheck_WhenAPackageCannotLoad_ExitsNonZero', () => {
    const run = loadCheck(false);
    expect(run.status).toBe(1);
    expect(run.output).toContain('ERR_MODULE_NOT_FOUND');
  });

  it('LoadCheck_WhenASourceFileIsMissingOrBroken_ExitsNonZero', () => {
    for (const breakIt of [
      () => fs.rmSync(path.join(checkout, 'src/sources/ofcom-amateur/scrape.ts')),
      () => writeIn('src/sources/ofcom-amateur/scrape.ts', 'export const runScrape = ;'),
      () => writeIn('src/sources/ofcom-amateur/scrape.ts', "throw new Error('cannot start');"),
    ]) {
      breakIt();
      const run = loadCheck(true);
      expect(run.status).toBe(1);
      expect(run.output).not.toMatch(/^loaded$/m);
    }
  });

  // Node exits 0 when nothing is left to do, though a module is still loading.
  // The output is what tells the two apart.
  it('LoadCheck_WhenAModuleNeverFinishesLoading_DoesNotSayItLoaded', () => {
    writeIn('src/sources/ofcom-amateur/scrape.ts', 'await new Promise(() => {}); export const runScrape = null;');
    const run = loadCheck(true);
    // Zero, so that it is the waiting that is tested and not some other failure.
    expect(run.status, run.output).toBe(0);
    expect(run.output).not.toContain('loaded');
  });

  // The test's own means of noticing, shown to work.
  it('LoadCheck_WereLoadingToWriteConnectOrStartAProcess_WouldFailHere', () => {
    for (const reach of [
      "import * as fs from 'node:fs'; fs.writeFileSync('.notify-state.json', '{}');",
      "import * as net from 'node:net'; net.connect(9, '127.0.0.1');",
      "import { execFileSync } from 'node:child_process'; execFileSync(process.execPath, ['--version']);",
    ]) {
      writeIn('src/sources/ofcom-amateur/scrape.ts', `${reach} export const runScrape = null;`);
      const run = loadCheck(true);
      expect(run.status, reach).toBe(1);
      expect(run.output, reach).toMatch(/ERR_ACCESS_DENIED|CONNECTION ATTEMPTED/);
    }
  });

  it('LoadCheck_LoadsTheFileTheTimerRuns', () => {
    const manifest: unknown = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    expect(manifest).toHaveProperty(['scripts', 'scheduled'], 'node src/scheduled-run.ts');
    expect(documentedLoadCheck()).toBe("import('./src/scheduled-run.ts').then(() => console.log('loaded'))");
    expect(fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8')).toContain(`mirror node -e "${documentedLoadCheck()}"`);
  });

  it('Tick_OutsideEveryWindow_OpensNoConnection', () => {
    const run = tick();
    expect(run.status, run.output).toBe(0);
    expect(run.output).not.toContain('CONNECTION ATTEMPTED');
    expect(run.state.consecutiveFailures).toBe(0);
  });
});
