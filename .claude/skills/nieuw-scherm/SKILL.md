---
name: nieuw-scherm
description: Bouw een nieuw scherm in de Vue-SPA: eerst mockup met 3 opties, dan view, route, API-client met Zod, tests, layout- en axe-check. Gebruik bij elk nieuw of visueel gewijzigd scherm.
---

# Nieuw scherm

1. Visueel werk vraagt eerst akkoord: maak een mockup met **3 opties** en wacht op Daniëls keuze.
   Bouw pas daarna.
2. View in `frontend/src/views/<Naam>View.vue`, herbruikbare delen in `frontend/src/components/`.
   Kleine bestanden; splits vóór een bestand richting 200 regels gaat.
3. Route in `frontend/src/router/index.ts` (kernbestand: stem af met de eigenaar-thread).
4. Data via `frontend/src/api/<onderwerp>.ts`; valideer elk antwoord met een Zod-schema en leid
   het TypeScript-type af met `z.infer`.
5. Teksten in het Nederlands, tijden in Europe/Amsterdam, zo min mogelijk handelingen voor de gebruiker.
6. Tests: unit-tests naast de code in `__tests__/`; e2e voor de kernflow; layouttest op 1440 en 375 px
   (overlap, uitlijning, overflow via DOM/CSS, geen screenshots) en een axe-check.
   Laat de subagent `design` de geraakte schermen nalopen.
7. Draai `npm test`, `npm run type-check` en `npm run lint`.
