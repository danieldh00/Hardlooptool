#!/usr/bin/env bash
# Tests ops/servertaken.sh with real git checkouts and a fake docker, systemctl and id. The script goes in on stdin, as the gate
# does it. Run: bash ops/servertaken/tests/servertaken.test.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="$HERE/../../servertaken.sh"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
export FAKE_STATE="$WORK/state" BASE_DIR="$WORK/root" SYSTEMD_DIR="$WORK/systemd" DOCKER_DATA_ROOT="$WORK"
export GIT_CONFIG_GLOBAL=/dev/null GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.test GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.test
STACK=hardlopen-prod; DIR="$BASE_DIR/$STACK"; REPO="$DIR/repo"; ORIGIN="$WORK/origin"
mkdir -p "$FAKE_STATE" "$WORK/bin" "$DIR" "$SYSTEMD_DIR"

cat >"$WORK/bin/docker" <<'SH'
#!/usr/bin/env bash
case "$1" in
  ps) for a in "$@"; do case "$a" in *service=*) s="${a##*=}" ;; esac; done
      case "$s" in cloudflared | light) ;; *) grep -qx "$s" "$FAKE_STATE/missing" 2>/dev/null || echo "id-$s" ;; esac ;;
  inspect) s="${*: -1}"; s="${s#id-}"; if [ -e "$FAKE_STATE/inspect-$s" ]; then cat "$FAKE_STATE/inspect-$s"; elif [ "$s" = migrate ]; then echo "exited 0 0 -"; else echo "running 0 0 healthy"; fi ;;
  exec) [ ! -e "$FAKE_STATE/updown" ] ;;
esac
SH
cat >"$WORK/bin/systemctl" <<'SH'
#!/usr/bin/env bash
case "$1" in
  is-enabled) grep -qx "${*: -1}" "$FAKE_STATE/enabled" 2>/dev/null ;;
  is-active) ! grep -qx "${*: -1}" "$FAKE_STATE/inactive" 2>/dev/null ;;
  show) cat "$FAKE_STATE/result-$2" 2>/dev/null || echo success ;;
esac
SH
printf '#!/usr/bin/env bash\ncat "%s/uid" 2>/dev/null || echo 0\n' "$FAKE_STATE" >"$WORK/bin/id"
chmod +x "$WORK/bin/"*
export PATH="$WORK/bin:$PATH"

pass() { echo "ok - $*"; }
fail() { echo "not ok - $*"; cat "$WORK/out"; exit 1; }
# run <expected exit code> <action>
run() { local code=0; bash -s -- "$2" <"$SCRIPT" >"$WORK/out" 2>&1 || code=$?; [ "$code" = "$1" ] || fail "$2 gave $code, expected $1"; }
has() { grep -qF -- "$1" "$WORK/out" || fail "missing: $1"; }
hasnt() { ! grep -qF -- "$1" "$WORK/out" || fail "unexpected: $1"; }
# The ids the gate reads from the output.
ids() { sed -nE 's/^  - ([0-9]{3}-[a-z0-9-]{1,80})$/\1/p' "$WORK/out" | tr '\n' ' '; }
commit() { git -C "$ORIGIN" add -A; git -C "$ORIGIN" commit -qm "$1"; git -C "$ORIGIN" rev-parse HEAD; }
head_of() { git -C "$REPO" rev-parse HEAD; }

# A repository whose 0003 records the call, moves the checkout like the real one, and fails or is busy on request.
git init -q -b master "$ORIGIN"; mkdir -p "$ORIGIN/ops/servertaken/tests" "$ORIGIN/ops/systemd"
echo one >"$ORIGIN/ops/compose.yaml"
cat >"$ORIGIN/ops/servertaken/0003-repo-bijwerken.sh" <<'SH'
#!/usr/bin/env bash
echo "$1 $2" >>"$FAKE_STATE/calls"
git -C "$DASHBOARD_ROOT/$1/repo" checkout -q "$2"
[ ! -e "$FAKE_STATE/busy" ] || { echo "[x] andere update loopt al"; exit 0; }
[ ! -e "$FAKE_STATE/broken" ] || { echo "FOUT: update mislukt, vorige versie draait weer"; exit 1; }
SH
echo 'echo old' >"$ORIGIN/ops/servertaken/0002-stack-bijwerken.sh"
cat >"$ORIGIN/ops/servertaken/0011-update-aanvraag.sh" <<'SH'
#!/usr/bin/env bash
echo "$1 $2" >>"$FAKE_STATE/installs"
[ -e "$FAKE_STATE/noinstall" ] || echo "hardlopen-aanvraag@$1.timer" >>"$FAKE_STATE/enabled"
SH
first="$(commit first)"
git clone -q "$ORIGIN" "$REPO"; git -C "$REPO" checkout -q --detach
echo IMAGE_CHANNEL=stable >"$DIR/.env"

# --- refusals ---
unset TASKS_REF; run 2 openstaand-check; has "TASKS_REF ontbreekt"
TASKS_REF=master run 2 openstaand-check; has "volledige commit-SHA"
export TASKS_REF="$first"; run 2 iets; run 2 ""
echo 1000 >"$FAKE_STATE/uid"; run 2 status; has "draai als root"; rm "$FAKE_STATE/uid"
BASE_DIR="$WORK/leeg" run 2 status; has "geen stack gevonden"
pass "wrong commit, action, user or server is refused"

# --- 001 ---
printf "hardlopen-aanvraag@%s.timer\n" hardlopen-prod hardlopen-test >"$FAKE_STATE/enabled"
run 0 openstaand-check; has "Niets te doen"; run 0 openstaand-run; [ ! -e "$FAKE_STATE/calls" ] || fail "ran without an open task"
pass "nothing open: exit 0 and nothing runs"

mkdir "$ORIGIN/docs"; echo x >"$ORIGIN/docs/a.md"; echo x >"$ORIGIN/ops/README.md"; echo x >"$ORIGIN/ops/servertaken/tests/a.test.sh"
TASKS_REF="$(commit docs)"; run 0 openstaand-check
pass "docs and tests do not make a stack outdated"

echo two >"$ORIGIN/ops/compose.yaml"; second="$(commit second)"; TASKS_REF="$second"
run 10 openstaand-check; [ "$(ids)" = "001-ops-bijwerken " ] || fail "ids: $(ids)"
[ "$(head_of)" = "$first" ] || fail "the check moved the checkout"; [ ! -e "$FAKE_STATE/calls" ] || fail "the check ran a task"
pass "a changed compose file is open (exit 10) and the check changes nothing"

touch "$FAKE_STATE/broken"; run 2 openstaand-run; has "taak 001-ops-bijwerken is mislukt"; [ "$(head_of)" = "$second" ] || fail "checkout"
run 10 openstaand-check; rm "$FAKE_STATE/broken"
pass "a failed update stays open, although the checkout has moved"

touch "$FAKE_STATE/busy"; run 2 openstaand-run; has "andere update"; run 10 openstaand-check; rm "$FAKE_STATE/busy"
pass "an update that stepped aside for the timer is not taken for success"

: >"$FAKE_STATE/calls"; run 0 openstaand-run; has "Taak 001-ops-bijwerken gedaan."; [ "$(cat "$FAKE_STATE/calls")" = "$STACK $second" ] || fail "call of 0003"
run 0 openstaand-check
pass "the task runs 0003 with the commit and is done after that"

echo three >"$ORIGIN/ops/compose.yaml"; third="$(commit third)"; git -C "$REPO" fetch -q; git -C "$REPO" checkout -q "$third"
run 0 openstaand-check
pass "a stack that is newer than the commit is not put back"

TASKS_REF=0123456789012345678901234567890123456789 run 2 openstaand-check; hasnt "Niets te doen"
mv "$ORIGIN" "$ORIGIN.weg"; TASKS_REF=0123456789012345678901234567890123456789 run 2 openstaand-check; has "ophalen van de repo is mislukt"; mv "$ORIGIN.weg" "$ORIGIN"
pass "an unknown commit or an unreachable repository is an error, never 'nothing to do'"

mkdir -p "$BASE_DIR/hardlopen-test"; git clone -q "$ORIGIN" "$BASE_DIR/hardlopen-test/repo"; git -C "$BASE_DIR/hardlopen-test/repo" checkout -q --detach "$second"
echo IMAGE_CHANNEL=master >"$BASE_DIR/hardlopen-test/.env"; TASKS_REF="$third"; : >"$FAKE_STATE/calls"
run 10 openstaand-check; run 0 openstaand-run; [ "$(cat "$FAKE_STATE/calls")" = "hardlopen-test $third" ] || fail "only the outdated stack"
pass "only the stack that is behind is updated"

# --- channel master keeps itself up to date ---
git -C "$BASE_DIR/hardlopen-test/repo" checkout -q "$second"; echo '# HARDLOOPEN_REPO_SYNCED' >>"$BASE_DIR/hardlopen-test/repo/ops/servertaken/0002-stack-bijwerken.sh"
run 0 openstaand-check
git -C "$BASE_DIR/hardlopen-test/repo" checkout -q -f "$third"
pass "a stack on channel master whose 0002 follows master by itself is left alone"

# --- 002 ---
echo "hardlopen-aanvraag@$STACK.timer" >"$FAKE_STATE/enabled"; : >"$FAKE_STATE/installs"
run 10 openstaand-check; [ "$(ids)" = "002-bijwerken-vanuit-de-app " ] || fail "ids: $(ids)"
touch "$FAKE_STATE/noinstall"; run 2 openstaand-run; has "staat volgens de server nog open"; rm "$FAKE_STATE/noinstall"
run 0 openstaand-run; grep -qx "hardlopen-test --installeren" "$FAKE_STATE/installs" || fail "0011 not called"; run 0 openstaand-check
pass "the timer of 'Nu bijwerken' is open while it is off, and 0011 installs it"

# --- status ---
run 0 status; has "== $STACK =="; has "app antwoordt (/up)"; has "ops/ is bij"; has "0 fout(en)"; hasnt cloudflared
pass "a healthy server gives exit 0"
echo web >"$FAKE_STATE/missing"; echo "running 0 4 healthy" >"$FAKE_STATE/inspect-queue"; echo "exited 1 0 -" >"$FAKE_STATE/inspect-migrate"
echo "running 0 0 unhealthy" >"$FAKE_STATE/inspect-app"; echo exit-code >"$FAKE_STATE/result-hardlopen-backup@$STACK.service"; echo "hardlopen-hersteltest@$STACK.timer" >"$FAKE_STATE/inactive"
run 1 status
for text in "web bestaat niet" "app antwoordt niet" "queue draait, maar is 4 keer herstart" "migraties: exited (code 1)" "app is ongezond" "back-up: de laatste keer mislukte" "hersteltest staat uit"; do has "$text"; done
pass "what is wrong is named and gives exit 1"

# --- the list itself ---
list="$(sed -n '/^TASKS=(/,/^)/p' "$SCRIPT" | grep -oE '[0-9]{3}-[a-z0-9-]+')"
[ "$(cut -c1-3 <<<"$list" | sort | uniq -d)" = "" ] || fail "double number"
for id in $list; do for part in open run; do grep -q "^${part}_${id//-/_}()" "$SCRIPT" || fail "${part}_ function of $id"; done; done
while IFS='|' read -r id why; do
  grep -qx -- "$id" <<<"$list" && [ -n "$why" ] || fail "zonder-akkoord.txt: '$id' is no task or has no reason"
done < <(grep -v '^#' "$HERE/../../zonder-akkoord.txt" || true)
! grep -q '^001-' "$HERE/../../zonder-akkoord.txt" || fail "001 can run migrations, so the owner has to agree"
pass "every task has its functions, and the list without approval only names tasks with a reason"
