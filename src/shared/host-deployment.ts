// What the scheduled run and the host status report share about the fetch host.
// No imports: the report uses this before anything is installed.

// The runner's per-host state, at the root of the checkout.
export const STATE_FILE = '.notify-state.json';

// The nologin user that owns the checkout and runs the timer's ticks.
export const SERVICE_USER = 'callsign-data-mirror';

// Where an install sets the old packages aside, the scheduled run's own
// (package-install.ts) and the README's by hand alike. In the checkout because
// the service user can rename them there even when they are root's, and ignored
// by git so that they are not taken for local changes. Never removed by the run
// unless its own install put it there and the new packages have loaded.
export const SET_ASIDE = '.install-previous';

// Where the scheduled run's own install has npm work, with its cache. Removed
// before and after each install: nothing else uses the name.
export const STAGING = '.install-next';

// Where to read what to do on the host: the README section with this heading.
// The status report and the alerts (alerts.ts) give no command themselves, because
// an operator there is root, the service user can change this code, and so its
// text is no place for root to take commands from. The README is read on GitHub.
export const WHAT_TO_DO = 'What to do: the README section "Check the host and install updates", read on GitHub.';

// The zone the schedule is written for. The slots are read in the runner's own
// local time, so a host set to anything else fetches at other times than these.
export const REQUIRED_TIME_ZONE = 'Europe/London';

// A moment as a person reads it, in a named zone and saying which: "Tue 1 Dec
// 2026 18:00 GMT". Throws for a zone or a moment that is not one.
export function formatTime(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    timeZoneName: 'short',
  }).format(date).replaceAll(',', '');
}

// The zone this process reads local time in: its TZ if set, else the host's.
// On 2026-09-22 a publication was fetched at 13:45 UTC during summer time, which
// is the 14:00 slot only in UTC, so the runner's zone cannot be assumed.
//
// Never throws: a tick must not fail for want of a label.
export function localTimeZone(): string {
  try {
    // Typed as always a string, but undefined on Linux when TZ names no zone.
    const zone: string | undefined = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zone ?? 'unknown';
  } catch {
    return 'unknown';
  }
}
