#!/usr/bin/env bash
set -euo pipefail

probe="$1"
output="$2"
repo="$(git rev-parse --show-toplevel)"
qa_sha="$(git rev-parse HEAD)"
baseline=2a14068892434d0c76d619c16f831a6dfaed1c1a
candidate=5609c90a90b9e2ae4253c42a04ccd05a6ac5a3e5
reporter="$repo/qa/macos-release-timing/case-timings.mjs"

native_path() {
  if command -v cygpath >/dev/null; then cygpath -am "$1"; else printf '%s\n' "$1"; fi
}

mkdir -p "$output"
node --input-type=module - "$(native_path "$output")" "$qa_sha" "$probe" <<'JS'
import { writeFileSync } from 'node:fs'
import { availableParallelism, cpus, release, totalmem } from 'node:os'
import { join } from 'node:path'
const [output, qaSha, probe] = process.argv.slice(2)
const run = {
  qaSha, probe, startedAt: new Date().toISOString(), node: process.version, os: process.platform,
  architecture: process.arch, osRelease: release(), cpuModel: cpus()[0]?.model,
  parallelism: availableParallelism(), totalMemoryBytes: totalmem(),
  runnerImage: process.env.ImageOS, runnerImageVersion: process.env.ImageVersion,
  gitHubRun: process.env.GITHUB_RUN_ID, gitHubRunAttempt: process.env.GITHUB_RUN_ATTEMPT,
}
writeFileSync(join(output, 'probe.json'), JSON.stringify(run, null, 2) + '\n')
JS

case "$probe" in
  failure)
    fixture="$(dirname "$output")/studio timing fixture"
    mkdir -p "$fixture"
    node --input-type=module - "$(native_path "$fixture")" "$(native_path "$repo/node_modules/vitest/vitest.mjs")" <<'JS'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
const [fixture, vitest] = process.argv.slice(2)
const pkg = { private: true, scripts: { test: `node "${vitest}" run --globals` } }
writeFileSync(join(fixture, 'package.json'), JSON.stringify(pkg))
for (const i of [1, 2, 3, 4]) {
  writeFileSync(join(fixture, `control-${i}.test.mjs`), `
test('records a passing case before failure', () => expect(1).toBe(1))
test('reports intentional Windows timing failure', () => expect(1).toBe(2))
`)
}
JS
    cd "$fixture"
    git init -q
    git add package.json control-*.test.mjs
    git -c user.name=StudioQA -c user.email=qa@example.invalid commit -qm 'Isolated intentional timing failure fixture'
    git rev-parse HEAD > "$output/fixture-sha.txt"
    bash "$repo/qa/macos-release-timing/run-release-timing.sh" windows-3of4 "$output/failed tests"
    ;;
  compare)
    old="$3"
    new="$4"
    test "$(git -C "$old" rev-parse HEAD)" = "$baseline"
    test "$(git -C "$new" rev-parse HEAD)" = "$candidate"
    printf '%s\t%s\n' alpha46 "$baseline" alpha47 "$candidate" > "$output/source-commits.tsv"
    node --input-type=module - "$(native_path "$old")" "$(native_path "$new")" <<'JS'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
const locks = process.argv.slice(2).map(root => JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')))
for (const lock of locks) {
  delete lock.version
  delete lock.packages[''].version
}
assert.deepEqual(...locks, 'Resolved dependencies must match for the paired comparison')
JS
    for source in "$old" "$new"; do
      (cd "$source" && npm ci)
    done
    reporter="$(native_path "$reporter")"
    names='playback\.global-tempo opens measure and playback controls while switching workspaces|import\.picker-boundary layout-cancel|part XML export preserves edits while pending|studio\.part-structural-layout preserves two independent layouts|numeric edits commit once across Enter'
    for label in alpha46-first alpha47-first alpha47-second alpha46-second; do
      source="$new"
      if [[ "$label" == alpha46-* ]]; then source="$old"; fi
      status=0
      (
        cd "$source"
        STUDIO_CI_CASE_FILE="$(native_path "$output/$label.jsonl")" npm test -- \
          --maxWorkers=1 --silent=passed-only --reporter=default "--reporter=$reporter" \
          src/renderer/src/App.test.tsx src/renderer/src/App.workspace.test.tsx \
          packages/ddirori_web/src/adoption.test.tsx -t "$names"
      ) > "$output/$label.log" 2>&1 || status=$?
      printf '%s\n' "$status" > "$output/$label.exit"
      tail -10 "$output/$label.log"
      if [[ "$status" != 0 ]]; then exit "$status"; fi
    done
    ;;
  *) exit 2 ;;
esac
