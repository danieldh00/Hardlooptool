# ADR 0002: Omzetten naar Laravel-API en Vue-SPA (strangler)

- Status: aangenomen
- Datum: 2026-12-10
- Besluit van: Daniël, 2026-12-10

## Context

De huidige app (Node/Express + vanilla-JS PWA in `hardlopen/`) wordt omgezet naar Laravel 13 (PHP 8.5) als JSON-API en Vue 3 + TypeScript strict als SPA, in dezelfde repo.

## Besluit

- Strangler: de nieuwe stack (`backend/`, `frontend/`, `ops/`) draait naast de oude. De oude app blijft werken tot de cutover.
- Fases: 0 fundament, 1 auth en gebruikers, 2 domeinen één voor één, 3 achtergrondtaken en koppelingen, 4 cutover, 5 opruimen.
- Per domein: migratie, idempotente import met droogloop en tellingvergelijking, API met tests, Vue-scherm met tests, oude route achter een feature flag.
- Feature-freeze op de oude app: alleen bugfixes.
- `auto-update.sh` herstart productie alleen bij wijzigingen in `hardlopen/` of `docker-compose.yml`; de nieuwe mappen raken productie niet.
- Cutover en het verwijderen van de oude code zijn onomkeerbaar en vragen expliciet akkoord van Daniël.
