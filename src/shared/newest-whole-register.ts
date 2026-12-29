// Which held list is the newest WHOLE register: a reading of the full register
// on its date. This is the one place that decides it (issue #1113). A caller
// leaves out the lists their publisher declared partial, and passes the rest.
//
// It is a different question from "whose absences mean something". A list short
// of 2% is the best answer to what a callsign's status is now, and is still no
// evidence that a callsign missing from it has gone. The older site's Compare
// and history pages ask that second question, and apply their own stricter test.
//
// A list counts as whole when it holds at least this share of the records of
// the whole register before it. The share sits between the two populations the
// archive holds: partial register files (allocated-only, reserved-only,
// issued-scope, the duration breakdown, a blank-product omission) hold at most
// 72% of the whole register before them, while whole registers have never fallen
// below 91% (2026-01-14, itself a known omission). Taking "the newest register"
// as simply the newest register-kind file put a 1,074-row truncated file, a
// reserved-only list, and others in that place at 10 of the 39 points since the
// first register was held, so a callsign page read nearly every status as
// out of date the day such a file arrived.
//
// What it cannot tell: a whole register that genuinely shrinks by a fifth or
// more is skipped until a later one is as large; a partial file holding four
// fifths or more of the register, with no declaration or coverage note, is
// taken as whole; and a month-only date cannot be ordered against a full one in
// the same month (the string order puts the month first).
const WHOLE_REGISTER_SHARE = 0.8;

// The share for a list observed to omit records. What matters here is how much is
// gone, not that something is: a list short of 3% still gives the newest status of
// nearly every callsign, and passing it over would date them all by an older one.
// The four such lists: 2025-06-04 held 72% of the whole register before it and
// 2026-01-14 held 91.6%; 2026-06-23 held 99% and 2026-12-24 97.7%.
const SHARE_WHERE_RECORDS_ARE_OMITTED = 0.95;

export interface DatedRegister {
  readonly date: string;
  readonly records: number;
  /** Whether a checked observation says the list leaves records out. */
  readonly omitsRecords: boolean;
}

// The newest whole register, or null when none can be named. Lists are walked by
// date, the larger first within one date, each compared to the whole register
// before it; the first is taken as whole, unless it is observed to omit records,
// as there is nothing to measure the loss by.
export function newestWhole<T extends DatedRegister>(registers: readonly T[]): T | null {
  const ordered = [...registers].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.records - a.records));
  let whole: T | null = null;
  for (const r of ordered) {
    const share = r.omitsRecords ? SHARE_WHERE_RECORDS_ARE_OMITTED : WHOLE_REGISTER_SHARE;
    if (whole === null ? !r.omitsRecords : r.records >= share * whole.records) whole = r;
  }
  return whole;
}
