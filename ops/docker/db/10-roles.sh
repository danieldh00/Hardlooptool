#!/bin/sh
# Runs once, when the PostgreSQL data volume is initialised (docker-entrypoint-initdb.d).
# Creates two least-privilege roles; neither is superuser, none can create roles or databases:
#   app_migrate  owns the schema and runs migrations (DDL)        -> service `migrate`
#   app          reads and writes rows only (DML), no DDL          -> services `app`, `queue`, `scheduler`
# The superuser (POSTGRES_USER) is only for this script and for server tasks such as backups.
set -eu

migrate_pw="$(cat "$APP_MIGRATE_PASSWORD_FILE")"
app_pw="$(cat "$APP_DB_PASSWORD_FILE")"
db="${APP_DB_NAME:-app}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v migrate_pw="$migrate_pw" -v app_pw="$app_pw" -v db="$db" <<'SQL'
CREATE ROLE app_migrate LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION PASSWORD :'migrate_pw';
CREATE ROLE app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION PASSWORD :'app_pw';
CREATE DATABASE :"db" OWNER app_migrate ENCODING 'UTF8' TEMPLATE template0;
REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE :"db" TO app;
SQL

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$db" <<'SQL'
REVOKE ALL ON SCHEMA public FROM PUBLIC;
ALTER SCHEMA public OWNER TO app_migrate;
GRANT USAGE ON SCHEMA public TO app;
-- Everything app_migrate creates from now on is usable (not alterable) by app.
ALTER DEFAULT PRIVILEGES FOR ROLE app_migrate IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app;
ALTER DEFAULT PRIVILEGES FOR ROLE app_migrate IN SCHEMA public
  GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO app;
ALTER DEFAULT PRIVILEGES FOR ROLE app_migrate IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO app;
SQL
echo "10-roles: roles app_migrate and app created for database $db"
