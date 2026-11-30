#!/usr/bin/env bash
set -euo pipefail
bundle="${1:?Published AppImage}"
proof="${2:?Evidence directory}"
work="${3:?Isolated scratch directory}"
mkdir -p "$work" "$proof/lyrics"
export TMPDIR="$work"
unset APPIMAGE_EXTRACT_AND_RUN
"$bundle" --appimage-mount > "$proof/lyrics/probe-path.txt" 2> "$proof/lyrics/probe-error.log" &
probe=$!
trap 'kill -TERM "$probe" 2>/dev/null || :; wait "$probe" 2>/dev/null || :' EXIT
for attempt in {1..100}; do
  if IFS= read -r mount_path < "$proof/lyrics/probe-path.txt" && [[ "$mount_path" == "$work"/.mount_* ]] &&
    [[ -r "$mount_path/resources/app.asar" ]]; then
    test "$(findmnt -n -o FSTYPE --target "$mount_path")" = "fuse.$(basename "$bundle")"
    sha256sum "$bundle" "$mount_path/resources/app.asar" "$mount_path/in-c" > "$proof/lyrics/package-sha256.txt"
    break
  fi
  kill -0 "$probe" 2>/dev/null || break
  sleep .2
done
test -s "$proof/lyrics/package-sha256.txt"
asar_hash=$(sed -n '2s/ .*//p' "$proof/lyrics/package-sha256.txt")
kill -TERM "$probe"
wait "$probe" || :
trap - EXIT
for attempt in {1..40}; do
  grep -F " $mount_path " /proc/self/mountinfo > "$proof/lyrics/probe-after.txt" || break
  sleep .1
done
test ! -s "$proof/lyrics/probe-after.txt"
timeout --kill-after=10s 6m dbus-run-session -- xvfb-run -a -s '-screen 0 1600x1050x24' node \
  qa/linux-lyric/drive.cjs "$bundle" "$work" "$proof/lyrics" "$asar_hash" fuse
