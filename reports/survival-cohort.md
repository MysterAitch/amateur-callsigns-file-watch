# Survival and cohort analysis (the register as a life table)

The actuarial view of the register (issue #865), folded from the S1
event-time claims and the open-data snapshot-presence anchors: licence
lifetime distributions, retention by licence class and era-cohort, and the
reservation→reallocation picture. It generalises the vanished-cohort
narrative (`docs/narratives/the-vanished-cohort.md`) from one story into a
mechanism. Regenerated and committed, so a new vintage shifting the picture
shows up as a PR diff.

**Right-censoring is first-class.** Most licences are still alive — present
in the newest declared-complete export with no dated end — so every curve
states its censored count, and the age curve below is explicitly the age of
the LIVING (censored at the latest vintage), never a completed-lifespan
distribution. **"Vanished" is evidence-of-absence-from-exports, never
death** (the availability trap): a subject absent from the newest export is
not cancelled, available, or expired — only "no longer published".
**The denominators are sparse and kind-dependent**, stated per curve.
**Bookkeeping never reads as a lifecycle event**: the
created / last-modified / version-last-modified stamps cluster onto
[mass-update episode](https://mysteraitch.github.io/amateur-callsigns-file-watch/glossary.html#def-mass-update-episode) days and are EXCLUDED from every curve here — only the
licence-start, licence-end and reservation-end kinds feed a curve.
**Flags, never verdicts** ([what that means](https://mysteraitch.github.io/amateur-callsigns-file-watch/glossary.html#def-flag)).

Presence is judged against the **9 declared-complete open-data
vintages** held (`2022-05-30` … `2026-12-24`); the
truncated partial fetches are set aside, exactly as the vanished-cohort
narrative sets them aside. The latest, `2026-12-24`, is the
censoring horizon and the retention endpoint. Subjects join across
publications on the `cleaned` callsign key (a join key, not an identity).

## Dated-evidence coverage (why the denominators are sparse)

How much dated lifecycle evidence the whole corpus holds, per kind. Start
and cancellation dates are attested by different, small sets of
disclosures — and the two ends of a lifespan are attested by
STRUCTURALLY DIFFERENT disclosures — so a joined start→cancellation
lifespan is near-absent by construction (see the observed-ends section).
Start-date kinds carry the [earliest-surviving](https://mysteraitch.github.io/amateur-callsigns-file-watch/glossary.html#def-earliest-surviving) and [pre-1977](https://mysteraitch.github.io/amateur-callsigns-file-watch/glossary.html#def-pre1977)
unreliability caveats.

A THIRD start-date caveat bites here, [the carried origin](https://mysteraitch.github.io/amateur-callsigns-file-watch/glossary.html#def-carried-origin): the
`licence-version-original-start` value is not always the callsign’s issuance.
We read it as the LICENCE CHAIN’s original start (the evidence is under H8 in
the hypothesis register). A callsign that did not exist before its series was
introduced can carry a start dated decades earlier. In the 2026-06-23
register this affects 1,528 M8/M9 callsigns (both introduced October 2025)
and 16 M7 callsigns (introduced October 2018), none of which appear in any
pre-introduction publication. Where these carried origins bear on a curve
below it is called out; they are annotated, never silently excluded.

| event kind | contribution | subjects | datasets | earliest | latest |
|---|---|---:|---:|---|---|
| `licence-cancelled` | licence-end | 7,397 | 1 | 1932-01-26 | 2020-10-06 |
| `licence-issued` | licence-start | 103,901 | 2 | 1903-05-03 | 2019-08-10 |
| `licence-original-start` | licence-start | 105,849 | 2 | 1903-05-03 | 2025-09-11 |
| `licence-version-original-start` | licence-start | 114,302 | 7 | 1903-05-03 | 2026-12-16 |
| `reserved-until` | reservation-end | 4,369 | 5 | 2016-01-04 | 2099-12-31 |

## Outcome taxonomy

Every subject present in any declared-complete open-data vintage, by
outcome. Each term is used only with this meaning:

- **still-listed** (152,972) — present in the latest declared-complete open-data export with no dated cancellation — RIGHT-CENSORED (alive): no end has been observed, and this is the overwhelming majority
- **cancelled-still-listed** (6,674) — carries a dated cancellation yet is STILL present in the latest export — the cancellation pre-dates the current listing (the reserved-callsigns cohort re-appearing as reserved); recorded, not adjudicated
- **cancelled-and-departed** (721) — carries a dated cancellation AND is absent from the latest export — a dated end that coincides with departure from the exports
- **vanished** (4,390) — absent from the latest declared-complete export with NO dated cancellation — evidence-of-absence-from-exports, NEVER death: absence of a row is non-observation (the availability trap), and this reads only as "no longer published"

| outcome | subjects | share |
|---|---:|---:|
| still-listed | 152,972 | 92.8% |
| cancelled-still-listed | 6,674 | 4.1% |
| cancelled-and-departed | 721 | 0.4% |
| vanished | 4,390 | 2.7% |
| **total** | **164,757** | — |

**The latest export has a recorded gap.** It leaves out callsigns with a Z in them, except Allocated ones
(issue #1307). Of the 5,111 subjects
missing from it, 4,715 have a `Z`. They count as
`vanished` or `cancelled-and-departed` in every table here, whether or not
the gap is why they are missing: one list cannot show that.

The censored share is decisive: **96.9%** of
subjects are still listed in the latest export (alive/right-censored). A
survival curve read off the observed ends alone would be catastrophically
biased, which is why the next section is the age of the living, not a
completed-lifespan curve.

## Curve A — age of currently-listed licences (right-censored)

For every subject still listed in the latest declared-complete export that
carries a start date, its age = whole years from its earliest attested
licence-start to `2026-12-24`. These are ALL right-censored
(no observed end), split by the [pre-1977 reliability boundary](https://mysteraitch.github.io/amateur-callsigns-file-watch/glossary.html#def-pre1977): the
pre-1977 body is attested-unreliable and shown apart rather than mixed in.
The start date is the earliest of the [SURVIVING](https://mysteraitch.github.io/amateur-callsigns-file-watch/glossary.html#def-earliest-surviving) ones the corpus asserts, so a
true first start may be earlier and an age here is a lower bound.

The lower-bound direction reverses for carried licence-chain origins
([what those are](https://mysteraitch.github.io/amateur-callsigns-file-watch/glossary.html#def-carried-origin)): the 1,528 M8/M9 and 16 M7 callsigns whose start is inherited
licence history are aged from a date before the callsign existed, some by decades, so
their age here is an OVER-estimate of the callsign’s life — an under-a-year-
old M8/M9 callsign with a 1990s carried origin lands in the multi-decade
bands. The affected population is small against this curve’s six-figure
living-licence total, but the M8/M9/M7 ages specifically are chain ages, not
callsign ages; read them as licence-chain longevity, flagged not adjusted.

| age band | from 1977 onward | pre-1977 ([attested-unreliable](https://mysteraitch.github.io/amateur-callsigns-file-watch/glossary.html#def-pre1977)) |
|---|---:|---:|
| under 5 years | 12,891 | — |
| 5–9 years | 16,077 | — |
| 10–19 years | 31,404 | — |
| 20–39 years | 37,205 | — |
| 40–59 years | 22,887 | 2,806 |
| 60 years or more | — | 2,022 |
| **total (living)** | **120,464** | **4,828** |

## Curve A2 — observed complete lifespans are near-absent

The honest complement to Curve A: a fully-observed lifespan needs a dated
start AND a dated cancellation for the same licence. The corpus barely
supports one.

- **7,397** subjects carry a dated cancellation at all (a single disclosure attests them).
- **7,330** of those also carry a start dated on or before the cancellation.
- **7,324** of THOSE have their latest such start on the SAME day as the cancellation — the two columns record one event, not a licence that began and ended (candidate: a reservation record carrying one date in both fields; not adjudicated).
- Only **6** have a start strictly before the cancellation, and **5** by at least a whole year — the only genuinely observed lifespans in the whole corpus.

So there is no completed-lifespan distribution to draw: the two ends of a
licence life are attested by structurally different disclosures (the
allocated/issued register vs the reserved-callsigns disclosure), and where
they meet they coincide. This is a coverage finding, stated rather than
papered over.

## Curve B — retention by era-cohort

Cohort definition (authored): a subject belongs to the decade of its
**earliest attested licence-start date**. Only subjects that both carry a
start and appear in a declared-complete open-data vintage are counted, so
retention is defined. `still-listed` is present in the latest export;
`cancelled-departed` and `vanished` are the two ways of being absent from
it (a dated cancellation, versus evidence-of-absence with no dated end).
The cohort is bounded by start-date coverage: cancellation attestation
stops in `2020-10-06`, so a later cohort structurally
cannot show `cancelled-departed` — its absentees are `vanished` by
construction, not by a change in behaviour.

[Carried licence-chain origins](https://mysteraitch.github.io/amateur-callsigns-file-watch/glossary.html#def-carried-origin) mis-place cohorts here, and the
effect is not confined to one row: the 1,528 M8/M9 and 16 M7 callsigns are
bucketed by their inherited chain origin (spanning 1991–2025), so those with
a pre-2020 origin swell the 1990s–2010s decades they never belonged to and
thin the 2020s decade of their true October-2025 introduction, and — being
nearly all still-listed — they lift the older cohorts’ retention slightly. The
decade of an M8/M9/M7 subject here is its
licence chain’s decade, not the callsign’s. The rows are annotated rather
than the subjects excluded (flag, not adjudicate): excluding them would
itself assert a semantics for the column the held data cannot confirm (only
Ofcom could).

| start decade | subjects | still-listed | cancelled-departed | vanished | retention |
|---|---:|---:|---:|---:|---:|
| 1900s | 4 | 3 | 0 | 1 | 75.0% |
| 1920s | 3 | 3 | 0 | 0 | 100.0% |
| 1930s | 25 | 23 | 2 | 0 | 92.0% |
| 1940s | 165 | 156 | 6 | 3 | 94.5% |
| 1950s | 698 | 679 | 11 | 8 | 97.3% |
| 1960s | 2,002 | 1,958 | 27 | 17 | 97.8% |
| 1970s | 7,223 | 7,054 | 96 | 73 | 97.7% |
| 1980s | 23,403 | 22,956 | 230 | 217 | 98.1% |
| 1990s | 14,513 | 14,313 | 94 | 106 | 98.6% |
| 2000s | 28,606 | 28,096 | 152 | 358 | 98.2% |
| 2010s | 29,999 | 29,543 | 94 | 362 | 98.5% |
| 2020s | 20,949 | 20,508 | 0 | 441 | 97.9% |

## Curve C — retention by licence class

Cohort definition (authored): subjects present in the **base vintage**
(`2022-05-30`, the earliest declared-complete export) under a
resolved prefix-implied licence class, and how many survive into the
latest (`2026-12-24`). Retention is measured over the
mirror's own observation window — NOT licence age. The class is the
prefix-implied class (`reference-data/prefix-formats.csv`); an unparseable
token that resolves to none is bucketed `(unresolved)`, never dropped.

| licence class | in base vintage | still listed in latest | retention |
|---|---:|---:|---:|
| Full | 93,170 | 89,867 | 96.5% |
| Foundation | 38,891 | 38,103 | 98.0% |
| Intermediate | 18,985 | 18,373 | 96.8% |
| (unresolved) | 95 | 83 | 87.4% |

Of the 4,715 subjects of the base vintage missing from the latest, 4,526 have a `Z`
(the recorded gap described under the outcome taxonomy).

## Curve D — reservation → reallocation cycle

The `reserved-until` windows (the stated END of a reservation). The
window's START is nowhere attested (the state-at-t
reservation-window-start-unattested rule), so what is measured is the
stated end minus the assertion's own vintage — never a true window length.
This pairs with the two-year reservation policy test, now
folded as an executable invariant in `reports/policy-invariants.md` (the
two-year reservation window): that report classifies these same
`reserved-until` observations against the stated cooling policy
(conformant / longer-than-stated / shorter-than-stated / undeterminable,
honouring day- vs month-vintage precision). This section is the
reservation-cycle side of the same evidence — the coarse counts below read
the same signal that report classifies precisely.

The two-year threshold below is **era-scoped**, exactly as the
`reports/policy-invariants.md` era note records: the cited 2019 FOI
statement (reaffirmed December 2023) describes a two-year cooling period,
but Ofcom’s October 2025 licensing guidance moved the callsign rest period
to **five years** (quoted on issue #863). So a `reserved-until` window asserted
from a post-October-2025 vintage should be read against a five-year, not a
two-year, expectation — a longer-than-two-years count from such a vintage is
a candidate policy change, not an anomaly. Flag, not verdict.

- **5,257** reservation-window assertions across **4,369** subjects.
- **3,240** state an end BEFORE their own asserting vintage — a retrospective termination record, not a future window (the reserved-cohort-ambiguity: the same column carries a planned close on Reserved rows and a retrospective termination on Available rows; not adjudicated here).
- **374** state an end more than two years beyond their asserting vintage — candidate exceptions to the stated two-year cooling policy ([how a policy is tested](https://mysteraitch.github.io/amateur-callsigns-file-watch/glossary.html#def-policy-invariant)); **1** exceed five years (the shape of the community observation that `reports/policy-invariants.md` cross-references).
- **1** carry the far-future indefinite sentinel (`2099-12-31`).
- **130** reserved subjects later carry start evidence dated after the reservation — a coarse reallocation signal (the callsign moving on from its reservation), not a completed cycle time: the reservation's own start is unattested.

Reservation-window end years (each assertion counted once):

| reserved-until year | assertions |
|---|---:|
| 2016 | 282 |
| 2017 | 292 |
| 2018 | 290 |
| 2019 | 350 |
| 2020 | 335 |
| 2021 | 631 |
| 2022 | 618 |
| 2023 | 407 |
| 2024 | 486 |
| 2025 | 613 |
| 2026 | 590 |
| 2028 | 110 |
| 2029 | 252 |
| 2099 | 1 |
