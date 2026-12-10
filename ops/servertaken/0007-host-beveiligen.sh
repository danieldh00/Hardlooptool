#!/usr/bin/env bash
# Servertaak 0007 — basisbeveiliging van de host (audit M0-03).
# Doel:      controleren en (met --apply) instellen:
#            1. automatische beveiligingsupdates (unattended-upgrades), ook voor Docker Engine als die uit
#               de Docker-apt-repository komt (uitzetten: HARDEN_DOCKER_UPDATES=0);
#            2. SSH alleen met sleutels: geen wachtwoorden, root alleen met sleutel, max. 3 pogingen;
#            3. tijdsynchronisatie (NTP) aan en gesynchroniseerd;
#            4. geen luisterende poorten naar buiten behalve SSH (alleen melden: de firewall hoort op
#               Proxmox, zie ops/README.md "Host beveiligen").
# Gebruik:   sudo ops/servertaken/0007-host-beveiligen.sh            # alleen controleren
#            sudo ops/servertaken/0007-host-beveiligen.sh --apply    # instellen, daarna controleren
# Vereist:   root; Debian of Ubuntu met systemd. Voor stap 2: minstens één authorized_keys met een sleutel
#            (anders slaat de taak SSH over, zodat je jezelf niet buitensluit).
# Duur:      < 2 minuten.
# Idempotent: ja; schrijft alleen eigen bestanden en overschrijft die met dezelfde inhoud.
# Terugdraaien: verwijder /etc/ssh/sshd_config.d/10-hardlopen.conf en `systemctl reload ssh || true`
#            (bij socket-activatie is ssh.service inactief; die melding is onschuldig);
#            verwijder /etc/apt/apt.conf.d/52hardlopen-unattended. Laat 20auto-upgrades staan: dat bestand
#            hoort bij het pakket unattended-upgrades (deze taak zet er alleen de standaardwaarden in).
# Uitkomst:  exitcode 0 als alles in orde is, 1 met een lijst open punten.
set -euo pipefail
source "$(dirname "$0")/lib.sh"

# Prefix for all host paths; only the tests set it.
R="${HARDEN_ROOT:-}"
APPLY=0
case "${1:-}" in
  --apply) APPLY=1 ;;
  "") ;;
  *) die "gebruik: $0 [--apply]" ;;
esac
[ "$(id -u)" = 0 ] || die "draai als root"
require_cmd systemctl timedatectl ss sshd
[ -r "$R/etc/os-release" ] || die "/etc/os-release ontbreekt"
os_id="$(. "$R/etc/os-release" && echo "${ID:-}")"
[[ "$os_id" =~ ^(debian|ubuntu)$ ]] || die "alleen Debian of Ubuntu ondersteund (gevonden: ${os_id:-onbekend})"

SSHD_DROPIN="$R/etc/ssh/sshd_config.d/10-hardlopen.conf"
# PermitRootLogin values that never allow a password; used by both apply and check.
STRICT_ROOT_LOGIN='no|prohibit-password|without-password|forced-commands-only'
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
UU_CONF="$R/etc/apt/apt.conf.d/52hardlopen-unattended"
AUTO_CONF="$R/etc/apt/apt.conf.d/20auto-upgrades"

# Writes a file only when the content differs. Returns 0 when written, 2 when unchanged; dies on a write error.
write_file() {
  local file="$1" content="$2"
  if [ -f "$file" ] && [ "$(cat "$file")" = "$content" ]; then return 2; fi
  { mkdir -p "$(dirname "$file")" && printf '%s\n' "$content" >"$file.tmp" && chmod 0644 "$file.tmp" && mv "$file.tmp" "$file"; } ||
    die "kon $file niet schrijven"
}

docker_from_apt_repo() {
  grep -rqs 'download.docker.com' "$R/etc/apt/sources.list" "$R/etc/apt/sources.list.d/"
}

# A usable key exists for the admin running this (SUDO_USER), or else for root or any user in /home.
# Keys with command= (cloud images put "Please login as …" on root) cannot log in and do not count.
has_ssh_key() {
  local f files=("$R/root/.ssh/authorized_keys" "$R"/home/*/.ssh/authorized_keys)
  if [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != root ]; then files=("$R/home/$SUDO_USER/.ssh/authorized_keys"); fi
  for f in "${files[@]}"; do
    [ -f "$f" ] || continue
    grep -E '^[^#]*(ssh-(ed25519|rsa)|ecdsa-sha2-|sk-ssh-ed25519@|sk-ecdsa-sha2-)' "$f" | grep -qv 'command=' && return 0
  done
  return 1
}

# Effective sshd settings without our drop-in, from a copy of the config (the live config is never touched).
sshd_effective_without_dropin() {
  mkdir -p "$TMP/sshd.d"
  find "$R/etc/ssh/sshd_config.d" -maxdepth 1 -name '*.conf' ! -name "$(basename "$SSHD_DROPIN")" -exec cp {} "$TMP/sshd.d/" \; 2>/dev/null || true
  sed "s#^[[:space:]]*Include[[:space:]]\+/etc/ssh/sshd_config\.d/#Include $TMP/sshd.d/#" "$R/etc/ssh/sshd_config" >"$TMP/sshd_config"
  # Fail closed: with empty output the caller would write looser defaults over a stricter setting.
  sshd -T -f "$TMP/sshd_config" || die "kon de effectieve sshd-config (zonder eigen drop-in) niet bepalen; SSH niet gewijzigd"
}

apply_updates() {
  log "automatische updates instellen"
  DEBIAN_FRONTEND=noninteractive apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq unattended-upgrades >/dev/null
  local uu='// Managed by ops/servertaken/0007. Security updates come from the distribution defaults
// (50unattended-upgrades); this file only adds what Hardlopen host needs.
Unattended-Upgrade::Automatic-Reboot "false";
Unattended-Upgrade::Remove-Unused-Kernel-Packages "true";'
  if [ "${HARDEN_DOCKER_UPDATES:-1}" = 1 ] && docker_from_apt_repo; then
    # Docker restarts the containers after an engine update (restart: unless-stopped brings them back).
    uu+=$'\nUnattended-Upgrade::Origins-Pattern:: "origin=Docker";'
  fi
  local rc=0
  write_file "$UU_CONF" "$uu" || rc=$?
  [ "$rc" = 0 ] && log "  $UU_CONF bijgewerkt"
  rc=0
  write_file "$AUTO_CONF" 'APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";' || rc=$?
  [ "$rc" = 0 ] && log "  $AUTO_CONF bijgewerkt"
  return 0
}

apply_ssh() {
  if ! has_ssh_key; then
    log "SSH overgeslagen: geen authorized_keys met een sleutel gevonden (eerst een sleutel plaatsen)"
    return 0
  fi
  grep -qsE '^[[:space:]]*Include[[:space:]]+/etc/ssh/sshd_config\.d/' "$R/etc/ssh/sshd_config" ||
    { log "SSH overgeslagen: sshd_config leest sshd_config.d/ niet in"; return 0; }
  log "SSH alleen met sleutels"
  # sshd uses the first value it reads; 10- sorts before cloud-init's 50- file that enables passwords.
  local had=0 rc=0
  [ -f "$SSHD_DROPIN" ] && had=1 && cp "$SSHD_DROPIN" "$SSHD_DROPIN.bak"
  # Never loosen a stricter existing setting: read the effective values without our own drop-in.
  local effective root_login max_tries
  effective="$(sshd_effective_without_dropin)" || exit 1
  root_login="$(awk '/^permitrootlogin /{print $2}' <<<"$effective")"
  max_tries="$(awk '/^maxauthtries /{print $2}' <<<"$effective")"
  [ -n "$root_login" ] || die "sshd -T gaf geen PermitRootLogin; SSH niet gewijzigd"
  local content='# Managed by ops/servertaken/0007.
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitEmptyPasswords no
X11Forwarding no'
  [[ "$root_login" =~ ^($STRICT_ROOT_LOGIN)$ ]] ||
    content+=$'\nPermitRootLogin prohibit-password'
  [[ "$max_tries" =~ ^[0-9]+$ ]] && [ "$max_tries" -le 3 ] || content+=$'\nMaxAuthTries 3'
  write_file "$SSHD_DROPIN" "$content" || rc=$?
  if [ "$rc" = 0 ]; then
    if ! sshd -t; then
      if [ "$had" = 1 ]; then mv "$SSHD_DROPIN.bak" "$SSHD_DROPIN"; else rm -f "$SSHD_DROPIN"; fi
      die "sshd-configuratie ongeldig; wijziging teruggedraaid"
    fi
    # With socket activation (Ubuntu 24.04+) ssh.service is often inactive: every new connection reads the config.
    if systemctl is-active --quiet ssh 2>/dev/null; then systemctl reload ssh
    elif systemctl is-active --quiet sshd 2>/dev/null; then systemctl reload sshd
    else log "  sshd draait via socket-activatie; nieuwe verbindingen gebruiken de nieuwe config"; fi
    log "  bestaande sessies blijven open; test een nieuwe sessie vóór je uitlogt"
  fi
  rm -f "$SSHD_DROPIN.bak"
}

apply_ntp() {
  [ "$(timedatectl show -p NTP --value 2>/dev/null)" = yes ] && return 0
  log "tijdsynchronisatie aanzetten"
  # Minimal installs may lack an NTP client; report it instead of stopping before the check.
  if ! timedatectl set-ntp true; then
    log "  NTP aanzetten mislukt: installeer systemd-timesyncd of chrony"
    return 0
  fi
  # The first sync usually takes a few seconds; wait briefly so the check below does not report a false problem.
  local i
  for i in $(seq 1 "${HARDEN_NTP_WAIT:-30}"); do
    [ "$(timedatectl show -p NTPSynchronized --value 2>/dev/null)" = yes ] && return 0
    sleep 1
  done
  log "  synchronisatie loopt nog; draai de taak over een minuut opnieuw zonder --apply"
}

if [ "$APPLY" = 1 ]; then
  apply_updates
  apply_ssh
  apply_ntp
fi

# ---- Check (always, also after --apply) ----
problems=()

# Without the package apt.systemd.daily calls nothing, even with the right settings and timers.
dpkg-query -W -f='${Status}' unattended-upgrades 2>/dev/null | grep -q 'install ok installed' ||
  problems+=("unattended-upgrades is niet geïnstalleerd")
[ -f "$AUTO_CONF" ] && grep -q 'Unattended-Upgrade "1"' "$AUTO_CONF" ||
  problems+=("automatische updates staan niet aan")
# apt-daily refreshes the package lists, apt-daily-upgrade installs; without the first no new fixes arrive.
for timer in apt-daily.timer apt-daily-upgrade.timer; do
  systemctl is-enabled --quiet "$timer" 2>/dev/null || problems+=("$timer staat niet aan")
done

if sshd_effective="$(sshd -T 2>/dev/null)" && [ -n "$sshd_effective" ]; then
  grep -qx 'passwordauthentication no' <<<"$sshd_effective" || problems+=("SSH accepteert wachtwoorden")
  grep -qx 'kbdinteractiveauthentication no' <<<"$sshd_effective" || problems+=("SSH accepteert keyboard-interactive")
  grep -qxE "permitrootlogin ($STRICT_ROOT_LOGIN)" <<<"$sshd_effective" ||
    problems+=("root mag met wachtwoord inloggen via SSH")
else
  sshd_effective=""
  problems+=("kon de sshd-config niet lezen (sshd -T faalt)")
fi

[ "$(timedatectl show -p NTP --value 2>/dev/null)" = yes ] || problems+=("NTP staat uit")
[ "$(timedatectl show -p NTPSynchronized --value 2>/dev/null)" = yes ] || problems+=("klok niet gesynchroniseerd")

ssh_ports="$(awk '/^port /{print $2}' <<<"$sshd_effective" | paste -sd '|' -)"
ssh_ports="${ssh_ports:-22}"
# Listening sockets that are not loopback-only and not SSH (Docker publishes nothing: traffic comes via the tunnel).
# Left out: DHCP clients (UDP 68/546) and link-local addresses, which are not reachable from outside the segment.
open_ports="$(ss -H -tuln | awk '{print $1, $5}' |
  grep -vE ' (127\.[0-9.]+|\[::1\]|::1|\[::ffff:127\.[0-9.]+\])(%[^:]+)?:' |
  grep -vE ' \[?fe80:' |
  grep -vE '^udp .*:(68|546)$' |
  grep -vE ":($ssh_ports)\$" | awk '{print $2}' | sort -u | tr '\n' ' ')" || true
[ -z "${open_ports// /}" ] || problems+=("luisterende poorten naar buiten: $open_ports(sluit ze of blokkeer ze in de Proxmox-firewall)")

if [ "${#problems[@]}" -eq 0 ]; then
  log "host in orde"
  exit 0
fi
log "open punten:"
for p in "${problems[@]}"; do log "  - $p"; done
[ "$APPLY" = 1 ] || log "draai met --apply om updates, SSH en NTP in te stellen"
exit 1
