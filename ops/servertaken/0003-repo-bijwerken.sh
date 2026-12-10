#!/usr/bin/env bash
# Servertaak 0003 — stack-repo (compose, servertaken) naar een nieuwe commit zetten.
# Doel:      infrawijzigingen (ops/) doorvoeren. App-wijzigingen komen via images (0002), niet hierlangs.
# Gebruik:   sudo ops/servertaken/0003-repo-bijwerken.sh <hardlopen-test|hardlopen-prod> <commit-sha>
# Idempotent: dezelfde SHA nogmaals is een no-op plus herstart via 0002 --force.
# Terugdraaien: dezelfde taak met de vorige SHA (staat in de log-uitvoer).
set -euo pipefail
source "$(dirname "$0")/lib.sh"

use_stack "${1:-}"
SHA="${2:-}"
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || die "geef een volledige commit-SHA (40 tekens)"
[ -d "$REPO_DIR/.git" ] || die "$REPO_DIR ontbreekt; draai eerst 0001"

log "vorige SHA: $(git -C "$REPO_DIR" rev-parse HEAD)"
git -C "$REPO_DIR" fetch --quiet origin
git -C "$REPO_DIR" -c advice.detachedHead=false checkout --quiet "$SHA"
log "repo op $SHA"
exec "$REPO_DIR/ops/servertaken/0002-stack-bijwerken.sh" "$STACK" --force
