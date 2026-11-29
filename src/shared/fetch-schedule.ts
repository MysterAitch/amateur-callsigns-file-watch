// When the fetch host may contact Ofcom: the one statement of the slots and
// windows, shared by the scheduled run (which decides on it) and the host status
// command (which reports it). Nothing here imports a package, because the status
// command has to work on a host whose node_modules is missing.

// Wall-clock schedule for Ofcom fetches. Local time on the running host - the
// systemd unit should live in Europe/London, or `timedatectl set-timezone`
// applied accordingly on the LXC.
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

export interface FetchWindow {
  // `${YYYY-MM-DD}T${HH:MM}` of the slot itself, which is not always the date
  // the window opens or closes on.
  windowId: string;
  opensAt: Date;
  closesAt: Date;
}

function pad2(n: number): string {
  return n.toString().padStart(2, '0');
}

// The window of one slot on the local calendar day `dayOffset` days from `now`.
// Built from local date parts, so a slot keeps its wall-clock time across a
// clock change and a window's width stays the same in elapsed minutes.
function windowOnDay(now: Date, dayOffset: number, hhmm: string, windowMin: number): FetchWindow {
  const [h, m] = hhmm.split(':').map(Number);
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset);
  const slot = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
  return {
    windowId: `${day.getFullYear()}-${pad2(day.getMonth() + 1)}-${pad2(day.getDate())}T${hhmm}`,
    opensAt: new Date(slot.getTime() - windowMin * 60_000),
    closesAt: new Date(slot.getTime() + windowMin * 60_000),
  };
}

// The window `now` falls in, or null. Yesterday's and tomorrow's slots count
// too: a slot within WINDOW_MIN of midnight has a window on both dates.
export function fetchWindowAt(
  now: Date,
  slots: readonly string[] = SCHEDULED_HHMM,
  windowMin: number = WINDOW_MIN,
): FetchWindow | null {
  for (const hhmm of slots) {
    for (const dayOffset of [0, -1, 1]) {
      const window = windowOnDay(now, dayOffset, hhmm, windowMin);
      if (now >= window.opensAt && now <= window.closesAt) return window;
    }
  }
  return null;
}

// The first window that has not opened yet.
export function nextFetchWindow(
  now: Date,
  slots: readonly string[] = SCHEDULED_HHMM,
  windowMin: number = WINDOW_MIN,
): FetchWindow {
  return slots
    .flatMap((hhmm) => [0, 1, 2].map((dayOffset) => windowOnDay(now, dayOffset, hhmm, windowMin)))
    .filter((window) => window.opensAt > now)
    .reduce((a, b) => (b.opensAt < a.opensAt ? b : a));
}
