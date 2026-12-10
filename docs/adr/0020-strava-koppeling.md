# ADR 0020: Strava-koppeling in de nieuwe stack

- Status: aangenomen
- Datum: 2026-12-10
- Besluit van: Daniël, 2026-12-10 (antwoord 8: Strava in fase 3, opnieuw koppelen)

## Context

De oude app haalt loopjes, schoenen en details (rondes, streams) uit Strava op en bewaart de tokens versleuteld met een
sleutel afgeleid van de sessiesleutel. De tokens zijn niet over te zetten naar een andere sleutel en worden volgens het
omzetplan opnieuw gekoppeld.

## Besluit

- Tabel `integrations` (migratie 0014): één rij per koppeling (`strava`, `strava-config`, `strava-webhook`), payload
  versleuteld met de applicatiesleutel (`Crypt`). Tokens en secrets staan nooit in snapshot, export of logboek.
- Tabel `integration_log` (migratie 0015): logboek per koppeling, 30 dagen bewaard, zichtbaar via `GET /api/integrations/log`.
- Domein `app/Domains/Strava`: zelfde routes en antwoordvormen als de oude app (`/api/strava/*`, `/api/activities/{id}/detail`).
- Ophalen als queue-job (`SyncStravaJob`): elk uur via de scheduler, 20 s na een webhookmelding, en direct bij "Nu ophalen".
- Activiteiten worden server-side geschreven via `ActivityWriter`: zelfde validatie, zelfde advisory lock en strikt
  oplopende `changedAt` als de sync van toestellen.
- Webhook: alleen op de geheime callback-URL; verwijderen en ingetrokken toegang worden eerst bij Strava gecontroleerd.

## Gevolgen

- Na de cutover Strava één keer opnieuw koppelen; de al geïmporteerde activiteiten (id `strava-<id>`) blijven bestaan en
  worden bij de eerste sync bijgewerkt in plaats van dubbel aangemaakt.
- Automatisch koppelen van een nieuw loopje aan een training (`autoLink`) volgt in een eigen PR.
