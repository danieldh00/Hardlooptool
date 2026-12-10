#!/usr/bin/env bash
# Tests servertaak 0007 with a fake host root and fake apt-get/sshd/systemctl/timedatectl/ss on PATH.
# Run: bash ops/servertaken/tests/0007.test.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
TASK="$HERE/../0007-host-beveiligen.sh"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
export HARDEN_ROOT="$WORK/root" FAKE_STATE="$WORK/state"
R="$HARDEN_ROOT"
mkdir -p "$R/etc/ssh/sshd_config.d" "$R/etc/apt/apt.conf.d" "$R/etc/apt/sources.list.d" "$R/root/.ssh" "$WORK/bin" "$FAKE_STATE"
echo 'ID=debian' >"$R/etc/os-release"
printf 'Include /etc/ssh/sshd_config.d/*.conf\nPasswordAuthentication yes\n' >"$R/etc/ssh/sshd_config"
echo 'deb [signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian trixie stable' >"$R/etc/apt/sources.list.d/docker.list"

fake() { printf '#!/usr/bin/env bash\n%s\n' "$2" >"$WORK/bin/$1"; chmod +x "$WORK/bin/$1"; }
fake id 'echo 0'
fake apt-get 'echo "$*" >>"$FAKE_STATE/apt"; [[ "$*" == *install* ]] && touch "$FAKE_STATE/uu_installed"; true'
fake dpkg-query '[ -e "$FAKE_STATE/uu_installed" ] && printf "install ok installed"; true'
fake sleep 'true'
export HARDEN_NTP_WAIT=2
fake sshd '
# -T prints the drop-ins (lowercased; first value wins), then the base config. With -f the drop-ins come from the
# Include directory in that file (a config copy), otherwise from the live sshd_config.d.
dir="$HARDEN_ROOT/etc/ssh/sshd_config.d"
if [ "${2:-}" = -f ]; then dir="$(sed -n "s#^Include \(.*\)/\*\.conf#\1#p" "$3")"; fi
case "$1" in
  -t) [ ! -e "$FAKE_STATE/sshd_bad" ] ;;
  -T) [ -e "$FAKE_STATE/sshd_T_fails" ] && { echo "sshd: cannot read config" >&2; exit 255; }
      cat "$dir"/*.conf 2>/dev/null | grep -v "^#" | tr "[:upper:]" "[:lower:]"
      cat "$FAKE_STATE/sshd_base" 2>/dev/null ||
        printf "passwordauthentication yes\nkbdinteractiveauthentication yes\npermitrootlogin yes\nmaxauthtries 6\n" ;;
esac'
fake systemctl '
case "$1" in
  reload) echo "$2" >>"$FAKE_STATE/reloads" ;;
  is-enabled) true ;;
  is-active) [ ! -e "$FAKE_STATE/socket_activated" ] ;;
esac'
fake timedatectl '
case "$1" in
  show) if [ "$3" = NTPSynchronized ] && [ -e "$FAKE_STATE/ntp_slow" ]; then echo no
        elif [ -e "$FAKE_STATE/ntp" ]; then echo yes; else echo no; fi ;;
  set-ntp) [ -e "$FAKE_STATE/no_ntp_client" ] && { echo "NTP not supported" >&2; exit 1; }; touch "$FAKE_STATE/ntp" ;;
esac'
fake ss 'cat "$FAKE_STATE/ss" 2>/dev/null || printf "tcp LISTEN 0 128 0.0.0.0:22 0.0.0.0:*\ntcp LISTEN 0 128 127.0.0.1:5432 0.0.0.0:*\ntcp LISTEN 0 128 [::1]:631 [::]:*\n"'
export PATH="$WORK/bin:$PATH"

pass() { echo "ok - $1"; }
fail() { echo "FAIL - $1"; cat "$WORK/out" 2>/dev/null; exit 1; }
run() { bash "$TASK" "$@" >"$WORK/out" 2>&1; }

if run; then fail "check on an unhardened host must fail"; fi
grep -q 'SSH accepteert wachtwoorden' "$WORK/out" || fail "password finding"
grep -q 'NTP staat uit' "$WORK/out" || fail "ntp finding"
grep -q 'unattended-upgrades is niet geïnstalleerd' "$WORK/out" || fail "missing package finding"
[ ! -e "$FAKE_STATE/apt" ] && [ ! -e "$R/etc/ssh/sshd_config.d/10-hardlopen.conf" ] || fail "check mode must not change anything"
pass "check mode reports findings and changes nothing"

run --apply && fail "apply without an SSH key must still report SSH"
grep -q 'SSH overgeslagen: geen authorized_keys' "$WORK/out" || fail "skip reason"
[ ! -e "$R/etc/ssh/sshd_config.d/10-hardlopen.conf" ] || fail "no drop-in without a key"
pass "without an authorized key SSH is left alone (no lock-out)"

echo 'ssh-ed25519 AAAAC3Nza test' >"$R/root/.ssh/authorized_keys"
run --apply || fail "apply with a key must leave the host clean"
grep -q 'origin=Docker' "$R/etc/apt/apt.conf.d/52hardlopen-unattended" || fail "docker origin"
grep -q 'Unattended-Upgrade "1"' "$R/etc/apt/apt.conf.d/20auto-upgrades" || fail "auto-upgrades"
grep -q 'PasswordAuthentication no' "$R/etc/ssh/sshd_config.d/10-hardlopen.conf" || fail "drop-in"
[ "$(wc -l <"$FAKE_STATE/reloads")" = 1 ] || fail "sshd reloaded once"
pass "apply configures updates (incl. Docker), key-only SSH and NTP"

run --apply || fail "second apply must pass"
[ "$(wc -l <"$FAKE_STATE/reloads")" = 1 ] || fail "unchanged drop-in must not reload sshd again"
pass "apply is idempotent"

rm "$R/etc/ssh/sshd_config.d/10-hardlopen.conf"; touch "$FAKE_STATE/sshd_bad"
if run --apply; then fail "invalid sshd config must fail"; fi
grep -q 'teruggedraaid' "$WORK/out" || fail "rollback reason"
[ ! -e "$R/etc/ssh/sshd_config.d/10-hardlopen.conf" ] || fail "invalid drop-in must be removed"
rm "$FAKE_STATE/sshd_bad"; run --apply || fail "recover"
pass "an invalid sshd config is rolled back"

printf 'tcp LISTEN 0 128 0.0.0.0:22 0.0.0.0:*\ntcp LISTEN 0 128 0.0.0.0:8080 0.0.0.0:*\nudp UNCONN 0 0 [::]:111 [::]:*\n' >"$FAKE_STATE/ss"
if run; then fail "open ports must fail"; fi
grep -q '0.0.0.0:8080' "$WORK/out" && grep -q '\[::\]:111' "$WORK/out" || fail "open ports listed"
rm "$FAKE_STATE/ss"; pass "ports listening beyond loopback (other than SSH) are reported"

echo 'ID=alpine' >"$R/etc/os-release"
if run; then fail "unsupported OS must fail"; fi
grep -q 'alleen Debian of Ubuntu' "$WORK/out" || fail "os reason"
pass "unsupported OS is refused"

echo 'ID=debian' >"$R/etc/os-release"
grep -q 'PermitRootLogin prohibit-password' "$R/etc/ssh/sshd_config.d/10-hardlopen.conf" || fail "loose root login gets tightened"
rm "$R/etc/ssh/sshd_config.d/10-hardlopen.conf"
printf "passwordauthentication yes\nkbdinteractiveauthentication yes\npermitrootlogin no\nmaxauthtries 2\n" >"$FAKE_STATE/sshd_base"
run --apply || fail "apply on a strict base must pass"
! grep -qE 'PermitRootLogin|MaxAuthTries' "$R/etc/ssh/sshd_config.d/10-hardlopen.conf" || fail "stricter settings must not be loosened"
run --apply || fail "second apply on a strict base"
[ "$(wc -l <"$FAKE_STATE/reloads")" = 3 ] || fail "no flip-flop between runs"
rm "$FAKE_STATE/sshd_base"; pass "stricter existing PermitRootLogin/MaxAuthTries are kept"

HARDEN_DOCKER_UPDATES=0 run --apply || fail "apply without docker updates"
! grep -q 'origin=Docker' "$R/etc/apt/apt.conf.d/52hardlopen-unattended" || fail "HARDEN_DOCKER_UPDATES=0 must drop the Docker origin"
mv "$R/etc/apt/sources.list.d/docker.list" "$WORK/docker.list"
run --apply || fail "apply without docker repo"
! grep -q 'origin=Docker' "$R/etc/apt/apt.conf.d/52hardlopen-unattended" || fail "no Docker origin without the Docker repo"
grep -q 'update' "$FAKE_STATE/apt" || fail "apt-get update before install"
pass "Docker updates only with the Docker repo and not with HARDEN_DOCKER_UPDATES=0"

printf 'udp UNCONN 0 0 0.0.0.0%%ens18:68 0.0.0.0:*\nudp UNCONN 0 0 [fe80::1%%ens18]:546 [::]:*\ntcp LISTEN 0 128 [::]:22 [::]:*\n' >"$FAKE_STATE/ss"
run || fail "DHCP clients and link-local must not count as open ports"
rm "$FAKE_STATE/ss"; pass "DHCP client and link-local sockets are ignored"

printf "passwordauthentication yes\nkbdinteractiveauthentication yes\npermitrootlogin forced-commands-only\n" >"$FAKE_STATE/sshd_base"
rm "$R/etc/ssh/sshd_config.d/10-hardlopen.conf"
run --apply || fail "forced-commands-only counts as strict in the check too"
rm "$FAKE_STATE/sshd_base"; pass "forced-commands-only is strict in apply and check alike"

reloads="$(wc -l <"$FAKE_STATE/reloads")"
rm "$R/etc/ssh/sshd_config.d/10-hardlopen.conf"; touch "$FAKE_STATE/socket_activated"
run --apply || fail "socket-activated sshd must not fail the run"
grep -q 'socket-activatie' "$WORK/out" || fail "socket activation is reported"
[ "$(wc -l <"$FAKE_STATE/reloads")" = "$reloads" ] || fail "no reload of an inactive service"
rm "$FAKE_STATE/socket_activated"; pass "socket-activated sshd (Ubuntu 24.04+) is not reloaded and the run completes"

cp "$R/root/.ssh/authorized_keys" "$WORK/keys.root"
rm "$R/etc/ssh/sshd_config.d/10-hardlopen.conf"
echo 'no-port-forwarding,command="echo Please login as the user debian;exit 142" ssh-ed25519 AAAAC3Nza cloud' >"$R/root/.ssh/authorized_keys"
run --apply && fail "a command= key only must not count as usable"
grep -q 'SSH overgeslagen' "$WORK/out" || fail "command= key skip reason"
mkdir -p "$R/home/beheer/.ssh"; echo 'ssh-ed25519 AAAAC3Nza beheer' >"$R/home/beheer/.ssh/authorized_keys"
SUDO_USER=ander run --apply && fail "with SUDO_USER only that user's keys count"
SUDO_USER=beheer run --apply || fail "SUDO_USER with a key"
cp "$WORK/keys.root" "$R/root/.ssh/authorized_keys"
pass "keys with command= do not count, and SUDO_USER's own key is required when set"

rm "$R/etc/ssh/sshd_config.d/10-hardlopen.conf"; touch "$FAKE_STATE/sshd_T_fails"
run --apply && fail "apply must stop when sshd -T fails"
grep -q 'kon de effectieve sshd-config' "$WORK/out" || fail "sshd -T failure is reported"
[ ! -e "$R/etc/ssh/sshd_config.d/10-hardlopen.conf" ] || fail "no drop-in with unknown effective values"
run && fail "check must fail when sshd -T fails"
grep -q 'kon de sshd-config niet lezen' "$WORK/out" || fail "check reports the unreadable config"
! grep -q 'SSH accepteert wachtwoorden' "$WORK/out" || fail "no misleading SSH findings"
rm "$FAKE_STATE/sshd_T_fails"; pass "a failing sshd -T stops apply (fail closed) and is reported by the check"

run --apply || fail "restore drop-in"
rm "$FAKE_STATE/ntp"; touch "$FAKE_STATE/no_ntp_client"
run --apply && fail "NTP off must still be a finding"
grep -q 'NTP aanzetten mislukt' "$WORK/out" || fail "set-ntp failure is reported"
grep -q 'NTP staat uit' "$WORK/out" || fail "check still runs after set-ntp failed"
rm "$FAKE_STATE/no_ntp_client"; pass "a host without NTP client gets a message instead of an aborted run"

touch "$FAKE_STATE/ntp_slow"
rm -f "$FAKE_STATE/ntp"
run --apply && fail "a sync that is still running is still a finding"
grep -q 'synchronisatie loopt nog' "$WORK/out" || fail "slow sync message"
rm "$FAKE_STATE/ntp_slow"; pass "apply waits briefly for NTP sync and says so when it is still running"

echo "all 0007 tests passed"
