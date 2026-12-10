#!/usr/bin/env bash
# SessionStart: makes a fresh session ready to test.
#  1. git hooks from .githooks/ (pre-push)
#  2. PostgreSQL test database (app_test, role app) on 127.0.0.1:5432
#  3. TEST_DATABASE_URL and DB_* exported for the rest of the session via CLAUDE_ENV_FILE
#  4. frontend dependencies (npm ci) and backend dependencies (composer install) when missing or stale
# Every step is best effort: a failure is reported, never fatal, so the session always starts.
set -uo pipefail

ROOT="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}"
cd "$ROOT" || exit 0

DB_USER=app DB_PASS=app DB_NAME=app_test DB_HOST=127.0.0.1 DB_PORT=5432
note() { printf '[session-start] %s\n' "$*"; }

# 1. git hooks
git config core.hooksPath .githooks && note "git hooks: .githooks/"

# 2. PostgreSQL
pg_up() { pg_isready -q -h "$DB_HOST" -p "$DB_PORT" 2>/dev/null; }
if ! pg_up && command -v pg_lsclusters >/dev/null 2>&1; then
  read -r ver cluster _ < <(pg_lsclusters --no-header 2>/dev/null | head -n1)
  if [ -n "${ver:-}" ]; then pg_ctlcluster "$ver" "$cluster" start >/dev/null 2>&1; fi
fi
if pg_up; then
  if [ "$(id -u)" = 0 ] && command -v runuser >/dev/null 2>&1; then
    as_pg() { runuser -u postgres -- psql -v ON_ERROR_STOP=1 -qtAc "$1"; }
    [ "$(as_pg "SELECT 1 FROM pg_roles WHERE rolname='$DB_USER'")" = 1 ] ||
      as_pg "CREATE ROLE $DB_USER LOGIN PASSWORD '$DB_PASS'"
    [ "$(as_pg "SELECT 1 FROM pg_database WHERE datname='$DB_NAME'")" = 1 ] ||
      as_pg "CREATE DATABASE $DB_NAME OWNER $DB_USER"
  fi
  note "PostgreSQL: $DB_NAME op $DB_HOST:$DB_PORT"
else
  note "PostgreSQL niet bereikbaar op $DB_HOST:$DB_PORT; backend-tests falen tot er een database draait."
fi

# 3. environment for the rest of the session
if [ -n "${CLAUDE_ENV_FILE:-}" ]; then
  {
    echo "export TEST_DATABASE_URL=postgresql://$DB_USER:$DB_PASS@$DB_HOST:$DB_PORT/$DB_NAME"
    echo "export DB_CONNECTION=pgsql DB_HOST=$DB_HOST DB_PORT=$DB_PORT DB_DATABASE=$DB_NAME DB_USERNAME=$DB_USER DB_PASSWORD=$DB_PASS"
  } >>"$CLAUDE_ENV_FILE"
fi

# 4. dependencies
if [ -f frontend/package-lock.json ] &&
  { [ ! -f frontend/node_modules/.package-lock.json ] || [ frontend/package-lock.json -nt frontend/node_modules/.package-lock.json ]; }; then
  # npm 10 crashes on this lockfile; npm 11 (Node 24) does not.
  npm_cmd=(npm)
  [ "$(npm --version 2>/dev/null | cut -d. -f1)" -ge 11 ] 2>/dev/null || npm_cmd=(npx --yes npm@11)
  if (cd frontend && "${npm_cmd[@]}" ci --no-audit --no-fund --loglevel=error >/dev/null 2>&1); then
    note "frontend: npm ci klaar"
  else
    note "frontend: npm ci mislukt; draai het handmatig."
  fi
fi
if [ -f backend/composer.lock ] && [ ! -f backend/vendor/autoload.php ] && command -v composer >/dev/null 2>&1; then
  if (cd backend && composer install --no-interaction --no-progress --quiet >/dev/null 2>&1); then
    note "backend: composer install klaar"
  else
    note "backend: composer install mislukt (in de cloudomgeving 'Default' zijn GitHub-downloads geblokkeerd)."
  fi
fi
exit 0
