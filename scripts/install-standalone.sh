#!/usr/bin/env bash
# Hardlopen standalone installeren of bijwerken op een Debian/Ubuntu-VM
# (bedoeld voor apps01). Doet in één keer:
#   1. Docker Engine + compose-plugin installeren (officiële apt-repo) als die ontbreekt
#   2. de repo ophalen naar $INSTALL_DIR (of bijwerken als hij er al staat)
#   3. .env aanmaken met sterke geheimen (een bestaande .env blijft staan)
#   4. app + PostgreSQL bouwen en starten (docker compose)
#   5. optioneel: bestaande data importeren uit de HA-add-on
#   6. dagelijkse pg_dump-back-up via cron
#   7. admin-API-tokens voor het dashboard (lezen + schrijven) aanmaken en tonen
#
# Gebruik (als root of met sudo):
#   curl -fsSL https://raw.githubusercontent.com/danieldh00/Hardlooptool/master/scripts/install-standalone.sh | sudo bash
#
# Instelbaar via omgevingsvariabelen (zet ze na `sudo`, bv. `sudo BRON_URL=... bash`):
#   BRANCH        git-branch (standaard master)
#   INSTALL_DIR   standaard /opt/hardlopen
#   ACCESS_CODE   toegangscode; leeg = vragen (Enter = willekeurig genereren)
#   APP_PORT      standaard 3200
#   APP_BIND      standaard 0.0.0.0 (127.0.0.1 als cloudflared op deze host draait)
#   BRON_URL      bv. http://<ha-ip>:3200 → data importeren uit de add-on
#   BRON_CODE     toegangscode van de add-on (anders gevraagd als BRON_URL gezet is)
#   BACKUP_DIR    standaard /var/backups/hardlopen; BACKUP_DIR=uit = geen cron
#   ADMIN_API     standaard aan; ADMIN_API=uit = geen admin-tokens aanmaken
#   PUBLIC_URL    standaard https://hardlopen.den-hollander.com (alleen voor de samenvatting)
#   NONINTERACTIVE=1  nooit iets vragen
#
# Veilig om opnieuw te draaien: dat is meteen de update-procedure.

set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/danieldh00/Hardlooptool.git}"
BRANCH="${BRANCH:-master}"
INSTALL_DIR="${INSTALL_DIR:-/opt/hardlopen}"
APP_PORT="${APP_PORT:-3200}"
APP_BIND="${APP_BIND:-0.0.0.0}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/hardlopen}"
ADMIN_API="${ADMIN_API:-aan}"
PUBLIC_URL="${PUBLIC_URL:-https://hardlopen.den-hollander.com}"
NONINTERACTIVE="${NONINTERACTIVE:-0}"

log() { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!!\033[0m %s\n' "$*" >&2; }
die() { printf '\033[1;31mFOUT:\033[0m %s\n' "$*" >&2; exit 1; }

# Bij `curl | bash` is stdin het script zelf: vragen gaan via de terminal.
ask() { # ask <variabele> <vraag> [geheim]
  local __var="$1" __prompt="$2" __secret="${3:-}" __answer=""
  if [[ "$NONINTERACTIVE" == "1" ]] || [[ ! -r /dev/tty ]]; then
    printf -v "$__var" '%s' ""
    return
  fi
  if [[ -n "$__secret" ]]; then
    read -rsp "$__prompt" __answer </dev/tty; echo >/dev/tty
  else
    read -rp "$__prompt" __answer </dev/tty
  fi
  printf -v "$__var" '%s' "$__answer"
}

[[ $EUID -eq 0 ]] || die "Draai dit script als root (of met sudo)."
[[ -r /etc/os-release ]] || die "Onbekend besturingssysteem."
# shellcheck disable=SC1091
. /etc/os-release
case "${ID:-}" in
  debian|ubuntu) ;;
  *) die "Alleen Debian en Ubuntu worden ondersteund (gevonden: ${ID:-?})." ;;
esac

# --- 1. Pakketten en Docker -------------------------------------------------
export DEBIAN_FRONTEND=noninteractive
need_pkgs=()
for p in git curl openssl ca-certificates; do
  dpkg -s "$p" >/dev/null 2>&1 || need_pkgs+=("$p")
done
if ((${#need_pkgs[@]})); then
  log "Pakketten installeren: ${need_pkgs[*]}"
  apt-get update -qq
  apt-get install -y -qq "${need_pkgs[@]}" >/dev/null
fi

if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  log "Docker Engine + compose-plugin installeren (download.docker.com)"
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "https://download.docker.com/linux/${ID}/gpg" -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/${ID} ${VERSION_CODENAME} stable" \
    >/etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
  systemctl enable --now docker >/dev/null
fi
if ! docker info >/dev/null 2>&1; then
  log "Docker-daemon starten"
  systemctl enable --now docker >/dev/null 2>&1 || true
  docker info >/dev/null 2>&1 || die "Docker-daemon draait niet; zie: systemctl status docker"
fi
log "Docker $(docker version --format '{{.Server.Version}}'), $(docker compose version --short 2>/dev/null || echo compose)"

# --- 2. Repo ophalen of bijwerken ------------------------------------------
if [[ -d "$INSTALL_DIR/.git" ]]; then
  log "Repo bijwerken in $INSTALL_DIR (branch $BRANCH)"
  git -C "$INSTALL_DIR" fetch --quiet origin "$BRANCH"
  git -C "$INSTALL_DIR" checkout --quiet -B "$BRANCH" FETCH_HEAD
else
  [[ -e "$INSTALL_DIR" && -n "$(ls -A "$INSTALL_DIR" 2>/dev/null)" ]] && die "$INSTALL_DIR bestaat al en is geen git-repo."
  log "Repo ophalen naar $INSTALL_DIR (branch $BRANCH)"
  git clone --quiet --branch "$BRANCH" "$REPO_URL" "$INSTALL_DIR"
fi
cd "$INSTALL_DIR"
[[ -f docker-compose.yml && -f .env.example ]] || die "Deze branch bevat nog geen standalone-opstelling (docker-compose.yml/.env.example)."

# --- 3. .env -----------------------------------------------------------------
generated_code=""
if [[ -f .env ]]; then
  log ".env bestaat al: geheimen blijven ongewijzigd"
else
  code="${ACCESS_CODE:-}"
  if [[ -z "$code" ]]; then
    ask code "Toegangscode voor de app (Enter = willekeurig genereren): " geheim
  fi
  if [[ -z "$code" ]]; then
    code="$(openssl rand -base64 18 | tr -d '\n')"
    generated_code="$code"
  fi
  # hex: geen tekens die de DATABASE_URL breken
  db_pass="$(openssl rand -hex 24)"
  umask 077
  cat >.env <<EOF
# Aangemaakt door scripts/install-standalone.sh op $(date -Is)
ACCESS_CODE=${code}
POSTGRES_PASSWORD=${db_pass}
POSTGRES_USER=hardlopen
POSTGRES_DB=hardlopen
APP_PORT=${APP_PORT}
APP_BIND=${APP_BIND}
EOF
  chmod 600 .env
  log ".env aangemaakt (rechten 600)"
fi

# Admin-tokens voor het dashboard: ook toevoegen aan een bestaande .env,
# zodat opnieuw draaien een oudere installatie aanvult. Bestaande waarden
# blijven staan (anders breekt de koppeling met het dashboard).
admin_new=0
env_get() { sed -n "s/^$1=//p" .env | tail -n1; }
if [[ "$ADMIN_API" != "uit" ]]; then
  for key in ADMIN_TOKEN_READ ADMIN_TOKEN_WRITE; do
    current="$(env_get "$key")"
    if [[ ${#current} -lt 32 ]]; then
      # base64url zonder opvulling: veilig in .env, headers en YAML
      token="$(openssl rand -base64 36 | tr '/+' '_-' | tr -d '=\n')"
      if grep -q "^${key}=" .env; then
        sed -i "s|^${key}=.*|${key}=${token}|" .env
      else
        printf '%s=%s\n' "$key" "$token" >>.env
      fi
      admin_new=1
    fi
  done
  if ((admin_new)); then log "Admin-tokens voor het dashboard aangemaakt in .env"; fi
fi

# --- 4. Bouwen en starten ----------------------------------------------------
log "Containers bouwen en starten (eerste keer duurt een paar minuten)"
docker compose up -d --build --wait --remove-orphans
port="$(sed -n 's/^APP_PORT=//p' .env)"; port="${port:-3200}"
health="$(curl -fsS "http://127.0.0.1:${port}/api/health")" || die "App antwoordt niet op /api/health; zie: docker compose logs app"
log "Gezond: $health"
docker image prune -f >/dev/null 2>&1 || true

# --- 5. Data importeren uit de add-on (optioneel) ------------------------------
bron_url="${BRON_URL:-}"
if [[ -z "$bron_url" ]]; then
  ask bron_url "Data importeren uit de HA-add-on? URL, bv. http://192.168.1.10:3200 (Enter = overslaan): "
fi
if [[ -n "$bron_url" ]]; then
  bron_code="${BRON_CODE:-}"
  [[ -n "$bron_code" ]] || ask bron_code "Toegangscode van de add-on: " geheim
  [[ -n "$bron_code" ]] || die "Geen toegangscode voor de add-on opgegeven."
  log "Importeren uit $bron_url"
  BRON_CODE="$bron_code" docker compose run --rm -T -e BRON_CODE app \
    node scripts/import-naar-postgres.js --url "$bron_url"
fi

# --- 6. Dagelijkse back-up ----------------------------------------------------
if [[ "$BACKUP_DIR" != "uit" ]]; then
  install -d -m 0700 "$BACKUP_DIR"
  cat >/etc/cron.d/hardlopen-backup <<EOF
# Dagelijkse dump van de Hardlopen-database; 7 dagen rotatie (op weekdag).
SHELL=/bin/bash
30 3 * * * root cd ${INSTALL_DIR} && docker compose exec -T db pg_dump -U hardlopen -Fc hardlopen > ${BACKUP_DIR}/hardlopen-\$(date +\%a).dump 2>>${BACKUP_DIR}/backup.log
EOF
  chmod 644 /etc/cron.d/hardlopen-backup
  log "Back-up-cron: dagelijks 03:30 naar $BACKUP_DIR"
fi

# --- 7. Admin-API controleren ---------------------------------------------------
admin_status=""
if [[ "$ADMIN_API" != "uit" ]]; then
  code_http="$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $(env_get ADMIN_TOKEN_READ)" \
    "http://127.0.0.1:${port}/api/admin/v1/meta" || true)"
  case "$code_http" in
    200) admin_status="actief" ;;
    404) admin_status="niet beschikbaar in deze versie (branch $BRANCH); tokens staan klaar voor een volgende update"
         warn "Admin-API antwoordt 404: deze versie van de app heeft hem nog niet." ;;
    *)   admin_status="onverwacht antwoord (HTTP $code_http)"; warn "Admin-API: HTTP $code_http" ;;
  esac
fi

# --- Klaar --------------------------------------------------------------------
ip="$(hostname -I 2>/dev/null | awk '{print $1}')"
echo
log "Klaar. Hardlopen draait op http://${ip:-<ip>}:${port}"
if [[ -n "$generated_code" ]]; then
  echo "    Toegangscode (bewaar in je wachtwoordmanager): $generated_code"
fi
if [[ "$ADMIN_API" != "uit" ]]; then
  cat <<EOF

    Dashboard-koppeling (admin-API: ${admin_status})
      Basis-URL (LAN):    http://${ip:-<ip>}:${port}/api/admin/v1
      Basis-URL (tunnel): ${PUBLIC_URL}/api/admin/v1
      Lezen:     Authorization: Bearer $(env_get ADMIN_TOKEN_READ)
      Schrijven: Authorization: Bearer $(env_get ADMIN_TOKEN_WRITE)
      OpenAPI:   <basis-URL>/openapi.json   Test: <basis-URL>/meta
      (Tokens later opnieuw bekijken: sudo grep ADMIN_TOKEN ${INSTALL_DIR}/.env)
EOF
fi
cat <<EOF

    Volgende stappen (zie docs/standalone-apps01.md):
      - Tunnel: hardlopen.den-hollander.com -> http://${ip:-<ip>}:${port}
      - Op de telefoon openen en inloggen; daarna de HA-add-on stoppen (niet verwijderen).
    Bijwerken: dit script opnieuw draaien, of: cd ${INSTALL_DIR} && git pull && docker compose up -d --build --wait
EOF
