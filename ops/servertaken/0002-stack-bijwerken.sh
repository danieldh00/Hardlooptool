#!/usr/bin/env bash
# Servertaak 0002 — stack bijwerken naar de nieuwste images van zijn kanaal.
# Doel:      kanaal-tag (master of stable) oplossen naar een digest; bij een nieuwe digest: pull,
#            migraties (service migrate), herstart, healthcheck en functionele check (routes, lib.sh
#            post_deploy_check). Faalt de start of de check, dan terug naar
#            de vorige digests.
# Gebruik:   ops/servertaken/0002-stack-bijwerken.sh <hardlopen-test|hardlopen-prod> [--force|--terug]
#            --terug zet de vorige versie terug als een release wel start maar niet goed werkt. De timer slaat de
#            teruggezette versie daarna over tot er nieuwere images zijn.
#            Draait ook automatisch via hardlopen-update@<stack>.timer (ops/systemd/).
# Vereist:   0001 uitgevoerd en .env ingevuld; root (de stackmap en .env zijn alleen voor root leesbaar).
# Idempotent: zonder nieuwe digest of nieuwe ops-commit (kanaal master) gebeurt er niets. Mislukte digests (images.failed.env) worden
#            overgeslagen tot --force of een nieuwere image; de run faalt dan zichtbaar.
# Let op:    migraties gaan alleen vooruit. Een teruggerolde image draait op het nieuwe schema;
#            migraties zijn daarom altijd achterwaarts compatibel (docs/WERKWIJZE.md, skill /nieuwe-migratie).
set -euo pipefail
source "$(dirname "$0")/lib.sh"

use_stack "${1:-}"
FORCE="${2:-}"
[[ -z "$FORCE" || "$FORCE" == --force || "$FORCE" == --terug ]] || die "onbekende optie: $FORCE (alleen --force of --terug)"
[ "$(id -u)" = 0 ] || die "draai als root"
require_cmd docker flock
[ -f "$STACK_DIR/.env" ] || die "$STACK_DIR/.env ontbreekt; draai eerst 0001"
exec 9>"$STACK_DIR/.update.lock"
flock -n 9 || { log "andere update loopt al"; exit 0; }
require_disk

IMAGE_CHANNEL="$(env_get IMAGE_CHANNEL "$STACK_DIR/.env")"

# Channel master follows origin/master for ops/ too (compose, servertaken), so infra changes need no manual 0003.
# Stable keeps its pinned repo commit (0003 with a release SHA). Best effort: a failing fetch only warns. After a
# checkout this script restarts itself once, because bash must not read a file that changed underneath it.
REPO_CHANGED=
if [ "$FORCE" != --terug ] && [ "$IMAGE_CHANNEL" = master ] && [ -d "$REPO_DIR/.git" ] && [ -z "${HARDLOOPEN_REPO_SYNCED:-}" ]; then
  if git -C "$REPO_DIR" fetch --quiet origin master 2>/dev/null; then
    repo_new="$(git -C "$REPO_DIR" rev-parse FETCH_HEAD)"
    repo_old="$(git -C "$REPO_DIR" rev-parse HEAD)"
    if [ "$repo_new" != "$repo_old" ]; then
      if git -C "$REPO_DIR" -c advice.detachedHead=false checkout --quiet "$repo_new"; then
        log "repo bijgewerkt: ${repo_old:0:7} naar ${repo_new:0:7}"
        export HARDLOOPEN_REPO_SYNCED=1 HARDLOOPEN_REPO_CHANGED=1
        exec "$REPO_DIR/ops/servertaken/0002-stack-bijwerken.sh" "$STACK" ${FORCE:+"$FORCE"}
      else
        log "waarschuwing: repo kon niet naar ${repo_new:0:7} (lokale wijzigingen?); ops blijft op ${repo_old:0:7}" >&2
      fi
    fi
  else
    log "waarschuwing: repo ophalen mislukt; ops blijft ongewijzigd" >&2
  fi
fi
[ -z "${HARDLOOPEN_REPO_CHANGED:-}" ] || REPO_CHANGED=1
APP_IMAGE_REPO="$(env_get APP_IMAGE_REPO "$STACK_DIR/.env")"
WEB_IMAGE_REPO="$(env_get WEB_IMAGE_REPO "$STACK_DIR/.env")"
[[ "$IMAGE_CHANNEL" =~ ^(master|stable)$ ]] || die "IMAGE_CHANNEL moet master of stable zijn"
[ -n "$APP_IMAGE_REPO" ] && [ -n "$WEB_IMAGE_REPO" ] || die "APP_IMAGE_REPO/WEB_IMAGE_REPO ontbreken in .env"
APP_URL="$(env_get APP_URL "$STACK_DIR/.env")"; APP_DOMAIN="$(env_get APP_DOMAIN "$STACK_DIR/.env")"
[[ -n "$APP_URL" && -n "$APP_DOMAIN" && "$APP_URL$APP_DOMAIN" != *'<hostnaam>'* ]] || die "vul APP_URL en APP_DOMAIN in $STACK_DIR/.env in"
TUNNEL_MODE="$(env_get TUNNEL_MODE "$STACK_DIR/.env")"; TUNNEL_MODE="${TUNNEL_MODE:-own}"
SHARED_CLOUDFLARED="$(env_get SHARED_CLOUDFLARED_CONTAINER "$STACK_DIR/.env")"
case "$TUNNEL_MODE" in
  own)
    [ -s "$STACK_DIR/secrets/tunnel_token" ] || die "secrets/tunnel_token ontbreekt of is leeg (ops/README.md)"
    PROFILE=(--profile tunnel) ;;
  shared)
    [[ "$SHARED_CLOUDFLARED" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]] || die "SHARED_CLOUDFLARED_CONTAINER ontbreekt of is ongeldig in .env"
    PROFILE=() ;;
  loopback)
    [[ "$(env_get WEB_LOOPBACK_PORT "$STACK_DIR/.env")" =~ ^[0-9]{4,5}$ ]] || die "WEB_LOOPBACK_PORT ontbreekt of is ongeldig in .env"
    COMPOSE_OVERRIDES=(-f "$REPO_DIR/ops/compose.loopback.yaml")
    PROFILE=() ;;
  *) die "TUNNEL_MODE moet own, shared of loopback zijn" ;;
esac

# Stacks created before mail existed: compose needs the file, an empty one keeps mail on `log`.
optional_secret graph_client_secret
# compose.yaml declares tunnel_token at top level; shared/loopback never write it (own still requires it non-empty).
[ "$TUNNEL_MODE" = own ] || optional_secret tunnel_token

# A detected mode switch forces a `compose up` even without new images (web needs the new port/alias).
MODE_SWITCHED=
[ -z "$REPO_CHANGED" ] || MODE_SWITCHED=1 # new compose.yaml: `up` recreates services whose config changed
# Switching from own to shared/loopback: --remove-orphans skips services of a disabled profile, so the
# stack's own cloudflared would keep running with the old token. Remove it explicitly.
if [ "$TUNNEL_MODE" != own ]; then
  old_cf="$(docker ps -aq --filter "label=com.docker.compose.project=$STACK" --filter label=com.docker.compose.service=cloudflared)"
  if [ -n "$old_cf" ]; then
    # shellcheck disable=SC2086 # one id per word
    docker rm -f $old_cf >/dev/null && log "eigen cloudflared van $STACK verwijderd (TUNNEL_MODE=$TUNNEL_MODE)"
    MODE_SWITCHED=1
  fi
fi

# Switching from shared to own/loopback: detach the shared cloudflared again, otherwise it keeps the stack's
# tunnel network in use (blocks recreating or removing it). Best effort: the stack works either way.
if [ "$TUNNEL_MODE" != shared ] && [[ "$SHARED_CLOUDFLARED" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]] &&
   docker container inspect --format '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$SHARED_CLOUDFLARED" 2>/dev/null |
     tr ' ' '\n' | grep -qx "${STACK}_tunnel"; then
  if docker network disconnect "${STACK}_tunnel" "$SHARED_CLOUDFLARED" >/dev/null 2>&1; then
    log "cloudflared-container '$SHARED_CLOUDFLARED' losgekoppeld van ${STACK}_tunnel (TUNNEL_MODE=$TUNNEL_MODE)"
    MODE_SWITCHED=1
  else
    log "waarschuwing: kon '$SHARED_CLOUDFLARED' niet loskoppelen van ${STACK}_tunnel" >&2
  fi
fi

# Switching from loopback to own/shared: web still publishes its 127.0.0.1 port until it is recreated.
if [ "$TUNNEL_MODE" != loopback ] &&
   [ -n "$(docker ps -q --filter "label=com.docker.compose.project=$STACK" --filter label=com.docker.compose.service=web --filter publish=8080)" ]; then
  log "web publiceert nog een hostpoort terwijl TUNNEL_MODE=$TUNNEL_MODE; web wordt opnieuw aangemaakt"
  MODE_SWITCHED=1
fi

# TUNNEL_MODE=shared: keep the existing cloudflared container attached to this stack's tunnel network.
# Runs on every timer tick, so it heals itself when that container is recreated. Returns 1 on failure
# and lets the caller decide (a failed attachment must not skip tagging or hide a rollback message).
ensure_tunnel() {
  [ "$TUNNEL_MODE" = shared ] || return 0
  local net="${STACK}_tunnel"
  docker network inspect "$net" >/dev/null 2>&1 || return 0
  docker container inspect "$SHARED_CLOUDFLARED" >/dev/null 2>&1 ||
    { log "FOUT: cloudflared-container '$SHARED_CLOUDFLARED' bestaat niet (SHARED_CLOUDFLARED_CONTAINER in .env)" >&2; return 1; }
  if ! docker container inspect --format '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$SHARED_CLOUDFLARED" |
       tr ' ' '\n' | grep -qx "$net"; then
    docker network connect "$net" "$SHARED_CLOUDFLARED" ||
      { log "FOUT: kon '$SHARED_CLOUDFLARED' niet aan $net koppelen" >&2; return 1; }
    log "cloudflared-container '$SHARED_CLOUDFLARED' gekoppeld aan $net"
  fi
}

# Heal the shared tunnel first: a failed pull or a pending failed update must not keep it detached.
ensure_tunnel || log "waarschuwing: tunnelkoppeling mislukt, wordt na de update opnieuw geprobeerd" >&2

# Back to the previous version by hand. Recording the current images as failed keeps the timer from installing them again.
if [ "$FORCE" = --terug ]; then
  [ -s "$STACK_DIR/images.prev.env" ] || die "er is geen vorige versie om naar terug te gaan"
  ! cmp -s "$STACK_DIR/images.env" "$STACK_DIR/images.prev.env" || die "de vorige versie draait al"
  cp "$STACK_DIR/images.env" "$STACK_DIR/images.failed.env"
  cp "$STACK_DIR/images.prev.env" "$STACK_DIR/images.env"
  compose "${PROFILE[@]}" up -d --remove-orphans --wait --wait-timeout 240 && post_deploy_check || die "terugzetten mislukt; controleer de containers"
  ensure_tunnel || die "vorige versie draait, maar de tunnelkoppeling is mislukt (zie hierboven)"
  log "vorige versie draait weer; hardlopen-update@$STACK staat op mislukt tot er een nieuwere versie is (--force installeert de overgeslagen versie toch)"
  exit 0
fi

# errexit does not apply inside $(...): a failed pull must not fall back to the stale local tag.
resolve() {
  docker pull --quiet "$1:$IMAGE_CHANNEL" >/dev/null || return 1
  docker image inspect --format '{{index .RepoDigests 0}}' "$1:$IMAGE_CHANNEL"
}
new_app="$(resolve "$APP_IMAGE_REPO")" || die "pull van $APP_IMAGE_REPO:$IMAGE_CHANNEL mislukt"
new_web="$(resolve "$WEB_IMAGE_REPO")" || die "pull van $WEB_IMAGE_REPO:$IMAGE_CHANNEL mislukt"
new_env="APP_IMAGE=$new_app"$'\n'"WEB_IMAGE=$new_web"

# Images that failed before are not retried every run; the unit stays failed so it is visible
# (systemctl --failed, monitoring). Retry with --force, or wait for a newer image.
# A mode switch still runs `compose up`: otherwise the stack could be left without any tunnel.
if [ "$FORCE" != --force ] && [ -z "$MODE_SWITCHED" ] && [ "$new_env" = "$(cat "$STACK_DIR/images.failed.env" 2>/dev/null)" ]; then
  die "deze images zijn eerder mislukt; overgeslagen (gebruik --force om opnieuw te proberen)"
fi

if [ "$FORCE" != --force ] && [ -z "$MODE_SWITCHED" ] && [ "$new_env" = "$(cat "$STACK_DIR/images.env" 2>/dev/null)" ]; then
  log "geen nieuwe images ($IMAGE_CHANNEL)"
  ensure_tunnel || exit 1
  exit 0
fi

# Keep the last good version: only move images.env aside when the images really change
# (a --force on the same digests must not overwrite images.prev.env).
SAME_IMAGES=1
if [ "$new_env" != "$(cat "$STACK_DIR/images.env" 2>/dev/null)" ]; then
  SAME_IMAGES=
  cp "$STACK_DIR/images.env" "$STACK_DIR/images.prev.env" 2>/dev/null || true
fi
printf '%s\n' "$new_env" >"$STACK_DIR/images.env"
log "nieuw: ${new_app##*@} / ${new_web##*@}"

# Keep the previous images local for a rollback without the registry: a local tag stops
# `image prune` (which looks at creation date, not pull date) from removing them. Done before the
# switch, while the previous images certainly still exist; afterwards they may already be pruned.
if [ "$new_env" != "$(cat "$STACK_DIR/images.prev.env" 2>/dev/null)" ]; then
  for key in APP_IMAGE WEB_IMAGE; do
    ref="$(env_get "$key" "$STACK_DIR/images.prev.env" 2>/dev/null || true)"
    [ -n "$ref" ] || continue
    if docker image inspect "$ref" >/dev/null 2>&1; then
      docker tag "$ref" "${ref%@*}:prev-$STACK" || log "kon $ref niet als prev taggen"
    else
      log "vorige image $ref staat niet meer lokaal; geen prev-tag (terugrollen haalt hem opnieuw op)"
    fi
  done
fi

if compose "${PROFILE[@]}" up -d --remove-orphans --wait --wait-timeout 240 && post_deploy_check; then
  log "bijgewerkt en gezond"
  rm -f "$STACK_DIR/images.failed.env"
  docker image prune -f --filter "until=168h" >/dev/null
  ensure_tunnel || die "stack bijgewerkt en gezond, maar de tunnelkoppeling is mislukt (zie hierboven)"
  exit 0
fi

printf '%s\n' "$new_env" >"$STACK_DIR/images.failed.env"
compose logs --no-color --tail=100 || true
# These images already ran: the cause is the configuration or the server, so an older version would not help.
[ -z "$SAME_IMAGES" ] || die "start mislukt met dezelfde images; controleer .env, compose.yaml en de server, daarna --force"
log "start mislukt; terug naar vorige images"
if [ -s "$STACK_DIR/images.prev.env" ]; then
  cp "$STACK_DIR/images.prev.env" "$STACK_DIR/images.env"
  compose "${PROFILE[@]}" up -d --remove-orphans --wait --wait-timeout 240 || die "ook terugrollen mislukt"
  ensure_tunnel || true
  die "update mislukt, vorige versie draait weer"
fi
die "update mislukt en er is geen vorige versie"
