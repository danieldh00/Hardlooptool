#!/usr/bin/env bash
# Servertaak 0004 — versleutelde back-up van één stack naar de off-site restic-repository.
# Doel:      pg_dump van database `app` (custom format) plus secrets/, .env en images.env, als één
#            restic-snapshot met tag <stack>; daarna retentie (7 dagelijks, 4 wekelijks, 12 maandelijks).
# Gebruik:   sudo ops/servertaken/0004-backup.sh <hardlopen-test|hardlopen-prod>
#            Draait dagelijks via hardlopen-backup@<stack>.timer (ops/systemd/).
# Vereist:   root; restic, docker, curl; /etc/hardlopen/backup.env (ops/backup.env.example); stack draait.
# Duur:      seconden tot enkele minuten.
# Idempotent: elke run maakt een nieuwe snapshot; retentie ruimt oude op.
# Terugdraaien: niet nodig (alleen lezen op de stack). Herstellen: docs/INCIDENT.md.
set -euo pipefail
source "$(dirname "$0")/lib.sh"

use_stack "${1:-}"
[ "$(id -u)" = 0 ] || die "draai als root"
require_cmd docker restic curl flock
load_backup_env
exec 9>"$STACK_DIR/.backup.lock"
flock -n 9 || { log "andere back-up loopt al"; exit 0; }

# Fixed staging path: every snapshot has the same path (restic parent detection, --latest, and the
# restore paths in docs/INCIDENT.md). The flock above keeps runs from sharing it.
WORK="$STACK_DIR/.backup-staging"
rm -rf "$WORK"; mkdir -m 0700 "$WORK"
finish() { local rc=$?; rm -rf "$WORK"; [ "$rc" = 0 ] || ping_url "${BACKUP_PING_URL:-}" /fail; }
trap finish EXIT
# The dump lands on the host disk first; refuse when it is nearly full (the running database needs the room).
require_disk
require_disk "$STACK_DIR"
# images.env always exists (0001 creates it): without it a restore would not know which images ran.
# Checked before the dump, because compose itself would otherwise fail first with a vaguer message.
[ -s "$STACK_DIR/images.env" ] || die "images.env ontbreekt of is leeg; draai eerst 0002"

log "database dumpen"
compose exec -T db pg_dump -U postgres -d app --format=custom --no-owner >"$WORK/app.dump"
[ -s "$WORK/app.dump" ] || die "dump is leeg"
# A dump that pg_restore cannot list is not a backup.
compose exec -T db pg_restore --list <"$WORK/app.dump" >/dev/null || die "dump onleesbaar"

restic_repo_lock
restic snapshots --quiet >/dev/null 2>&1 || die "restic-repository niet bereikbaar of niet geïnitialiseerd (restic init)"

log "snapshot maken"
cp "$STACK_DIR/.env" "$WORK/stack.env"
cp "$STACK_DIR/images.env" "$WORK/images.env"
cp -a "$STACK_DIR/secrets" "$WORK/secrets"
restic backup --quiet --tag "$STACK" --host apps01 "$WORK" >/dev/null

log "retentie"
restic forget --quiet --tag "$STACK" --host apps01 --group-by host,tags \
  --keep-daily 7 --keep-weekly 4 --keep-monthly 12 --prune >/dev/null

log "klaar"
ping_url "${BACKUP_PING_URL:-}"
