#!/usr/bin/env bash
# Tests servertaken 0004-0006 with fake docker/restic/curl/systemctl on PATH.
# Run: bash ops/servertaken/tests/backup.test.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
TASKS="$HERE/.."
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT

export DASHBOARD_ROOT="$WORK/root" FAKE_STATE="$WORK/state" BACKUP_ENV="$WORK/backup.env"
export DOCKER_DATA_ROOT="$WORK" CHECK_DISK_PATHS="$WORK" RESTIC_LOCK_FILE="$WORK/restic.lock"
STACK_DIR="$DASHBOARD_ROOT/hardlopen-test"
mkdir -p "$STACK_DIR/repo/ops" "$STACK_DIR/secrets" "$WORK/bin" "$FAKE_STATE"
for f in app_key db_superuser_password db_migrate_password db_app_password tunnel_token; do echo "s-$f" >"$STACK_DIR/secrets/$f"; done
echo 'image: postgres:17-alpine@sha256:0000000000000000000000000000000000000000000000000000000000000000' >"$STACK_DIR/repo/ops/compose.yaml"
echo STACK_NAME=hardlopen-test >"$STACK_DIR/.env"
echo APP_IMAGE=x >"$STACK_DIR/images.env"
echo geheim >"$WORK/restic-password"
cat >"$BACKUP_ENV" <<ENV
RESTIC_REPOSITORY=sftp:example:/repo
RESTIC_PASSWORD_FILE=$WORK/restic-password
BACKUP_PING_URL_TEST=https://ping.example/backup
RESTORE_PING_URL_TEST=https://ping.example/restore
CHECK_PING_URL_TEST=https://ping.example/check
BACKUP_PING_URL_PROD=https://ping.example/prod-backup
CHECK_PING_URL_PROD=https://ping.example/prod-check
ENV

# id -u must say root
cat >"$WORK/bin/id" <<'SH'
#!/usr/bin/env bash
echo 0
SH
cat >"$WORK/bin/curl" <<'SH'
#!/usr/bin/env bash
echo "${@: -1}" >>"$FAKE_STATE/pings"
SH
# Fake systemctl: honours the unit pattern (last argument) like the real list-units.
cat >"$WORK/bin/systemctl" <<'SH'
#!/usr/bin/env bash
pattern="${@: -1}"
while read -r unit rest; do
  [ -n "$unit" ] || continue
  # shellcheck disable=SC2053 # glob match is intended
  [[ "$unit" == $pattern ]] && echo "$unit $rest"
done <"$FAKE_STATE/failed_units" 2>/dev/null || true
SH
# Fake restic: a "snapshot" is a copy of the backed-up directory.
cat >"$WORK/bin/restic" <<'SH'
#!/usr/bin/env bash
[ ! -e "$FAKE_STATE/restic_down" ] || exit 1
case "$1" in
  snapshots)
    if [ -d "$FAKE_STATE/snap" ]; then echo "[{\"time\":\"2020-01-01T00:00:00Z\"},{\"time\":\"$(cat "$FAKE_STATE/snap_time" 2>/dev/null || date -u +%Y-%m-%dT%H:%M:%SZ)\"}]"; else echo '[]'; fi ;;
  backup) rm -rf "$FAKE_STATE/snap"; mkdir -p "$FAKE_STATE/snap"; cp -a "${@: -1}/." "$FAKE_STATE/snap/"; echo "$*" >"$FAKE_STATE/backup_args" ;;
  forget) echo "$*" >"$FAKE_STATE/forget_args" ;;
  restore)
    target=""; while [ $# -gt 0 ]; do [ "$1" = --target ] && target="$2"; shift; done
    # restic restores the full original path under --target
    mkdir -p "$target$DASHBOARD_ROOT/hardlopen-test/.backup-staging"; cp -a "$FAKE_STATE/snap/." "$target$DASHBOARD_ROOT/hardlopen-test/.backup-staging/" ;;
esac
SH
# Fake docker: compose exec pg_dump writes a dump; ps lists healthy containers; run/exec emulate postgres.
cat >"$WORK/bin/docker" <<'SH'
#!/usr/bin/env bash
args=" $* "
case "$1" in
  compose)
    if [[ "$args" == *" pg_dump "* ]]; then [ -e "$FAKE_STATE/emptydump" ] || echo PGDMP-data; exit 0; fi
    if [[ "$args" == *" pg_restore "* ]]; then cat >/dev/null; exit 0; fi
    if [[ "$args" == *"stream_socket_client"* ]]; then [ ! -e "$FAKE_STATE/ext_error" ] || exit 1; cat "$FAKE_STATE/ext_fail" 2>/dev/null; exit 0; fi
    if [[ "$args" == *" ps --all "* ]]; then cat "$FAKE_STATE/ps" 2>/dev/null || printf 'hardlopen-test-app-1 running 0 healthy\nhardlopen-test-migrate-1 exited 0 \nhardlopen-test-web-1 running 0 healthy\n'; exit 0; fi
    if [[ "$args" == *" ps --services "* ]]; then echo app; exit 0; fi
    if [[ "$args" == *"FROM failed_jobs"* ]]; then [ -e "$FAKE_STATE/failed_jobs_fail" ] && exit 2; cat "$FAKE_STATE/failed_jobs" 2>/dev/null || echo 0; exit 0; fi
    if [[ "$args" == *" logs "* ]]; then [ -e "$FAKE_STATE/logs_fail" ] && exit 1; cat "$FAKE_STATE/logs" 2>/dev/null; exit 0; fi
    exit 0 ;;
  run|rm) echo "$*" >>"$FAKE_STATE/docker_log"; exit 0 ;;
  exec)
    if [[ "$args" == *" pg_restore "* ]]; then cat >"$FAKE_STATE/restored"; exit 0; fi
    if [[ "$args" == *"count(*) from migrations"* ]]; then cat "$FAKE_STATE/migrations" 2>/dev/null || echo 5; exit 0; fi
    if [[ "$args" == *"count(*) from audit_log"* ]]; then echo 3; exit 0; fi
    if [[ "$args" == *"to_regclass"* || "$args" == *"set role app"* ]]; then echo t; exit 0; fi
    if [[ "$args" == *" psql -v ON_ERROR_STOP=1 "* ]]; then cat >"$FAKE_STATE/prep_sql"; exit 0; fi
    exit 0 ;;
esac
exit 0
SH
chmod +x "$WORK"/bin/*
export PATH="$WORK/bin:$PATH"
# CI runners can have a real pending reboot; the tests decide themselves.
export REBOOT_REQUIRED_FILE="$WORK/geen-flag"
run() { bash "$TASKS/$1" hardlopen-test >"$WORK/out" 2>&1; }
pass() { echo "ok - $*"; }
fail() { echo "not ok - $*"; cat "$WORK/out"; exit 1; }
lastping() { tail -n1 "$FAKE_STATE/pings"; }

# 0004 backup
run 0004-backup.sh || fail "backup"
[ "$(cat "$FAKE_STATE/snap/app.dump")" = PGDMP-data ] || fail "dump in snapshot"
[ -s "$FAKE_STATE/snap/secrets/app_key" ] && [ -s "$FAKE_STATE/snap/stack.env" ] || fail "secrets and env in snapshot"
grep -q -- '--tag hardlopen-test' "$FAKE_STATE/backup_args" || fail "tagged"
grep -q -- '--keep-daily 7' "$FAKE_STATE/forget_args" || fail "retention"
[ "$(lastping)" = https://ping.example/backup ] || fail "success ping"
[ ! -e "$STACK_DIR/.backup-staging" ] || fail "staging dir cleaned"
grep -q -- "$STACK_DIR/.backup-staging\$" "$FAKE_STATE/backup_args" || fail "fixed snapshot path"
pass "backup snapshots dump, secrets and env, applies retention and pings"

touch "$FAKE_STATE/emptydump"
if run 0004-backup.sh; then fail "empty dump must fail"; fi
[ "$(lastping)" = https://ping.example/backup/fail ] || fail "fail ping"
rm "$FAKE_STATE/emptydump"; pass "empty dump fails and pings /fail"

mv "$STACK_DIR/images.env" "$WORK/images.env.bak"
if run 0004-backup.sh; then fail "missing images.env must fail"; fi
grep -q 'images.env ontbreekt' "$WORK/out" || fail "images.env reason"; [ "$(lastping)" = https://ping.example/backup/fail ] || fail "images.env fail ping"
mv "$WORK/images.env.bak" "$STACK_DIR/images.env"; pass "missing images.env fails the backup instead of a silent incomplete snapshot"

mv "$BACKUP_ENV" "$WORK/b.env"
if run 0004-backup.sh; then fail "missing backup.env must fail"; fi
grep -q 'backup.env ontbreekt' "$WORK/out" || fail "clear message"
mv "$WORK/b.env" "$BACKUP_ENV"; pass "missing backup.env stops with a clear message"

# 0005 restore test
run 0005-hersteltest.sh || fail "restore test"
[ "$(cat "$FAKE_STATE/restored")" = PGDMP-data ] || fail "dump restored into container"
grep -q -- '--network none' "$FAKE_STATE/docker_log" || fail "throwaway container has no network"
grep -q 'ALTER SCHEMA public OWNER TO app_migrate' "$FAKE_STATE/prep_sql" || fail "roles prepared like production"
grep -q 'postgres:17-alpine@sha256:0000' "$FAKE_STATE/docker_log" || fail "same postgres image as compose"
grep -q '^rm -f -v hersteltest-' "$FAKE_STATE/docker_log" || fail "container and volume removed"
grep -q -- '--tmpfs /var/lib/postgresql/data' "$FAKE_STATE/docker_log" || fail "restored data on tmpfs"
[ "$(lastping)" = https://ping.example/restore ] || fail "restore ping"
pass "restore test restores into a throwaway container without network and pings"

rm "$FAKE_STATE/snap/secrets/app_key"
if run 0005-hersteltest.sh; then fail "missing secret must fail"; fi
[ "$(lastping)" = https://ping.example/restore/fail ] || fail "restore fail ping"
echo s >"$FAKE_STATE/snap/secrets/app_key"; pass "snapshot without a secret fails the restore test"

echo 0 >"$FAKE_STATE/migrations"
if run 0005-hersteltest.sh; then fail "empty schema must fail"; fi
rm "$FAKE_STATE/migrations"; pass "restored database without migrations fails"

# 0006 health
run 0006-gezondheid.sh || fail "healthy"
[ "$(lastping)" = https://ping.example/check ] || fail "check ping"
pass "healthy stack pings OK"

printf 'hardlopen-test-app-1 running 0 unhealthy\n' >"$FAKE_STATE/ps"
if run 0006-gezondheid.sh; then fail "unhealthy must fail"; fi
grep -q 'unhealthy' "$WORK/out" || fail "reason logged"; [ "$(lastping)" = https://ping.example/check/fail ] || fail "fail ping"
rm "$FAKE_STATE/ps"; pass "unhealthy container fails the check"

echo "overpass-api.de " >"$FAKE_STATE/ext_fail"
if run 0006-gezondheid.sh; then fail "no internet in the app must fail"; fi
grep -q 'app bereikt extern niet: overpass-api.de' "$WORK/out" || fail "external reason"
echo 'CHECK_EXTERNAL_HOSTS=off' >>"$BACKUP_ENV"
run 0006-gezondheid.sh || fail "CHECK_EXTERNAL_HOSTS=off turns the check off"
sed -i '/^CHECK_EXTERNAL_HOSTS=/d' "$BACKUP_ENV"; rm "$FAKE_STATE/ext_fail"
touch "$FAKE_STATE/ext_error"; if run 0006-gezondheid.sh; then fail "unverifiable external check must fail"; fi
grep -q 'niet te controleren' "$WORK/out" || fail "unverifiable reason"
rm "$FAKE_STATE/ext_error"; pass "an app container without internet fails the check"

printf 'hardlopen-test-app-1 running 0 starting\n' >"$FAKE_STATE/ps"
run 0006-gezondheid.sh || fail "starting must pass"
rm "$FAKE_STATE/ps"; pass "a container that is still starting does not fail the check"

echo 2 >"$FAKE_STATE/failed_jobs"
if run 0006-gezondheid.sh; then fail "failed jobs must fail"; fi
grep -q 'mislukte job' "$WORK/out" || fail "failed jobs reason"
rm "$FAKE_STATE/failed_jobs"; pass "failed queue jobs fail the check"

printf '[2026-12-06 10:00:00] production.ERROR: boom\n[2026-12-06 10:00:01] production.INFO: ok\n' >"$FAKE_STATE/logs"
if run 0006-gezondheid.sh; then fail "error logs must fail"; fi
grep -q '1 foutregel' "$WORK/out" || fail "error count reason"
echo 'CHECK_MAX_ERRORS=1' >>"$BACKUP_ENV"
run 0006-gezondheid.sh || fail "errors within CHECK_MAX_ERRORS must pass"
sed -i '/^CHECK_MAX_ERRORS=/d' "$BACKUP_ENV"; rm "$FAKE_STATE/logs"
pass "error lines in the app logs fail the check above CHECK_MAX_ERRORS"

echo 'CHECK_MAX_ERRORS=abc' >>"$BACKUP_ENV"
if run 0006-gezondheid.sh; then fail "invalid CHECK_MAX_ERRORS must fail"; fi
grep -q 'CHECK_MAX_ERRORS ongeldig' "$WORK/out" || fail "invalid CHECK_MAX_ERRORS reason"
sed -i '/^CHECK_MAX_ERRORS=/d' "$BACKUP_ENV"; pass "an invalid CHECK_MAX_ERRORS is reported as such"

touch "$FAKE_STATE/failed_jobs_fail" "$FAKE_STATE/logs_fail"
if run 0006-gezondheid.sh; then fail "unreadable failed_jobs and logs must fail"; fi
grep -q 'failed_jobs niet leesbaar' "$WORK/out" || fail "failed_jobs unreadable reason"
grep -q 'app-logs niet leesbaar' "$WORK/out" || fail "logs unreadable reason"
[[ "$(lastping)" == */fail ]] || fail "fail ping"
rm "$FAKE_STATE/failed_jobs_fail" "$FAKE_STATE/logs_fail"; pass "an unreachable database or failing compose logs is a problem, not skipped"

touch "$WORK/reboot-required"
if REBOOT_REQUIRED_FILE="$WORK/reboot-required" run 0006-gezondheid.sh; then fail "pending reboot must fail"; fi
grep -q 'herstart nodig' "$WORK/out" || fail "reboot reason"
REBOOT_REQUIRED_FILE="$WORK/geen-flag" run 0006-gezondheid.sh || fail "no flag must pass"
pass "a pending reboot after updates is reported"

printf 'hardlopen-test-app-1 running 0 healthy\nhardlopen-test-migrate-1 exited 1 \n' >"$FAKE_STATE/ps"
if run 0006-gezondheid.sh; then fail "failed migrate must fail"; fi
grep -q 'migrate-1: exited (exitcode 1)' "$WORK/out" || fail "migrate reason logged"
rm "$FAKE_STATE/ps"; pass "migrate container that exited with an error fails the check"

if CHECK_DISK_PATHS="$WORK/bestaat-niet" run 0006-gezondheid.sh; then fail "unknown disk must fail"; fi
grep -q 'onbekend' "$WORK/out" || fail "disk reason logged"; [ "$(lastping)" = https://ping.example/check/fail ] || fail "disk fail ping"
pass "unreadable disk path is reported and pings /fail"

echo 'hardlopen-backup@hardlopen-test.service loaded failed failed' >"$FAKE_STATE/failed_units"
if run 0006-gezondheid.sh; then fail "failed unit must fail"; fi
grep -q 'mislukte units: hardlopen-backup@' "$WORK/out" || fail "unit named"
rm "$FAKE_STATE/failed_units"; pass "failed systemd unit fails the check"

printf 'hardlopen-gezondheid@hardlopen-prod.service loaded failed failed\nhardlopen-backup@hardlopen-prod.service loaded failed failed\nhardlopen-gezondheid@hardlopen-test.service loaded failed failed\n' >"$FAKE_STATE/failed_units"
run 0006-gezondheid.sh || fail "other stack's units and own health check must not count"
rm "$FAKE_STATE/failed_units"; pass "units of the other stack and the health checks themselves are ignored"

date -u -d '-2 days' +%Y-%m-%dT%H:%M:%SZ >"$FAKE_STATE/snap_time"  # newest is 2 days old
if run 0006-gezondheid.sh; then fail "old backup must fail"; fi
grep -q 'laatste back-up is' "$WORK/out" || fail "age logged"
rm "$FAKE_STATE/snap_time"; pass "backup older than 36 hours fails the check"

echo 'geen-tijd' >"$FAKE_STATE/snap_time"
if run 0006-gezondheid.sh; then fail "unreadable time must fail"; fi
grep -q 'onleesbaar' "$WORK/out" || fail "unreadable reason"; [ "$(lastping)" = https://ping.example/check/fail ] || fail "unreadable fail ping"
rm "$FAKE_STATE/snap_time"; pass "unreadable snapshot time is reported and pings /fail"

mv "$FAKE_STATE/snap" "$FAKE_STATE/snap.bak"
if run 0006-gezondheid.sh; then fail "no backup at all must fail"; fi
grep -q 'geen back-up gevonden' "$WORK/out" || fail "no backup reason"; [ "$(lastping)" = https://ping.example/check/fail ] || fail "no backup fail ping"
mv "$FAKE_STATE/snap.bak" "$FAKE_STATE/snap"; pass "no backup at all is reported and pings /fail"

touch "$FAKE_STATE/restic_down"
if run 0006-gezondheid.sh; then fail "unreachable repo must fail"; fi
grep -q 'niet bereikbaar' "$WORK/out" || fail "clear reason"; ! grep -q 'geen back-up gevonden' "$WORK/out" || fail "no false reason"
rm "$FAKE_STATE/restic_down"; pass "unreachable repository is reported as such"

! grep -q 'prod-' "$FAKE_STATE/pings" || fail "test stack pinged a prod URL"
pass "ping URLs are per stack: hardlopen-test never pings the prod checks"
