#!/usr/bin/env bash
# Hangt de app blijvend aan het Docker-netwerk van een cloudflared-container
# op dezelfde host, zodat de tunnel `http://hardlopen-app-1:3200` (of
# `http://hardlopen:3200`) altijd kan bereiken, ook na het herbouwen van de
# app of van de stack waar cloudflared in zit.
#
# Schrijft daarvoor `docker-compose.override.yml` (staat in .gitignore; docker
# compose leest dat bestand automatisch). Geen cloudflared gevonden = een
# bestaande koppeling blijven staan zolang het netwerk bestaat (cloudflared kan
# even weg zijn tijdens een herstart); is het netwerk ook weg, dan gaat de
# koppeling eraf, zodat de app gewoon kan starten.
#
# Gebruik: scripts/tunnel-network.sh [installatiemap]   (standaard /opt/hardlopen)
#   TUNNEL_NETWORK=<naam>  netwerk zelf kiezen in plaats van detecteren
#   TUNNEL_NETWORK=uit     nooit koppelen (override weghalen)
#
# Drukt de gekozen netwerknaam af (of niets). Wordt aangeroepen door
# install-standalone.sh en auto-update.sh; ook los te draaien.

set -euo pipefail

dir="${1:-${INSTALL_DIR:-/opt/hardlopen}}"
override="$dir/docker-compose.override.yml"
marker="# Beheerd door scripts/tunnel-network.sh"
eigen_netwerk="hardlopen_default"

detect() {
  local name nets net
  # Eerste container (ook gestopt) waarvan de image cloudflared heet.
  name="$(docker ps -a --format '{{.Names}} {{.Image}}' | awk '$2 ~ /cloudflared/ {print $1; exit}')"
  [[ -n "$name" ]] || return 0
  nets="$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$name")"
  for net in $nets; do
    case "$net" in
      "$eigen_netwerk"|bridge|host|none) continue ;;
    esac
    # Alleen door de gebruiker/compose gemaakte bridge-netwerken.
    [[ "$(docker network inspect -f '{{.Driver}}' "$net" 2>/dev/null)" == "bridge" ]] || continue
    echo "$net"
    return 0
  done
}

net="${TUNNEL_NETWORK:-}"
if [[ "$net" == "uit" ]]; then
  net=""
elif [[ -z "$net" ]]; then
  net="$(detect)"
fi

ours() { [[ -f "$override" ]] && head -n1 "$override" | grep -qF "$marker"; }

if [[ -z "$net" ]]; then
  if ours; then
    huidig="$(sed -n 's/^    name: //p' "$override" | head -n1)"
    if [[ "${TUNNEL_NETWORK:-}" != "uit" && -n "$huidig" ]] && docker network inspect "$huidig" >/dev/null 2>&1; then
      echo "$huidig"
      exit 0
    fi
    rm -f "$override"
  fi
  exit 0
fi

docker network inspect "$net" >/dev/null 2>&1 || {
  echo "Netwerk '$net' bestaat niet" >&2
  exit 1
}

if [[ -f "$override" ]] && ! ours; then
  echo "$override is met de hand gemaakt; niet overschreven" >&2
  exit 0
fi

tmp="$(mktemp "$dir/.override.XXXXXX")"
cat >"$tmp" <<EOF
$marker (niet met de hand wijzigen).
# Koppelt de app aan het netwerk van cloudflared, zodat de tunnel hem op
# naam vindt: http://hardlopen-app-1:3200 of http://hardlopen:3200.
services:
  app:
    networks:
      default: {}
      tunnel:
        aliases:
          - hardlopen

networks:
  tunnel:
    name: ${net}
    external: true
EOF
chmod 644 "$tmp"
mv -f "$tmp" "$override"
echo "$net"
