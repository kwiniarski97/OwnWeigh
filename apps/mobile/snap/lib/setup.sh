# One-time setup: Maestro, the system image and the ow-snap AVD. Safe to run again.
# shellcheck shell=bash

maestro_installed_version() {
  [ -x "$SNAP_MAESTRO" ] || return 0
  "$SNAP_MAESTRO" --version 2>/dev/null | tail -n1
}

image_installed_revision() {
  # package.xml holds the revision sdkmanager reports (source.properties can lag behind).
  local xml
  xml="$SNAP_IMAGE_DIR/package.xml"
  [ -f "$xml" ] && sed -n 's:.*<revision><major>\([0-9]*\)</major>.*:\1:p' "$xml"
}

snap_setup() {
  if [ "$(maestro_installed_version)" != "$SNAP_MAESTRO_VERSION" ]; then
    snap_log "installing Maestro $SNAP_MAESTRO_VERSION into $SNAP_MAESTRO_HOME/.maestro"
    local tmp
    tmp="$(mktemp -d)"
    curl -fsSL -o "$tmp/maestro.zip" \
      "https://github.com/mobile-dev-inc/maestro/releases/download/cli-$SNAP_MAESTRO_VERSION/maestro.zip"
    unzip -q "$tmp/maestro.zip" -d "$tmp"
    rm -rf "$SNAP_MAESTRO_HOME/.maestro/bin" "$SNAP_MAESTRO_HOME/.maestro/lib"
    mkdir -p "$SNAP_MAESTRO_HOME/.maestro"
    cp -r "$tmp/maestro/bin" "$tmp/maestro/lib" "$SNAP_MAESTRO_HOME/.maestro/"
    rm -rf "$tmp"
  fi
  snap_log "Maestro $(maestro_installed_version)"

  if [ -z "$(image_installed_revision)" ]; then
    snap_log "installing $SNAP_IMAGE into $SNAP_SDK_ROOT"
    # Its own SDK root, so the main SDK stays as it is (sdkmanager may add the emulator package there too).
    mkdir -p "$SNAP_SDK_ROOT"
    "$SNAP_SDKMANAGER" --sdk_root="$SNAP_SDK_ROOT" --install "$SNAP_IMAGE" < <(yes) >/dev/null
  fi
  local rev
  rev="$(image_installed_revision)"
  if [ "$rev" != "$SNAP_IMAGE_REVISION" ]; then
    snap_log "system image revision is $rev, expected $SNAP_IMAGE_REVISION (see SNAP_IMAGE_REVISION in lib/env.sh)"
    return 1
  fi
  snap_log "system image revision $rev"

  if [ ! -d "$SNAP_AVD_DIR" ]; then
    # Written by hand: avdmanager only sees images in the main SDK.
    snap_log "creating AVD $SNAP_AVD in $ANDROID_AVD_HOME"
    mkdir -p "$SNAP_AVD_DIR"
    cp "$SNAP_DIR/avd-config.ini" "$SNAP_AVD_DIR/config.ini"
    printf 'avd.ini.encoding=UTF-8\npath=%s\npath.rel=avd/%s.avd\ntarget=android-0\n' \
      "$SNAP_AVD_DIR" "$SNAP_AVD" >"$ANDROID_AVD_HOME/$SNAP_AVD.ini"
  fi
  snap_log "AVD $SNAP_AVD ready"

  overlay_build
  snap_log "overlay $SNAP_CACHE/notasksnapshots.apk ready"
}

# The resource overlay that switches task snapshots off on the ow-snap emulator (see emulator.sh).
overlay_build() {
  local bt apk="$SNAP_CACHE/notasksnapshots.apk" work="$SNAP_CACHE/overlay-build"
  [ -f "$apk" ] && return 0
  bt="$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 | sort -V | tail -n1)"
  rm -rf "$work"
  mkdir -p "$work"
  "$bt/aapt2" compile --dir "$SNAP_DIR/overlay/res" -o "$work/res.zip"
  "$bt/aapt2" link -o "$work/unsigned.apk" -I "$ANDROID_HOME/platforms/android-37.0/android.jar" \
    --manifest "$SNAP_DIR/overlay/AndroidManifest.xml" --min-sdk-version 29 --target-sdk-version 37 \
    "$work/res.zip"
  keytool -genkeypair -keystore "$work/key.jks" -storepass ow-snap -keypass ow-snap -alias snap \
    -keyalg RSA -keysize 2048 -validity 10000 -dname CN=ow-snap >/dev/null 2>&1
  "$bt/apksigner" sign --ks "$work/key.jks" --ks-pass pass:ow-snap --out "$apk" "$work/unsigned.apk"
  rm -rf "$work"
}

snap_check_tools() {
  local missing=()
  [ "$(maestro_installed_version)" = "$SNAP_MAESTRO_VERSION" ] || missing+=("maestro $SNAP_MAESTRO_VERSION")
  [ "$(image_installed_revision)" = "$SNAP_IMAGE_REVISION" ] || missing+=("system image $SNAP_IMAGE rev $SNAP_IMAGE_REVISION")
  [ -d "$SNAP_AVD_DIR" ] || missing+=("AVD $SNAP_AVD")
  [ -f "$SNAP_CACHE/notasksnapshots.apk" ] || missing+=("overlay $SNAP_CACHE/notasksnapshots.apk")
  local tool
  for tool in docker jq magick adb; do
    command -v "$tool" >/dev/null || missing+=("$tool")
  done
  if [ ${#missing[@]} -gt 0 ]; then
    for tool in "${missing[@]}"; do echo "missing: $tool" >&2; done
    echo "run pnpm snap:setup" >&2
    return 1
  fi
}
