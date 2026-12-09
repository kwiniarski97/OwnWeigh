# The dev-variant release APK (JS bundled in, no Metro), cached by a hash of the app's sources.
# shellcheck shell=bash

# Hash of everything that goes into the APK: the mobile app (without snap/ and test/), the shared
# package, and the lockfile.
build_hash() {
  (
    cd "$SNAP_REPO"
    {
      git ls-files -co --exclude-standard apps/mobile packages/shared |
        grep -Ev '^apps/mobile/(snap|test)/'
      echo pnpm-lock.yaml
    } | sort | while IFS= read -r f; do
      [ -f "$f" ] && printf '%s  %s\n' "$(sha256sum <"$f" | cut -c1-64)" "$f"
    done | sha256sum | cut -c1-16
  )
}

build_apk() {
  local hash apk
  hash="$(build_hash)"
  apk="$SNAP_CACHE/app-$hash.apk"
  if [ ! -f "$apk" ]; then
    snap_log "building the dev-variant APK ($hash), this takes several minutes; log: $SNAP_CACHE/build.log"
    mkdir -p "$SNAP_CACHE"
    (
      set -e # a command substitution turns errexit off; a failed prebuild must stop the build
      cd "$SNAP_REPO/apps/mobile"
      export EXPO_NO_TELEMETRY=1 APP_VARIANT=development
      pnpm exec expo prebuild --clean -p android
      cd android
      ./gradlew assembleRelease -PreactNativeArchitectures=x86_64
    ) >"$SNAP_CACHE/build.log" 2>&1 || {
      snap_log "the APK build failed, see $SNAP_CACHE/build.log"
      return 1
    }
    find "$SNAP_CACHE" -maxdepth 1 -name 'app-*.apk' -delete
    cp "$SNAP_REPO/apps/mobile/android/app/build/outputs/apk/release/app-release.apk" "$apk"
  fi
  echo "$apk"
}

# app_install_fresh <apk>: install, clear all app data, allow notifications, remember the APK hash.
app_install_fresh() {
  local apk="$1" hash
  hash="$(basename "$apk" .apk)"
  hash="${hash#app-}"
  sadb install -r "$apk" >/dev/null
  sadb shell pm clear "$SNAP_APP_ID" >/dev/null
  sadb shell pm grant "$SNAP_APP_ID" android.permission.POST_NOTIFICATIONS
  sadb shell "echo $hash > /data/local/tmp/ow-snap-apk-hash"
}

app_installed_hash() {
  sadb shell cat /data/local/tmp/ow-snap-apk-hash 2>/dev/null | tr -d '\r'
}
