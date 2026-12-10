#!/usr/bin/env bash
# Servertaak 0009 — apps01 volledig inrichten (draait IN de VM, als root).
# Doel:      Docker installeren en per stack: 0001 (mappen, geheimen, .env), hostnaam en tunneltoken
#            invullen, 0002 (images, migraties, start), systemd-timer aanzetten en /up controleren.
# Gebruik:   normaal via 0008 op de PVE-host, die de invoer hieronder via stdin meestuurt.
#            Los op apps01: sudo BP_SHA=<sha> BP_STACKS=hardlopen-test BP_TEST_DOMAIN=<hostnaam> \
#                           BP_TUNNEL_MODE=own BP_TEST_TUNNEL_TOKEN_FILE=<pad> bash ops/servertaken/0009-apps01-inrichten.sh
# Invoer (omgeving, nooit argumenten, zodat tokens niet in `ps` staan):
#   BP_SHA                       commit op master (40 tekens) waarop de stacks komen te staan
#   BP_STACKS                    "hardlopen-test" of "hardlopen-test hardlopen-prod"
#   BP_TEST_DOMAIN / BP_PROD_DOMAIN                hostnaam per stack (zonder https://)
#   BP_TUNNEL_MODE               shared (bestaande cloudflared-container, standaard), loopback (bestaande cloudflared
#                                met network_mode host; web op 127.0.0.1, ADR 0005) of own (eigen tunnel per stack).
#                                Draait die container met network_mode host, dan stopt shared met advies; loopback
#                                (alleen op verzoek) zet web op 127.0.0.1:18080 (test) / 18081 (prod), route
#                                http://localhost:<poort>.
#   BP_SHARED_CLOUDFLARED        naam van die container; leeg = automatisch zoeken (precies één draaiende
#                                container met image cloudflare/cloudflared)
#   BP_TEST_TUNNEL_TOKEN / BP_PROD_TUNNEL_TOKEN    alleen bij own: tunneltoken per stack (of *_FILE met een pad)
# Vereist:   Debian of Ubuntu, root, internet (apt, download.docker.com, github.com, ghcr.io).
# Duur:      5-15 minuten bij de eerste keer (Docker en images), daarna ongeveer een minuut.
# Idempotent: Docker en bestaande geheimen blijven staan; hostnaam en token worden alleen herschreven
#            als ze anders zijn. Nogmaals draaien is veilig.
# Terugdraaien: per stack `systemctl disable --now hardlopen-update@<stack>.timer`; bij TUNNEL_MODE=shared
#            daarna `docker network disconnect <stack>_tunnel <cloudflared-container>` (anders kan compose het
#            netwerk niet weghalen); dan in /opt/hardlopen/<stack>: docker compose down -v (wist de database!)
#            en de map verwijderen.
set -euo pipefail

log() { printf '[%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
die() { log "FOUT: $*" >&2; exit 1; }

REPO_URL="${BP_REPO_URL:-https://github.com/danieldh00/Hardlooptool.git}"
DASHBOARD_ROOT="${DASHBOARD_ROOT:-/opt/hardlopen}"
SYSTEMD_DIR="${SYSTEMD_DIR:-/etc/systemd/system}"

[ "$(id -u)" = 0 ] || die "draai als root"
[[ "${BP_SHA:-}" =~ ^[0-9a-f]{40}$ ]] || die "BP_SHA moet een volledige commit-SHA zijn (40 tekens)"
BP_STACKS="${BP_STACKS:-hardlopen-test}"
for stack in $BP_STACKS; do
  [[ "$stack" =~ ^hardlopen-(test|prod)$ ]] || die "onbekende stack in BP_STACKS: $stack"
done

# Per-stack input: BP_TEST_* for hardlopen-test, BP_PROD_* for hardlopen-prod.
input() {
  local stack="$1" key="$2" prefix var file_var
  prefix="BP_$(printf '%s' "${stack#hardlopen-}" | tr '[:lower:]' '[:upper:]')"
  var="${prefix}_${key}"; file_var="${var}_FILE"
  if [ -n "${!var:-}" ]; then printf '%s' "${!var}"
  elif [ -n "${!file_var:-}" ]; then tr -d '\r\n' <"${!file_var}"
  fi
}

BP_TUNNEL_MODE="${BP_TUNNEL_MODE:-shared}"
[[ "$BP_TUNNEL_MODE" =~ ^(shared|loopback|own)$ ]] || die "BP_TUNNEL_MODE moet shared, loopback of own zijn"
for stack in $BP_STACKS; do
  domain="$(input "$stack" DOMAIN)"
  [[ "$domain" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ && "$domain" == *.* ]] ||
    die "hostnaam voor $stack ontbreekt of is ongeldig (alleen de naam, zonder https://)"
  [ "$BP_TUNNEL_MODE" != own ] || [ -n "$(input "$stack" TUNNEL_TOKEN)" ] || die "tunneltoken voor $stack ontbreekt"
done

# --- 1. Packages and Docker -------------------------------------------------------------------
. /etc/os-release
[[ "${ID:-}" =~ ^(debian|ubuntu)$ ]] || die "alleen Debian of Ubuntu wordt ondersteund (gevonden: ${ID:-onbekend})"
export DEBIAN_FRONTEND=noninteractive

missing=()
for c in curl git openssl gpg; do command -v "$c" >/dev/null 2>&1 || missing+=("$c"); done
if [ "${#missing[@]}" -gt 0 ]; then
  log "pakketten installeren: ca-certificates curl git openssl gnupg"
  apt-get update -qq
  apt-get install -y -qq ca-certificates curl git openssl gnupg >/dev/null
fi

if docker compose version >/dev/null 2>&1; then
  log "Docker en compose-plugin zijn al aanwezig ($(docker --version))"
else
  if dpkg -s docker.io >/dev/null 2>&1; then
    die "docker.io (Debian-pakket) is geïnstalleerd zonder compose-plugin: installeer docker-compose-plugin of verwijder docker.io, en draai opnieuw"
  fi
  log "Docker installeren uit de officiële apt-repository van Docker"
  install -d -m 0755 /etc/apt/keyrings
  curl -fsSL "https://download.docker.com/linux/$ID/gpg" -o /etc/apt/keyrings/docker.asc
  chmod 0644 /etc/apt/keyrings/docker.asc
  printf 'deb [arch=%s signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/%s %s stable\n' \
    "$(dpkg --print-architecture)" "$ID" "$VERSION_CODENAME" >/etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
  systemctl enable --now docker >/dev/null
  docker compose version >/dev/null || die "Docker-installatie mislukt"
fi

# --- 1b. Existing cloudflared container (TUNNEL_MODE=shared) ---
if [ "$BP_TUNNEL_MODE" = shared ] || [ "$BP_TUNNEL_MODE" = loopback ]; then
  cf="${BP_SHARED_CLOUDFLARED:-}"
  if [ -z "$cf" ]; then
    # Skip the stacks' own cloudflared (--own-tunnel): 0002 removes it once the mode is no longer own.
    cf="$(docker ps --format '{{.Names}} {{.Image}} {{.Label "com.docker.compose.project"}}' |
      awk '$2 ~ /^(docker\.io\/)?cloudflare\/cloudflared([:@]|$)/ && $3 !~ /^hardlopen-(test|prod)$/ { print $1 }')"
    [ -n "$cf" ] || die "geen draaiende cloudflared-container gevonden; geef de naam mee of kies een eigen tunnel"
    [ "$(printf '%s\n' "$cf" | wc -l)" = 1 ] || die "meerdere cloudflared-containers gevonden ($(echo $cf)); geef de naam mee"
  fi
  [[ "$cf" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]] || die "ongeldige containernaam: $cf"
  docker container inspect "$cf" >/dev/null 2>&1 || die "container '$cf' bestaat niet"
  cf_net="$(docker container inspect --format '{{.HostConfig.NetworkMode}}' "$cf")"
  case "$cf_net" in
    host)
      # Loopback publishes a host port (127.0.0.1): an exception to "no host ports" (ADR 0005), so only on request.
      [ "$BP_TUNNEL_MODE" = loopback ] ||
        die "cloudflared-container '$cf' draait met network_mode host en kan niet aan het stacknetwerk. Draai opnieuw met --loopback (web alleen op 127.0.0.1, ADR 0005) of --own-tunnel"
      # Before Engine 28, hosts on the same L2 segment could route to a container IP despite a 127.0.0.1 binding.
      engine="$(docker version --format '{{.Server.Version}}' 2>/dev/null || true)"
      [[ "$engine" =~ ^([0-9]+)\. ]] && [ "${BASH_REMATCH[1]}" -ge 28 ] ||
        die "TUNNEL_MODE=loopback vraagt Docker Engine 28 of nieuwer (gevonden: ${engine:-onbekend}); werk Docker bij of kies --own-tunnel"
      log "bestaande cloudflared-container: $cf (network_mode host: web komt alleen op 127.0.0.1)" ;;
    container:*) die "container '$cf' deelt het netwerk van een andere container ($cf_net); kies een eigen tunnel (--own-tunnel)" ;;
    *) [ "$BP_TUNNEL_MODE" = shared ] || die "cloudflared-container '$cf' draait niet met network_mode host; laat --loopback weg"
       log "bestaande cloudflared-container: $cf" ;;
  esac
fi
loopback_port() { case "$1" in hardlopen-test) echo 18080 ;; hardlopen-prod) echo 18081 ;; esac; }

# --- 2. Repository at the requested commit ------------------------------------------------------
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
log "repo ophalen op ${BP_SHA:0:12}"
git clone --quiet "$REPO_URL" "$work/repo"
git -C "$work/repo" -c advice.detachedHead=false checkout --quiet "$BP_SHA"
TASKS="$work/repo/ops/servertaken"

# Sets KEY=value in an env file only when it differs; appends the key when an older .env lacks it.
set_env() {
  local file="$1" key="$2" value="$3"
  if ! grep -qE "^${key}=" "$file"; then
    printf '%s=%s\n' "$key" "$value" >>"$file"
    log "$key toegevoegd"
  elif [ "$(grep -E "^${key}=" "$file" | tail -n1)" != "${key}=${value}" ]; then
    sed -i "s#^${key}=.*#${key}=${value}#" "$file"
    log "$key bijgewerkt"
  fi
}

for stack in $BP_STACKS; do
  stack_dir="$DASHBOARD_ROOT/$stack"
  log "=== $stack ==="

  # --- 3. Directories, secrets and .env (0001 is idempotent) ---
  bash "$TASKS/0001-stack-aanmaken.sh" "$stack" "$BP_SHA"
  # 0001 also moves an existing stack checkout to BP_SHA.

  domain="$(input "$stack" DOMAIN)"
  set_env "$stack_dir/.env" APP_URL "https://$domain"
  set_env "$stack_dir/.env" APP_DOMAIN "$domain"

  set_env "$stack_dir/.env" TUNNEL_MODE "$BP_TUNNEL_MODE"
  if [ "$BP_TUNNEL_MODE" = shared ]; then
    set_env "$stack_dir/.env" SHARED_CLOUDFLARED_CONTAINER "$cf"
  elif [ "$BP_TUNNEL_MODE" = loopback ]; then
    set_env "$stack_dir/.env" WEB_LOOPBACK_PORT "$(loopback_port "$stack")"
  else
    token_file="$stack_dir/secrets/tunnel_token"
    token="$(input "$stack" TUNNEL_TOKEN)"
    if [ ! -s "$token_file" ] || [ "$(cat "$token_file")" != "$token" ]; then
      ( umask 077; printf '%s' "$token" >"$token_file" )
      chmod 0444 "$token_file"
      log "tunneltoken opgeslagen"
    fi
    unset token
  fi

  # --- 4. Images, migrations, start ---
  bash "$stack_dir/repo/ops/servertaken/0002-stack-bijwerken.sh" "$stack" --force

  # --- 5. Timer for automatic updates ---
  install -m 0644 "$stack_dir/repo/ops/systemd/hardlopen-update@.service" \
                  "$stack_dir/repo/ops/systemd/hardlopen-update@.timer" "$SYSTEMD_DIR/"
  systemctl daemon-reload
  systemctl enable --now "hardlopen-update@$stack.timer" >/dev/null
  log "timer hardlopen-update@$stack.timer actief"

  # --- 6. Check: /up through Caddy and PHP-FPM inside the stack ---
  docker compose -f "$stack_dir/repo/ops/compose.yaml" --env-file "$stack_dir/.env" --env-file "$stack_dir/images.env" \
    exec -T web wget -q -O /dev/null http://127.0.0.1:8080/up </dev/null || die "$stack: /up geeft geen 200"
  log "$stack: /up geeft 200"
  if [ "$BP_TUNNEL_MODE" = loopback ]; then
    # From the host as well: proves the port is really published (cloudflared on the host network uses it).
    curl -fsS -o /dev/null --max-time 10 "http://127.0.0.1:$(loopback_port "$stack")/up" ||
      die "$stack: /up op 127.0.0.1:$(loopback_port "$stack") niet bereikbaar vanaf de host"
    log "$stack: /up via 127.0.0.1:$(loopback_port "$stack") geeft 200"
  fi
  case "$BP_TUNNEL_MODE" in
    shared) log "$stack: zet in je bestaande tunnel de public hostname $domain -> http://$stack-web:8080" ;;
    loopback) log "$stack: zet in je bestaande tunnel de public hostname $domain -> http://localhost:$(loopback_port "$stack")" ;;
  esac
  # ADR 0013: without these the origin JWT check is off and the app logs an error every 10 minutes.
  if ! grep -Eq '^CF_ACCESS_TEAM_DOMAIN=.+' "$stack_dir/.env" || ! grep -Eq '^CF_ACCESS_AUD=.+' "$stack_dir/.env"; then
    log "$stack: LET OP: vul CF_ACCESS_TEAM_DOMAIN en CF_ACCESS_AUD in $stack_dir/.env in (Access-applicatie, ADR 0013) en draai daarna 0002 $stack --force"
  fi
done

log "klaar: ${BP_STACKS}. Controleer nu https://<hostnaam>/up achter Cloudflare Access (ops/README.md)."
