---
name: nieuw-schema
description: Regels voor het toevoegen of wijzigen van voorbeeldtrainingen (PRESETS) en meerweekse schema's (PROGRAMS). Gebruik bij elke wijziging aan ingebouwde trainingen of schema's.
---

# Ingebouwde trainingen en schema's

De bron is `frontend/src/domain/workout.ts`. De backend heeft twee afgeleide kopieën:

| Bestand | Waarvoor |
|---|---|
| `backend/app/Domains/Strava/presets.json` | Strava-loopjes automatisch aan een training koppelen |
| `backend/resources/admin/programs.json` | voortgang per schema in de admin-API |

Die zijn ooit gemaakt uit de oude app (`backend/tests/Fixtures/generate-autolink.cjs` en `generate-admin-contract.cjs`). Werk ze
bij een nieuwe training of een nieuw schema met de hand bij, in dezelfde vorm.

## Wat niet mag

- **Een bestaande `presetId` hernoemen, verwijderen of naar een andere training laten wijzen.** De voortgang bestaat alleen uit
  loopjes met `trainingId = 'preset-<presetId>'` en `completed: true`; met een ander id is die kwijt. Duur en uitleg van een
  bestaande training aanpassen mag wel. Een vervallen training verhuist met haar oude inhoud naar `RETIRED_PRESETS`.
- Een nieuwe indeling van een schema onder de oude id's zetten. Geef die een eigen voorvoegsel, zoals `sp5k2-` naast `sp5k-`.

## Vorm

- Schema-id's: `<schema>-w<week>-t<training>`, bijvoorbeeld `c25k-w3-t1`.
- Gebruik de bestaande helpers en soorten (`KINDS`) en blijf binnen `LIMITS`; de validatie weigert de rest.
- `notes` is de volledige uitleg op het startscherm, `summary` de korte regel in de schemakaart.
- Labels worden uitgesproken: kort en in gewoon Nederlands.
- Elke stap geeft een piep en spraak. Vermijd daarom reeksen stappen korter dan ongeveer 30 seconden.
- Begin met een warming-up en eindig met een cooling-down.
- Hardloopschema's volgen de Souplessemethode: korte, ontspannen snelle stukken, herstel over dezelfde afstand
  (`souplesseRecoverySteps`), sessies onder 1,5 uur en standaard twee per week.
- Zet de bron en de aannames (tempo's, voor welke loper) in codecommentaar bij het schema.

## Controle

`npm test` in `frontend/`. `golden.spec.ts` eist nu dat `PRESETS` en `PROGRAMS` gelijk zijn aan de oude app, dus een toevoeging
of wijziging laat die test falen. Pas de verwachting dan zo aan dat alle oude `presetId`'s nog bestaan en alleen de bedoelde
trainingen verschillen; haal de vergelijking niet weg. Draai ook de backend-tests voor Strava en Admin, of volg ze in CI.
