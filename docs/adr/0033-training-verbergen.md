# ADR 0033: Een training van het horloge verbergen

Datum: 2026-12-28. Status: geaccepteerd.

## Context

Een foute opname van het horloge telde mee in records en belasting, en was in de app niet weg te halen. Een gewone tombstone
werkt niet: de import ziet de training bij de volgende ronde weer in de lijst van Garmin of Strava en zet hem terug.
Automatisch verwijderen wat in die lijst ontbreekt kan ook niet, want een onvolledig antwoord zou echte trainingen wissen.

## Besluit

- De gebruiker verbergt een training zelf. De rij krijgt `hidden_at` en `deleted`, maar houdt al zijn gegevens.
- Voor toestellen, totalen en de admin-API is een verborgen training een tombstone. Geen enkel scherm hoeft er dus op te letten.
- De imports van Garmin, Strava en Apple Health slaan een verborgen training over, ook als dezelfde training uit een andere bron
  komt (dezelfde vergelijking als in ADR 0029).
- Terugzetten kan onder Trainingen. De training komt dan compleet terug, met route en rondes.

## Gevolgen

- Verwijderen in Garmin Connect komt niet vanzelf in de app; daar is de knop voor.
