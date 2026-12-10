# ADR 0014: Datamodel van de sync en import van de oude data

- Status: aangenomen
- Datum: 2026-12-10
- Besluit van: Daniël, 2026-12-10 (antwoorden 4, 5, 6)

## Context

De PWA werkt offline en synchroniseert via `GET/POST /api/sync` ("laatste `updatedAt` wint", verwijderen = tombstone,
servertijd `changedAt` strikt oplopend). De oude app bewaarde elk record als jsonb met losse kolommen ernaast en
tekst-id's die de toestellen kennen.

## Besluit

- Eén tabel per collectie (`trainings`, `history`, `profile`, `activities`, `activity_streams`) met echte kolommen; jsonb
  alleen voor geneste structuren (stappen, rondes, stappenlogboek).
- `id` is een uuid v5 van `<collectie>:<oud id>`; het id dat de toestellen kennen staat als `legacy_id` (uniek) en is wat de API
  teruggeeft. Dezelfde invoer geeft altijd hetzelfde uuid, dus de import is herhaalbaar.
- `updated_at` en `changed_at` zijn `timestamptz(3)`; de API blijft epoch-milliseconden praten.
- Geen verwijzing met foreign key van `history` naar trainingen of activiteiten: een loopje blijft bestaan als de training weg
  is, en `preset-<id>` wijst naar een ingebouwde training.
- Validatie staat per collectie in een cleaner die 1-op-1 de oude regels volgt. `tests/Fixtures/legacy-contract.json` wordt met
  de oude code gegenereerd en bewaakt dat nieuw en oud hetzelfde accepteren, weigeren en teruggeven. Bewuste afwijking: een
  loopje zonder `trainingId` kreeg in de oude app de tekst `undefined`; nu `null`.
- Fouten in een record geven HTTP 400 `{error, message}` zoals voorheen; een verkeerde vorm van het verzoek geeft 422.
- `php artisan hardlopen:import [--file=snapshot.json] [--dry-run]` leest de oude database (verbinding `legacy`, alleen lezen) of een
  snapshotbestand, past dezelfde cleaners toe, schrijft met "laatste `updatedAt` wint" en behoudt `updatedAt` en `changedAt`. Daarna
  vergelijkt het aantallen en elk record met de bron; afwijkingen geven een foutcode. De droogloop draait alles in een transactie die
  wordt teruggedraaid. Een record dat na een eerdere import in de nieuwe app is bewerkt, wordt niet overschreven.
- Koppelingsgeheimen (Strava, Graph, Push) worden niet overgenomen: opnieuw koppelen (fase 3).

## Geen dataverlies bij de import (besluit Daniël 2026-12-10)

- Elk gelezen record wordt ook letterlijk bewaard in `legacy_records` (alle velden, ook onbekende; ook afgewezen records). Eén rij per unieke inhoud, dus herhalen voegt niets toe.
- De oude database wordt alleen gelezen (verbinding `legacy`) en blijft onaangeroerd als terugval.
- Offline-wijzigingen op toestellen (localStorage, nog niet gesynct) gaan bij de overstap via de gewone sync (last updatedAt wins); de frontend mag de lokale opslag pas legen na een geslaagde sync.
