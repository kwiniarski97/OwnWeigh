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

# 1. Banned classes. The dex string table stores class names as Lcom/google/firebase/...;, so look for both forms.
banned=(com.google.firebase io.sentry Lexpo/modules/updates/ com.google.android.gms.ads clients3.google.com)
dexes="$(unzip -Z1 "$apk" | grep -E '^classes[0-9]*\.dex$')"
[ -n "$dexes" ] || bad "no classes*.dex found in the APK"
tmp="$(mktemp)"; trap 'rm -f "$tmp"' EXIT
for dex in $dexes; do
  # Extract first: piping into grep -q makes unzip die of SIGPIPE, which pipefail turns into a false "not found".
  unzip -p "$apk" "$dex" > "$tmp"
  for name in "${banned[@]}"; do
    slash="${name//./\/}"
    if grep -a -q -F -e "$name" -e "$slash" "$tmp"; then
      bad "$dex contains $name"
    fi
  done
done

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
