#!/usr/bin/env bash
# Tests servertaak 0011 with fake docker and a fake 0002. Run: bash ops/servertaken/tests/0011.test.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
TASK="$HERE/../0011-update-aanvraag.sh"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT

export DASHBOARD_ROOT="$WORK/root" FAKE_STATE="$WORK/state"
STACK_DIR="$DASHBOARD_ROOT/hardlopen-prod"
mkdir -p "$STACK_DIR/repo/ops" "$WORK/bin" "$FAKE_STATE"
touch "$STACK_DIR/repo/ops/compose.yaml" "$STACK_DIR/images.env" "$STACK_DIR/.env"

# Fake docker: `compose ... exec ... psql` answers SELECT with $FAKE_STATE/pending and records every statement.
cat >"$WORK/bin/docker" <<'SH'
#!/usr/bin/env bash
[ "$1" = compose ] || exit 0
stdin=""; [ -t 0 ] || stdin="$(cat)"
echo "$* ${stdin}" >>"$FAKE_STATE/sql"
case "$*" in
  *"SELECT id"*) cat "$FAKE_STATE/pending" 2>/dev/null || true ;;
esac
exit 0
SH
chmod +x "$WORK/bin/docker"
printf '#!/usr/bin/env bash\necho 0\n' >"$WORK/bin/id"; chmod +x "$WORK/bin/id"
cat >"$WORK/update" <<'SH'
#!/usr/bin/env bash
echo "[2026-12-11T05:00:00Z] bezig"
if [ -e "$FAKE_STATE/updatefail" ]; then echo "[2026-12-11T05:00:01Z] FOUT: update mislukt, vorige versie draait weer" >&2; exit 1; fi
echo "[2026-12-11T05:00:01Z] bijgewerkt en gezond"
SH
export PATH="$WORK/bin:$PATH" UPDATE_TASK="$WORK/update"
run() { bash "$TASK" hardlopen-prod "$@" >"$WORK/out" 2>&1; }
pass() { echo "ok - $*"; }
fail() { echo "not ok - $*"; cat "$WORK/out" "$FAKE_STATE/sql" 2>/dev/null; exit 1; }

# 1. Argument checks.
! bash "$TASK" hardlopen-dev >/dev/null 2>&1 && pass "bad stack refused" || fail "bad stack accepted"
! bash "$TASK" hardlopen-prod --nope >/dev/null 2>&1 && pass "bad option refused" || fail "bad option accepted"

# 2. No pending request: no update, no status change.
run || fail "idle run failed"
grep -q "status='running'" "$FAKE_STATE/sql" && fail "idle run started something"
pass "idle run does nothing"

# 3. Pending request: runs the update, writes done and the last log line.
echo "0f8fad5b-d9cb-469f-a165-70867728950e" >"$FAKE_STATE/pending"
run || fail "update run failed"
grep -q "st=done" "$FAKE_STATE/sql" && grep -q "msg=bijgewerkt en gezond" "$FAKE_STATE/sql" || fail "done not written"
pass "pending request becomes done"

# 4. Failing update: status failed, exit code non-zero, message from the last line.
: >"$FAKE_STATE/sql"; touch "$FAKE_STATE/updatefail"
! run && grep -q "st=failed" "$FAKE_STATE/sql" && grep -q "vorige versie draait weer" "$FAKE_STATE/sql" && pass "failed update recorded" || fail "failed not recorded"

# 5. A malformed id is never put in SQL.
echo "x'; DROP TABLE users" >"$FAKE_STATE/pending"; : >"$FAKE_STATE/sql"
! run && grep -q "onverwacht id" "$WORK/out" && pass "malformed id refused" || fail "malformed id accepted"
