# ADR 0023: Uitgaand internet voor de `app`-container

- Status: aangenomen
- Datum: 2026-12-12
- Besluit van: Daniël (laden van het kaartgebied en agenda-inrichting moeten werken)

## Context

Tot nu toe had alleen `queue`, `scheduler` en `cloudflared` internet (netwerk `egress`); `app` (PHP-FPM) niet. Maar drie functies doen
tijdens een gewoon verzoek een oproep naar buiten: de wegenkaart van de routeplanner (`GET /api/roads` haalt ontbrekende tegels bij
Overpass op, ADR 0021), het inrichten van de agenda (device code bij Microsoft, ADR 0016-serie) en het koppelen van Strava
(ADR 0020). In `app` mislukten die: "Microsoft niet bereikbaar" bij agenda inrichten, en elke tegel die niet in de cache stond
viel terug op de browser.

## Besluit

- `app` zit voortaan ook op het netwerk `egress`. Alle andere netwerkregels blijven: `db` en `migrate` hebben geen internet,
  het Graph-geheim blijft alleen in `queue` gemount.
- De app haalt nooit URL's op uit gebruikersinvoer: de hosts staan vast in config (Overpass-mirrors, Microsoft, Strava).
- Het dreigingsmodel (grens ⑤) en `ops/README.md` zijn bijgewerkt. Restrisico: een gecompromitteerde `app`-container kan data naar
  buiten sturen; daarvoor blijven de lagen `read_only`, `cap_drop ALL`, een DB-rol zonder DDL en de CI-controles.

## Alternatief dat niet gekozen is

Alle uitgaande oproepen als wachtrijtaak met een wachtende aanroeper: werkt, maar elk interactief scherm (agenda inrichten met
een code op het scherm, Strava-callback) krijgt dan een extra heen-en-weer en eigen foutafhandeling, voor weinig winst.
