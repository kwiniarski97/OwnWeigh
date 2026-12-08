# Pinned values for the visual snapshot runs. Every other snap script reads them from here.
# shellcheck shell=bash

SNAP_DIR="${SNAP_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
SNAP_REPO="$(cd "$SNAP_DIR/../../.." && pwd)"
SNAP_CACHE="$SNAP_DIR/.cache"
SNAP_OUT_ROOT="$SNAP_DIR/out"

SNAP_AVD=ow-snap
SNAP_PORT=5560
SNAP_SERIAL=emulator-5560
SNAP_IMAGE='system-images;android-37.0;google_apis;x86_64'
SNAP_IMAGE_REVISION=8
SNAP_DEVICE=pixel_6
SNAP_GPU="${SNAP_GPU:-swangle_indirect}"

SNAP_NOW_ISO=2026-06-15T10:00:00+02:00 # a Monday
SNAP_TZ=Europe/Warsaw
SNAP_LOCALE=pl-PL

SNAP_MAESTRO_VERSION=2.13.0
SNAP_USER=alice
SNAP_PASSWORD=dev-password

SNAP_PASSES="font-1.0 font-1.3 anim"
SNAP_ANIM_FLOWS="today log"

SNAP_APP_ID=pl.ownweigh.app.dev
SNAP_OVERLAY_PKG=pl.ownweigh.snap.notasksnapshots

ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
SNAP_SDKMANAGER="$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager"
SNAP_AVDMANAGER="$ANDROID_HOME/cmdline-tools/latest/bin/avdmanager"
SNAP_EMULATOR="$ANDROID_HOME/emulator/emulator"
SNAP_MAESTRO="$HOME/.maestro/bin/maestro"
SNAP_AVD_DIR="${ANDROID_AVD_HOME:-$HOME/.android/avd}/$SNAP_AVD.avd"

sadb() { adb -s "$SNAP_SERIAL" "$@"; }
snap_log() { printf '\033[1msnap:\033[0m %s\n' "$*" >&2; }
