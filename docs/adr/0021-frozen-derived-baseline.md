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
  *(The first point is decided by the amendment below.)*

## Amendment (2026-12-24): data waits for reports

The publication of 24 December 2026 was the first to arrive with the addendum
above in place. Its pull request (#1196) failed `golden-master`, eleven heavy
test jobs and one shard of the fast tests, none of them because the data was
wrong: the committed reports under `reports/` no longer matched a fresh
regeneration, and `docs/dataset-status.md` listed one entry too few. A person
committed the regenerated reports from the failed run's artefact, regenerated
the status file, and the pull request merged. Those two outputs were the whole
of what was needed that day.

This record's consequences said "the auto-merge lane never waits on a
derivation". With `golden-master` a required check that was never true of the
reports, and issue #1091 asked which of the two should give way.

- **Decision: data waits for reports.** The data sweep regenerates `reports/`
  and `docs/dataset-status.md` for a publication and commits them to its
  `data/*` branch, one commit per output, **before** it opens the pull request.
  The sentence quoted above is withdrawn for those two outputs. Decision 3 is
  otherwise unchanged: nothing derived per entry is committed, and the fetch
  lane and validation are untouched. The data sweep is no longer untouched.
- **Where it runs.** In the sweep, on GitHub's runners, from `main`'s code and
  the repository's pinned toolchain, over `main`'s tree with the publication
  merged in - the tree the pull request's checks will see. The regeneration is
  one script (`.github/scripts/regenerate-reports.sh`) that the `golden-master`
  job runs too, so the bytes committed and the bytes they are compared with
  have one producer.
- **Why before the pull request and not after.** GitHub holds the checks of a
  pull request that a workflow's own token opens until a person approves them
  ([ADR 0002](0002-repo-level-write-controls.md), update of 2026-12-01). A
  branch that this token pushed and then opened has been measured: #1138's
  held run was approved once and covered the pushed commit. What a later push
  by the same token to an already-open pull request gets - another held run,
  or none - has not been measured here, and the design does not depend on it.
- **What keeps the generated paths honest.** The sweep's allowlist now admits
  `reports/` and `docs/dataset-status.md`, so a branch carrying them can still
  auto-merge. Neither is trusted for who committed it, since a commit's author
  is whatever its pusher says. Each is held by a required check that
  regenerates from the merged tree and compares bytes: `golden-master` for the
  whole `reports/` tree, and `dataset-status.test.ts`, inside `tests`, for the
  status file. `golden-master` was tightened in the same change so that the
  comparison sees a stray file and an uncommitted one: it regenerates into an
  emptied directory and compares with `git status`. The allowlist admits a
  path only as a plain file: a symbolic link on a path the sweep or a
  generator reads or writes would send that read or write wherever it points.
- **Rejected: reports follow data.** The comparison would have to tolerate
  "behind by exactly the publications not yet processed", which makes a
  required check pass on a known-stale tree and leaves `main` red or excused
  until a second pull request lands. That second pull request is opened by a
  workflow token too, so it costs a second approval, and until it merges the
  published reports omit the newest publication.
- **Rejected: regenerating on the fetch host.** The reports must come from
  `main`'s code on the pinned toolchain. The host's Node version is its own
  configuration, the regeneration writes about 13 GB at its peak, and
  [ADR 0001](0001-post-fetch-processing-in-repo.md) already declined processing
  on the host: a fault in a generator must never endanger the fetch loop.
- **Rejected: a stored personal or app token**, which GitHub offers as the way
  to avoid the approval. It would be a standing credential that can reach
  `main` where today there is none; ADR 0002 declined it for the same reason.
  One approval per publication is accepted instead, and the pull request's own
  text now says what to press.
- **Rejected: opening the pull request first and pushing the generated files
  to it.** It rests on the unmeasured behaviour above, and at best costs a
  second approval.
- **Rejected: pushing a merge of `main` into the data branch**, which is what
  was done by hand on the day. A merge carries whatever `main` changed since
  the branch left it, workflow files included, and the per-publication commit
  the fetch host made stops being the branch's only data commit. The sweep
  commits the generated paths alone, on top of the fetch host's commit.
- **Rejected: recognising the sweep's commits by author**, for the reason given
  above. A branch is judged by the paths it changes, and its generated files
  by comparing them with a regeneration.

**What this does not settle.**

- One approval per publication remains. "Lands without anyone touching it" is
  not reached, and is not reachable with the workflow's own token.
- An open pull request is not regenerated for again. When `main` changes what
  the reports are made from, the sweep says so once on the pull request; the
  way out is to close it and let the next sweep regenerate and reopen.
- The generated files are committed on the publication's own commit, not on
  `main`. Where `main` changed the same files after the branch left it - a
  report sweep merged, an earlier publication landed - merging the branch
  would not give the regenerated bytes, and the sweep holds the branch for a
  person instead of pushing.
- The allowlist is judged on every sweep, for an open pull request too, and
  auto-merge is withdrawn when a branch stops passing it. Auto-merge is
  enabled only on the commit that was judged. A push that lands after that
  and merges between two sweeps is still not judged: the required checks are
  then the only thing between it and `main`.
- None of this has run against GitHub. The sweep's steps are executed in tests
  against real git repositories with a stand-in for the generators and for
  `gh`; whether the token may update an existing `data/*` branch, and the
  whole path with a real publication, wait for the first one.
