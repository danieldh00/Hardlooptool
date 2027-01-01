#!/usr/bin/env bash
# What is open on the server, and doing it: one entrance to the server tasks (ADR 0035).
#
# The owner's gate on the Proxmox host sends this file over ssh to apps01 (on stdin, as root) with one action. It only does that
# with a commit that is merged into master and passed both Claude reviews. Actions:
#   status             read only: containers, app, version of ops/, timers, disk and memory. Exit 1 = something is wrong
#   openstaand-check   which tasks are open. Exit 10 = lines "  - NNN-name", exit 0 = nothing open. Changes nothing on the stacks
#   openstaand-run     does the tasks that are open now, in order; stops at the first one that fails
# By hand on the server, as root: TASKS_REF=<full commit> bash servertaken.sh status
#
# Environment: TASKS_REF (full commit on master the tasks belong to), BASE_DIR (default /opt/hardlopen).
#
# A new task = one id in TASKS plus two functions: open_<id with underscores> (0 = open, 1 = done, looks at the server itself and
# changes nothing) and run_<id with underscores>. There is no list of finished tasks: a task is done when the server says so.
# An id never changes meaning. Tasks the owner does not have to approve first are in ops/zonder-akkoord.txt.
set -euo pipefail

BASE_DIR="${BASE_DIR:-/opt/hardlopen}"
SYSTEMD_DIR="${SYSTEMD_DIR:-/etc/systemd/system}"
STACKS=(hardlopen-prod hardlopen-test)
# What of ops/ a stack really uses. Docs, tests and this file do not make a stack outdated.
OPS_PATHS=(ops/compose.yaml ops/compose.loopback.yaml ops/servertaken ops/systemd ':(exclude)ops/servertaken/tests')

TASKS=(
  001-ops-bijwerken
  002-bijwerken-vanuit-de-app
)

# Exit 2, not 1: for an open_ function 1 means "done".
die() { echo "FOUT: $*" >&2; exit 2; }
ok() { OK_COUNT=$((OK_COUNT + 1)); printf '  [ OK ] %s\n' "$*"; }
warn() { WARN_COUNT=$((WARN_COUNT + 1)); printf '  [WARN] %s\n' "$*"; }
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); printf '  [FOUT] %s\n' "$*"; }
OK_COUNT=0; WARN_COUNT=0; FAIL_COUNT=0

# The stacks that exist on this server.
stacks() {
  local stack
  for stack in "${STACKS[@]}"; do [[ ! -f "$BASE_DIR/$stack/.env" || ! -d "$BASE_DIR/$stack/repo/.git" ]] || echo "$stack"; done
}
repo_git() { local stack="$1"; shift; GIT_TERMINAL_PROMPT=0 git -C "$BASE_DIR/$stack/repo" "$@"; }

# ---------- 001: ops/ of a stack (compose, server tasks, units) at the commit of the tasks ----------
# Left behind while an update runs, so a run that failed halfway stays open although the checkout has moved already.
ops_marker() { echo "$BASE_DIR/$1/.ops-bijwerken"; }
# 0 = this stack has an older ops/ than TASKS_REF. Only fetches the commit, the checkout stays as it is.
ops_behind() {
  local stack="$1" code=0
  repo_git "$stack" cat-file -e "$TASKS_REF^{commit}" 2>/dev/null || repo_git "$stack" fetch --quiet origin master ||
    die "$stack: ophalen van de repo is mislukt"
  repo_git "$stack" cat-file -e "$TASKS_REF^{commit}" 2>/dev/null || die "$stack: commit ${TASKS_REF:0:10} staat niet op master"
  [[ ! -e "$(ops_marker "$stack")" ]] || return 0
  # Already at this commit or a newer one: never back.
  ! repo_git "$stack" merge-base --is-ancestor "$TASKS_REF" HEAD || return 1
  # Channel master brings ops/ up to date by itself (0002, every 15 minutes), once its checkout has that code.
  if grep -q '^IMAGE_CHANNEL=master$' "$BASE_DIR/$stack/.env" &&
    grep -q HARDLOOPEN_REPO_SYNCED "$BASE_DIR/$stack/repo/ops/servertaken/0002-stack-bijwerken.sh"; then return 1; fi
  repo_git "$stack" diff --quiet HEAD "$TASKS_REF" -- "${OPS_PATHS[@]}" || code=$?
  case "$code" in 0) return 1 ;; 1) return 0 ;; *) die "$stack: vergelijken met ${TASKS_REF:0:10} is mislukt" ;; esac
}
open_001_ops_bijwerken() {
  local stack found=1
  for stack in $(stacks); do if ops_behind "$stack"; then found=0; fi; done
  return "$found"
}
run_001_ops_bijwerken() {
  local stack target output
  for stack in $(stacks); do
    ops_behind "$stack" || continue
    echo "$stack: ops/ naar ${TASKS_REF:0:10} (servertaak 0003: nieuwste images, migraties, herstart, controle; anders terug)"
    target="$TASKS_REF"
    if repo_git "$stack" merge-base --is-ancestor "$TASKS_REF" HEAD; then target="$(repo_git "$stack" rev-parse HEAD)"; fi
    : >"$(ops_marker "$stack")"
    # 0002 (called by 0003) gives up quietly when the timer is updating right now: wait for that one, and do not take it for success.
    flock -w 900 "$BASE_DIR/$stack/.update.lock" true || { echo "FOUT: $stack: een andere update duurt te lang." >&2; return 1; }
    output="$(mktemp)"
    if ! bash "$BASE_DIR/$stack/repo/ops/servertaken/0003-repo-bijwerken.sh" "$stack" "$target" 2>&1 | tee "$output"; then rm -f "$output"; return 1; fi
    if grep -q 'andere update loopt al' "$output"; then
      rm -f "$output"; echo "FOUT: $stack: er liep net een andere update; start de taak opnieuw." >&2; return 1
    fi
    rm -f "$output" "$(ops_marker "$stack")"
  done
}

# ---------- 002: the button "Nu bijwerken" in the app (server task 0011) ----------
open_002_bijwerken_vanuit_de_app() {
  local stack
  for stack in $(stacks); do systemctl is-enabled --quiet "hardlopen-aanvraag@$stack.timer" 2>/dev/null || return 0; done
  return 1
}
run_002_bijwerken_vanuit_de_app() {
  local stack
  for stack in $(stacks); do bash "$BASE_DIR/$stack/repo/ops/servertaken/0011-update-aanvraag.sh" "$stack" --installeren; done
}

# ---------- status ----------
unit_state() { # <unit> <what> : a timer that is off is a remark, a last run that failed is an error
  local unit="$1" what="$2" service result
  service="${unit%.*}.service"
  if ! systemctl is-active --quiet "$unit" 2>/dev/null; then warn "$what staat uit ($unit)"; return; fi
  result="$(systemctl show "$service" -p Result --value 2>/dev/null || true)"
  if [[ -n "$result" && "$result" != success ]]; then fail "$what: de laatste keer mislukte ($service: $result)"; else ok "$what actief"; fi
}
stack_status() {
  local stack="$1" dir="$BASE_DIR/$1" service id state health restarts code web
  printf '\n== %s ==\n' "$stack"
  for service in db app queue scheduler web migrate cloudflared; do
    id="$(docker ps -aq --filter "label=com.docker.compose.project=$stack" --filter "label=com.docker.compose.service=$service" | head -n1)"
    if [[ -z "$id" ]]; then
      # cloudflared only runs here with its own tunnel.
      [[ "$service" == cloudflared ]] || fail "$service bestaat niet"
      continue
    fi
    read -r state code restarts health < <(docker inspect -f '{{.State.Status}} {{.State.ExitCode}} {{.RestartCount}} {{if .State.Health}}{{.State.Health.Status}}{{else}}-{{end}}' "$id") || true
    if [[ "$service" == migrate ]]; then
      if [[ "$state" == exited && "$code" == 0 ]]; then ok "migraties gedaan"; else fail "migraties: $state (code $code)"; fi
    elif [[ "$state" != running ]]; then fail "$service draait niet ($state)"
    elif [[ "$health" == unhealthy ]]; then fail "$service is ongezond"
    elif (( restarts > 0 )); then warn "$service draait, maar is $restarts keer herstart"
    else ok "$service draait"; fi
  done
  web="$(docker ps -q --filter "label=com.docker.compose.project=$stack" --filter "label=com.docker.compose.service=web" | head -n1)"
  if [[ -n "$web" ]] && docker exec "$web" wget -q -T 10 -O /dev/null http://127.0.0.1:8080/up 2>/dev/null; then ok "app antwoordt (/up)"; else fail "app antwoordt niet (/up)"; fi
  if [[ -s "$dir/images.failed.env" ]]; then fail "de laatste update is mislukt; die versie wordt overgeslagen tot er een nieuwere is"; fi
  if [[ -n "${TASKS_REF:-}" ]]; then
    code=0; (ops_behind "$stack") || code=$?
    case "$code" in
      0) warn "ops/ loopt achter (staat op $(repo_git "$stack" rev-parse --short=10 HEAD), nieuw is ${TASKS_REF:0:10})" ;;
      1) ok "ops/ is bij" ;;
      *) warn "niet te bepalen of ops/ bij is" ;;
    esac
  fi
  unit_state "hardlopen-update@$stack.timer" "automatisch bijwerken"
  unit_state "hardlopen-backup@$stack.timer" "back-up"
  unit_state "hardlopen-hersteltest@$stack.timer" "hersteltest"
  unit_state "hardlopen-gezondheid@$stack.timer" "gezondheidscheck"
}
show_status() {
  local stack used memory
  for stack in $(stacks); do stack_status "$stack"; done
  printf '\n== server ==\n'
  used="$(df -P "${DOCKER_DATA_ROOT:-/var/lib/docker}" 2>/dev/null | awk 'NR==2 { gsub("%", "", $5); print $5 }')" || true
  if [[ ! "$used" =~ ^[0-9]+$ ]]; then warn "schijfgebruik niet te bepalen"
  elif (( used > 80 )); then fail "schijf ${used}% vol (bijwerken stopt onder 20% vrij)"
  else ok "schijf ${used}% vol"; fi
  memory="$(free -m | awk '/^Mem:/ { print $7 }')"
  if (( ${memory:-0} < 300 )); then warn "weinig geheugen vrij: ${memory:-?} MB"; else ok "geheugen: $memory MB beschikbaar"; fi
  printf '\n%d in orde, %d waarschuwing(en), %d fout(en)\n' "$OK_COUNT" "$WARN_COUNT" "$FAIL_COUNT"
  (( FAIL_COUNT == 0 ))
}

# ---------- open tasks ----------
open_tasks() {
  local id code
  for id in "${TASKS[@]}"; do
    # In a subshell with its own exit code: a check that breaks must not count as "done".
    code=0; ("open_${id//-/_}") || code=$?
    case "$code" in
      0) echo "$id" ;;
      1) ;;
      *) return "$code" ;;
    esac
  done
}
check_open() {
  local open
  open="$(open_tasks)" || die "niet te bepalen wat er openstaat (zie hierboven)"
  if [[ -z "$open" ]]; then echo "Alle servertaken zijn gedaan. Niets te doen."; return 0; fi
  echo "Openstaande servertaken (uit commit ${TASKS_REF:0:10}):"
  while read -r id; do echo "  - $id"; done <<<"$open"
  return 10
}
run_open() {
  local open id code
  open="$(open_tasks)" || die "niet te bepalen wat er openstaat (zie hierboven)"
  # Only what was open at the start: the owner agreed to that list.
  for id in $open; do
    printf '\n== Taak %s ==\n' "$id"
    # A subshell without `if` around it keeps `set -e` working inside the task.
    set +e; (set -e; "run_${id//-/_}"); code=$?; set -e
    (( code == 0 )) || die "taak $id is mislukt; de taken erna zijn niet gedaan. Los de oorzaak op en start opnieuw."
    code=0; ("open_${id//-/_}") || code=$?
    (( code == 1 )) || die "taak $id is uitgevoerd, maar staat volgens de server nog open."
    echo "Taak $id gedaan."
  done
  printf '\nAlle servertaken zijn gedaan.\n'
}

main() {
  # This file itself may come in on stdin; a command that reads stdin would eat the rest of it.
  exec </dev/null
  [[ $(id -u) -eq 0 ]] || die "draai als root"
  local command
  for command in docker git flock systemctl; do command -v "$command" >/dev/null || die "'$command' ontbreekt"; done
  [[ -n "$(stacks)" ]] || die "geen stack gevonden in $BASE_DIR"
  export DASHBOARD_ROOT="$BASE_DIR" SYSTEMD_DIR
  [[ -z "${TASKS_REF:-}" || "$TASKS_REF" =~ ^[0-9a-f]{40}$ ]] || die "TASKS_REF moet een volledige commit-SHA zijn (40 tekens)"
  case "${1:-}" in
    status) show_status ;;
    openstaand-check | openstaand-run)
      [[ -n "${TASKS_REF:-}" ]] || die "TASKS_REF ontbreekt"
      if [[ "$1" == openstaand-check ]]; then check_open; else run_open; fi ;;
    *) die "gebruik: servertaken.sh status | openstaand-check | openstaand-run" ;;
  esac
}
# One block, so bash has read everything before main closes stdin.
{ main "$@"; exit $?; }
