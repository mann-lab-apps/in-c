#!/usr/bin/env bash
set -euo pipefail

work="${1:?Supply disposable working directory}"
evidence="${2:?Supply proof directory}"
test "$(uname -m)" = x86_64
test -c /dev/fuse && test -r /dev/fuse && test -w /dev/fuse
shopt -s nullglob
packages=(release/*.AppImage)
test "${#packages[@]}" = 1
bundle="$(realpath "${packages[0]}")"
asar="$(realpath release/linux-unpacked/resources/app.asar)"
program="$(realpath release/linux-unpacked/in-c)"
sha256sum "$bundle" "$asar" "$program" > "$evidence/package-sha256.txt"
export QA_ASAR_SHA256="$(sha256sum "$asar" | cut -d ' ' -f 1)"
export QA_SCRATCH_DIR="$work/runtime" TMPDIR="$work/runtime" STUDIO_PACKAGE_QA_EVIDENCE="$evidence/runs"
mkdir -p "$QA_SCRATCH_DIR"
unset APPIMAGE_EXTRACT_AND_RUN
"$bundle" --appimage-version > "$evidence/appimage-runtime.txt"
"$bundle" --appimage-mount > "$evidence/probe-path.txt" 2>"$evidence/probe-stderr.log" &
probe=$!
trap 'kill -TERM "$probe" 2>/dev/null || :; wait "$probe" 2>/dev/null || :' EXIT
for attempt in {1..100}; do
  if IFS= read -r mount_path < "$evidence/probe-path.txt" && [[ "$mount_path" == "$TMPDIR"/.mount_* ]] &&
     [[ -r "$mount_path/resources/app.asar" ]]; then
    grep -F " $mount_path " /proc/self/mountinfo > "$evidence/probe-mount.txt"
    test "$(findmnt -n -o FSTYPE --target "$mount_path")" = "fuse.$(basename "$bundle")"
    sha256sum "$mount_path/resources/app.asar" "$mount_path/in-c" > "$evidence/probe-payload-sha256.txt"
    diff <(cut -d ' ' -f 1 "$evidence/probe-payload-sha256.txt") <(tail -n +2 "$evidence/package-sha256.txt" | cut -d ' ' -f 1)
    break
  fi
  kill -0 "$probe" 2>/dev/null || break
  sleep .2
done
test -s "$evidence/probe-payload-sha256.txt"
kill -TERM "$probe"
wait "$probe" || :
trap - EXIT
for attempt in {1..40}; do
  grep -F " $mount_path " /proc/self/mountinfo > "$evidence/probe-after.txt" || break
  sleep .1
done
test ! -s "$evidence/probe-after.txt"
dbus-run-session -- xvfb-run -a -s '-screen 0 1600x1050x24' node qa/packaged-smoke-platforms/smoke.cjs "$bundle" "$evidence"
