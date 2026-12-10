#!/usr/bin/env bash
# Tests for servertaak 0009 (inside apps01) with fake docker/systemctl/id and stand-ins for 0001/0002.
# Checks the orchestration: shared/own tunnel settings in .env, cloudflared detection, idempotency.
set -euo pipefail

TASK="$(cd "$(dirname "$0")/.." && pwd)/0009-apps01-inrichten.sh"
SRC="$(cd "$(dirname "$0")/../../.." && pwd)"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/bin" "$WORK/systemd" "$WORK/root"

# Small git repo standing in for the project: real template and units, stub 0001/0002.
REPO="$WORK/upstream"
mkdir -p "$REPO/ops/servertaken" "$REPO/ops/systemd"
cp "$SRC/ops/stack.env.example" "$REPO/ops/"
cp "$SRC"/ops/systemd/hardlopen-update@.* "$REPO/ops/systemd/"
cat >"$REPO/ops/servertaken/0001-stack-aanmaken.sh" <<'SH'
set -eu
d="$DASHBOARD_ROOT/$1"; mkdir -p "$d/secrets"
[ -d "$d/repo/.git" ] || git clone -q "$BP_REPO_URL" "$d/repo"
[ -f "$d/.env" ] || cp "$d/repo/ops/stack.env.example" "$d/.env"
echo "0001 $1 $2" >>"$WORK/calls"
SH
printf 'echo "0002 $*" >>"$WORK/calls"\n' >"$REPO/ops/servertaken/0002-stack-bijwerken.sh"
git -C "$REPO" init -q && git -C "$REPO" add -A &&
  git -C "$REPO" -c user.name=t -c user.email=t@example.test commit -qm init
SHA="$(git -C "$REPO" rev-parse HEAD)"

cat >"$WORK/bin/docker" <<'SH'
#!/usr/bin/env bash
case "$1" in
  compose) [ "$2" != version ] || exit 0; echo "compose $*" >>"$WORK/calls" ;;
  --version) echo "Docker version test" ;;
  version) cat "$WORK/engine" 2>/dev/null || echo 28.5.1 ;;
  ps) cat "$WORK/ps" 2>/dev/null ;;
  container) name="${@: -1}"; grep -q "^$name " "$WORK/ps" || exit 1
             [[ " $* " != *" --format "* ]] || cat "$WORK/netmode" 2>/dev/null || echo bridge ;;
esac
SH
printf '#!/usr/bin/env bash\necho "systemctl $*" >>"$WORK/calls"\n' >"$WORK/bin/systemctl"
printf '#!/usr/bin/env bash\necho 0\n' >"$WORK/bin/id"
printf '#!/usr/bin/env bash\necho "curl ${*: -1}" >>"$WORK/calls"; [ ! -e "$WORK/curlfail" ]\n' >"$WORK/bin/curl"
chmod +x "$WORK/bin/"*
export PATH="$WORK/bin:$PATH" WORK BP_REPO_URL="$REPO" DASHBOARD_ROOT="$WORK/root" SYSTEMD_DIR="$WORK/systemd"

run() { env BP_SHA="$SHA" "$@" bash "$TASK" >"$WORK/out" 2>&1; }
pass() { echo "ok - $*"; }
fail() { echo "not ok - $*"; cat "$WORK/out"; exit 1; }
ENV="$WORK/root/hardlopen-test/.env"

echo "cf-main cloudflare/cloudflared:2026.11.0" >"$WORK/ps"
echo "hardlopen-test-cloudflared-1 cloudflare/cloudflared:2026.11.0 hardlopen-test" >>"$WORK/ps"
run BP_TEST_DOMAIN=hardlopen.example.test || fail "shared run"
grep -qx 'APP_URL=https://hardlopen.example.test' "$ENV" || fail "APP_URL"
grep -qx 'APP_DOMAIN=hardlopen.example.test' "$ENV" || fail "APP_DOMAIN"
grep -qx 'TUNNEL_MODE=shared' "$ENV" || fail "mode"; grep -qx 'SHARED_CLOUDFLARED_CONTAINER=cf-main' "$ENV" || fail "container"
grep -q "0002 hardlopen-test --force" "$WORK/calls" || fail "0002 called"
grep -q "systemctl enable --now hardlopen-update@hardlopen-test.timer" "$WORK/calls" || fail "timer"
[ -f "$WORK/systemd/hardlopen-update@.timer" ] || fail "units installed"
[ ! -e "$WORK/root/hardlopen-test/secrets/tunnel_token" ] || fail "no token in shared mode"
grep -q 'http://hardlopen-test-web:8080' "$WORK/out" || fail "route shown"
grep -q 'CF_ACCESS_TEAM_DOMAIN en CF_ACCESS_AUD' "$WORK/out" || fail "access settings warning"
printf 'CF_ACCESS_TEAM_DOMAIN=team.example.test\nCF_ACCESS_AUD=abc\n' >>"$ENV"; run BP_TEST_DOMAIN=hardlopen.example.test || fail "rerun"
! grep -q 'CF_ACCESS_TEAM_DOMAIN en CF_ACCESS_AUD' "$WORK/out" || fail "no warning when filled"
sed -i '/^CF_ACCESS_TEAM_DOMAIN=team/d;/^CF_ACCESS_AUD=abc/d' "$ENV"
pass "shared tunnel: .env filled, cloudflared detected (own stack cloudflared skipped), 0002 and timer run"

cp "$ENV" "$WORK/env.before"; run BP_TEST_DOMAIN=hardlopen.example.test || fail "second run"
cmp -s "$ENV" "$WORK/env.before" || fail ".env unchanged"; pass "second run is idempotent"

echo "cf-b cloudflare/cloudflared:latest" >>"$WORK/ps"
if run BP_TEST_DOMAIN=hardlopen.example.test; then fail "ambiguous"; fi; grep -q 'meerdere' "$WORK/out" || fail "ambiguous msg"
run BP_TEST_DOMAIN=hardlopen.example.test BP_SHARED_CLOUDFLARED=cf-b || fail "named"
grep -qx 'SHARED_CLOUDFLARED_CONTAINER=cf-b' "$ENV" || fail "named container"
pass "several cloudflared containers need a name"

echo host >"$WORK/netmode"
if run BP_TEST_DOMAIN=hardlopen.example.test BP_SHARED_CLOUDFLARED=cf-b; then fail "host network needs --loopback"; fi
grep -q -- '--loopback' "$WORK/out" || fail "loopback advice"; grep -qx 'TUNNEL_MODE=shared' "$ENV" || fail "env untouched"
run BP_TEST_DOMAIN=hardlopen.example.test BP_SHARED_CLOUDFLARED=cf-b BP_TUNNEL_MODE=loopback || fail "host network"
grep -qx 'TUNNEL_MODE=loopback' "$ENV" || fail "loopback mode"; grep -qx 'WEB_LOOPBACK_PORT=18080' "$ENV" || fail "port"
grep -q 'http://localhost:18080' "$WORK/out" || fail "loopback route shown"
grep -q 'curl http://127.0.0.1:18080/up' "$WORK/calls" || fail "host check on loopback port"
echo 27.5.1 >"$WORK/engine"; if run BP_TEST_DOMAIN=hardlopen.example.test BP_SHARED_CLOUDFLARED=cf-b BP_TUNNEL_MODE=loopback; then fail "old engine"; fi
grep -q 'Docker Engine 28' "$WORK/out" || fail "old engine msg"; rm "$WORK/engine"
touch "$WORK/curlfail"; if run BP_TEST_DOMAIN=hardlopen.example.test BP_SHARED_CLOUDFLARED=cf-b BP_TUNNEL_MODE=loopback; then fail "unpublished port"; fi
grep -q 'niet bereikbaar vanaf de host' "$WORK/out" || fail "unpublished msg"; rm "$WORK/curlfail"
echo container:abc >"$WORK/netmode"
if run BP_TEST_DOMAIN=hardlopen.example.test BP_SHARED_CLOUDFLARED=cf-b; then fail "container netmode"; fi
rm "$WORK/netmode"
if run BP_TEST_DOMAIN=hardlopen.example.test BP_SHARED_CLOUDFLARED=cf-b BP_TUNNEL_MODE=loopback; then fail "loopback without host net"; fi
pass "host-networked cloudflared needs explicit --loopback and Engine 28+; container networking is refused"

run BP_TEST_DOMAIN=hardlopen.example.test BP_TUNNEL_MODE=own BP_TEST_TUNNEL_TOKEN=tok-123456 || fail "own"
grep -qx 'TUNNEL_MODE=own' "$ENV" || fail "own mode"
[ "$(cat "$WORK/root/hardlopen-test/secrets/tunnel_token")" = tok-123456 ] || fail "token written"
[ "$(stat -c %a "$WORK/root/hardlopen-test/secrets/tunnel_token")" = 444 ] || fail "token mode"
pass "own tunnel writes the token as a 0444 secret"

if run BP_TEST_DOMAIN=hardlopen.example.test BP_TUNNEL_MODE=own; then fail "own without token"; fi; pass "own tunnel needs a token"
if run BP_TEST_DOMAIN='https://x'; then fail "bad domain"; fi; pass "invalid hostname is refused"
if run BP_TEST_DOMAIN=hardlopen.example.test BP_STACKS=hardlopen-evil; then fail "bad stack"; fi; pass "unknown stack is refused"
echo "all 0009 tests passed"
