#!/usr/bin/env bash
# Servertaak 0005 — hersteltest: de laatste back-up van een stack echt terugzetten in een wegwerpdatabase.
# Doel:      bewijzen dat de back-up bruikbaar is: snapshot terughalen, controleren dat geheimen erin
#            zitten, dump terugzetten in een losse PostgreSQL-container zonder netwerk en het schema
#            controleren (migrations, users, audit_log). De live stack wordt niet aangeraakt.
# Gebruik:   sudo ops/servertaken/0005-hersteltest.sh <hardlopen-test|hardlopen-prod>
#            Draait wekelijks via hardlopen-hersteltest@<stack>.timer (ops/systemd/).
# Vereist:   root; restic, docker, curl; /etc/hardlopen/backup.env; minstens één snapshot (0004).
# Duur:      ongeveer een minuut.
# Idempotent: ja; alles komt in een tijdelijke map en container die altijd worden opgeruimd.
set -euo pipefail
source "$(dirname "$0")/lib.sh"

use_stack "${1:-}"
[ "$(id -u)" = 0 ] || die "draai als root"
require_cmd docker restic curl flock
load_backup_env
require_disk

WORK="$(mktemp -d "$STACK_DIR/.restore.XXXXXX")"
CONTAINER="hersteltest-$STACK-$$"
finish() {
  local rc=$?
  docker rm -f -v "$CONTAINER" >/dev/null 2>&1 || true
  rm -rf "$WORK"
  [ "$rc" = 0 ] || ping_url "${RESTORE_PING_URL:-}" /fail
}
trap finish EXIT
chmod 0700 "$WORK"

# Same PostgreSQL image (digest) as the stack itself.
PG_IMAGE="$(grep -Eo 'postgres:[^ ]+@sha256:[0-9a-f]{64}' "$COMPOSE_FILE" | head -n1)"
[ -n "$PG_IMAGE" ] || die "PostgreSQL-image niet gevonden in $COMPOSE_FILE"

log "laatste snapshot terughalen"
restic_repo_lock
restic restore latest --quiet --tag "$STACK" --host apps01 --target "$WORK" >/dev/null
# Same path as the restore procedure in docs/INCIDENT.md (0004 uses a fixed staging directory).
SNAP_DIR="$WORK$STACK_DIR/.backup-staging"
DUMP="$SNAP_DIR/app.dump"
[ -s "$DUMP" ] || die "app.dump ontbreekt in de snapshot ($DUMP)"
for f in app_key db_superuser_password db_migrate_password db_app_password; do
  [ -s "$SNAP_DIR/secrets/$f" ] || die "geheim $f ontbreekt in de snapshot"
done
[ -s "$SNAP_DIR/stack.env" ] || die "stack.env ontbreekt in de snapshot"
[ -s "$SNAP_DIR/images.env" ] || die "images.env ontbreekt in de snapshot"

log "terugzetten in wegwerpcontainer"
# tmpfs: the restored production data never touches disk (and leaves no anonymous volume behind).
docker run -d --name "$CONTAINER" --network none --tmpfs /var/lib/postgresql/data -e POSTGRES_PASSWORD=hersteltest \
  -e POSTGRES_DB=app "$PG_IMAGE" >/dev/null
# Over TCP: during init the image runs a temporary socket-only server, which must not count as ready.
for _ in $(seq 1 30); do
  docker exec "$CONTAINER" pg_isready -h 127.0.0.1 -U postgres -d app >/dev/null 2>&1 && break
  sleep 2
done
docker exec "$CONTAINER" pg_isready -h 127.0.0.1 -U postgres -d app >/dev/null || die "wegwerpdatabase start niet"
# Same roles and ownership as production (ops/docker/db/10-roles.sh), so the dump's GRANTs to `app`
# apply and the restore follows the exact procedure from docs/INCIDENT.md.
docker exec -i "$CONTAINER" psql -v ON_ERROR_STOP=1 -U postgres -d app >/dev/null <<'SQL'
CREATE ROLE app_migrate NOLOGIN;
CREATE ROLE app NOLOGIN;
ALTER DATABASE app OWNER TO app_migrate;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
ALTER SCHEMA public OWNER TO app_migrate;
GRANT USAGE ON SCHEMA public TO app;
ALTER DEFAULT PRIVILEGES FOR ROLE app_migrate IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app;
ALTER DEFAULT PRIVILEGES FOR ROLE app_migrate IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO app;
ALTER DEFAULT PRIVILEGES FOR ROLE app_migrate IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO app;
SQL
docker exec -i "$CONTAINER" pg_restore -U postgres -d app --no-owner --role=app_migrate --exit-on-error <"$DUMP"

query() { docker exec "$CONTAINER" psql -U postgres -d app -tAc "$1"; }
migrations="$(query 'select count(*) from migrations')"
[[ "$migrations" =~ ^[0-9]+$ ]] && [ "$migrations" -gt 0 ] || die "geen migraties in de teruggezette database"
for table in users audit_log sessions; do
  [ "$(query "select to_regclass('public.$table') is not null")" = t ] || die "tabel $table ontbreekt"
done

# The app role must be able to read again (privileges came back with the dump).
[ "$(query 'set role app; select count(*) >= 0 from users')" = t ] || die "rol app kan users niet lezen"

log "hersteltest geslaagd ($migrations migraties, $(query 'select count(*) from audit_log') auditregels)"
ping_url "${RESTORE_PING_URL:-}"
