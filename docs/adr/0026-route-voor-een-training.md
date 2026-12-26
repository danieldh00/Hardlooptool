# ADR 0026: Route voor een precieze training

- Status: aangenomen
- Datum: 2026-12-26
- Besluit van: Daniël, 2026-12-26 ("zou mooi zijn als ik een route kan genereren voor een precieze training")

## Context

De routeplanner maakt rondjes van een gekozen afstand. Een training bestaat uit stappen, en voor een snelle herhaling maakt het
uit of je onderweg zijstraten, scherpe bochten of donkere stukken tegenkomt.

## Besluit

- De lengte van de route volgt uit de stappen (`frontend/src/domain/session-route.ts`). Een afstand in de stap gaat voor, anders
  tijd maal verwacht tempo uit het profiel. Zonder wedstrijdtijd rekenen we met 35 minuten op de 5 km, net als de ingebouwde schema's.
- De browser zoekt breed, verfijnt de beste rondjes en beoordeelt elk rondje in beide richtingen. De score telt vooral wat er op de
  snelle stukken in de weg zit: zijstraten, drukke wegen, scherpe bochten, donker en onverhard.
- Heen en terug langs dezelfde weg telt als dubbel, ook als OpenStreetMap er twee fietspaden van maakt. Alleen de eigen straat,
  hooguit 400 m, mag heen en terug.
- Het verschil tussen rondje en training (hooguit 10%) komt in de laatste stap, zodat je altijd thuis uitkomt. De training zelf
  verandert niet.
- Een bewaarde route staat alleen op het toestel (`hl:sessionRoutes`, hooguit 12), net als het startpunt. Hij is opnieuw te maken en
  mag dus wijken als de opslag vol is. Verandert een stap van de training, dan vervalt de route.

## Gevolgen

- De loop-engine blijft op tijd werken. Loop je sneller of langzamer dan verwacht, dan schuiven de stukken op de weg mee.
- De GPX bevat de starts van de genummerde stappen als waypoints. Of een horloge die toont, verschilt per merk.
