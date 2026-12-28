# frontend/CLAUDE.md

Vue 3 + TypeScript strict + Vite als SPA. Praat met de API via dezelfde origin (`/api`, `/sanctum`).
In development proxyt Vite die paden naar `php artisan serve` op poort 8000.

## Structuur

- `src/api/<onderwerp>.ts`: API-client per domein. Elk antwoord heeft een schema uit `zod/mini` (niet het volledige `zod`,
  dat past niet in het bundelbudget); het type komt uit `z.infer`. Voorbeeld: `src/api/strava.ts`. Op het opstartpad
  (`auth.ts`) staan kleine eigen guards, zodat daar geen schemabibliotheek laadt.
- `src/api/http.ts`: gedeelde client (`api.request(pad, { method, body, schema })`). Regelt Sanctum-CSRF
  (`XSRF-TOKEN` → `X-XSRF-TOKEN`, één retry bij 419) en same-origin cookies. Roep onze API alleen hierlangs
  aan; losse `fetch` is voor statische bestanden en externe bronnen zoals het weer.
  Een 401 meldt de client aan de handler in `src/router/index.ts`: sessie wissen en naar `/login`, behalve tijdens een training,
  want dan zouden de geplande piepjes stoppen. De fout gaat daarna door naar de aanroeper. Bij `/api/me`, inloggen en uitloggen is
  een 401 verwacht en gebeurt dat niet.
- `src/api/errors.ts`: `ApiError` (met Nederlandse `userMessage`), `ApiValidationError` (422, `fieldErrors`)
  en `ApiContractError` (antwoord wijkt af van het schema).
- `src/session.ts`: ingelogde gebruiker (`session.user`; tot `/api/me` antwoordt degene die het laatst op dit toestel was
  ingelogd), `refreshSession()`, `resyncSession()` (herladen op de achtergrond, negeert antwoorden van vóór een uitlog),
  `signOut()`, `safeRedirect()`.
- `src/router/guard.ts`: routes zijn standaard privé; publiek met `meta: { public: true }`. Hash-routes (`createWebHashHistory`).
- `src/composables/useSubmit.ts`: formulierverzending met `busy`, `error` en `fieldError(veld)` uit 422.
- `src/components/ui/TimeField.vue`: invoer van een tijd. Het cijfertoetsenbord heeft geen dubbele punt, dus 2730 is daar 27:30;
  `parseDuration` leest een los getal als seconden.
- `src/composables/useAsk.ts`: `ask()` voor ja/nee-vragen, in plaats van het venster van de browser.
- `src/domain/`: rekenregels en datamodel zonder Vue (trainingen, loop-engine, coach, statistiek, opslag). Zie de domeinregels in
  de `CLAUDE.md` in de hoofdmap. `golden.spec.ts` vergelijkt een deel met de oude app.
- `src/studio/`: tekenmotor voor landschappen en de 3D-atleet (ADR 0024). Gebruik van buiten alleen de Vue-componenten.
- `src/domain/session-route.ts`: legt de stappen van een training op een rondje (ADR 0026).
- `src/journey/`: het jaardoel als vlucht over een echte route (ADR 0025).
- `src/views/`: schermen (één per route). `src/components/`: herbruikbare onderdelen, `src/components/ui/` de basisbouwstenen.
- Tests naast de code in `__tests__/`. `src/__tests__/fake-api.ts`: `fakeApi(routes)` voor een eigen
  client, `stubFetch(routes)` voor componenten die de gedeelde `api` gebruiken.

## Regels

- Geen `any`; ESLint `strictTypeChecked` en `vue-tsc` moeten schoon zijn.
- Teksten in het Nederlands. Tijden tonen in Europe/Amsterdam.
- Prestatiebudget: hoofdbundel hooguit 50 KB gzip, elke route lazy, zware onderdelen via `defineAsyncComponent`
  (`docs/PRESTATIE.md`, CI-job `Perf`). De service worker (`service-worker.js`, ADR 0030)
  bewaart alleen de bestanden van de app en nooit gegevens; Playwright blokkeert hem, behalve in `offline.spec.ts`.

## Vormgeving

Daniël gebruikt de app op een iPhone, dus dat is de eerste maatstaf; daarna 375 en 1440 px. Hij wil een app die er met zorg
gemaakt uitziet, niet als een standaard gegenereerd ontwerp. Bouw visueel werk gewoon en laat het resultaat zien; een mockup
vooraf alleen als hij erom vraagt.

- Gebruik de tokens in `src/assets/main.css` (kleur, `--sp-*`, `--page-pad`) en de bouwstenen in `src/components/ui/`. Thema's
  verschillen alleen in tokens. Donkerblauw met groen; geen paars.
- Eén letterfamilie, Archivo: gewone breedte om te lezen, smal (`--narrow`) voor namen en getallen.
- Lijsten staan open met dunne lijnen. Dus geen kaders om elk blok, geen pillen, geen tegels met icoontjes en geen emoji.
- De balk onderin toont op de telefoon alleen icoontjes, omdat Daniël die liever ziet dan woorden. Ze zijn eigen tekeningen in twee kleuren
  en staan in `index.html`, zodat ze er al zijn voordat Vue start. De naam blijft in de link staan voor schermlezers.
- Teksten zijn kort en gewoon, zonder uitroeptekens. Gebruik woorden en eenheden in plaats van symbolen.
- Beweging en sport laat je zien met de atleet en de landschappen uit `src/studio/`. Bij "Beperk beweging" staat het beeld stil.

## Tests

| Soort | Waar | Commando |
|---|---|---|
| Unit (Vitest) | `src/**/__tests__/` | `npm test` |
| E2e en layout (Playwright) | `e2e/` | `npm run test:e2e` |

- Playwright draait tegen de productiebuild (`vite preview`). De API wordt per test
  gemockt (`e2e/support/api-mock.ts`, bezoeker `owner` of `guest`); er is geen
  backend nodig.
- Nieuwe route? Voeg het scherm toe aan `e2e/support/screens.ts` (met `visitor` als het niet de ingelogde eigenaar is).
  `screens-smoke.spec.ts` opent dan elk scherm op 1440 px, 375 px en in de iPhone-engine (WebKit), en controleert op fouten,
  zijwaarts scrollen en de navigatie.
- `screens-layout.spec.ts` controleert elk scherm uit dezelfde lijst op 1440 en 375 px op overlap, afgekapte tekst, klikdoelen
  (minstens 24 px) en axe (WCAG 2.2 AA), gevuld met de gegevens uit `e2e/baseline/fixtures.ts`. Op een PR draaien alleen de
  gewijzigde schermen, of alle bij een wijziging in gedeelde code. Een toestand die pas na een handeling verschijnt, zoals een
  open venster, valt daarbuiten: roep dan `findLayoutProblems` aan in een eigen spec (voorbeeld: `analysis-map.spec.ts`).
- Bewust overlappende elementen (overlays) krijgen `data-layout-ignore`.
- Een bewust zijwaarts scrollende container (zoals de recordtabel van een bron) krijgt `data-layout-scroll-x`; zonder dat attribuut
  meldt de controle horizontaal scrollen, ook in een verticale scrollzone.
- Lokaal met een voorgeïnstalleerde Chromium: `PW_CHROMIUM_PATH=/pad/naar/chrome npm run test:e2e -- --project desktop-1440 --project mobile-375 --trace off`.
