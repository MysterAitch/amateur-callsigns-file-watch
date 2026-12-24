#!/usr/bin/env bash
# The path allowlist of the data sweep (ADR 0009, decision 3): the one place
# that says which paths a data publication may change. Every judgement the
# sweep makes of a data/* branch - whether to regenerate for it, whether to
# enable auto-merge on it, whether to leave auto-merge on - asks this script,
# so the answer cannot differ between them.
#
# Reads paths on standard input, one per line. Exits 0 when every path is
# allowed. Otherwise exits 1 and names each path that is not, on standard
# error.
#
# Two kinds of path are allowed, and each is safe for its own reason:
#
#   What the fetch host stages (gitCommitAndPush in src/scheduled-run.ts): the
#   archive tree, the latest-* pointer set, the root raw copy, and the
#   download sidecar. They are data, held by the `data-validation` check.
#
#   What the sweep regenerates from them: reports/ and
#   docs/dataset-status.md. Neither is trusted for who wrote it - a commit's
#   author is whatever the pusher says it is. Each is allowed because a
#   required check regenerates it from the merged tree and compares bytes:
#   `golden-master` for the whole reports/ tree (a stray or missing file
#   included), and dataset-status.test.ts, inside `tests`, for the status
#   file. A wrong byte in either holds the pull request open.
#
# Callers must list paths with renames turned off (`git diff --no-renames`).
# With rename detection on, a file moved from src/ into archive/ is listed
# under its new name only, and the deletion from src/ is never judged.
set -euo pipefail

outside=0
while IFS= read -r p; do
  [ -z "$p" ] && continue
  case "$p" in
    archive/*) ;;
    latest-raw.csv|latest-raw-sorted.csv|latest.json|latest-raw-sorted.json|latest-meta.json) ;;
    amateur-callsigns-raw.csv|metadata-download-info.json) ;;
    reports/*|docs/dataset-status.md) ;;
    *)
      printf '%s\n' "$p" >&2
      outside=1
      ;;
  esac
done
exit "$outside"
