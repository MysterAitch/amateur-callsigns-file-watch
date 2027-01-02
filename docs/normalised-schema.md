# Normalised schema reference

This page covers the **open-data lane**; the FOI lane's row-schema families,
extension-column registry and per-variant conversions are documented in the
generated [`foi-schemas.md`](foi-schemas.md).

## Data strata

The repository's data falls into four strata with distinct lifecycles:

| stratum | contents | lifecycle |
|---|---|---|
| **source mirror** | `archive/*/raw.csv` (+ provenance in `meta.json`) | verbatim publications; never modified |
| **reference data** | `reference-data/` | hand-curated knowledge with citations; an *input*, reviewed like code |
| **derived data** | `normalised.csv`, `components.csv`, `stats.json` (per pre-freeze entry), `reports/` | machine-derived in the golden-master lane: byte-deterministic; the per-entry files are a frozen equivalence baseline (ADR 0021) and `reports/` alone is regenerated, by the scheduled report sweep; changes arrive as human-reviewed PRs |
| **presentation** | downstream consumers (UI repositories, analyses) | assembles derived + reference data at read time |

`archive/{key}/normalised.csv` presents every publication in ONE stable shape,
regardless of the raw file's per-publication header drift. The filename never
changes; each entry's `meta.json` declares what it achieved
(`normalised.schemaVersion` + `headerVariant`), and the header row itself acts
as a fingerprint. Entries may legitimately lag the current schema version or
be raw-only — the rolling "Normalisation coverage" issue is the dashboard.

Golden-master semantics (ADR 0001/ADR 0013): the committed `normalised.csv`
files are a **frozen equivalence baseline** (issue #446 retired the derivation
sweep) — every consumer reads the same bytes through the archive/projection
switch, and a publication newer than the baseline carries its derived views in
the ledger projection only, byte-format-identical by construction. Git history
preserves every earlier version of the committed files.

> **Migration note ([ADR 0013](adr/0013-raw-keyed-claim-ledger.md),
> [ADR 0021](adr/0021-frozen-derived-baseline.md)).** The project inverted its
> canonical-record model: the raw-keyed claim ledger is canonical, and
> `normalised.csv` is a *derived fold* over it, proven byte-identical to the
> committed baseline entry by entry by a standing parity gate. The strangler
> migration completed at the freeze — the schema below remains the committed
> baseline for every pre-freeze entry, and the ledger projection is the
> derivation lane for every entry after it.

## Line accounting: `headerLines` and `ignoredLines`

### Vocabulary: line, row, record

Three strata, three words — deliberately distinguished (RFC 4180 conflates
record and line, which is exactly the ambiguity that once let an export
footer masquerade as data; the W3C CSVW tabular-data model draws the same
physical-vs-logical distinction as "source row" vs "row"):

| term | unit of | definition | empty form |
|---|---|---|---|
| **line** | raw text | terminator-delimited physical line of `raw.csv` | *blank line*: empty/whitespace-only — never a row; auto-enumerated in `ignoredLines` (reason `blank`) |
| **row** | the table | syntactically valid unit: correct column count, parsed from one line | *empty row*: all cells empty (`,,`) — **still a row**, stays in the table |
| **record** | structured data | the canonical unit derived 1:1 from a row (`normalised.csv`, `components.csv`) | *empty record*: all canonical fields empty (today 1:1 with empty rows; conceptually distinct, since a variant mapping a subset of columns could differ) |

Counts name their stratum: `files['normalised.csv'].recordCount` counts
records; `stats.json` carries `emptyRecords`/`nonEmptyRecords`
(`recordCount = emptyRecords + nonEmptyRecords` always). Legacy wart,
documented rather than churned: `files['raw.csv'].recordCount` predates
this vocabulary and is by these definitions a **row** count.

### Validity is syntactic here, semantic downstream

A raw line with the correct column count **is a row of the table** and
becomes a record — including all-empty rows and rows with no callsign,
because that is what the raw data provides (deliberate). Whether a row
represents a valid callsign with sensible attributes is a *semantic*
judgement belonging to the flag machinery (`emptyCallsign`,
`excel-date-shaped`, whitespace/encoding detectors…) and downstream
consumers. There is no mechanical semantic gate in normalisation.

Exactly two things keep a line out of the table:

- **blank lines** (not rows at all) — auto-enumerated with reason `blank`;
- **curated ignores**: syntactically valid lines a *human* has judged to be
  export furniture (copyright footers, generated-by stamps). These are
  hand-written into `meta.json`'s `ignoredLines` and treated as **input** by
  the converter, which honours them only if they byte-match the named raw
  line — stale curation fails the conversion loudly. There is deliberately
  no predicate that can make this call; explicitness plus PR review is the
  guard.

### The count invariant

Every physical line is exactly one of header / row / ignored line, and
records = rows (the conversion is a bijection), so — enforced by
`validate:data` for every normalised entry, exact arithmetic:

```
raw.csv physical lines = headerLines.length + recordCount + ignoredLines.length
```

(a file-terminating newline ends the last line; it does not start a blank
one.) `headerLines` records the verbatim header bytes with line numbers
(`columnNames` records the *parsed* header; this records the *bytes*, so
header drift in a re-fetch is loudly visible) — an array so a future source
with multi-row headers fits without a schema change. Both PDF-transcribed
FOI tables and formatted xlsx sheets are known carriers of the multi-row
case (title lines above the column row; merged-cell workbook titles
flatten to exactly this shape when serialised to CSV — see the 238892
annex, whose sheet meta already notes "first row is a title line, not
headers"). The
validator re-verifies every declared header and ignored line byte-for-byte
against the immutable, hash-pinned `raw.csv`, and requires a reason on
every ignored line.

## Ignored (required-present, not carried) columns

Some raw header variants carry a column that is required present but never
projected into the canonical schema — export padding (`unknown-1..N` in the
2025-11-11 web-archived export's shape-only extract) or a discriminator that
is the same on every row (`Type`). A column is only allowed to map to `null`
in the variant registry (`VARIANTS` in `src/sources/ofcom-amateur/normalise.ts`)
alongside a **verified declaration** of what it actually contains (issue
#577, mirroring the `ignoredLines` byte-verification above):

| verification | asserts | enforcement |
|---|---|---|
| `empty` | blank on every row | fails loudly the moment any row carries a value |
| `constant` | one fixed value on every row | fails loudly the moment the value varies |
| `content-bearing` | genuine per-row data, deliberately not projected | never value-checked, but requires a human-authored note |

This is checked at conversion time, not merely declared: a null-mapped
column with no matching entry in `IGNORED_COLUMN_VERIFICATION` fails the
conversion, as does a column whose actual values contradict its declared
shape. The FOI lane carries the identical mechanism (`ignoredColumns` in
`src/shared/foi-normalise.ts`, rendered per-conversion in
[`foi-schemas.md`](foi-schemas.md)). The motivating case: the 11 November
2025 CSV's five trailing padding columns were assumed uniformly empty: four
are, but the fifth carries a stray Excel-mangled month token on 29 of
159,895 rows — a blind ignore-by-null would have dropped that signal
without a trace.

## Companion artefact: `components.csv` (v5)

One row per normalised row, joined by `callsign`: `parse_status`, the
derived join keys, and per-row data-quality `flags` (vocabulary:
`reference-data/flags.md`). Two columns are **derived join keys**, both
following the same pattern — computed unifiers, not identity claims:

- `placeholder_form` unifies regional renderings by normalising the
  Regional Secondary Locator slot to `#`. It spans every callsign family
  the same way: core (`M7TEE`, `MW7TEE`, … → `M#7TEE`), Intermediate
  (`20DLQ`, `2E0DLQ` → `2#0DLQ`), and visitor/reciprocal, where the RSL
  sits in position 2 before the slash (`M/EI8DJ`, `MW/EI8DJ`, `MM/EI8DJ` →
  `M#/EI8DJ`) — so a search for any rendering resolves to the one canonical
  register row. The slash is preserved throughout: it is the only thing
  distinguishing a reciprocal `M/1CNB` from a core `M1CNB`.
- `cleaned` (v5) unifies publisher artefacts: uppercase, stripped of
  everything outside `A–Z`, `0–9` and `/` — so `2E1HON`,
  `2E1HON{U+00A0}` and `2e1hon` share one key, and longitudinal joins
  survive whitespace/encoding/case damage. **Duplicates are expected and
  deliberate** (`G6 FMU` and `G6FMU` both exist as register rows and share
  `cleaned = G6FMU` — that visible collision *is* the `stripped-collision`
  finding); uniqueness is desirable in principle but cannot be enforced,
  so no consumer may treat `cleaned` as a primary key.

## Companion artefact: `stats.json`

Each normalised entry also carries `archive/{key}/stats.json`:
data-quality statistics computed from the canonical rows — a callsign format
taxonomy (uppercase→`A`, lowercase→`a`, digit→`N`;
whitespace/unprintable/invisible characters — including regular space, since
whitespace in a callsign is unambiguously invalid — appear as printable
`{U+XXXX}` markers so each offending codepoint is immediately visible and
distinct; all other characters preserved verbatim), automated callsign-defect
detectors (statsSchemaVersion 3: Excel-date-shaped values,
encoding-failure characters, whitespace-bearing values, post-normalisation
duplicates, empty and lowercase-bearing callsigns — counts plus capped,
sorted example values), and per-column
distributions (distinct/empty counts, string-length
ranges, date min/max; distinct and ranges consider non-empty values only,
emptiness being its own counter). It lives in the same golden-master lane:
committed as part of the frozen baseline for pre-freeze entries and folded
from the ledger projection for entries after it (ADR 0021), declared in
`meta.files` (bytes + sha256), versioned via `normalised.statsSchemaVersion` in
meta, serialised with lexicographically sorted keys so diffs between
publications stay minimal and are themselves a review signal.

Each entry's committed data-quality report (`reports/{key}.md`), regenerated
wholesale by the report sweep, includes a neighbour-comparison table — up to
three chronological neighbours on *each side* (archive-key order), showing
record-count deltas and callsign patterns gained/lost, so a reviewer can judge
whether a new or retrospectively inserted publication is plausible in both
directions.

## Schema v1

Faithful column mapping plus date normalisation. Values are otherwise
verbatim from raw.

| column | notes |
|---|---|
| `callsign` | the callsign value, verbatim |
| `product` | licence product, verbatim (legitimately and commonly empty — an empty product does not indicate the callsign was never licensed) |
| `status` | e.g. Allocated / Available / Reserved, verbatim |
| `type` | verbatim; empty for variants that carry no Type column |
| `created_date` | ISO-ordered; populated by the 2025 variants only |
| `last_modified_date` | ISO-ordered; populated by the 2023 and 2025 variants |
| `licence_version_last_modified_date` | ISO-ordered; populated by the 2026 variant only |
| `licence_version_original_start_date` | ISO-ordered; populated by the 2026 variant only. **The start of a licence, and not always the day the call sign was issued** (see the note below) |

- **Not here: the issued date in the lists from September 2026.**
  `Licence_Version.Licence_Issued_Date__c` has no column in this shape. It is
  carried as a dated event instead, `licence-version-issued`; why is in the
  addendum of 28 December 2026 to
  [ADR 0021](adr/0021-frozen-derived-baseline.md). The combined database has it
  as a table of its own, `licence_version_issued_dates` (`dataset`, `callsign`,
  `cleaned`, `licence_version_issued_date`), which joins to `register_history`
  on `dataset` and `callsign`. Ofcom has not said what the date is, so do not
  read it as the day a call sign was first issued.
- **`licence_version_original_start_date` semantics**: Ofcom said of one list
  of re-issued call signs, in a letter of 22 December 2017, that the original
  start date is the start date of the licence each was re-issued under. We read
  it here as the start of a licence too, and as a date that is kept when the
  licence is revised; both are our reading, not Ofcom's. An
  earlier version of this note read it as the *call
  sign's* original issuance. That does not hold for every row: some `M7`, `M8`,
  and `M9` call signs carry dates from before their series existed. The evidence
  and what is still unknown are in [H8](hypothesis-register.md). One observation
  behind the earlier reading stands: 25 call signs listed as *available* in a
  2013 FOI disclosure carry an original-start-date in the June 2026 list from
  before that availability (some from the 1990s).
- **Union columns**: the header is identical for every entry; a column the
  entry's raw variant doesn't carry is empty on every row. `headerVariant` in
  meta says which columns are real for that entry — distinguishing
  "empty because absent from the variant" from "empty in the raw data".
- **Dates**: `yyyy-mm-dd`, with ` hh:mm` (or `:ss`) kept where the raw
  supplies time, zero-padded. Raw dates are strictly `dd/mm/yyyy` (day-first
  is empirically proven per column by day>12 values; the converter reports
  per-column verification and fails loudly on anything unparseable, including
  a wholesale month-first flip). Plausibility window: 1900 (pre-dating the
  first UK amateur licences) to the entry's own publication/fetch date.
- **Ordering**: rows sorted by `callsign` in codepoint order, whole-row
  tie-break. Deterministic across platforms by construction.
- **Encoding**: UTF-8, LF line endings, minimal RFC-4180 quoting, trailing
  newline. No BOM (stripped from raw where present).

## Interaction with `intendedCoverage`

`meta.intendedCoverage.complete` describes the RAW record's intended scope
as published — intent, not verified data quality — and flows
through to how the normalised file may be used: a partial entry (scoped FOI
response, truncated publication) normalises fine, but its rows must never be
read as the full population, and cross-entry diffs against it mislead. The
report sweep's coverage dashboard flags such entries.

`intendedCoverage` is never retro-edited — it records what the publisher
claimed. **Verified quality is a separate axis**: `meta.qualityObservations`
carries hand-curated, cited findings about the data's *actual* quality, each
with `observedAt`, a `statement`, its `evidence`, and an optional
`coverageAffecting` flag. A `coverageAffecting` observation means the
publication silently omits records it claims to hold — the first confirmed case is
2025-06-04, which declared complete but filtered out every blank-product row
(~45,000, many live allocations, identified by the automated change-tracking analysis). Consumers must then treat
that publication's absences exactly like a declared-partial's: **not
evidence.** The published `combined.sqlite`'s `history_datasets` table carries
this so the register-history timeline demotes such publications
automatically, and entry pages surface the observation under their heading. A
release on request takes the same field: Ofcom gave the lists of 24 November 2023,
7 December 2023, and 22 July 2024 with the same rows filtered out, and that of
30 April 2024 without most of the Available ones.

The statement is written for whoever keeps the archive. `leavesOut` says the same
to a reader: `what` completes "leaves out ...", and `letter`, where every callsign
left out has one letter in it, lets a callsign's own page say why it is missing.
`everyAllocated: true`, here or in `intendedCoverage`, says that the list can still
be counted for its Allocated callsigns (`LeavesOut` in `src/shared/utils.ts` says
when that is so). Without it, a list with a gap is left out of the
counts of what was allocated in each list, on the page of callsign series.

## Evolving the schema

A new version = a converter change (with tests and fixtures) merged like any
code. No sweep re-derives entries any more (ADR 0021): the change flows
through the ledger projection, which the parity gate checks against the
frozen baseline for every pre-freeze entry, and which supplies every entry
after it directly — there is no separate writeback PR to review. Anticipated
v2: derived callsign-component columns (prefix / region identifier / number /
suffix) and licence-level classification.
