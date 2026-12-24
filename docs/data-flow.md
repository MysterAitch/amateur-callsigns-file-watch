# Data flow and stage-gates

How data enters this repository and what checks stand between a new byte and
`main`. This is the single end-to-end map of the pipeline: for each stage it
names the **trigger**, the **gate** that must pass, the **ADR** that governs it,
and whether a **human is in the loop**.

It describes what the workflows in `.github/workflows/` actually do, which is
not always identical to what the ADRs intend — where the two differ, this page
says so. Contributors adding a dataset should read
[`adding-a-dataset.md`](adding-a-dataset.md) for the how-to; this page is the
why-and-where-it-is-gated companion.

## Two kinds of enforcement

The gates fall into two groups, and the distinction matters when reading this
page:

- **In-repo, code-verifiable.** The workflow YAML and the scripts it runs are in
  this repository and can be audited directly. Everything with a `.github/…`
  citation below is of this kind.
- **GitHub-settings-enforced.** Branch rulesets, required status checks,
  CODEOWNERS review requirements and merge-method restrictions live in the
  repository's GitHub settings, recorded in
  [ADR 0002](adr/0002-repo-level-write-controls.md) but **not present as files in
  this repository**. Statements here about "required checks", "no direct pushes"
  or "merge-commit only" describe that configuration as the ADRs record it; they
  cannot be confirmed from the tree alone. Where a workflow's safety depends on
  such a setting, this page flags it.

## The pipeline end to end

```mermaid
flowchart TD
    subgraph host["Fetch host (LXC, residential IP) — ADR 0011"]
      FETCH["Detect upstream change · download · sanity-gate · commit raw bytes"]
    end
    FETCH -->|"SSH deploy key<br/>push to data/* branch<br/>(cannot touch main)"| BRANCH["data/{key} branch on origin"]

    BRANCH -->|"hourly cron"| SWEEP["data-sweep.yml<br/>one PR per branch"]
    SWEEP -->|"diff is data-only?"| GATE{"Path allowlist"}
    GATE -->|"yes"| REGEN["Regenerate reports/ and<br/>docs/dataset-status.md,<br/>commit them to the branch"]
    REGEN -->|"then open the PR"| AUTOMERGE["Enable auto-merge<br/>(--auto --merge)"]
    GATE -->|"no (touches src/**, .github/**, …)"| REVIEW["Open the PR, nothing executed.<br/>Comment: needs human review<br/>— auto-merge NOT enabled"]

    AUTOMERGE -->|"a person approves the held run;<br/>waits on required checks"| CI["cicd.yaml verify jobs"]
    REVIEW -->|"waits on human + checks"| CI

    CI -->|"green + merge-commit"| MAIN["main"]

    MAIN -->|"cron 06:30 daily"| NORM["reports-sweep.yml<br/>regenerate reports/ from the ledger projection"]
    NORM -->|"any change?"| NORMPR["Open reports/* PR<br/>ALWAYS human-reviewed"]
    NORMPR -->|"a person approves<br/>the held run"| CI
    NORMPR --> MAIN

    MAIN -->|"push to main"| DEPLOY["cicd.yaml deploy job<br/>build + publish Pages site"]

    classDef host fill:#eef3f4,stroke:#c9d7dc;
    classDef gate fill:#fbeee2,stroke:#c98a3f;
    classDef merge fill:#dff5e1,stroke:#3f7d55;
    class FETCH host
    class GATE,SWEEP,NORM,REGEN gate
    class MAIN,AUTOMERGE merge
```

Plain-text equivalent:

```
Ofcom / web-archive
      │  (fetch, sanity-gate, commit raw bytes)
      ▼
Fetch host (LXC)  ──push data/{key}──►  data/* branch on origin
      │                                        │
      │                      hourly cron  ┌────▼──────────────┐
      │                                   │  data-sweep.yml   │  1 PR/branch
      │                                   └────┬──────────────┘
      │                          data-only? ───┴─── no ──► open PR, comment "needs review"
      │                              │ yes
      │                              ▼
      │              regenerate reports/ + dataset status,
      │              commit them to the branch, open the PR
      │                              │
      │                              ▼
      │                       enable auto-merge
      │                              │  (a person approves the held run)
      │                    ┌─────────▼──────────┐
      └───────────────────►│   cicd.yaml verify │  tests · data-validation ·
                           │  (contents: read)  │  golden-master · reconstruction
                           └─────────┬──────────┘
                                     │ green + merge-commit
                                     ▼
                                   main ──push──► cicd.yaml deploy → GitHub Pages
                                     │
                          cron 06:30 │  reports-sweep.yml regenerates reports/
                                     ▼
                        reports/* PR (always human-reviewed) ──► main
```

## Stages

### 1. Fetch and sanity-gate (fetch host)

- **Trigger:** the fetch host's own loop detects an upstream change on Ofcom's
  open-data page.
- **What it does:** downloads, applies the sanity-gate (temp file → validate →
  atomic rename), commits the raw bytes locally, and pushes to a
  `data/{archiveKey}` branch.
- **Gate:** the sanity-gate on the host; the raw bytes are the authoritative
  record and enter the archive on provenance alone, not on processability
  ([ADR 0001](adr/0001-post-fetch-processing-in-repo.md) §5,
  [ADR 0010](adr/0010-archive-contract.md)).
- **Write surface:** an SSH-only, branch-scoped deploy key. It can push git
  objects to `data/*` but cannot call the GitHub API and cannot push to `main`
  ([ADR 0009](adr/0009-data-landing-via-branches-and-sweep.md) §1,
  [ADR 0011](adr/0011-two-tier-architecture.md)).
- **Human in the loop:** no — unattended by design.

Manually-added and web-archive-recovered datasets travel the same path: a
maintainer commits the entry and pushes it to a `data/*` branch (or lands it via
a reviewed `ingest/*` branch for bundles that also carry converter code — see
below).

### 2. Data sweep — regenerate, open a PR, and gate auto-merge (`data-sweep.yml`)

- **Trigger:** an hourly cron, plus `workflow_dispatch`. The exact minute, and
  why GitHub may run it less often than asked, are in the `on:` block of
  `.github/workflows/data-sweep.yml`. Schedule-triggered, never
  push-triggered, so it only ever runs reviewed code from `main` and branch
  content can influence *what* merges but never *what executes* (the
  workflow's header comment).
- **Permissions:** none at the workflow level; each of its four jobs declares
  its own. `plan` and `regenerate` are read-only. `guard` may edit pull
  requests and nothing else. Only `sweep` can write to the repository:
  `contents: write`, `pull-requests: write`, `issues: write` (the last solely
  for the landings digest below). The header comment says what each job may
  do, and `data-sweep-workflow-structure.test.ts` holds the split.
- **What it does:** discovers `data/*` branches; deletes any that are already
  fully merged or empty; classifies each remaining branch's diff against an
  **allowlist** (`.github/scripts/data-sweep-allowlist.sh`, the one place it
  is written: what the fetch host stages, plus `reports/` and
  `docs/dataset-status.md`, each as a plain file); and opens one merge-commit
  PR per branch.
- **Regeneration (data waits for reports,
  [ADR 0021](adr/0021-frozen-derived-baseline.md), amendment of 2026-12-24):**
  a publication makes the committed reports and the dataset status file stale,
  and required checks compare both with a fresh regeneration. For a data-only
  branch with no pull request yet, the sweep regenerates both from `main`'s
  code over `main`'s tree with the publication merged in, and commits them to
  the branch — one commit for `reports/`, one for the status file — **before**
  opening the pull request. It opens a data-only pull request only at a commit
  it has confirmed holds those files; when the regeneration fails, or `main`
  changed the same files after the branch left it, no pull request is opened
  and the run fails. A branch that is not data-only has nothing executed for
  it.
- **Gate — the allowlist decides the path, on every sweep:**
  - **Data-only diff:** enables auto-merge with `gh pr merge --auto --merge
    --delete-branch`, pinned to the commit that was judged, which waits for
    required checks, and so for a person to approve the held run that gives
    them ([ADR 0002](adr/0002-repo-level-write-controls.md), update of
    2026-12-01). If enabling auto-merge fails for any reason — the branch
    having moved since it was judged included — the sweep fails **closed**
    (#648): it comments that the PR is parked for attention and fails the job
    rather than merging past a possibly-still-pending check — there is no
    direct-merge fallback.
  - **Diff touches anything that is not data:** posts a comment that auto-merge
    is **not** enabled and the PR needs human review.
  - **An open PR whose branch stops being data-only after auto-merge was
    enabled:** auto-merge is withdrawn, the PR is commented on, and the run
    fails. This is the `guard` job, which depends on no other job so that a
    failure elsewhere in a sweep cannot stop it. It happens at the next sweep,
    so a push that merges between two sweeps is not caught by it.
  - **An open PR whose reports `main` has since overtaken:** the sweep does not
    regenerate for a branch that already has a pull request. It says so once
    on the pull request, with the way out (close it; the next sweep
    regenerates and opens a new one).
- **Landing visibility (Option A, #583/#588):** the moment auto-merge is
  successfully enabled on a data-only PR (which may complete the merge
  immediately, if checks are already green, or leave it pending), the sweep
  adds two purely additive signals — neither can affect whether or what merges:
  - assigns the PR (`gh pr edit --add-assignee`, resolved from the
    repository's own owner field rather than a hardcoded login), so it
    surfaces for a look whether or not it has finished merging yet;
  - appends one line to a rolling "Data landings (rolling digest)" issue
    (searched by title, created once if absent, then a comment per landing —
    never an overwrite), reusing the search-title / create-if-missing upsert
    the scheduled report sweep (stage 6 below) already uses for its
    coverage dashboard (`reports-sweep.yml`).
- **Governing ADR:** [ADR 0009](adr/0009-data-landing-via-branches-and-sweep.md)
  (the landing flow), [ADR 0001](adr/0001-post-fetch-processing-in-repo.md)
  (schedule-not-push, PR-only writeback),
  [ADR 0021](adr/0021-frozen-derived-baseline.md) (amendment of 2026-12-24:
  data waits for reports).
- **Human in the loop:** **yes, once per publication.** No human reviews a
  data-only publication before it merges, but a person must approve the CI
  run GitHub holds on the PR
  ([ADR 0002](adr/0002-repo-level-write-controls.md), update of 2026-12-01);
  nothing merges until that is pressed, and the PR's own text says so. It
  then lands on green checks alone; it is no longer silent: the PR
  is assigned and logged on the rolling digest as soon as auto-merge is
  enabled, so the notification exists independently of exactly when the merge
  itself completes. **Yes** (before merge) for any diff that strays outside
  the allowlist, and **yes** (via the failed job) for a data-only PR whose
  auto-merge could not be enabled — it is parked, not merged, and the job
  failure is the notification.

> **The required checks are `tests`, `data-validation`, `golden-master` and
> `workflow-audit`** (ADR 0002, the last two added 2026-07-17). A red run of any
> holds a PR open; `golden-master` gates report-generation drift (the #588 part 2
> close-out) and `workflow-audit` gates the workflow files themselves — see
> [ADR 0002](adr/0002-repo-level-write-controls.md) for the exact ruleset.

> **Depends on GitHub settings.** Auto-merge only *waits* for a gate if required
> status checks are configured on `main` — that GitHub-side configuration is
> what makes the wait real, not this workflow. [ADR 0009](adr/0009-data-landing-via-branches-and-sweep.md)
> §5 states the `tests` and `data-validation` checks are required and that this
> is what makes the gate real — that requirement lives in the ruleset
> ([ADR 0002](adr/0002-repo-level-write-controls.md)), not in this repository.
> If enabling auto-merge ever fails regardless of that configuration (a
> transient API error, or auto-merge disabled on the repository), the sweep no
> longer merges around it: parking the PR with a comment and failing the job is
> the whole response (#648) — a stalled data PR is strictly better than
> unverified bytes on `main`. Merge-commit-only (no squash/rebase) is likewise a
> ruleset guarantee
> ([ADR 0009](adr/0009-data-landing-via-branches-and-sweep.md) §4); it keeps the
> fetch host's local `main` a strict ancestor of `origin/main` so its next
> `git pull --ff-only` converges.

**Maintainer bulk ingestion is out of scope for this sweep.** Batches that bundle
converter code plus regenerated golden masters can never be "data-only", so they
use the `ingest/*` branch prefix, which the sweep deliberately ignores; they land
via their own reviewed consolidation PRs (the scope note at the top of
`data-sweep.yml`).

### 3. Verify pipeline (`cicd.yaml`)

- **Trigger:** every `pull_request`, every `push` to `main`, and
  `workflow_dispatch` (`.github/workflows/cicd.yaml:23-27`).
- **Write posture:** the workflow's default permission is `contents: read`
  (`cicd.yaml:29-30`). Only the `deploy` job elevates, and only to `pages: write`
  + `id-token: write` — **no job in this workflow can write
  repository contents.** This preserves the read-only-CI posture of
  [ADR 0012](adr/0012-supply-chain-posture.md) at the job level rather than by
  keeping verify in a separate file ([ADR 0019](adr/0019-layered-build-cache-and-unified-cicd.md) §3).
- **Verify gates:**
  - **`tests`** — the single aggregate required check
    (`cicd.yaml:438-451`). The suite is fanned out across `typecheck`,
    `build-claims`, the heavy/fold/shard/fast matrices, the cached
    `build-sqlite-tiers` and `build-ledger` jobs, and `coverage`; `tests` passes
    only if every one of them did. The **reconstruction oracle**
    (`src/ci/reconstruction-oracle.test.ts`) is one of these tests — sharded four
    ways under `heavy-shard` — so round-trip fidelity gates through `tests`
    ([ADR 0016](adr/0016-file-level-claims-and-reconstruction-oracle.md); see
    [`adding-a-dataset.md`](adding-a-dataset.md) §4).
  - **`data-validation`** — a required check (`cicd.yaml:479-503`): structural and
    byte-integrity validation over every archive entry, with deep CSV parsing on
    the entries a PR touches (or the newest entry on a push to `main`). Governs
    the line-accounting invariant in
    [`normalised-schema.md`](normalised-schema.md).
  - **`golden-master`** — the drift gate (`cicd.yaml:540-608`): re-runs the report
    generators against the committed `archive/` + `reference-data/` and fails if
    the working tree then differs from what is committed under `reports/`, so a
    stale committed golden master is caught on the PR that introduced it
    ([ADR 0001](adr/0001-post-fetch-processing-in-repo.md) re-run semantics).
    **A required check** (#588 part 2, since 2026-07-17): it is a single,
    non-matrixed job reporting one stable context — the exact string
    `golden-master` — added to the ruleset's required-status-checks set
    alongside `tests`, `data-validation` and `workflow-audit`
    ([ADR 0002](adr/0002-repo-level-write-controls.md)); a red `golden-master`
    run now holds the PR open on its own.
  - **`workflow-audit`** — `actionlint` + `zizmor` over the workflow YAML
    (`cicd.yaml:459-477`). A required status check since 2026-07-17 (ADR 0002):
    the workflows are the security-critical orchestration, so a red audit holds
    the PR open. Fires only when workflow files change.
- **Governing ADR:** [ADR 0019](adr/0019-layered-build-cache-and-unified-cicd.md)
  (unified pipeline, job-level permissions, content-addressed caches),
  [ADR 0012](adr/0012-supply-chain-posture.md) (read-only CI, pinned action
  SHAs).
- **Human in the loop:** no human runs the checks, but a person approves the run of a
  PR a workflow opened ([ADR 0002](adr/0002-repo-level-write-controls.md), update of
  2026-12-01); a human is required to merge
  only when the data sweep withheld auto-merge (stage 2) or for any code-path PR.

### 4. Merge to `main`

- **Trigger:** required checks green (and human review where required).
- **Gate:** the `main` branch ruleset — no direct pushes, no force pushes,
  merge-commit only, required checks — enforced in GitHub settings
  ([ADR 0002](adr/0002-repo-level-write-controls.md),
  [ADR 0009](adr/0009-data-landing-via-branches-and-sweep.md)). Landing past a red
  check is possible only as a deliberate, logged admin bypass.
- **Human in the loop:** depends on the PR class (see stage 2).

### 5. Deploy the site (`cicd.yaml` `deploy`)

- **Trigger:** the `push`-to-`main` run of `cicd.yaml`; the `deploy`,
  `build-site-databases` upload, and post-deploy jobs are gated
  `if: github.ref == 'refs/heads/main'` (`cicd.yaml:763-767`).
- **What it does:** builds the published databases fresh from committed data
  (never committed — SQLite is not byte-deterministic). The interactive surfaces
  (lookup, compare, entry browser, Explore) read **ledger-derived projection
  databases** (`ledger-lookup.sqlite.png` / `ledger-history.sqlite.png`) folded
  from the raw-keyed claim ledger (ADR 0013, `cicd.yaml:670-676`). The legacy
  runtime pair is retired from the deploy (#445): `buildSqlite` no longer exists,
  and `build-sqlite.ts` (`cicd.yaml:650-657`) now builds only the download
  tiers — `combined.sqlite.png` is built solely as the gzipped download twin's
  intermediate and removed before it reaches the deploy artefact; the download
  tiers' own future (keep as-is, rebuild from the projection, or retire) is
  tracked on #630. The deploy also emits the
  prefix-sharded per-callsign static JSON that answers the instant per-callsign
  lookup with no database at all (ADR 0020, `cicd.yaml:737-742`). It then
  assembles the static site — stamping, as its final step, the service worker's
  precache manifest into `sw.js` (`cicd.yaml:754-762`), the same build-time
  marker-stamping mechanism `build-nav.ts` uses for the nav strip, run last so
  its content hash covers every other stamped asset — uploads and deploys the
  Pages artefact, and runs post-deploy `smoke`, `console-check` and
  `functionality-check` against the live deployment (`cicd.yaml:596-866`).
- **Governing ADR:** [ADR 0003](adr/0003-in-repo-presentation-poc.md),
  [ADR 0013](adr/0013-raw-keyed-claim-ledger.md),
  [ADR 0019](adr/0019-layered-build-cache-and-unified-cicd.md),
  [ADR 0020](adr/0020-sharded-static-json-serving.md).
- **Human in the loop:** no.

### 6. Scheduled report sweep (`reports-sweep.yml`)

- **Trigger:** cron daily at 06:30 UTC, plus `workflow_dispatch`
  (`.github/workflows/reports-sweep.yml`).
- **Permissions:** `contents: write`, `pull-requests: write`, `issues: write`,
  and `actions: write` — the last solely to `workflow_dispatch` `cicd.yaml` onto
  the reports branch. That run does not satisfy the required checks: a person must
  approve the PR's own held run before it can merge
  ([ADR 0002](adr/0002-repo-level-write-controls.md), update of 2026-12-01).
- **What it does:** builds the shared claim-ledger Parquet and the builder-facing
  ledger projection, regenerates every committed standing report under
  `reports/` from them (so a publication newer than the frozen committed
  derivatives contributes the moment it lands — issue #446 retired the
  derivation half this workflow once carried), and — if any report changed —
  opens a `reports/{run-id}` PR whose cross-report diff is the review
  artefact. It maintains a rolling "Normalisation coverage" dashboard issue
  and turns the run red if any entry failed to report. Checkout uses
  `persist-credentials: false`; the write token is injected only at the push
  step, so third-party fold code never runs with a write-capable token in
  `.git/config`. The workflow's writeback scope is `reports/` alone — the
  committed archive derivatives are a frozen equivalence baseline this lane
  never touches (pinned by `reports-sweep-workflow-structure.test.ts`). The
  FOI lane has no scheduled step (issue #447): its whole-lane derivation
  verification runs as a CI test on every pull request and push
  (`src/ci/foi-verification.test.ts`) — a tighter cadence than a daily cron
  for committed bytes that can only change via a merge.
- **Gate:** the resulting PR is **always human-reviewed, never auto-merged**.
  Byte-identical regeneration is a no-op and opens no PR.
- **Governing ADR:** [ADR 0001](adr/0001-post-fetch-processing-in-repo.md)
  (golden-master re-run semantics), [ADR 0013](adr/0013-raw-keyed-claim-ledger.md)
  (ledger-canonical; frozen committed baseline), with the FOI lane
  verify-only per [ADR 0004](adr/0004-foi-source-lane.md).
- **Human in the loop:** **yes, always.**

### Adjacent: dataset-class PR labels (`pr-dataset-labels.yml`)

Not part of the landing gate, but it runs alongside the sweep: a cron job
(`:17` and `:47` past each hour) that reconciles derived dataset-class labels on
open data PRs by reading each PR's changed `meta.json` through the GitHub
*contents* API as pure JSON — never a branch checkout or execution. Its writes
are label edits only; it holds `contents: read` and cannot touch `main`
(`.github/workflows/pr-dataset-labels.yml`). Same schedule-not-push security
shape as the data sweep ([ADR 0001](adr/0001-post-fetch-processing-in-repo.md) /
[ADR 0002](adr/0002-repo-level-write-controls.md)).

### Adjacent: Node pin check (`node-pin.yml`)

Not part of the data flow: a daily cron job that opens or moves one pull request
changing `.nvmrc`, always human-reviewed, red when somebody must act. A person must
approve its held CI run before it can merge. The contract is
[`node-version.md`](node-version.md).

## Stage-gate summary

| Stage | Workflow / actor | Trigger | Gate / check | Governing ADR | Human? |
|---|---|---|---|---|---|
| Fetch + sanity-gate | Fetch host (LXC) | Upstream change | Sanity-gate; provenance-only acceptance | 0001, 0010, 0011 | No |
| Regenerate + open PR + gate auto-merge | `data-sweep.yml` | cron hourly | Data-path allowlist, judged on every sweep; reports and dataset status regenerated onto the branch before the PR opens; fails closed if they cannot be, or if auto-merge can't be enabled; PR assigned + logged on the rolling digest once auto-merge is enabled | 0009, 0001, 0021 | Only to approve the held run (ADR 0002) before merge (data-only, clean; notified once auto-merge is on) / Yes (else, or parked on failure) |
| Verify | `cicd.yaml` | Every PR + push to main | `tests`, `data-validation`, `golden-master`, `workflow-audit` (all required, ADR 0002), plus reconstruction | 0019, 0012 | To approve the run of a PR a workflow opened (ADR 0002) |
| Merge | GitHub ruleset | Checks green | No direct/force push, merge-commit only, required checks | 0002, 0009 | Depends on PR class |
| Deploy | `cicd.yaml` `deploy` | Push to main | Post-deploy smoke / console / functionality | 0003, 0013, 0019, 0020 | No |
| Report sweep | `reports-sweep.yml` | cron daily 06:30 | Always-human-reviewed PR; run reddens on failure | 0001, 0004, 0013 | Yes, always |

## Write surfaces at a glance

Only three automated credentials can affect the repository, and none can write
`main` directly ([ADR 0012](adr/0012-supply-chain-posture.md) §3):

1. The fetch host's SSH deploy key — pushes `data/*` branches only.
2. `data-sweep.yml` / `reports-sweep.yml` / `pr-dataset-labels.yml` / `node-pin.yml` per-run tokens —
   open PRs and (for the data sweep) merge PRs whose diff the allowlist confirms
   is data-only; land on `main` only through the reviewed, ruleset-gated PR.
   The data sweep's token also commits regenerated reports and the dataset
   status file to `data/*` branches, from a job that runs git and `gh` only.
3. The `deploy` job token — `pages: write` + `id-token: write` only; publishes
   the site, cannot write repository contents.

## See also

- [`adding-a-dataset.md`](adding-a-dataset.md) — the contributor how-to for a new
  entry, with the local verify commands.
- [`normalised-schema.md`](normalised-schema.md) — the open-data lane's derived
  schema, data strata and line-accounting invariant.
- [`source-register.md`](source-register.md) — every known source and its intake
  status.
- [ADR index](adr/README.md) — the full set of architecture decisions.
