# Hypothesis register

The durable, statused ledger of assumptions and hypotheses about the data —
each with an explicit STATUS, the re-runnable evidence that grounds it, and its
[epistemics tag](../site/glossary.html#epistemics). Its purpose is to turn
ad-hoc exploration into an accumulating scientific record: a question we ask of
the register, once asked, is recorded here with whatever answer the evidence
supports — and stays recorded when the answer changes.

This is the natural home for "questions we discover we want to ask". A sibling
of [`docs/source-register.md`](source-register.md) (which is institutional
memory for *sources*); this is institutional memory for *claims*.

**Statuses**:

- `validated` — checked against named, re-runnable evidence and found to hold.
- `refuted` — checked against named, re-runnable evidence and found NOT to hold.
  A refuted entry is a *result*, not an embarrassment; it stays.
- `untested` — recorded as worth asking, with a route to an answer identified,
  but not yet run.
- `undeterminable` — cannot be settled from the data and sources held; the
  reason it cannot is itself the finding.

**The rules**:

1. **Entries are never deleted.** A status changes only when new evidence
   warrants it; the prior status is kept in the entry's dated history. A
   refuted hypothesis that later turns out true (on better evidence) is
   *re-statused with a new dated line*, never erased — the record of having
   been wrong is part of the science.
2. **A status change requires evidence.** Every status, and every change to one,
   names the evidence (an issue, a query, a test) that grounds it and how to
   re-run it. No status moves on opinion.
3. **The epistemics tag classifies the evidence**, using the four narrative
   claim tags defined in the [glossary epistemics
   section](../site/glossary.html#epistemics): **[observed]** (read directly off
   the register data), **[derived]** (a conclusion combining observations under
   a stated rule), **[hypothesis]** (a candidate not asserted as fact), and
   **[confirmed]** (a hypothesis checked against a named, citable source and
   found to hold). The tag describes *what kind of claim the current status
   rests on*; it is distinct from the status itself.

Every entry's evidence is re-runnable against committed files — the DuckDB
recipes below read the `normalised.csv` snapshots under `archive/`, so any
reader can reproduce the figure that grounds a status rather than taking it on
trust.

---

## H1 — Register modifications happen in Mon–Fri business hours

**Status: `refuted`** &nbsp;·&nbsp; epistemics: **[derived]**

The intuitive assumption that the register is edited by staff during the working
week. Refuted for the bulk of modifications: the day-of-week distribution of
`licence_version_last_modified_date` is essentially **flat across all seven
days** — Sunday 14,485 rising only gently to Friday 17,302 — which is the
signature of a system-generated column running daily, not of Monday-to-Friday
human activity. The single largest day in the 2016 migration was a **Saturday**
(2,929 rows on 2016-07-23) — a batch job, not a staff shift.

**Evidence (re-runnable):** the timestamp exploration on
[#858](https://github.com/MysterAitch/amateur-callsigns-file-watch/issues/858)
(comment thread). DuckDB over
[`archive/2025-06-04/normalised.csv`](../archive/2025-06-04/normalised.csv) — the
vintage carrying full datetimes in both `created_date` and
`last_modified_date` — grouping timed rows by `dayofweek(last_modified_date)`.

**Status history:**

- 2026-07-21 — `refuted`. Day-of-week distribution flat (Sun 14,485 → Fri
  17,302); largest migration day a Saturday. Source: #858.

---

## H2 — Modification timestamps cluster in business hours

**Status: `refuted`** (for the bulk) &nbsp;·&nbsp; epistemics: **[derived]**

The hour-of-day companion to H1. Refuted for the bulk: `last_modified_date`
hours are dominated by a **02:00–04:00 cluster** (~69k of ~112k timed rows —
nightly automated processing), with business hours only a modest ~1.2–1.5k per
hour, plus an **18:00–19:00 spike** (~22k) and ~2.2k at 21:00. The nocturnal
and evening structure is far too large to be staff activity.

A **thin organic daytime band** does exist within the 09:00–17:00 window; and
the large evening band raises a *distinct, still-open* sub-hypothesis (see H2a
below). But the headline "timestamps cluster in business hours" does not hold.

**Caveat (resolved 2026-07-22):** every hour label inherited the timezone
ambiguity that H3 exists to classify. The #858 per-source classification
([`reports/timezone-rendering.md`](../reports/timezone-rendering.md)) has since
pinned the `2025-06-04` vintage's rendering as **UTC**, so the labels read:
the nocturnal cluster is 02:00–04:00 UTC (03:00–05:00 BST for summer-dated
stamps), the evening spike 18:00–19:00 UTC (19:00–20:00 BST). The refutation
itself never depended on the labels.

**Evidence (re-runnable):**
[#858](https://github.com/MysterAitch/amateur-callsigns-file-watch/issues/858),
DuckDB over [`archive/2025-06-04/normalised.csv`](../archive/2025-06-04/normalised.csv)
grouping by `hour(last_modified_date)`.

**Status history:**

- 2026-07-22 — hour labels pinned: `2025-06-04` classified as rendering UTC
  (#858 classifier, reports/timezone-rendering.md), so the clusters are
  02:00–04:00 UTC and 18:00–19:00 UTC (one hour later in BST local time).
  Status unchanged.
- 2026-07-21 — `refuted` for the bulk. 02:00–04:00 cluster ~69k/~112k; evening
  18:00–19:00 spike ~22k; business-hours band only ~1.2–1.5k/hour. Source: #858.

### H2a — The 18:00–19:00 evening band is holder self-service (human), not a cron job (machine)

**Status: `untested`** &nbsp;·&nbsp; epistemics: **[hypothesis]**

A question *discovered while refuting H2*: the ~22k evening spike is either a
second scheduled job or genuine holder self-service in personal time (the Ofcom
portal is self-service). The two are distinguishable by a **weekend-dip test** —
a cron-like job runs flat across all seven days, whereas human self-service dips
at weekends. Not yet cut.

**Evidence route (not yet run):** weekend-dip profile of the 18:00–19:00 band
alone, DuckDB over
[`archive/2025-06-04/normalised.csv`](../archive/2025-06-04/normalised.csv);
the follow-up cut named on
[#858](https://github.com/MysterAitch/amateur-callsigns-file-watch/issues/858).

**Status history:**

- 2026-07-22 — clock label pinned via the #858 classification (`2025-06-04`
  renders UTC): the band is 18:00–19:00 UTC, i.e. 19:00–20:00 BST for
  summer-dated stamps — squarely evening personal time under the self-service
  reading. The weekend-dip test itself remains not run; status unchanged.
- 2026-07-21 — `untested`. Recorded as a discovered question; route identified
  (weekend-dip test), not yet run. Source: #858.

---

## H3 — `wdtk-1141667` renders timestamps in UTC; the 2024-07 register renders local time

**Status: `validated`** &nbsp;·&nbsp; epistemics: **[confirmed]**

A natural experiment settled this. The `wdtk-1141667` FOI disclosure and the
list Ofcom published in July 2024 (called the 2024-07 register here; Ofcom's
letter gives its date as 14 June 2024) are two renderings of overlapping content;
comparing the same rows across them showed a **632-of-632** consistent offset —
the disclosure's clock reads UTC where the register reads local time. A perfect
match across every one of the 632 comparable rows is strong evidence the two
sources differ by exactly a timezone convention, not by content.

**Evidence (re-runnable):** the 632/632 comparison on
[#858](https://github.com/MysterAitch/amateur-callsigns-file-watch/issues/858).
DuckDB joining
[`archive/foi/wdtk-1141667--issued-callsigns/normalised--sheet-1-sheet1.csv`](../archive/foi/wdtk-1141667--issued-callsigns/normalised--sheet-1-sheet1.csv)
against the corresponding open-data vintage on the shared key.

**Status history:**

- 2026-07-22 — generalised: the #858 per-source classifier
  ([`reports/timezone-rendering.md`](../reports/timezone-rendering.md),
  `src/ci/timezone-rendering.ts`) reproduces the anchor signal (629 subjects
  under its stricter exclusions — the three dropped records are all
  BST-transition-margin exclusions: 20CLB stamped 2020-10-24, M6NNX and
  20KPU both stamped 2024-04-01, each within a day of a clock change),
  corroborates it at minute precision (the `wdtk-1141667` × `2025-06-04`
  pair's 47,205 summer-dated shared records agree to the exact minute), and
  chains the pair's orientation across the corpus. Status unchanged.
- 2026-07-21 — `validated`. 632/632 rows consistent with a UTC-vs-local offset;
  the natural experiment established in the #857 review and recorded on #858.

---

## H3a — The register's export rendering switched from local time to UTC between the 2024-07 and 2024-10-21 copies

**Status: `validated`** &nbsp;·&nbsp; epistemics: **[derived]**

A finding *discovered while generalising H3* (issue #858). Every register copy
held from the 2020 reserved-callsigns disclosure through the 2024-07 copy
renders its dates in **local time**: the UTC-rendered timed sources'
summer-dated 23:xx stamps consistently carry a one-day-later date in each of
them (204–629 boundary subjects per pair; zero opposite-orientation shifts,
and in-window contradictions of at most 3 subjects on any pair plus at most 4
unexplained — all within the classifier's 5% noise tolerance). From the
**2024-10-21** copy onwards the same boundary-window stamps AGREE in both
midnight-offset windows — those copies render **UTC** days, as do all the
datetime-bearing vintages (the `wdtk-1141667` × `2025-06-04` pair alone
shares 47,205 summer-dated records agreeing to the exact minute, and every
timed-pair minute delta in the corpus is exactly zero). Somewhere between
the 2024-07 and 2024-10-21 exports, the rendering convention flipped. This is
exactly the per-export scope caveat of #858 made concrete: the annotation is
per-export, never per-system.

**Evidence (re-runnable):** the committed golden
[`reports/timezone-rendering.md`](../reports/timezone-rendering.md),
regenerated by the fold `src/ci/timezone-rendering.ts`
(`node src/ci/timezone-rendering.ts`) and gated byte-for-byte by
`src/ci/timezone-rendering-corpus.test.ts` (which pins the per-era label
sets).

**Status history:**

- 2026-07-22 — `validated`. Local-time rendering through 2024-07; UTC
  rendering from 2024-10-21 onwards; discovered and pinned by the #858
  classification.

---

## H4 — Reserved callsigns cool for two years before reallocation

**Status: `undeterminable`** &nbsp;·&nbsp; epistemics: **[hypothesis]**

Ofcom states on the record (FOI 756622's Allocated/Reserved definitions) that a
surrendered or lapsed callsign is held in reservation for a cooling period
before it can be reissued. The lists held cannot show whether that is kept to,
for two reasons:

- **They do not name the holder.** A callsign that is Allocated again soon may
  have gone back to the person who had it, and Ofcom's letter of 6 September 2019
  is about its going "to anyone else". Of the 1,365 that are Allocated on 8 April
  2025 and Reserved on 11 November 2025, 17 are Allocated again on 22 September
  2026, which is less than two years.
- **They do not say when a reservation began.** It falls somewhere between two
  lists, which can be years apart.

The stated end dates of reservations do not settle it either. They are counted,
under [#863](https://github.com/MysterAitch/amateur-callsigns-file-watch/issues/863),
in [`reports/policy-invariants.md`](../reports/policy-invariants.md). Ofcom's
guidance updated 14 October 2025 gives five years, not two, so a rest that ends
after that date is to be read against it.

What the Reserved status itself tells is a separate question: see H4a and H4b.

**Evidence (re-runnable):** the counts over nine lists, in
[`src/ci/reserved-in-every-list.corpus.test.ts`](../src/ci/reserved-in-every-list.corpus.test.ts).

**What would settle it:** lists that name the holder, or that date the start of
each reservation.

**Status history:**

- 2026-12-30 — `undeterminable`. The route was run: callsigns were followed from
  Allocated to Reserved and on through the later lists. H4b split off. Source: #863.
- 2026-12-29 — status unchanged. #863's check of stated end dates has run; this
  entry had still said that it had not. H4a split off.
- 2026-07-21 — `untested`. Route identified (#863's first policy invariant);
  known counter-instance #568 noted. Source: #863.

### H4a — A callsign listed as Reserved was in use within the past two years

**Status: `refuted`** (for most of those listed) &nbsp;·&nbsp; epistemics: **[derived]**

This is how Ofcom's letter of 6 September 2019 (FOI 756622) explains the status.
Of the 49,622 callsigns whose only status in the list of 20 September 2016 is
Reserved, 47,190 (95%) are also Reserved in each of the eight later lists
compared, the last dated 22 September 2026. This is
[#568](https://github.com/MysterAitch/amateur-callsigns-file-watch/issues/568)'s
observation, at the scale of the whole list.

It does not show why they are Reserved, and it does not rule out that some were
used and given up between two of the lists.

**Evidence (re-runnable):** the counts over the nine lists, in
[`src/ci/reserved-in-every-list.corpus.test.ts`](../src/ci/reserved-in-every-list.corpus.test.ts).

**Status history:**

- 2026-12-29 — `refuted`, by the counts over nine lists. Source: #930.

### H4b — A callsign stops being listed as Reserved after about two years

**Status: `refuted`** (for most of those followed) &nbsp;·&nbsp; epistemics: **[derived]**

Of the 756 callsigns that are Allocated in the list of 20 September 2016 and
Reserved in that of 13 July 2017, 692 are Reserved in the list of 22 September
2026, 13 are Available, and 49 are Allocated. The other two have some other
status, or two, or are not listed.

The same holds for the callsigns that became Reserved between any two lists
running, up to 20 February 2023. There are five such groups, and at least 89% of
each group are Reserved in the list of 22 September 2026, which is more than
three years later.

So "Reserved" does not tell a reader that the callsign was given up lately, or
when it can next be had. It does not show that Ofcom refuses these callsigns: its
letter of 6 September 2019 says that people "will be able to apply" for one after
two years, and does not say that its status changes then.

**What this cannot see:** a callsign that left Reserved and came back between two
lists. The list of 13 July 2017 takes its date from its label, and the one filed
under 6 September 2019 from the letter it came with.

**Evidence (re-runnable):** the counts over nine lists, in
[`src/ci/reserved-in-every-list.corpus.test.ts`](../src/ci/reserved-in-every-list.corpus.test.ts).

**Status history:**

- 2026-12-30 — `refuted`, by following each group through the later lists. Source: #863.

---

## H5 — Callsigns within a series are issued sequentially

**Status: `refuted`** (as a strict claim) &nbsp;·&nbsp; epistemics: **[derived]**

The assumption that a series such as `M7xxx` is handed out in suffix order.
Refuted as stated: across every series with datable evidence, the rank
correlation between a suffix's sequence position and its allocation day is at
most a **broad forward drift**, never the near-perfect ordering "issued
sequentially" implies. The strongest series, the Full-series `G0`, reaches only
Spearman **ρ ≈ 0.73**; the young foundation `M7` sits at **0.25**, `M6` at
**0.24**; and the old, reissue-heavy vintage series run the OTHER way — `G2` at
**ρ ≈ −0.45** (reverse-ordered). Two mechanisms visible in the data break strict
sequentiality: applicants may request any *available* callsign in their series
(vanity / choice, not next-in-line), and a lapsed callsign is reissued to a new
holder years out of suffix order. What survives is a weak tendency for
later-suffix callsigns to be issued somewhat later — a drift, not a sequence.

The companion figures are honestly bounded: dated allocation coverage is uneven
between series (77.3% of ~162.6k parsed slots corpus-wide, but as low as ~35% for
some), the order reading leans on the earliest-SURVIVING original-start date
wherever firm `licence-issued` evidence is absent (issue #800 caveat; `M7` is
only ~10% firm-issued), and the exhaustion projections are explicitly NAIVE
flat-rate extrapolation behind a dated-evidence ceiling — the engaging figure
(`M7` ~78% full, a nominal run-out near 2029) is illustrative arithmetic, not a
forecast.

For `M8` and `M9` the low firm-issued share matters more (H8, #915/#918). None
of the dates the report has for them is a firm issue date, and in the 2026-06-23
register 1,528 of their 1,773 dated callsigns have an original start from before the series
opened, so their ρ does not measure issuance order. For `M7` it is 16 of 12,594,
which is too few to explain a weak ρ. The figures above are as first recorded in
July 2026; the report has the present ones. This does not change H5's `refuted`
verdict, and the report carries the per-series scope warning.

**Evidence (re-runnable):** the committed golden
[`reports/sequence-analytics.md`](../reports/sequence-analytics.md), regenerated
by the fold `src/ci/sequence-analytics.ts` (`node src/ci/sequence-analytics.ts`)
over the S1 allocation-time event claims (`licence-issued`, the earliest-surviving
original-start kinds) and gated byte-for-byte by
`src/ci/sequence-analytics-corpus.test.ts`. The per-series ρ, gap structure,
issuance-rate curves and projection are all folded from the claim ledger.

**Status history:**

- 2026-12-27 — still `refuted`; the 2026-07-22 annotation is corrected. It
  explained the weak order signal of `M7`, `M8`, and `M9` alike by dates from
  before the callsign. Counted, most `M8` and `M9` dates are such dates (781 of
  840 and 747 of 933), so their ρ cannot be read as issuance order. That does not
  show that those dates cause the weak ρ. For `M7` they are 16 of 12,594, too few
  to explain it.
- 2026-07-22 — annotation, no status change. The weak order signal for the young
  series is re-read through the licence-chain-origin finding (H8, #915/#918): the
  original-start dates `M7` (~10% firm-issued) and `M8`/`M9` (0%) lean on are
  carried licence-chain origins, not callsign issuance, so their ρ measures
  chain order, not issuance order. Verdict unchanged (`refuted`). Source: #918,
  reports/sequence-analytics.md.
- 2026-07-21 — `refuted` (as a strict claim). Per-series Spearman ρ between suffix
  sequence position and allocation day is at most ~0.73 (`G0`) and negative for
  the old reissue-heavy series (`G2` ≈ −0.45); applicant callsign choice and
  reissue break strict order, leaving only a weak forward drift. Source: #864,
  reports/sequence-analytics.md.
- 2026-07-21 — `untested`. Route identified (#864's sequence analytics), not yet
  run. Source: #864.

---

## H6 — A pre-1977 `Original Start Date` can be trusted as the licence's true issue date

**Status: `undeterminable`** &nbsp;·&nbsp; epistemics: **[hypothesis]**

The OARC community wiki records that, "due to an administrative glitch by the
then Regulator", the register's `Original Start Date` field "is not reliable
prior to 1977". Taking any individual pre-1977 start date as the true issue date
is therefore **undeterminable from the data held**: the register is itself the
field whose reliability is in question, and the mirror holds no independent
ground truth against which a given pre-1977 date could be confirmed or refuted.
The claim is held on a *cited community attestation* (community tier), not on
our own evidence, and has not been independently corroborated against Ofcom.

This is the citable caveat behind the
`forbidden-suffix-issued-after-first-known-list` flag: a pre-1977 (or otherwise
glitch-affected) start date cannot support an "issued after the suffix became
forbidden" inference.

**Evidence (cited, external):** the OARC community wiki,
[wiki.oarc.uk/uk-callsigns](https://wiki.oarc.uk/uk-callsigns), captured on
[#565](https://github.com/MysterAitch/amateur-callsigns-file-watch/issues/565)
and recorded as a caveat in
[`reference-data/flags.md`](../reference-data/flags.md). Independent
corroboration against Ofcom is the open follow-up named on #565.

**Status history:**

- 2026-07-21 — `undeterminable`. Grounded on the cited OARC community
  attestation of the pre-1977 administrative glitch; no independent ground
  truth held; corroboration against Ofcom outstanding. Source: #565.

---

## H7 — Ofcom's bulk reprocessing touches are callsign-series-stratified

**Status: `validated`** &nbsp;·&nbsp; epistemics: **[derived]**

Ofcom periodically bulk-reprocesses the register, stamping a cohort of records
with a fresh `record-last-modified` date. The intuitive assumption is that such
a run is a uniform sweep of the register. **Validated as false:** the touch
cohorts are stratified by callsign series, and the direction of the
stratification changes from run to run. The 2024-10-21 export's touch cohort
(49,427 subjects, the window `2024-07-22 → 2024-10-21`) largely **excludes**
`M7` — 2.0% of the cohort against 6.9% of the same export — while the older
G-series are enriched as a bloc (52.7% of the cohort vs 48.6% of the export).
The nearest earlier FULL-export window (`2024-01-01 → 2024-06-14`) does the
**opposite**, enriching `M7` (17.4% vs 6.6%), `M6` and `M0`; the
issued-only window between them (`2024-06-14 → 2024-07-22`) enriches `M7` too
(22.8% vs 9.3%).
It is not a coverage artefact: `M7` is present in the 2024-10 export (10,854
records) with prior observations available — those records were simply not
touched.

The touch signal is bounded at the 2025-06-04 export: no later snapshot carries
`record-last-modified` (the open-data lane stopped populating it after that
date; the sole later FOI export renders a licence-scoped last-modified). That
schema evolution is a finding of its own, tracked on #911, and the report is
honestly bounded at the signal rather than the corpus.

The licence's last-modified date cannot stand in for it, because the two are
different facts that often share a day. The list of 2025-09-11 gives 99,611
callsigns a licence date no later than 2025-06-04 that also have a record date
in that day's list. 94,399 of those pairs share a day (94.8%) and 5,212 do not.
For 2,285 callsigns September's date is the earlier, and one date that only
moves forward could not do that. Nor can September's dates be checked against
the next list: by 2025-11-11 every one of the 103,449 callsigns dated in both had
a later date, and two days, 11 and 30 October 2025, hold 98,639 of that list's
105,499 dates.

**Flags, never verdicts.** Candidate mechanisms — a run scoped to a licence
class or renewal cohort, a phased migration touching record eras in turn, a
data-quality campaign confined to particular series — are offered and none is
chosen. **Nothing in the held correspondence names or dates these runs.** The
cohorts are also invisible to the S2 mass-episode detector at its default 21-day
window (they are the spread-out mass touches issue #872 anticipates), so their
overlap with the two detected episodes (the 2016 migration, the 2025-10 touch)
is nil — a coincidence, never a contradiction.

**Evidence (re-runnable):** [`reports/reprocessing-stratification.md`](../reports/reprocessing-stratification.md),
regenerated from the claim ledger by the fold in
[`src/ci/reprocessing-stratification.ts`](../src/ci/reprocessing-stratification.ts)
and pinned against the committed corpus by
`src/ci/reprocessing-stratification-corpus.test.ts`. The touch signal is the S1
`record-last-modified` event claim; the series key is the canonical
`prefix_series` parse claim; the touch window is the half-open interval
(predecessor snapshot date, snapshot date] on the record-last-modified value.
First surfaced by the #867 co-occurrence spike and confirmed by a second
independent derivation before [#871](https://github.com/MysterAitch/amateur-callsigns-file-watch/issues/871)
was filed; the report reconciles both prior derivations under the pinned
convention.

**Status history:**

- 2026-07-22 — `validated`. Touch cohorts fold as series-stratified in 11 of the
  12 analysed inter-snapshot windows (the 12th, the 2023-02-20 republication,
  carries no cohort); the 2024-10 run excludes `M7` (0.29× its export share)
  where the 2024-07 run enriches it (2.65×). Two independent derivations agree;
  both reconciled under one pinned window convention. Signal bounded at 2025-06-04
  (#911). Source: #871, reports/reprocessing-stratification.md.
- 2027-01-02 — still `validated`, with one window corrected. The list called
  2024-07 above is of 14 June 2024, by Ofcom's letter. Dated as 1 July, it hid the
  touches of 15 June to 1 July from every window: 13,539 rows of the 22 July
  list, close to 950 a day until 28 June. This record said `M7` was at parity
  (1.03×) in that list's window; with the right date it is enriched (2.44×).

---

## H8 — `licence_version_original_start_date` dates the callsign's issuance

**Status: `refuted`** &nbsp;·&nbsp; epistemics: **[derived]**

The intuitive reading of the `licence_version_original_start_date` column: that
it dates when the callsign was issued. **Refuted by the register itself**
(#915, 2026-06-23 register): 1,528 `M8`/`M9` callsigns (both series introduced
October 2025) and 16 `M7` callsigns (introduced October 2018) have
original-start dates from before the first day of that month, **none of which
appear in any pre-introduction publication**. The opening months are in
[`reference-data/prefix-formats.csv`](../reference-data/prefix-formats.csv). A
callsign cannot have been issued before its series existed, so for these the
date is not the callsign's own issue date.

**The issued date in the lists of 2026 does not settle this.** The lists of
22 September and 24 December 2026 have `Licence_Version.Licence_Issued_Date__c`
beside the original start date, and it is not when the callsign was issued. In
the December list, 97,971 callsigns have an original start from before 2024, and
90,444 of those have an issued date in 2024. Two copies of a 2019 list have a
column headed "Licence Issued Dat". For the 84,892 callsigns dated in both years, the 2019 date is
the 2026 *original start date* for 83,818, and the 2026 issued date for 1. We
read the 2026 column as when the present version of the licence was issued;
Ofcom has not said (**H15**). The figures here were read from the raw files. In
the ledger it is a dated event of its own kind, `licence-version-issued`
([#1089](https://github.com/MysterAitch/amateur-callsigns-file-watch/issues/1089)).

**What the date was called in 2019.** The same comparison says something about
the original start date itself: for 98.7% of those callsigns it is the day that
Ofcom's list of 2019 gave under that heading.

**What Ofcom has said about the date.** One explanation has been found in the
files held here, in the letter of 22 December 2017 that came with a list of
re-issued callsigns (`archive/foi/ofcom-498903--reissued-callsigns-since-2010/`).
Asked for dates of re-issue, Ofcom sent "the call sign and date of re-issue",
and noted that the original start date "refers to the start date of the licence
under which the call sign was re-issued". So for those callsigns Ofcom gave it
as the date of re-issue. That list's dates are the full lists' dates: of the 108
of its callsigns dated in the January 2021 list, all 108 have the same day
(ignoring a time of 23:00 on some of the 2017 dates).

**That the date is the start of a licence in every list, and is kept when the
licence is revised, is our reading, not Ofcom's.**
The support is a list of column headings from Ofcom's licensing database,
disclosed in January 2015
(`archive/foi/wdtk-238892--out-of-sequence-callsigns/normalised--sheet-2-database-fields.csv`):
under "Licence View" it has `Original Start Date` beside `Revision` and a
*separate* `Start Date`. The sheet has a view and a field name, and no meanings;
Ofcom's letter calls it "the column headings". Every consumer of the column was audited under
this reading (#918): the on-this-day superlatives, the survival-cohort curves and
the sequence-analytics order/rate figures now carry the licence-chain-vs-callsign
scope explicitly.

**What remains undeterminable** (the recorded ask-Ofcom question, #915): whether
the date is kept when a licence is revised; whether Salesforce's
`Licence_Version.Original_start_date` carries the same meaning as the earlier
system's field; and why the paired `2#0`/`2#1` records' values are
systematically blanked (713 of the 720 `2#0`/`2#1` callsigns that share a suffix
with one of the 1,528).

**Evidence (cited, held + re-runnable):** the letter and the column headings
above (held, Ofcom FOI tier); the full-population analysis on
[#915](https://github.com/MysterAitch/amateur-callsigns-file-watch/issues/915)
(re-runnable against the archived `normalised.csv` snapshots); the consumer
annotations committed in
[`reports/survival-cohort.md`](../reports/survival-cohort.md),
[`reports/sequence-analytics.md`](../reports/sequence-analytics.md),
[`reports/policy-invariants.md`](../reports/policy-invariants.md) and
[`reference-data/flags.md`](../reference-data/flags.md); audit tracked on
[#918](https://github.com/MysterAitch/amateur-callsigns-file-watch/issues/918).

**Status history:**

- 2026-07-22 — `refuted`, epistemics `[confirmed]`. The column is the licence
  chain's original start (Ofcom Licence-View field dictionary, 2014/15 FOI), not
  callsign issuance; ~1,430 `M8`/`M9` + 14 `M7` carried pre-introduction origins
  absent from every pre-introduction publication corroborate. Residual migration/
  blanking semantics remain the ask-Ofcom question. Source: #915, #918.
- 2026-12-27 — still `refuted`; the basis is corrected, and the epistemics tag is
  now `[derived]`. The entry had said that Ofcom's "field dictionary" *defines*
  the date as the licence chain's first start. The held sheet lists column
  headings and gives no meanings. The refutation rests on the `M7`/`M8`/`M9`
  dates alone. For a few hours this entry also counted the issued dates in the
  lists of September and December 2026 as support. They are not: most are from
  2024, whatever the age of the licence. The letter of 2017 is added as Ofcom's own explanation. The
  counts were ~1,430 and 14 (and 682 of 687 paired records), taken with a cut-off
  of 1 January; they now count every date before the month the series opened.

---

## H9 — The `M2` prefix has never been issued: its sole register row is a reservation

**Status: `validated`** (bounded to the copies held, 2016-09 onwards) &nbsp;·&nbsp; epistemics: **[derived]**

A register row beginning `M2` reads at first like a data error, or like a
missing reference-data entry. It is neither. Across every register copy held
when this was verified (2026-07-29)
— the nine open-data snapshots (`2022-05-30` → `2026-06-23`) and the 62
committed FOI parse sources spanning 2016-09 → 2025-09 — exactly **one** `M2`
callsign appears anywhere: **`M2IBX`**. It carries the status **`Reserved`**
in every one of the 19 sources that hold it, the earliest being the
2016-09-20 register snapshot, and **no `M2` callsign has ever been observed
`Allocated`** in any copy. The prefix is correspondingly **absent from
[`reference-data/prefix-formats.csv`](../reference-data/prefix-formats.csv)**
(which mirrors Ofcom's current Table 1), so the row draws the
`unknown-prefix-series` flag — of which it is the *sole* instance in every
snapshot that carries it — and the unexpected-locator marker in the regional
identifier matrix. Both are correct behaviour rather than defects to repair:
an honest unknown, with no licence class implied.

**What the evidence supports, and what it does not.** This is an argument
from absence, and its reach is bounded in three named ways.

- The corpus begins at 2016-09. No earlier register copy is held, so nothing
  here speaks to issuance before that date.
- Ofcom holds no record of the never-allocated pool at all (**H10**), so the
  absence of an unissued block from the register is *expected* rather than
  probative. The claim the corpus positively supports is therefore the
  narrow one: **no copy held records an `M2` callsign as allocated** — not
  the unbounded "never issued in the history of UK amateur licensing".
- The primary-source support the finding was first recorded with — a
  2018-07-05 per-prefix live-callsign count table which omits `M2` entirely
  while listing G2 (164) and G5 (58) — **cannot be re-run against this
  repository**. That disclosure is `pending-ingest`
  ([`docs/source-register.md`](source-register.md), attribute-addenda table),
  its counts held only inline in correspondence outside the archive. It is a
  lead, not evidence, until ingested.

**One observation recorded, not adjudicated.** The earliest disclosure
carrying a licence-class column (2016-09-29) records `M2IBX` as `Reserved`
with the class `Amateur Foundation Radio Licence`; every later export leaves
its product blank. 3,005 rows in that disclosure carry the
Reserved + Foundation combination, so the value is unremarkable in itself —
but it is the only class ever attributed to an `M2` callsign, and it is
Foundation. No mechanism is chosen.

`M2IBX` is also absent from three publications (`2025-05-27`, `2025-06-04`,
`2025-06-08`) — not a change of status, but a consequence of its blank
product field and the omission recorded at **H14**.

**Evidence (re-runnable):** scan the callsign column of every
`archive/*/normalised.csv` and `archive/foi/*/normalised--*.csv` for the
pattern `^M2[A-Z]` and tabulate the status column — one distinct value
(`M2IBX`), `Reserved` in all 19 sources that hold it, oldest
[`archive/foi/ofcom-2016-09-20--callsign-database--all-callsigns/normalised--sheet-1-sheet1.csv`](../archive/foi/ofcom-2016-09-20--callsign-database--all-callsigns/normalised--sheet-1-sheet1.csv).
The Foundation class is in
[`archive/foi/wdtk-356636--all-callsigns-plus-forbidden/normalised--sheet-1-all-call-signs.csv`](../archive/foi/wdtk-356636--all-callsigns-plus-forbidden/normalised--sheet-1-all-call-signs.csv).
The flag definition is in
[`reference-data/flags.md`](../reference-data/flags.md); its per-snapshot
count is `callsignFlags["unknown-prefix-series"]` in each
`archive/*/stats.json`.

**Status history:**

- 2026-07-29 — `validated` as the narrow claim, on migration from working
  notes to this register. Verified against the corpus as it stands: one `M2`
  callsign, `Reserved` in all 19 sources holding it; `M2` absent from
  `prefix-formats.csv`; `unknown-prefix-series` count 1 per snapshot. The
  note being migrated dated the Reserved run from `2022-05-30`; the FOI
  corpus **extends it back to 2016-09-20**, roughly a decade rather than the
  four years recorded. The 2018 count-table support was found **not
  re-runnable** (`pending-ingest`) and is recorded as a lead. Originally
  observed 2026-07-07.

### H9a — `M2` was withheld to avoid a clash with VHF Marine Channel M2

**Status: `untested`** &nbsp;·&nbsp; epistemics: **[hypothesis]**

The *reason* the block was never brought into use — a separate question from
H9's observation that it was not. A rationale recorded alongside H9 on
2026-07-07 attributes it to a clash with **VHF Marine Channel M2**
(161.425 MHz, used at UK ports and marinas). This is **not asserted here, and
must not be cited as fact**: it arrived as a third-party web summary, not
from any Ofcom document, and **no source held connects the marine channel to
an amateur allocation decision**. That marine Channel M2 exists and is in use
is separately attested by community sources; the *causal* step from that to
Ofcom withholding amateur `M2` is precisely the untested part.

A companion claim from the same summary — that `M2` appeared in
amateur-licensing reform paperwork as a candidate **Intermediate**
designation — is equally unverified, and the one class ever recorded against
an `M2` callsign is Foundation (H9), which does not support it.

Worth holding in mind when reading any source that appears to discuss the
block: in UK amateur usage "M2" far more often means the 2-metre band, or an
antenna manufacturer, than a callsign prefix.

**Evidence route (not yet run):** Ofcom's amateur-licensing consultation and
statement series, for any documented consideration of an `M2` designation;
failing that, a targeted request for the allocation rationale, in the manner
of the correspondence already held under `archive/foi/`. Neither has been
done, and the community sources held support only the existence of the marine
channel, never the causal link.

**Status history:**

- 2026-07-29 — `untested`. Recorded on migration, deliberately separated from
  H9's validated core so the unverified rationale cannot be read as part of
  it. Route identified; not run. Originally noted 2026-07-07, flagged
  unverified from the outset.

---

## H10 — Ofcom holds a record of the callsigns available for issue

**Status: `refuted`** &nbsp;·&nbsp; epistemics: **[confirmed]**

The natural assumption behind any "which callsigns are free?" question, and
the reason the register lists far fewer callsigns than the callsign space
allows. **Refuted against Ofcom's own repeated statements**, held verbatim in
the archive: since a 2016 licensing-system change, availability is computed on
demand and no list of available callsigns is kept.

- **Ofcom 337399, 29 September 2016** — "We do not hold a list of call signs
  that are available. Due to a system change, the assignment of call signs is
  now done using an algorithm rather than 'grabbing' from a list."
- **Ofcom 671462, 27 February 2019** — "We do not hold lists of available
  call signs, but instead our licensing system generates them on demand."
  Ofcom 518689 and 632469 carry the same refusal.
- **FOI 01842686, 22 July 2024** — "We do not hold a list of completely new
  callsigns which have never been previously allocated as our system
  generates new callsigns on demand." The same letter describes its annex as
  the callsigns "which have been issued".
- **FOI 1562825, 1 March 2023** — no discrete list of formerly-issued Full
  callsigns is held either; the system generates callsigns on demand.

Two consequences the register's semantics rest on. First, **most of the
callsign space is absent by design**: a callsign that has never been seen is
outside what Ofcom stores, so "not yet in the record" is normal rather than
notable. Second, the register is a record of **callsigns with a reason to
exist** — issued, reserved, released — never an enumeration of availability,
so its size must not be read as a count of what is in use or free.

**A bound worth stating**: "not held" dates from the 2016 system change, not
from always. Eleven available-callsign lists spanning 2013-09 → 2016-01 *were*
served and are held (`archive/foi/wdtk-174341--available-callsigns-list`
through `wdtk-309076--available-callsigns-list`), and the 337399 letter itself
signposts a July 2016 list as historic. Any statement about availability must
therefore be dated: pre-2016 snapshots of the available pool exist; after
2016 they do not, because the underlying list ceased to.

**Evidence (cited, held):** the letters above, extracted verbatim beside the
originals in
[`archive/foi/ofcom-337399--all-callsigns-published-copy/`](../archive/foi/ofcom-337399--all-callsigns-published-copy/)
(requester-served copy under
[`archive/foi/wdtk-356636--all-callsigns-plus-forbidden/`](../archive/foi/wdtk-356636--all-callsigns-plus-forbidden/)),
[`archive/foi/ofcom-671462--suffix-availability-not-held/`](../archive/foi/ofcom-671462--suffix-availability-not-held/),
`archive/foi/ofcom-518689--suffix-availability-not-held/`,
`archive/foi/ofcom-632469--suffix-availability-not-held/`,
[`archive/foi/wdtk-1141667--issued-callsigns/correspondence.md`](../archive/foi/wdtk-1141667--issued-callsigns/correspondence.md)
and
[`archive/foi/wdtk-945167--available-full-callsigns-not-held/`](../archive/foi/wdtk-945167--available-full-callsigns-not-held/).
A further on-the-record statement to the same effect (internal review
01224257, 2021) is listed `pending-fetch` in
[`docs/source-register.md`](source-register.md) and is **not** relied on here.

**Status history:**

- 2026-07-29 — `refuted`, epistemics `[confirmed]`. Migrated from working
  notes, where the supporting references were recorded as "pin the exact
  references and wording before publishing". They are now pinned: five
  distinct Ofcom references (337399, 518689, 632469, 671462, 01842686) plus
  FOI 1562825, all held verbatim under `archive/foi/`, spanning 2016 → 2024.
  The pre-2016 bound was added on verification; the note did not carry it.
  Originally recorded 2026-07-13.

### H10a — Once a callsign is in the record it stays there, so a disappearance is an anomaly

**Status: `undeterminable`** &nbsp;·&nbsp; epistemics: **[hypothesis]**

The companion to H10, and the intended grounding for treating a callsign that
vanishes after appearing as notable rather than routine: if Ofcom retains a
record of every callsign it has ever had reason to record, a disappearance
cannot be a routine gap. **Undeterminable from the data and sources held —
and the reason it cannot be settled is the finding.**

Two obstacles, both concrete. **No held source states a retention policy**:
the refusals pinned in H10 establish what Ofcom does *not* hold, never that
what it does hold is never removed. And **a list can leave out thousands of
callsigns that Ofcom still records**: 14,253 callsigns present in the
`2025-11-11` publication are absent from `2026-01-14` (159,677 → 146,218
distinct callsigns, against only 794 new), and 14,217 of them are listed again
in a publication since.

**14,170 of the 14,253 have a `Z` in them, and *no* callsign with a `Z` is in
the `2026-01-14` publication at all.** That is the export-shape anomaly
recorded in [`reports/column-drift.md`](../reports/column-drift.md) and on
#564; two later publications leave out part of the same group (#1307). So
almost all of that disappearance is an artefact of the export. The 36 not
listed again could be Ofcom's record shrinking or a differently scoped report;
both readings fit.

The practical consequence is a narrowing, not an abandonment: a callsign
disappearing between publications stays worth **flagging** — but as an
unexplained divergence *between publications*, never as evidence about what
Ofcom retains. Flags, never verdicts.

**Evidence route (not yet run):** distinguishing the two readings needs a
statement from Ofcom on record retention, or an export whose scope is
declared precisely enough to attribute each disappearance. The dropout figures
above are re-runnable now — set-difference the callsign column of
[`archive/2025-11-11/normalised.csv`](../archive/2025-11-11/normalised.csv)
against
[`archive/2026-01-14/normalised.csv`](../archive/2026-01-14/normalised.csv) —
and the `Z`-cohort omission is folded mechanically into
[`reports/column-drift.md`](../reports/column-drift.md).

**Status history:**

- 2026-07-29 — `undeterminable`. Migrated at a **weaker status than the
  working note carried**: the note recorded the retention half as high
  confidence, domain-owner-stated. On verification no held Ofcom source
  states a retention policy, and the publications contradict a naive reading
  of persistence (14,253 dropouts across one vintage pair, 43% of them the
  `Z`-terminal cohort). The claim is retained because the *reason* it cannot
  be settled is itself worth recording. Originally recorded 2026-07-13.
- 2026-12-29 — still `undeterminable`, on corrected evidence. The entry said
  that the publications "show removal at scale", with 43% of the dropouts put
  down to callsigns *ending* in `Z`. The gap is of callsigns with a `Z`
  anywhere: 14,170 of the 14,253, or 99%. All but 36 of the 14,253 have been
  listed again since, so the pair is not evidence that Ofcom removes records.
  What still prevents an answer is that no source states a retention policy.

---

## H11 — The register's two "reciprocal" licence strings name the same product

**Status: `refuted`** &nbsp;·&nbsp; epistemics: **[confirmed]**

Two similar strings for a licence granted on the strength of a foreign
qualification invite collapsing into one category. **Refuted against named
guidance**: they are distinct products, differing in duration, rights,
lifecycle and legal basis.

- **`Amateur Temporary Reciprocal Radio Licence`** — a short-term *visitor*
  authorisation for an amateur from a non-CEPT country with which the UK
  holds a bilateral reciprocal agreement. Time-limited and renewable, tied to
  the holder's home licence, and excluding Special Event Station callsigns.
  This is the visitor lane that CEPT T/R 61-01 otherwise covers for CEPT
  countries.
- **`Amateur Full (Reciprocal) Radio Licence`** — a substantive, ongoing UK
  **Full** licence with a UK callsign, granted to an amateur holding a
  recognised foreign qualification (typically a HAREC under CEPT T/R 61-02)
  who is UK-resident or has a permanent UK contact address. Not time-limited:
  the same Full licence a UK-examined amateur holds, entered through
  qualification recognition rather than a UK examination.

One is a temporary visitor permit; the other a full ongoing licence on
qualification recognition. They are consequently kept as **two** categories,
`Temporary Reciprocal` and `Full Reciprocal`, in
[`reference-data/licence-category.csv`](../reference-data/licence-category.csv),
with source fidelity preserved rather than the strings merged.

**Caveat — the mapping to the application form is inferred, not read.** The
`OfW346` application form is published image-encoded rather than as
machine-readable text, so the correspondence between these register strings
and the form's own fields is **inferred from Ofcom and RSGB guidance**, never
confirmed verbatim against the form. A further claim recorded with the
finding — that the temporary product is being wound down as short visits
become licence-exempt — is guidance-derived, **has not been checked here**,
and is not asserted by this entry, which is worth knowing because
[`reference-data/README.md`](../reference-data/README.md) states it
unqualified ("being phased out"). The distinctness of the two products does
not depend on it either way.

**How thinly the second product is witnessed** (established on verification,
and not part of the original note). Across the whole corpus the two strings
are **not co-witnessed in any single export**:
`Amateur Temporary Reciprocal Radio Licence` appears 1,620 times across 23
sources, including 100 rows of the `2026-06-23` publication (the newest held
when this was verified, 2026-07-29), whereas
`Amateur Full (Reciprocal) Radio Licence` appears in **exactly one source** —
15 rows of the 2016-09-29 disclosure's licence-class column — and in **no**
publication since. Keeping the categories separate is therefore right, but
the Full (Reciprocal) category presently rests on a single decade-old
witness. That is consistent with the product being rare, renamed, or no
longer separately reported; none of the three is chosen.

**Evidence (cited, external + re-runnable):** Ofcom's amateur licence
guidance for licensees and its introductory licensing guidance; RSGB's
visitor and overseas-operating guidance (T/R 61-01 versus T/R 61-02, HAREC) —
all named, none reproduced. The corpus counts are re-runnable: tabulate the
product / licence-class column of every `archive/*/normalised.csv` and
`archive/foi/*/normalised--*.csv` for values containing "Reciprocal". The
two-category outcome is committed in
[`reference-data/licence-category.csv`](../reference-data/licence-category.csv).

**Status history:**

- 2026-07-29 — `refuted`, epistemics `[confirmed]`. Migrated from research
  recorded 2026-07-09. The image-encoded-form caveat is carried across intact:
  the register-string-to-form-field mapping remains inferred from guidance.
  Added on verification: the two strings are never co-witnessed, and
  `Amateur Full (Reciprocal) Radio Licence` has exactly one witness in the
  whole corpus.

---

## H12 — The forbidden-suffix vocabulary dates from the August 2019 disclosure

**Status: `refuted`** &nbsp;·&nbsp; epistemics: **[confirmed]**

A trap once set by the reference data's own provenance.
[`reference-data/forbidden-suffixes.csv`](../reference-data/forbidden-suffixes.csv)
was distilled from an August 2019 disclosure and originally documented only
that vintage — from which it is natural, and wrong, to read August 2019 as
when the list came into force. **Refuted twice over.**

- **The vocabulary is identical three years earlier.** The September 2016
  disclosure and the August 2019 disclosure carry the **same 1,465-suffix
  set**, with zero set difference in either direction. A third witness, the
  September 2019 published register, agrees exactly.
- **Ofcom's own per-suffix timestamps date it earlier still.** The December
  2024 disclosure carries a `LastModifiedDate` column the earlier lists
  lacked, and **1,463 of its suffixes are stamped 2016-07-29** — earlier than
  the September 2016 disclosure that first exposed the list.

So 2016-07-29 is the earliest date Ofcom's own data attributes to the bulk of
the list, and 2016-09 the earliest date a *disclosure* attests it. Anything
before that is unknown: no earlier list is held, so **2016-07-29 is the
earliest defensible effective date, not a claimed origin**.

Why it matters operationally: a per-suffix "forbidden from" date is what makes
an "issued after the suffix became forbidden" reading possible at all, and
anchoring it at 2019-08 rather than 2016 would misdate every such reading by
three years. Any such inference additionally inherits the pre-1977
start-date caveat at **H6**.

**Evidence (re-runnable):** the committed golden
[`reports/forbidden-suffix-history.md`](../reports/forbidden-suffix-history.md),
regenerated from the committed FOI `forbidden-list` entries and gated by
`src/ci/forbidden-suffix-history-fold.test.ts`, which tabulates all four
disclosures with their distinct counts, duplicates and set diffs. The
underlying comparison can be run directly: sort the unique suffixes of
[`archive/foi/wdtk-356636--all-callsigns-plus-forbidden/normalised--sheet-2-forbidden-suffixes.csv`](../archive/foi/wdtk-356636--all-callsigns-plus-forbidden/normalised--sheet-2-forbidden-suffixes.csv)
(2016-09) against
[`archive/foi/wdtk-596532--allocated-reserved-forbidden/normalised--sheet-2-forbidden-call-signs.csv`](../archive/foi/wdtk-596532--allocated-reserved-forbidden/normalised--sheet-2-forbidden-call-signs.csv)
(2019-08) and diff both ways — 1,465 distinct each, empty difference. The
2016-07-29 stamps are in
[`archive/foi/ofcom-2024-12--forbidden-suffixes/normalised--forbidden-amateur-radio-callsigns.csv`](../archive/foi/ofcom-2024-12--forbidden-suffixes/normalised--forbidden-amateur-radio-callsigns.csv).

**Status history:**

- 2026-07-29 — `refuted`, epistemics `[confirmed]`. Verified against the
  corpus as it stands: 1,465 distinct suffixes in each of the 2016 and 2019
  sources, empty set difference both ways. Two figures recorded on migration
  because they have **moved since the finding was made**:
  `reference-data/forbidden-suffixes.csv` is no longer the 2019 snapshot the
  comparison was originally run against but the ever-forbidden **union**
  (header `suffix,first_known_forbidden`, **1,466** rows, verified to equal
  the 2016 set plus `JIZ` exactly), so the 2019 vocabulary must now be read
  from the `wdtk-596532` disclosure named above. And the trap itself is
  **closed**: [`reference-data/README.md`](../reference-data/README.md) now
  documents the union basis, all four disclosures and the `2016-07-29` bulk
  origin, so the misdating this entry guards against is no longer invited by
  the file's own documentation. The entry stays as the record of the claim.
- 2026-07-13 — **correction of an earlier over-claim, recorded rather than
  erased.** The two files had been reported as "byte-for-byte identical".
  That was wrong, and a filtered, sorted set comparison had been mistaken for
  a byte comparison. The accurate finding is **same set, different bytes**:
  the 2016 sheet uses LF line endings where the reference table uses CRLF,
  and the 2016 sheet carries a **duplicated `ZIT` row** — 1,466 rows for
  1,465 distinct suffixes, `ZIT` being on both lists, so the duplicate is a
  data-quality artefact of the 2016 disclosure and not an extra suffix. All
  three details re-verified 2026-07-29 and surfaced in the report's
  `duplicated` column, never silently deduplicated.

### H12a — The forbidden-suffix vocabulary is fixed

**Status: `refuted`** &nbsp;·&nbsp; epistemics: **[derived]**

The tempting corollary of H12's three-year invariance: that the list, once
set, does not move. **It does.** Stability 2016 → 2019 holds, but by the
December 2024 disclosure the vocabulary has changed: **`JIZ` added**
(`LastModifiedDate` 2020-12-10, the one post-2016 change carrying a date) and
**`QNF` and `ZFJ` removed** — both present in 2016 *and* 2019, absent in
2024, with no date, removals leaving no stamp behind. Net 1,465 → 1,464.

Two consequences. A per-suffix date is load-bearing rather than decorative: a
callsign carrying `JIZ` and issued before 2020-12-10 did not contradict the
list of its day. And the distilled reference table is deliberately the
**ever-forbidden union** (1,466 suffixes, `QNF` and `ZFJ` retained at
`2016-09`, `JIZ` at `2020-12-10`) rather than any single snapshot, so it
survives churn and de-listing instead of ageing into a stale copy.

The `QNF`/`ZFJ` de-listing is **flagged, not explained**. A working reading is
that the removal is an artefact rather than a deliberate policy change, and
the union retains them on that basis; that reading is not established.

**Evidence (re-runnable):** the per-disclosure diff rows and the
first-known-forbidden distribution in
[`reports/forbidden-suffix-history.md`](../reports/forbidden-suffix-history.md)
(fold gated by `src/ci/forbidden-suffix-history-fold.test.ts`); the union
itself in
[`reference-data/forbidden-suffixes.csv`](../reference-data/forbidden-suffixes.csv),
verified 2026-07-29 to carry 1,466 rows including `JIZ,2020-12-10`,
`QNF,2016-09` and `ZFJ,2016-09`.

**Status history:**

- 2026-07-29 — `refuted`. Migrated and re-verified against the committed
  union and report: `JIZ` added 2020-12-10; `QNF` and `ZFJ` present 2016 and
  2019, absent 2024. Originally established 2026-07-13.

---

## H13 — The 2021 annex's `#REF!` corruption was introduced downstream of Ofcom

**Status: `refuted`** &nbsp;·&nbsp; epistemics: **[confirmed]**

The first question to ask of a published spreadsheet carrying broken formula
errors where callsigns should be: is the damage ours? **Refuted — the file was
published already corrupt**, and the finding is recorded here in claim form
because the archived-source side is documented separately in
[`docs/source-register.md`](source-register.md).

The decisive step was an **independent second witness**. The asset URL,
recovered from web-archive index queries, resolves to two independently
captured copies of the same 2021-01 annex — a UK Government Web Archive
memento and an Internet Archive capture — and **both carry the same broken
call-sign cells**. Two archives capturing identical corruption is evidence
about what Ofcom served, not about any later handling of it. The live asset
URL is additionally a genuine 404 (an HTML not-found page, not an access
block) following a publisher site redesign, so no clean re-fetch of that asset
is possible: there is nothing cleaner upstream to fetch.

A **clean same-vintage alternative is already held** by a different disclosure
route: the 2021-01 FOI annex
[`archive/foi/ofcom-2021-01--all-callsigns/`](../archive/foi/ofcom-2021-01--all-callsigns/)
carries zero error cells over a wider six-column shape. The corrupt asset is
therefore kept as the divergent copy it is — errors preserved verbatim and
flagged `spreadsheet-error-token`, never repaired or substituted — while the
clean twin stands as the faithful record of the vintage. Corruption at source
is itself the useful finding.

**Evidence (re-runnable, held):** the two-witness comparison and the 404 are
recorded in
[`archive/foi/ofcom-210648--corrupt-annex-callsigns/correspondence.md`](../archive/foi/ofcom-210648--corrupt-annex-callsigns/correspondence.md)
with the affected cells enumerated in that entry's `meta.json`
`divergences[]`. The counts are re-runnable now: the committed parse source
`archive/foi/ofcom-210648--corrupt-annex-callsigns/normalised--sheet-1-sheet1.csv`
carries the error token in **14 rows** where a call sign should be, against
**zero** in the clean twin's
`normalised--sheet-1-callsigns.csv`.

**Status history:**

- 2026-07-29 — `refuted`, epistemics `[confirmed]`. Recorded in claim form on
  migration; the source-side facts were already public in the source register
  and are not duplicated. Figure reconciled on verification: the note being
  migrated counted 42 error tokens in the workbook (each broken cell holding
  a two-operand formula plus its rendered value), whereas the committed parse
  source carries **14** — one per affected row. Both describe the same
  fourteen cells; the surface counted differs, and the committed extract is
  the figure a reader can reproduce. Originally established 2026-07-15.

---

## H14 — A publication declaring complete coverage contains every record Ofcom held

**Status: `refuted`** &nbsp;·&nbsp; epistemics: **[derived]**

The assumption that makes absence usable as evidence: if a publication
declares complete coverage, a callsign missing from it was not on the
register. **Refuted for at least one publication**, and the consequence is
that `intendedCoverage.complete` must always be read as **declared intent,
never verified fact**.

The `2025-06-04` publication declares `"intendedCoverage": {"complete": true}`
in its `meta.json` and carries **112,650 records with not one blank product
field**, where the neighbouring `2025-04-08` publication carries 157,427
records of which **45,157 have a blank product**. The records that survive
line up closely across the pair, status by status — Allocated with a product
101,875 → 102,213, Reserved 10,134 → 10,177, Available 248 → 246 — which is
the shape of *one class of record being dropped*, not of a register that
shrank by a third in eight weeks.

**The omission is not confined to the reserved pool.** In the neighbouring
vintage the blank-product records include **2,752 `Allocated`** and **263
`Available`** rows alongside 42,141 `Reserved`. A blank product field is
common on live allocations, so treating "blank product" as "never licensed"
is a false equivalence, and records omitted on that basis include live
allocations. `M2IBX` (**H9**) is one such casualty.

**Three epistemic layers, not two**, follow for any absence argument:
declared-partial publications, where absence carries no information at all;
declared-complete-but-demonstrably-filtered, where absence of a blank-product
callsign is weak evidence at best; and genuinely complete. Scope-aware
analysis may treat absence in an intended-complete publication as evidence —
the right default — but only carrying the declared-not-verified caveat.

**Flags, never verdicts.** Candidate mechanisms are offered and **none is
chosen**: an export filter on the product field; a differently scoped report
run against the same system; a join that drops productless rows. Nothing here
adjudicates the publisher's intent, and no motive is imputed.

**Two bounds on the finding.** The publication's bytes carry
`"provenance": "reconstructed-from-git-history"` rather than a captured live
fetch, so "as published" rests on that reconstruction; the reconstructed
`raw.csv` does already carry the 112,650-record shape, placing the omission
upstream of this project's normalisation rather than in it. And the two other
zero-blank-product publications (`2025-05-27`, `2025-06-08`) are a **separate,
already-documented case** — the 1,074-row truncation and its byte-twin — not
further instances of this one.

**Evidence (re-runnable):** the coverage declaration and a dated
`qualityObservations` entry are committed in
[`archive/2025-06-04/meta.json`](../archive/2025-06-04/meta.json); the
per-publication figures are in each `archive/*/stats.json` as
`columns.product.empty` against `recordCount`; the status-by-status
reconciliation is a cross-tabulation of the `status` and `product` columns of
[`archive/2025-06-04/normalised.csv`](../archive/2025-06-04/normalised.csv)
and [`archive/2025-04-08/normalised.csv`](../archive/2025-04-08/normalised.csv).
The blank-share shift is also folded mechanically into
[`reports/column-drift.md`](../reports/column-drift.md). Tracked on #177.

**Status history:**

- 2026-07-29 — `refuted`. Migrated from a finding recorded 2026-07-09 and
  re-verified end to end against the corpus as it stands: the coverage
  declaration, the 112,650 / 157,427 record counts, the 45,157 blank-product
  rows in the neighbouring vintage, the per-status reconciliation, and the
  2,752 Allocated + 263 Available rows in the omitted class. The
  reconstructed-provenance bound was added on verification; the note did not
  carry it.

### H14a — Comparing blank-product counts across publications identifies which of them omitted those records

**Status: `validated`** (for the open-data lane) &nbsp;·&nbsp; epistemics: **[derived]**

The detection method proposed alongside H14: rather than inspecting
publications one at a time, compare `columns.product.empty` against
`recordCount` across every `archive/*/stats.json` — a publication whose
blank-product count collapses to near zero while its neighbours carry
thousands is a filter suspect. **Run across the nine open-data snapshots, the
comparison discriminates**, isolating `2025-06-04` (0 blanks against 45,157
next door) and correctly leaving the intended-blank cases alone: `2022-05-30`
has no product data at all rather than a filtered column, and the two
1,074-row publications are the separately documented truncation.

**It yields suspects, not verdicts, and its scope is narrow.** Three limits,
all named.

- Separating "omitted" from "differently scoped" needed the per-status
  reconciliation done by hand in H14; the count comparison alone cannot do it.
  A declared issued-scope export legitimately carries no blank-product rows —
  `wdtk-1141667` is exactly that — and would show up as a suspect.
- It has been run over the **open-data lane only**. The FOI entries do not
  carry the same `stats.json` shape, so the corpus-wide sweep is not done.
- **No standing detector attributes filtering to a publication.**
  [`reports/column-drift.md`](../reports/column-drift.md) flags the
  blank-share shift at the boundaries of the zero-blank run (28.7% → 0.0%,
  then 0.0% → 26.9%) but, because the 1,074-row truncation sits
  chronologically between them, its consecutive-pair comparison never
  attributes the omission to `2025-06-04` itself. Mechanising that attribution
  is the outstanding work.

**Evidence (re-runnable):** tabulate `recordCount` and
`columns.product.empty` from every `archive/*/stats.json`; the discriminating
figures are 45,157 blanks of 157,427 records (`2025-04-08`) and 0 of 112,650
(`2025-06-04`), with `2025-11-11` at 42,956 of 159,895 and `2026-06-23` at
40,160 of 158,318 either side of the run. Tracked on #177.

**Status history:**

- 2026-07-29 — `validated` for the open-data lane. **Migrated at a stronger
  status than the working note carried**: the note recorded this as a
  candidate method not yet run, and it was run during migration, so recording
  it as untested would misstate the record. Scope bounded explicitly — the
  FOI lane is not swept, filter-versus-scope still needs the per-status
  reconciliation, and no standing detector performs the attribution.
  Originally proposed 2026-07-09.

---

## H15 — `Licence_Version.Licence_Issued_Date__c` is the day the present version of a licence was issued

**Status: `undeterminable`** &nbsp;·&nbsp; epistemics: **[hypothesis]**

The lists of 22 September and 24 December 2026 have this column, and Ofcom has
not said what it holds. What the files show fits the reading above, and does not
prove it. That it is *not* when the callsign was first issued is recorded at
**H8**.

**What was seen**

- **Every allocated callsign has one.** 105,890 of 159,654 rows have a date in
  December, and all 105,890 are allocated. In September six reserved callsigns
  had one as well.
- **Most are from one year.** 92,708 of the December dates are in 2024.
- **It moves, and only forwards.** 104,765 callsigns are dated in both lists.
  For 1,297 of them the date changed, always to a later day. The original start
  date stayed the same for 1,293 of those.
- **It is seldom the last change.** It is the same day as the last modified date
  for 5,702 of 105,890, and never later than it.
- **It is mostly the day a licence record was created.** A list disclosed in
  October 2024 has a "Created Date"
  (`archive/foi/wdtk-1180568--licence-breakdown-duration-age/`, sheet 2). Of the
  97,895 callsigns dated in both, 91,667 (93.6%) have the same day. Of the 6,223
  with a later issued date, 6,167 have one from after that list's last date.

**What does not fit yet.** Six callsigns have an issued date before their
original start date, each by exactly one day: `M7WNW`, `M7HGH`, `M0OLV`,
`M9KLV`, `M7OWU`, and `M0XEB`. Three of the six dates are in November or
December, so summer time does not explain them all. Five callsigns have an
issued date earlier than the created date in the list of 2024.

One row in September has an issued date, 24 August 2026, and neither of the
other two dates: `M0TXB`, allocated. In June it had both, changed on 11 October
2025 and started on 21 August 2019. In December it is not listed at all. No other
row in the two lists has an issued date with either of the others missing.

**What follows for the pages.** A date nobody has explained is shown as Ofcom's
column gives it, and is used for no conclusion. How it is carried is in the
addendum of 28 December 2026 to
[ADR 0021](adr/0021-frozen-derived-baseline.md).

**What would settle it:** Ofcom saying what the column holds. Until then, further
lists can only show whether the pattern keeps up.

**Evidence (re-runnable):** compare the column in `archive/2026-09-22/raw.csv`
and `archive/2026-12-24/raw.csv` with each other, with the two other dates in the
same files, and with "Created Date" in the FOI sheet, matching on the callsign.
All dates are day first. Neither list has a committed `normalised.csv`, so the
raw files are the ones to read. Tracked on
[#1089](https://github.com/MysterAitch/amateur-callsigns-file-watch/issues/1089).

**Status history:**

- 2026-12-28 — `undeterminable`. Recorded for the first time as an entry of its
  own; the reading was in H8 without these figures.
- 2026-12-29 — unchanged. Added the one row that has an issued date and neither
  of the other two.
