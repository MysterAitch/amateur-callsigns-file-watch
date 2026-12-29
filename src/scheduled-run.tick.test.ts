import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach } from 'vitest';
import { execFileSync, spawnSync } from 'child_process';
import { isBuiltin } from 'module';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { thisHost } from './shared/alerts.ts';
import { installedVersion, readNpmCalls, writeFakeNpm, type FakeNpmMode } from './testing/fake-npm.ts';

// The real runner, started as systemd starts it, from a copy of its source in a
// checkout whose packages and lockfile the scenario chooses. Two things keep it
// from contacting anybody. Its clock is set to six in the morning in London, hours
// from any slot, so it does not fetch. And every connection it tries to open
// throws, whatever the time.

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const NO_CONNECTIONS = 'import net from "node:net"; net.Socket.prototype.connect = () => { throw new Error("CONNECTION ATTEMPTED"); };';
// The copy resolves packages from the real install. Its own node_modules is the
// scenario's, and holds manifests only, except for a package the real install
// does not have: that is found in the copy's own, or not at all.
const PACKAGES_FROM_THE_REAL_INSTALL = `
  import { registerHooks } from 'node:module';
  import { existsSync } from 'node:fs';
  const parentURL = ${JSON.stringify(pathToFileURL(path.join(REPO_ROOT, 'package.json')).href)};
  const installed = (name) => existsSync(new URL('node_modules/' + name + '/package.json', parentURL));
  registerHooks({ resolve: (specifier, context, next) => {
    const name = specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');
    return /^[a-z@]/.test(specifier) && !specifier.includes(':') && context.parentURL?.includes('/src/') && !context.parentURL.includes('/node_modules/') && installed(name)
      ? next(specifier, { ...context, parentURL })
      : next(specifier, context);
  } });
`;

// The file the timer's command runs, as package.json says.
const TIMER_FILE = ((): string => {
  const manifest: unknown = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  const command = (manifest as { scripts?: Record<string, unknown> }).scripts?.scheduled;
  const file = typeof command === 'string' ? /^node (\S+)$/.exec(command)?.[1] : undefined;
  if (file === undefined) throw new Error('package.json gives no "scheduled" script of the form node <file>');
  return file;
})();

// Every package the run itself resolves, as a line of its output, in order with
// its log. The load check, a process of its own, is not the run.
const RESOLUTIONS_SHOWN = `
  import { registerHooks } from 'node:module';
  registerHooks({ resolve: (specifier, context, next) => {
    if (/^[a-z@]/.test(specifier) && !specifier.startsWith('node:') && process.argv[1]?.endsWith(${JSON.stringify(TIMER_FILE.split('/').pop())})) {
      process.stdout.write('RESOLVED ' + specifier + '\\n');
    }
    return next(specifier, context);
  } });
`;

// Every form of import a module can make, in either quote: from-imports and
// re-exports (2), bare imports (4), and dynamic imports (6). One preceded by a
// quote is inside a string, as the load check's text is, and is not an import.
const IMPORT = /(?<![\w"'`.])(?:import|export)\s[^;]*?\bfrom\s*(["'])([^"']+)\1|(?<![\w"'`.])import\s*(["'])([^"']+)\3|(?<![\w"'`.])import\s*\(\s*(["'`])([^"'`]+)\5\s*\)/g;

// A module's text without its comments, which describe imports in prose.
function importsIn(file: string): string[] {
  const code = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
  return [...code.matchAll(IMPORT)].map((match) => (match[6] === undefined ? match[2] ?? match[4] : `import(${match[6]})`));
}

// A package check that loads and then fails.
const BROKEN_PACKAGE_CHECK = `
  export function checkInstalledPackages() { throw new Error('broken check'); }
  export const countByMeaning = () => '';
  export const problemLines = () => [];
`;

const asDataUrl = (code: string): string => `data:text/javascript,${encodeURIComponent(code)}`;

// Sets the clock of the process it is loaded in going from another moment. Setting
// the zone would not do: the slots are on London's clocks whatever the zone.
const clockMovedBy = (ms: number): string => `
  globalThis.Date = new Proxy(Date, {
    construct: (target, args, newTarget) => Reflect.construct(target, args.length === 0 ? [target.now() + ${ms}] : args, newTarget),
    get: (target, key) => (key === 'now' ? () => target.now() + ${ms} : Reflect.get(target, key)),
  });
`;
// Two ways for London's time to be out of reach: Intl answers with nothing that
// can be read, or refuses the zone.
const LONDON_TIME_UNREADABLE = 'Intl.DateTimeFormat.prototype.formatToParts = () => [];';
const LONDON_ZONE_REFUSED = `
  Intl.DateTimeFormat = new Proxy(Intl.DateTimeFormat, {
    construct: (target, args, newTarget) => {
      if (args[1]?.timeZone === 'Europe/London') throw new RangeError('Invalid time zone specified: Europe/London');
      return Reflect.construct(target, args, newTarget);
    },
  });
`;
// One amount for the whole file, so that a second tick comes after the first.
const TO_SIX_IN_THE_MORNING = Date.parse('2026-12-01T06:00:00Z') - Date.now();

let template: string;
let checkout: string;
// Where the npm the tick is given lives, and records its calls. Never the real
// one: the tick runs at six in the morning, outside every window, so a difference
// in packages is installed.
let npmDir: string;

function writeIn(relative: string, value: unknown): void {
  const file = path.join(checkout, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
}

interface TickOptions {
  npm?: FakeNpmMode;
  env?: Record<string, string>;
  showResolutions?: boolean;
  // False for a checkout that finds packages only in its own node_modules.
  realPackages?: boolean;
  // How far to move the tick's clock, in place of to six in the morning.
  clockMovedBy?: number;
  // Code to run in the tick's process before its own.
  preload?: string;
}

// A git hook's environment would point the copy's git at another repository,
// and the npm that started these tests would be the one the tick installs with.
// Windows keeps the case a variable was set in, and its first spelling wins:
// NPM_EXECPATH, left in, outranks the npm_execpath a tick is given, and the real
// npm was run here once that way.
const inheritedEnv = (): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_') && !/^npm_/i.test(name)));

const gitInCheckout = (...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@test.invalid', ...args], { cwd: checkout, encoding: 'utf8', stdio: 'pipe', env: inheritedEnv() }).trim();

// Leaves the checkout one commit behind its origin, and returns that commit.
function mergeAnUpdateTheHostHasNotPulled(): string {
  // Beside the fake npm, to be removed with it.
  const origin = path.join(npmDir, 'origin.git');
  execFileSync('git', ['init', '-q', '--bare', origin], { env: inheritedEnv() });
  gitInCheckout('add', '-A');
  gitInCheckout('commit', '-q', '-m', 'what the host runs');
  gitInCheckout('branch', '-M', 'main');
  gitInCheckout('remote', 'add', 'origin', origin);
  writeIn('update.txt', 'merged since\n');
  gitInCheckout('add', 'update.txt');
  gitInCheckout('commit', '-q', '-m', 'the update');
  gitInCheckout('push', '-q', '-u', 'origin', 'main');
  const update = gitInCheckout('rev-parse', 'HEAD');
  gitInCheckout('reset', '-q', '--hard', 'HEAD~1');
  return update;
}

function tick(options: TickOptions = {}): { status: number | null; output: string; stdout: string; state: Record<string, unknown> } {
  // As `npm run` names itself to the script it starts.
  const npm = writeFakeNpm(npmDir, options.npm ?? 'manifests', path.join(npmDir, 'calls.jsonl'), 'npm-cli.js');
  const run = spawnSync(
    process.execPath,
    [
      '--import', asDataUrl(NO_CONNECTIONS),
      '--import', asDataUrl(clockMovedBy(options.clockMovedBy ?? TO_SIX_IN_THE_MORNING)),
      ...(options.realPackages === false ? [] : ['--import', asDataUrl(PACKAGES_FROM_THE_REAL_INSTALL)]),
      ...(options.showResolutions === true ? ['--import', asDataUrl(RESOLUTIONS_SHOWN)] : []),
      ...(options.preload === undefined ? [] : ['--import', asDataUrl(options.preload)]),
      TIMER_FILE,
    ],
    {
      cwd: checkout,
      encoding: 'utf8',
      timeout: 120_000,
      env: { ...inheritedEnv(), NTFY_TOPIC_URL: '', HEALTHCHECKS_PING_URL: '', npm_execpath: npm, ...options.env },
    },
  );
  const stateFile = path.join(checkout, '.notify-state.json');
  const state: unknown = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : {};
  return { status: run.status, output: run.stdout + run.stderr, stdout: run.stdout, state: state as Record<string, unknown> };
}

const npmRuns = (): number => readNpmCalls(path.join(npmDir, 'calls.jsonl')).length;
const installedAxios = (): string | null => installedVersion(path.join(checkout, 'node_modules/axios/package.json'));

beforeAll(() => {
  template = fs.mkdtempSync(path.join(os.tmpdir(), 'tick-template-'));
  for (const part of ['src/scheduled-run.ts', 'src/scheduled-tick.ts', 'src/shared', 'src/sources', 'src/v2']) {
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
  npmDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tick-npm-'));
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
  fs.rmSync(npmDir, { recursive: true, force: true });
});

describe('a whole scheduled tick', { tags: ['unit'] }, () => {
  // The runner whole, at the moments that matter for the publication of 22
  // September 2026: a host on UTC fetched it at 13:45, which is no slot's time in
  // London. That a tick within a window does try to connect is also what shows the
  // other ticks here are kept from it by their clock.
  it('Tick_OnAHostInAnyZone_TriesToFetchAtLondonsTwoInTheAfternoonAndNotAtTheHostsOwn', () => {
    for (const TZ of ['UTC', 'Europe/London', 'Pacific/Auckland']) {
      const at = (moment: string): ReturnType<typeof tick> => tick({ env: { TZ, DEBUG: 'true' }, clockMovedBy: Date.parse(moment) - Date.now() });
      const anHourLate = at('2026-09-22T13:45:31Z');
      expect(anHourLate.state.lastTickTimeZone).toBe(TZ);
      expect(anHourLate.output, TZ).toContain('Not running this tick: not within any scheduled window');
      expect(anHourLate.output, TZ).not.toContain('CONNECTION ATTEMPTED');

      const inTheWindow = at('2026-09-22T13:00:00Z');
      expect(inTheWindow.output, TZ).toContain('Running this tick: within 15min of window 2026-09-22T14:00');
      expect(inTheWindow.output, TZ).toContain('CONNECTION ATTEMPTED');
      expect(inTheWindow.state.consecutiveFailures).toBe(1);
      fs.rmSync(path.join(checkout, '.notify-state.json'));
    }
  });

  // The runner, its installs, and its alerts all read the one table of policies.
  it('Tick_WhenItsSourceDeclaresOtherSlots_FetchesAndHoldsBackInstallsInThoseAndNotTheUsualOnes', () => {
    const schedule = path.join(checkout, 'src/shared/fetch-schedule.ts');
    const usual = "'ofcom-amateur-callsigns': DEFAULT_FETCH_POLICY";
    const source = fs.readFileSync(schedule, 'utf8');
    expect(source).toContain(usual);
    fs.writeFileSync(schedule, source.replace(usual, "'ofcom-amateur-callsigns': { slots: ['07:00'], windowMin: 15 }"));
    const at = (moment: string): ReturnType<typeof tick> => tick({ env: { DEBUG: 'true' }, clockMovedBy: Date.parse(moment) - Date.now() });

    expect(at('2026-12-01T03:00:00Z').output).toContain('Not running this tick: not within any scheduled window');
    writeIn('package-lock.json', { packages: { 'node_modules/axios': { version: '1.0.1' } } });
    const inItsOwn = at('2026-12-01T07:00:00Z');
    expect(inItsOwn.output).toContain('Running this tick: within 15min of window 2026-12-01T07:00');
    expect(inItsOwn.output).toContain('CONNECTION ATTEMPTED');
    expect(npmRuns()).toBe(0);
    at('2026-12-01T14:00:00Z');
    expect(npmRuns()).toBe(1);
  });

  // A host that stops pulling can never receive the fix, so whatever keeps a tick
  // from deciding whether to fetch must not keep it from pulling.
  it('Tick_WhenLondonsTimeCannotBeRead_PullsTheWaitingUpdateAndThenFailsSayingWhy', () => {
    const update = mergeAnUpdateTheHostHasNotPulled();
    const run = tick({ preload: LONDON_TIME_UNREADABLE });
    expect(run.output).toContain('The time in Europe/London cannot be read, so whether to fetch cannot be decided');
    expect(run.status).toBe(1);
    expect(gitInCheckout('rev-parse', 'HEAD')).toBe(update);
    expect(run.output).not.toContain('CONNECTION ATTEMPTED');
  });

  it('Tick_WhenTheLondonZoneIsRefused_PullsTheWaitingUpdateAndThenFailsSayingWhy', () => {
    const update = mergeAnUpdateTheHostHasNotPulled();
    const run = tick({ preload: LONDON_ZONE_REFUSED });
    expect(run.output).toContain("The run's code did not load: RangeError: Invalid time zone specified: Europe/London");
    expect(run.status).toBe(1);
    expect(gitInCheckout('rev-parse', 'HEAD')).toBe(update);
  });

  it('Tick_WhenAMergedUpdateIsNotInstalled_InstallsItSaysSoAndEndsThere', () => {
    writeIn('package-lock.json', { packages: { 'node_modules/axios': { version: '1.0.1' } } });
    const run = tick({ env: { DEBUG: 'true' } });
    expect(run.status, run.output).toBe(0);
    expect(run.output).toContain(
      `[low] Packages installed on ${thisHost()}: 1 package the mirror uses was installed to match the one merged on GitHub: 1 at another version. axios from 1.0.0 to 1.0.1.`,
    );
    expect(installedAxios()).toBe('1.0.1');
    expect(npmRuns()).toBe(1);
    expect(run.state.lastPackageInstallOutcome).toBe('installed');
    // Ended: an ordinary tick goes on to say why it does not fetch.
    expect(run.output).not.toContain('Not running this tick');

    const second = tick({ env: { DEBUG: 'true' } });
    expect(second.output).toContain('Packages match package-lock.json: nothing to install.');
    expect(second.output).toContain('Not running this tick: not within any scheduled window');
    expect(npmRuns()).toBe(1);
  });

  it('Tick_WhenTheInstallFails_KeepsTheOldPackagesAndSaysSoAtHigh', () => {
    writeIn('package-lock.json', { packages: { 'node_modules/axios': { version: '1.0.1' } } });
    const run = tick({ npm: 'fail' });
    expect(run.status, run.output).toBe(0);
    expect(run.output).toContain(`[high] Package install failed on ${thisHost()}: An automatic install of the packages merged on GitHub failed: the installer ended with exit code 1.`);
    expect(installedAxios()).toBe('1.0.0');
    expect(run.state.lastPackageInstallOutcome).toBe('failed');
    expect(run.state.consecutiveFailures).toBe(0);
  });

  // What an install that was put off (a fetch window), failed, or was never tried
  // (a pull by hand) leaves behind: code that needs a package that is not there.
  // Every tick then fails at its first import, before the run can install it.
  function pullCodeNeedingANewPackage(): void {
    writeIn('package-lock.json', { packages: { 'node_modules/axios': { version: '1.0.0' }, 'node_modules/fake-new-pkg': { version: '1.0.0' } } });
    const scrape = path.join(checkout, 'src/sources/ofcom-amateur/scrape.ts');
    // After its first line, which may be a #! line and must stay first.
    const [first, ...rest] = fs.readFileSync(scrape, 'utf8').split('\n');
    fs.writeFileSync(scrape, [first, "import 'fake-new-pkg';", ...rest].join('\n'));
  }

  it('Tick_WhenPulledCodeNeedsAPackageNotYetInstalled_InstallsItBeforeTheRunAndTheNextTickRunsAndSaysSo', () => {
    pullCodeNeedingANewPackage();
    const first = tick({ npm: 'install' });
    expect(first.output).toContain('The run\'s code did not load');
    expect(first.output).toContain('Packages installed, and the run\'s code loaded with them: the next tick runs on them.');
    expect(first.status, first.output).toBe(0);
    expect(installedVersion(path.join(checkout, 'node_modules/fake-new-pkg/package.json'))).toBe('1.0.0');
    expect(first.state.lastPackageInstallOutcome).toBe('installed');

    const second = tick({ npm: 'install' });
    expect(second.status, second.output).toBe(0);
    expect(second.output).toContain(`[low] Packages installed on ${thisHost()}: 1 package the mirror uses was installed to match the one merged on GitHub: 1 missing. fake-new-pkg missing (1.0.0 wanted).`);
    expect(second.output).toContain('Packages match package-lock.json: nothing to install.');
    expect(npmRuns()).toBe(1);
    expect(second.state.lastPackageInstallUnreported).toBeUndefined();
  });

  it('Tick_WhenPulledCodeNeedsAPackageAndTheInstallFails_ExitsNonZeroForTheUnitsAlertAndTriesAgainWithinTheHour', () => {
    pullCodeNeedingANewPackage();
    const first = tick({ npm: 'fail' });
    expect(first.status, first.output).toBe(1);
    expect(first.output).toContain('Packages not installed (npm-failed); node_modules is as it was before the install.');
    expect(installedVersion(path.join(checkout, 'node_modules/fake-new-pkg/package.json'))).toBeNull();

    const second = tick({ npm: 'install' });
    expect(second.status).toBe(1);
    expect(second.output).toMatch(/Packages not installed: the same lockfile was tried at .*, and is tried again after 1 hour\./);
    expect(npmRuns()).toBe(1);
  });

  it('Tick_WhenTheRunCannotLoadAndItsPackagesMatch_ExitsNonZeroWithoutInstalling', () => {
    writeIn('src/sources/ofcom-amateur/scrape.ts', 'export const runScrape = ;');
    const run = tick({ npm: 'install' });
    expect(run.status).toBe(1);
    expect(run.output).toContain('Its packages match package-lock.json, so a package install cannot put this right.');
    expect(npmRuns()).toBe(0);
  });

  // The run's packages are all loaded before its first line runs. What a send
  // or a ping would load later, it would load from the new packages, or from
  // none: so nothing may be.
  it('Tick_AfterItsPackagesAreReplaced_LoadsNoPackageAtAll', () => {
    writeIn('package-lock.json', { packages: { 'node_modules/axios': { version: '1.0.1' } } });
    const run = tick({
      showResolutions: true,
      // Sent, as far as a connection, which then fails.
      env: { NTFY_TOPIC_URL: 'http://127.0.0.1:9/topic', HEALTHCHECKS_PING_URL: 'http://127.0.0.1:9/ping' },
    });
    expect(run.status, run.output).toBe(0);
    const lines = run.stdout.split('\n');
    const installing = lines.findIndex((line) => line.includes('Packages differ from package-lock.json: installing'));
    expect(installing, run.output).toBeGreaterThan(0);
    expect(lines.slice(0, installing).filter((line) => line.startsWith('RESOLVED ')).length).toBeGreaterThan(5);
    expect(lines.slice(installing).filter((line) => line.startsWith('RESOLVED '))).toEqual([]);
    expect(run.output).toContain('ntfy send failed (CONNECTION ATTEMPTED)');
    expect(run.output).toContain('healthchecks ping failed (CONNECTION ATTEMPTED)');
    expect(installedAxios()).toBe('1.0.1');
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
    for (const title of ['[default] Update waiting for Node', '[low] Wrong Node version']) expect(run.output).toContain(`${title} on ${thisHost()}: `);
  });

  it('Tick_Always_RecordsTheZoneItsOwnProcessUses', () => {
    for (const TZ of ['UTC', 'America/St_Johns']) expect(tick({ env: { TZ } }).state.lastTickTimeZone).toBe(TZ);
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

  // The timer runs an entry point that loads the run and nothing else with a
  // package in it, so loading the run is loading everything the timer loads.
  it('LoadCheck_LoadsTheFileTheTimerRuns', () => {
    expect(TIMER_FILE).toBe('src/scheduled-tick.ts');
    expect(fs.readFileSync(path.join(REPO_ROOT, TIMER_FILE), 'utf8')).toContain("await import('./scheduled-run.ts')");
    expect(documentedLoadCheck()).toBe("import('./src/scheduled-run.ts').then(() => console.log('loaded'))");
    expect(fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8')).toContain(`mirror node -e "${documentedLoadCheck()}"`);
  });

  // What lets the entry point start when the packages are what is broken, shown
  // by effect: in a checkout with no node_modules at all, it must get as far as
  // its own logging and recovery, which a package import anywhere beneath it
  // would stop with ERR_MODULE_NOT_FOUND before either.
  it('TimerEntryPoint_WithNoPackagesInstalledAtAll_StartsAndTriesToInstallThem', () => {
    fs.rmSync(path.join(checkout, 'node_modules'), { recursive: true, force: true });
    const run = tick({ npm: 'fail', realPackages: false });
    expect(run.output).toMatch(/\[WARNING\] The run's code did not load: Error \[ERR_MODULE_NOT_FOUND\]: Cannot find package '[^']+' imported from .*src[\\/](?:scheduled-run|shared[\\/]load-env|sources)/);
    expect(run.output).toContain('Installing the packages package-lock.json names');
    expect(run.output).toContain('Packages not installed (npm-failed)');
    expect(npmRuns()).toBe(1);
    expect(run.status).toBe(1);
  });

  // The same, read from the source, so that a failure names the import. Every
  // form: either quote, re-exports, and dynamic imports. The one dynamic import
  // allowed is the entry point's own, of the run; text that is code for another
  // process (the load check's) is not an import.
  it('TimerEntryPoint_BeforeLoadingTheRun_ImportsNothingButNodesOwnModules', () => {
    const modules = new Set<string>();
    const packages = new Set<string>();
    const dynamic: string[] = [];
    const visit = (file: string): void => {
      if (modules.has(file)) return;
      modules.add(file);
      for (const specifier of importsIn(file)) {
        if (specifier.startsWith('import(')) {
          dynamic.push(`${path.relative(REPO_ROOT, file).replaceAll('\\', '/')} ${specifier}`);
          continue;
        }
        if (specifier.startsWith('.')) visit(path.resolve(path.dirname(file), specifier));
        else if (!isBuiltin(specifier)) packages.add(specifier);
      }
    };
    visit(path.join(REPO_ROOT, TIMER_FILE));
    expect([...modules].map((file) => path.relative(REPO_ROOT, file).replaceAll('\\', '/')).sort()).toEqual(expect.arrayContaining([
      'src/scheduled-tick.ts', 'src/shared/package-install.ts', 'src/shared/package-recovery.ts',
    ]));
    expect([...modules].some((file) => file.endsWith('scheduled-run.ts'))).toBe(false);
    expect([...packages]).toEqual([]);
    // Distinct: the entry point names the run twice, once as a type.
    expect([...new Set(dynamic)]).toEqual(['src/scheduled-tick.ts import(./scheduled-run.ts)']);
  });

  it('ImportScan_GivenEveryFormOfImport_FindsEachOne', () => {
    const probe = fs.mkdtempSync(path.join(os.tmpdir(), 'import-scan-'));
    try {
      fs.writeFileSync(path.join(probe, 'entry.ts'), [
        'import "double-quoted";',
        "import { a } from 'single-quoted';",
        'import {\n  b,\n} from "multi-line";',
        "export * from 're-exported';",
        "export { c } from \"named-re-export\";",
        "const later = await import('dynamic');",
        'const text = "import(\'inside-a-string\')";',
        '// import these from \'a-comment\'',
        '/* export them from "a-block-comment" */',
      ].join('\n'));
      expect(importsIn(path.join(probe, 'entry.ts'))).toEqual(['double-quoted', 'single-quoted', 'multi-line', 're-exported', 'named-re-export', 'import(dynamic)']);
    } finally {
      fs.rmSync(probe, { recursive: true, force: true });
    }
  });

  it('Tick_OutsideEveryWindow_OpensNoConnection', () => {
    const run = tick();
    expect(run.status, run.output).toBe(0);
    expect(run.output).not.toContain('CONNECTION ATTEMPTED');
    expect(run.state.consecutiveFailures).toBe(0);
  });
});
