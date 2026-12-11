#!/usr/bin/env bash
# Tests argument handling of servertaak 0010. Run: bash ops/servertaken/tests/0010.test.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
TASK="$HERE/../0010-overstap.sh"

fails=0
expect_fail() {
  local name="$1" pattern="$2"; shift 2
  if out="$("$TASK" "$@" 2>&1)"; then echo "FAIL $name: expected failure"; fails=$((fails + 1))
  elif [[ "$out" != *"$pattern"* ]]; then echo "FAIL $name: '$pattern' not in: $out"; fails=$((fails + 1))
  else echo "ok   $name"; fi
}

expect_fail "stack required" "stacknaam" ""
expect_fail "bad stack" "stacknaam" hardlopen-dev controle
expect_fail "phase required" "controle of omzetten" hardlopen-test
expect_fail "omzetten needs --ja" "--ja" hardlopen-test omzetten
expect_fail "controle takes no options" "geen extra opties" hardlopen-test controle --ja
[ "$fails" = 0 ]
