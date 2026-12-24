// When the fetch host may contact Ofcom: the one statement of the slots and
// windows, shared by the scheduled run (which decides on it) and the host status
// command (which reports it). Nothing here imports a package, because the status
// command has to work on a host whose node_modules is missing.

import { REQUIRED_TIME_ZONE } from './host-deployment.ts';

// When Ofcom is fetched from, on London's clocks whatever zone the host is in.
// Read in the host's own zone, a setting could move them: the publication of
// 22 September 2026 was fetched at 13:45 UTC, 14:45 in London, by a host on UTC
// that took its own 14:00 for the slot.
//
// Slot selection rationale:
// - 03:00 catches overnight batch publications (Ofcom's automated end)
// - 10:00 catches early-morning manual publications, once staff are in
// - 14:00 catches late-morning-to-lunchtime publications (added 2026-07-06 to
//         halve the 10:00->18:00 gap; Ofcom publish manually during UK
//         business hours so the 10:00-18:00 window was the widest exposure)
// - 18:00 catches afternoon publications and end-of-day mop-up
export const SCHEDULED_HHMM: readonly string[] = ['03:00', '10:00', '14:00', '18:00'];

// Half-width of the "we're at a scheduled slot" window, in minutes. A wake-up
// at any point in [scheduled - WINDOW, scheduled + WINDOW] counts as being at
// that slot. Wider tolerates missed ticks; narrower avoids double-firing across
// slots. 15 min is comfortable for a 5-min-tick systemd timer.
export const WINDOW_MIN = 15;

// When one source is fetched: every day, in a window of `windowMin` minutes
// either side of each of `slots`.
export interface FetchPolicy {
  slots: readonly string[];
  windowMin: number;
}

export const DEFAULT_FETCH_POLICY: FetchPolicy = { slots: SCHEDULED_HHMM, windowMin: WINDOW_MIN };

// Every source the scheduled run fetches, by its source key. A source that needs
// fewer visits than the default declares its own here, and not beside its code,
// because a package install and the alerts keep clear of every source's windows.
export const FETCH_POLICIES = {
  'ofcom-amateur-callsigns': DEFAULT_FETCH_POLICY,
} satisfies Record<string, FetchPolicy>;

const EVERY_POLICY: readonly FetchPolicy[] = Object.values(FETCH_POLICIES);

export interface FetchWindow {
  // `${YYYY-MM-DD}T${HH:MM}` of the slot itself, which is not always the date
  // the window opens or closes on.
  windowId: string;
  opensAt: Date;
  closesAt: Date;
}

const DAY_MS = 24 * 60 * 60_000;

const CLOCK = new Intl.DateTimeFormat('en-GB', {
  timeZone: REQUIRED_TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

// What the clocks there show at an instant, held as the instant at which UTC
// clocks show the same: "wall time" below. Date arithmetic on it is then UTC's,
// which no clock change interrupts.
function wallTimeAt(instant: number): number {
  const part: Partial<Record<Intl.DateTimeFormatPartTypes, number>> = {};
  for (const { type, value } of CLOCK.formatToParts(instant)) part[type] = Number(value);
  const { year = NaN, month = NaN, day = NaN, hour = NaN, minute = NaN, second = NaN } = part;
  const wallTime = Date.UTC(year, month - 1, day, hour, minute, second);
  // The host's log is where this would be read, and "Invalid time value" names nothing.
  if (Number.isNaN(wallTime)) throw new Error(`The time in ${REQUIRED_TIME_ZONE} cannot be read, so whether to fetch cannot be decided`);
  return wallTime;
}

// The instant at which the clocks there show a wall time. Of a time shown twice,
// the first; one that is skipped falls as long after the change as it would have
// without it. That is how Date reads local time, and no slot is either.
function instantOf(wallTime: number): number {
  const offsetAt = (instant: number): number => wallTimeAt(instant) - instant;
  const before = offsetAt(wallTime - DAY_MS);
  const asBefore = wallTime - before;
  if (offsetAt(asBefore) === before) return asBefore;
  const after = offsetAt(wallTime + DAY_MS);
  const asAfter = wallTime - after;
  return offsetAt(asAfter) === after ? asAfter : asBefore;
}

// The window of one slot on the calendar day `dayOffset` days from that of the
// wall time `today`. Built from the wall time, so a slot keeps its time of day
// across a clock change and a window's width stays the same in elapsed minutes.
function windowOnDay(today: number, dayOffset: number, hhmm: string, windowMin: number): FetchWindow {
  const [h, m] = hhmm.split(':').map(Number);
  const wallTime = new Date(today + dayOffset * DAY_MS).setUTCHours(h, m, 0, 0);
  const slot = instantOf(wallTime);
  return {
    windowId: `${new Date(wallTime).toISOString().slice(0, 10)}T${hhmm}`,
    opensAt: new Date(slot - windowMin * 60_000),
    closesAt: new Date(slot + windowMin * 60_000),
  };
}

// The windows of `policies` on the days `dayOffsets` from today.
function windowsAround(now: Date, dayOffsets: readonly number[], policies: readonly FetchPolicy[]): FetchWindow[] {
  const today = wallTimeAt(now.getTime());
  return policies.flatMap(({ slots, windowMin }) =>
    slots.flatMap((hhmm) => dayOffsets.map((dayOffset) => windowOnDay(today, dayOffset, hhmm, windowMin))));
}

// The window `now` falls in, of any source's or of the policies given, or null.
// Yesterday's and tomorrow's slots count too: a slot close to midnight has a
// window on both dates.
export function fetchWindowAt(now: Date, policies: readonly FetchPolicy[] = EVERY_POLICY): FetchWindow | null {
  return windowsAround(now, [0, -1, 1], policies).find(({ opensAt, closesAt }) => now >= opensAt && now <= closesAt) ?? null;
}

// The first window that has not opened yet, of any source's or of the policies given.
export function nextFetchWindow(now: Date, policies: readonly FetchPolicy[] = EVERY_POLICY): FetchWindow {
  return windowsAround(now, [0, 1, 2], policies)
    .filter((window) => window.opensAt > now)
    .reduce((a, b) => (b.opensAt < a.opensAt ? b : a));
}
