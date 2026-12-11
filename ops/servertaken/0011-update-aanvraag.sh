#!/usr/bin/env bash
# Servertaak 0011 — updateaanvragen uit de app uitvoeren (Instellingen > Versie en updates).
# Doel:      de app schrijft bij "Nu bijwerken" een rij met status pending in tabel update_requests. Deze taak
#            pakt die op, draait servertaak 0002 voor de stack en schrijft de uitkomst (done/failed + laatste
#            logregel) terug. De app krijgt dus nooit de docker-socket of rechten op de host; ze vraagt alleen.
#            Aanvragen ouder dan 30 minuten worden als niet opgepakt afgesloten.
# Gebruik:   sudo ops/servertaken/0011-update-aanvraag.sh <hardlopen-test|hardlopen-prod> [--installeren]
#            Draait elke minuut via hardlopen-aanvraag@<stack>.timer (ops/systemd/). Zonder aanvraag is het
#            één goedkope databasequery.
#            --installeren zet de systemd-units neer en activeert de timer (eenmalig per stack).
# Vereist:   root; docker, flock; draaiende stack (database bereikbaar), migratie 0017 toegepast.
# Idempotent: ja. Een tweede run tegelijk (of terwijl 0002 draait) wacht of doet niets.
# Terugdraaien: systemctl disable --now hardlopen-aanvraag@<stack>.timer
set -euo pipefail
source "$(dirname "$0")/lib.sh"

use_stack "${1:-}"
MODE="${2:-}"
[[ -z "$MODE" || "$MODE" == --installeren ]] || die "onbekende optie: $MODE (alleen --installeren)"
[ "$(id -u)" = 0 ] || die "draai als root"
require_cmd docker flock

SYSTEMD_DIR="${SYSTEMD_DIR:-/etc/systemd/system}"
UPDATE_TASK="${UPDATE_TASK:-$(dirname "$0")/0002-stack-bijwerken.sh}"

if [ "$MODE" = --installeren ]; then
  command -v systemctl >/dev/null 2>&1 || die "'systemctl' ontbreekt"
  install -m 0644 "$REPO_DIR/ops/systemd/hardlopen-aanvraag@.service" "$REPO_DIR/ops/systemd/hardlopen-aanvraag@.timer" "$SYSTEMD_DIR/"
  systemctl daemon-reload
  systemctl enable --now "hardlopen-aanvraag@$STACK.timer" >/dev/null
  log "timer hardlopen-aanvraag@$STACK.timer actief"
  exit 0
fi

[ -f "$STACK_DIR/images.env" ] || die "$STACK_DIR/images.env ontbreekt; draai eerst 0001 en 0002"
exec 8>"$STACK_DIR/.aanvraag.lock"
flock -n 8 || exit 0

# Callers without a heredoc/pipe must redirect stdin from /dev/null: `compose exec -T` forwards stdin.
# Reads the database as superuser inside the db container. A failing query (stack down, table not yet
# migrated) is not an error for a timer that runs every minute: try again next time.
sql() { compose exec -T db psql -U postgres -d app -v ON_ERROR_STOP=1 -qAt "$@"; }

sql -c "UPDATE update_requests SET status='failed', finished_at=now(), message='niet opgepakt door de server (timer niet actief?)' WHERE status='pending' AND requested_at < now() - interval '30 minutes'" </dev/null >/dev/null 2>&1 || exit 0
id="$(sql -c "SELECT id FROM update_requests WHERE status='pending' ORDER BY requested_at LIMIT 1" </dev/null 2>/dev/null)" || exit 0
[ -n "$id" ] || exit 0
[[ "$id" =~ ^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$ ]] || die "onverwacht id in update_requests: $id"

# Writes the outcome back. The stack is being restarted around this point, so retry a few times.
finish() {
  local status="$1" message="$2" i
  for i in 1 2 3 4 5 6; do
    printf '%s\n' "UPDATE update_requests SET status = :'st', message = :'msg', finished_at = now() WHERE id = :'id'::uuid;" |
      sql -v "st=$status" -v "msg=$message" -v "id=$id" >/dev/null 2>&1 && return 0
    sleep 5
  done
  log "waarschuwing: uitkomst van $id kon niet worden teruggeschreven" >&2
}

sql -c "UPDATE update_requests SET status='running', started_at=now() WHERE id='$id'::uuid" </dev/null >/dev/null || exit 0
log "updateaanvraag $id: start"

# 0002 gives up at once when another update holds its lock; wait for that one first, so a timer run
# that is busy right now does not make this request look successful.
flock -w 900 "$STACK_DIR/.update.lock" true || { finish failed "andere update duurde te lang"; die "andere update loopt nog"; }

out="$(mktemp)"; trap 'rm -f "$out"' EXIT
if bash "$UPDATE_TASK" "$STACK" >"$out" 2>&1; then status=done; else status=failed; fi
cat "$out"
# Last log line without the timestamp prefix, at most 300 characters.
message="$(grep -v '^[[:space:]]*$' "$out" | tail -n1 | sed -E 's/^\[[0-9TZ:-]+\] //' | cut -c1-300)"
finish "$status" "${message:-geen uitvoer}"
log "updateaanvraag $id: $status"
[ "$status" = done ]
