#!/usr/bin/env bash
# Tests servertaak 0002 with a fake `docker` on PATH. Run: bash ops/servertaken/tests/0002.test.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
TASK="$HERE/../0002-stack-bijwerken.sh"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT

export DASHBOARD_ROOT="$WORK/root" FAKE_STATE="$WORK/state"
STACK_DIR="$DASHBOARD_ROOT/hardlopen-test"
mkdir -p "$STACK_DIR/repo/ops" "$STACK_DIR/secrets" "$WORK/bin" "$FAKE_STATE"
echo tok >"$STACK_DIR/secrets/tunnel_token"
touch "$STACK_DIR/repo/ops/compose.yaml" "$STACK_DIR/images.env"
cat >"$STACK_DIR/.env" <<'ENV'
STACK_NAME=hardlopen-test
IMAGE_CHANNEL=master
APP_IMAGE_REPO=ghcr.io/x/app
WEB_IMAGE_REPO=ghcr.io/x/web
ROBOTS_TAG="noindex, nofollow"
APP_URL=https://hardlopen.example.test
APP_DOMAIN=hardlopen.example.test
ENV

# Fake docker: digest comes from $FAKE_STATE/digest, `compose up` fails when $FAKE_STATE/fail exists.
cat >"$WORK/bin/docker" <<'SH'
#!/usr/bin/env bash
case "$1" in
  pull) [ ! -e "$FAKE_STATE/pullfail" ] || exit 1; exit 0 ;;
  tag) echo "$2 $3" >>"$FAKE_STATE/tags"; exit 0 ;;
  ps) if [[ " $* " == *"service=web"* ]]; then cat "$FAKE_STATE/webport" 2>/dev/null; else cat "$FAKE_STATE/orphan" 2>/dev/null; fi; exit 0 ;;
  rm) echo "$*" >>"$FAKE_STATE/rms"; exit 0 ;;
  network) case "$2" in inspect) [ -e "$FAKE_STATE/net" ] ;; connect) [ ! -e "$FAKE_STATE/connectfail" ] || exit 1; echo "$3 $4" >>"$FAKE_STATE/connects" ;;
             disconnect) echo "$3 $4" >>"$FAKE_STATE/disconnects" ;; esac ;;
  container) [ -e "$FAKE_STATE/cf" ] || exit 1; [[ " $* " != *" --format "* ]] || cat "$FAKE_STATE/cf" ;;
  image) if [ -e "$FAKE_STATE/noimage" ] && [ "$2" = inspect ] && [[ " $* " != *" --format "* ]]; then exit 1; fi; echo "${@: -1}@sha256:$(cat "$FAKE_STATE/digest")" | sed 's/:master@/@/' ;;
  compose) if [[ " $* " == *" exec "* ]]; then path="${@: -1}"; path="${path#http://127.0.0.1:8080}"
             case "$path" in /up|/) c=200 ;; /sanctum/csrf-cookie) c=204 ;; *) c=401 ;; esac
             [[ ! -e "$FAKE_STATE/routegone" || "$path" != /api/watch/* ]] || c=404
             echo "  HTTP/1.1 $c Fake" >&2; [ "$c" -lt 400 ] || exit 1; exit 0; fi
           if [[ " $* " == *" up "* ]]; then echo up >>"$FAKE_STATE/ups"; echo "$*" >"$FAKE_STATE/lastup"; [ ! -e "$FAKE_STATE/fail" ] || exit 1; if [ -e "$FAKE_STATE/failonce" ]; then rm "$FAKE_STATE/failonce"; exit 1; fi; fi; exit 0 ;;
  *) exit 0 ;;
esac
SH
chmod +x "$WORK/bin/docker"
# Fake id: root unless $FAKE_STATE/uid says otherwise.
printf '#!/usr/bin/env bash\ncat "%s/uid" 2>/dev/null || echo 0\n' "$FAKE_STATE" >"$WORK/bin/id"
chmod +x "$WORK/bin/id"
export PATH="$WORK/bin:$PATH" DOCKER_DATA_ROOT="$WORK" POST_DEPLOY_RETRY_SLEEP=0
run() { bash "$TASK" hardlopen-test "$@" >"$WORK/out" 2>&1; }
ups() { wc -l <"$FAKE_STATE/ups" 2>/dev/null | tr -d ' ' || echo 0; }
pass() { echo "ok - $*"; }
fail() { echo "not ok - $*"; cat "$WORK/out"; exit 1; }


echo aaa >"$FAKE_STATE/digest"
run || fail "first update"; grep -q 'sha256:aaa' "$STACK_DIR/images.env" || fail "digest written"; pass "first update writes digests"
n=$(ups); run || fail "no-op"; [ "$(ups)" = "$n" ] || fail "no-op must not restart"; pass "same digest is a no-op"

echo bbb >"$FAKE_STATE/digest"; touch "$FAKE_STATE/fail"
if run; then fail "broken update must fail"; fi
grep -q 'sha256:aaa' "$STACK_DIR/images.env" || fail "rolled back"; grep -q 'sha256:bbb' "$STACK_DIR/images.failed.env" || fail "failed recorded"
pass "broken update rolls back and is recorded"
n=$(ups); if run; then fail "known broken must fail"; fi; [ "$(ups)" = "$n" ] || fail "known broken must not restart"
pass "known broken digest is skipped and fails visibly"

rm "$FAKE_STATE/fail"
# Containers healthy but a route is gone (like /api/watch once was): the update must roll back.
touch "$FAKE_STATE/routegone"; if run --force; then fail "missing route must fail the update"; fi
grep -q 'functionele check mislukt: /api/watch/' "$WORK/out" || fail "missing route reported"
grep -q 'sha256:aaa' "$STACK_DIR/images.env" || fail "rolled back on missing route"
rm "$FAKE_STATE/routegone"; pass "healthy containers with a missing route roll back"
run --force || fail "force"; grep -q 'sha256:bbb' "$STACK_DIR/images.env" || fail "forced"
[ ! -e "$STACK_DIR/images.failed.env" ] || fail "failed file cleared"; pass "--force retries and clears the failure"
grep -qx 'ghcr.io/x/app@sha256:aaa ghcr.io/x/app:prev-hardlopen-test' "$FAKE_STATE/tags" || fail "prev app tagged"
pass "previous images are tagged locally for rollback"

touch "$FAKE_STATE/fail"; if run --force; then fail "forced broken must fail"; fi
grep -q 'sha256:aaa' "$STACK_DIR/images.prev.env" || fail "prev kept";
grep -q 'sha256:bbb' "$STACK_DIR/images.env" || fail "a failure without new images must not go back to an older version"
if run; then fail "the failure must stay visible"; fi
rm "$FAKE_STATE/fail"; pass "--force on the same digests keeps the previous good version"

# A previous image that is already gone locally must not break or even warn the update; it is only logged.
: >"$FAKE_STATE/tags"; touch "$FAKE_STATE/noimage"; echo qqq >"$FAKE_STATE/digest"
run || fail "update with missing previous image"
grep -q 'niet meer lokaal' "$WORK/out" || fail "missing previous image is logged"
[ ! -s "$FAKE_STATE/tags" ] || fail "no tag attempt for a missing image"
rm "$FAKE_STATE/noimage"; pass "a missing previous image is logged, not tagged, and does not fail the update"


echo ccc >"$FAKE_STATE/digest"; touch "$FAKE_STATE/pullfail"; n=$(ups); before="$(cat "$STACK_DIR/images.env")"
if run; then fail "failed pull must fail"; fi
grep -q 'pull van' "$WORK/out" || fail "pull error reported"; [ "$(ups)" = "$n" ] || fail "failed pull must not restart"
[ "$(cat "$STACK_DIR/images.env")" = "$before" ] || fail "images.env untouched"; rm "$FAKE_STATE/pullfail"
pass "failed pull fails visibly instead of using the stale local tag"

# A release that starts fine but does not work: --terug goes back, and the timer leaves it that way until a newer image.
run --force || fail "good start for --terug"; good="$(cat "$STACK_DIR/images.env")"
echo rrr >"$FAKE_STATE/digest"; run || fail "bad release starts fine"
echo no >"$FAKE_STATE/pullfail"; run --terug || fail "--terug"; rm "$FAKE_STATE/pullfail"
[ "$(cat "$STACK_DIR/images.env")" = "$good" ] || fail "previous images are back"
grep -q 'sha256:rrr' "$STACK_DIR/images.failed.env" || fail "bad release recorded as failed"
n=$(ups); if run; then fail "the skipped release must stay visible"; fi
[ "$(ups)" = "$n" ] && [ "$(cat "$STACK_DIR/images.env")" = "$good" ] || fail "the timer must not install the bad release again"
if run --terug; then fail "--terug twice"; fi; grep -q 'draait al' "$WORK/out" || fail "--terug twice reason"
echo sss >"$FAKE_STATE/digest"; run || fail "newer release after --terug"
grep -q 'sha256:sss' "$STACK_DIR/images.env" && [ ! -e "$STACK_DIR/images.failed.env" ] || fail "newer release installed"
pass "--terug restores the previous version until a newer release"

if run --forse; then fail "unknown option"; fi; grep -q 'onbekende optie' "$WORK/out" || fail "option error"
pass "unknown option is refused"

echo 1000 >"$FAKE_STATE/uid"; if run; then fail "non-root"; fi; grep -q 'draai als root' "$WORK/out" || fail "root error"
rm "$FAKE_STATE/uid"; pass "non-root is refused"

sed -i 's#^APP_URL=.*#APP_URL=https://<hostnaam>#' "$STACK_DIR/.env"
if run; then fail "placeholder"; fi; grep -q 'vul APP_URL' "$WORK/out" || fail "placeholder error"
sed -i 's#^APP_URL=.*#APP_URL=https://hardlopen.example.test#' "$STACK_DIR/.env"
sed -i 's#^APP_DOMAIN=.*#APP_DOMAIN=<hostnaam>#' "$STACK_DIR/.env"; if run; then fail "domain placeholder"; fi
grep -q 'vul APP_URL' "$WORK/out" || fail "domain placeholder error"
sed -i 's#^APP_DOMAIN=.*#APP_DOMAIN=#' "$STACK_DIR/.env"; if run; then fail "empty domain"; fi
grep -q 'vul APP_URL' "$WORK/out" || fail "empty domain error"
sed -i 's#^APP_DOMAIN=.*#APP_DOMAIN=hardlopen.example.test#' "$STACK_DIR/.env"; pass "placeholder or empty hostname is refused"

# Shared tunnel: no token needed, existing cloudflared gets attached to the stack's tunnel network.
mv "$STACK_DIR/secrets/tunnel_token" "$WORK/token.bak"
printf 'TUNNEL_MODE=shared\nSHARED_CLOUDFLARED_CONTAINER=cloudflared\n' >>"$STACK_DIR/.env"
touch "$FAKE_STATE/net"; echo "bridge " >"$FAKE_STATE/cf"
echo abc123 >"$FAKE_STATE/orphan"; rm -f "$FAKE_STATE/lastup"
run || fail "shared no-op"; [ -e "$STACK_DIR/secrets/tunnel_token" ] && [ ! -s "$STACK_DIR/secrets/tunnel_token" ] || fail "empty tunnel_token placeholder in shared mode"
[ -e "$FAKE_STATE/lastup" ] || fail "mode switch recreates the stack without new images"
grep -qx 'hardlopen-test_tunnel cloudflared' "$FAKE_STATE/connects" || fail "connected"
grep -qx 'rm -f abc123' "$FAKE_STATE/rms" || fail "old own cloudflared removed"; rm "$FAKE_STATE/orphan"
echo def456 >"$FAKE_STATE/orphan"; rm -f "$FAKE_STATE/lastup"; run || fail "switch without new images"
[ -e "$FAKE_STATE/lastup" ] || fail "mode switch recreates the stack without new images"; rm "$FAKE_STATE/orphan"
pass "shared tunnel attaches the existing cloudflared without a token and removes the old own one (and recreates web)"
echo "bridge hardlopen-test_tunnel " >"$FAKE_STATE/cf"; n=$(wc -l <"$FAKE_STATE/connects")
run || fail "shared already connected"; [ "$(wc -l <"$FAKE_STATE/connects")" = "$n" ] || fail "no double connect"
pass "shared tunnel is idempotent"
rm "$FAKE_STATE/cf"; if run; then fail "missing cloudflared"; fi; grep -q 'bestaat niet' "$WORK/out" || fail "missing msg"
pass "missing shared cloudflared fails visibly"
echo "bridge " >"$FAKE_STATE/cf"; touch "$FAKE_STATE/connectfail"
echo ddd >"$FAKE_STATE/digest"; if run; then fail "update ok but attach failed must fail"; fi
grep -q 'tunnelkoppeling is mislukt' "$WORK/out" || fail "attach failure after update"
grep -q 'sha256:ddd' "$STACK_DIR/images.env" || fail "healthy update kept"
grep -q 'prev-hardlopen-test' "$FAKE_STATE/tags" || fail "prev still tagged"
pass "failed attachment after a healthy update fails visibly but keeps the update and the prev tag"
echo eee >"$FAKE_STATE/digest"; touch "$FAKE_STATE/failonce"; if run; then fail "broken update"; fi
grep -q 'vorige versie draait weer' "$WORK/out" || fail "rollback message survives a failed attachment"
rm "$FAKE_STATE/connectfail"
pass "rollback message stays visible when the attachment also fails"
echo "bridge " >"$FAKE_STATE/cf"; n=$(wc -l <"$FAKE_STATE/connects")
if run; then fail "known broken"; fi; [ "$(wc -l <"$FAKE_STATE/connects")" -gt "$n" ] || fail "tunnel healed despite pending failed update"
n=$(wc -l <"$FAKE_STATE/connects"); touch "$FAKE_STATE/pullfail"
if run; then fail "pull failure"; fi; [ "$(wc -l <"$FAKE_STATE/connects")" -gt "$n" ] || fail "tunnel healed despite pull failure"
rm "$FAKE_STATE/pullfail" "$FAKE_STATE/cf" "$STACK_DIR/images.failed.env"
pass "shared tunnel heals before pulls and before the failed-update skip"
sed -i 's/^TUNNEL_MODE=.*/TUNNEL_MODE=tunnel/' "$STACK_DIR/.env"
if run --force; then fail "unknown mode"; fi; grep -q 'TUNNEL_MODE moet own, shared of loopback zijn' "$WORK/out" || fail "mode msg"
pass "unknown TUNNEL_MODE is refused"
sed -i 's/^TUNNEL_MODE=.*/TUNNEL_MODE=loopback/' "$STACK_DIR/.env"
if run --force; then fail "loopback without port"; fi; grep -q 'WEB_LOOPBACK_PORT' "$WORK/out" || fail "port msg"
echo 'WEB_LOOPBACK_PORT=18080' >>"$STACK_DIR/.env"; echo "bridge hardlopen-test_tunnel " >"$FAKE_STATE/cf"; run --force || fail "loopback"
grep -qx 'hardlopen-test_tunnel cloudflared' "$FAKE_STATE/disconnects" || fail "shared cloudflared detached"; rm "$FAKE_STATE/cf"
grep -q 'compose.loopback.yaml' "$FAKE_STATE/lastup" || fail "loopback override used"
! grep -q 'profile tunnel' "$FAKE_STATE/lastup" || fail "no own cloudflared in loopback"
pass "loopback mode publishes web via the loopback override and detaches the shared cloudflared"
sed -i 's/^TUNNEL_MODE=.*/TUNNEL_MODE=shared/' "$STACK_DIR/.env"; echo web123 >"$FAKE_STATE/webport"; echo "bridge hardlopen-test_tunnel " >"$FAKE_STATE/cf"; rm -f "$FAKE_STATE/lastup"
run || fail "back from loopback"; [ -e "$FAKE_STATE/lastup" ] || fail "web recreated after leaving loopback"
! grep -q 'compose.loopback.yaml' "$FAKE_STATE/lastup" || fail "no loopback override after leaving loopback"; rm "$FAKE_STATE/webport" "$FAKE_STATE/cf"
pass "leaving loopback recreates web without the host port, also without new images"
sed -i '/^WEB_LOOPBACK_PORT=/d' "$STACK_DIR/.env"
sed -i '/^TUNNEL_MODE=/d;/^SHARED_CLOUDFLARED_CONTAINER=/d' "$STACK_DIR/.env"; mv "$WORK/token.bak" "$STACK_DIR/secrets/tunnel_token"

sed -i 's/^IMAGE_CHANNEL=.*/IMAGE_CHANNEL=evil;rm/' "$STACK_DIR/.env"
if run; then fail "invalid channel"; fi; pass "invalid IMAGE_CHANNEL is refused"
sed -i 's/^IMAGE_CHANNEL=.*/IMAGE_CHANNEL=master/' "$STACK_DIR/.env"
[ -f "$STACK_DIR/secrets/graph_client_secret" ] || fail "graph placeholder"
[ ! -s "$STACK_DIR/secrets/graph_client_secret" ] || fail "graph placeholder must be empty"
rm -f "$STACK_DIR/secrets/graph_client_secret"; echo keep >"$STACK_DIR/secrets/graph_client_secret"; run || true
grep -qx keep "$STACK_DIR/secrets/graph_client_secret" || fail "existing graph secret overwritten"
pass "empty graph_client_secret placeholder is created once and never overwritten"
[ ! -e "$STACK_DIR/secrets/oauth_private_key" ] || fail "oauth_private_key is generated by the app, not by 0002"
pass "0002 creates no OAuth key (the app does, ADR 0019)"

[ "$(wc -l <"$FAKE_STATE/rms")" = 2 ] || fail "own mode never removes cloudflared"; pass "own mode keeps its cloudflared"
# Channel master: a new origin/master commit updates the repo and forces `compose up`, even with the same digests.
git -c init.defaultBranch=master init -q --bare "$WORK/origin.git"
mkdir -p "$WORK/seed/ops/servertaken"; cp "$TASK" "$HERE/../lib.sh" "$WORK/seed/ops/servertaken/"; touch "$WORK/seed/ops/compose.yaml"
git -C "$WORK/seed" -c init.defaultBranch=master init -q
git -C "$WORK/seed" -c user.name=t -c user.email=t@t add -A; git -C "$WORK/seed" -c user.name=t -c user.email=t@t commit -qm one
git -C "$WORK/seed" push -q "$WORK/origin.git" master
rm -rf "$STACK_DIR/repo"; git clone -q "$WORK/origin.git" "$STACK_DIR/repo"
run || fail "synced repo, same commit"; n=$(ups); run || fail "no-op"; [ "$(ups)" = "$n" ] || fail "same commit must not restart"
pass "same repo commit and digest is a no-op"
echo "# infra" >>"$WORK/seed/ops/compose.yaml"
git -C "$WORK/seed" -c user.name=t -c user.email=t@t commit -qam two; git -C "$WORK/seed" push -q "$WORK/origin.git" master
run || fail "repo update"; [ "$(ups)" = "$((n+1))" ] || fail "new ops commit must run compose up once"
grep -q "infra" "$STACK_DIR/repo/ops/compose.yaml" || fail "repo not updated"
pass "new origin/master commit updates the repo and restarts the stack"
n=$(ups); run || fail "after update"; [ "$(ups)" = "$n" ] || fail "must settle after update"
pass "settles after the repo update"
git -C "$STACK_DIR/repo" checkout -q HEAD~1; sed -i 's/^IMAGE_CHANNEL=.*/IMAGE_CHANNEL=stable/' "$STACK_DIR/.env"
n=$(ups); run || fail "stable"; [ "$(git -C "$STACK_DIR/repo" rev-parse HEAD)" != "$(git -C "$STACK_DIR/repo" rev-parse origin/master)" ] || fail "stable must not move the repo"
pass "channel stable leaves the repo alone"
sed -i 's/^IMAGE_CHANNEL=.*/IMAGE_CHANNEL=master/' "$STACK_DIR/.env"

echo "all 0002 tests passed"
