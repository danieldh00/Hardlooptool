# Shared helpers for server tasks. Sourced, not executed.
# shellcheck shell=bash

DASHBOARD_ROOT="${DASHBOARD_ROOT:-/opt/hardlopen}"

log() { printf '[%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
die() { log "FOUT: $*" >&2; exit 1; }

# Validates the stack name and sets STACK_DIR, REPO_DIR, COMPOSE_FILE.
use_stack() {
  STACK="${1:-}"
  [[ "$STACK" =~ ^hardlopen-(test|prod)$ ]] || die "stacknaam moet hardlopen-test of hardlopen-prod zijn"
  STACK_DIR="$DASHBOARD_ROOT/$STACK"
  REPO_DIR="$STACK_DIR/repo"
  COMPOSE_FILE="$REPO_DIR/ops/compose.yaml"
  COMPOSE_OVERRIDES=()
}

require_cmd() { for c in "$@"; do command -v "$c" >/dev/null 2>&1 || die "'$c' ontbreekt"; done; }

# Creates a secret with the output of a command when missing or empty. Never overwrites an existing value.
secret() {
  local file="$STACK_DIR/secrets/$1"
  if [ -s "$file" ]; then log "geheim $1 bestaat al"; return; fi
  ( umask 077; eval "$2" >"$file" )
  # 0444 inside a 0700 directory: unreadable for other host users, readable for the container user.
  chmod 0444 "$file"
  log "geheim $1 aangemaakt"
}

# Creates an empty secret file when missing (compose requires the file; empty = feature off). Never overwrites.
optional_secret() {
  local file="$STACK_DIR/secrets/$1"
  [ -e "$file" ] && return 0
  ( umask 077; : >"$file" ); chmod 0444 "$file"
  log "lege plaatshouder secrets/$1 aangemaakt"
}

# Both stacks share one restic repository; `forget --prune` needs an exclusive repository lock, so
# backup/forget/restore of the two stacks are serialized host-wide (works with every restic version).
restic_repo_lock() {
  exec 8>"${RESTIC_LOCK_FILE:-/run/hardlopen-restic.lock}"
  flock -w 3600 8 || die "restic-repository al een uur bezet door een andere taak"
}

# Free space check: refuse to work with less than 20% free on the Docker data disk.
require_disk() {
  local path="${1:-${DOCKER_DATA_ROOT:-/var/lib/docker}}" free
  free=$(df -P "$path" 2>/dev/null | awk 'NR==2 { gsub("%", "", $5); print 100 - $5 }')
  [[ "$free" =~ ^[0-9]+$ ]] || die "kon vrije ruimte op $path niet bepalen"
  [ "$free" -ge 20 ] || die "minder dan 20% vrij op $path ($free%)"
}

# Reads one KEY from an env file without executing it (the file is never sourced).
env_get() {
  local key="$1" file="$2" line
  line="$(grep -E "^${key}=" "$file" | tail -n1)" || true
  line="${line#*=}"
  line="${line%\"}"; line="${line#\"}"
  printf '%s' "$line"
}

compose() {
  docker compose -f "$COMPOSE_FILE" "${COMPOSE_OVERRIDES[@]}" --env-file "$STACK_DIR/.env" --env-file "$STACK_DIR/images.env" "$@"
}

# Functional check after a deploy: asks the running stack (through the web container, like the tunnel does) for
# routes that must exist. A guest gets 401 on routes behind login, a missing route gives 404, so this catches
# routes that vanished in an update. Retries because containers can be healthy a moment before routes answer.
# Rows: "<expected status> <path>". Add a row when a main feature gets a route.
POST_DEPLOY_CHECKS='200 /up
200 /
204 /sanctum/csrf-cookie
401 /api/me
401 /api/sync
401 /api/watch/post-deploy-check.workout
401 /api/strava/status
401 /api/push/config
401 /api/agenda/status
401 /api/roads
401 /api/integrations/log
401 /api/system/version'
post_deploy_check() {
  local attempt want path out got
  local -a failed
  for attempt in 1 2 3; do
    failed=()
    while read -r want path; do
      out="$(compose exec -T web wget -S -qO /dev/null --header='Accept: application/json' "http://127.0.0.1:8080$path" 2>&1)" || true
      got="$(grep -oE 'HTTP/[0-9.]+ [0-9]+' <<<"$out" | tail -n1 | awk '{print $2}')"
      [ "$got" = "$want" ] || failed+=("$path: verwacht $want, kreeg ${got:-geen antwoord}")
    done <<<"$POST_DEPLOY_CHECKS"
    [ ${#failed[@]} -gt 0 ] || { log "functionele check ok ($(wc -l <<<"$POST_DEPLOY_CHECKS") routes)"; return 0; }
    [ "$attempt" = 3 ] || sleep "${POST_DEPLOY_RETRY_SLEEP:-5}"
  done
  local f
  for f in "${failed[@]}"; do log "functionele check mislukt: $f"; done
  return 1
}

# Host-wide settings for backups and monitoring (never in the repo): /etc/hardlopen/backup.env, mode 0600.
# Template: ops/backup.env.example. Exports RESTIC_* and provider variables for restic.
BACKUP_ENV="${BACKUP_ENV:-/etc/hardlopen/backup.env}"
load_backup_env() {
  [ -f "$BACKUP_ENV" ] || die "$BACKUP_ENV ontbreekt (sjabloon: ops/backup.env.example)"
  local key value
  for key in RESTIC_REPOSITORY RESTIC_PASSWORD_FILE AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY \
    B2_ACCOUNT_ID B2_ACCOUNT_KEY DOCKER_DATA_ROOT CHECK_DISK_PATHS CHECK_MAX_ERRORS CHECK_EXTERNAL_HOSTS; do
    value="$(env_get "$key" "$BACKUP_ENV")"
    [ -z "$value" ] || export "$key=$value"
  done
  # Ping URLs are per stack (…_TEST / …_PROD): with one shared check, a success of one stack would hide
  # a failure of the other.
  local suffix="${STACK#hardlopen-}"; suffix="${suffix^^}"
  for key in BACKUP_PING_URL RESTORE_PING_URL CHECK_PING_URL; do
    value="$(env_get "${key}_${suffix}" "$BACKUP_ENV")"
    [ -z "$value" ] || export "$key=$value"
  done
  [ -n "${RESTIC_REPOSITORY:-}" ] || die "RESTIC_REPOSITORY ontbreekt in $BACKUP_ENV"
  [ -s "${RESTIC_PASSWORD_FILE:-}" ] || die "RESTIC_PASSWORD_FILE ontbreekt of is leeg"
}

# Dead man's switch: ping <url> on success, <url>/fail on failure. A missing ping also raises an alarm
# at the ping service, so a task that never runs is noticed too. No URL = no ping.
ping_url() {
  local url="$1" suffix="${2:-}"
  [ -n "$url" ] || return 0
  curl -fsS -m 10 --retry 3 -o /dev/null "$url$suffix" || log "ping naar monitoring mislukt"
}
