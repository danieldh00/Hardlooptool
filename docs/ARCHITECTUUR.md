# Architectuur

Zie ook `CLAUDE.md` (harde regels) en `docs/adr/` (besluiten).

## Overzicht

```
Browser ─ Cloudflare Tunnel ─ VM (Docker)
                               ├─ web: SPA (frontend/dist) + proxy /api, /sanctum, /up
                               ├─ app: Laravel (PHP-FPM)
                               ├─ queue + scheduler (zelfde image)
                               └─ db: PostgreSQL (eigen rol, geen superuser)
```

De eigen inlog is de enige poort (ADR 0004). De oude app in `hardlopen/` staat uit; de code blijft staan tot Daniël akkoord geeft
op verwijderen (`docs/oude-app.md`).

Docker-inrichting en deploy: `ops/README.md` en ADR 0007. Twee stacks (test volgt `master`, productie volgt releases),
images uit GHCR, updates via servertaken en een systemd-timer.

## Modulegrenzen

- Backend: één map per domein in `backend/app/Domains/<Onderwerp>/`. Routes per domein in
  `<onderwerp>-routes.php`. `routes/api.php` laadt ze alleen. Er zijn geen routes buiten `/api`, `/sanctum` en `/up`.
- Een domein gebruikt een ander domein alleen via een expliciete service, nooit via diens models.
- `backend/app/Support/` is alleen voor domeinloze bouwstenen zonder models of tabellen. Domeinlogica hoort in het domein zelf.
- Frontend: één API-client per domein in `frontend/src/api/`.
- Kleine bestanden. Groeit een bestand richting 200 regels, dan splitsen vóór het groter wordt.

## Kernbestanden

Eén thread tegelijk. Kijk eerst of een open PR ze ook wijzigt en stem dan af met die thread:

- `backend/bootstrap/app.php`, `backend/bootstrap/providers.php`, `backend/routes/api.php`, `backend/config/*`
- `backend/database/migrations/*`, `backend/database/laatste-migratie.txt`
- `frontend/vite.config.ts`, `frontend/src/main.ts`, `frontend/src/router/index.ts`
- `.github/workflows/*`, `CLAUDE.md`

## Beslisladder vóór nieuwe code

1. Moet het bestaan?
2. Bestaat het al?
3. Kan de standaardbibliotheek, Laravel/Vue of een bestaande dependency het?
4. Pas dan een minimale wijziging. Nieuwe dependency alleen met onderbouwing in de PR.
