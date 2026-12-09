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
# testIDs of parts that never stop moving or that change by themselves (the sync chip ages and
# turns red on a sync error; the Ty rows Serwer i konto (sync age) and Udostępnianie (loads late); the dev owner-id rows on Serwer i konto change with every fresh
# stack); their bounds are masked out of the comparison (see diff/masks.ts). +below masks down
# to the bottom of the screen: the owner id wraps or not, which moves the lines under it.
SNAP_LIVE_IDS="cookie-badge wavy-progress dev-owner-counts+below sync-status you-account-row you-sharing-row"
SNAP_ANIM_FLOWS="today log"

SNAP_APP_ID=pl.ownweigh.app.dev
SNAP_OVERLAY_PKG=pl.ownweigh.snap.notasksnapshots

ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
SNAP_SDKMANAGER="$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager"
SNAP_AVDMANAGER="$ANDROID_HOME/cmdline-tools/latest/bin/avdmanager"
SNAP_EMULATOR="$ANDROID_HOME/emulator/emulator"

# Everything setup downloads or creates lives in the git-ignored .tools/, never in $HOME:
#   .tools/home/.maestro  Maestro, with its state (Java's user.home points at .tools/home)
#   .tools/avd/           the ow-snap AVD (ANDROID_AVD_HOME, read only by these scripts)
#   .tools/sdk/           the system image, passed to the emulator with -sysdir
SNAP_TOOLS="$SNAP_DIR/.tools"
SNAP_SDK_ROOT="$SNAP_TOOLS/sdk"
SNAP_IMAGE_DIR="$SNAP_SDK_ROOT/$(echo "$SNAP_IMAGE" | tr ';' '/')"
SNAP_MAESTRO_HOME="$SNAP_TOOLS/home"
SNAP_MAESTRO="$SNAP_MAESTRO_HOME/.maestro/bin/maestro"
export MAESTRO_OPTS="-Duser.home=$SNAP_MAESTRO_HOME"
export ANDROID_AVD_HOME="$SNAP_TOOLS/avd"
SNAP_AVD_DIR="$ANDROID_AVD_HOME/$SNAP_AVD.avd"

sadb() { adb -s "$SNAP_SERIAL" "$@"; }
snap_log() { printf '\033[1msnap:\033[0m %s\n' "$*" >&2; }
