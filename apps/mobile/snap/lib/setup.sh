# One-time setup: Maestro, the system image and the ow-snap AVD. Safe to run again.
# shellcheck shell=bash

maestro_installed_version() {
  [ -x "$SNAP_MAESTRO" ] || return 0
  "$SNAP_MAESTRO" --version 2>/dev/null | tail -n1
}

image_dir() { echo "$ANDROID_HOME/$(echo "$SNAP_IMAGE" | tr ';' '/')"; }

image_installed_revision() {
  # package.xml holds the revision sdkmanager reports (source.properties can lag behind).
  local xml
  xml="$(image_dir)/package.xml"
  [ -f "$xml" ] && sed -n 's:.*<revision><major>\([0-9]*\)</major>.*:\1:p' "$xml"
}

snap_setup() {
  if [ "$(maestro_installed_version)" != "$SNAP_MAESTRO_VERSION" ]; then
    snap_log "installing Maestro $SNAP_MAESTRO_VERSION into ~/.maestro"
    local tmp
    tmp="$(mktemp -d)"
    curl -fsSL -o "$tmp/maestro.zip" \
      "https://github.com/mobile-dev-inc/maestro/releases/download/cli-$SNAP_MAESTRO_VERSION/maestro.zip"
    unzip -q "$tmp/maestro.zip" -d "$tmp"
    rm -rf "$HOME/.maestro/bin" "$HOME/.maestro/lib"
    mkdir -p "$HOME/.maestro"
    cp -r "$tmp/maestro/bin" "$tmp/maestro/lib" "$HOME/.maestro/"
    rm -rf "$tmp"
  fi
  snap_log "Maestro $(maestro_installed_version)"

  if [ -z "$(image_installed_revision)" ]; then
    snap_log "installing $SNAP_IMAGE"
    "$SNAP_SDKMANAGER" --install "$SNAP_IMAGE" < <(yes) >/dev/null
  fi
  local rev
  rev="$(image_installed_revision)"
  if [ "$rev" != "$SNAP_IMAGE_REVISION" ]; then
    snap_log "system image revision is $rev, expected $SNAP_IMAGE_REVISION (see SNAP_IMAGE_REVISION in lib/env.sh)"
    return 1
  fi
  snap_log "system image revision $rev"

  if [ ! -d "$SNAP_AVD_DIR" ]; then
    snap_log "creating AVD $SNAP_AVD"
    echo no | "$SNAP_AVDMANAGER" create avd -n "$SNAP_AVD" -k "$SNAP_IMAGE" -d "$SNAP_DEVICE" >/dev/null
    local cfg="$SNAP_AVD_DIR/config.ini"
    sed -i -E '/^(hw\.lcd\.density|hw\.lcd\.width|hw\.lcd\.height|hw\.keyboard|hw\.ramSize|disk\.dataPartition\.size)=/d' "$cfg"
    cat >>"$cfg" <<EOF
hw.lcd.density=480
hw.lcd.width=1080
hw.lcd.height=2400
hw.keyboard=no
hw.ramSize=4096
disk.dataPartition.size=6G
EOF
  fi
  snap_log "AVD $SNAP_AVD ready"
}

snap_check_tools() {
  local missing=()
  [ "$(maestro_installed_version)" = "$SNAP_MAESTRO_VERSION" ] || missing+=("maestro $SNAP_MAESTRO_VERSION")
  [ "$(image_installed_revision)" = "$SNAP_IMAGE_REVISION" ] || missing+=("system image $SNAP_IMAGE rev $SNAP_IMAGE_REVISION")
  [ -d "$SNAP_AVD_DIR" ] || missing+=("AVD $SNAP_AVD")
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
