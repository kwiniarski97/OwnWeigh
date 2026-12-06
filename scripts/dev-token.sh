#!/usr/bin/env bash
# Prints a dev access token for a user of the dev Keycloak realm (password grant, dev only).
# Usage: scripts/dev-token.sh alice
set -euo pipefail

user="${1:?usage: dev-token.sh <alice|bob|carol>}"
base="${KEYCLOAK_URL:-http://localhost:8080}/realms/weight-record/protocol/openid-connect/token"

response="$(curl -fsS "$base" \
  --data-urlencode grant_type=password \
  --data-urlencode client_id=weight-record-app \
  --data-urlencode "username=$user" \
  --data-urlencode password=dev-password \
  --data-urlencode 'scope=openid profile email groups')"
token="$(jq -er .access_token <<<"$response")" || { echo "no access_token in response" >&2; exit 1; }
printf '%s\n' "$token"
