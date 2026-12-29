import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import os from 'os';
import * as path from 'path';
import axios from 'axios';
import { detectNodeDrift, handleDrift, type NotifyState } from './scheduled-run.ts';
import { logger } from './shared/utils.ts';

// What reaches the operator's phone when a merged Node update has been pulled to
// the host but the host still runs another Node. Nothing leaves the process: the
// post is intercepted, and the topic URL is a placeholder.

interface Sent {
  priority: string;
  title: string;
  click: string | undefined;
  body: string;
}

let root: string;
let sent: Sent[];
let warnings: string[];

function pinNodeAt(version: string): void {
  fs.writeFileSync(path.join(root, '.nvmrc'), `${version}\n`);
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'node-drift-'));
  sent = [];
  warnings = [];
  vi.stubEnv('NTFY_TOPIC_URL', 'https://ntfy.example.com/topic');
  vi.spyOn(os, 'hostname').mockReturnValue('mirror-one');
  vi.spyOn(axios, 'post').mockImplementation((_url, body, config) => {
    const headers = config?.headers as Record<string, string>;
    sent.push({ priority: headers.Priority, title: headers.Title, click: headers.Click, body: String(body) });
    return Promise.resolve({});
  });
  vi.spyOn(logger, 'warn').mockImplementation((message: string) => {
    warnings.push(message);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  fs.rmSync(root, { recursive: true, force: true });
});

async function tick(state: NotifyState, running: string): Promise<void> {
  await handleDrift(state, detectNodeDrift(root, running), 'node');
}

describe('Node drift on a scheduled tick', { tags: ['unit'] }, () => {
  it('NodeDrift_WhenAMergedUpdateIsNotInstalled_SendsOneLowAlertSayingItIsOlder', async () => {
    pinNodeAt('26.14.0');
    await tick({ consecutiveFailures: 0 }, '26.13.1');

    expect(sent).toHaveLength(1);
    expect(sent[0].priority).toBe('2');
    expect(sent[0].title).toBe('Wrong Node version on mirror-one');
    expect(sent[0].click).toBe('https://github.com/MysterAitch/amateur-callsigns-file-watch/blob/main/README.md#install-node');
    expect(sent[0].body).toContain('running Node 26.13.1, older than the 26.14.0 merged on GitHub');
    expect(sent[0].body).not.toMatch(/runuser|sudo|bash|npm |apt/);
  });

  it('NodeDrift_WhenTheHostIsAheadOfThePin_SaysItIsNewer', async () => {
    pinNodeAt('26.9.0');
    await tick({ consecutiveFailures: 0 }, '26.10.0');
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toContain('running Node 26.10.0, newer than the 26.9.0 merged on GitHub');
  });

  it('NodeDrift_WhenTheHostRunsThePin_SendsNothing', async () => {
    pinNodeAt('26.13.1');
    const state: NotifyState = { consecutiveFailures: 0 };
    await tick(state, '26.13.1');
    expect(sent).toEqual([]);
    expect(warnings).toEqual([]);
    expect(state).toEqual({ consecutiveFailures: 0 });
  });

  it('NodeDrift_WhenUnchangedOverADayOfTicks_IsReportedOnceThenAgainAfter24Hours', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    pinNodeAt('26.14.0');
    const state: NotifyState = { consecutiveFailures: 0 };
    const start = new Date('2026-11-29T12:00:00Z').getTime();
    for (let minute = 0; minute < 24 * 60; minute += 5) {
      vi.setSystemTime(start + minute * 60_000);
      await tick(state, '26.13.1');
    }
    expect(sent).toHaveLength(1);

    vi.setSystemTime(start + 24 * 3_600_000);
    await tick(state, '26.13.1');
    expect(sent).toHaveLength(2);
    expect(sent[1].body).toContain('Wrong since at least Sun 29 Nov 12:00 GMT.');
  });

  it('NodeDrift_WhenItLastsMoreThanADay_IsSentAtDefaultAndSaysToLook', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    pinNodeAt('26.14.0');
    const state: NotifyState = { consecutiveFailures: 0 };
    const start = new Date('2026-11-29T12:00:00Z').getTime();
    for (const day of [0, 1, 2, 5]) {
      vi.setSystemTime(start + day * 24 * 3_600_000);
      await tick(state, '26.13.1');
    }
    // 2 is ntfy's LOW, and 3 its DEFAULT, where it stays: the mirror still runs.
    expect(sent.map(({ priority }) => priority)).toEqual(['2', '3', '3', '3']);
    expect(sent[0].body).toContain('Nothing to do today');
    for (const { body } of sent.slice(1)) {
      expect(body).not.toContain('Nothing to do today');
      expect(body).toContain('Look within two days');
      expect(body).not.toMatch(/runuser|sudo|bash|npm |apt/);
    }
    expect(sent[1].body).toContain('for 1 day,');
    expect(sent[3].body).toContain('for 5 days,');
  });

  // In December 2026 the pin moved while the host was still behind it. Each move
  // looked like a new fault, so a host always one version behind never got past
  // the first day.
  it('NodeDrift_WhenThePinMovesAgainBeforeTheHostCatchesUp_KeepsCountingFromTheStart', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const state: NotifyState = { consecutiveFailures: 0 };
    const start = new Date('2026-11-29T12:00:00Z').getTime();
    vi.setSystemTime(start);
    pinNodeAt('26.14.0');
    await tick(state, '26.13.1');
    vi.setSystemTime(start + 30 * 3_600_000);
    pinNodeAt('26.14.1');
    await tick(state, '26.13.1');
    vi.setSystemTime(start + 50 * 3_600_000);
    pinNodeAt('26.15.0');
    // The host moved too, and is still not on the version merged.
    await tick(state, '26.14.0');

    expect(sent.map(({ priority }) => priority)).toEqual(['2', '3', '3']);
    for (const { body } of sent) expect(body).toContain('Wrong since at least Sun 29 Nov 12:00 GMT.');
  });

  it('NodeDrift_WhenTheHostCaughtUpInBetween_CountsAfresh', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const state: NotifyState = { consecutiveFailures: 0 };
    const start = new Date('2026-11-29T12:00:00Z').getTime();
    vi.setSystemTime(start);
    pinNodeAt('26.14.0');
    await tick(state, '26.13.1');
    vi.setSystemTime(start + 30 * 3_600_000);
    await tick(state, '26.14.0');
    vi.setSystemTime(start + 60 * 3_600_000);
    pinNodeAt('26.14.1');
    await tick(state, '26.14.0');

    expect(sent.map(({ priority }) => priority)).toEqual(['2', '2']);
    expect(sent[1].body).toContain('Wrong since at least Wed 2 Dec 00:00 GMT.');
  });

  // A time still to come is what a clock set wrong for a while leaves behind.
  it.each([['is not a time', 'not a time'], ['is still to come', '2999-01-01T00:00:00Z']])(
    'NodeDrift_WhenTheTimeItBegan %s_IsTakenAsLongStanding', async (_, began) => {
      pinNodeAt('26.14.0');
      const state: NotifyState = { consecutiveFailures: 0, lastNodeDriftFirstSeenAt: began };
      await tick(state, '26.13.1');
      expect(sent.map(({ priority }) => priority)).toEqual(['3']);
      expect(sent[0].body).not.toContain('Wrong since');
      expect(sent[0].body).toContain('Look within two days');
    });

  it('NodeDrift_WhenReportedBeforeItsStartWasKept_StaysLongStandingAsThePinMoves', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const start = new Date('2026-11-29T12:00:00Z').getTime();
    vi.setSystemTime(start);
    pinNodeAt('26.14.0');
    const state: NotifyState = { consecutiveFailures: 0 };
    await tick(state, '26.13.1');
    delete state.lastNodeDriftFirstSeenAt;
    vi.setSystemTime(start + 30 * 3_600_000);
    pinNodeAt('26.14.1');
    await tick(state, '26.13.1');
    expect(sent.map(({ priority }) => priority)).toEqual(['2', '3']);
  });

  it('NodeDrift_WhenOnlyItsStartWasLeftInTheStateAndNodeIsRight_ForgetsIt', async () => {
    pinNodeAt('26.14.0');
    const state: NotifyState = { consecutiveFailures: 0, lastNodeDriftFirstSeenAt: '2026-10-01T00:00:00Z' };
    await tick(state, '26.14.0');
    pinNodeAt('26.14.1');
    await tick(state, '26.14.0');
    expect(sent.map(({ priority }) => priority)).toEqual(['2']);
  });

  it('NodeDrift_WhenASecondUpdateArrivesWithinTheDay_IsReportedAtOnce', async () => {
    const state: NotifyState = { consecutiveFailures: 0 };
    pinNodeAt('26.14.0');
    await tick(state, '26.13.1');
    pinNodeAt('26.14.1');
    await tick(state, '26.13.1');
    expect(sent).toHaveLength(2);
    expect(sent[1].body).toContain('older than the 26.14.1 merged on GitHub');
  });

  // The fingerprint an earlier version wrote for these two versions.
  it('NodeDrift_WhenAnEarlierVersionAlreadyReportedIt_IsNotRepeated', async () => {
    pinNodeAt('26.14.0');
    const state: NotifyState = {
      consecutiveFailures: 0,
      lastNodeDriftFingerprint: 'a7e90469612d',
      lastNodeDriftNotifiedAt: new Date().toISOString(),
    };
    await tick(state, '26.13.1');
    expect(sent).toEqual([]);
  });

  it('NodeDrift_OnceInstalled_ClearsSilentlyAndTheSameDriftAlertsAfresh', async () => {
    const state: NotifyState = { consecutiveFailures: 0 };
    pinNodeAt('26.14.0');
    await tick(state, '26.13.1');
    await tick(state, '26.14.0');
    expect(sent).toHaveLength(1);
    expect(state).toEqual({ consecutiveFailures: 0 });

    await tick(state, '26.13.1');
    expect(sent).toHaveLength(2);
  });

  it('NodeDrift_WhenThePinCannotBeRead_WarnsInTheLogAndKeepsWhatWasKnown', async () => {
    const state: NotifyState = { consecutiveFailures: 0 };
    pinNodeAt('26.14.0');
    await tick(state, '26.13.1');
    const known = { ...state };

    const unreadable = ['26', 'v26.14.0', `26.14.0${String.fromCharCode(27)}[2J`, 'Run this as root'];
    for (const text of unreadable) {
      warnings = [];
      pinNodeAt(text);
      await tick(state, '26.13.1');
      expect(warnings, text).toEqual(['Node drift not checked: .nvmrc does not hold one x.y.z version and a newline']);
    }
    warnings = [];
    fs.rmSync(path.join(root, '.nvmrc'));
    await tick(state, '26.13.1');
    expect(warnings).toEqual(['Node drift not checked: .nvmrc cannot be read']);

    expect(sent).toHaveLength(1);
    expect(state).toEqual(known);
  });

  it('NodeDrift_WhenTheRunningNodeIsNotAPlainRelease_WarnsInTheLogAndSendsNothing', async () => {
    pinNodeAt('26.14.0');
    const state: NotifyState = { consecutiveFailures: 0 };
    await tick(state, '27.0.0-nightly20261101');
    expect(sent).toEqual([]);
    expect(warnings).toEqual(['Node drift not checked: the running Node is not a plain x.y.z release']);
    expect(state).toEqual({ consecutiveFailures: 0 });
  });

  it('NodeDrift_WhenReported_LeavesTheOtherKindsStateAlone', async () => {
    pinNodeAt('26.14.0');
    const state: NotifyState = { consecutiveFailures: 0, lastDependencyDriftFingerprint: 'abc' };
    await tick(state, '26.13.1');
    expect(state.lastNodeDriftFingerprint).toMatch(/^[0-9a-f]{12}$/);
    expect(state.lastDependencyDriftFingerprint).toBe('abc');
  });
});
