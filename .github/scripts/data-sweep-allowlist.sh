#!/usr/bin/env bash
# The allowlist of the data sweep (ADR 0009, decision 3): the one place that
# says what a data publication may change. Every judgement the sweep makes of
# a data/* branch - whether to regenerate for it, whether to enable auto-merge
# on it, whether to leave auto-merge on - asks this script, so the answer
# cannot differ between them.
#
# Reads, on standard input, what `git diff --no-renames --raw <range>` prints:
# one line per changed entry, as
#     :<old mode> <new mode> <old id> <new id> <status><TAB><path>
# Exits 0 when every entry is allowed. Otherwise exits 1 and names each entry
# that is not, on standard error. A line it cannot read is not allowed.
#
# An entry is allowed when BOTH hold.
#
# Its path is one of two kinds, each safe for its own reason:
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
# It leaves a plain file there, or nothing. Every allowed path is somewhere
# the sweep or a generator reads or writes, and the job holding the write
# token copies the status file onto its path. A symbolic link at such a path,
# or in place of a directory above one, would have them read or write wherever
# it points; a submodule would bring in a tree nobody judged.
#
# Why --no-renames: with rename detection on, a file moved between src/ and
# archive/ is one entry naming both paths, not a removal and an addition each
# judged on its own. Such an entry is refused here whichever way it points, so
# leaving the flag off fails safe; with it, a real move is named plainly.
# Why not -z: a path git has to quote arrives inside double
# quotes, matches nothing below, and is refused - which is the safe reading of
# a data path with a tab, a newline or a quote in it.
set -euo pipefail

outside=0
refuse() {
  printf '%s\n' "$1" >&2
  outside=1
}

while IFS= read -r line; do
  [ -z "$line" ] && continue
  meta="${line%%$'\t'*}"
  p="${line#*$'\t'}"
  # No tab at all is not a --raw line. A second tab is an entry naming two
  # paths, which is how a rename or a copy is listed when detection is on.
  if [[ "$line" != :*$'\t'* ]] || [[ "$p" == *$'\t'* ]]; then
    refuse "unreadable entry: $line"
    continue
  fi
  read -r _ new_mode _ <<< "$meta"

  case "$new_mode" in
    100644|100755|000000) ;;
    *)
      refuse "$p (mode $new_mode is not a plain file)"
      continue
      ;;
  esac

  case "$p" in
    archive/*) ;;
    latest-raw.csv|latest-raw-sorted.csv|latest.json|latest-raw-sorted.json|latest-meta.json) ;;
    amateur-callsigns-raw.csv|metadata-download-info.json) ;;
    reports/*|docs/dataset-status.md) ;;
    *) refuse "$p" ;;
  esac
done
exit "$outside"
