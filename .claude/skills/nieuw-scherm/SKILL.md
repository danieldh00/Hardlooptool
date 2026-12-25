---
name: nieuw-scherm
description: "Bouw of verbouw een scherm in de Vue-app: view, route, API-client, vormgeving en tests. Gebruik bij elk nieuw of ingrijpend gewijzigd scherm."
---

# Nieuw scherm

De vormgeving en de testopzet staan in `frontend/CLAUDE.md`. Een scherm is klaar als dit klopt:

- **View** in `frontend/src/views/<Naam>View.vue`, met herbruikbare delen in `frontend/src/components/`. Zoek eerst in
  `components/ui/` en `composables/` of het onderdeel al bestaat. Splits een bestand voordat het richting 200 regels gaat.
- **Route** in `frontend/src/router/index.ts`, lazy geladen (`() => import(...)`). Routes zijn standaard privé.
- **Data** via `frontend/src/api/<onderwerp>.ts` met een schema uit `zod/mini`. Trainingen, geschiedenis en profiel komen uit de
  lokale opslag (`domain/storage.ts`) en werken dus ook offline.
- **Alle toestanden**: laden, leeg, fout en offline hebben een eigen, gewone tekst.
- **Op de iPhone** staat niets onder de statusbalk of de tabbalk en schuift niets opzij. Bekijk het scherm zelf op 375 en
  1440 px met een screenshot; een groene test zegt niets over hoe het eruitziet.
- **Tests**: unit-tests in `__tests__/` naast de code, het scherm in `e2e/support/screens.ts`, en een e2e-test als er een
  belangrijke handeling op zit. `screens-layout.spec.ts` controleert elk scherm uit die lijst
  op overlap, afgekapte tekst en axe; toestanden na een handeling controleer je zelf met `findLayoutProblems`.
- `npm test`, `npm run type-check` en `npm run lint` zijn schoon.
