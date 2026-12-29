# ADR 0021: Gedeelde wegen-cache voor de routeplanner

- Status: aangenomen
- Datum: 2026-12-10
- Besluit van: Daniël, 2026-12-10 ("kan het routesysteem de straten in de omgeving opslaan in de cache?")

## Context

De oude routeplanner haalt de wegen rond het startpunt per toestel bij Overpass op en bewaart ze 7 dagen in de browser, per exacte
combinatie van punt en straal. Een andere afstand of een ander toestel is dus weer een trage aanvraag bij een gedeelde, begrensde
publieke dienst.

## Besluit

- `GET /api/roads?lat=&lon=&radius=` (ingelogd, 20 per minuut) (radius 1500 tot 6000 m) geeft de lopbare wegen binnen een cirkel terug als
  `{"ways": [{id, tags, geometry: [{lat, lon}]}], "cachedAt": <epoch ms van de oudste tegel>}` (contract afgestemd met de frontend).
  De frontend valt bij een fout terug op rechtstreeks Overpass met de browsercache.
- De wereld is verdeeld in vaste tegels (0,02° breed in breedtegraad, 0,03° in lengtegraad, ongeveer 2 × 2 km in Nederland). Per tegel
  haalt de server de wegen één keer bij Overpass op (bbox-query, vier servers in volgorde, zie onder) en bewaart ze in de gedeelde cache
  (PostgreSQL, tabel `cache`). Elk toestel profiteert van een tegel die een ander al nodig had, ook bij een andere afstand of start.
- Een tegel is 30 dagen vers (`routeplanner.ttl_days`). Is hij ouder en is Overpass niet bereikbaar, dan wordt de oude tegel toch
  gebruikt (`cachedAt` laat dan een oude tijd zien). Zonder tegel en zonder Overpass: 424 `overpass_unavailable`.
- Een weg over een tegelrand zit in twee tegels en wordt op OSM-id ontdubbeld. Maximaal 64 tegels per aanvraag (422 `too_large`).
- Alleen de velden `type`, `id`, `tags` en `geometry` worden bewaard; de server stuurt een generieke clientnaam mee naar Overpass.
- De vier servers zijn `overpass-api.de`, `overpass.kumi.systems`, `overpass.private.coffee` en `overpass.openstreetmap.fr`. Ze
  krijgen het gebied rond het startpunt te zien, dus een server erbij is een keuze van Daniël. Een Russische server is op
  2026-12-28 om die reden weggehaald. De lijst staat op drie plekken die gelijk moeten blijven: `backend/config/routeplanner.php`,
  `frontend/src/domain/routeplan.ts` en de CSP in `ops/docker/web/Caddyfile`.
- De browser mag de eigen Cache API laten staan als tweede laag; de CSP voor Overpass blijft nodig voor de oude app tot de overstap.
