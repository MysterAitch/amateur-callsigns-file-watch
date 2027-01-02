# amateur-callsigns-file-watch

A durable archive of UK amateur radio callsign data, in two lanes:

- **Open-data lane** (`archive/{date}/`): mirrors Ofcom's [amateur radio callsign](https://www.ofcom.org.uk/about-ofcom/our-research/opendata) publications to git as they update, so the commit history is a durable record of what got published and when.
- **FOI lane** (`archive/foi/{entry}/`, [ADR 0004](docs/adr/0004-foi-source-lane.md)): a decade of FOI-disclosed material (register snapshots, available lists, issuance events, statistics, and responses that are records rather than datasets), one reviewed entry per request/publication with full provenance, hash-pinned files and — where a dataset exists — deterministic converters into published per-class schemas.

Which files are committed for each dataset is tracked in the generated [`docs/dataset-status.md`](docs/dataset-status.md); whether every derivation still verifies is the [rolling coverage dashboard](https://github.com/MysterAitch/amateur-callsigns-file-watch/issues/360); sources not yet ingested are tracked in [`docs/source-register.md`](docs/source-register.md). The architecture is recorded as decision records — see the [ADR index](docs/adr/README.md).

> **Direction of travel — the canonical-record model has been inverted.** [ADR 0013](docs/adr/0013-raw-keyed-claim-ledger.md) (accepted) makes a **raw-keyed claim ledger** the canonical record, from which the normalised CSVs, query databases, reports and Pages site are all *derived folds*. [ADR 0021](docs/adr/0021-frozen-derived-baseline.md) (accepted) completed the open-data lane's strangler migration: the committed `normalised.csv`/`components.csv`/`stats.json` files freeze as an equivalence baseline for every publication up to the freeze, and the ledger projection is the derivation lane for every publication after it. The FOI lane has since made the same crossing: its text sources' lossless claims were promoted into the ledger by the staged #813 arc (closing #455), the parallel oracle mirrors are deleted, and reconstruction coverage is structural — every registered text source rebuilds from the persisted ledger alone.

The project's logical pieces:

- **Scrape**: fetch Ofcom's opendata index, locate the current amateur CSV link (its filename rotates with a `?v=` cache-buster), download the CSV to a temp path, and content-validate it before promoting into place. Includes a `?v=` fast-path that skips the ~11 MB download when the cache-buster hasn't changed, with periodic re-verification. See [`src/sources/ofcom-amateur/scrape.ts`](src/sources/ofcom-amateur/scrape.ts).
- **Process**: parse the raw CSV, compute the sorted view (for git-diff readability), compute a semantic diff against the previous archive entry, and materialise a new `archive/{ofcom-open-data-date}/` directory with `raw.csv` + `meta.json`. Also refreshes the repo-root `latest-*` pointers. Includes a record-count regression guard that refuses to archive suspiciously-shrunken publications. See [`src/sources/ofcom-amateur/process.ts`](src/sources/ofcom-amateur/process.ts).
- **Scheduled orchestrator**: what a periodic timer runs, through its entry point [`src/scheduled-tick.ts`](src/scheduled-tick.ts), which installs the packages first where the orchestrator cannot load without them. Decides whether to run scrape+process this tick (schedule policy lives in code), commits any new archive entry and pushes it to a `data/*` branch, and sends notifications. Soft-fails all external services. See [`src/scheduled-run.ts`](src/scheduled-run.ts).
- **Data sweep** ([ADR 0009](docs/adr/0009-data-landing-via-branches-and-sweep.md)): a scheduled GitHub Actions workflow that discovers pushed `data/*` branches, opens a pull request for each, and enables auto-merge (merge-commit) when the diff is confined to data paths, which waits until a person approves the CI run GitHub holds on it ([ADR 0002](docs/adr/0002-repo-level-write-controls.md), update of 2026-12-01). Nothing lands on `main` without a PR; the fetch host's deploy key can only push branches. See [`.github/workflows/data-sweep.yml`](.github/workflows/data-sweep.yml).
- **Read-only CI**: every PR must pass `tests` (typecheck + unit tests) and `data-validation` — for the open-data lane: archive-entry completeness, size + sha256 byte integrity against each entry's `meta.json`, CSV parseability, latest-pointer consistency; for the FOI lane: meta shape and vocabularies, referential integrity (converter bindings, derivation references, entry cross-links) and the same full byte integrity (every declared file hash-verified on every run). Also runnable locally via `npm run validate:data`. Both are required status checks on `main`, so the sweep's auto-merge only completes on green, once a person has approved the held run ([ADR 0002](docs/adr/0002-repo-level-write-controls.md), update of 2026-12-01). See [`.github/workflows/cicd.yaml`](.github/workflows/cicd.yaml), [`src/ci/validate-foi.ts`](src/ci/validate-foi.ts), and [ADR 0002](docs/adr/0002-repo-level-write-controls.md) for the repository-level write controls this slots into (and [ADR 0012](docs/adr/0012-supply-chain-posture.md) for the read-only, minimal-dependency posture CI holds to). The verification and Pages deploy now share one pipeline with a layered, content-addressed build cache — see [ADR 0019](docs/adr/0019-layered-build-cache-and-unified-cicd.md).
- **Canonical schema, folded from the ledger**: every consumer reads each publication's derived views (`normalised.csv`, `components.csv`, `stats.json`) — one canonical schema (stable columns, ISO-ordered dates) regardless of Ofcom's per-publication header drift — through a single switch: the committed copies under `archive/{key}/` are a frozen equivalence baseline, and the same bytes fold from the raw-keyed claim ledger at build time (proven byte-identical, entry by entry, by a full-corpus parity gate). A new publication needs no derivation step at all: its authored header binding is detected from its own header row and its derived views exist in the ledger projection the moment it lands. Authored binding registry: [`src/sources/ofcom-amateur/normalise.ts`](src/sources/ofcom-amateur/normalise.ts); projection: [`src/v2/build-builder-projection.ts`](src/v2/build-builder-projection.ts).
- **Report sweep**: a daily workflow regenerates the committed standing reports under [`reports/`](reports/) from the ledger projection. Byte-identical output is a no-op; changes become an always-human-reviewed PR whose cross-report diff is the review artefact (golden-master semantics, ADR 0001). Coverage (per-entry derived-view state) lives on a rolling dashboard issue. Sweep: [`src/ci/report-sweep.ts`](src/ci/report-sweep.ts) (`npm run reports:sweep`).
- **FOI derivation chain**: raw disclosure files → mechanical extraction (`src/shared/xlsx-extract.ts`, a dependency-free workbook reader; PDF tables are transcribed into committed `raw-extract-*.md` files) → deterministic converters (`src/shared/foi-normalise.ts`, authored per-entry bindings in each `meta.json`) → `normalised--*.csv` in the published per-class schemas ([`docs/foi-schemas.md`](docs/foi-schemas.md)). Every arrow is re-derived and byte-compared on every CI run: per-entry golden-master tests plus a whole-lane verification over every FOI entry (`src/ci/foi-verification.ts`, issue #447 - the retired daily sweep converted to a per-PR gate).
- **Presentation** ([ADR 0003](docs/adr/0003-in-repo-presentation-poc.md)): every push to `main` builds a SQLite database from the archive + reference data and deploys a frameworkless site to [GitHub Pages](https://mysteraitch.github.io/amateur-callsigns-file-watch/). The deploy root now serves a redesigned **v1 surface** ([`site/v1/`](site/v1/), [#921](https://github.com/MysterAitch/amateur-callsigns-file-watch/issues/921)), currently pre-launch — the whole site carries `noindex` until the one-constant launch flip ([#462](https://github.com/MysterAitch/amateur-callsigns-file-watch/issues/462), `SITE_INDEXABLE`): a callsign-lookup home, an instant per-callsign evidence page (its bi-temporal event/assertion dial answered from prefix-sharded static JSON, no database on that path), on-this-day and timeline **history journeys**, a callsign-**anatomy** structure reference, a plain-language **glossary**, an honest 404, lists of Ofcom's files and of the reference tables, and a page on using the data. The established **v0 site** ([`site/`](site/)) — callsign lookup with regional-variant resolution, filtered browse, statistics, in-browser Explore/Compare, per-class dataset index pages (clickable class tags), suffix-availability and RSL matrices, per-publication data-quality flags, a fidelity and integrity deep-dive, the standing reports, and a dedicated forbidden-suffix section (an index, one page per forbidden-list disclosure, and one per ever-forbidden suffix with notable-change drill-downs) — is preserved and isolated under [`/v0/`](https://mysteraitch.github.io/amateur-callsigns-file-watch/v0/). Shared page-render helpers keep each surface reading as one product: [`src/ci/site-render.ts`](src/ci/site-render.ts) for v0, the shell and section registries under [`site/v1/`](site/v1/) for v1.

## Repository layout

```
archive/                            <- authoritative record (the archive contract: ADR 0010)
  {ofcom-open-data-date}/              open-data lane: one directory per Ofcom publication
    raw.csv (or raw.xlsx)           <- Ofcom's bytes, untouched
    meta.json                       <- provenance + shape + diff summary
    normalised.csv, components.csv, <- derived (frozen baseline entries only: ADR 0021)
    stats.json
  foi/{entry}/                         FOI lane (ADR 0004): one directory per request/publication
    meta.json                       <- provenance, outcome, hash-pinned file declarations
    correspondence.md               <- the publication/exchange record (always present)
    <data files verbatim>           <- xlsx/csv/pdf as disclosed (where a dataset exists)
    raw-extract-*.{csv,md}          <- mechanical workbook extracts / PDF transcriptions
    normalised--*.csv               <- converter outputs in the published per-class schemas
latest-raw.csv                      <- convenience pointers: newest open-data entry's raw
latest-raw-sorted.csv                  ...raw content, sorted for git-diff readability
latest.json                            ...raw content as JSON (raw order)
latest-raw-sorted.json                 ...raw content as JSON (sorted)
latest-meta.json                       ...the newest entry's meta
reference-data/                     <- hand-curated reference tables (RSLs, prefix formats, ITU series...)
reports/                            <- generated golden-master reports (value catalogue, drill-downs); published at /reports/
site/                               <- v0 GitHub Pages surface (ADR 0003), now served under /v0/: lookup, per-callsign page, statistics, explore, compare, series, datasets (+ per-class pages), forbidden suffixes, fidelity/integrity, reports, glossary, about
  v1/                               <- redesigned root surface (#921, pre-launch/noindex until #462): lookup, per-callsign evidence, history (on-this-day + timeline), anatomy, glossary, raw-data
src/
  scheduled-tick.ts                 <- the systemd timer's command (npm run scheduled): installs packages the run cannot load without, then starts it
  scheduled-run.ts                  <- Pattern-2 orchestrator
  host-status.ts                    <- read-only status command for the fetch host
  shared/                           <- source-agnostic archive, utils, FOI converters + extractor
  sources/{key}/                    <- one directory per data source; ofcom-amateur is the first
  ci/                               <- validation, sweeps, generated-doc builders, SQLite build
  v2/                               <- raw-keyed claim ledger (ADR 0013): claim model, collectors/ registry (one module per source family), JSONL build, query-artefact + report folds
docs/
  adr/                              <- architecture decision records (see adr/README.md for the index)
  dataset-status.md                 <- generated per-dataset overview (freshness-tested)
  foi-schemas.md                    <- generated FOI schema registry (freshness-tested)
  normalised-schema.md              <- open-data normalised schema reference
  source-register.md                <- cross-lane index of known sources and their intake status
  systemd/                          <- unit templates for LXC deployment
```

Consumers can either:

- **Walk `archive/`** as ordinary files — no git required — for the full history.
- **Read `latest-*` at repo root** for just the current dataset.

## Development

Requires Node 26+. A devcontainer ([`.devcontainer/`](.devcontainer/devcontainer.json), `node:26-bookworm`) provides a Linux environment with CI's and the deployment host's Node major (not their exact version) — use it for cross-platform lock-file reconciliation (see below) and CI-equivalent test runs. The Ofcom scrape won't work from cloud-hosted containers (datacenter IP).

```bash
npm ci                              # strict install from lock; use after `git pull`
npm test                            # unit tests (vitest)

# run individual pipeline steps against the live Ofcom site (residential IP required):
npm run pull                        # scrape + download
npm run process                     # transform + archive
```

The network fetch **only works from a residential IP** — Cloudflare blocks datacenter ASNs from the Ofcom opendata page, so GitHub-hosted runners and cloud VMs will get a challenge page instead of the CSV. This is why the scheduled runner is deployed to a homelab LXC (or similar), not to CI.

The scheduled orchestrator can be run manually from any machine (Windows / macOS / Linux) with an empty `.env` — it will do local work and log-skip notifications and git push:

```bash
npm run scheduled                   # one tick; decides whether to actually do anything
```

### Serving the built site locally

`_site/` (the Pages build output — see the CI/CD workflow's `build-site-databases`
and `Assemble the site` steps) is never committed, so there is no way to
browser-load a real page without a local static server. `npm run serve:site`
is a small committed one (`src/tools/serve-site.ts`, node:http + node:fs only —
no new dependency): fixed default port (`4600`, overridable via a `SITE_PORT`
env var or a positional argument), correct MIME types for everything the site
ships — including the `.sqlite.png` costume the range-served SQLite databases
wear so GitHub Pages never gzip-transcodes them (`site/app.js`) — and HTTP
Range support (206 partial content) so sql.js-httpvfs can query a database
without downloading it whole. Directory URLs (`/foo/`) resolve to that
directory's `index.html`.

```bash
npm run serve:site                  # serves _site/ at http://localhost:4600/
SITE_PORT=5000 npm run serve:site   # or: node src/tools/serve-site.ts 5000
```

A fixed default port means a browser's "allow this origin" permission only
needs granting once, rather than for a fresh ephemeral port every run.

### Cross-platform lock-file discipline

`package-lock.json` is checked in and honoured on both Windows and Linux. Modern npm (v7+) stores platform-conditional optional dependencies (e.g. `@emnapi/*` on Linux) with `os`/`cpu` constraints; both platforms' entries can coexist in one lock. To keep it that way:

- **After `git pull`, use `npm ci`**, which installs strictly from the lock and never writes to it. This includes the first install on a new machine: the lock already lists every platform's packages.
- **Use `npm install` only when you intend to modify the lock**: adding a dep or running `npm audit fix`. The change then goes through a pull request. Never on the fetch host, which cannot push to `main` ([ADR 0009](docs/adr/0009-data-landing-via-branches-and-sweep.md)).

Treating `npm ci` as read-only and `npm install` as a modifying operation prevents cross-platform lock drift.

### Node and npm versions

`.nvmrc` pins the exact Node version that CI and the fetch host run, so that what CI tested is what the host runs ([`docs/node-version.md`](docs/node-version.md) is the contract for it). `package.json` (`engines`) names the oldest that works, the devcontainer follows the same major, and a test holds all of them to agree.

**How the version moves.** `.github/workflows/node-pin.yml` runs daily and opens or moves one pull request, assigned to the repository owner, for the newest release of the same major that both nodejs.org and the host's package source (NodeSource) offer. A security release is proposed the day both have it, with a comment naming the owner; an ordinary one waits for Monday, or until it is a week old, unless a pull request has to be opened or rebuilt anyway. An open pull request that already brings the fix is left alone until then. Merging is a person's decision, and it installs nothing: the host's configuration management installs the pinned version when it next runs, and a LOW notification repeats daily until it has. A new major is changed by hand, together with the host's package repository.

- **A red run needs somebody.** An index could not be read; the pull request could not be opened, assigned, or announced; a security release cannot be pinned yet, its pull request was closed, or a week after its release it is still not pinned. Two quiet failures are red as well: NodeSource a fortnight behind nodejs.org, and no release of this major for 150 days, which is how its end of life, or an index that has stopped, would show.
- **A person must approve its CI run before it can merge.** GitHub holds the run on a pull request that a workflow opened, and again each time the workflow pushes to it. Choose **Approve workflows to run** in the merge box, and merge once the run passes. Running `cicd.yaml` by hand on the branch does not count ([ADR 0002](docs/adr/0002-repo-level-write-controls.md), update of 2026-12-01). GitHub marks a run that waits more than 30 days as failed.
- **One nobody has approved shows itself only in part.** It is open and assigned to the owner. A security release also has the comment, and turns the daily run red once it is a week old. An ordinary release turns nothing red, however long it waits.
- **If the schedule stops, nothing says so.** GitHub's wording is that "in a public repository, scheduled workflows are automatically disabled when no repository activity has occurred in 60 days". It does not say what counts as activity, and publications alone could not be relied on to be it: the two before November 2026 were 91 days apart (23 June and 22 September). After a quiet spell, look at the workflow's page on the Actions tab, and bring it back with `gh workflow enable node-pin.yml` and `gh workflow run node-pin.yml`.

No npm version is required anywhere: **use the npm that comes with that Node**, and ignore npm's own notices about a newer major. CI runs every `npm ci` with the npm its Node supplies, so that is the one the lockfile is tested with. On the fetch host npm is part of the `nodejs` package from NodeSource, so a separate `npm install -g npm` would overwrite files that package owns, and the next `apt upgrade` would put them back. To get a newer npm, upgrade Node.

### Line-ending preservation

`.gitattributes` marks `archive/**/raw.*`, `latest-raw.*`, and `amateur-callsigns-raw.csv` as `binary`. This preserves Ofcom's original bytes (CRLF-terminated CSVs) verbatim across platforms — the archive idempotence check depends on `sha256` of the raw file matching between the live download and the checked-out archive. Derived files (sorted CSVs, JSONs, `meta.json`) are deliberately left as text, because Node's writers emit `\n` line endings unconditionally on every OS and text handling gives better git-diff readability.

## Automation

The orchestrator is designed to be invoked frequently by a boring, always-on timer (every 5 minutes by default). A pure decision function `shouldRunNow(state, now)` inside the orchestrator decides whether that particular tick actually touches Ofcom. Current policy: 4× per day at 03:00, 10:00, 14:00, and 18:00 London time, whatever zone the host is in, with a ±15-min window and per-window deduplication. **All schedule policy lives in code: each source's slots and window in `src/shared/fetch-schedule.ts`, the decision in `src/scheduled-run.ts`.** The systemd timer is just "wake me up every 5 minutes; forget everything else."

### Prerequisites

- **A residential connection**. Cloudflare will block a datacenter IP.
- **A Debian 13 (trixie) LXC** (or equivalent always-on host) on the residential side. Recipes below assume Debian on Proxmox.
- **A write-scoped SSH deploy key** on the GitHub repo (see below).
- **Optional but recommended**: an [ntfy.sh](https://ntfy.sh) topic (free, no signup) for update/failure notifications, a [Healthchecks.io](https://healthchecks.io) check (free tier) for a dead-man's-switch alert when the LXC itself goes silent, or self-hosted equivalents ([Uptime Kuma](https://github.com/louislam/uptime-kuma) is the common self-hosted replacement for both).

### 1. Provision the LXC (Proxmox click-ops)

| Setting | Value | Notes |
|---|---|---|
| Template | Debian 13 (trixie) | Node 26 install path assumes this |
| CPU | 1 core | plenty |
| RAM | **2 GB** | 512 MB is not enough — the CSV parse + jsdom peak is ~1 GB |
| Swap | 1 GB | headroom |
| Disk | 4 GB | archive growth is ~130 MB/year |
| Unprivileged | ✓ | default; keep it |
| **Start at boot** | **✓** | NOT the Proxmox default — without it the container (and the dead-man's-switch pings) stays down after a host reboot until started by hand; on an existing container: Options → Start at boot, or `pct set <vmid> --onboot 1` |
| **Nesting** | **✓** | required for Debian 13's systemd 257 to fully honour the service unit's hardening directives |
| Network | static IP | e.g. matching the container ID as the last octet (`/24`, not `/32`) |
| SSH public key | pasted at creation | avoids the "root password SSH is disabled by default" tangent |

### 2. Basic system setup (inside the LXC as root)

Every command from here on is typed as root. Those that begin with `mirror`, defined at the end of this step, run as the service user: that user owns the checkout, and root should not run git, npm, or node there. Run as root, git refuses ("dubious ownership"), npm leaves packages the service user cannot change, and any of the three would run files that user can write to. `--pty` gives the command a terminal of its own. Without it, it shares root's, and on kernels that still allow it can type into root's shell; `sysctl dev.tty.legacy_tiocsti` says whether this one does (0 is the safe answer). `env -i` keeps root's environment from it. Type or paste `mirror` commands one at a time: one that is running takes in any line already waiting behind it.

```bash
apt update && apt upgrade -y
apt install -y curl git ca-certificates gnupg nano

# Timezone - so that the host's log shows the times the fetch slots are given in.
# The slots themselves are on London time whatever this is set to.
timedatectl set-timezone Europe/London

# Node 26 from NodeSource - Debian 13's default repos ship Node 20/22.
# In place of X.Y.Z, the version in .nvmrc on main, read on GitHub.
curl -fsSL https://deb.nodesource.com/setup_26.x | bash -
apt install -y 'nodejs=X.Y.Z-*'
apt-mark hold nodejs
node --version                                # want v26.x.x, as pinned

# Dedicated non-privileged service user with home dir but no interactive login
useradd --system --create-home --home-dir /home/callsign-data-mirror \
        --shell /usr/sbin/nologin callsign-data-mirror

# Where the checkout will be, and the user that owns it
mkdir -p /opt/amateur-callsigns-file-watch
chown callsign-data-mirror:callsign-data-mirror /opt/amateur-callsigns-file-watch

# Runs a command there as that user. Not needed where the host's own configuration
# has installed a `mirror` command; elsewhere, paste it again in each new login.
mirror() { runuser --pty -u callsign-data-mirror -- env -i -C /opt/amateur-callsigns-file-watch \
    HOME=~callsign-data-mirror PATH=/usr/bin:/bin "$@"; }
```

### 3. Deploy key + git config

```bash
# Generate the keypair AS the service user, so ownership is correct from the start
mirror ssh-keygen -t ed25519 -N '' \
    -C "deploy: amateur-radio-data-mirror LXC ($(date +%Y-%m-%d))" \
    -f /home/callsign-data-mirror/.ssh/id_ed25519

# SSH client config: force this specific key for github.com,
# auto-accept github's host key on first connect (no interactive prompt)
cat > /home/callsign-data-mirror/.ssh/config <<'CFG'
Host github.com
  User git
  IdentityFile ~/.ssh/id_ed25519
  IdentitiesOnly yes
  StrictHostKeyChecking accept-new
CFG
chown callsign-data-mirror:callsign-data-mirror /home/callsign-data-mirror/.ssh/config
chmod 600 /home/callsign-data-mirror/.ssh/config

# Default git commit identity (the .env can override at runtime later)
mirror git config --global user.name  "callsign-data-mirror"
mirror git config --global user.email "callsign-data-mirror@amateur-radio-data-mirror"

# Print the public key for pasting to GitHub
cat /home/callsign-data-mirror/.ssh/id_ed25519.pub
```

**Then in the browser**:

1. GitHub → your repo → Settings → Deploy keys → **Add deploy key**
2. Title: something like `amateur-radio-data-mirror LXC`
3. Paste the printed `ssh-ed25519 …` line
4. **Check "Allow write access"** — critical, otherwise push fails silently
5. Add

**Verify from the LXC** (should print `Hi <your-user>/<your-repo>! You've successfully authenticated…`):

```bash
mirror ssh -T git@github.com
```

The first invocation adds github.com to the mirror user's `~/.ssh/known_hosts`; subsequent non-interactive git operations won't prompt.

### 4. Clone the repo

```bash
mirror git clone git@github.com:YOUR-GH-USER/amateur-callsigns-file-watch.git .
mirror npm ci --omit=dev
```

`npm ci` even the first time: the lock already lists every platform's optional packages, and the host has no way to commit a change to it. `--omit=dev` because the mirror runs no development package, and the scheduled run installs the same set when the lock changes. The tests have already passed in CI on the same lock, and the full suite is too heavy for this container.

### 5. Populate `.env`

Two shapes — heredoc, or copy the template and edit:

```bash
# Option A: direct heredoc
mirror bash -c "cat > /opt/amateur-callsigns-file-watch/.env <<'EOF'
NTFY_TOPIC_URL=https://ntfy.sh/YOUR-LONG-RANDOM-HEX
HEALTHCHECKS_PING_URL=https://hc-ping.com/YOUR-UUID
EOF"
chmod 600 /opt/amateur-callsigns-file-watch/.env

# Option B: template + nano
mirror cp .env.example .env
chmod 600 /opt/amateur-callsigns-file-watch/.env
nano /opt/amateur-callsigns-file-watch/.env
```

See `.env.example` in the repo for what each variable does, including the Healthchecks period and grace. Everything is optional at runtime — missing variables produce soft-fail log messages, not crashes.

After setting the ntfy topic, follow that exact topic in the ntfy app and confirm one message arrives unprompted. "ntfy sent" in the log means only that the server answered 2xx; a server accepts posts to a topic nobody follows, so a topic missing from the app looks identical to a working one until an alert is needed.

### 6. Manual smoke test

```bash
mirror env DEBUG=true npm run scheduled
```

This is a real tick: inside a fetch window it contacts Ofcom. Outside one, expected output:

```
[DEBUG] Not running this tick: not within any scheduled window
[DEBUG] healthchecks ping sent               (or "skipped" if not configured)
```

Confirm the ping landed by refreshing the check's page in Healthchecks — should show "received a ping just now".

### 7. Install (and later update) systemd units

Here from an alert? First: [which machine, how to log in, and the status command](#8-check-the-host-and-install-updates).

Use the bundled bootstrap script, which is idempotent — safe to run repeatedly. It only copies units that actually differ, only reloads systemd if something changed, only restarts the timer if a unit file changed, and verifies units via `systemd-analyze verify` before finishing. As root:

Run it with no fetch window open (the status command says): it can restart the timer, and it pulls.

```bash
# First install (script auto-enables timer)
bash /opt/amateur-callsigns-file-watch/docs/setup/update-service.sh

# All subsequent unit-file changes:
bash /opt/amateur-callsigns-file-watch/docs/setup/update-service.sh
```

Root runs it from a checkout the service user can write to. It also pulls, and where that pull itself changes the lockfile it runs `npm install`, with the timer running: let a tick install the packages first ([Install packages](#install-packages)), and run it when there is nothing to install.

The script also drops down to the service user for the initial `git pull`, so root's git state stays clean of the "dubious ownership" warning that would otherwise fire on a user-owned repo.

### 8. Check the host and install updates

Come here from an alert? It leads to the heading for what it reports, below; do these first.

1. **Which machine.** The alert's title ends with its name. The steps here are for that machine.
2. **Log in to it as root**, the way you usually reach it: over SSH from a network it is on, or from the console of the machine that hosts it. If it then says `mirror: command not found`, paste [the `mirror` function](#2-basic-system-setup-inside-the-lxc-as-root).
3. **Run the status command**, and compare what it says with the alert:

   ```bash
   mirror node src/host-status.ts
   ```

   | Alert | Where to look |
   |---|---|
   | Package install needed, Packages installed, or Package install failed | Packages |
   | Wrong Node version | Versions, the line "Node pin" |
   | Update waiting for Node | Versions, the line "Node pin"; then Packages |
   | Mirror run failed (any), still failing, or working again | Last runs: the failures, the latest reason, and the last success |
   | Ofcom mirror systemd failure | Last runs: when a tick last finished |
   | Git pull, rebase, or push failing | Not shown, but for the commit: `mirror git status -sb` |
   | Unexpected local changes | Not shown: `mirror git status` |
   | Service files out of date | Not shown |
   | New Ofcom data, Publication stuck, Publication not live, Ofcom file changed silently, Publication kept | Not shown |

4. **Then follow the heading** the alert led to. Where one says no fetch window may be open, the status command says whether one is, and when the next opens.

Logged in as root, `mirror` runs a command in the checkout as the service user. It is installed by the host's own configuration, root-owned and outside the checkout, and gives the command a terminal of its own and a cleared environment. On a host without it, paste [the function from section 2](#2-basic-system-setup-inside-the-lxc-as-root). Root itself should not run git, npm, or node there. Two more that are safe at any time:

```bash
mirror git status -sb
mirror npm ls --omit=dev
```

`--omit=dev` because development packages are not installed there: without it, `npm ls` reports each of them as missing, and fails.

**The status command** prints the checkout and commit, the fetch windows and the time zone the runner is in, the last tick and runs, Node and npm versions and whether that Node is the pinned one, and whether the installed packages match the lock and belong to the service user. It can be run at any time, including during a tick: it only reads files, so it never contacts Ofcom, notifies anybody, or writes anything, and it works with `node_modules` missing. It refuses to run as root. It states facts only: take commands for root from this page as published rather than from what the host prints or sends, because the service user can change the code that writes it. That user can change the facts it states, too.

#### Install packages

First: [which machine, how to log in, and the status command](#8-check-the-host-and-install-updates).

Dependency updates merged to `main` reach the checkout on the next tick, and that tick installs them itself, outside the fetch windows. Only the packages the mirror uses are installed: development packages are left out, and a difference in them alone installs nothing and sends nothing (the status command counts them). How it goes:

1. npm installs beside the packages in use, with no package's scripts run, in a directory of its own in the checkout (`.install-next`).
2. Only if npm finishes in time, and what it installed matches the lock, are the new packages swapped in. The old ones are set aside as `.install-previous` meanwhile.
3. The mirror's code is loaded with them, as [the load check](docs/node-version.md#the-load-check) does. If it loads, the old packages are removed, and a LOW notification, "Packages installed", names what changed. If anything fails, the old packages are put back, and a HIGH one, "Package install failed", says what failed.
4. The tick ends there either way, and the next one starts on whatever is installed.

The same lock is tried once in six hours, however that went, and a failure for it is alerted again after a day, or at once if the old packages may not be in place. A newer lock is tried at once. Inside a fetch window it waits, and sends nothing, until the window closes.

**When the code cannot start without the new packages.** The code that needs them is already checked out while the install waits for a window to close, or has failed. Then the next tick cannot load, and its entry point (`src/scheduled-tick.ts`, which uses only Node's own modules) installs them before anything else, in the same way and whatever the window. If that works, the tick after runs as usual, and sends "Packages installed". If it does not, or cannot be tried (the reasons below; the same lock tried within the hour), the tick fails: "Ofcom mirror systemd failure" arrives, and the log says why. It tries again within the hour by itself.

It installs nothing, and a notification says why, while:

- **the running Node is not the version in `.nvmrc`.** The notification is "Update waiting for Node", at DEFAULT. Once [Node is installed](#install-node), the run installs the packages, unless one of the others here applies. For the others here, it is "Package install needed", at LOW.
- **`.install-previous` is there**, left by an install by hand, or by one that was stopped part way. The status command says so. It is not the run's to judge which copy works: remove it, or put it back, as below.
- **npm cannot be found** beside the Node that runs the tick.

**By hand**, when an automatic install failed or cannot run. The host's own configuration may provide a root-owned command that does the same; where it does, use that. Otherwise, with no fetch window open (the status command says), one line at a time:

```bash
systemctl stop amateur-callsigns-mirror.timer
systemctl show -p ActiveState --value amateur-callsigns-mirror.service
# ^ repeat until it says inactive or failed: no tick may be running
mirror mv -T node_modules .install-previous && {
    mirror npm ci --omit=dev </dev/null || { mirror rm -rf node_modules; mirror mv -T .install-previous node_modules; }; }
# ^ sets the old packages aside, installs, and puts the old ones back if that fails
mirror node -e "import('./src/scheduled-run.ts').then(() => console.log('loaded'))"
# ^ must say loaded; if not, put the old packages back: the last point below
systemctl start amateur-callsigns-mirror.timer
systemctl is-active amateur-callsigns-mirror.timer    # must say active
mirror node src/host-status.ts
mirror rm -rf .install-previous                       # once the new packages are known to work
```

- **Always start the timer again, even if `npm ci` failed.** Until it is started, nothing is fetched.
- The timer must be stopped, and no tick running, because a tick may be installing too: only one install may use `node_modules` at a time.
- While `.install-previous` is there, the scheduled run installs nothing: the last line is what lets it install the next update.
- This also replaces packages left root-owned by an npm run as root, which the service user cannot change in place. The last line then fails, and as root it is `rm -rf --one-file-system -- /opt/amateur-callsigns-file-watch/.install-previous`.
- "Directory not empty" from the first `mirror` line means `.install-previous` is left from an earlier install, and nothing was changed. Remove it as above, and try again. If there is no `node_modules` to set aside, run `mirror npm ci --omit=dev` alone.
- A `.install-next` left behind is from an automatic install that was stopped part way, and holds nothing in use: the next automatic install removes it, and `mirror rm -rf .install-next` does too.
- **Putting the old packages back.** When the load check does not say loaded, or when the login was lost part way and the status command says `node_modules` is missing or an install did not finish, then as one line:

  ```bash
  mirror test -d .install-previous && { mirror rm -rf node_modules; mirror mv -T .install-previous node_modules; }
  ```

  Then start the timer. (Log in again first if the login was lost.) It does nothing where there is no `.install-previous`, as after an `npm ci` that failed: that line has already put the old packages back. If the load check then still does not say loaded, the old packages do not suit the code that was pulled, which needs the new ones: the install has to succeed. npm's own output says why it failed; once that is put right (often the network or the registry), install again.

#### Install Node

First: [which machine, how to log in, and the status command](#8-check-the-host-and-install-updates).

A LOW notification says when the running Node is older or newer than the version in `.nvmrc`. The host's configuration management installs the pinned version, with the timer stopped, so there is normally nothing to do. Once the host has gone a day without the pinned version, whether or not the pin has moved again since, the next of these daily notifications comes at DEFAULT and says to look. Merged packages are not installed until it has: a second notification, "Update waiting for Node", at DEFAULT, says when any are waiting, and names the first few. Neither alert knows whether the version is a security release: if it is, the pull request that pinned it has a comment saying so. By hand, with no fetch window open, and X.Y.Z being the version in `.nvmrc` on `main`, read on GitHub:

```bash
systemctl stop amateur-callsigns-mirror.timer
systemctl show -p ActiveState --value amateur-callsigns-mirror.service
# ^ repeat until it says inactive or failed: no tick may be running
apt update
apt install --allow-downgrades --allow-change-held-packages 'nodejs=X.Y.Z-*'
# ^ must not report an error: it changes nothing where that version is not offered
apt-mark hold nodejs
mirror node -e "import('./src/scheduled-run.ts').then(() => console.log('loaded'))"
# ^ must say loaded
systemctl start amateur-callsigns-mirror.timer
systemctl is-active amateur-callsigns-mirror.timer    # must say active
mirror node src/host-status.ts
```

If it does not say "loaded", install the version that was there before (`/var/log/apt/history.log` names it) in the same way, and start the timer either way.

#### Local changes in the checkout

First: [which machine, how to log in, and the status command](#8-check-the-host-and-install-updates).

Files differ from what is committed. `mirror git status` lists them, and `mirror git --no-pager diff --stat` which changed. The usual causes are an edit made on the host and a run that stopped part way. Undo nothing new under `archive/`: a new directory there, untracked or staged, is a publication that was never committed, and may be the only copy of it. A file there that was committed and has been changed or deleted is another matter: the next publication would carry that, so find out how it came about before one does.

**Something unfinished in git, or not on `main`.** The runner commits nothing then: a commit would go into somebody's rebase, merge, cherry-pick, revert, or bisection, or onto no branch. An ordinary tick reports it, before a publication depends on it. `mirror git status` says what it is, and how to finish or abandon it. If it is somebody's, it is theirs to do. To abandon it, the one of `mirror git rebase --abort`, `mirror git merge --abort`, `mirror git cherry-pick --abort`, `mirror git revert --abort`, or `mirror git bisect reset` that it names. Abandoning puts back the files a run writes beside the archive; the steps for a publication that was never committed, below, build them again.

To finish it, or to go back to `main`, git first wants those files as committed, since a run wrote over them. Abandoning loses nothing: the archive entry is untracked, and the steps below build them again from it. If git says one of them is unmerged, abandon the operation instead.

```bash
mirror git restore -- amateur-callsigns-raw.csv latest-raw.csv latest-raw-sorted.csv latest.json latest-raw-sorted.json latest-meta.json metadata-download-info.json
mirror git status --short      # the first column says nothing about any of them
```

Then finish it, or `mirror git checkout main`.

Only where the first line says `## main` and abandoning it fails, as it does where git's record of a rebase is left with nothing in it, is the record all that is left: remove it, changing nothing else, with the second line. (`mirror git cherry-pick --quit` does the same for a cherry-pick or revert.)

```bash
mirror git status -sb          # the first line must be ## main...
mirror git rebase --quit
```

**A publication that was never committed.** Find out first why it was not (the alert about the run gave the reason), and put that right: if `mirror git status` says something is unfinished or not on `main`, as above. The steps below remove nothing. Where a run was refused, or something was abandoned since, the files a run writes beside the archive may be of another publication, so they are built again from the entry. With the date being the name of its directory under `archive/` (the newest, if there is more than one: add the others to the same commit), one line at a time:

```bash
systemctl stop amateur-callsigns-mirror.timer
systemctl show -p ActiveState --value amateur-callsigns-mirror.service
# ^ repeat until it says inactive or failed: no tick may be running
mirror cp archive/YYYY-MM-DD/raw.csv amateur-callsigns-raw.csv
mirror node -e "const fs = require('fs'); const m = JSON.parse(fs.readFileSync('archive/YYYY-MM-DD/meta.json', 'utf8')); fs.writeFileSync('metadata-download-info.json', JSON.stringify({ url: m.sourceUrl, linkText: m.linkText, ofcomReportedLastUpdate: m.ofcomReportedUpdate }, null, 2) + '\n')"
mirror npm run process         # must say the content is already archived at archive/YYYY-MM-DD
mirror git add archive/YYYY-MM-DD amateur-callsigns-raw.csv latest-raw.csv latest-raw-sorted.csv latest.json latest-raw-sorted.json latest-meta.json metadata-download-info.json
mirror git status --short      # nothing else may be staged: the first column is for what is
mirror git commit -m "Update amateur callsigns CSV (recovered YYYY-MM-DD)"
mirror git push origin main:refs/heads/data/YYYY-MM-DD
systemctl start amateur-callsigns-mirror.timer
systemctl is-active amateur-callsigns-mirror.timer    # must say active
```

The sweep opens a pull request for it, usually within hours, and [its checks wait for approval](#a-publication-is-not-live). If a step fails, start the timer again all the same.

#### Git is failing

First: [which machine, how to log in, and the status command](#8-check-the-host-and-install-updates).

The status command shows the commit, and `mirror git status -sb` how far it is from GitHub's.

- **Pull.** "Not possible to fast-forward" is expected while a publication waits to be merged and `main` has moved: merge its pull request, and it clears on the next tick. Anything about access or the key: `mirror ssh -T git@github.com` (step 3). Otherwise see whether it comes back tomorrow; it is tried on every tick.
- **Rebase.** If the alert says a publication conflicts, settle its pull request as below. If it says nothing was sent, or `mirror git status` says a rebase is in progress, the steps for one that stopped part way. Otherwise the publication was sent without the latest changes, or another alert says not.
- **Push.** The publication is committed on the host and is not pushed again until the next one. With `mirror git status -sb` saying `## main...` and "ahead", and the date being the name of its directory under `archive/`:

  ```bash
  mirror git push origin main:refs/heads/data/YYYY-MM-DD
  ```

**A branch of that name that holds something else.** Then the push is refused, as it should be. Force nothing, and use another name:

```bash
mirror git status -sb          # must say ## main...origin/main, and ahead
mirror git --no-pager log -1 --stat       # must list archive/YYYY-MM-DD
mirror git push origin main:refs/heads/data/YYYY-MM-DD-recovered
```

**Main does not hold it as committed.** The pull before the push worked, and the archive entry on `main` is then not the one the run committed: GitHub's `main` already held files under that name. Nothing was sent. Compare the two, with the date being the name of the directory:

```bash
mirror git --no-pager log -2 --format=%H%x20%s -- archive/YYYY-MM-DD    # the run's commit, and GitHub's
mirror git --no-pager diff HEAD~1 HEAD --stat -- archive/YYYY-MM-DD
mirror git push origin main:refs/heads/data/YYYY-MM-DD
```

The last line sends `main` as it is, with both. Send it only if what GitHub's `main` held is to stay; otherwise [open an issue](https://github.com/MysterAitch/amateur-callsigns-file-watch/issues) with what differs.

**A rebase that stopped part way.** The publication is committed on the host's `main`, the checkout is somewhere else, and nothing was sent. The runner puts back a rebase of its own that stops, so this is one it could not put back, or somebody else's. If it is somebody's, they finish it first. If git says its index is locked, and no git is running, remove the `index.lock` it names. If `mirror git status` names no rebase, leave out the first `mirror` line, and `mirror git checkout main` instead. One line at a time:

```bash
systemctl stop amateur-callsigns-mirror.timer
systemctl show -p ActiveState --value amateur-callsigns-mirror.service
# ^ repeat until it says inactive or failed: no tick may be running
mirror git rebase --abort
mirror git status -sb          # must say ## main...origin/main, and ahead
mirror git --no-pager log -1 --stat       # must list archive/YYYY-MM-DD
mirror git push origin main:refs/heads/data/YYYY-MM-DD
systemctl start amateur-callsigns-mirror.timer
systemctl is-active amateur-callsigns-mirror.timer    # must say active
```

If a step fails, start the timer again all the same. Putting the rebase back also puts back the files a run writes beside the archive: if `mirror git status` then shows a directory under `archive/` that is not committed, a later run was refused meanwhile, and that publication is sent by the steps for one that was never committed.

**A publication that conflicts.** It is on GitHub as it was committed, or is sent by the steps above. The sweep opens its pull request, usually within hours, and GitHub says that it conflicts. Settle that in an ordinary clone, not on the host: check out the branch, merge `main` into it, keep the newer publication's `latest-*` files, `amateur-callsigns-raw.csv`, and `metadata-download-info.json`, and push. Merge `main` in; do not rebase the branch, because the host can only move on once its own commit is on `main`.

#### A run is failing

First: [which machine, how to log in, and the status command](#8-check-the-host-and-install-updates).

A run checks Ofcom's page, and downloads, checks, archives, commits, and pushes what is new. It is tried on every tick while a window is open, so three failures can come within a quarter of an hour. The alert gives the reason, and the status command the latest one. What the runner did at the time, as root:

```bash
journalctl -u amateur-callsigns-mirror.service --since today
```

- **A challenge page, or a file suspiciously small:** Ofcom's site refused the host, or sent something else. Open its page in a browser from the same network. If that works, wait for the next window.
- **No link found, more than one, or missing columns:** Ofcom changed the page or the file, and the code needs changing to match. [Open an issue](https://github.com/MysterAitch/amateur-callsigns-file-watch/issues).
- **A record count regression:** the file has less than half the records of the one before, and was refused. Compare the two by hand.

A file that holds a character the mirror cannot read, or whose callsign column cannot be determined, is not a failing run, and is not tried again: it is [kept and not processed](#a-publication-was-kept-and-not-processed), and has an alert of its own.

#### A publication was kept and not processed

Ofcom published a file, and the mirror could not determine which of its columns holds the callsigns: none could be, or more than one could. That includes a file whose callsign column has the title it always had, where another column now holds callsigns too (a "previous callsign" column, say, filled for even one record), or where the titled column no longer holds callsigns. Records are sorted, matched, and counted on that column, so the mirror does not guess.

Or the file holds a byte that is not part of any UTF-8 character, and that nobody has looked at and said which character it is. Read anyway, the character would be lost from everything made from the file. The alert says which of these it was.

Nothing was archived and the site is unchanged. **New processing rules are needed for that file**; until the code has them, nothing processes it.

Where the file is, whole and with its sha256 beside it in `refusal.json`:

- **On GitHub**, unless the alert says it could not be sent: a branch named `data/kept-` and the first twelve characters of the file's sha256, holding `kept-publications/<those twelve>/raw.csv`. The sweep opens a draft pull request for it among the [open pull requests](https://github.com/MysterAitch/amateur-callsigns-file-watch/pulls), titled "Do not merge: a publication kept and not processed", which says why it was kept. It does not merge by itself, because it changes a path that is not a publication's. Do not merge it: it is where the file is kept, not a publication.
- **On the host**, in `.kept-publications/` in the checkout, which git ignores.

What to do:

1. First: [which machine, how to log in, and the status command](#8-check-the-host-and-install-updates). The log says what was found, in counts: `journalctl -u amateur-callsigns-mirror.service --since today`, as root.
2. Open the kept `raw.csv` and look at its header and a few rows. `refusal.json` lists the header as published. Either a column was renamed, or a second column now holds callsigns. For a character that could not be read, `refusal.json` gives the byte, its line, and its place in the line instead, and no header.
3. Change the rules to fit it, in an ordinary clone and by pull request: the column titles the mirror knows are in `src/sources/ofcom-amateur/normalise.ts`, how a column is determined is in `src/sources/ofcom-amateur/callsign-column.ts`, and the bytes that have been reviewed are in `src/shared/source-text.ts`.
4. Nothing more is needed on the host. Once the change is merged the host receives it on its next tick, and at its next window downloads the file once more and judges it by the new rules. If they fit, it is archived as any publication is. If they do not, it stays kept and nothing more is said.
5. Close the kept file's pull request and delete its branch once the publication is on `main`. The host's copy can be deleted then too.

The alert repeats once a day until a publication is processed. The mirror does not download the kept file again while its `?v=` number and the rules are unchanged. If Ofcom replaces the kept file under the same number, the weekly re-download finds different bytes and treats them as a new publication: archived if the rules fit it, kept beside the first if they do not. That can take up to a week to be seen; nothing looks sooner.

#### A publication is stuck

A run archived a publication that is not known to be on GitHub. First: [which machine, how to log in, and the status command](#8-check-the-host-and-install-updates). Then by what the alert says:

- **Git stopped part way:** "A rebase that stopped part way", under [Git is failing](#git-is-failing).
- **Main does not hold it as it was committed:** "Main does not hold it as committed", under [Git is failing](#git-is-failing).
- **It could not be sent:** "Push", under [Git is failing](#git-is-failing).
- **It was not committed:** "A publication that was never committed", under [Local changes in the checkout](#local-changes-in-the-checkout).

#### A publication is not live

It was fetched and committed on the host, and is not on `main`. Look at the [open pull requests](https://github.com/MysterAitch/amateur-callsigns-file-watch/pulls) for a `data/` branch. **First look for a run waiting for approval**, and choose **Approve workflows to run**: GitHub documents that it holds the checks of a pull request a workflow opened until somebody does, and has been seen to ([ADR 0002](docs/adr/0002-repo-level-write-controls.md), update of 2026-12-01; not shown for every one). A run that waits more than 30 days is marked as failed, and then has to be run again. Otherwise a check may have failed, or auto-merge may never have been enabled. If there is no pull request, the sweep may not have opened it yet (it is asked to run every 15 minutes, and its twelve runs up to 1 December 2026 were 5 to 13 hours apart), or the publication was never pushed: if there is no `data/` branch with its date either, push it as under [Git is failing](#git-is-failing).

#### Ofcom changed its file silently

The file's contents changed and its `?v=` number did not, so the mirror kept the last good file and refused the new one. It checks again each week and refuses again, until the number changes. Download the file from Ofcom's page, compare it with `latest-raw.csv`, and [open an issue](https://github.com/MysterAitch/amateur-callsigns-file-watch/issues) with what differs: nothing accepts the new file automatically.

`latest-raw.csv` is the right file to compare with because this alert is only ever about a file that was archived. A replacement for a file that was [kept and not processed](#a-publication-was-kept-and-not-processed) is not reported here: it is judged as a new publication.

#### The time zone

The slots are on London time whatever zone the host is in. The status command still warns when that is not Europe/London, for two reasons: `journalctl` shows the host's times, which can differ from the slots' (on a UTC host, by an hour, during summer time only); and where Ofcom's page gives no date for the file, the mirror records the host's own date. To set it: `timedatectl set-timezone Europe/London`.

Watch fires live, as root:

```bash
journalctl -u 'amateur-callsigns-mirror*' -f
```

Every 5 minutes you should see either a "not within any scheduled window" skip (with a healthchecks ping) or, at 03/10/14/18, an actual scrape → process → git ops → notification sequence.

### Notifications

Every alert's title ends "on" and the machine's name. Except for the last row, its text says what happened, what it means now, and what to do by when, and tapping it opens the page linked here, or another of these pages where the text says something went wrong. It gives no commands, because the service user can change what it says. The last row's alert is a systemd unit's own: it has no link, and it names a command to look at the log with. LOW, DEFAULT, and HIGH are ntfy's priorities 2, 3, and 4.

| Title | What it means | What to do | How urgent |
|---|---|---|---|
| New Ofcom data DATE | Ofcom published, and it is on GitHub. The site does not show it yet. | Open [its pull request](https://github.com/MysterAitch/amateur-callsigns-file-watch/pulls) when it appears, and choose "Approve workflows to run"; if the text says it conflicts, [settle that](#git-is-failing) | HIGH: news, and nothing urgent, or within the week if it conflicts. |
| Publication stuck DATE | Ofcom published, and it is not known to be on GitHub. | [Put it right](#a-publication-is-stuck) | HIGH: today. |
| Publication not live, day N | A publication is not on `main` a day or more after it was fetched: its pull request may be waiting for approval, or it was never pushed. | [Find where it stopped](#a-publication-is-not-live) | DEFAULT, then HIGH: within two days, then today. Repeats. |
| Ofcom file changed silently | The file changed and its version number did not; the change was refused. | [Compare the two](#ofcom-changed-its-file-silently) | HIGH: within the week. |
| Publication kept, not processed | Ofcom published a file whose callsign column could not be determined. It is kept whole, and nothing was archived. | [Write rules for it](#a-publication-was-kept-and-not-processed) | HIGH, then DEFAULT: within the week. Repeats daily. |
| Mirror run failed once | One run failed. | Nothing yet; if it goes on, [find out why](#a-run-is-failing) | LOW: it is tried again. |
| Mirror run failed twice | Two runs in a row failed. | Nothing yet; if it goes on, [find out why](#a-run-is-failing) | DEFAULT: it is tried again. |
| Mirror run failed 3 times | Three runs in a row failed. | [Find out why](#a-run-is-failing) | HIGH: today. |
| Mirror run still failing | It has gone on failing. At most daily. | [Find out why](#a-run-is-failing) | HIGH: today. |
| Mirror working again | A run worked after one or more that failed. | Nothing, unless the text says a publication may not have reached GitHub; [what may have been wrong](#a-run-is-failing) | HIGH: news, or today if it says so. |
| Git pull failing | Changes merged on GitHub are not reaching the host. | [Look if it repeats](#git-is-failing) | LOW: tomorrow. |
| Git rebase failing | A publication could not be put on top of the latest `main`. | [Put it right](#git-is-failing) | LOW: today, or as the text says. |
| Git push failing | A publication is saved on the host and is not on GitHub. | [Push it](#git-is-failing) | LOW: today. |
| Package install needed | A package the mirror uses is not the one in `package-lock.json`, or an install is missing or unfinished, and the run did not install it itself: the text says why. | [Install the packages](#install-packages) | LOW: when convenient, or before the next fetch if the text says the mirror may fail. |
| Packages installed | The run installed the packages merged on GitHub itself, and its code loaded with them. | Nothing; [how it installs](#install-packages) | LOW: news. |
| Package install failed | The run's own install of the packages merged on GitHub failed. The packages it had were put back, unless the text says not. | [Find out why, or install by hand](#install-packages) | HIGH: today. |
| Wrong Node version | The running Node is not the version in `.nvmrc`. | Nothing the first day; if it repeats, [install Node](#install-node) | LOW: tomorrow. After a day, DEFAULT: within two days. Repeats daily. |
| Update waiting for Node | Packages merged on GitHub are not installed, because the running Node is not the version in `.nvmrc`. | [Install Node](#install-node), unless the host's configuration management has by then; the run then installs the packages, or says why it cannot | DEFAULT: within two days, or before the next fetch if the text says the mirror may fail. Repeats daily. |
| Service files out of date | The systemd files on the host are not the ones in the repository. | [Reinstall them](#7-install-and-later-update-systemd-units) | LOW: when convenient. |
| Unexpected local changes | Files in the checkout were changed or added by something else. | [Find out where they came from](#local-changes-in-the-checkout) | LOW: when convenient, or today if any is under `archive/`. |
| Ofcom mirror systemd failure | A tick crashed or hung before it could say so itself. Sent by the `OnFailure=` sibling unit. | [Find out why](#a-run-is-failing) | HIGH: today. |

The waits before a publication's reminders are named constants beside `detectHeldPublications` in `src/scheduled-run.ts`. Differences in development packages send nothing: the mirror runs none of them, and the status command counts them.

Drift and git-failure notifications are fingerprinted and rate-limited to at most one per 24h per unique state, and clear automatically when the underlying issue resolves.

Notifications are a *separate* stream from any noisy alerting you already have (e.g. Telegram bots, HA notifications for door sensors). A long random ntfy topic name = effectively a private channel.

Delivery is worth proving once, by effect: a server accepts posts to a topic nobody follows, so "ntfy sent" in the log proves only a 2xx answer. Follow the mirror's exact topic in the app and confirm one message arrives unprompted. The app did not follow the mirror's topic until 2026-12-01, so alerts sent before then were not seen. Do the same for the Healthchecks alert route: each integration on the check has a test button, which shows whether an alert reaches you.

The Healthchecks ping fires on every non-error tick, including scheduled skips (every 5 minutes) — so set the check's period to 1 hour and its grace to 2 hours, and absence of pings for more than that period + grace is a signal that the LXC itself is dead / unreachable, which the local runner cannot notify about because it isn't running.

### Alternative hosts

- **Docker on a compose host (e.g. dockge)** instead of an LXC: replace the systemd timer with an [ofelia](https://github.com/mcuadros/ofelia) sidecar container in the compose file, invoking `npm run scheduled` on the same `*/5` cadence. Everything else is identical.
- **Cross-platform runner**: the runner script itself is host-agnostic — same code works on Linux, macOS, and Windows. Only the "run me every 5 minutes" wrapper changes.

## Settled design questions and open items

Earlier revisions of this README listed several of these as non-goals or open questions; they have since been settled by ADRs and built:

- **Canonical-record model** — accepted and built ([ADR 0013](docs/adr/0013-raw-keyed-claim-ledger.md), [ADR 0021](docs/adr/0021-frozen-derived-baseline.md)): the raw-keyed claim ledger is canonical, with every other artefact (normalised CSV, query databases, reports, pages) a derived fold over it (tracker [#361](https://github.com/MysterAitch/amateur-callsigns-file-watch/issues/361)). The open-data lane's strangler migration completed at the freeze: the snapshot-canonical items below stay committed as an equivalence baseline up to the freeze, and the ledger projection is the derivation lane from there on.
- **Cross-publication normalisation** — built (ADR 0001/ADR 0013): one canonical schema across every open-data publication, folded from the claim ledger (the committed copies stay as the frozen equivalence baseline); the FOI lane's converters do the same per dataset class ([`docs/foi-schemas.md`](docs/foi-schemas.md)).
- **Presentation** — built in-repo (ADR 0003): the SQLite database + lookup site deploy to GitHub Pages on every push to `main`. The reader-facing surface is mid-redesign — the root now serves the pre-launch v1 surface (#921), with the v0 site preserved under `/v0/` (see the Presentation bullet above).
- **Post-fetch processing location** — settled (ADR 0001, and the two-tier split recorded in [ADR 0011](docs/adr/0011-two-tier-architecture.md)): in this repo, via scheduled workflows whose only write path is opening PRs. The LXC remains a minimal downloader.
- **FOI datasets** — built as the second archive lane (ADR 0004), 25+ entries and counting.
- **Canonical callsign forms** — the `cleaned` / `placeholder_form` join keys (ADR 0005) unify publisher artefacts and regional renderings without claiming identity.
- **Publishing the dataset files + per-callsign FOI observations** (#149) — built: the Pages build publishes every archived entry's raw/extract/normalised files at stable URLs with Frictionless descriptors and a sitemap, and the lookup shows a callsign's FOI-witnessed history alongside the register.
- **Standing reports + value catalogue as site pages** (#229/#51) — built: `/reports/` publishes the sweep-regenerated drill-downs and a cross-lane value catalogue (every tracked value with counts, per-source breadth, a per-publication timeline, and a record/callsign/allocated count breakdown), plus a licence-category normalisation (`reference-data/licence-category.csv`). A per-PR golden-master freshness gate (#243) keeps them from drifting.
- **Forbidden-suffix section** (#291) — built: the December 2024 forbidden list is ingested (`archive/foi/ofcom-2024-12--forbidden-suffixes`) alongside the 2016 and 2019 disclosures, `reports/forbidden-suffix-history.md` derives the diff/observation layer, the ever-forbidden union (1,466 suffixes) and each suffix's first-known-forbidden date, and the Pages build publishes a first-class site section: an index, one page per forbidden-list disclosure, one page per union suffix, and the notable-change drill-downs. The row-level `forbidden-suffix` flag now keys off the union, and a new `forbidden-suffix-issued-after-first-known-list` flag keys per-suffix on the first-known-forbidden date.
- **Dataset-class pages** (#178) — built: one static page per dataset class listing every open-data and FOI entry that carries it, with the class chips on entry pages and the dataset index linking through.
- **Accessibility + navigation** — every page carries a skip link and `<main>` landmark, scoped data-table headers, a uniform nav with breadcrumbs on deep pages, and a plain-language glossary + About page.
- **Offline-first / PWA** — built (ADR 0008, #248): a service worker precaches the static shell so the site works offline, plus a user-triggered full-dataset download that caches the SQLite database and answers queries with no network.

Proposed (recorded, awaiting ratification):

- **Reusable UI modules via Web Components** rather than a framework (ADR 0006).
- **Migrating the coverage dashboard to a published site page** with a lightweight workflow alarm (ADR 0007).

Still open:

- **Cross-dataset invariant probes** (overlap/complementarity/depletion/original-start-date, joined on `cleaned`) as a committed report — [#241](https://github.com/MysterAitch/amateur-callsigns-file-watch/issues/241): three of the five probes (depletion, still-absent decomposition, original-start-date) are published at `/reports/cross-dataset-invariants`; the overlap matrix and same-vintage complementarity probes remain (the latter blocked on a matched-vintage register snapshot). The raw-vs-normalised value-gap layer ([#242](https://github.com/MysterAitch/amateur-callsigns-file-watch/issues/242)) is built.
- **Restructuring `archive/` into per-source lanes** (`archive/open-data/{key}/` alongside `archive/foi/{key}/`) — tracked in [#151](https://github.com/MysterAitch/amateur-callsigns-file-watch/issues/151), LXC-coordinated.
- **Further sources** (Business Radio Light, `data.gov.uk` WTR dump) — see [`docs/source-register.md`](docs/source-register.md).

### Backlog

Open work items are tracked as [GitHub Issues](https://github.com/MysterAitch/amateur-callsigns-file-watch/issues) rather than in-repo files. Use the labels `enhancement`, `refactor`, `research`, `docs`, `discussion` to distinguish work types. Data PRs additionally carry a separate, automatically-applied dataset-class label axis — see [CONTRIBUTING.md](CONTRIBUTING.md#dataset-class-labels).

## Design notes

Selected rationale worth knowing before making changes:

- **Archive shape**: `archive/{ofcom-open-data-date}/` holds the raw file (`raw.csv`, or `raw.xlsx` for a workbook), any mechanical extract of it (`raw-extract*.csv`), and `meta.json`. Entries in the frozen baseline also hold derived files (`normalised.csv`, `components.csv`, `stats.json`); later entries do not ([ADR 0021](docs/adr/0021-frozen-derived-baseline.md)). The sorted CSV lives only at `latest-raw-sorted.csv`, not per publication — inside `archive/`, sort variants have no git-diff value (each entry is a fresh directory on commit).
- **Sort key**: the callsign column, determined once at intake and never taken by position, so an upstream column reorder cannot silently change what `latest-raw-sorted.csv` is sorted by. How it is determined, by its values with the title only naming it, is stated on `resolveCallsignColumn` in `src/sources/ofcom-amateur/callsign-column.ts`. A file in which it cannot be determined is [kept and not processed](#a-publication-was-kept-and-not-processed). [ADR 0010](docs/adr/0010-archive-contract.md) says why the derivative exists and why the sort must stay stable; its sentence that such a file "falls back to the first column and warns" describes intake as it was before, and is not what the code does now.
- **Diff summary in `meta.json`** is a *snapshot at write time*. If publications are ever retroactively inserted between existing entries, older `meta.json` files are NOT rewritten. Consumers needing an authoritative up-to-date diff should re-derive from the raw CSVs. What each count means, and how a summary stored before column changes were counted apart is told from a later one, is stated on the `DiffSummary` type in `src/shared/utils.ts`.
- **Sanity gates are load-bearing**: HTML/challenge-page detection (in scrape), header-token check (in scrape), record-count regression check (in process, refuses commits where the current publication has less than 50% of the previous record count), and the archive-key `?v=` verification anomaly path — all exist because Ofcom has historically published truncated / broken datasets and silently mirroring them would be worse than an honest crash.
- **Raw-bytes preservation**: `.gitattributes` marks raw source files as `binary` so their exact bytes survive checkout on any platform. The archive idempotence check hashes the staging CSV against archived `raw.csv` hashes; line-ending normalisation would break that invariant.

## Licence

Code and data carry different terms, so the licensing is split by scope:

| Scope | Licence |
| --- | --- |
| This repository's code and original documentation | [MIT](LICENSE) |
| `archive/` (mirrored publisher data) | Not MIT — each publisher's own terms, recorded per publisher and per entry rather than restated here; see [`archive/LICENSE.md`](archive/LICENSE.md) |

[`reference-data/publishers.json`](reference-data/publishers.json) is the register of verified per-publisher terms; the site says [who owns the data, and how it may be used](https://mysteraitch.github.io/amateur-callsigns-file-watch/using-the-data.html), and a test holds what it says of Ofcom's terms to the register.
