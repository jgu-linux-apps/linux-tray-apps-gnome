#!/usr/bin/env bash
# Runs Tray Apps in a headless, nested GNOME Shell that cannot touch the real session:
#  - its own D-Bus session bus (dbus-run-session), so test tray icons never reach the real panel;
#  - its own config/data/cache dirs, so dconf/GSettings changes stay in the test folder;
#  - a memory-capped systemd scope (2 GB, no swap), started only with >= 4 GB available.
# Usage: tools/nested/run.sh OUTDIR
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
SRC=$(cd "$HERE/../.." && pwd)
OUT=${1:?output dir}
AVAIL_KB=$(awk '/MemAvailable/ {print $2}' /proc/meminfo)
if [ "$AVAIL_KB" -lt $((4 * 1024 * 1024)) ]; then
    echo "Only $((AVAIL_KB / 1024)) MB available, need 4096 MB. Not starting." >&2
    exit 2
fi
rm -rf "$OUT"
mkdir -p "$OUT"/{config,data,cache,state,shots}
# the Wayland socket path must stay under 108 bytes: keep the runtime dir short
RUNTIME=$(mktemp -d "/run/user/$(id -u)/tag-test.XXXXXX")
chmod 700 "$RUNTIME"
ln -s "$RUNTIME" "$OUT/runtime"
EXT="$OUT/data/gnome-shell/extensions"
mkdir -p "$EXT/tray-apps-gnome@jgu"
unzip -q "$SRC/dist/tray-apps-gnome@jgu.shell-extension.zip" -d "$EXT/tray-apps-gnome@jgu"
glib-compile-schemas "$EXT/tray-apps-gnome@jgu/schemas"
cp -r "$HERE/tag-test-helper@jgu" "$EXT/"

# services of the test session (e.g. the document portal) may still be leaving: retry the cleanup
trap 'for _ in 1 2 3 4 5; do rm -rf "$RUNTIME" 2>/dev/null && break; sleep 1; done' EXIT
systemd-run --user --scope --quiet -p MemoryMax=2G -p MemorySwapMax=0 \
    env -u WAYLAND_DISPLAY -u DISPLAY \
    XDG_CONFIG_HOME="$OUT/config" XDG_DATA_HOME="$OUT/data" XDG_CACHE_HOME="$OUT/cache" \
    XDG_STATE_HOME="$OUT/state" XDG_RUNTIME_DIR="$RUNTIME" \
    dbus-run-session -- bash "$HERE/inner.sh" "$OUT" "$HERE"
