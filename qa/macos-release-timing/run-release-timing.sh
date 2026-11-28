#!/usr/bin/env bash
set -euo pipefail

mode=trace
test_scope="$1"
source_dir="$(git rev-parse --show-toplevel)"
qa_dir="$(cd "$(dirname "$0")" && pwd)"
source_sha="$(git -C "$source_dir" rev-parse HEAD)"
qa_sha="$source_sha"
args=(test -- --maxWorkers=1 --silent=passed-only)
case "$test_scope" in
  shard) args+=(--shard=1/4) ;;
  windows-3of4) args+=(--shard=3/4) ;;
  focused) args+=(src/renderer/src/App.notation-exchange.test.tsx -t studio.metadata-save-feedback) ;;
  *) exit 2 ;;
esac

warn() {
  printf '::warning::%s\n' "$1" >&2
}

cd "$source_dir"
run_without_timing() {
  warn "$1 Running Vitest with standard output."
  unset STUDIO_CI_PHASE_FILE STUDIO_CI_CASE_FILE
  exec npm "${args[@]}"
}

output_dir="$2"
if command -v cygpath >/dev/null; then
  output_dir="$(cygpath -au "$output_dir")" &&
    qa_dir="$(cygpath -am "$qa_dir")" ||
    run_without_timing 'Could not convert the Studio timing paths.'
fi
if ! mkdir -p "$output_dir" || ! evidence_dir="$(cd "$output_dir" && pwd)" ||
   ! existing="$(ls -A "$evidence_dir")" || [[ -n "$existing" ]]; then
  run_without_timing 'Could not initialize the Studio timing directory.'
fi
if command -v cygpath >/dev/null; then
  evidence_dir="$(cygpath -am "$evidence_dir")" ||
    run_without_timing 'Could not convert the Studio timing directory.'
fi

export STUDIO_CI_CASE_FILE="$evidence_dir/cases.jsonl"
unset STUDIO_CI_PHASE_FILE
if [[ "$test_scope" != windows-3of4 ]]; then
  export STUDIO_CI_PHASE_FILE="$evidence_dir/phases.jsonl"
  touch "$STUDIO_CI_PHASE_FILE" || run_without_timing 'Could not initialize the Studio phase file.'
fi
touch "$STUDIO_CI_CASE_FILE" || run_without_timing 'Could not initialize the Studio case file.'
args+=(--reporter=default "--reporter=$qa_dir/case-timings.mjs")

if ! node --input-type=module - "$evidence_dir" "$mode" "$test_scope" "$source_sha" "$qa_sha" "${args[@]}" <<'JS'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { availableParallelism, cpus, release, totalmem } from 'node:os'
const [output, mode, scope, sourceSha, qaSha, ...args] = process.argv.slice(2)
const info = {
  mode, scope, sourceSha, qaSha,
  command: ['npm', ...args],
  node: process.version, architecture: process.arch, os: process.platform,
  osRelease: release(), cpuModel: cpus()[0]?.model ?? null,
  parallelism: availableParallelism(), totalMemoryBytes: totalmem(),
  macOS: process.platform === 'darwin' ? execFileSync('sw_vers', ['-productVersion'], { encoding:'utf8' }).trim() : null,
  runnerImage: process.env.ImageOS ?? null, runnerImageVersion: process.env.ImageVersion ?? null,
  gitHubRun: process.env.GITHUB_RUN_ID ?? null,
  startedAt: new Date().toISOString(),
}
writeFileSync(join(output, 'run.json'), JSON.stringify(info, null, 2) + '\n')
console.log('Studio test timing setup', JSON.stringify(info))
JS
then
  warn 'Could not save the Studio timing run metadata'
fi

set +e
(cd "$source_dir" && npm "${args[@]}") 2>&1 | tee "$evidence_dir/vitest.log"
pipeline=("${PIPESTATUS[@]}")
set -e
test_exit="${pipeline[0]}"
printf 'Vitest exit code: %s\n' "$test_exit"
if ! printf '%s\n' "$test_exit" > "$evidence_dir/test-exit.txt"; then
  warn 'Could not save the Vitest exit code'
fi
if [[ "${pipeline[1]}" != 0 ]]; then
  warn 'Could not save the Vitest log'
fi
if [[ "$test_scope" != windows-3of4 ]] && ! node "$qa_dir/summarize.mjs" "$evidence_dir"; then
  warn 'Could not summarize the Vitest timing evidence'
fi
exit "$test_exit"
