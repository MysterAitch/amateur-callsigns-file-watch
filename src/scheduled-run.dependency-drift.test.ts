import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import axios from 'axios';
import { detectDependencyDrift, handleDrift, type NotifyState } from './scheduled-run.ts';

// What reaches the operator's phone when a merged dependency update has been
// pulled to the host but not installed. Nothing leaves the process: the post is
// intercepted, and the topic URL is a placeholder.

interface Sent {
  priority: string;
  title: string;
  body: string;
}

let root: string;
let sent: Sent[];

function writeJson(relative: string, value: unknown): void {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
}

function lockAxiosAt(version: string): void {
  writeJson('package-lock.json', { packages: { 'node_modules/axios': { version } } });
}

function installAxiosAt(version: string): void {
  writeJson('node_modules/axios/package.json', { version });
  writeJson('node_modules/.package-lock.json', { packages: { 'node_modules/axios': { version } } });
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'dependency-drift-'));
  sent = [];
  vi.stubEnv('NTFY_TOPIC_URL', 'https://ntfy.example.com/topic');
  vi.spyOn(axios, 'post').mockImplementation((_url, body, config) => {
    const headers = config?.headers as Record<string, string>;
    sent.push({ priority: headers.Priority, title: headers.Title, body: String(body) });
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

describe('dependency drift on a scheduled tick', { tags: ['unit'] }, () => {
  it('DependencyDrift_WhenAMergedFixIsPulledButNotInstalled_SendsOneLowAlertNamingThePackageAndTheCommand', async () => {
    lockAxiosAt('1.21.0');
    installAxiosAt('1.20.0');
    await tick({ consecutiveFailures: 0 });

    expect(sent).toHaveLength(1);
    expect(sent[0].priority).toBe('2');
    expect(sent[0].title).toBe('Installed packages on LXC differ from the lockfile');
    expect(sent[0].body).toContain('axios is 1.20.0, the lockfile has 1.21.0');
    expect(sent[0].body).toContain('What to do: the README section "Check the host and install updates", read on GitHub.');
    expect(sent[0].body).not.toMatch(/runuser|sudo|bash|npm /);
  });

  it('DependencyDrift_WhenUnchangedOverADayOfTicks_IsReportedOnceThenAgainAfter24Hours', async () => {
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
  });

  it('DependencyDrift_WhenASecondUpdateArrivesWithinTheDay_IsReportedAtOnce', async () => {
    lockAxiosAt('1.21.0');
    installAxiosAt('1.20.0');
    const state: NotifyState = { consecutiveFailures: 0 };
    await tick(state);
    lockAxiosAt('1.21.1');
    await tick(state);
    expect(sent).toHaveLength(2);
    expect(sent[1].body).toContain('the lockfile has 1.21.1');
  });

  it('DependencyDrift_OnceInstalled_ClearsSilentlyAndTheSameDriftAlertsAfresh', async () => {
    lockAxiosAt('1.21.0');
    installAxiosAt('1.20.0');
    const state: NotifyState = { consecutiveFailures: 0 };
    await tick(state);

    installAxiosAt('1.21.0');
    await tick(state);
    expect(sent).toHaveLength(1);
    expect(state.lastDependencyDriftFingerprint).toBeUndefined();
    expect(state.lastDependencyDriftNotifiedAt).toBeUndefined();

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

  it('DependencyDrift_WhenManyPackagesDiffer_ListsFiveAndCountsTheRest', async () => {
    const versions = Array.from({ length: 8 }, (_, i) => `node_modules/package-${i}`);
    writeJson('package-lock.json', { packages: Object.fromEntries(versions.map((key) => [key, { version: '2.0.0' }])) });
    for (const key of versions) writeJson(`${key}/package.json`, { version: '1.0.0' });
    writeJson('node_modules/.package-lock.json', { packages: Object.fromEntries(versions.map((key) => [key, { version: '1.0.0' }])) });
    await tick({ consecutiveFailures: 0 });
    expect(sent[0].body).toContain('package-4 is 1.0.0');
    expect(sent[0].body).toContain('(+3 more)');
    expect(sent[0].body).not.toContain('package-5');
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
      expect(sent[0].body).toMatch(/^1 difference: axios is unreadable, the lockfile has 1\.20\.0\. The mirror keeps running/);
      expect(sent[0].body.length).toBeLessThan(500);
    }
  });

  it('AnyDrift_WhenItsSummaryIsOverlongOrHoldsControls_IsSentCleanAndCut', async () => {
    const summary = `M a${String.fromCharCode(27)}[2J\nb${'x'.repeat(5000)}`;
    for (const kind of ['systemd', 'working-tree', 'dependencies', 'node'] as const) {
      sent = [];
      await handleDrift({ consecutiveFailures: 0 }, { drifted: true, fingerprint: 'f', summary }, kind);
      expect(sent[0].body, kind).toMatch(/M a \[2J bx+\.\.\./);
      expect(sent[0].body, kind).toMatch(/^[\x20-\x7e]*$/);
      expect(sent[0].body.length, kind).toBeLessThan(1500);
    }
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

describe('the other drift alerts', { tags: ['unit'] }, () => {
  it('SystemdDrift_WhenReported_KeepsItsOwnWordingAndState', async () => {
    const state: NotifyState = { consecutiveFailures: 0 };
    await handleDrift(state, { drifted: true, fingerprint: 'abc', summary: 'a.service' }, 'systemd');
    expect(sent[0].priority).toBe('2');
    expect(sent[0].title).toBe('Systemd units on LXC differ from repo');
    expect(sent[0].body).toContain('Files differ: a.service');
    expect(state.lastSystemdDriftFingerprint).toBe('abc');
    expect(state.lastDependencyDriftFingerprint).toBeUndefined();
  });

  it('WorkingTreeDrift_WhenReported_KeepsItsOwnWordingAndState', async () => {
    const state: NotifyState = { consecutiveFailures: 0 };
    await handleDrift(state, { drifted: true, fingerprint: 'def', summary: 'M a' }, 'working-tree');
    expect(sent[0].title).toBe('LXC has unstaged local changes');
    expect(sent[0].body).toContain("-c 'cd /opt/amateur-callsigns-file-watch && git status'");
    expect(state.lastWorkingTreeDriftFingerprint).toBe('def');
  });
});
