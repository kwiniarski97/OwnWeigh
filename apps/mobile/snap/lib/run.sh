# Full and single-flow runs: passes, flows, warm state, compare.
# shellcheck shell=bash

# pnpm may hoist tsx to the root; take whichever copy exists.
SNAP_TSX="$SNAP_REPO/apps/mobile/node_modules/.bin/tsx"
[[ -x "$SNAP_TSX" ]] || SNAP_TSX="$SNAP_REPO/node_modules/.bin/tsx"
SNAP_FAILED_FLOWS=()

export MAESTRO_CLI_NO_ANALYTICS=1 MAESTRO_CLI_ANALYTICS_NOTIFICATION_DISABLED=true

# Area flows: flows/*.yaml without the _helpers, in name order.
area_flows() {
  local f
  for f in "$SNAP_DIR"/flows/*.yaml; do
    f="$(basename "$f" .yaml)"
    [[ "$f" == _* ]] || echo "$f"
  done
}

pass_scale() { case "$1" in font-*) echo "${1#font-}" ;; *) echo 1.0 ;; esac; }
pass_anim() { [ "$1" = anim ] && echo on || echo off; }

# maestro_flow <flow> <pass> [copy-shots:yes|no]: run one flow and copy its shots into out/<pass>/.
maestro_flow() {
  local flow="$1" pass="$2" copy="${3:-yes}" dir="$SNAP_CACHE/maestro/$2/$1" ok=0
  rm -rf "$dir"
  mkdir -p "$dir" "$SNAP_OUT_ROOT/$pass"
  snap_log "$pass: $flow"
  "$SNAP_MAESTRO" --device "$SNAP_SERIAL" test --test-output-dir "$dir" -e SNAP_PASS="$pass" \
    "$SNAP_DIR/flows/$flow.yaml" >"$dir/maestro.log" 2>&1 || ok=1
  if [ "$copy" = yes ]; then
    find "$dir" -path '*/takeScreenshot/*.png' -exec cp {} "$SNAP_OUT_ROOT/$pass/" \;
    # shellcheck disable=SC2086 # SNAP_LIVE_IDS is a word list
    "$SNAP_TSX" "$SNAP_DIR/diff/cli.ts" masks "$dir" "$SNAP_OUT_ROOT/$pass" $SNAP_LIVE_IDS || ok=1
  fi
  if [ "$ok" != 0 ]; then
    snap_log "FLOW FAILED: $flow ($pass), Maestro output: $dir"
    grep -E 'FAILED|Assertion|Element not found' "$dir/maestro.log" | head -n 3 >&2 || true
    SNAP_FAILED_FLOWS+=("$pass/$flow")
    # It may have stopped part-way (a deletion not undone, a filter left on), so the next single-flow
    # run must not reuse this app and stack.
    rm -f "$SNAP_CACHE/warm.json"
  fi
  return "$ok"
}

# Fresh setup: new stack and data, cleared app, real sign-in. <copy-sign-in-shots:yes|no>
run_fresh_setup() {
  local apk
  snap_check_tools
  stack_check_ports
  apk="$(build_apk)"
  emulator_boot
  stack_up_fresh
  (cd "$SNAP_REPO/apps/mobile" && SNAP_NOW_ISO="$SNAP_NOW_ISO" SNAP_USER="$SNAP_USER" \
    SNAP_PASSWORD="$SNAP_PASSWORD" "$SNAP_TSX" snap/fixture/load.ts)
  emulator_prepare 1.0 off
  app_install_fresh "$apk"
  maestro_flow _sign-in font-1.0 "$1" || {
    snap_log "sign-in failed; nothing else can run"
    return 1
  }
  write_warm
}

write_warm() {
  mkdir -p "$SNAP_CACHE"
  jq -n --arg apkHash "$(build_hash)" --arg stackId "$(stack_keycloak_id)" \
    '{apkHash: $apkHash, stackId: $stackId}' >"$SNAP_CACHE/warm.json"
}

# Prints why the warm state can't be reused, or nothing when it can.
warm_problem() {
  emulator_is_booted || { echo "emulator not running"; return; }
  [ -f "$SNAP_CACHE/warm.json" ] || { echo "no earlier run"; return; }
  stack_is_up || { echo "stack not running"; return; }
  [ "$(stack_keycloak_id)" = "$(jq -r .stackId "$SNAP_CACHE/warm.json")" ] ||
    { echo "stack was restarted"; return; }
  [ "$(app_installed_hash)" = "$(build_hash)" ] || { echo "app build changed"; return; }
  emulator_prepare 1.0 off
  emulator_set_clock
  emulator_touch_mode
  maestro_flow _home font-1.0 no >/dev/null 2>&1 || { echo "app not signed in"; return; }
}

# run_passes <passes> <flows...>
run_passes() {
  local passes="$1" pass flow
  shift
  for pass in $passes; do
    emulator_prepare "$(pass_scale "$pass")" "$(pass_anim "$pass")"
    for flow in "$@"; do
      if [ "$pass" = anim ] && [[ " $SNAP_ANIM_FLOWS " != *" $flow "* ]]; then continue; fi
      emulator_hold_clock_start
      emulator_touch_mode
      maestro_flow "$flow" "$pass" || true
      emulator_hold_clock_stop
    done
  done
}

# write_manifest <mode> <passes> <flows...>
write_manifest() {
  local mode="$1" passes="$2"
  shift 2
  # pass/flow pairs whose Maestro flow failed; snap:update refuses such a run.
  local failed_json
  failed_json="$(printf '%s\n' "${SNAP_FAILED_FLOWS[@]}" | jq -R . | jq -s 'map(select(. != ""))')"
  jq -n --arg mode "$mode" --arg passes "$passes" --argjson failed "$failed_json" --args \
    '{mode: $mode, flows: $ARGS.positional, passes: ($passes | split(" ")),
      lookOnlyPasses: ["anim"], failedFlows: $failed}' "$@" >"$SNAP_OUT_ROOT/run.json"
}

compare_and_exit() {
  local code=0
  "$SNAP_TSX" "$SNAP_DIR/diff/cli.ts" compare || code=$?
  if [ ${#SNAP_FAILED_FLOWS[@]} -gt 0 ]; then
    snap_log "failed flows: ${SNAP_FAILED_FLOWS[*]}"
    code=1
  fi
  snap_log "done in $((SECONDS / 60)) min $((SECONDS % 60)) s"
  exit "$code"
}

run_full() {
  local flows
  mapfile -t flows < <(area_flows)
  rm -rf "$SNAP_OUT_ROOT"
  mkdir -p "$SNAP_OUT_ROOT"
  run_fresh_setup yes
  run_passes "$SNAP_PASSES" "${flows[@]}"
  write_manifest full "$SNAP_PASSES" "${flows[@]}"
  compare_and_exit
}

run_single() {
  local flow="$1" problem passes="font-1.0 font-1.3"
  if [ ! -f "$SNAP_DIR/flows/$flow.yaml" ] || [[ "$flow" == _* ]]; then
    echo "unknown flow: $flow. Flows: $(area_flows | tr '\n' ' ')" >&2
    exit 2
  fi
  rm -rf "$SNAP_OUT_ROOT"
  mkdir -p "$SNAP_OUT_ROOT"
  snap_check_tools
  problem="$(warm_problem)"
  if [ -n "$problem" ]; then
    snap_log "warm state not usable ($problem), starting fresh"
    run_fresh_setup no
  else
    snap_log "reusing the running emulator, stack and signed-in app"
  fi
  run_passes "$passes" "$flow"
  write_manifest single "$passes" "$flow"
  compare_and_exit
}
