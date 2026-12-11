# Cutover-plan: geen data verloren, alles 1-op-1 over

Besluit Daniël (2026-12-10): er mag geen data verloren gaan en alles moet 1-op-1 over. De cutover zelf is onomkeerbaar
en gebeurt pas na expliciet akkoord van Daniël (ADR 0002). Dit document is de poort daarvoor.

## Voorwaarden vóór de cutover

1. **Back-up en hersteltest**: verse `pg_dump` van de oude database, aantoonbaar terug te zetten in een wegwerpdatabase
   (hersteltest, `ops/` servertaak 0005). Een back-up zonder geslaagde hersteltest telt niet.
2. **Volledige import-vergelijking**: `php artisan` import (idempotent, met dry-run) draait op een kopie van de productiedata.
   Het vergelijkingsrapport (Excel) toont per collectie (trainingen, geschiedenis, profiel, activiteiten, streams, push,
   meta) aantallen oud versus nieuw, plus een steekproef van veldwaarden per record. Alle verschillen zijn nul of
   per stuk verklaard en door Daniël gezien.
   Uitvoeren: sla `GET api/sync` van de oude en de nieuwe app op als JSON en draai
   `python3 -I scripts/vergelijk-sync.py oud.json nieuw.json vergelijking.xlsx` (exitcode 1 bij verschil).
3. **Alle velden mee**: ook onbekende of optionele velden (`plannedTimes`, `stepLog`, `activityId`, `planId`, `fromPreset`,
   RPE en pijnvelden, Strava-laps en -streams, Health-activiteiten) en tombstones. Oude id's blijven als `legacy_id`
   bewaard (uuid v5 voor de nieuwe sleutel), zodat koppelingen zoals `trainingId = preset-<presetId>` en `auto-<activiteit>` blijven kloppen.
4. **Offline wijzigingen**: telefoons van Daniël en Janita synchroniseren eerst met de oude app (geen `dirty`-records in
   localStorage meer). De oude app blijft tijdens de overstap leesbaar; de nieuwe SPA leest bij eerste start nog aanwezige
   lokale data en stuurt die door.
5. **Oude database blijft bestaan** als terugval (alleen-lezen) tot Daniël expliciet akkoord geeft op opruimen (fase 5).
6. **Koppelingen**: Strava, agenda en push worden opnieuw gekoppeld (fase 3, besluit Daniël). Vooraf is vastgelegd welke
   activiteiten en afspraken er stonden; na koppelen is het aantal gelijk.
7. **CSP en externe hosts**: e2e-check dat routeplanner en weer werken onder de CSP van `ops/docker/web/Caddyfile`.
8. **UI-baseline**: screenshotvergelijking oud versus nieuw op 1440 en 375 px zonder ongewenst verschil (ADR 0012).

## Volgorde

1. Daniël geeft akkoord op de datum (er is geen tijdelijk subdomein of nachtelijke cutover nodig).
2. Back-up plus hersteltest; import op productiekopie; vergelijkingsrapport naar Daniël.
3. Oude app naar alleen-lezen; laatste sync van toestellen; definitieve import.
4. Vergelijking opnieuw (nul verschil), dan verkeer omzetten.
5. Controle: inloggen, trainingen, geschiedenis, exports, kalenderfeed, meldingen. Terugval: verkeer terug naar de oude app.
6. Pas na een rustige periode en nieuw akkoord: oude code en oude database opruimen.

## Uitvoeren met servertaak 0010

`ops/servertaken/0010-overstap.sh <stack> controle` is de droogloop (oude app blijft draaien, niets wordt opgeslagen):
back-up van de oude database, hersteltest in een wegwerpdatabase met aantallen per tabel, daarna `hardlopen:import --dry-run`
op die kopie. Resultaat staat in `<stackmap>/overstap/<tijd>/` (`oud.dump`, `aantallen.tsv`, `import.json`, `import-rapport.xlsx`).
Alle verschillen moeten nul zijn voordat je verder gaat.

`… <stack> omzetten --ja` stopt de oude app, maakt een verse dump, importeert echt (inclusief admin-API-tokens, zodat het
dashboard zonder nieuwe tokens blijft werken) en laat de oude app uit. Mislukt er iets, dan start de oude app vanzelf weer.
Daarna de route van de publieke hostnaam naar de web-container van de nieuwe stack zetten (stap 4 hierboven). Het
beheerderswachtwoord (ander hash-formaat), Strava, agenda, push en de iCal-feedlink worden na de overstap opnieuw ingesteld.
