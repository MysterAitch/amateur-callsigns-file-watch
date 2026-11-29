import { describe, it, expect } from 'vitest';
import { spawnSync } from 'child_process';
import * as path from 'path';
import { SCHEDULED_HHMM, WINDOW_MIN, fetchWindowAt, nextFetchWindow } from './fetch-schedule.ts';

const MODULE_URL = new URL('./fetch-schedule.ts', import.meta.url).href;

// The clock-change cases need a named zone, and CI runs in UTC. A child process
// started with TZ set is the only arrangement that holds everywhere, so each
// case states the offset it expects first: a platform that ignored TZ fails on
// that line rather than passing a test of nothing.
function inZone(zone: string, body: string): unknown {
  const script = `
    import { fetchWindowAt, nextFetchWindow } from ${JSON.stringify(MODULE_URL)};
    const iso = (w) => w && { id: w.windowId, opens: w.opensAt.toISOString(), closes: w.closesAt.toISOString() };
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

describe('fetchWindowAt', { tags: ['unit'] }, () => {
  it('FetchWindow_AtEitherEdgeOfASlot_IsOpen', () => {
    expect(fetchWindowAt(new Date('2026-07-04T09:45:00'))?.windowId).toBe('2026-07-04T10:00');
    expect(fetchWindowAt(new Date('2026-07-04T10:15:00'))?.windowId).toBe('2026-07-04T10:00');
  });

  it('FetchWindow_OneSecondOutsideEitherEdge_IsClosed', () => {
    expect(fetchWindowAt(new Date('2026-07-04T09:44:59'))).toBeNull();
    expect(fetchWindowAt(new Date('2026-07-04T10:15:01'))).toBeNull();
  });

  it('FetchWindow_WhenOpen_StatesWhenItOpenedAndCloses', () => {
    const window = fetchWindowAt(new Date('2026-07-04T18:01:00'));
    expect(window?.opensAt).toEqual(new Date('2026-07-04T17:45:00'));
    expect(window?.closesAt).toEqual(new Date('2026-07-04T18:15:00'));
  });

  // The runner's own rule before the schedule was extracted, restated here as
  // the oracle: every minute of a week must give the same answer.
  it('FetchWindow_OverEveryMinuteOfAWeek_AgreesWithTheSameDayRuleTheRunnerUsed', () => {
    const pad = (n: number): string => String(n).padStart(2, '0');
    const oracle = (now: Date): string | null => {
      for (const hhmm of SCHEDULED_HHMM) {
        const [h, m] = hhmm.split(':').map(Number);
        const slot = new Date(now);
        slot.setHours(h, m, 0, 0);
        if (Math.abs(now.getTime() - slot.getTime()) / 60_000 > WINDOW_MIN) continue;
        return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${hhmm}`;
      }
      return null;
    };
    let open = 0;
    for (let i = 0; i < 7 * 24 * 60; i += 1) {
      const now = new Date(2026, 9, 22, 0, i);
      const expected = oracle(now);
      if (expected !== null) open += 1;
      expect(fetchWindowAt(now)?.windowId ?? null).toBe(expected);
    }
    // Four windows a day, each 31 whole minutes counting both edges.
    expect(open).toBe(7 * 4 * 31);
  });

  it('FetchWindow_WhenASlotIsJustAfterMidnight_OpensTheEveningBeforeUnderTheSlotsOwnDate', () => {
    const window = fetchWindowAt(new Date('2026-07-04T23:55:00'), ['00:05'], 15);
    expect(window?.windowId).toBe('2026-07-05T00:05');
    expect(window?.opensAt).toEqual(new Date('2026-07-04T23:50:00'));
    expect(fetchWindowAt(new Date('2026-07-05T00:20:00'), ['00:05'], 15)?.windowId).toBe('2026-07-05T00:05');
  });

  it('FetchWindow_WhenASlotIsJustBeforeMidnight_StaysOpenIntoTheNextDayUnderTheSlotsOwnDate', () => {
    const window = fetchWindowAt(new Date('2027-01-01T00:05:00'), ['23:55'], 15);
    expect(window?.windowId).toBe('2026-12-31T23:55');
    expect(window?.closesAt).toEqual(new Date('2027-01-01T00:10:00'));
    expect(fetchWindowAt(new Date('2027-01-01T00:11:00'), ['23:55'], 15)).toBeNull();
  });
});

describe('nextFetchWindow', { tags: ['unit'] }, () => {
  it('NextWindow_BetweenSlots_IsTheNextOneToday', () => {
    expect(nextFetchWindow(new Date('2026-07-04T12:00:00')).windowId).toBe('2026-07-04T14:00');
  });

  it('NextWindow_AfterTheLastSlot_IsTomorrowsFirst', () => {
    expect(nextFetchWindow(new Date('2026-07-31T22:00:00')).windowId).toBe('2026-08-01T03:00');
  });

  it('NextWindow_WhileOneIsOpen_IsTheOneAfterIt', () => {
    expect(nextFetchWindow(new Date('2026-07-04T10:05:00')).windowId).toBe('2026-07-04T14:00');
  });

  it('NextWindow_WhenItOpensBeforeMidnight_IsFoundTheEveningBefore', () => {
    const next = nextFetchWindow(new Date('2026-07-04T12:00:00'), ['00:05'], 15);
    expect(next.windowId).toBe('2026-07-05T00:05');
    expect(next.opensAt).toEqual(new Date('2026-07-04T23:50:00'));
  });
});

describe('fetch windows across a clock change', { tags: ['unit'] }, () => {
  it('NextWindow_OnTheNightClocksGoForward_IsThreeInTheMorningSummerTime', () => {
    // 29 March 2026: 01:00 GMT becomes 02:00 BST, so 03:00 local is 02:00 UTC.
    expect(inZone('Europe/London', `
      console.log(JSON.stringify({
        offsetBefore: new Date('2026-03-28T22:00:00Z').getTimezoneOffset(),
        next: iso(nextFetchWindow(new Date('2026-03-28T22:00:00Z'))),
      }));
    `)).toEqual({
      offsetBefore: 0,
      next: { id: '2026-03-29T03:00', opens: '2026-03-29T01:45:00.000Z', closes: '2026-03-29T02:15:00.000Z' },
    });
  });

  it('NextWindow_OnTheNightClocksGoBack_IsThreeInTheMorningWinterTime', () => {
    // 25 October 2026: 02:00 BST becomes 01:00 GMT, so 03:00 local is 03:00 UTC.
    expect(inZone('Europe/London', `
      console.log(JSON.stringify({
        offsetBefore: new Date('2026-10-24T22:00:00Z').getTimezoneOffset(),
        next: iso(nextFetchWindow(new Date('2026-10-24T22:00:00Z'))),
      }));
    `)).toEqual({
      offsetBefore: -60,
      next: { id: '2026-10-25T03:00', opens: '2026-10-25T02:45:00.000Z', closes: '2026-10-25T03:15:00.000Z' },
    });
  });

  it('FetchWindow_WhenTheSlotsHourIsRepeated_OpensOnceOnTheFirstPass', () => {
    // 01:30 happens at 00:30Z (BST) and again at 01:30Z (GMT).
    expect(inZone('Europe/London', `
      const at = (z) => fetchWindowAt(new Date(z), ['01:30'], 15)?.windowId ?? null;
      console.log(JSON.stringify([at('2026-10-25T00:30:00Z'), at('2026-10-25T01:30:00Z')]));
    `)).toEqual(['2026-10-25T01:30', null]);
  });

  it('FetchWindow_WhenTheSlotsHourIsSkipped_StillOpensOnceThatDay', () => {
    // 01:30 does not exist on 29 March 2026; the slot falls at 02:30 BST, 01:30Z.
    expect(inZone('Europe/London', `
      const at = (z) => fetchWindowAt(new Date(z), ['01:30'], 15)?.windowId ?? null;
      console.log(JSON.stringify([at('2026-03-29T00:30:00Z'), at('2026-03-29T01:30:00Z')]));
    `)).toEqual([null, '2026-03-29T01:30']);
  });
});
