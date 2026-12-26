# ADR 0025: jaardoel als vlucht over een echte route

Status: aanvaard (Daniël, 2026-12-24)

## Context

Daniël wil als jaardoel een echte lange wandel- of hardlooproute ergens op de wereld kiezen en zien hoe ver hij al is. De
eerste kaart in het prototype vond hij "echt triest".

## Besluit

- 39 bekende routes van 36 tot 4.450 km staan als vaste bestanden in `frontend/src/journey/routes/` (lijn met hoogte, ongeveer
  35 KB per route, pas geladen na de keuze). Bron: OpenStreetMap via Waymarked Trails (ODbL).
- Het landschap is echt: satellietbeeld van Sentinel-2 cloudless 2016 (EOX, CC BY 4.0) over hoogtes van Terrain Tiles
  (Mapzen, open data bij AWS). De browser haalt de tegels zelf op; de CSP staat alleen deze twee hosts extra toe.
- Eigen WebGL-code (`gl.ts`, `tiles.ts`, `world.ts`), geen kaartbibliotheek: die is honderden KB groot en doet minder met licht
  en nevel. De tegels verfijnen rond de camera en oude tegels worden opgeruimd.
- De keuze staat in het gedeelde profiel (`journey`: route, sporten, startdag; migratie 0022), net als de trainingen (ADR 0011).
  De server controleert alleen de vorm.
- Kilometers komen uit Strava en uit trainingen met een ingevulde afstand. Een training die in allebei staat telt één keer.

## Gevolgen

- Zonder verbinding verschijnt het landschap niet; stand, hoogteprofiel en teksten blijven werken.
- De naamsvermelding onder de kaart hoort bij de licenties en blijft staan.
- De tegelhosts zien het IP-adres van de browser en welk stuk van de openbare route wordt bekeken, geen eigen locaties.
- De tab Route is verhuisd naar Meer.

## Aanvulling: vlucht over een eigen training

- Dezelfde WebGL-code toont ook een eigen training van dichtbij. Daarvoor komt de actuele luchtfoto van Nederland erbij
  (Beeldmateriaal Nederland via PDOK, CC BY 4.0) als derde host in de CSP. Buiten Nederland is die foto leeg; dan volgt het
  satellietbeeld, vergroot.
- Bij zo'n vlucht zien de tegelhosts wel om welke omgeving het gaat, net als de kaartserver van OpenStreetMap bij de gewone
  kaart. Ze krijgen alleen tegelnummers, geen route, naam of tijd, en pas als iemand de vlucht opent.
