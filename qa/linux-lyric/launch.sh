#!/usr/bin/env bash
set -euo pipefail

work="${1:?Supply disposable working directory}"
proof="${2:?Supply proof directory}"
fuse="${3:?Supply FUSE availability}"
test "$(uname -m)" = x86_64
shopt -s nullglob
packages=(release/*.AppImage)
test "${#packages[@]}" = 1
bundle="$(realpath "${packages[0]}")"
asar="$(realpath release/linux-unpacked/resources/app.asar)"
program="$(realpath release/linux-unpacked/in-c)"
sha256sum "$bundle" "$asar" "$program" > "$proof/package-sha256.txt"
mkdir -p "$work"
unset APPIMAGE_EXTRACT_AND_RUN
command="$bundle"
mode=fuse
if [[ "$fuse" != true ]]; then
  (cd "$work" && "$bundle" --appimage-extract > "$proof/extract.log")
  command="$work/squashfs-root/AppRun"
  mode=extracted
fi
printf '%s\n' "$mode" > "$proof/launch-mode.txt"
timeout --kill-after=10s 6m dbus-run-session -- xvfb-run -a -s '-screen 0 1600x1050x24' node qa/linux-lyric/drive.cjs "$command" "$work" "$proof" "$(sha256sum "$asar" | cut -d ' ' -f 1)" "$mode"
