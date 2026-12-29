#!/usr/bin/env bash
# Werkt de standalone-installatie automatisch bij als er een nieuwe commit op
# de releasebranch (master) staat. Draait via de systemd-timer
# `hardlopen-update.timer` (aangemaakt door install-standalone.sh); los
# draaien mag ook: `sudo /opt/hardlopen/scripts/auto-update.sh`.
#
# Per run:
#   1. git fetch; niets nieuw = alleen de tunnelkoppeling controleren en klaar
#   2. alleen docs/scripts gewijzigd = alleen uitchecken, niets herstarten
#   3. anders: pg_dump vóór de update, image van nu bewaren als hardlopen:vorige,
#      nieuwe versie bouwen (met verse basisimage) en starten
#   4. controleren: container healthy, draait de nieuwe image en /api/health ok
#   5. mislukt = terug naar de vorige commit + image; is de database al
#      gemigreerd, dan eerst de dump van stap 3 terugzetten. Die commit wordt
#      daarna overgeslagen tot er een nieuwere is (geen herstart-lus).
#
# Instellingen in /etc/default/hardlopen-update (optioneel):
#   BRANCH=master            releasebranch
#   INSTALL_DIR=/opt/hardlopen
#   BACKUP_DIR=/var/backups/hardlopen
#   KEEP_BACKUPS=10          aantal dumps van vóór een update dat bewaard blijft
#   NOTIFY_URL=              bv. https://ntfy.sh/<geheim-topic> of een HA-webhook;
#                            krijgt een POST met een korte tekst
#   NOTIFY_SUCCESS=1         0 = alleen melden als er iets misgaat
#   TUNNEL_NETWORK=          zie scripts/tunnel-network.sh (leeg = detecteren)
#   FORCE=1                  toch bijwerken: de oude app is vervangen, dus zonder FORCE=1 doet dit script niets
#
# Logs: `journalctl -u hardlopen-update`; laatste resultaat in
# /var/lib/hardlopen-update/status.

set -euo pipefail

# Alles zit in main(): bash leest het hele script in voordat het start, dus
# een `git checkout` die dit bestand zelf vervangt, gaat niet mis.
main() {
  # shellcheck disable=SC1091
  [[ -r /etc/default/hardlopen-update ]] && . /etc/default/hardlopen-update

  BRANCH="${BRANCH:-master}"
  INSTALL_DIR="${INSTALL_DIR:-/opt/hardlopen}"
  BACKUP_DIR="${BACKUP_DIR:-/var/backups/hardlopen}"
  KEEP_BACKUPS="${KEEP_BACKUPS:-10}"
  NOTIFY_URL="${NOTIFY_URL:-}"
  NOTIFY_SUCCESS="${NOTIFY_SUCCESS:-1}"
  FORCE="${FORCE:-0}"
  STATE_DIR="${STATE_DIR:-/var/lib/hardlopen-update}"
  IMAGE="hardlopen"
  export TUNNEL_NETWORK="${TUNNEL_NETWORK:-}"

  # De oude app is vervangen door de stacks in ops/ en staat uit. Zonder deze stop zou elke wijziging in hardlopen/ hem
  # opnieuw bouwen en starten, naast de nieuwe app en op de oude database.
  if [[ "$FORCE" != "1" ]]; then
    log "De oude app is vervangen; automatisch bijwerken staat stil (FORCE=1 forceert)."
    exit 0
  fi

  [[ $EUID -eq 0 ]] || die "Draai dit script als root."
  install -d -m 0755 "$STATE_DIR"
  [[ "$BACKUP_DIR" == "uit" ]] || install -d -m 0700 "$BACKUP_DIR"

  # Nooit twee runs tegelijk (timer + handmatig).
  exec 9>"$STATE_DIR/lock"
  flock -n 9 || { log "Er draait al een update; overgeslagen."; exit 0; }

  cd "$INSTALL_DIR"
  [[ -d .git && -f docker-compose.yml && -f .env ]] || die "$INSTALL_DIR is geen standalone-installatie."

  if ! git fetch --quiet origin "$BRANCH"; then
    log "git fetch mislukt (netwerk?); volgende keer opnieuw."
    exit 0
  fi
  old="$(git rev-parse HEAD)"
  new="$(git rev-parse FETCH_HEAD)"

  if [[ "$old" == "$new" ]]; then
    ensure_tunnel
    exit 0
  fi

  if [[ "$FORCE" != "1" && "$(cat "$STATE_DIR/mislukt" 2>/dev/null || true)" == "$new" ]]; then
    log "Commit ${new:0:7} is eerder mislukt; overgeslagen tot er een nieuwere is (FORCE=1 forceert)."
    exit 0
  fi

  if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
    fail_notify "Lokale wijzigingen in $INSTALL_DIR; automatisch bijwerken gestopt. Zie: git -C $INSTALL_DIR status"
    exit 1
  fi

  old_version="$(config_version "$old")"
  log "Nieuwe commit op $BRANCH: ${old:0:7} -> ${new:0:7}"

  # Wijzigt er niets aan de app of de opstelling, dan alleen uitchecken.
  if git diff --quiet "$old" "$new" -- hardlopen docker-compose.yml; then
    git checkout --quiet -B "$BRANCH" "$new"
    ensure_tunnel
    log "Alleen docs/scripts gewijzigd; app niet herstart."
    status "ok ${new:0:7} (zonder herstart)"
    exit 0
  fi

  # 3. Back-up en vangnet ------------------------------------------------------
  dump=""
  if [[ "$BACKUP_DIR" != "uit" ]]; then
    dump="$BACKUP_DIR/voor-update-$(date +%Y%m%d-%H%M%S)-${old:0:7}.dump"
    log "Back-up: $dump"
    if ! compose exec -T db pg_dump -U "$(envval POSTGRES_USER hardlopen)" -Fc "$(envval POSTGRES_DB hardlopen)" >"$dump"; then
      rm -f "$dump"
      fail_notify "Back-up vóór de update mislukt; niet bijgewerkt (blijft ${old_version:-oud})."
      exit 1
    fi
    chmod 600 "$dump"
    # Oudste dumps opruimen.
    # shellcheck disable=SC2012
    ls -1t "$BACKUP_DIR"/voor-update-*.dump 2>/dev/null | tail -n +"$((KEEP_BACKUPS + 1))" | xargs -r rm -f
  fi
  schema_before="$(schema_version)"
  if docker image inspect "$IMAGE:latest" >/dev/null 2>&1; then
    docker tag "$IMAGE:latest" "$IMAGE:vorige"
  fi

  # 4. Bijwerken ----------------------------------------------------------------
  git checkout --quiet -B "$BRANCH" "$new"
  want="$(config_version "$new")"
  log "Bouwen en starten van versie ${want:-?}"
  if compose build --pull app && setup_tunnel && compose up -d --wait --wait-timeout 180 --remove-orphans && runs_latest_image && healthy; then
    rm -f "$STATE_DIR/mislukt"
    docker image prune -f >/dev/null 2>&1 || true
    log "Bijgewerkt: ${old_version:-?} -> $want (${new:0:7})"
    status "ok ${new:0:7} versie $want"
    [[ "$NOTIFY_SUCCESS" == "1" ]] && notify "Hardlopen bijgewerkt naar $want"
    exit 0
  fi

  # 5. Terugdraaien ---------------------------------------------------------------
  log "Update mislukt; terug naar ${old:0:7}"
  compose logs --tail 50 app 2>&1 | sed 's/^/    /' || true
  echo "$new" >"$STATE_DIR/mislukt"
  git checkout --quiet -B "$BRANCH" "$old"
  if docker image inspect "$IMAGE:vorige" >/dev/null 2>&1; then
    docker tag "$IMAGE:vorige" "$IMAGE:latest"
  fi
  schema_after="$(schema_version)"
  if [[ "$schema_after" != "$schema_before" && -n "$dump" ]]; then
    log "Database is al gemigreerd ($schema_before -> $schema_after); dump terugzetten"
    compose stop app || true
    restore_dump "$dump" || log "Terugzetten van de dump meldde fouten; dump blijft staan: $dump"
  fi
  if setup_tunnel && compose up -d --wait --wait-timeout 180 --no-build --remove-orphans && healthy; then
    fail_notify "Update naar $want (${new:0:7}) mislukt; teruggezet naar ${old_version:-${old:0:7}}. Wordt overgeslagen tot er een nieuwere commit is."
    exit 1
  fi
  fail_notify "Update naar $want mislukt én terugzetten mislukt: Hardlopen draait mogelijk niet. Zie journalctl -u hardlopen-update en docker compose -f $INSTALL_DIR/docker-compose.yml logs app"
  exit 2
}

log() { printf '%s\n' "$*"; }
die() { printf 'FOUT: %s\n' "$*" >&2; exit 1; }
status() { printf '%s %s\n' "$(date -Is)" "$*" >"$STATE_DIR/status"; }

compose() { docker compose "$@"; }

# Waarde uit .env, met standaard.
envval() {
  local v
  v="$(sed -n "s/^$1=//p" .env | tail -n1)"
  printf '%s' "${v:-$2}"
}

# Add-onversie uit hardlopen/config.yaml van een commit (voor logs en meldingen).
config_version() {
  git show "$1:hardlopen/config.yaml" 2>/dev/null | sed -n 's/^version:[[:space:]]*["'\'']\{0,1\}\([^"'\'']*\)["'\'']\{0,1\}[[:space:]]*$/\1/p' | head -n1
}

health_url() {
  local bind port host
  bind="$(envval APP_BIND 0.0.0.0)"
  port="$(envval APP_PORT 3200)"
  case "$bind" in
    0.0.0.0|127.0.0.1|"") host=127.0.0.1 ;;
    *) host="$bind" ;;
  esac
  printf 'http://%s:%s/api/health' "$host" "$port"
}

# Draait de app-container echt op de zojuist gebouwde image?
runs_latest_image() {
  local cid running built
  cid="$(compose ps -q app)"
  running="$(docker inspect -f '{{.Image}}' "$cid" 2>/dev/null || true)"
  built="$(docker image inspect -f '{{.Id}}' "$IMAGE:latest" 2>/dev/null || true)"
  if [[ -n "$built" && "$running" == "$built" ]]; then
    return 0
  fi
  log "App draait niet op de nieuwe image (${running:-geen container})"
  return 1
}

# Gezond = /api/health geeft ok:true (database bereikbaar).
healthy() {
  local body
  for _ in $(seq 1 24); do
    body="$(curl -fsS -m 5 "$(health_url)" 2>/dev/null || true)"
    if [[ "$body" == *'"ok":true'* ]]; then
      log "Health: $body"
      return 0
    fi
    sleep 5
  done
  log "Health-check mislukt: ${body:-geen antwoord}"
  return 1
}

schema_version() {
  compose exec -T db psql -U "$(envval POSTGRES_USER hardlopen)" -d "$(envval POSTGRES_DB hardlopen)" -tAc \
    "SELECT value FROM app_meta WHERE key = 'schema_version'" 2>/dev/null || true
}

# Database exact terugzetten naar de dump: schema leeg en opnieuw vullen, zodat
# ook tabellen die de mislukte migratie aanmaakte verdwijnen.
restore_dump() {
  local user db
  user="$(envval POSTGRES_USER hardlopen)"
  db="$(envval POSTGRES_DB hardlopen)"
  compose exec -T db psql -v ON_ERROR_STOP=1 -q -U "$user" -d "$db" \
    -c 'DROP SCHEMA public CASCADE' -c 'CREATE SCHEMA public' || return 1
  compose exec -T db pg_restore -U "$user" -d "$db" --no-owner --single-transaction <"$1"
}

# Override voor het cloudflared-netwerk (opnieuw) schrijven.
setup_tunnel() {
  local net
  if net="$(bash scripts/tunnel-network.sh "$INSTALL_DIR")"; then
    [[ -n "$net" && "${1:-}" != "stil" ]] && log "Tunnelnetwerk: $net"
    return 0
  fi
  log "Tunnelnetwerk instellen mislukt; app draait alleen op het eigen netwerk."
  return 0
}

override_hash() { { cat docker-compose.override.yml 2>/dev/null || true; } | sha256sum; }

# Zonder nieuwe commit: is cloudflared verhuisd of nieuw, dan de app opnieuw koppelen.
ensure_tunnel() {
  local before after
  before="$(override_hash)"
  setup_tunnel stil
  after="$(override_hash)"
  if [[ "$before" != "$after" ]]; then
    log "Tunnelkoppeling gewijzigd; app opnieuw starten"
    compose up -d --wait --wait-timeout 180 --no-build || fail_notify "Opnieuw starten na wijziging tunnelkoppeling mislukt."
  fi
}

notify() {
  [[ -n "$NOTIFY_URL" ]] || return 0
  curl -fsS -m 10 -H "Title: Hardlopen ($(hostname))" --data-binary "$1" "$NOTIFY_URL" >/dev/null 2>&1 \
    || log "Melding versturen mislukt"
}

fail_notify() {
  log "FOUT: $1"
  status "fout: $1"
  notify "$1"
}

main "$@"
