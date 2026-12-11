#!/usr/bin/env bash
# Servertaak 0010 — overstap van de oude Hardlooptool (Node, project "hardlopen") naar de nieuwe stack.
# Doel:      de data van de oude app 1-op-1 in de nieuwe stack zetten, zonder de oude database te wijzigen.
#            Fase "controle" is een droogloop en kan altijd (de oude app blijft draaien). Fase "omzetten"
#            zet de oude app stop, neemt een verse back-up, importeert echt en meldt of alles klopt.
# Gebruik:   sudo ops/servertaken/0010-overstap.sh <hardlopen-prod|hardlopen-test> controle
#            sudo ops/servertaken/0010-overstap.sh <hardlopen-prod|hardlopen-test> omzetten --ja
# Vereist:   root; docker; de nieuwe stack draait (0001/0002/0009); de oude stack draait als compose-project
#            "hardlopen" met service "db" (OLD_PROJECT, OLD_DB_SERVICE, OLD_APP_SERVICE aanpasbaar via omgeving).
#            Voor het Excel-rapport: python3 met openpyxl (anders blijft het JSON-rapport staan).
# Wat het doet (beide fasen):
#   1. pg_dump van de oude database (alleen lezen) naar <stackmap>/overstap/<tijd>/oud.dump (modus 0600)
#   2. hersteltest: dump terugzetten in een wegwerpdatabase (tmpfs, alleen bereikbaar vanaf het datanetwerk
#      van de stack) en per tabel de aantallen met de oude database vergelijken
#   3. `php artisan hardlopen:import` met die kopie als bron (idempotent, telt en vergelijkt per record),
#      inclusief admin-API-tokens (hashes) en alle velden letterlijk in legacy_records
#   4. Excel-rapport (scripts/import-rapport.py) naast de dump
# Fase omzetten voegt toe: nieuwe app moet gezond zijn; oude app stopt vóór de verse dump (zodat er niets meer
#            binnenkomt); mislukt er iets, dan start de oude app automatisch weer. Bij succes blijft de oude app
#            gestopt en staat het verkeer nog op de oude route: zet die route naar de nieuwe web-container (zie
#            uitvoer). De oude app en de oude database worden NIET verwijderd of gewijzigd.
# Terugdraaien: `docker start <oude app-container>` en de route terugzetten. De nieuwe database mag blijven staan:
#            een volgende import is idempotent en overschrijft nooit een nieuwere wijziging.
# Idempotent: ja. Elke run maakt een eigen map; wegwerpdatabase en tijdelijke bestanden worden altijd opgeruimd.
set -euo pipefail
source "$(dirname "$0")/lib.sh"

use_stack "${1:-}"
PHASE="${2:-}"
CONFIRM="${3:-}"
[[ "$PHASE" =~ ^(controle|omzetten)$ ]] || die "tweede argument moet controle of omzetten zijn"
if [ "$PHASE" = omzetten ]; then
  [ "$CONFIRM" = --ja ] || die "omzetten stopt de oude app: voeg --ja toe (alleen na akkoord van Daniël)"
else
  [ -z "$CONFIRM" ] || die "controle kent geen extra opties"
fi
[ "$(id -u)" = 0 ] || die "draai als root"
require_cmd docker flock date
[ -f "$STACK_DIR/.env" ] || die "$STACK_DIR/.env ontbreekt; draai eerst 0001"
require_disk

OLD_PROJECT="${OLD_PROJECT:-hardlopen}"
OLD_DB_SERVICE="${OLD_DB_SERVICE:-db}"
OLD_APP_SERVICE="${OLD_APP_SERVICE:-app}"
TABLES=(trainings history profile activities activity_streams)

exec 9>"$STACK_DIR/.overstap.lock"
flock -n 9 || die "een andere overstap-run is bezig"

# Containers of the old compose project (found by label, so no container names are hard-coded).
old_container() {
  local ids
  ids="$(docker ps -q --filter "label=com.docker.compose.project=$OLD_PROJECT" --filter "label=com.docker.compose.service=$1")"
  [ -n "$ids" ] && [ "$(printf '%s\n' "$ids" | wc -l)" = 1 ] || return 1
  printf '%s' "$ids"
}

OLD_DB="$(old_container "$OLD_DB_SERVICE")" || die "precies één draaiende oude database-container verwacht (project $OLD_PROJECT, service $OLD_DB_SERVICE)"
OLD_USER="$(docker exec "$OLD_DB" printenv POSTGRES_USER)"
OLD_NAME="$(docker exec "$OLD_DB" printenv POSTGRES_DB)"
[ -n "$OLD_USER" ] && [ -n "$OLD_NAME" ] || die "kon gebruiker of database van de oude database niet bepalen"

# The new stack must be up and healthy (the import runs in its app image against its database).
APP_CID="$(compose ps -q app 2>/dev/null || true)"
[ -n "$APP_CID" ] || die "de app van $STACK draait niet (0002 uitvoeren)"
[ "$(docker inspect --format '{{.State.Health.Status}}' "$APP_CID")" = healthy ] || die "de app van $STACK is niet gezond"

PG_IMAGE="$(grep -Eo 'postgres:[^ ]+@sha256:[0-9a-f]{64}' "$COMPOSE_FILE" | head -n1)"
[ -n "$PG_IMAGE" ] || die "PostgreSQL-image niet gevonden in $COMPOSE_FILE"
DATA_NET="${STACK}_data"
docker network inspect "$DATA_NET" >/dev/null 2>&1 || die "netwerk $DATA_NET bestaat niet"

RUN_ID="$(date -u +%Y%m%d-%H%M%S)"
OUT="$STACK_DIR/overstap/$RUN_ID"
( umask 077; mkdir -p "$OUT" )
COPY="overstap-kopie-$STACK-$$"
OLD_APP_STOPPED=""
STATE=bezig

finish() {
  local rc=$?
  docker rm -f -v "$COPY" >/dev/null 2>&1 || true
  if [ "$rc" != 0 ] && [ -n "$OLD_APP_STOPPED" ]; then
    log "mislukt: oude app weer starten"
    docker start "$OLD_APP_STOPPED" >/dev/null 2>&1 && log "oude app draait weer" || log "WAARSCHUWING: oude app starten mislukt, start hem met: docker start $OLD_APP_STOPPED"
  fi
  [ "$rc" = 0 ] || log "overstap-run $PHASE niet geslaagd (map: $OUT)"
}
trap finish EXIT

if [ "$PHASE" = omzetten ]; then
  OLD_APP="$(old_container "$OLD_APP_SERVICE")" || die "precies één draaiende oude app-container verwacht (project $OLD_PROJECT, service $OLD_APP_SERVICE)"
  log "oude app stoppen ($OLD_APP): er komt niets meer binnen"
  docker stop "$OLD_APP" >/dev/null
  OLD_APP_STOPPED="$OLD_APP"
fi

log "back-up van de oude database"
DUMP="$OUT/oud.dump"
( umask 077; docker exec "$OLD_DB" pg_dump -U "$OLD_USER" -d "$OLD_NAME" -Fc >"$DUMP" )
[ -s "$DUMP" ] || die "dump is leeg"

log "hersteltest: dump terugzetten in wegwerpdatabase"
KOPIE_PW="$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"
docker run -d --name "$COPY" --network "$DATA_NET" --network-alias oudkopie --tmpfs /var/lib/postgresql/data \
  -e POSTGRES_PASSWORD="$KOPIE_PW" -e POSTGRES_DB=hardlopen "$PG_IMAGE" >/dev/null
for _ in $(seq 1 30); do
  docker exec "$COPY" pg_isready -h 127.0.0.1 -U postgres -d hardlopen >/dev/null 2>&1 && break
  sleep 2
done
docker exec "$COPY" pg_isready -h 127.0.0.1 -U postgres -d hardlopen >/dev/null || die "wegwerpdatabase start niet"
docker exec -i "$COPY" pg_restore -U postgres -d hardlopen --no-owner --exit-on-error <"$DUMP"

{
  printf 'tabel\toud\tkopie\n'
  for t in "${TABLES[@]}"; do
    old_n="$(docker exec "$OLD_DB" psql -U "$OLD_USER" -d "$OLD_NAME" -tAc "select count(*) from $t")"
    new_n="$(docker exec "$COPY" psql -U postgres -d hardlopen -tAc "select count(*) from $t")"
    printf '%s\t%s\t%s\n' "$t" "$old_n" "$new_n"
    [ "$old_n" = "$new_n" ] || { log "FOUT: aantal in $t verschilt (oud $old_n, kopie $new_n)"; exit 1; }
  done
} | tee "$OUT/aantallen.tsv"

log "import ($PHASE)"
IMPORT_ARGS=(--json)
[ "$PHASE" = controle ] && IMPORT_ARGS+=(--dry-run)
set +e
compose run --rm --no-deps -T \
  -e "LEGACY_DATABASE_URL=postgres://postgres:${KOPIE_PW}@oudkopie:5432/hardlopen" -e LEGACY_DB_SSLMODE=disable \
  app php artisan hardlopen:import "${IMPORT_ARGS[@]}" >"$OUT/import.raw" 2>"$OUT/import.err"
IMPORT_RC=$?
set -e
grep '^{' "$OUT/import.raw" | tail -n1 >"$OUT/import.json" || true
[ -s "$OUT/import.json" ] || { cat "$OUT/import.err" >&2; die "import gaf geen resultaat"; }

if command -v python3 >/dev/null 2>&1 && python3 -I -c 'import openpyxl' >/dev/null 2>&1; then
  python3 -I "$REPO_DIR/scripts/import-rapport.py" "$OUT/import.json" "$OUT/import-rapport.xlsx" || true
  log "Excel-rapport: $OUT/import-rapport.xlsx"
else
  log "openpyxl ontbreekt (apt install python3-openpyxl): rapport blijft als JSON in $OUT/import.json"
fi

[ "$IMPORT_RC" = 0 ] || die "import niet schoon (exitcode $IMPORT_RC): zie $OUT/import.json en $OUT/import.err"

if [ "$PHASE" = controle ]; then
  log "controle geslaagd: aantallen en records komen overeen (droogloop, niets opgeslagen). Oude app draait nog."
  exit 0
fi

# Success: the old app stays stopped on purpose (no new writes after the final dump).
OLD_APP_STOPPED=""
log "import geslaagd. Oude app staat stil, oude database ongewijzigd."
log "VOLGENDE STAP: zet de route van de publieke hostnaam naar http://${STACK}-web:8080 (docs/CUTOVER.md stap 4)."
log "TERUGVAL: docker start $OLD_APP en zet de route terug."
