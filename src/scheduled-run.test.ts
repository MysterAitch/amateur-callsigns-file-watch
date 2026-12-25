import { describe, it, expect } from 'vitest';
import { buildCommitMessage, shouldRunNow, shouldNotifyDrift, shouldNotifyGitFailure, type NotifyState } from './scheduled-run.ts';
import { FETCH_POLICIES, fetchWindowAt, type FetchPolicy } from './shared/fetch-schedule.ts';
import { OFCOM_AMATEUR_SOURCE_KEY } from './sources/ofcom-amateur/constants.ts';

// Test names follow Subject_Scenario_Outcome per project convention. The
// scheduled-run decision function is pure - state and a Date in, decision out -
// so it's exhaustively testable without any environment setup. The slots are on
// London's clocks, so each Date states its offset: +01:00 in summer, Z in winter.

describe('shouldRunNow', { tags: ['unit'] }, () => {
  const emptyState = { consecutiveFailures: 0 };

  describe('scheduled-window boundaries', () => {
    it('ShouldRunNow_WhenExactlyAtScheduledTime_Runs', () => {
      const at03 = new Date('2026-07-04T03:00:00+01:00');
      const decision = shouldRunNow(emptyState, at03);
      expect(decision.action).toBe('run');
      expect(decision.windowId).toBe('2026-07-04T03:00');
    });

    it('ShouldRunNow_WhenWithinLeadingEdgeOfWindow_Runs', () => {
      // 5 minutes before scheduled 03:00 slot - inside +/- 15-min window.
      const at0255 = new Date('2026-07-04T02:55:00+01:00');
      expect(shouldRunNow(emptyState, at0255).action).toBe('run');
    });

    it('ShouldRunNow_WhenWithinTrailingEdgeOfWindow_Runs', () => {
      // 14 minutes after 10:00 - still inside +/- 15-min window.
      const at1014 = new Date('2026-07-04T10:14:00+01:00');
      expect(shouldRunNow(emptyState, at1014).action).toBe('run');
    });

    it('ShouldRunNow_WhenJustOutsideLeadingWindow_Skips', () => {
      // 16 minutes before 03:00 - just outside the tolerance.
      const at0244 = new Date('2026-07-04T02:44:00+01:00');
      const decision = shouldRunNow(emptyState, at0244);
      expect(decision.action).toBe('skip');
      expect(decision.reason).toMatch(/not within any scheduled window/);
    });

    it('ShouldRunNow_WhenJustOutsideTrailingWindow_Skips', () => {
      // 16 minutes after 10:00 - just outside the tolerance.
      const at1016 = new Date('2026-07-04T10:16:00+01:00');
      expect(shouldRunNow(emptyState, at1016).action).toBe('skip');
    });

    it('ShouldRunNow_WhenFarFromAnyScheduledSlot_Skips', () => {
      // Midday is nowhere near any scheduled slot.
      const atMidday = new Date('2026-07-04T12:00:00+01:00');
      expect(shouldRunNow(emptyState, atMidday).action).toBe('skip');
    });
  });

  describe('already-ran deduplication within a window', () => {
    it('ShouldRunNow_WhenInWindowButAlreadyRanThisWindow_Skips', () => {
      const at1005 = new Date('2026-07-04T10:05:00+01:00');
      const state = { consecutiveFailures: 0, lastRunWindowId: '2026-07-04T10:00' };
      const decision = shouldRunNow(state, at1005);
      expect(decision.action).toBe('skip');
      expect(decision.reason).toContain('already ran');
    });

    it('ShouldRunNow_WhenPreviousWindowWasSameSlotYesterday_Runs', () => {
      // Same 18:00 slot as prior day - windowId differs by date, so we run.
      const nextDay = new Date('2026-07-05T18:00:00+01:00');
      const state = { consecutiveFailures: 0, lastRunWindowId: '2026-07-04T18:00' };
      expect(shouldRunNow(state, nextDay).action).toBe('run');
    });

    it('ShouldRunNow_WhenPreviousWindowWasEarlierSlotSameDay_Runs', () => {
      // Ran at 03:00, now at 10:00 - different slots, different windowIds,
      // second slot still fires.
      const at10 = new Date('2026-07-04T10:00:00+01:00');
      const state = { consecutiveFailures: 0, lastRunWindowId: '2026-07-04T03:00' };
      const decision = shouldRunNow(state, at10);
      expect(decision.action).toBe('run');
      expect(decision.windowId).toBe('2026-07-04T10:00');
    });
  });

  describe('all four scheduled slots fire independently', () => {
    it.each([
      ['03:00', new Date('2026-07-04T03:00:00+01:00')],
      ['10:00', new Date('2026-07-04T10:00:00+01:00')],
      ['14:00', new Date('2026-07-04T14:00:00+01:00')],
      ['18:00', new Date('2026-07-04T18:00:00+01:00')],
    ])('ShouldRunNow_WhenAt%s_Runs', (_label, when) => {
      expect(shouldRunNow(emptyState, when).action).toBe('run');
    });
  });

  describe('14:00 slot specifically halves the 10:00-18:00 gap', () => {
    it('ShouldRunNow_WhenAtMidday_StillSkips', () => {
      // 12:00 is >15 min from both 10:00 and 14:00 so it's outside both windows.
      const at1200 = new Date('2026-07-04T12:00:00+01:00');
      expect(shouldRunNow(emptyState, at1200).action).toBe('skip');
    });

    it('ShouldRunNow_WhenAt14ColonLeadingEdge_Runs', () => {
      // 13:45 is exactly at the leading edge of the 14:00 window.
      const at1345 = new Date('2026-07-04T13:45:00+01:00');
      const decision = shouldRunNow(emptyState, at1345);
      expect(decision.action).toBe('run');
      expect(decision.windowId).toBe('2026-07-04T14:00');
    });
  });

  describe('windowId provenance in decision', () => {
    it('ShouldRunNow_WhenRunning_ReturnsCanonicalWindowId', () => {
      const at18 = new Date('2026-11-01T18:07:00Z');
      const decision = shouldRunNow(emptyState, at18);
      expect(decision.windowId).toBe('2026-11-01T18:00');
    });
  });
});

describe('fetching each source by its own policy', { tags: ['unit'] }, () => {
  const TICK_MS = 5 * 60_000;
  const DAILY_AT_SEVEN: FetchPolicy = { slots: ['07:00'], windowMin: 10 };
  // Shares one slot with the default, so that the same window id is due for both.
  const TWICE: FetchPolicy = { slots: ['10:00', '21:30'], windowMin: 15 };

  // Every window each source runs in over 1 and 2 December 2026, each keeping its
  // own last window. Every tick asks about all of them, as one host would.
  function runs(policies: Record<string, FetchPolicy | undefined>): Record<string, string[]> {
    const start = Date.parse('2026-12-01T00:00:00Z');
    const sources = Object.entries(policies).map(([name, policy]) => ({ name, policy, state: { consecutiveFailures: 0 } as NotifyState, ran: [] as string[] }));
    for (let now = start; now < start + 2 * 24 * 3_600_000; now += TICK_MS) {
      for (const { policy, state, ran } of sources) {
        const { action, windowId } = shouldRunNow(state, new Date(now), policy);
        if (action !== 'run' || windowId === undefined) continue;
        state.lastRunWindowId = windowId;
        ran.push(windowId);
      }
    }
    return Object.fromEntries(sources.map(({ name, ran }) => [name, ran]));
  }

  const onBothDays = (...slots: string[]): string[] => ['2026-12-01', '2026-12-02'].flatMap((day) => slots.map((slot) => `${day}T${slot}`));

  it('FetchPolicies_WhenTwoSourcesDiffer_EachRunsInItsOwnWindowsOnce', () => {
    expect(runs({ usual: undefined, daily: DAILY_AT_SEVEN, twice: TWICE })).toEqual({
      usual: onBothDays('03:00', '10:00', '14:00', '18:00'),
      daily: onBothDays('07:00'),
      twice: onBothDays('10:00', '21:30'),
    });
  });

  it('FetchPolicy_WhenItsWindowIsNarrower_SkipsWhereTheUsualWidthWouldRun', () => {
    const elevenMinutesPast = new Date('2026-12-01T07:11:00Z');
    const state: NotifyState = { consecutiveFailures: 0 };
    expect(shouldRunNow(state, elevenMinutesPast, DAILY_AT_SEVEN).action).toBe('skip');
    expect(shouldRunNow(state, elevenMinutesPast, { ...DAILY_AT_SEVEN, windowMin: 15 })).toEqual({
      action: 'run', reason: 'within 15min of window 2026-12-01T07:00', windowId: '2026-12-01T07:00',
    });
  });

  it('FetchPolicy_OfTheOfcomSource_IsTheOneItHadWhenThereWasOnlyOne', () => {
    expect(FETCH_POLICIES[OFCOM_AMATEUR_SOURCE_KEY]).toEqual({ slots: ['03:00', '10:00', '14:00', '18:00'], windowMin: 15 });
  });
});

// The host pulls this code between two ticks, and its stored lastRunWindowId was
// made by the code before: slots on the host's own clocks. On a host kept on
// London time those are the same slots (fetch-schedule.test.ts compares them), so
// what is left to show is a host on UTC. Every tick of a day is tried as the last
// one to run the earlier code. The slots are those of that pull, given here so
// that a later change to the schedule does not reach these tests. They describe
// one event, and can be deleted once the fetch host has pulled past it.
describe('fetching across the pull that moves the slots to London time', { tags: ['unit'] }, () => {
  const TICK_MS = 5 * 60_000;
  const SLOTS = ['03:00', '10:00', '14:00', '18:00'];

  // The earlier rule, on a host whose own clocks are UTC's.
  function windowOnAUtcHost(now: number): string | null {
    const date = new Date(now).toISOString().slice(0, 10);
    const slot = SLOTS.find((hhmm) => Math.abs(now - Date.parse(`${date}T${hhmm}:00Z`)) <= 15 * 60_000);
    return slot === undefined ? null : `${date}T${slot}`;
  }

  const windowInLondon = (now: number): string | null => fetchWindowAt(new Date(now), [{ slots: SLOTS, windowMin: 15 }])?.windowId ?? null;

  // The windows fetched in on three days, the pull being made by the tick at
  // `pulledAt` on the second.
  function fetchedIn(ticks: readonly number[], pulledAt: number): string[] {
    const fetched: string[] = [];
    for (const now of ticks) {
      const windowId = now <= pulledAt ? windowOnAUtcHost(now) : windowInLondon(now);
      // Both rules skip the window they last ran in, and only that one.
      if (windowId === null || windowId === fetched.at(-1)) continue;
      fetched.push(windowId);
    }
    return fetched;
  }

  // What each possible moment of the pull costs, for the days around `day`. The
  // timer starts a tick up to 15 seconds late (RandomizedDelaySec), and a tick due
  // as a window closes then comes after it.
  function outcomes(day: string, lateMs: number): Array<{ pulledAt: string; missed: string[]; repeated: string[] }> {
    const start = Date.parse(`${day}T00:00:00Z`) - 24 * 3_600_000;
    const all = Array.from({ length: 3 * 24 * 12 }, (_, i) => start + i * TICK_MS + lateMs);
    const dates = [0, 1, 2].map((i) => new Date(start + i * 24 * 3_600_000).toISOString().slice(0, 10));
    const wanted = dates.flatMap((date) => SLOTS.map((slot) => `${date}T${slot}`));
    // Only a tick in a window under one rule or the other can fetch.
    const ticks = all.filter((now) => windowOnAUtcHost(now) !== null || windowInLondon(now) !== null);
    return all.slice(288, 576).map((pulledAt) => {
      const fetched = fetchedIn(ticks, pulledAt);
      return {
        pulledAt: new Date(pulledAt).toISOString().slice(11, 16),
        missed: wanted.filter((id) => !fetched.includes(id)),
        repeated: fetched.filter((id, i) => fetched.indexOf(id) !== i),
      };
    });
  }

  it('SlotsMovedToLondonTime_WhenPulledAtAnyTickOfAWinterDay_FetchesInEveryWindowOnce', () => {
    for (const [day, lateMs] of [['2026-12-24', 0], ['2026-12-24', 10_000], ['2027-02-14', 10_000]] as const) {
      const all = outcomes(day, lateMs);
      expect(all).toHaveLength(288);
      expect(all.filter(({ missed, repeated }) => missed.length + repeated.length > 0)).toEqual([]);
    }
  });

  // Each slot comes an hour earlier than the host had it. One is lost where the
  // pull falls between the end of its new window and the start of its old one.
  it('SlotsMovedToLondonTime_WhenPulledInSummer_NeverRepeatsAndMissesOneSlotOnlyJustBeforeItsOldWindow', () => {
    const minutes = ['15', '20', '25', '30', '35', '40'];
    for (const [lateMs, missedAt] of [[0, minutes], [10_000, ['10', ...minutes]]] as const) {
      const all = outcomes('2026-07-01', lateMs);
      expect(all).toHaveLength(288);
      expect(all.filter(({ repeated }) => repeated.length > 0)).toEqual([]);
      expect(all.filter(({ missed }) => missed.length > 0), `${lateMs} ms late`).toEqual(SLOTS.flatMap((slot) => {
        const before = String(Number(slot.slice(0, 2)) - 1).padStart(2, '0');
        return missedAt.map((minute) => ({ pulledAt: `${before}:${minute}`, missed: [`2026-07-01T${slot}`], repeated: [] }));
      }));
    }
  });
});

describe('shouldNotifyDrift', { tags: ['unit'] }, () => {
  const NOW = new Date('2026-07-06T12:00:00Z');
  const drift = { drifted: true, fingerprint: 'abc123', summary: 'foo.service' };

  it('ShouldNotifyDrift_WhenNotDrifted_DoesNotNotify', () => {
    const nodrift = { drifted: false, fingerprint: '', summary: '' };
    expect(shouldNotifyDrift(nodrift, undefined, undefined, NOW).notify).toBe(false);
    // Even if a prior notify exists, resolution = quiet
    expect(shouldNotifyDrift(nodrift, 'old', '2026-07-05T12:00:00Z', NOW).notify).toBe(false);
  });

  it('ShouldNotifyDrift_WhenDriftedForFirstTime_Notifies', () => {
    const decision = shouldNotifyDrift(drift, undefined, undefined, NOW);
    expect(decision.notify).toBe(true);
    expect(decision.reason).toMatch(/no prior notify recorded|new or changed/);
  });

  it('ShouldNotifyDrift_WhenFingerprintChanged_NotifiesEvenIfRecentlyNotified', () => {
    // We notified 1h ago about a different drift; now a fresh fingerprint
    // means a genuinely-new drift state - notify again immediately.
    const oneHourAgo = new Date(NOW.getTime() - 60 * 60_000).toISOString();
    const decision = shouldNotifyDrift(drift, 'different-fp', oneHourAgo, NOW);
    expect(decision.notify).toBe(true);
    expect(decision.reason).toBe('new or changed drift state');
  });

  it('ShouldNotifyDrift_WhenSameFingerprintAndRecentlyNotified_Suppresses', () => {
    const oneHourAgo = new Date(NOW.getTime() - 60 * 60_000).toISOString();
    const decision = shouldNotifyDrift(drift, 'abc123', oneHourAgo, NOW);
    expect(decision.notify).toBe(false);
    expect(decision.reason).toMatch(/< 24h/);
  });

  it('ShouldNotifyDrift_WhenSameFingerprintButLastNotifyOver24hAgo_Notifies', () => {
    const yesterday = new Date(NOW.getTime() - 25 * 60 * 60_000).toISOString();
    const decision = shouldNotifyDrift(drift, 'abc123', yesterday, NOW);
    expect(decision.notify).toBe(true);
    expect(decision.reason).toMatch(/since last notify/);
  });

  it('ShouldNotifyDrift_WhenExactly24hSinceLastNotify_Notifies', () => {
    // Boundary: >= 24h triggers.
    const exactly24h = new Date(NOW.getTime() - 24 * 60 * 60_000).toISOString();
    expect(shouldNotifyDrift(drift, 'abc123', exactly24h, NOW).notify).toBe(true);
  });

  it('ShouldNotifyDrift_WhenSlightlyUnder24h_Suppresses', () => {
    // Just under the boundary - still within suppression window.
    const almost24h = new Date(NOW.getTime() - 23.9 * 60 * 60_000).toISOString();
    expect(shouldNotifyDrift(drift, 'abc123', almost24h, NOW).notify).toBe(false);
  });
});

describe('shouldNotifyGitFailure', { tags: ['unit'] }, () => {
  const NOW = new Date('2026-07-06T12:00:00Z');
  const FP = 'a1b2c3d4e5f6';

  it('ShouldNotifyGitFailure_WhenFirstObservation_Notifies', () => {
    const decision = shouldNotifyGitFailure(FP, undefined, undefined, NOW);
    expect(decision.notify).toBe(true);
    expect(decision.reason).toMatch(/new or changed failure|no prior notify/);
  });

  it('ShouldNotifyGitFailure_WhenFingerprintChanged_NotifiesEvenIfRecentlyNotified', () => {
    const oneHourAgo = new Date(NOW.getTime() - 60 * 60_000).toISOString();
    const decision = shouldNotifyGitFailure(FP, 'different-fp', oneHourAgo, NOW);
    expect(decision.notify).toBe(true);
    expect(decision.reason).toBe('new or changed failure');
  });

  it('ShouldNotifyGitFailure_WhenSameFingerprintAndRecentlyNotified_Suppresses', () => {
    const oneHourAgo = new Date(NOW.getTime() - 60 * 60_000).toISOString();
    const decision = shouldNotifyGitFailure(FP, FP, oneHourAgo, NOW);
    expect(decision.notify).toBe(false);
    expect(decision.reason).toMatch(/< 24h/);
  });

  it('ShouldNotifyGitFailure_WhenSameFingerprintButOver24hSinceLastNotify_Notifies', () => {
    const yesterday = new Date(NOW.getTime() - 25 * 60 * 60_000).toISOString();
    const decision = shouldNotifyGitFailure(FP, FP, yesterday, NOW);
    expect(decision.notify).toBe(true);
    expect(decision.reason).toMatch(/since last notify/);
  });

  it('ShouldNotifyGitFailure_WhenExactly24h_Notifies', () => {
    const exactly24h = new Date(NOW.getTime() - 24 * 60 * 60_000).toISOString();
    expect(shouldNotifyGitFailure(FP, FP, exactly24h, NOW).notify).toBe(true);
  });
});

describe('the commit message of a new publication', { tags: ['unit'] }, () => {
  const published = (diffSummary: Parameters<typeof buildCommitMessage>[0]['diffSummary']): Parameters<typeof buildCommitMessage>[0] =>
    ({ archiveKey: '2026-09-22', wasNewArchiveEntry: true, recordCount: 163_342, ofcomReportedUpdate: '22 September 2026', diffSummary });
  const SUBJECT = 'Update amateur callsigns CSV (Ofcom updated: 22 September 2026)';

  it('CommitMessage_WhenTheColumnsAreThePreviousOnes_CountsAddedRemovedAndChangedRecords', () => {
    const message = buildCommitMessage(published({
      previousArchiveKey: '2026-06-23', currentRecordCount: 163_342,
      unchanged: 100, columnSetChangedOnly: 0, fieldChanged: 41, added: 1200, removed: 7, columnsAdded: [], columnsRemoved: [],
    }));
    expect(message).toBe(`${SUBJECT}\n\nvs archive/2026-06-23/: 1200 added, 7 removed, 41 field-changed`);
  });

  it('CommitMessage_WhenThePublicationAddedAColumn_CountsTheRecordsThatDifferOnlyInThatApart', () => {
    const message = buildCommitMessage(published({
      previousArchiveKey: '2026-06-23', currentRecordCount: 163_342,
      unchanged: 0, columnSetChangedOnly: 151_795, fieldChanged: 6259, added: 5288, removed: 264,
      columnsAdded: ['Licence_Version.Licence_Issued_Date__c'], columnsRemoved: [],
    }));
    expect(message).toBe(`${SUBJECT}\n\nvs archive/2026-06-23/: 5288 added, 264 removed, 6259 field-changed, 151795 changed only by the column set (1 added, 0 removed)`);
  });

  it('CommitMessage_WhenOnlyTheColumnsChanged_StillSaysSo', () => {
    // No callsign added or removed and no value changed: the column change is
    // the whole of what happened, and a message without it would say nothing.
    const message = buildCommitMessage(published({
      previousArchiveKey: '2026-06-23', currentRecordCount: 3,
      unchanged: 0, columnSetChangedOnly: 3, fieldChanged: 0, added: 0, removed: 0, columnsAdded: [], columnsRemoved: ['Type__c'],
    }));
    expect(message).toBe(`${SUBJECT}\n\nvs archive/2026-06-23/: 0 added, 0 removed, 0 field-changed, 3 changed only by the column set (0 added, 1 removed)`);
  });

  it('CommitMessage_WhenAColumnNameIsHostile_CarriesNoneOfIt', () => {
    const message = buildCommitMessage(published({
      previousArchiveKey: '2026-06-23', currentRecordCount: 3,
      unchanged: 0, columnSetChangedOnly: 3, fieldChanged: 0, added: 0, removed: 0, columnsAdded: ['x"; echo $(id)\nSigned-off-by: nobody'], columnsRemoved: [],
    }));
    expect(message.split('\n')).toHaveLength(3);
    expect(message).not.toMatch(/echo|Signed-off-by/);
  });

  it('CommitMessage_WhenNothingChanged_IsTheSubjectAlone', () => {
    const message = buildCommitMessage(published({
      previousArchiveKey: '2026-06-23', currentRecordCount: 3,
      unchanged: 3, columnSetChangedOnly: 0, fieldChanged: 0, added: 0, removed: 0, columnsAdded: [], columnsRemoved: [],
    }));
    expect(message).toBe(SUBJECT);
  });

  it('CommitMessage_WhenThereIsNoPreviousPublication_IsTheSubjectAlone', () => {
    expect(buildCommitMessage(published({ currentRecordCount: 3 }))).toBe(SUBJECT);
  });
});
