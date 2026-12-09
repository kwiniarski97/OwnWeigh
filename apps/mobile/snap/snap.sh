#!/usr/bin/env bash
# Visual snapshots on the ow-snap emulator. See README.md next to this file.
#   snap.sh setup              one-time install of Maestro, the system image and the AVD
#   snap.sh run [flow]         full run, or one flow (reuses a warm emulator and stack)
#   snap.sh update             accept the last run as the new baselines
#   snap.sh down               stop the ow-snap emulator and stack (frees ports 8080 and 3000)
set -euo pipefail

SNAP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
for f in "$SNAP_DIR"/lib/*.sh; do
  # shellcheck source=/dev/null
  source "$f"
done
# A clock holder left behind by an interrupted run would keep setting the emulator's clock.
trap emulator_hold_clock_stop EXIT

cmd="${1:-run}"
shift || true

case "$cmd" in
  setup)
    snap_setup
    ;;
  device)
    # Hidden: boot and prepare the emulator, then print its state.
    snap_check_tools
    emulator_boot
    emulator_prepare "${1:-1.0}" "${2:-off}"
    emulator_report
    ;;
  run)
    if [ $# -gt 0 ]; then run_single "$1"; else run_full; fi
    ;;
  down)
    snap_log "stopping the ow-snap emulator and stack"
    emulator_kill
    stack_down
    rm -f "$SNAP_CACHE/warm.json"
    ;;
  update)
    "$SNAP_TSX" "$SNAP_DIR/diff/cli.ts" update
    ;;
  *)
    echo "usage: snap.sh setup | run [flow] | update | down" >&2
    exit 2
    ;;
esac
