---
name: nieuw-schema
description: Regels en werkwijze voor het toevoegen of wijzigen van voorbeeldtrainingen (PRESETS) en meerweekse schema's (PROGRAMS) in hardlopen/frontend/js/workout.js. Gebruik bij elke wijziging aan trainingen of schema's.
---

# Trainingen en schema's in workout.js

## Harde regels

- **Hernoem of verwijder nooit een bestaande `presetId`.** Voortgang staat in
  de geschiedenis als `trainingId = 'preset-<presetId>'` met
  `completed: true`; een andere id = voortgang kwijt. De test
  `consistency.test.js` vergelijkt met `test/known-preset-ids.json`.
- Inhoud van een bestaande training aanpassen mag (duur, notes), de id niet.
- Nieuwe id's: voeg ze toe aan `hardlopen/backend/test/known-preset-ids.json`
  (alleen toevoegen, nooit verwijderen).
- Patroon voor schema-id's: `<schema>-w<week>-t<training>`, bv.
  `c25k-w3-t1`, `sp5k-w2-t3`.
- Elke schematraining heeft `notes` (volledige uitleg en techniektips, op het
  startscherm). Een korte `summary` voor de lijst in de schemakaart is
  aanbevolen; zonder valt de lijst terug op `notes`.
- Alle teksten in het Nederlands; spraak gebruikt `stepLabel`/`formatSpoken`,
  dus labels kort en uitspreekbaar houden.

## Opbouw van een training

- Stappen via de helpers in `workout.js` (`step(kind, seconden, label)`,
  `min(n)`), herhaalblokken via `repeat(aantal, stappen)`. Gebruik alleen
  soorten uit `KINDS` en blijf binnen `LIMITS`; `sanitizeTraining` gooit de
  rest weg.
- Elke stapovergang geeft een piep en spraak: vermijd veel stappen korter dan
  ~30 s. Herstel van 1 min is bewust één stap.
- Begin met een warming-up en eindig met een cooling-down (wandelen).

## Nieuw meerweeks schema

1. Bouwfunctie naar het voorbeeld van `c25kTraining` / de souplesse-builder.
2. Voeg een object toe aan `PROGRAMS` met `id`, naam, beschrijving en
   `trainings` (met `week` en `session`).
3. Documenteer de bron en aannames (tempo's, doelloper) kort in CLAUDE.md
   onder "Schema's (PROGRAMS)".
4. Werk `hardlopen/CHANGELOG.md` bij voor de volgende release.

## Controle

```sh
cd hardlopen/backend && npm test
```

Bekijk daarna het schema in de app (startpagina → schemakaart → "Alle
trainingen") en loop de eerste stappen van één training door.
