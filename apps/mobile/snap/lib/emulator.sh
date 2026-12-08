# The dedicated ow-snap emulator: boot it headless and pin its state.
# shellcheck shell=bash

emulator_is_booted() {
  [ "$(sadb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]
}

# This emulator (37.3) never offers the host's read_color_buffer_dma, so anything in Android that
# reads a GPU buffer on the CPU aborts ("hasReadColorBufferDma"): screencap, SurfaceFlinger's region
# sampling, and system_server saving a task snapshot. emulator_boot works around the last two once
# per fresh AVD; screenshots go through Maestro (UiAutomation), which reads them on the GPU.
emulator_boot() {
  if ! emulator_is_booted; then
    mkdir -p "$SNAP_CACHE"
    snap_log "booting $SNAP_AVD on $SNAP_SERIAL (headless)"
    # -writable-system keeps the overlay installed below in /product (on this AVD only).
    nohup "$SNAP_EMULATOR" -avd "$SNAP_AVD" -port "$SNAP_PORT" -no-window -no-audio -no-boot-anim \
      -no-snapshot-save -writable-system -gpu "$SNAP_GPU" >"$SNAP_CACHE/emulator.log" 2>&1 &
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

  # Gesture navigation makes SystemUI sample screen colours in SurfaceFlinger, which aborts in a loop
  # (and init reboots after four aborts); three-button navigation doesn't sample. Set it first.
  until sadb shell cmd overlay enable-exclusive --category \
    com.android.internal.systemui.navbar.threebutton 2>/dev/null; do
    sleep 2
    emulator_root
  done

  local reboot=0
  # Locale is a persistent property; it applies everywhere after a reboot.
  if [ "$(sadb shell getprop persist.sys.locale | tr -d '\r')" != "$SNAP_LOCALE" ]; then
    snap_log "switching the emulator to $SNAP_LOCALE"
    sadb shell setprop persist.sys.locale "$SNAP_LOCALE"
    reboot=1
  fi
  # Task snapshots off (static overlay in /product): the sign-in browser hides the app's task.
  if ! sadb shell cmd overlay list android | grep -q "$SNAP_OVERLAY_PKG"; then
    snap_log "installing the no-task-snapshots overlay"
    if sadb remount 2>&1 | grep -qi reboot; then # first time: verity is switched off, then reboot
      emulator_reboot
      sadb remount >/dev/null
    fi
    sadb push "$SNAP_CACHE/notasksnapshots.apk" /product/overlay/OwSnapNoTaskSnapshots.apk >/dev/null
    sadb shell chmod 644 /product/overlay/OwSnapNoTaskSnapshots.apk
    reboot=1
  fi
  [ "$reboot" = 1 ] && emulator_reboot


  # Chrome opens the Keycloak page directly, without its first-run screens.
  sadb shell "echo '_ --disable-fre --no-default-browser-check --no-first-run' > /data/local/tmp/chrome-command-line"
  sadb shell am set-debug-app --persistent com.android.chrome >/dev/null
}

emulator_reboot() {
  sadb reboot
  timeout 90 adb -s "$SNAP_SERIAL" wait-for-disconnect || true
  sadb wait-for-device
  emulator_root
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
  # Twice, a few seconds apart: right after boot the framework can still restart.
  until emulator_is_booted && emulator_services_up && sleep 3 && emulator_services_up; do sleep 1; done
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
  # Transition and animator scales always stay 1: React Native reports "reduce motion" when the
  # transition scale is 0, and the app's Reanimated entering animations then stay on their first
  # frame (blank, shifted Today sections). "off" only stops window animations; flows wait for the
  # app's animations to end before each shot. "on" keeps everything and catches animations mid-way.
  sadb shell settings put global auto_time 0
  sadb shell settings put global auto_time_zone 0
  sadb shell service call alarm 3 s16 "$SNAP_TZ" >/dev/null
  sadb shell setprop persist.sys.timezone "$SNAP_TZ"
  sadb shell settings put system font_scale "$scale"
  sadb shell settings put global window_animation_scale "$animv"
  sadb shell settings put global transition_animation_scale 1
  sadb shell settings put global animator_duration_scale 1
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

# emulator_screenshot <file.png>: taken on the host from the emulator's display, for manual checks
# (adb screencap aborts on this emulator, see emulator_boot).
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
