#!/usr/bin/env bash
# Servertaak 0008 — apps01 inrichten vanaf de Proxmox-host (draait op PVE, als root).
# Doel:      één aanroep voor de hele setup: VM apps01 opzoeken, hostnaam en tunneltoken per stack
#            vragen (op de PVE-host, verborgen invoer; token alleen bij een eigen tunnel) en servertaak 0009 in de VM uitvoeren. 0009 installeert
#            Docker, maakt de stacks aan, start ze, zet de update-timer aan en controleert /up.
# Gebruik:   op de PVE-host, met de commit-SHA waarop je wilt installeren (staat in de PR):
#              curl -fsSLO https://raw.githubusercontent.com/danieldh00/Hardlooptool/<sha>/ops/servertaken/0008-vanaf-pve-inrichten.sh
#              less 0008-vanaf-pve-inrichten.sh      # eerst lezen
#              bash 0008-vanaf-pve-inrichten.sh <sha> [--vm <naam|vmid>] [--ssh <gebruiker@adres>] [--prod]
#            --vm     naam of VMID van de VM (standaard: apps01)
#            --ssh    via ssh in plaats van de QEMU guest agent (live uitvoer; sleutel van PVE naar de VM nodig)
#            --prod   ook hardlopen-prod inrichten (pas na een release met image :stable)
#            --cloudflared <naam>  naam van de bestaande cloudflared-container (standaard: automatisch zoeken)
#            --own-tunnel          eigen tunnel per stack in plaats van de bestaande container
#            --loopback            bestaande cloudflared draait met network_mode host: web alleen op 127.0.0.1
#                                  (uitzondering op "geen hostpoorten", ADR 0005); 0009 vraagt hier zelf om
# Vereist:   Proxmox VE (qm), de VM draait, Debian/Ubuntu in de VM, en de QEMU guest agent in de VM
#            (qemu-guest-agent + "QEMU Guest Agent" aan in de VM-opties) of ssh-toegang als root.
#            Standaard gebruikt de stack je bestaande cloudflared-container in de VM (TUNNEL_MODE=shared);
#            met --own-tunnel krijgt elke stack een eigen tunnel (token nodig).
#            Vooraf in Cloudflare: Access-applicatie op de hostname(s) (ops/README.md).
# Duur:      5-15 minuten de eerste keer. Via de agent zie je de uitvoer pas aan het eind; in de VM staat
#            hij live in /var/log/hardlopen-inrichten.log.
# Idempotent: ja, nogmaals draaien werkt de stacks bij naar de opgegeven SHA (zie 0009).
# Terugdraaien: zie de kop van 0009.
# Geen hostnamen, IP's of tokens in dit script: die vraagt het bij het draaien en ze gaan alleen via stdin naar de VM.
set -euo pipefail

log() { printf '[%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
die() { log "FOUT: $*" >&2; exit 1; }

RAW_BASE="${RAW_BASE:-https://raw.githubusercontent.com/danieldh00/Hardlooptool}"
SHA="" VM="apps01" SSH_TARGET="" STACKS="hardlopen-test" TUNNEL_MODE="shared" CLOUDFLARED=""
while [ $# -gt 0 ]; do
  case "$1" in
    --vm) [ $# -ge 2 ] || die "--vm vraagt een waarde"; VM="$2"; shift 2 ;;
    --ssh) [ $# -ge 2 ] || die "--ssh vraagt een waarde"; SSH_TARGET="$2"; shift 2 ;;
    --prod) STACKS="hardlopen-test hardlopen-prod"; shift ;;
    --cloudflared) [ $# -ge 2 ] || die "--cloudflared vraagt een waarde"; CLOUDFLARED="$2"; shift 2 ;;
    --own-tunnel|--loopback)
      [ "$TUNNEL_MODE" = shared ] || die "--own-tunnel en --loopback sluiten elkaar uit"
      if [ "$1" = --own-tunnel ]; then TUNNEL_MODE="own"; else TUNNEL_MODE="loopback"; fi
      shift ;;
    -h|--help) sed -n '2,25p' "$0"; exit 0 ;;
    -*) die "onbekende optie: $1" ;;
    *) [ -z "$SHA" ] || die "onverwacht argument: $1"; SHA="$1"; shift ;;
  esac
done
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || die "geef de volledige commit-SHA (40 tekens) als eerste argument"
[ -n "$VM" ] || die "--vm vraagt een naam of VMID"
[ -z "$CLOUDFLARED" ] || [[ "$CLOUDFLARED" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]] || die "ongeldige containernaam: $CLOUDFLARED"
[ "$(id -u)" = 0 ] || die "draai als root op de PVE-host"
command -v qm >/dev/null 2>&1 || die "'qm' ontbreekt: dit script draait op de Proxmox-host"
command -v curl >/dev/null 2>&1 || die "'curl' ontbreekt"

# --- 1. Find the VM -------------------------------------------------------------------------------
if [[ "$VM" =~ ^[0-9]+$ ]]; then
  VMID="$VM"
else
  VMID="$(qm list | awk -v n="$VM" 'NR > 1 && $2 == n { print $1 }')"
  [ -n "$VMID" ] || die "geen VM met de naam '$VM' gevonden (qm list); gebruik --vm <naam|vmid>"
  [ "$(printf '%s\n' "$VMID" | wc -l)" = 1 ] || die "meerdere VM's heten '$VM'; gebruik --vm <vmid>"
fi
qm status "$VMID" | grep -q 'status: running' || die "VM $VMID draait niet (qm start $VMID)"
log "VM $VMID ($VM) gevonden en actief"

if [ -z "$SSH_TARGET" ]; then
  qm agent "$VMID" ping >/dev/null 2>&1 ||
    die "QEMU guest agent reageert niet in VM $VMID. Installeer qemu-guest-agent in de VM en zet de agent aan in de VM-opties, of gebruik --ssh root@<adres>."
  log "verbinding via de QEMU guest agent"
else
  command -v ssh >/dev/null 2>&1 || die "'ssh' ontbreekt"
  log "verbinding via ssh"
fi

# --- 2. Fetch the guest task at the same commit -------------------------------------------------------
payload_src="$(mktemp)"
trap 'rm -f "$payload_src"' EXIT
curl -fsSL "$RAW_BASE/$SHA/ops/servertaken/0009-apps01-inrichten.sh" -o "$payload_src" ||
  die "kon servertaak 0009 niet downloaden voor $SHA"
grep -q '^# Servertaak 0009' "$payload_src" || die "download van 0009 ziet er niet goed uit"

# --- 3. Ask the per-stack values (on PVE, token hidden) ---------------------------------------------
if [ "$TUNNEL_MODE" != own ]; then
  cat <<'TXT'

Vooraf in Cloudflare Zero Trust (per stack):
  1. Access > Applications: self-hosted app op de hostname, policy alleen jij, 2FA bij de IdP.
  2. Je bestaande tunnel: public hostname wordt aan het eind getoond (http://<stack>-web:8080,
     of http://localhost:<poort> met --loopback).
     Je mag hem ook nu al toevoegen; tot de stack draait geeft hij 502.
Cloudflare Access is de buitenste beveiliging: zet hem aan vóór je verdergaat.

TXT
else
  cat <<'TXT'

Vooraf in Cloudflare Zero Trust (per stack):
  1. Networks > Tunnels: maak een tunnel (cloudflared, remote-managed) en kopieer het token.
     Public hostname: jouw hostnaam -> service http://web:8080
  2. Access > Applications: self-hosted app op die hostname, policy alleen jij, 2FA bij de IdP.
Cloudflare Access is de buitenste beveiliging: zet hem aan vóór je verdergaat.

TXT
fi
read -r -p "Access-applicatie staat aan voor de hostname(s)? [j/N] " ok || die "geen invoer"
[[ "$ok" =~ ^[jJyY]$ ]] || die "eerst Cloudflare Access inrichten"

declare -A DOMAIN TOKEN
for stack in $STACKS; do
  read -r -p "Hostnaam voor $stack (bijv. hardlopen.voorbeeld.nl): " "DOMAIN[$stack]" || die "geen invoer voor $stack"
  DOMAIN[$stack]="${DOMAIN[$stack]#https://}"; DOMAIN[$stack]="${DOMAIN[$stack]%/}"
  [[ "${DOMAIN[$stack]}" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ && "${DOMAIN[$stack]}" == *.* ]] ||
    die "ongeldige hostnaam: ${DOMAIN[$stack]}"
  if [ "$TUNNEL_MODE" = own ]; then
    read -r -s -p "Tunneltoken voor $stack (wordt niet getoond): " "TOKEN[$stack]" || die "geen invoer voor $stack"; echo
    [[ "${TOKEN[$stack]}" =~ ^[A-Za-z0-9+/=_-]{20,}$ ]] || die "dat lijkt geen tunneltoken (lege of vreemde invoer)"
  fi
done

# --- 4. Build the payload: variables + guest task, only ever via stdin -------------------------------
# printf %q quotes safely; nothing of this ends up in argv, the process list or a file on the VM.
build_payload() {
  printf 'set -euo pipefail\n'
  printf 'export BP_SHA=%q BP_STACKS=%q BP_TUNNEL_MODE=%q BP_SHARED_CLOUDFLARED=%q\n' \
    "$SHA" "$STACKS" "$TUNNEL_MODE" "$CLOUDFLARED"
  for stack in $STACKS; do
    local p="BP_$(printf '%s' "${stack#hardlopen-}" | tr '[:lower:]' '[:upper:]')"
    printf 'export %s_DOMAIN=%q\n' "$p" "${DOMAIN[$stack]}"
    [ "$TUNNEL_MODE" != own ] || printf 'export %s_TUNNEL_TOKEN=%q\n' "$p" "${TOKEN[$stack]}"
  done
  printf 'exec > >(tee -a "${BP_LOG_FILE:-/var/log/hardlopen-inrichten.log}") 2>&1\n'
  # The task goes to a temp file (no secrets in it; those are in the environment) and runs with stdin
  # closed, so nothing in it can swallow the rest of the payload by reading stdin.
  printf 'task="$(mktemp)"; trap '"'"'rm -f "$task"'"'"' EXIT\n'
  printf 'cat >"$task" <<'"'"'BP_TASK_EOF'"'"'\n'
  cat "$payload_src"
  printf '\nBP_TASK_EOF\n'
  printf 'bash "$task" </dev/null\n'
}

# --- 5. Run in the VM ----------------------------------------------------------------------------------
log "servertaak 0009 starten in VM $VMID (stacks: $STACKS)"
if [ -n "$SSH_TARGET" ]; then
  build_payload | ssh -o BatchMode=yes "$SSH_TARGET" 'if [ "$(id -u)" = 0 ]; then bash -s; else sudo -n bash -s; fi' || die "0009 in de VM is mislukt (zie uitvoer hierboven)"
else
  result="$(build_payload | qm guest exec "$VMID" --pass-stdin 1 --timeout 3600 -- bash -s)" ||
    die "qm guest exec mislukte (zie /var/log/hardlopen-inrichten.log in de VM)"
  # qm returns JSON: {"exitcode":N,"exited":1,"out-data":"...","err-data":"..."}
  printf '%s' "$result" | perl -MJSON::PP -e '
    my $r = decode_json(do { local $/; <STDIN> });
    print $r->{"out-data"} // "";
    print STDERR $r->{"err-data"} // "";
    exit($r->{"exited"} ? ($r->{"exitcode"} // 1) : 124);
  ' || die "0009 in de VM is mislukt of nog bezig (zie /var/log/hardlopen-inrichten.log in de VM)"
fi
unset TOKEN

log "klaar."
for stack in $STACKS; do
  log "Controle: https://${DOMAIN[$stack]}/up geeft 200 achter Cloudflare Access."
done
[ "$TUNNEL_MODE" = own ] || log "De route voor je bestaande tunnel staat hierboven in de uitvoer van de VM (public hostname -> ...)."
