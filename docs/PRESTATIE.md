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

## Regels

- Elke route is lazy (`() => import()`); geen barrel-imports en geen globale componentregistratie.
- Zware onderdelen alleen via `defineAsyncComponent` op het scherm dat ze gebruikt.
- Validatie met `zod/mini` (nooit de volledige `zod`). Op het opstartpad (sessie, foutafhandeling) geen schemabibliotheek:
  kleine guards die voldoen aan `Validator<T>` (`src/api/errors.ts`).
- Controleer een PR die de bundel raakt met een bundelanalyse (`vite build` toont de groottes per chunk).
