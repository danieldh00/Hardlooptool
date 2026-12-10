# ADR 0015: Admin-API `/api/admin/v1`, contract 1.8.0

- Status: aangenomen
- Datum: 2026-12-10
- Besluit van: Daniël, 2026-12-10 (antwoord 4: contract 1.8.0 gelijk houden, tokens zo nodig opnieuw uitgeven)

## Context

Het dashboard (Basisproject) leest en schrijft de data van Hardlopen via een server-naar-server-API met Bearer-tokens. De oude
app publiceert contract 1.8.0 (`hardlopen/backend/src/admin/*`). Het dashboard mag niets merken van de omzetting.

## Besluit

- Zelfde paden, velden, foutcodes, `If-Match`-versiecontrole, `?since=` op `changedAt` en cursor-paginering. Het register van
  collecties staat in `AdminRegistry`; `/meta` en `openapi.json` volgen daaruit (`OpenApiBuilder`). Een veld of collectie erbij is
  een minor-versie, een veld weg of hernoemd vraagt `/api/admin/v2` naast v1.
- `tests/Fixtures/admin-contract.json` wordt met de oude Node-code gegenereerd (`generate-admin-contract.cjs`). De tests eisen
  dat `/meta`, `openapi.json`, elk item en de schema's identiek zijn aan die uitvoer. `resources/admin/programs.json` komt uit
  dezelfde bron (de schema's staan in de oude `workout.js`); presetId's worden nooit hernoemd.
- Alleen `Authorization: Bearer`; cookie, sessie of ingelogde gebruiker telt niet. Zonder enig geldig token bestaat de API niet (404).
  Routes zijn bewust publiek (geen `auth:sanctum`) en hebben een eigen limiet per scope (`AdminAuthenticate`: lezen 120, schrijven 30,
  mislukte pogingen 30 per minuut, gedeelde emmer).
- Tokens staan in `admin_tokens` (alleen SHA-256, zelfde `hlt_`-formaat als voorheen, dus de hashes van bestaande tokens kunnen
  later worden overgenomen). `ADMIN_TOKEN_READ` en `ADMIN_TOKEN_WRITE` (minstens 32 tekens) blijven terugval. Tokens maken kan nu
  met `php artisan admin:token <naam> <read|write>`; beheer in de app volgt.
- Schrijven gaat via `SyncService::write`: dezelfde lock als `/api/sync`, strikt oplopende `changedAt`, en een wijziging van de
  server is altijd nieuwer dan wat er ligt (`max(nu, oud + 1)`). Validatie via dezelfde cleaners als de sync.
- Auditlog: elke schrijfactie komt in `audit_log` (`admin_api.write`) met token-naam, scope, methode, collectie, id en status, zonder
  inhoud en zonder token.
- Nog niet in deze stap: `GET /summary` en het beheer van tokens in de app (`/api/access`).
