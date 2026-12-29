# ADR 0034: Eigen app op het Garmin-horloge

Datum: 2026-12-29. Status: proef.

## Context

Trainingen en routes moeten zonder veel handelingen op de Fenix komen. De persoonlijke API van Garmin kan alleen lezen, en
toegang tot de Training API moet nog worden aangevraagd. Een Connect IQ-app mag zelf een FIT-bestand van een server halen, het
op het horloge bewaren en er een activiteit mee starten.

## Besluit

- In `watch/` staat een kleine app voor de Fenix 7 Pro en zijn varianten. De app toont de training van vandaag, de routes die je
  hebt klaargezet en de komende trainingen. De server maakt van je keuze een FIT-bestand (`App\Domains\Watch`).
- Koppelen gaat met een code van zes cijfers die tien minuten geldt. De openbare route `/api/watch-app/pair` geeft de code en
  een geheim; dat geheim werkt pas als iemand die is ingelogd de code overtypt. Op de server staat alleen de hash.
- Het geheim geeft alleen toegang tot de lijst en de bestanden, niet tot de rest van de API. Er is één horloge tegelijk gekoppeld.
- Een route gaat naar het horloge als je op "Naar horloge" tikt. De server bewaart de laatste vijf versleuteld, omdat een route
  vaak bij huis begint. Ontkoppelen wist ze.
- Het adres van de server gaat er bij het bouwen in en staat niet in de repo.
- Installeren gaat voor de proef met een kabel. De app staat niet in de winkel van Garmin.

## Gevolgen

- Het ophalen loopt via Garmin Connect op de telefoon, dus die moet in de buurt zijn. Het lopen zelf kan zonder telefoon.
- Automatisch klaarzetten op de achtergrond zit er niet in; of dat met FIT-bestanden kan, is niet gevonden in de documentatie.
- CI bouwt de app niet, omdat de apparaatbestanden van Garmin een login vragen. Een wijziging in `watch/` bouw je zelf.
- Een nieuwe versie van de horloge-app moet je met de hand op het horloge zetten. Houd de API daarom bruikbaar voor de vorige.
