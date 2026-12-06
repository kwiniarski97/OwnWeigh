#!/usr/bin/env bash
# End-to-end smoke test against the running dev stack (docker compose -f docker-compose.dev.yml up -d --build).
# Needs curl, jq and node. Prints SMOKE OK on success.
set -euo pipefail

API="${API_URL:-http://localhost:3000}/api"
here="$(cd "$(dirname "$0")" && pwd)"

fail() { echo "SMOKE FAILED: $*" >&2; exit 1; }

# call <token> <method> <path> [json-body]  -> prints "<status>\n<body>"
call() {
  local token="$1" method="$2" path="$3" body="${4:-}"
  local args=(-sS -X "$method" -H "Authorization: Bearer $token" -w '\n%{http_code}')
  [[ -n "$body" ]] && args+=(-H 'Content-Type: application/json' -d "$body")
  curl "${args[@]}" "$API$path"
}
status_of() { tail -n1 <<<"$1"; }
body_of() { sed '$d' <<<"$1"; }
expect_status() { [[ "$(status_of "$1")" == "$2" ]] || fail "$3: expected HTTP $2, got $(status_of "$1")"; }

# Lowercase UUIDv7: 48-bit ms timestamp, version 7, variant 10xx.
uuid7() {
  node -e '
    const { randomBytes } = require("node:crypto");
    const b = randomBytes(16);
    let t = BigInt(Date.now());
    for (let i = 5; i >= 0; i--) { b[i] = Number(t & 0xffn); t >>= 8n; }
    b[6] = (b[6] & 0x0f) | 0x70;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = b.toString("hex");
    console.log([h.slice(0,8), h.slice(8,12), h.slice(12,16), h.slice(16,20), h.slice(20)].join("-"));
  '
}

echo "Getting tokens"
alice="$("$here/dev-token.sh" alice)"
bob="$("$here/dev-token.sh" bob)"
carol="$("$here/dev-token.sh" carol)"

r="$(call "$alice" GET /me)"; expect_status "$r" 200 "alice /me"
alice_id="$(body_of "$r" | jq -er .id)"
r="$(call "$bob" GET /me)"; expect_status "$r" 200 "bob /me"
bob_id="$(body_of "$r" | jq -er .id)"

echo "Alice pushes a weight entry"
entry_id="$(uuid7)"
now="$(( $(date +%s) * 1000 ))"
record="$(jq -nc --arg id "$entry_id" --arg owner "$alice_id" --argjson now "$now" '{
  id: $id, ownerId: $owner, createdAt: $now, updatedAt: $now, measuredAt: $now,
  weightKg: 82.5, note: null, entity: "weight_entries", deletedAt: null }')"
r="$(call "$alice" POST /sync/push "$(jq -nc --argjson rec "$record" '{records: [$rec]}')")"
expect_status "$r" 200 "push"
[[ "$(body_of "$r" | jq -r '.results[0].status')" == "accepted" ]] \
  || fail "push result not accepted: $(body_of "$r" | jq -c '.results[0] | {status, code}')"

echo "Alice looks up Bob and shares weight"
r="$(call "$alice" GET "/users/lookup?email=bob@example.test")"; expect_status "$r" 200 "lookup"
[[ "$(body_of "$r" | jq -r .id)" == "$bob_id" ]] || fail "lookup returned a different user than Bob"
r="$(call "$alice" POST /shares "$(jq -nc --arg id "$bob_id" '{recipientId: $id, categories: ["weight"]}')")"
expect_status "$r" 201 "create share"
share_id="$(body_of "$r" | jq -er .id)"

echo "Bob pulls and sees the entry"
r="$(call "$bob" GET "/sync/pull?since=0&limit=100")"; expect_status "$r" 200 "bob pull"
body_of "$r" | jq -e --arg id "$entry_id" --arg owner "$alice_id" \
  '[.records[] | select(.id == $id and .ownerId == $owner)] | length == 1' >/dev/null \
  || fail "Bob did not receive Alice's entry"
body_of "$r" | jq -e --arg owner "$alice_id" \
  '[.visibility[] | select(.ownerId == $owner and (.categories | index("weight")))] | length == 1' >/dev/null \
  || fail "Bob's visibility does not list Alice's weight share"

echo "Alice revokes; Bob's visibility is empty"
r="$(call "$alice" DELETE "/shares/$share_id")"; expect_status "$r" 204 "revoke share"
r="$(call "$bob" GET "/sync/pull?since=0&limit=100")"; expect_status "$r" 200 "bob pull after revoke"
body_of "$r" | jq -e '.visibility | length == 0' >/dev/null || fail "Bob still has visibility after revoke"

echo "Carol (not in the required group) is rejected"
r="$(call "$carol" GET /me)"; expect_status "$r" 403 "carol /me"
[[ "$(body_of "$r" | jq -r '.code // .error.code // empty')" == "FORBIDDEN_GROUP" ]] \
  || fail "carol: expected code FORBIDDEN_GROUP, got $(body_of "$r" | jq -c 'del(.message)')"

echo "SMOKE OK"
