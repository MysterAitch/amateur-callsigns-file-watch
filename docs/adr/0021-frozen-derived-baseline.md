# ADR 0021 — Freeze the committed derived baseline; the ledger projection is the derivation lane

- Status: accepted
- Date: 2026-07-17
- Related: ADR 0001 (post-fetch processing in-repo — the derivation sweep this retires), ADR 0010 (archive contract), ADR 0013 (raw-keyed claim ledger — the inversion this completes a step of), ADR 0019 (deploy assembly hosting the projection build); issues #446 (the retirement this records), #629 (the consumer migration that gated it), #443 (the retirement-readiness tracker), #445/#613 (the precedent: the legacy runtime databases retired once the projection gate held); PRs #674/#676/#677 (projection, consumer repoint, last consumers + the new-publication lane)

## Context

Since ADR 0001, a scheduled sweep derived each open-data publication's
canonical views — `normalised.csv`, `components.csv`, `stats.json` — from its
raw bytes via the authored converter, and committed them beside the raw file.
Every consumer read those committed files; golden-master semantics (byte-
identical re-runs are no-ops) kept them honest.

ADR 0013 inverted the canonical record: the raw-keyed claim ledger is
canonical, and every published table is a fold over it. By #629, a
builder-facing projection folds the SAME three files per entry from the
ledger, proven **byte-identical to the committed files, entry by entry, for
the whole corpus** by a standing parity gate; every deploy-time consumer, the
report lane, the download tiers and the golden-master gate read derived views
through one explicit switch (`src/shared/derived-entries.ts`); and a freshly
fetched publication resolves its authored header binding from its own header
row, so the projection covers it with no curation and no derivation step
(PR #677).

At that point the derivation sweep regenerated files nothing needed
regenerated, and its writeback PR lane was pure ceremony. The question was
never whether to delete the committed files — ADR 0013 deliberately retains
them — but what their standing IS once nothing regenerates them.

## Decision

1. **The derivation lane retires (#446).** The normalise sweep's derivation
   half — converter dispatch, per-entry writeback of the three derived files,
   the `meta.json` normalisation declarations and the `latest-meta.json`
   mirror refresh — is deleted. The scheduled workflow converts to a **report
   sweep** (`reports-sweep.yml`, `src/ci/report-sweep.ts`): it regenerates the
   committed standing reports under `reports/` from the ledger projection and
   writes back `reports/` alone.
2. **The committed derived files freeze as the equivalence baseline.** Every
   pre-freeze publication keeps its committed `normalised.csv`,
   `components.csv` and `stats.json` exactly as derived — pinned entry by
   entry in the parity gate (`FROZEN_BASELINE_KEYS`, in
   `src/shared/derived-entries.ts`, enforced by
   `src/v2/builder-projection-parity.test.ts`), which continues to
   byte-compare the projection against them on every CI run. They are the
   durable proof that two independent derivation paths — the authored
   converter lane that wrote them, and the claim-ledger fold — agree
   byte-for-byte, and the standing regression oracle for the fold's code.
3. **Post-freeze publications are projection-only.** A new entry commits raw
   bytes and curated meta only. Its derived views exist wherever a build folds
   them; nothing derived is committed for it, and `meta.json` never gains a
   `normalised` block. The fetch lane, the data sweep and validation are
   untouched.
4. **What "golden" means per artefact from here on:**
   - *Committed derived per-entry files*: a frozen baseline — never
     regenerated, never extended, protected against deletion and against
     divergence from the projection by the parity gate. Removal (if ever) is
     a separate decision; ADR 0013's retention stands.
   - *Committed reports under `reports/`*: live golden masters, regenerated
     deterministically by the report sweep (projection-fed) and drift-gated
     per-PR by the golden-master job — unchanged semantics, new producer.
   - *FOI committed derivatives* (`normalised--*.csv`, extracts): unchanged —
     still committed, still regenerated in reviewed PRs, still byte-verified
     (the #445/#447 chain owns their future). This clause survived the FOI
     lane's own ledger crossing: #455 (closed 2026-07-18) made the ledger
     canonical for every FOI text source and deleted the oracle mirrors, but
     did not change the committed-derivative policy — 62 `normalised--*.csv`
     files remain committed as of 2026-07-29.
5. **Protection converts, it does not die.** The retired derivation's
   verification value lives on as: the parity gate over the frozen baseline;
   the projection invariant suite and the reconstruction/interpretation
   oracles (which enumerate the archive dynamically, so a new entry is
   covered the moment it lands); the new-publication lane tests (header-row
   binding resolution, loud refusal of unknown and twin shapes); and the
   line accounting proven inside the ledger emit's own parse.

## Consequences

- A new publication reaches every surface — interactive, reports, download
  tiers, status grids — with **zero derivation latency**: no daily sweep PR
  between landing and visibility, and the auto-merge lane never waits on a
  derivation.
- The archive's byte-growth per publication drops to the raw file + meta
  (~19 MB of derived files per entry no longer accrue).
- Consumers must never assume a committed derived file exists for an
  arbitrary entry: reads go through the switch, presence questions through
  `derivedEntryFileExists`/`derivedEntryFileNamesPresent`. The frozen
  baseline makes archive-mode reads complete only for pre-freeze entries —
  the report sweep and golden gate therefore always run projection-fed.
- The committed history of derived files ends at the freeze; the projection
  (rebuildable at any commit) supplies equivalent views thereafter. The
  reviewable diff for a new publication's DERIVED content moves from the
  derivation PR to the report sweep's PR (aggregate views) and the site's
  published surfaces.
- The `normalised.headerVariant` declaration stops accruing; the authored
  binding for post-freeze entries is resolved from the publication's own
  header row and cross-checked against any curated declaration (PR #677) —
  a forced `converter.variant` remains the curation point for twin shapes.

## Addendum (2026-11-24): tests that pin real-corpus figures read the frozen baseline

The first publication to land after the freeze (22 September 2026) showed a
gap this record left open. Many tests pinned figures of "the whole archive" or
"the newest entry", and many read committed derived files in archive mode. A
post-freeze entry moves the first kind and has no files for the second, so the
arrival of ordinary data failed some fifty tests that guard code, not data, and
the publication sat unmerged for two months.

- **Decision.** A test that pins a figure of the real corpus declares that it
  reads the frozen baseline, through the helpers in
  `src/testing/frozen-baseline-archive.ts`. They set an explicit scope
  (`ARCHIVE_SCOPE`, defined and documented in `src/shared/derived-entries.ts`)
  that narrows archive enumeration and the open-data claims to the baseline
  entries. The FOI lane is not narrowed. Pinned figures therefore change only
  when code changes, which is what those tests exist to detect.
- **The scope is for tests only.** Outside a test run the code that reads it
  refuses to proceed, so a stray setting in a shell or a `.env` file stops a
  fetch or a build instead of hiding a publication from it. As a second line,
  `src/ci/cicd-workflow-structure.test.ts` fails if a workflow, setup
  document or package script sets it.
- **Rejected: updating the pinned figures at each publication.** It makes
  every data arrival a code change, which is the coupling decision 3 set out to
  remove, and it trains reviewers to approve figure changes unread.
- **Rejected: fixture corpora in place of the real baseline.** The pinned
  figures are valuable because they are real; the constructed-input tests exist
  alongside and are not narrowed by the scope.
- **What this does not settle.** Byte comparisons of committed reports against
  a fresh fold still fail between a publication landing and the reports being
  regenerated, and the golden-master job is a required check, so a publication
  cannot yet merge unattended. A report comparison that needs a post-freeze
  entry's derived views runs only where a projection is supplied, and no test
  job supplies one; the golden-master job holds those reports instead. Each
  such test says so where it is gated. Both points are tracked on issue #1091.

## Addendum (2026-12-28): a new date column is carried as a dated event, and the frozen shape stays as it is

**Standing: provisional.** This went ahead because nobody objected to it, not
because it was weighed and chosen over the alternatives. It can be reopened
without new evidence.

The lists from September 2026 have a column the frozen shape has no place for,
`Licence_Version.Licence_Issued_Date__c`. Every column of every file is to be
stored and processed. Until now a date could only become a dated event through a
column of the canonical shape, so this one was stored and went no further (#1089).

- **The approach.** The column is declared as an event date of its own kind,
  `licence-version-issued`. It goes to the ledger's dated events, and from there
  to the callsign pages and the event reports, in the steps listed on #1089. `normalised.csv` and its eight columns do not
  change, for old entries or new.
- **It supports no conclusion.** Ofcom has not said what the date is
  (`docs/hypothesis-register.md`, H15). It is not read as a licence starting, nor
  as the day a callsign was issued, and the reports on the order of issue and on
  survival leave it out.
- **Not chosen: a ninth canonical column.** It would add a cell to every row of
  all nine frozen entries, so every one would be derived again, and the proof
  that two separate derivations agree would have to be made again with them. The
  event work above would still be needed.
- **What this costs.** What is built from the canonical shape does not have the
  date: the normalised downloads, the register history, and the statistics. A
  small table of its own is to make it searchable.
- **What would reverse it.** Ofcom saying what the date means, if that makes it a
  fact the canonical shape should have; or a second such column, since a side
  route used twice is a sign the shape is wrong.
