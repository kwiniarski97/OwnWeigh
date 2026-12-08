# The dedicated ow-snap emulator: boot it headless and pin its state.
# shellcheck shell=bash

emulator_is_booted() {
  [ "$(sadb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]
}

emulator_boot() {
  if ! emulator_is_booted; then
    mkdir -p "$SNAP_CACHE"
    snap_log "booting $SNAP_AVD on $SNAP_SERIAL (headless)"
    nohup "$SNAP_EMULATOR" -avd "$SNAP_AVD" -port "$SNAP_PORT" -no-window -no-audio -no-boot-anim \
      -no-snapshot-save -gpu "$SNAP_GPU" >"$SNAP_CACHE/emulator.log" 2>&1 &
    local pid=$! i
    for i in $(seq 1 180); do
      emulator_is_booted && break
      kill -0 "$pid" 2>/dev/null || break
      sleep 2
    done
    emulator_is_booted || {
      snap_log "emulator did not boot, see $SNAP_CACHE/emulator.log"
      return 1
    }
  fi
  emulator_root

  # Locale is a persistent property: set it once per fresh AVD, then reboot so it applies everywhere.
  if [ "$(sadb shell getprop persist.sys.locale | tr -d '\r')" != "$SNAP_LOCALE" ]; then
    snap_log "switching the emulator to $SNAP_LOCALE (one reboot)"
    sadb shell setprop persist.sys.locale "$SNAP_LOCALE"
    sadb reboot
    timeout 60 adb -s "$SNAP_SERIAL" wait-for-disconnect || true
    sadb wait-for-device
    emulator_root
  fi

  # Gesture navigation makes SystemUI sample screen colours in SurfaceFlinger, which reads a GPU
  # buffer on the CPU; this emulator can't do that and SurfaceFlinger aborts in a loop
  # ("hasReadColorBufferDma"). Three-button navigation doesn't sample. Persistent once set.
  sadb shell cmd overlay enable-exclusive --category com.android.internal.systemui.navbar.threebutton

  # Chrome opens the Keycloak page directly, without its first-run screens.
  sadb shell "echo '_ --disable-fre --no-default-browser-check --no-first-run' > /data/local/tmp/chrome-command-line"
  sadb shell am set-debug-app --persistent com.android.chrome >/dev/null
}

emulator_services_up() {
  local s
  for s in activity settings package; do
    sadb shell service check "$s" | grep -q found || return 1
  done
}

emulator_root() {
  sadb root >/dev/null
  sleep 2
  sadb wait-for-device
  until emulator_is_booted && emulator_services_up; do sleep 1; done
}

emulator_set_clock() {
  local stamp
  stamp="$(date -u -d "$SNAP_NOW_ISO" +%m%d%H%M%Y.%S)"
  sadb shell date -u "$stamp" >/dev/null
  sadb shell am broadcast -a android.intent.action.TIME_SET >/dev/null 2>&1 || true
}

# emulator_prepare <font_scale> <animations:on|off>
emulator_prepare() {
  local scale="$1" anim="$2" animv=0
  [ "$anim" = on ] && animv=1
  sadb shell settings put global auto_time 0
  sadb shell settings put global auto_time_zone 0
  sadb shell service call alarm 3 s16 "$SNAP_TZ" >/dev/null
  sadb shell setprop persist.sys.timezone "$SNAP_TZ"
  sadb shell settings put system font_scale "$scale"
  sadb shell settings put global window_animation_scale "$animv"
  sadb shell settings put global transition_animation_scale "$animv"
  sadb shell settings put global animator_duration_scale "$animv"
  sadb shell settings put secure show_ime_with_hard_keyboard 0

  sadb shell settings put global sysui_demo_allowed 1
  local demo='am broadcast -a com.android.systemui.demo -e command'
  sadb shell "$demo enter" >/dev/null
  sadb shell "$demo clock -e hhmm 1000" >/dev/null
  sadb shell "$demo battery -e level 100 -e plugged false" >/dev/null
  sadb shell "$demo network -e wifi show -e level 4 -e mobile hide" >/dev/null
  sadb shell "$demo notifications -e visible false" >/dev/null

  sadb reverse tcp:8080 tcp:8080 >/dev/null
  sadb reverse tcp:3000 tcp:3000 >/dev/null
  emulator_set_clock
}

# emulator_screenshot <file.png>: taken on the host from the emulator's display. In-guest capture
# (screencap, Maestro takeScreenshot) aborts on this emulator for the same reason as above.
emulator_screenshot() {
  local dest="$1" tmp
  tmp="$(mktemp -d)"
  sadb emu screenrecord screenshot "$tmp" >/dev/null
  mkdir -p "$(dirname "$dest")"
  mv "$tmp"/*.png "$dest"
  rmdir "$tmp"
}

emulator_report() {
  echo "date: $(sadb shell date | tr -d '\r')"
  echo "locale: $(sadb shell getprop persist.sys.locale | tr -d '\r')"
  echo "font_scale: $(sadb shell settings get system font_scale | tr -d '\r')"
  echo "animator_duration_scale: $(sadb shell settings get global animator_duration_scale | tr -d '\r')"
  echo "wm size: $(sadb shell wm size | tr -d '\r')"
  echo "wm density: $(sadb shell wm density | tr -d '\r')"
}
