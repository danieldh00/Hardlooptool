#!/usr/bin/env bash
# Tests for servertaak 0008 with a fake qm/id and a local stand-in for 0009 (no Proxmox, no VM).
# Checks VM lookup, input validation and that hostnames/tokens only travel via stdin, never via argv.
set -euo pipefail

TASK="$(cd "$(dirname "$0")/.." && pwd)/0008-vanaf-pve-inrichten.sh"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
SHA=0123456789abcdef0123456789abcdef01234567
mkdir -p "$WORK/bin" "$WORK/raw/$SHA/ops/servertaken"

# Stand-in for 0009: prints the variables it received.
cat >"$WORK/raw/$SHA/ops/servertaken/0009-apps01-inrichten.sh" <<'SH'
# Servertaak 0009 (stand-in)
cat >/dev/null   # reads stdin, like `compose exec -T`: must not swallow the rest of the task
env | grep '^BP_' | sort
SH

# Fake qm: VM 105 "apps01" running; `guest exec` runs the payload from stdin and answers like qm (JSON).
cat >"$WORK/bin/qm" <<'SH'
#!/usr/bin/env bash
echo "$*" >>"$WORK/qm-argv"
case "$1" in
  list) printf '      VMID NAME                 STATUS\n       105 apps01               running\n       106 other                stopped\n' ;;
  status) echo "status: running" ;;
  agent) [ ! -e "$WORK/noagent" ] ;;
  guest)
    cat >"$WORK/payload"
    out="$(bash "$WORK/payload" 2>/dev/null)"; code=$?
    OUT="$out" CODE="$code" perl -MJSON::PP -e 'print encode_json({exitcode => $ENV{CODE}+0, exited => 1, "out-data" => "$ENV{OUT}\n"})' ;;
esac
SH
printf '#!/usr/bin/env bash\necho 0\n' >"$WORK/bin/id"
chmod +x "$WORK/bin/qm" "$WORK/bin/id"
export PATH="$WORK/bin:$PATH" WORK RAW_BASE="file://$WORK/raw" BP_LOG_FILE="$WORK/guest.log"

run() { bash "$TASK" "$@" >"$WORK/out" 2>&1; }
pass() { echo "ok - $*"; }
fail() { echo "not ok - $*"; cat "$WORK/out"; exit 1; }

printf 'j\nhardlopen.example.test\n' | run "$SHA" || fail "shared run"
grep -q 'BP_TEST_DOMAIN=hardlopen.example.test' "$WORK/out" || fail "domain passed"
grep -q 'BP_TUNNEL_MODE=shared' "$WORK/out" || fail "shared mode passed"
! grep -q 'TUNNEL_TOKEN' "$WORK/payload" || fail "no token in shared mode"
grep -q 'guest exec 105 --pass-stdin 1' "$WORK/qm-argv" || fail "uses VM 105 via agent"
grep -q 'route voor je bestaande tunnel' "$WORK/out" || fail "route hint shown"
pass "shared tunnel: finds apps01, passes the hostname via stdin and shows the route"

: >"$WORK/qm-argv"
printf 'j\nhardlopen.example.test\nAbCdEfGhIjKlMnOpQrStUvWxYz0123456789==\n' | run "$SHA" --own-tunnel || fail "own run"
grep -q 'BP_TEST_TUNNEL_TOKEN=AbCdEf' "$WORK/out" || fail "token reaches the guest"
! grep -q 'AbCdEf\|hardlopen.example.test' "$WORK/qm-argv" || fail "secrets must not be in argv"
pass "own tunnel: token reaches the guest via stdin, never via argv"

printf 'j\nhardlopen.example.test\n' | run "$SHA" --cloudflared cf-main || fail "named container"
grep -q 'BP_SHARED_CLOUDFLARED=cf-main' "$WORK/out" || fail "container name passed"
pass "--cloudflared passes the container name"

if printf 'n\n' | run "$SHA"; then fail "must stop without Access"; fi
grep -q 'Cloudflare Access' "$WORK/out" || fail "access message"; pass "refuses to continue without Cloudflare Access"

if printf 'j\nhttps://bad host\n' | run "$SHA"; then fail "bad hostname"; fi; pass "invalid hostname is refused"
if run "$SHA" --vm nope </dev/null; then fail "unknown vm"; fi; grep -q "geen VM met de naam" "$WORK/out" || fail "vm msg"
pass "unknown VM is refused"
touch "$WORK/noagent"; if run "$SHA" </dev/null; then fail "no agent"; fi; grep -q 'guest agent' "$WORK/out" || fail "agent msg"
rm "$WORK/noagent"; pass "missing guest agent is explained"
if run abc </dev/null; then fail "bad sha"; fi; pass "short SHA is refused"
if run "$SHA" --vm </dev/null; then fail "missing value"; fi; grep -q 'vraagt een waarde' "$WORK/out" || fail "value msg"
pass "option without value is refused with a message"
if run "$SHA" --own-tunnel --loopback </dev/null; then fail "exclusive modes"; fi; grep -q 'sluiten elkaar uit' "$WORK/out" || fail "exclusive msg"
pass "--own-tunnel and --loopback together are refused"
if printf 'j\n' | run "$SHA"; then fail "eof"; fi; grep -q 'geen invoer' "$WORK/out" || fail "eof msg"; pass "EOF on a prompt stops with a message"
printf 'j\nhardlopen.example.test\n' | run "$SHA" --loopback || fail "loopback run"
grep -q 'BP_TUNNEL_MODE=loopback' "$WORK/out" || fail "loopback passed on"; pass "--loopback is passed on to 0009"
echo "all 0008 tests passed"
