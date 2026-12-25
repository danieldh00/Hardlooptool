#!/usr/bin/env bash
# Smoke test of the full stack (CI job `images`, or locally): starts ops/compose.yaml with throwaway
# secrets and checks the chain web -> app -> db, security headers, noindex, the database roles, the mail queue and
# the full sign-in flow (account, login, logout) through Caddy.
# The main run uses compose.yaml alone (own/shared topology); at the end web is recreated with
# compose.loopback.yaml, so the only host port (TUNNEL_MODE=loopback) is tested for real too.
# Usage: ops/smoke-test.sh <app-image> <web-image>
set -euo pipefail

APP_IMAGE="$1" WEB_IMAGE="$2"
OPS="$(cd "$(dirname "$0")" && pwd)"
WORK="$(mktemp -d)"
export STACK_NAME="smoke-$$" APP_IMAGE WEB_IMAGE SECRETS_DIR="$WORK/secrets"
export APP_URL=http://localhost APP_DOMAIN=localhost WEB_LOOPBACK_PORT="${WEB_LOOPBACK_PORT:-18099}"

mkdir -m 700 "$SECRETS_DIR"
printf 'base64:%s' "$(head -c 32 /dev/urandom | base64)" >"$SECRETS_DIR/app_key"
for s in db_superuser_password db_migrate_password db_app_password tunnel_token graph_client_secret; do head -c 24 /dev/urandom | base64 | tr -d '/+=' >"$SECRETS_DIR/$s"; done
chmod 444 "$SECRETS_DIR"/*

compose() { docker compose -f "$OPS/compose.yaml" "$@"; }
compose_loopback() { docker compose -f "$OPS/compose.yaml" -f "$OPS/compose.loopback.yaml" "$@"; }
# The base config (TUNNEL_MODE own/shared) must never publish a host port; only the loopback override may.
base_config="$(docker compose -f "$OPS/compose.yaml" config --format json)"
if grep -q '"published"' <<<"$base_config"; then
  echo "SMOKE FAIL: compose.yaml publishes a host port" >&2; exit 1
fi
cleanup() {
  status=$?
  if [ $status -ne 0 ]; then compose logs --no-color --tail=80 || true; fi
  compose_loopback down -v --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$WORK"
  exit $status
}
trap cleanup EXIT

fail() { echo "SMOKE FAIL: $*" >&2; exit 1; }
ok() { echo "ok - $*"; }

compose up -d --wait --wait-timeout 180
ok "stack is up and healthy"

get() { compose exec -T web wget -S -qO- "http://127.0.0.1:8080$1" 2>&1; }

out="$(get /up)" || fail "/up"
ok "/up through Caddy and PHP-FPM"
compose exec -T web wget -q -O /dev/null "http://$STACK_NAME-web:8080/up" || fail "tunnel alias $STACK_NAME-web"
ok "tunnel alias $STACK_NAME-web (shared cloudflared)"
grep -qi 'x-robots-tag: noindex, nofollow' <<<"$out" || fail "X-Robots-Tag noindex missing"
grep -qi "content-security-policy: default-src 'self'" <<<"$out" || fail "CSP missing"
grep -qi 'x-frame-options: DENY' <<<"$out" || fail "X-Frame-Options missing"
ok "security headers and noindex"

# Capture first, then grep: `get | grep -q` can fail under pipefail when grep exits early (SIGPIPE).
expect() { local body; body="$(get "$1")" || fail "$3"; grep -qi -- "$2" <<<"$body" || fail "$3"; }
expect /up 'Application up' "/up"
ok "/up"
expect / '<div id="root"' "SPA index.html"
expect /some/client/route '<div id="root"' "SPA history fallback"
ok "SPA and history fallback"
index="$(get /)" || fail "SPA index.html"
asset="$(grep -oE '/assets/[A-Za-z0-9_.-]+\.js' <<<"$index" | head -n1)" || fail "no script in index.html"
expect "$asset" 'cache-control: public, max-age=31536000, immutable' "$asset is cached"
if get /assets/missing-00000000.js >/dev/null; then fail "a missing asset must be a 404, not index.html"; fi
ok "assets are cached, a missing one is a 404"
expect /robots.txt 'Disallow: /' "robots.txt"
ok "robots.txt disallows all"
psql_as() { compose exec -T db psql -v ON_ERROR_STOP=1 -qtA -U "$1" -d app -c "$2"; }
[ "$(psql_as postgres "SELECT count(*) FROM pg_roles WHERE rolname IN ('app','app_migrate') AND (rolsuper OR rolcreaterole OR rolcreatedb)")" = 0 ] ||
  fail "app roles have elevated rights"
psql_as app 'SELECT count(*) FROM migrations' >/dev/null || fail "app cannot read tables"
# Default privileges must give app DML on tables that app_migrate created (sessions, cache, jobs).
psql_as app "INSERT INTO cache (key, value, expiration) VALUES ('smoke', 'x', 0); UPDATE cache SET value = 'y' WHERE key = 'smoke'; DELETE FROM cache WHERE key = 'smoke'" >/dev/null ||
  fail "app cannot write rows"
if psql_as app 'CREATE TABLE smoke_should_fail (id int)' >/dev/null 2>&1; then fail "app can create tables"; fi
if psql_as app 'DROP TABLE migrations' >/dev/null 2>&1; then fail "app can drop tables"; fi
# Audit log is append-only for app (migration 0006).
psql_as app "INSERT INTO audit_log (id, event, occurred_at) VALUES (gen_random_uuid(), 'smoke', now())" >/dev/null ||
  fail "app cannot write audit_log"
if psql_as app "UPDATE audit_log SET event = 'x'" >/dev/null 2>&1; then fail "app can update audit_log"; fi
if psql_as app 'DELETE FROM audit_log' >/dev/null 2>&1; then fail "app can delete audit_log"; fi
ok "database roles: app has DML only, nobody is superuser, audit_log append-only"

# Default mail setup (log mailer, no MAIL_FROM_ADDRESS): a queued mail must be processed, not end in failed_jobs.
compose exec -T queue php artisan mail:test smoke@example.test >/dev/null || fail "mail:test failed"
for _ in $(seq 1 20); do [ "$(psql_as postgres 'SELECT count(*) FROM jobs')" = 0 ] && break; sleep 1; done
[ "$(psql_as postgres 'SELECT count(*) FROM jobs')" = 0 ] || fail "queued mail was not processed"
[ "$(psql_as postgres 'SELECT count(*) FROM failed_jobs')" = 0 ] || fail "queued mail failed (see failed_jobs)"
ok "queued mail is processed by the queue worker with the default log mailer"

# Full sign-in flow through Caddy as a browser would do it (audit M0-07). curl runs in its own container on the
# internal `web` network; the URL uses host "localhost" so curl sends the Secure session cookies over plain HTTP
# (localhost is a secure context) and Sanctum treats the request as stateful (SANCTUM_STATEFUL_DOMAINS=localhost).
CURL_IMAGE=curlimages/curl:8.23.0@sha256:3fb7e13e5d179a845c97d78204f3f1064d1907037f26a3ebf91710571151fd93
mkdir -m 777 "$WORK/jar"
OWNER=gebruiker@example.test OWNER_PW="smoke-$(head -c 12 /dev/urandom | base64 | tr -d '/+=')"
# Runs in `queue`: a Laravel service with egress, so the HIBP check of the password really runs.
printf '%s\n' "$OWNER_PW" | compose exec -T queue php artisan auth:create-user "$OWNER" --password-stdin >/dev/null ||
  fail "auth:create-user"
if printf '%s\n' "$OWNER_PW" | compose exec -T queue php artisan auth:create-user "$OWNER" --password-stdin >/dev/null 2>&1; then
  fail "a duplicate account could be created"
fi
ok "account created via the CLI"

# api <method> <path> [json]: prints the body, then the status code on the last line.
api() {
  local xsrf
  xsrf="$(awk '$6 == "XSRF-TOKEN" { print $7 }' "$WORK/jar/cookies" 2>/dev/null || true)"
  xsrf="$(printf '%b' "${xsrf//%/\\x}")" # URL-decode (the cookie value is percent-encoded)
  docker run --rm --network "${STACK_NAME}_web" -v "$WORK/jar:/jar" "$CURL_IMAGE" -sS \
    --connect-to localhost:80:web:8080 -b /jar/cookies -c /jar/cookies \
    -H 'Accept: application/json' -H 'Content-Type: application/json' \
    -H 'Origin: http://localhost' -H 'Referer: http://localhost/' -H "X-XSRF-TOKEN: $xsrf" \
    -X "$1" ${3:+--data "$3"} -w '\n%{http_code}' "http://localhost$2"
}
# expect_api <status> <method> <path> [json]: fails unless the status matches; the body lands in $body.
expect_api() {
  local want="$1" out; shift
  out="$(api "$@")" || fail "$1 $2: curl failed"
  body="$(sed '$d' <<<"$out")"
  [ "$(tail -n1 <<<"$out")" = "$want" ] || fail "$1 $2: expected $want, got $(tail -n1 <<<"$out"): $body"
}

expect_api 204 GET /sanctum/csrf-cookie
expect_api 422 POST /api/auth/login "{\"email\":\"$OWNER\",\"password\":\"wrong-password-123\"}"
expect_api 200 POST /api/auth/login "{\"email\":\"$OWNER\",\"password\":\"$OWNER_PW\",\"remember\":true}"
expect_api 200 GET /api/me
grep -q "\"email\":\"$OWNER\"" <<<"$body" || fail "/api/me after login: $body"
ok "login through Caddy with CSRF and Secure session cookies"

# Main functions as a signed-in user, through Caddy and the real backend (what a deploy must not break):
# sync round trip, Watch download, and every integration route answers (no 404 for a missing route, no 5xx).
# expect_alive <method> <path>: any status except 404 and 5xx, for routes that need an external service or setup.
expect_alive() {
  local out code
  out="$(api "$@")" || fail "$1 $2: curl failed"
  code="$(tail -n1 <<<"$out")"
  { [ "$code" -lt 500 ] && [ "$code" != 404 ]; } || fail "$1 $2: status $code: $(sed '$d' <<<"$out")"
}
NOW_MS="$(($(date +%s) * 1000))"
TRAINING_ID=5o2k1m1t4m1607460l52
expect_api 200 POST /api/sync "{\"trainings\":[{\"id\":\"$TRAINING_ID\",\"updatedAt\":$NOW_MS,\"name\":\"Smoke rondje\",\"items\":[{\"type\":\"step\",\"kind\":\"warmup\",\"duration\":300},{\"type\":\"step\",\"kind\":\"fast\",\"duration\":60,\"distance\":400}]}],\"history\":[{\"id\":\"smokehist01\",\"updatedAt\":$NOW_MS,\"trainingId\":\"$TRAINING_ID\",\"name\":\"Smoke rondje\",\"startedAt\":$((NOW_MS - 3600000)),\"elapsed\":360,\"planned\":360,\"completed\":true}]}"
expect_api 200 GET /api/sync
grep -q 'Smoke rondje' <<<"$body" || fail "sync: pushed training missing in the snapshot: $body"
grep -q 'smokehist01' <<<"$body" || fail "sync: pushed run missing in the snapshot: $body"
ok "sync round trip (training and run)"
out="$(api GET "/api/watch/$TRAINING_ID.workout")" || fail "watch download: curl failed"
[ "$(tail -n1 <<<"$out")" = 200 ] || fail "watch download: expected 200, got $(tail -n1 <<<"$out")"
ok "Watch download of a saved training"
for route in /api/push/config /api/strava/status /api/agenda/status /api/calendar/info /api/system/version /api/integrations/log /api/access/status; do
  expect_alive GET "$route"
done
ok "integration routes answer (push, Strava, agenda, calendar, system, access)"

expect_api 204 POST /api/auth/logout
expect_api 401 GET /api/me
ok "logout, session gone"

compose_loopback up -d --no-deps --wait --wait-timeout 60 web
curl -fsS -o /dev/null --max-time 10 "http://127.0.0.1:$WEB_LOOPBACK_PORT/up" || fail "loopback port $WEB_LOOPBACK_PORT from the host"
compose_loopback exec -T web wget -q -O /dev/null "http://$STACK_NAME-web:8080/up" || fail "tunnel alias lost with the loopback override"
ok "loopback port 127.0.0.1:$WEB_LOOPBACK_PORT from the host, tunnel alias kept (TUNNEL_MODE=loopback)"

echo "SMOKE OK"
