# Stand van zaken

Bijgewerkt: 2026-12-10.

## Omzetting naar Laravel en Vue (ADR 0002)

| Fase | Inhoud | Stand |
|---|---|---|
| A | Inventaris van de huidige app | klaar |
| B | Omzetplan | akkoord Daniël |
| 0 | Fundament: skelet, CI, ops, Claude Code-inrichting | gemerged (PR 26), ops en docs opgeschoond |
| 1 | Auth en gebruikers | fundament klaar: inloggen, "Ingelogd blijven", auditlog |
| 2 | Domeinen één voor één | backend: datamodel, `/api/sync` en `hardlopen:import` voor trainingen, geschiedenis, profiel, activiteiten (ADR 0014); admin-API `/api/admin/v1` contract 1.8.0 (ADR 0015, tokenbeheer in de app, `/summary`); routeplanner-wegencache `GET /api/roads` (ADR 0021); Vue-views, runner en export volgen |
| 3 | Achtergrondtaken, mail, koppelingen (Strava, agenda, push) | Strava, agenda en push (ADR 0020) in PR; mail volgt |
| 4 | Cutover | plan in `docs/CUTOVER.md`; servertaak 0010 (controle en omzetten) klaar; Daniël draait hem |
| 5 | Oude code verwijderen | wacht op expliciet akkoord |

## Workout tracker (alle sporten)

| Stap | Inhoud | Stand |
|---|---|---|
| 1 | Veld `sport` op trainingen en geschiedenis (leeg = hardlopen), vertaling van Strava- en Garmin-namen | gemerged (PR 126) |
| 2a | Nieuw ontwerp (ADR 0024): scherm Vandaag met 3D-atleet en zes sporten, live training, man of vrouw per account | PR 128 |
| 2b | Scherm Pas: stappen per minuut en staplengte uit Strava, met advies | PR 130 |
| 2c | Jaardoel als vlucht over een echte route (ADR 0025) | af (PR 131) |
| 2c2 | Dashboard met 3D-lichaam | af (PR 132) |
| 2d | Sportfilter en sport kiezen bij loggen | af (PR 133) |
| 3 | Voortgang per sport | af (PR 134) |
| 4 | Kracht: sets en herhalingen | af (PR 134) |
| 5 | Paars eruit (donkerblauw met groen), titel vrij van statusbalk en appnaam | af (PR 135) |
| 6 | Nieuw hoofd voor de atleet (man en vrouw), labels op het Dashboard | af (PR 136) |
| 7 | App ververst zichzelf bij een nieuwe versie | af (PR 139) |
| 8a | Lengte, beenlengte en geboortejaar bij het account, atleet op ware grootte op Pas | PR 140 |
| 9a | Nieuwe stijl voor de hele app: gedeelde vormgeving, Vandaag onder de scène, Plan, Week, Meer, trainingseditor; schema's, trainingslijst en "Naar Watch" te verbergen | PR 141 |
| 9b | Nieuwe stijl: Coach, Progressie, Geschiedenis, analyse, dagboek, routeplanner, Garmin, toegang, inloggen, vraagvensters | PR 142 |
| 8b | Calorieën per training: waarde van Strava, anders schatting met gewicht, tijd en snelheid | gemerged (PR 143) |
| 8c | Geschiedenis: hele rij opent de training, detailscherm voor elke sport | gemerged (PR 144) |
| 8d | Natuurlijke wandelcyclus voor het lichaam op het Dashboard en de wandelscènes; Pas: voet op de afdruk, meetlijn en leesbare cijfers | gemerged (PR 145) |
| 8e | Gemodelleerde hardloopschoenen voor de atleet | gemerged (PR 146) |
| 8f | Dashboard: lichaam in volle loop, rechte benen, nieuw gezicht en haar | gemerged (PR 147) |
| 8g | Persoonlijke records: marathon erbij, tik opent de training; nieuwe broeken voor de atleet per sport | gemerged (PR 148) |
| 8h | App blijft op iPhone even breed als het scherm; uitzoomen en opzij schuiven kan niet meer | gemerged (PR 149) |
| 8i | Trainingsgrafiek: hartslag, tempo, tijd en afstand aflezen op elk punt, met stip op de kaart | gemerged (PR 150) |
| 8j | Nieuwe vormtaal voor de hele app: één letterfamilie, open lijsten met dunne lijnen, geschilderde landschappen, gewone teksten | deze PR |

## Kaart bij een loopje

Het analysescherm toont de GPS-lijn (`ll` in de streams) en de beschrijving uit Strava. Streams van vóór deze wijziging worden bij openen één keer opnieuw opgehaald. Garmin-activiteiten worden nog niet opgehaald en hebben dus geen kaart.

## Prestatie

Budget en meting: `docs/PRESTATIE.md` (CI-job `Perf`). Hoofdbundel 44,8 KB gzip; eerste lading niet trager dan 1,2x de oude app.

## Open punten fase 0

- Backend-tests lokaal niet gedraaid (sandbox heeft PHP 8.3, doel is 8.5); CI is leidend.
- CSP in `ops/docker/web/Caddyfile` staat nu externe hosts toe voor routeplanner en weer (Overpass, Nominatim, OSM-tegels, Open-Meteo). Vóór de cutover met een e2e-check bevestigen.
- `docs/WERKWIJZE.md` en `docs/GITHUB-INSTELLINGEN.md` nog nalopen op restanten van de referentie-opzet.
- Handwerk Daniël: zie `docs/GITHUB-INSTELLINGEN.md`.
