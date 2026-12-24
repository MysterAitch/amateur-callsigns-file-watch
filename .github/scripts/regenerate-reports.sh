#!/usr/bin/env bash
# Regenerates the committed reports under reports/ from the working tree.
#
# One script, because two workflows must produce the same bytes from the same
# tree: `golden-master` in cicd.yaml compares the result with what is
# committed, and data-sweep.yml commits the result for a new publication so
# that comparison passes. Two copies of these commands would be two chances
# for the committed reports and the check on them to disagree.
#
# Needs: `npm ci` done, DUCKDB_BIN set (the setup-duckdb action), RUNNER_TEMP.
# Writes about 13 GB under RUNNER_TEMP at its peak (ensure-disk-headroom.sh).
# Diagnostic settings (PERF, PERF_JSON, SWEEP_TRACE_FILE, FOLD_RUSAGE_DIR) are
# the caller's and pass through untouched.
set -euo pipefail

: "${RUNNER_TEMP:?RUNNER_TEMP must be set - the ledger intermediates are written there}"

# The shared claim-ledger Parquet, built once (issue #403). Without it every
# fold re-materialises the multi-GB ledger, each spilling to DuckDB's .tmp,
# which a runner short of disk truncates, and the read of the spill then
# fails (#987). Proven byte-identical to the on-demand fold by
# report-fold-parquet-equivalence.test.ts.
node src/v2/build-ledger-db.ts "$RUNNER_TEMP/claims.parquet" --parquet-only

# The ledger projection (issue #629): the per-entry derived views the report
# lane reads. A publication newer than the frozen committed baseline has its
# derived views only here (ADR 0021), so a sweep without it would leave that
# publication out of every report.
node src/v2/build-builder-projection.ts "$RUNNER_TEMP/builder-projection"

# Emptied first, so the result is exactly what the sweep writes. Written over
# the committed tree instead, a file the sweep no longer produces - or one
# that was never its own - would survive, and a comparison of the two trees
# would not see it. reports/entries/ is published on the site, so a stray
# file there would be served.
rm -rf reports
mkdir -p reports

CLAIMS_PARQUET="$RUNNER_TEMP/claims.parquet" BUILDER_PROJECTION_DIR="$RUNNER_TEMP/builder-projection" npm run reports:sweep
