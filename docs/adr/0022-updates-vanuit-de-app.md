# ADR 0022: Versie zien en bijwerken vanuit de app

- Status: aangenomen
- Datum: 2026-12-11
- Besluit van: Daniël, 2026-12-11 ("ook hier wil ik updates kunnen uitvoeren via de app zelf, en zien welke versie live draait")

## Context

De prodstack werkt zichzelf elke 15 minuten bij via `hardlopen-update@<stack>.timer` (servertaak 0002). Daniël wil in de app zien
welke versie draait, of er een nieuwere release is, en een update direct kunnen starten. De app draait read-only, zonder
hostrechten en (`app`) zonder internet; de docker-socket erin zetten is geen optie.

## Besluit

- **Versie**: de image bevat `APP_VERSION` (release `1.2.3`, masterbuild `0.0.0-<sha12>`) en de stack zet `APP_CHANNEL` uit
  `IMAGE_CHANNEL`. `GET /api/system/version` (ingelogd) geeft versie, commit, kanaal, nieuwste release en de laatste aanvraag.
- **Nieuwste release**: een queue-job (`CheckLatestReleaseJob`, elk uur en op de knop "Controleren") vraagt de publieke GitHub Releases-API
  en bewaart de uitkomst in de cache. De queue is de enige container met internet; een mislukte check laat de vorige waarde staan.
  "Nieuwe versie beschikbaar" tonen we alleen voor het kanaal `stable`; bij `master` is elke merge een nieuwe build.
- **Bijwerken**: `POST /api/system/update` vraagt een ontgrendelde beheersessie (zoals tokenbeheer) en het beheerderswachtwoord, en
  schrijft alleen een rij `pending` in `update_requests` (en een auditregel). Servertaak 0011, elke minuut via
  `hardlopen-aanvraag@<stack>.timer`, pakt die rij op, draait 0002 en schrijft `done` of `failed` met de laatste logregel terug.
  De app kan dus nooit zelf iets op de host uitvoeren; de host voert alleen de vaste taak 0002 uit.
- Eén update tegelijk: een nieuwe aanvraag geeft 409 zolang een jongere dan 30 minuten nog `pending` of `running` is. Een aanvraag
  die de server niet oppakt wordt na 30 minuten `failed`; na 5 minuten toont de app al dat de timer waarschijnlijk niet aan staat.
- 0002 blijft leidend: bij een mislukte start rolt het zelf terug en meldt dat. Dezelfde digests worden niet opnieuw geprobeerd.

## Gevolgen

- Eenmalig per stack: servertaak 0003 met de nieuwe SHA, daarna `0011-update-aanvraag.sh <stack> --installeren` (ops/README.md).
- Zonder die timer blijft de knop werken als aanvraag, maar de automatische 15-minutenupdate doet dan nog steeds het werk.
