#!/usr/bin/env bash
# Prints the next release version (X.Y.Z, no "v") for HEAD from the Conventional Commit subjects and bodies
# since the latest vX.Y.Z tag reachable from HEAD. Prints nothing if there is nothing to release.
#
#   "feat!: ..." / "fix(x)!: ..." / "BREAKING CHANGE" in a body  -> major
#   "feat: ..." / "feat(x): ..."                                 -> minor
#   anything else                                                -> patch
#
# With no tag yet, the first release is 0.1.0 (the app's default version).
# Usage: scripts/next-version.sh [rev]   (default HEAD)
set -euo pipefail

rev="${1:-HEAD}"
last="$(git describe --tags --abbrev=0 --match 'v[0-9]*.[0-9]*.[0-9]*' "$rev" 2>/dev/null || true)"

if [ -z "$last" ]; then
  echo 0.1.0
  exit 0
fi

if [ "$(git rev-list -n1 "$last")" = "$(git rev-parse "$rev^{commit}")" ]; then
  exit 0 # HEAD is already released
fi

v="${last#v}"
if ! [[ "$v" =~ ^([0-9]+)\.([0-9]+)\.([0-9]+)$ ]]; then
  echo "latest tag $last is not vMAJOR.MINOR.PATCH" >&2
  exit 1
fi
major=$((10#${BASH_REMATCH[1]})) minor=$((10#${BASH_REMATCH[2]})) patch=$((10#${BASH_REMATCH[3]}))

log="$(git log --format='%s%n%b%n--end--' "$last..$rev")"
if grep -qE '^[a-z]+(\([^)]*\))?!:|^BREAKING[ -]CHANGE:' <<<"$log"; then
  echo "$((major + 1)).0.0"
elif grep -qE '^feat(\([^)]*\))?:' <<<"$log"; then
  echo "$major.$((minor + 1)).0"
else
  echo "$major.$minor.$((patch + 1))"
fi
