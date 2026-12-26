# ADR 0029: Garmin als hoofdbron van trainingen

Datum: 2026-12-26. Status: geaccepteerd.

## Context

Trainingen kwamen alleen uit Strava. De Strava-API werkt sinds 30 juni 2026 alleen met een betaald abonnement, en Daniël
wil dat abonnement stoppen zodra Garmin werkt. Garmin stuurt een training vaak ook naar Strava, dus dezelfde training kan
uit twee bronnen komen.

## Besluit

- Trainingen komen uit de Garmin Personal API en staan in `activities` met id `garmin-<nummer>` en `source = 'garmin'`.
  Sportnaam, cadans (één been) en meetpunten krijgen dezelfde vorm als bij Strava, zodat analyse, records en het
  automatisch koppelen geen verschil zien.
- Hartslag, route, hoogte en rondes komen uit het FIT-bestand van het horloge. De app leest dat zelf (`FitFile`,
  `FitArchive`): er zijn maar drie berichtsoorten nodig, dus een pakket of de zip-extensie is niet nodig.
- Twee activiteiten zijn dezelfde training bij dezelfde start, of bij een start binnen 3 minuten met dezelfde sport en een
  vergelijkbare duur. Garmin blijft dan staan. Heeft Strava de details al geleverd, dan blijft Strava staan, zodat niets
  wat al is verzameld verdwijnt. Apple Health wijkt voor beide.
- De kopie wordt een tombstone en de koppeling met een training verhuist mee (`DuplicateActivities`).
- Garmin en Strava schrijven onder hetzelfde slot, zodat een training niet twee keer aan een schema wordt gekoppeld.

## Gevolgen

- Schoenen en hun kilometers blijven afhankelijk van Strava: de Garmin-API levert ze niet.
- Zonder Strava-abonnement blijft alles staan wat al is opgehaald. Instellingen > Strava toont wat nog ontbreekt.
- Een training zonder afstand (kracht, yoga) heeft geen grafiek per seconde, net als bij Strava.
- Alle activiteiten horen bij één persoon. Komen er activiteiten van een tweede persoon bij, dan moet de vergelijking ook naar
  de eigenaar kijken.
