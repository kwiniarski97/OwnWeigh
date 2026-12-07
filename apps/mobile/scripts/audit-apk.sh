#!/usr/bin/env bash
# Privacy audit of a built APK. Usage: audit-apk.sh <apk>
# Fails on banned SDK classes in the dex files, cleartext traffic, or permissions outside the allow-list.
set -uo pipefail

apk="${1:-}"
[ -f "$apk" ] || { echo "usage: $0 <apk>" >&2; exit 2; }

sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
bt=""
[ -n "$sdk" ] && bt="$(ls -d "$sdk"/build-tools/*/ 2>/dev/null | sort -V | tail -n 1)"
bt="${bt%/}"
aapt2="$bt/aapt2"
[ -x "$aapt2" ] || { echo "aapt2 not found: set ANDROID_HOME to an SDK with build-tools installed" >&2; exit 2; }
command -v unzip >/dev/null || { echo "unzip is required" >&2; exit 2; }

fail=0
bad() { echo "FAIL: $*"; fail=1; }

# 1. Banned SDKs: fail on classes DEFINED in any classes*.dex (dexdump "Class descriptor" lines), not on mere
# references, because expo-notifications keeps dangling type references to the Firebase classes it was built against.
dexdump="$bt/dexdump"
[ -x "$dexdump" ] || { echo "dexdump not found in $bt: install Android SDK build-tools" >&2; exit 2; }
banned_classes=(Lcom/google/firebase/ Lio/sentry/ Lexpo/modules/updates/ Lcom/google/android/gms/ads/)
banned_strings=(clients3.google.com)
dexes="$(unzip -Z1 "$apk" | grep -E '^classes[0-9]*\.dex$')"
[ -n "$dexes" ] || bad "no classes*.dex found in the APK"
tmp="$(mktemp)" && descriptors="$(mktemp)" && cls="$(mktemp)" || { echo "mktemp failed" >&2; exit 2; }
trap 'rm -f "$tmp" "$descriptors" "$cls"' EXIT
own_classes=0
for dex in $dexes; do
  # Extract first: piping into grep -q makes unzip die of SIGPIPE, which pipefail turns into a false "not found".
  unzip -p "$apk" "$dex" > "$tmp" || { echo "could not extract $dex" >&2; exit 2; }
  "$dexdump" "$tmp" > "$descriptors" 2>/dev/null || { echo "dexdump failed on $dex" >&2; exit 2; }
  # No descriptors at all means the scan is blind (format change, wrong tool): never pass silently.
  grep "Class descriptor" "$descriptors" > "$cls"
  [ -s "$cls" ] || { echo "no class descriptors found in $dex: dexdump output not understood" >&2; exit 2; }
  if grep -q -F "'Lpl/ownweigh/" "$cls"; then own_classes=1; fi
  for name in "${banned_classes[@]}"; do
    if grep -q -F "'$name" "$cls"; then
      bad "$dex defines classes under ${name%/}"
    fi
  done
  for name in "${banned_strings[@]}"; do
    if grep -a -q -F "$name" "$tmp"; then
      bad "$dex contains the string $name"
    fi
  done
done

[ "$own_classes" -eq 1 ] || bad "no class under Lpl/ownweigh/ found in the dex files: the scan did not see the app"

# 2. Cleartext traffic.
manifest="$("$aapt2" dump xmltree --file AndroidManifest.xml "$apk")"
if grep -i 'usesCleartextTraffic' <<<"$manifest" | grep -q -i 'true\|0xffffffff'; then
  bad "manifest allows cleartext traffic (usesCleartextTraffic true)"
fi

# 3. Permissions.
pkg="$("$aapt2" dump packagename "$apk")"
allowed=" android.permission.INTERNET android.permission.POST_NOTIFICATIONS android.permission.RECEIVE_BOOT_COMPLETED android.permission.VIBRATE android.permission.USE_EXACT_ALARM android.permission.SCHEDULE_EXACT_ALARM android.permission.ACCESS_NETWORK_STATE $pkg.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION "
while read -r perm; do
  [ -n "$perm" ] || continue
  case "$allowed" in
    *" $perm "*) ;;
    *) bad "permission not in the allow-list: $perm" ;;
  esac
done < <("$aapt2" dump permissions "$apk" | sed -n "s/^uses-permission[^:]*: name='\([^']*\)'.*/\1/p")

if [ "$fail" -eq 0 ]; then echo "AUDIT OK"; else echo "AUDIT FAILED"; exit 1; fi
