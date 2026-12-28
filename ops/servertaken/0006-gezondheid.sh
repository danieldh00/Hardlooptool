#!/usr/bin/env bash
# Servertaak 0006 — gezondheidscheck van één stack (schijf, containers, jobs, logs, units, back-up, herstart).
# Doel:      één signaal naar de monitoring: OK als alles klopt, anders /fail met de reden in het journal.
#            Controleert: vrije ruimte (>= 20% op Docker-schijf en /), alle containers van de stack
#            draaien en zijn gezond, geen rijen in failed_jobs, foutregels in de app-logs (max. CHECK_MAX_ERRORS
#            per 11 minuten), de app bereikt de externe diensten (Overpass, Strava, Graph), geen mislukte hardlopen-systemd-units, laatste snapshot < 36 uur, en geen
#            openstaande herstart na updates (/var/run/reboot-required; de host herstart niet zelf).
# Gebruik:   sudo ops/servertaken/0006-gezondheid.sh <hardlopen-test|hardlopen-prod>
#            Draait elke 10 minuten via hardlopen-gezondheid@<stack>.timer (ops/systemd/).
# Vereist:   root; docker, restic, curl, systemctl; /etc/hardlopen/backup.env.
# Idempotent: ja, alleen lezen.
set -euo pipefail
source "$(dirname "$0")/lib.sh"

use_stack "${1:-}"
[ "$(id -u)" = 0 ] || die "draai als root"
require_cmd docker restic curl systemctl
load_backup_env

problems=()

free_pct() { df -P "$1" 2>/dev/null | awk 'NR==2 { gsub("%", "", $5); print 100 - $5 }'; }
# shellcheck disable=SC2086 # word splitting is intended (list of paths)
for path in ${CHECK_DISK_PATHS:-${DOCKER_DATA_ROOT:-/var/lib/docker} /}; do
  # A failing df (wrong path) must become a reported problem, not an errexit without a /fail ping.
  free="$(free_pct "$path")" || free=""
  if [[ ! "$free" =~ ^[0-9]+$ ]]; then problems+=("vrije ruimte op $path onbekend")
  elif [ "$free" -lt 20 ]; then problems+=("$path: nog $free% vrij"); fi
done

# Every running service must be healthy or have no healthcheck; one-shot migrate must have exited with 0.
while read -r name state code health; do
  [ -n "$name" ] || continue
  case "$name" in *-migrate-*)
    [ "$state" = exited ] && [ "$code" = 0 ] || problems+=("container $name: $state (exitcode $code)")
    continue ;;
  esac
  [ "$state" = running ] || { problems+=("container $name: $state"); continue; }
  # `starting` right after a (re)start or deploy is fine; a container that hangs turns `unhealthy`.
  [[ "$health" =~ ^(healthy|starting|)$ ]] || problems+=("container $name: $health")
done < <(compose ps --all --format '{{.Name}} {{.State}} {{.ExitCode}} {{.Health}}')
[ "$(compose ps --services --status running | wc -l)" -gt 0 ] || problems+=("geen draaiende containers")

# The app container must reach the internet (routeplanner tiles, Strava, Microsoft agenda). It once had none after a
# network change and nothing noticed. A TLS connect per host from inside the app container, with one retry per host.
# Hosts: CHECK_EXTERNAL_HOSTS in backup.env (space separated); the value `off` turns the check off.
ext_hosts="${CHECK_EXTERNAL_HOSTS-overpass-api.de www.strava.com graph.microsoft.com}"
if [ "$ext_hosts" != off ]; then
  # shellcheck disable=SC2086 # word splitting is intended (list of hosts)
  if ext_fail="$(compose exec -T app php -r 'foreach (array_slice($argv, 1) as $h) { for ($i = 0, $ok = false; $i < 2 && !$ok; $i++) { $s = @stream_socket_client("tls://$h:443", $e, $m, 5); $ok = $s !== false; if (!$ok) { sleep(2); } } if (!$ok) { echo "$h "; } }' -- $ext_hosts 2>/dev/null)"; then
    [ -z "${ext_fail// /}" ] || problems+=("app bereikt extern niet: ${ext_fail% } (internet of DNS in de app-container, of de dienst zelf)")
  else
    problems+=("externe bereikbaarheid vanuit de app niet te controleren")
  fi
fi

# Failed queue jobs (e.g. a security mail that never left) and errors in the app logs (audit M0-04).
if failed_jobs="$(compose exec -T db psql -U postgres -d app -tAc 'SELECT count(*) FROM failed_jobs' 2>/dev/null)"; then
  [ "${failed_jobs//[[:space:]]/}" = 0 ] || problems+=("$failed_jobs mislukte job(s) in failed_jobs (queue:failed; daarna queue:retry all of queue:flush)")
else
  problems+=("failed_jobs niet leesbaar")
fi
# Laravel's stderr channel writes "[time] production.ERROR: …" (Monolog LineFormatter; a JSON formatter via
# LOG_STDERR_FORMATTER would make this count 0). The timer runs every 10 minutes with up to 30 s random delay,
# so the window is 11 minutes: overlap may count a line twice, but no line falls between two runs.
# PHP-FPM's own lines ("[date] ERROR: …", "child … exited on signal") are deliberately not counted: no dot before
# the level. A crashing FPM shows up as an unhealthy app container instead.
if [[ ! "${CHECK_MAX_ERRORS:-0}" =~ ^[0-9]+$ ]]; then problems+=("CHECK_MAX_ERRORS ongeldig: ${CHECK_MAX_ERRORS}")
elif ! app_logs="$(compose logs --no-color --since 11m app queue scheduler 2>/dev/null)"; then problems+=("app-logs niet leesbaar")
else
  errors="$(printf '%s\n' "$app_logs" | grep -cE '\.(ERROR|CRITICAL|ALERT|EMERGENCY):')" || true
  [ "${errors:-0}" -le "${CHECK_MAX_ERRORS:-0}" ] || problems+=("$errors foutregel(s) in de app-logs van de laatste 11 minuten")
fi

# Unattended upgrades do not reboot (servertaak 0007); kernel and libc fixes only apply after a manual reboot.
if [ -e "${REBOOT_REQUIRED_FILE:-/var/run/reboot-required}" ]; then
  problems+=("herstart nodig om updates te activeren (plan een herstart van de VM)")
fi

# Only this stack's units; the health checks themselves are left out (the ping service already reports
# them), otherwise two stacks would keep each other in a failed state forever.
failed="$(systemctl list-units --failed --plain --no-legend "hardlopen-*@$STACK.service" |
  awk '{print $1}' | grep -v '^hardlopen-gezondheid@' | tr '\n' ' ')" || true
[ -z "${failed// /}" ] || problems+=("mislukte units: $failed")

# Newest snapshot time (ISO 8601 sorts lexically; restic writes UTC-offset times consistently per host).
# --no-lock: read-only, so a running prune (exclusive lock) cannot make this fail.
if ! snapshots="$(restic snapshots --no-lock --tag "$STACK" --host apps01 --json 2>/dev/null)"; then
  problems+=("restic-repository niet bereikbaar"); last=unreachable
else
  last="$(printf '%s' "$snapshots" | grep -Eo '"time":"[^"]+"' | cut -d'"' -f4 | sort | tail -n1)" || true # no snapshots: grep finds nothing
fi
if [ "$last" = unreachable ]; then :
elif [ -z "$last" ]; then problems+=("geen back-up gevonden")
else
  if ! last_s="$(date -d "$last" +%s 2>/dev/null)"; then problems+=("tijdstip laatste back-up onleesbaar: $last")
  else
    age_h=$(( ( $(date +%s) - last_s ) / 3600 ))
    [ "$age_h" -lt 36 ] || problems+=("laatste back-up is $age_h uur oud")
  fi
fi

if [ "${#problems[@]}" -gt 0 ]; then
  printf '%s\n' "${problems[@]}" | while read -r p; do log "PROBLEEM: $p"; done
  ping_url "${CHECK_PING_URL:-}" /fail
  exit 1
fi
log "gezond"
ping_url "${CHECK_PING_URL:-}"
