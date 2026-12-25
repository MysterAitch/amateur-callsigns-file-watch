import { describe, it, expect } from 'vitest';
import { spawnSync } from 'child_process';
import * as path from 'path';
import { SCHEDULED_HHMM, WINDOW_MIN, fetchWindowAt, nextFetchWindow, type FetchPolicy, type FetchWindow } from './fetch-schedule.ts';

const MODULE_URL = new URL('./fetch-schedule.ts', import.meta.url).href;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const TICK = 5 * MINUTE;

const pad = (n: number): string => String(n).padStart(2, '0');

const dailyAt = (hhmm: string): FetchPolicy[] => [{ slots: [hhmm], windowMin: 15 }];

// Runs `body` in a process whose own zone is `zone`: the only arrangement that
// sets a zone everywhere. Each case also reads back an offset, so a platform that
// ignored TZ fails on that rather than passing a test of nothing.
function inZone(zone: string, body: string): unknown {
  const script = `
    import { SCHEDULED_HHMM, WINDOW_MIN, fetchWindowAt, nextFetchWindow } from ${JSON.stringify(MODULE_URL)};
    ${body}
  `;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    encoding: 'utf8',
    cwd: path.resolve(import.meta.dirname, '..', '..'),
    env: { ...process.env, TZ: zone },
  });
  if (run.status !== 0) throw new Error(run.stderr);
  const result: unknown = JSON.parse(run.stdout);
  return result;
}

// The instant the UK's clocks change: 01:00 UTC on the last Sunday of the month.
// Worked out here rather than asked of Intl, which the schedule itself uses.
function clockChange(year: number, month: 'March' | 'October'): number {
  const lastDay = new Date(Date.UTC(year, month === 'March' ? 2 : 9, 31, 1));
  return lastDay.getTime() - lastDay.getUTCDay() * DAY;
}

const YEARS = [2024, 2025, 2026, 2027, 2028, 2029, 2030, 2031, 2032, 2033, 2034, 2035];
const CLOCK_CHANGES = YEARS.flatMap((year) => (['March', 'October'] as const).map((month) => ({ month, at: clockChange(year, month) })));

// The slots as a host on UTC read them when they were read in the host's own
// zone, which is what such a host's stored window ids were made by.
function windowOnAUtcHost(now: Date): FetchWindow | null {
  const date = `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-${pad(now.getUTCDate())}`;
  for (const hhmm of SCHEDULED_HHMM) {
    const slot = Date.parse(`${date}T${hhmm}:00Z`);
    if (Math.abs(now.getTime() - slot) > WINDOW_MIN * MINUTE) continue;
    return { windowId: `${date}T${hhmm}`, opensAt: new Date(slot - WINDOW_MIN * MINUTE), closesAt: new Date(slot + WINDOW_MIN * MINUTE) };
  }
  return null;
}

describe('fetchWindowAt', { tags: ['unit'] }, () => {
  it('FetchWindow_AtEitherEdgeOfASlot_IsOpen', () => {
    expect(fetchWindowAt(new Date('2026-07-04T09:45:00+01:00'))?.windowId).toBe('2026-07-04T10:00');
    expect(fetchWindowAt(new Date('2026-07-04T10:15:00+01:00'))?.windowId).toBe('2026-07-04T10:00');
  });

  it('FetchWindow_OneSecondOutsideEitherEdge_IsClosed', () => {
    expect(fetchWindowAt(new Date('2026-07-04T09:44:59+01:00'))).toBeNull();
    expect(fetchWindowAt(new Date('2026-07-04T10:15:01+01:00'))).toBeNull();
  });

  it('FetchWindow_WhenOpen_StatesWhenItOpenedAndCloses', () => {
    const window = fetchWindowAt(new Date('2026-07-04T18:01:00+01:00'));
    expect(window?.opensAt).toEqual(new Date('2026-07-04T17:45:00+01:00'));
    expect(window?.closesAt).toEqual(new Date('2026-07-04T18:15:00+01:00'));
  });

  it('FetchWindow_OverEveryMinuteOfAWeek_IsOpenForFourWindowsADay', () => {
    const perWindow = new Map<string, number>();
    for (let at = Date.parse('2026-10-22T00:00:00+01:00'); at < Date.parse('2026-10-29T00:00:00Z'); at += MINUTE) {
      const id = fetchWindowAt(new Date(at))?.windowId;
      if (id !== undefined) perWindow.set(id, (perWindow.get(id) ?? 0) + 1);
    }
    const days = ['22', '23', '24', '25', '26', '27', '28'];
    // Each is 31 whole minutes, counting both edges.
    expect([...perWindow]).toEqual(days.flatMap((day) => SCHEDULED_HHMM.map((hhmm) => [`2026-10-${day}T${hhmm}`, 31])));
  });

  it('FetchWindow_WhenASlotIsJustAfterMidnight_OpensTheEveningBeforeUnderTheSlotsOwnDate', () => {
    const window = fetchWindowAt(new Date('2026-07-04T23:55:00+01:00'), dailyAt('00:05'));
    expect(window?.windowId).toBe('2026-07-05T00:05');
    expect(window?.opensAt).toEqual(new Date('2026-07-04T23:50:00+01:00'));
    expect(fetchWindowAt(new Date('2026-07-05T00:20:00+01:00'), dailyAt('00:05'))?.windowId).toBe('2026-07-05T00:05');
  });

  it('FetchWindow_WhenASlotIsJustBeforeMidnight_StaysOpenIntoTheNextDayUnderTheSlotsOwnDate', () => {
    const window = fetchWindowAt(new Date('2027-01-01T00:05:00Z'), dailyAt('23:55'));
    expect(window?.windowId).toBe('2026-12-31T23:55');
    expect(window?.closesAt).toEqual(new Date('2027-01-01T00:10:00Z'));
    expect(fetchWindowAt(new Date('2027-01-01T00:11:00Z'), dailyAt('23:55'))).toBeNull();
  });
});

describe('nextFetchWindow', { tags: ['unit'] }, () => {
  it('NextWindow_BetweenSlots_IsTheNextOneToday', () => {
    expect(nextFetchWindow(new Date('2026-07-04T12:00:00+01:00')).windowId).toBe('2026-07-04T14:00');
  });

  it('NextWindow_AfterTheLastSlot_IsTomorrowsFirst', () => {
    expect(nextFetchWindow(new Date('2026-07-31T22:00:00+01:00')).windowId).toBe('2026-08-01T03:00');
  });

  it('NextWindow_WhileOneIsOpen_IsTheOneAfterIt', () => {
    expect(nextFetchWindow(new Date('2026-07-04T10:05:00+01:00')).windowId).toBe('2026-07-04T14:00');
  });

  it('NextWindow_WhenItOpensBeforeMidnight_IsFoundTheEveningBefore', () => {
    const next = nextFetchWindow(new Date('2026-07-04T12:00:00+01:00'), dailyAt('00:05'));
    expect(next.windowId).toBe('2026-07-05T00:05');
    expect(next.opensAt).toEqual(new Date('2026-07-04T23:50:00+01:00'));
  });
});

describe('fetch windows of several policies', { tags: ['unit'] }, () => {
  const policies: FetchPolicy[] = [{ slots: ['10:00', '18:00'], windowMin: 15 }, { slots: ['07:00', '12:00'], windowMin: 5 }];

  // What keeps a package install out of every source's windows, not only the first's.
  it('FetchWindow_WhenOnlyOnePolicyHasOneOpen_IsThatOne', () => {
    expect(fetchWindowAt(new Date('2026-12-01T07:04:00Z'), policies)?.windowId).toBe('2026-12-01T07:00');
    expect(fetchWindowAt(new Date('2026-12-01T10:14:00Z'), policies)?.windowId).toBe('2026-12-01T10:00');
    // Within fifteen minutes of 07:00, but not within that policy's five.
    expect(fetchWindowAt(new Date('2026-12-01T07:06:00Z'), policies)).toBeNull();
  });

  it('NextWindow_WhenPoliciesInterleave_IsTheEarliestOfAny', () => {
    const next: string[] = [];
    for (let at = new Date('2026-12-01T00:00:00Z'); next.length < 5; at = nextFetchWindow(at, policies).opensAt) next.push(nextFetchWindow(at, policies).windowId);
    expect(next).toEqual(['2026-12-01T07:00', '2026-12-01T10:00', '2026-12-01T12:00', '2026-12-01T18:00', '2026-12-02T07:00']);
  });
});

describe('fetch windows whatever the host zone',{ tags: ['unit'] }, () => {
  // The 2026-09-22 publication was fetched at 13:45 UTC, 14:45 in London, by a
  // host on UTC that took its own 14:00 for the slot.
  it('FetchWindow_WhateverZoneTheHostIsIn_IsOpenAtLondonsTwoInTheAfternoonAndNotAnHourLater', () => {
    const offsets = { UTC: 0, 'Europe/London': -60, 'Pacific/Auckland': -720, 'America/St_Johns': 150 };
    for (const [zone, offset] of Object.entries(offsets)) {
      expect(inZone(zone, `
        const at = (z) => fetchWindowAt(new Date(z))?.windowId ?? null;
        console.log(JSON.stringify({
          offset: new Date('2026-09-22T13:00:00Z').getTimezoneOffset(),
          atTwo: at('2026-09-22T13:00:00Z'),
          whenItWasFetched: at('2026-09-22T13:45:31Z'),
          next: nextFetchWindow(new Date('2026-09-22T13:45:31Z')),
        }));
      `), zone).toEqual({
        offset,
        atTwo: '2026-09-22T14:00',
        whenItWasFetched: null,
        next: { windowId: '2026-09-22T18:00', opensAt: '2026-09-22T16:45:00.000Z', closesAt: '2026-09-22T17:15:00.000Z' },
      });
    }
  });
});

describe('fetch windows where the clocks cannot be read', { tags: ['unit'] }, () => {
  // "No window open" at every tick would be a host that never fetches and looks
  // healthy; a tick that throws fails, and the unit's own alert says so.
  it('FetchWindow_WhenNoTimeCanBeReadFromIntl_ThrowsRatherThanReportingNoWindow', () => {
    expect(inZone('UTC', `
      Intl.DateTimeFormat.prototype.formatToParts = () => [];
      let outcome;
      try { outcome = fetchWindowAt(new Date('2026-12-01T14:00:00Z')); } catch (err) { outcome = err.message; }
      console.log(JSON.stringify(outcome));
    `)).toBe('The time in Europe/London cannot be read, so whether to fetch cannot be decided');
  });
});

describe('fetch windows against those of a host that read its own zone',{ tags: ['unit'] }, () => {
  // Winter is the time from one October change to the next March one.
  it('FetchWindows_ThroughAWholeWinter_AreTheSameWindowsAsOnAHostOnUtc', () => {
    for (const year of [2025, 2026, 2027]) {
      const [start, end] = [clockChange(year, 'October'), clockChange(year + 1, 'March')];
      const expected: FetchWindow[] = [];
      for (let at = start; at < end; at += TICK) {
        const window = windowOnAUtcHost(new Date(at));
        if (window !== null && window.windowId !== expected.at(-1)?.windowId) expected.push(window);
      }
      // 21 or 22 weeks of four windows a day.
      expect(expected.length, String(year)).toBeGreaterThanOrEqual(21 * 7 * 4);

      // Every window there is, each found from the opening of the one before.
      const found: FetchWindow[] = [];
      for (let next = nextFetchWindow(new Date(start)); next.opensAt.getTime() < end; next = nextFetchWindow(next.opensAt)) found.push(next);
      expect(found).toEqual(expected);
      for (const window of expected) {
        const [opens, closes] = [window.opensAt.getTime(), window.closesAt.getTime()];
        expect([opens - 1000, opens, closes, closes + 1000].map((at) => fetchWindowAt(new Date(at))), window.windowId)
          .toEqual([null, window, window, null]);
      }
    }
  });

  it('FetchWindow_OnceSummerTimeBegins_DiffersFromAHostOnUtc', () => {
    const first = new Date('2026-03-29T02:00:00Z');
    expect(fetchWindowAt(first)?.windowId).toBe('2026-03-29T03:00');
    expect(windowOnAUtcHost(first)).toBeNull();
  });

  it('FetchWindow_AtEveryTickAroundEveryClockChange_IsTheSameAsOnAHostOnLondonTime', () => {
    const result = inZone('Europe/London', `
      const pad = (n) => String(n).padStart(2, '0');
      const own = (now) => {
        for (const hhmm of SCHEDULED_HHMM) {
          const [h, m] = hhmm.split(':').map(Number);
          const slot = new Date(now);
          slot.setHours(h, m, 0, 0);
          if (Math.abs(now - slot) > WINDOW_MIN * 60000) continue;
          return now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()) + 'T' + hhmm;
        }
        return null;
      };
      let open = 0;
      const different = [];
      for (const change of ${JSON.stringify(CLOCK_CHANGES.map(({ at }) => at))}) {
        for (let at = change - ${DAY}; at < change + ${DAY}; at += ${TICK}) {
          const now = new Date(at);
          const expected = own(now);
          if (expected !== null) open += 1;
          if ((fetchWindowAt(now)?.windowId ?? null) !== expected) different.push(now.toISOString());
        }
      }
      console.log(JSON.stringify({ summerOffset: new Date('2026-07-01T12:00:00Z').getTimezoneOffset(), open, different }));
    `);
    // Eight windows in each two days, each open for seven ticks.
    expect(result).toEqual({ summerOffset: -60, open: CLOCK_CHANGES.length * 8 * 7, different: [] });
  });
});

describe('fetch windows across a clock change', { tags: ['unit'] }, () => {
  const london = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  // How many times that day London's clocks show a time: once, but for the hour
  // that a change skips or repeats.
  const occurrences = (day: number, hhmm: string): number => {
    const [h, m] = hhmm.split(':').map(Number);
    const asUtc = new Date(day).setUTCHours(h, m, 0, 0);
    return [asUtc, asUtc - HOUR].filter((at) => london.format(at) === hhmm).length;
  };

  it('ClockChange_InEveryYearCovered_IsWhereTheseTestsPutIt', () => {
    for (const { month, at } of CLOCK_CHANGES) {
      const [before, after] = month === 'March' ? ['00:59', '02:00'] : ['01:59', '01:00'];
      expect([london.format(at - MINUTE), london.format(at)], new Date(at).toISOString()).toEqual([before, after]);
    }
  });

  it('Slots_OnTheDayOfEveryClockChange_AreOutsideTheHourSkippedOrRepeated', () => {
    for (const { month, at } of CLOCK_CHANGES) {
      for (const hhmm of SCHEDULED_HHMM) expect(occurrences(at, hhmm), `${hhmm} on ${new Date(at).toISOString()}`).toBe(1);
      expect(occurrences(at, '01:30')).toBe(month === 'March' ? 0 : 2);
    }
  });

  it('FetchWindows_AroundEveryClockChange_OpenOnceEachAtTheirLondonTimeWithNoneSkippedOrDoubled', () => {
    for (const { at: change } of CLOCK_CHANGES) {
      const midnight = new Date(change).setUTCHours(0, 0, 0, 0);
      const days = [-1, 0, 1].map((offset) => new Date(midnight + offset * DAY).toISOString().slice(0, 10));
      const expected = days.flatMap((day) => SCHEDULED_HHMM.map((hhmm) => `${day}T${hhmm}`));

      // Each opening is recorded as it begins, so a window that opened twice
      // would be here twice.
      const opened: string[] = [];
      let previous: string | null = null;
      for (let at = midnight - DAY; at < midnight + 2 * DAY; at += TICK) {
        const now = new Date(at);
        const window = fetchWindowAt(now);
        const id = window?.windowId ?? null;
        if (window !== null && id !== null && id !== previous) {
          opened.push(id);
          expect(nextFetchWindow(new Date(window.opensAt.getTime() - 1000))).toEqual(window);
          expect(window.closesAt.getTime() - window.opensAt.getTime(), id).toBe(2 * WINDOW_MIN * MINUTE);
          expect(london.format(window.opensAt.getTime() + WINDOW_MIN * MINUTE), id).toBe(id.slice(-5));
        }
        previous = id;
      }
      expect(opened).toEqual(expected);
    }
  });

  it('NextWindow_OnTheNightClocksGoForward_IsThreeInTheMorningSummerTime', () => {
    // 29 March 2026: 01:00 GMT becomes 02:00 BST, so 03:00 in London is 02:00 UTC.
    expect(nextFetchWindow(new Date('2026-03-28T22:00:00Z'))).toEqual({
      windowId: '2026-03-29T03:00', opensAt: new Date('2026-03-29T01:45:00Z'), closesAt: new Date('2026-03-29T02:15:00Z'),
    });
  });

  it('NextWindow_OnTheNightClocksGoBack_IsThreeInTheMorningWinterTime', () => {
    // 25 October 2026: 02:00 BST becomes 01:00 GMT, so 03:00 in London is 03:00 UTC.
    expect(nextFetchWindow(new Date('2026-10-24T22:00:00Z'))).toEqual({
      windowId: '2026-10-25T03:00', opensAt: new Date('2026-10-25T02:45:00Z'), closesAt: new Date('2026-10-25T03:15:00Z'),
    });
  });

  it('FetchWindow_WhenTheSlotsHourIsRepeated_OpensOnceOnTheFirstPass', () => {
    // 01:30 happens at 00:30Z (BST) and again at 01:30Z (GMT).
    const at = (time: string): string | null => fetchWindowAt(new Date(time), dailyAt('01:30'))?.windowId ?? null;
    expect([at('2026-10-25T00:30:00Z'), at('2026-10-25T01:30:00Z')]).toEqual(['2026-10-25T01:30', null]);
  });

  it('FetchWindow_WhenTheSlotsHourIsSkipped_StillOpensOnceThatDay', () => {
    // 01:30 does not exist on 29 March 2026; the slot falls at 02:30 BST, 01:30Z.
    const at = (time: string): string | null => fetchWindowAt(new Date(time), dailyAt('01:30'))?.windowId ?? null;
    expect([at('2026-03-29T00:30:00Z'), at('2026-03-29T01:30:00Z')]).toEqual([null, '2026-03-29T01:30']);
  });
});
