import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach } from 'vitest';
import { execFileSync, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pathToFileURL } from 'url';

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
    expect(run.output).toContain('[low] Installed packages on LXC differ from the lockfile: 1 difference: axios is 1.0.0, the lockfile has 1.0.1');
    expect(run.state.lastDependencyDriftFingerprint).toMatch(/^[0-9a-f]{12}$/);
    expect(fs.readFileSync(path.join(checkout, 'node_modules/axios/package.json'), 'utf8')).toContain('1.0.0');

    const second = tick();
    expect(second.output).not.toContain('Installed packages on LXC differ');
  });

  it('Tick_WhenPackagesMatch_ReportsNoDependencyDrift', () => {
    const run = tick();
    expect(run.status, run.output).toBe(0);
    expect(run.output).not.toContain('Installed packages on LXC differ');
    expect(run.state.lastDependencyDriftFingerprint).toBeUndefined();
  });

  it('Tick_Always_RecordsTheZoneItsOwnProcessUses', () => {
    const run = tick();
    expect(run.state.lastTickTimeZone).toBe(run.zone);
  });

  it('Tick_WhenTheDependencyCheckItselfBreaks_FinishesAndSavesItsState', () => {
    writeIn('src/shared/installed-packages.ts', "export function checkInstalledPackages() { throw new Error('broken check'); }");
    const run = tick();
    expect(run.status, run.output).toBe(0);
    expect(run.output).toContain('dependency drift check failed (broken check); continuing.');
    expect(run.state.consecutiveFailures).toBe(0);
  });

  it('Tick_OutsideEveryWindow_OpensNoConnection', () => {
    const run = tick();
    expect(run.status, run.output).toBe(0);
    expect(run.output).not.toContain('CONNECTION ATTEMPTED');
    expect(run.state.consecutiveFailures).toBe(0);
  });
});
