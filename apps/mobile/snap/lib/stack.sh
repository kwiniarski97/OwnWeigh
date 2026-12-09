# The throwaway ow-snap stack (Keycloak + server) with its own data folder.
# shellcheck shell=bash

SNAP_COMPOSE=(docker compose -p ow-snap -f "$SNAP_DIR/docker-compose.yml")

stack_running_services() {
  "${SNAP_COMPOSE[@]}" ps --status running --format '{{.Service}} {{.Health}}' 2>/dev/null
}

stack_is_up() {
  local ps
  ps="$(stack_running_services)"
  grep -q '^keycloak healthy$' <<<"$ps" && grep -q '^server healthy$' <<<"$ps"
}

stack_keycloak_id() {
  "${SNAP_COMPOSE[@]}" ps -q keycloak 2>/dev/null
}

stack_ports_in_use() {
  ss -ltnH | awk '{print $4}' | grep -Eq '^(127\.0\.0\.1|0\.0\.0\.0|\[::\]|\[::1\]|\*):(8080|3000)$'
}

stack_check_ports() {
  [ -n "$(stack_running_services)" ] && return 0 # the ports are ours
  if stack_ports_in_use; then
    cat >&2 <<'MSG'
Ports 8080/3000 are in use (is the dev stack running?). Stop it with:
  docker compose -f docker-compose.dev.yml down
then run pnpm snap again. Nothing was changed.
MSG
    return 1
  fi
}

stack_down() {
  "${SNAP_COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$SNAP_DIR/.stack/data"
}

stack_up_fresh() {
  snap_log "starting a fresh ow-snap stack"
  "${SNAP_COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1
  rm -rf "$SNAP_DIR/.stack/data"
  mkdir -p "$SNAP_DIR/.stack/data"
  "${SNAP_COMPOSE[@]}" up -d --build --wait >"$SNAP_CACHE/stack.log" 2>&1 || {
    snap_log "the ow-snap stack did not start, see $SNAP_CACHE/stack.log"
    return 1
  }
  local i
  for i in $(seq 1 60); do
    curl -fsS http://localhost:3000/api/health >/dev/null 2>&1 && return 0
    sleep 1
  done
  snap_log "the server never answered /api/health"
  return 1
}
