# Prestatie van de Vue-app

Eisen en werkwijze voor de eerste lading en navigatie. Meting: `frontend/e2e/perf/run.ts`, CI-job `Perf`
(`.github/workflows/perf.yml`).

## Budget (faalt de PR)

- Hoofdbundel (`index-*.js`) hooguit 50 KB gzip.
- Eerste lading per scherm hooguit 1,2x die van de oude app (met een ruis-ondergrens van 50 ms).

## Meting

- Oud = de statische oude app (`hardlopen/frontend`, staat nog in de repo), nieuw = `frontend/dist`, vóór = build van de
  basisbranch van de PR. Alle drie draaien tegen dezelfde statische server (`e2e/perf/serve.ts`: gzip, `/assets/*` immutable,
  rest `no-cache`, zoals Caddy) en dezelfde gemockte API (fixtures van de visuele baseline).
- Profielen: desktop 1440 px zonder throttling; mobiel 375 px, 4G (150 ms RTT, 1,6 Mbit/s), CPU 4x vertraagd.
  Elk gemockt API-antwoord kost één RTT.
- Per scherm de mediaan van 5 runs: eerste lading (koude cache), F5 (warme cache) en menuklik (tabbalk).
- Lokaal: `cd frontend && npm run build-only && PW_CHROMIUM_PATH=... npm run perf -- --runs 5`.

## Menuklik vanaf Vandaag

De meting geeft voor Vandaag naar Plan op gesimuleerd mobiel ongeveer 0,6 seconde. Plan zelf staat er binnen 30 tot 70 ms (gemeten met
4x vertraagde processor); de rest is wachten op het landschap van Vandaag, dat in CI zonder grafische kaart wordt getekend, en
op de controles die Playwright vóór een klik doet. Een echte aanraking duurt in dezelfde opstelling 0,15 tot 0,35 seconde.

## Regels

- Elke route is lazy (`() => import()`); geen barrel-imports en geen globale componentregistratie.
- Kleine onderdelen die schermen delen, staan samen in twee bestanden: `start` (gebruikt door het startscherm) en `ui` (de
  bouwstenen uit `components/ui/`). `vite.config.ts` bepaalt dat zelf uit de imports. Elk los verzoek kost op 4G meer tijd dan de
  code erin.
- Zware onderdelen alleen via `defineAsyncComponent` op het scherm dat ze gebruikt.
- Validatie met `zod/mini` (nooit de volledige `zod`). Op het opstartpad (sessie, foutafhandeling) geen schemabibliotheek:
  kleine guards die voldoen aan `Validator<T>` (`src/api/errors.ts`).
- Controleer een PR die de bundel raakt met een bundelanalyse (`vite build` toont de groottes per chunk).

## Parallel laden (netwerkrondes)

Doel: hooguit 3 opeenvolgende rondes. 1: `index.html`. 2: hoofdbundel, CSS en (via `modulepreload` in `index.html`, door
`vite.config.ts` toegevoegd) het startscherm met de sync-client. 3: `/api/me`, de code van het scherm uit de adresbalk
(`router/preload.ts`) en de eerste sync (`startEarlySync`) tegelijk. De navigatieguard wacht op dezelfde sessie-aanvraag
(`loadSession`) in plaats van een tweede te sturen. Na het eerste scherm haalt de app de overige tabschermen op een rustig
moment op, zodat een menuklik niet op het netwerk wacht.

## Cache en app-shell

- Gehashte bestanden in `/assets/*` zijn `immutable` voor een jaar, `index.html` is `no-cache` (`ops/docker/web/Caddyfile`). Een nieuwe
  versie heeft nieuwe bestandsnamen, dus bij een update is niets verouderd. De service worker
  (ADR 0030) haalt op een rustig moment alle schermen op, samen ongeveer 390 KB, en bewaart ze per versie. De pagina zelf komt
  eerst van de server; pas na vier seconden zonder antwoord komt de bewaarde.
- `index.html` bevat een skelet van kopbalk en tabbalk met dezelfde klassen als `App.vue`; `app-shell.spec.ts` bewaakt dat de tabs gelijk blijven.
- Eén eigen lettertype (Archivo), zelf gehost, met `font-display: swap`: de tekst staat er meteen in een systeemletter.
- Publieke pagina's buiten de login bestaan niet; de SPA draait alleen achter de login (eis 6 is hier niet van toepassing).
