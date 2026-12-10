# frontend/CLAUDE.md

Vue 3 + TypeScript strict + Vite als SPA. Praat met de API via dezelfde origin (`/api`, `/sanctum`).
In development proxyt Vite die paden naar `php artisan serve` op poort 8000.

## Structuur

- `src/api/<onderwerp>.ts`: API-client per domein. Elk antwoord heeft een Zod-schema; types komen uit
  `z.infer`, nooit los ernaast getypt. Voorbeeld: `src/api/auth.ts`.
- `src/api/http.ts`: gedeelde client (`api.request(pad, { method, body, schema })`). Regelt Sanctum-CSRF
  (`XSRF-TOKEN` → `X-XSRF-TOKEN`, één retry bij 419) en same-origin cookies. Nooit zelf `fetch` aanroepen.
  Een 401 (zie hieronder) of een 403 `two_factor_required` meldt de client aan de handler uit
  `src/router/index.ts` (sessie wissen en naar `/inloggen`, of naar `/instellingen/beveiliging` en de gebruiker op de achtergrond
  opnieuw ophalen met `resyncSession()`); de fout gaat daarna gewoon door.
  Een 401 is verwacht (geen sessieverloop) bij `/api/me`, inloggenen uitloggen.
- `src/api/errors.ts`: `ApiError` (met Nederlandse `userMessage`), `ApiValidationError` (422, `fieldErrors`)
  en `ApiContractError` (antwoord wijkt af van het schema).
- `src/session.ts`: ingelogde gebruiker (`session.user`), `refreshSession()`, `resyncSession()` (achtergrond-herlaad na een
  403, negeert antwoorden van vóór een uitlog), `signOut()`, `safeRedirect()`.
- `src/router/guard.ts`: routes zijn standaard privé; publiek met `meta: { public: true }`. Hash-routes (`createWebHashHistory`), gelijk aan de oude app (ADR 0012).
- `src/composables/useSubmit.ts`: formulierverzending met `busy`, `error` en `fieldError(veld)` uit 422.
- `src/views/`: schermen (één per route). `src/components/`: herbruikbare onderdelen.
- UI: `src/assets/main.css` is de oude `style.css` 1-op-1 (ADR 0012); geen eigen stijl erbij tenzij nodig.
- Tests naast de code in `__tests__/`. `src/__tests__/fake-api.ts`: `fakeApi(routes)` voor een eigen
  client, `stubFetch(routes)` voor componenten die de gedeelde `api` gebruiken.

## Regels

- Geen `any`; ESLint `strictTypeChecked` en `vue-tsc` moeten schoon zijn.
- Visueel werk: eerst een mockup met 3 opties, dan pas bouwen.
- Teksten in het Nederlands. Tijden tonen in Europe/Amsterdam.

## Tests

| Soort | Waar | Commando |
|---|---|---|
| Unit (Vitest) | `src/**/__tests__/` | `npm test` |
| E2e, layout, axe (Playwright) | `e2e/` | `npm run test:e2e` |

- Playwright draait tegen de productiebuild (`vite preview`) op 1440 en 375 px. De API wordt per test
  gemockt (`e2e/support/api-mock.ts`, bezoeker `owner` of `guest`); er is geen
  backend nodig.
- Nieuwe route? Voeg het scherm toe aan `e2e/support/screens.ts` (met `visitor` als het niet de
  ingelogde eigenaar is). Dan krijgt het automatisch een
  layouttest (overflow, overlap, afgekapte tekst, klikdoelen ≥ 24 px; DOM/CSS, geen screenshots) en een
  axe-controle (WCAG 2.2 AA).
- Op een PR draaien alleen de gewijzigde schermen; bij gedeelde code (componenten, stijlen, router,
  testsetup) alle schermen. 's Nachts en op `master` draait de volledige suite (`.github/workflows/e2e.yml`).
- Bewust overlappende elementen (overlays) krijgen `data-layout-ignore`.
- Een bewust zijwaarts scrollende container (zoals de recordtabel van een bron) krijgt `data-layout-scroll-x`; zonder dat attribuut
  meldt de controle horizontaal scrollen, ook in een verticale scrollzone.
- Lokaal met een voorgeïnstalleerde Chromium: `PW_CHROMIUM_PATH=/pad/naar/chrome npm run test:e2e`.
