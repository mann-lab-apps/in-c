#!/usr/bin/env bash
set -euo pipefail

scope="$1"
evidence="$2"
cd "$(git rev-parse --show-toplevel)"
args=(test -- --maxWorkers=1 --silent=passed-only)
target=src/renderer/src/App.articulation-palette-drag.test.tsx
case "$scope" in
  shard) args+=(--shard=2/4) ;;
  file) args+=("$target") ;;
  staccato|accent) args+=("$target" -t "adds $scope only") ;;
  *) printf 'Unknown test scope: %s\n' "$scope" >&2; exit 2 ;;
esac

mkdir -p "$evidence"
evidence="$(cd "$evidence" && pwd)"
if [[ -n "$(ls -A "$evidence")" ]]; then
  printf 'Use an empty evidence directory: %s\n' "$evidence" >&2
  exit 2
fi
export STUDIO_CI_PHASE_FILE="$evidence/phases.jsonl"
export STUDIO_CI_CASE_FILE="$evidence/cases.jsonl"
args+=(--reporter=default "--reporter=$PWD/qa/macos-release-timing/case-timings.mjs")
{
  printf 'source_sha=%s\nscope=%s\n' "$(git rev-parse HEAD)" "$scope"
  printf 'qa_sha=%s\ntest_blob=%s\n' "${GITHUB_SHA:-local}" "$(git hash-object "$target")"
  printf 'node=%s\nnpm=%s\n' "$(node -v)" "$(npm -v)"
  printf 'runner=%s\nimage_version=%s\nrun_id=%s\nattempt=%s\n' \
    "${ImageOS:-local}" "${ImageVersion:-local}" "${GITHUB_RUN_ID:-local}" "${GITHUB_RUN_ATTEMPT:-local}"
  uname -sm
  sw_vers
  printf 'command='
  printf '%q ' npm "${args[@]}"
  printf '\n'
} > "$evidence/run.txt"
cat "$evidence/run.txt"

set +e
npm "${args[@]}" 2>&1 | tee "$evidence/vitest.log"
statuses=("${PIPESTATUS[@]}")
set -e
test_status="${statuses[0]}"
printf 'Vitest exit code: %s\n' "$test_status"
if ! printf '%s\n' "$test_status" > "$evidence/test-exit.txt"; then
  printf '::warning::Could not record the Vitest exit code\n' >&2
fi
if [[ "${statuses[1]}" != 0 ]]; then
  printf '::warning::Could not save the Vitest output\n' >&2
fi
exit "$test_status"
