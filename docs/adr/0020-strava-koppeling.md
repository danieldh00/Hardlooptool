# ADR 0020: Strava-koppeling in de nieuwe stack

- Status: aangenomen
- Datum: 2026-12-10
- Besluit van: Daniël, 2026-12-10 (antwoord 8: Strava in fase 3, opnieuw koppelen)

## Context

De oude app haalt loopjes, schoenen en details (rondes, streams) uit Strava op en bewaart de tokens versleuteld met een
sleutel afgeleid van de sessiesleutel. De tokens zijn niet over te zetten naar een andere sleutel en worden volgens het
omzetplan opnieuw gekoppeld.

## Besluit

- Tabel `integrations` (migratie 0013): één rij per koppeling (`strava`, `strava-config`, `strava-webhook`), payload
  versleuteld met de applicatiesleutel (`Crypt`). Tokens en secrets staan nooit in snapshot, export of logboek.
- Tabel `integration_log` (migratie 0014): logboek per koppeling, 30 dagen bewaard, zichtbaar via `GET /api/integrations/log`.
- Domein `app/Domains/Strava`: zelfde routes en antwoordvormen als de oude app (`/api/strava/*`, `/api/activities/{id}/detail`).
- Ophalen als queue-job (`SyncStravaJob`): elk uur via de scheduler, 20 s na een webhookmelding, en direct bij "Nu ophalen".
- Activiteiten worden server-side geschreven via `ActivityWriter`: zelfde validatie, zelfde advisory lock en strikt
  oplopende `changedAt` als de sync van toestellen.
- Webhook: alleen op de geheime callback-URL; verwijderen en ingetrokken toegang worden eerst bij Strava gecontroleerd.

## Gevolgen

- Na de cutover Strava één keer opnieuw koppelen; de al geïmporteerde activiteiten (id `strava-<id>`) blijven bestaan en
  worden bij de eerste sync bijgewerkt in plaats van dubbel aangemaakt.
- Automatisch koppelen van een nieuw loopje aan een training (`autoLink`) volgt in een eigen PR.

## Agenda (Microsoft 365)

Zelfde patroon in `app/Domains/Calendar`: instellingen versleuteld in `integrations` (`graph-config`, toestand in `graph`),
app-only Graph (client credentials) op één mailbox, `EventPlanner` is een 1-op-1 port van `desiredEvents` (zelfde
onderwerp, tijden, hash). Routes behouden hun oude paden (`/api/agenda/*`). Elke 15 minuten via de scheduler
(`SyncCalendarJob`); alleen eigen afspraken worden gewijzigd of verwijderd. Automatisch inrichten (device code) volgt apart.

## Push

`app/Domains/Push`: versturen met `minishlink/web-push` (RFC 8291 en VAPID) in plaats van de eigen implementatie; toegestaan door
Daniël (antwoord 7). Abonnementen in `push_subscriptions` (migratie 0015, versleuteld, hooguit 10), VAPID-sleutels, voorkeuren en
"al verstuurd" versleuteld in `integrations` (`push`). `DueMessages` en `LoadWarnings` zijn 1-op-1 ports van `dueMessages` en
`warnings` uit de oude app. `SendDuePushJob` draait elke minuut en markeert vóór het versturen.
De VAPID-sleutels zijn nieuw: toestellen moeten zich na de overstap opnieuw aanmelden.

## Agenda automatisch inrichten en feed

`GraphSetup` is een port van `graphSetup.js` (device code, daarna app-registratie "Hardlopen agenda" met tag
`hardlopen-agenda`, machtiging Calendars.ReadWrite en een geheim van 24 maanden). Verschil met de oude app: het
beheerderstoken wordt in hetzelfde verzoek gebruikt waarin het binnenkomt en nergens bewaard (ook niet in de cache).
De iCalendar-feed (`/api/calendar/{token}.ics`) gebruikt een token afgeleid van de applicatiesleutel; de link verandert
dus bij de overstap.

## Automatisch koppelen

`AutoLinker` is een 1-op-1 port van `planAutoLinks`, `suggestLink` en `matchActivities`; `presets.json` (volgorde van de
schema's, naam en duur van de voorbeeldtrainingen) en `backend/tests/Fixtures/autolink-contract.json` komen uit de oude
code via `node backend/tests/Fixtures/generate-autolink.cjs`. Wijzigt een schema in de oude app, genereer dan opnieuw.
`ServerWriter` (domein Sync) schrijft server-eigen records onder dezelfde lock en `changedAt`-regel als een toestelsync.
