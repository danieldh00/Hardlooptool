#!/usr/bin/env bash
# Servertaak 0001 — stack aanmaken (eenmalig per stack).
# Doel:      mapstructuur, repo-checkout op een vaste commit, geheimen en .env-sjabloon voor één stack.
# Gebruik:   sudo ops/servertaken/0001-stack-aanmaken.sh <hardlopen-test|hardlopen-prod> <commit-sha>
# Vereist:   docker + compose-plugin, git, openssl; draaien als root.
# Idempotent: bestaande geheimen en .env worden nooit overschreven.
# Terugdraaien: docker compose down -v in de stackmap en de map verwijderen (wist ook de database!).
set -euo pipefail
source "$(dirname "$0")/lib.sh"

use_stack "${1:-}"
SHA="${2:-}"
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || die "geef een volledige commit-SHA (40 tekens)"
[ "$(id -u)" = 0 ] || die "draai als root"
require_cmd docker git openssl
docker compose version >/dev/null || die "docker compose-plugin ontbreekt"
require_disk

log "map $STACK_DIR"
install -d -m 0750 "$STACK_DIR"
install -d -m 0700 "$STACK_DIR/secrets"

if [ ! -d "$REPO_DIR/.git" ]; then
  log "repo klonen"
  git clone --quiet https://github.com/danieldh00/Hardlooptool.git "$REPO_DIR"
fi
git -C "$REPO_DIR" fetch --quiet origin
git -C "$REPO_DIR" -c advice.detachedHead=false checkout --quiet "$SHA"
log "repo op $(git -C "$REPO_DIR" rev-parse --short HEAD)"

secret app_key 'printf "base64:%s" "$(openssl rand -base64 32)"'
secret db_superuser_password 'openssl rand -hex 24'
secret db_migrate_password 'openssl rand -hex 24'
secret db_app_password 'openssl rand -hex 24'
optional_secret graph_client_secret
optional_secret github_token
optional_secret_dir external_sources

if [ ! -f "$STACK_DIR/.env" ]; then
  channel=master; [ "$STACK" = hardlopen-prod ] && channel=stable
  sed -e "s#^STACK_NAME=.*#STACK_NAME=$STACK#" \
      -e "s#^IMAGE_CHANNEL=.*#IMAGE_CHANNEL=$channel#" \
      -e "s#^SECRETS_DIR=.*#SECRETS_DIR=$STACK_DIR/secrets#" \
      "$REPO_DIR/ops/stack.env.example" >"$STACK_DIR/.env"
  chmod 0600 "$STACK_DIR/.env"
  log ".env aangemaakt: vul APP_URL en APP_DOMAIN in; kies TUNNEL_MODE (own: tunneltoken in secrets/tunnel_token; shared/loopback: zie ops/README.md)"
fi
touch "$STACK_DIR/images.env"

log "klaar. Volgende stap: .env invullen, daarna servertaak 0002 en de timer (ops/README.md)."
