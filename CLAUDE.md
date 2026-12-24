# Hardlopen — werkgeheugen

> **Omzetting naar Laravel + Vue (sinds 2026-12-10, ADR 0002):** de nieuwe stack staat naast de oude in `backend/`
> (Laravel 13, PHP 8.5, JSON-API), `frontend/` (Vue 3, TypeScript strict, Vite), `ops/` (Docker, servertaken) en `docs/`.
> De oude app in `hardlopen/` (hieronder beschreven) draait ongewijzigd door tot de cutover; feature-freeze, alleen bugfixes.
> Regels voor de nieuwe stack: `backend/CLAUDE.md`, `frontend/CLAUDE.md`, `.claude/CLAUDE.md`, `docs/WERKWIJZE.md`.
> UI blijft visueel identiek (ADR 0012). Data is gedeeld voor beide gebruikers (ADR 0011). Cutover en het verwijderen van
> de oude code vragen expliciet akkoord van Daniël. Geen hostnamen, IP-adressen of secrets in de repo.
> Taal nieuwe stack: code, identifiers en codecommentaar in het Engels; UI-teksten, docs, ADR's en PR-teksten in het Nederlands (opdracht Daniël 2026-12-10; de regel "commentaar in het Nederlands" hieronder geldt alleen voor `hardlopen/`).
> Nieuwe stack: PostgreSQL overal, id's uuid, tijden timestamptz, geen `SELECT *`, migraties `NNNN_omschrijving.php` met
> `backend/database/laatste-migratie.txt`, PHPStan max, Pint, Vitest, Playwright (1440/375 px), changes-fragment met `bump:` per PR.


Home Assistant add-on: PWA om hardlooptrainingen te maken en te lopen met
automatische timers (piepjes, spraak, trillen), zodat er onderweg niet met
een stopwatch geklikt hoeft te worden. Repo `danieldh00/Hardlooptool`.
Live op **https://hardlopen.den-hollander.com** (Cloudflare-tunnel) en via
het **Hardlopen**-paneel in HA (ingress). Kan ook **standalone** draaien
(Docker Compose: app + PostgreSQL in aparte container), bedoeld voor host
`apps01` in Proxmox VE — zie `docs/standalone-apps01.md`.

Zusterprojecten met hetzelfde patroon: `danieldh00/Lijstjes` (poort 3100,
taken.den-hollander.com) en `danieldh00/Russianlanguageapp` (poort 3000,
russisch.den-hollander.com). Deze add-on gebruikt **poort 3200**.

## Branchmodel

- **`master`** is de productiebranch en GitHub's default branch. Home
  Assistant Supervisor kloont die branch als de repo als add-on-store is
  toegevoegd; met auto_update aan werkt de add-on zichzelf bij na een
  versie-bump op `master`.
- **`develop`** is de integratiebranch. Features takken af van `develop` als
  `feature/<naam>` (of `claude/<naam>`) en gaan via een PR terug naar
  `develop`.
- **Release** = PR van `develop` naar `master`, met een versie-bump in
  `hardlopen/config.yaml` én een entry in `hardlopen/CHANGELOG.md`.
  Supervisor biedt alleen een update aan als de versie hoger is — zonder
  bump komt een wijziging op `master` nooit op de Pi.
- `.github/workflows/addon-version.yml` + `scripts/check_addon_version.py`
  laten elke push naar `master` die iets in `hardlopen/` wijzigt (en elke PR
  naar `master`) falen als de versie niet omhoog is gegaan. Check vóór het
  bumpen ook de live `installed_version` via het `update.hardlopen_update`-
  entity in HA; die kan hoger zijn dan de git-geschiedenis.
- **Claude-reviews in CI**: `claude-code-review.yml` (plugin `code-review`)
  en `claude-security-review.yml` draaien op elke niet-draft PR via
  `anthropics/claude-code-action@v1`, geauthenticeerd met het abonnement:
  secret `CLAUDE_CODE_OAUTH_TOKEN` (`claude setup-token`), geen API-key.
  `anthropics/claude-code-security-review` werkt alleen met een API-key en
  wordt daarom niet gebruikt.
- Zolang er één gebruiker is mag direct naar `master` gepusht worden om snel
  te testen; geen branch protection. Gaat dit naar meer gebruikers: branch
  protection aan en alleen nog via PR.

## Harde regels

- **Nooit secrets in de repo.** `access_code` staat alleen in de
  add-on-opties; de sessiesleutel wordt bij de eerste start aangemaakt in
  `/data/session-secret`.
- **Alle URL's in de frontend relatief** (`api/sync`, `sw.js`, nooit `/api`):
  onder ingress draait de app op `/api/hassio_ingress/<token>/`.
- **Ingress alleen vertrouwen op header + Supervisor-IP (`172.30.32.2`)**
  (`backend/src/auth.js`), en alleen als `HA_INGRESS=true` (staat in
  `config.yaml`, nooit in `docker-compose.yml`). De header alleen is door
  iedereen te vervalsen; verkeer via de tunnel komt van het IP van de
  Cloudflared-add-on. Standalone weigert de app te starten zonder `ACCESS_CODE`.
- **Twee opslag-backends met dezelfde interface** (async `sync`, `snapshot`,
  `get`, `list`, `count`, `upsert`, `remove`, `putServer`, `getMeta`, `setMeta`,
  `getStream`, `putStream`, `health`, `close`): `store.js` (JSON, add-on) en `pgStore.js` (Postgres,
  als `DATABASE_URL` gezet is). Validatie en merge-regel staan in `store.js`
  en gelden voor beide. Schemawijziging = nieuwe genummerde migratie in
  `pgStore.js` (`SCHEMA_VERSION` ophogen), nooit een bestaande aanpassen.
- **Admin-API (`/api/admin/v1`) alleen via Bearer-token**; nooit cookie,
  ingress of toegangscode laten meetellen. Tokens beheert de gebruiker in de
  app (`admin/accessStore.js` + `admin/manage.js`, routes `api/access/*`,
  ADR `docs/adr/0001-api-toegang-in-de-app.md`): alleen SHA-256 in de opslag,
  beheer achter beheerderswachtwoord (scrypt) met bevestiging per wijziging,
  auditlog in meta `admin_audit`. `ADMIN_TOKEN_READ/WRITE` (≥ 32 tekens) zijn
  alleen nog terugval. Geen actief token = 404. Hetzelfde wachtwoord is ook
  een inlog (naast `ACCESS_CODE`); niet ingelogd = alleen het inlogscherm. Collecties alleen toevoegen/wijzigen in
  het register `backend/src/admin/collections.js`; `/meta` en `openapi.json`
  volgen daaruit. Veld/collectie erbij = minor (`CONTRACT_VERSION`), veld weg
  of hernoemd = `/api/admin/v2` naast v1. Schrijven via `store.upsert` /
  `store.remove` (beide backends), die zetten
  `updatedAt = max(nu, oud + 1)` en een oplopende `changedAt` (servertijd,
  daarop filtert `?since=`). Auditlog zonder inhoud of token.
- **`webui` + gepubliceerde poort 3200 blijven staan** naast ingress: de
  tunnel en de geïnstalleerde PWA gaan via de poort.
- **Nieuw bestand in `frontend/js/`** → toevoegen aan drie lijsten die gelijk
  moeten blijven: `<script>`-tags in `index.html`, `APP_SHELL_FILES` in
  `backend/src/server.js` en `SHELL_FILES` in `frontend/sw.js`. Een test in
  `server.test.js` controleert dat elk bestand uit `sw.js` bestaat.
- (alleen `hardlopen/`) UI-teksten, commentaar, changelog en docs in het **Nederlands**. Nieuwe stack: code en codecommentaar Engels, UI/docs/ADR/PR-teksten Nederlands.
- Geen modelnamen/-ID's in commits, PR's, code of andere repo-artefacten.
- Exports die de gebruiker vraagt: **Excel, geen CSV**, tenzij expliciet anders.
- **Nooit `pkill -f`** in de cloud-sandbox (killt de eigen shell); stop een
  testserver met `kill $(lsof -ti tcp:3200)`.

## Structuur

```
repository.yaml                  HA add-on-store
hardlopen/config.yaml            versie, poort 3200, ingress, optie access_code
hardlopen/{Dockerfile,apparmor.txt,CHANGELOG.md,DOCS.md,icon.png,logo.png}
hardlopen/backend/src/
  server.js      createApp(): auth-routes, /api/sync, /sw.js met cache-hash, static
  auth.js        ingress-herkenning, HMAC-cookie (toegangscode zit in de handtekening)
  store.js       /data/hardlopen.json, merge "laatste updatedAt wint", tombstones,
                 validatie (validateBatch) gedeeld met pgStore
  pgStore.js     PostgreSQL: tabellen trainings/history (record jsonb + losse
                 kolommen voor SQL), app_meta (schema_version, session_secret)
  options.js     /data/options.json + sessiesleutel
  rateLimit.js   in-memory (login: 10 per 15 min)
  xlsx.js        minimale .xlsx-schrijver zonder dependency (zip via zlib)
  exportXlsx.js  route api/export.xlsx: geschiedenis, planning, weken
  ics.js         agenda-feed api/calendar/<token>.ics; token = HMAC van de
                 sessiesleutel (link vernieuwen = sessiesleutel vernieuwen)
  strava.js      Strava-OAuth (alleen lezen), routes api/strava/*, tokens
                 versleuteld via store.getMeta/setMeta, import naar `activities`
  notify.js      pushmeldingen: abonnementen, voorkeuren, planner (elke minuut)
  webpush.js     Web Push zonder dependency (RFC 8291 aes128gcm + VAPID ES256)
  graph.js       Microsoft Graph: planning -> gedeelde agenda, weekoverzicht
  graphSetup.js  automatisch inrichten (device code + Graph-beheer), als in Aquatech
  zonedTime.js   lokale tijd/dag/weekdag in APP_TIMEZONE
  workoutFile.js Apple `.workout`-bestand (WorkoutKit, ongedocumenteerde
                 protobuf) voor de Workout-app op de Watch; route
                 `api/watch/<id>.workout`
  admin/         admin-API: index.js (router, auth, limieten), tokens.js (env-terugval),
                 accessStore.js (tokens/wachtwoord/audit in meta), manage.js (api/access/*),
                 collections.js (register: velden + list/get/create/update/remove),
                 openapi.js (gegenereerd uit het register), audit.js (jsonl, rotatie 5 MB)
hardlopen/backend/scripts/import-naar-postgres.js   add-on-data (bestand of API) → Postgres
hardlopen/backend/test/          node --test (Node 22): workout, runner, server (auth + sync),
                                 pgStore (alleen met TEST_DATABASE_URL; leegt de tabellen!)
docker-compose.yml + .env.example   standalone: app + postgres:17-alpine
docs/standalone-apps01.md        deploy-handleiding apps01, migratie, back-ups
scripts/install-standalone.sh    one-shot installatie op Debian/Ubuntu-VM (Docker, clone, .env, compose, import, cron, update-timer)
scripts/auto-update.sh           systemd-timer: nieuwe commit op master → pg_dump, bouwen, health-check, rollback
scripts/tunnel-network.sh        hangt de app aan het netwerk van cloudflared (docker-compose.override.yml)
hardlopen/frontend/js/
  workout.js     gedeeld model (ook door de backend ge-require'd): soorten,
                 validatie, flatten, tijdnotatie, voorbeeldschema's (PRESETS)
                 en meerweekse schema's (PROGRAMS: c25k = 0 naar 5 km,
                 souplesse5k = 5 km sneller volgens Klaas Lok)
  stats.js       gedeeld (ook backend): loopdagboek (RPE, pijnplekken,
                 cleanLog), datumhulp, weekoverzicht, reeks
  zones.js       gedeeld: VDOT (Daniels/Gilbert), Souplesse-tempo's, zones, voorspelling,
                 hartslagzones (Karvonen)
  coach.js       gedeeld: belasting (sessie-RPE, ACWR), waarschuwingen en de
                 Souplesse-generator voor het schema op maat (generatePlan)
  progress.js    gedeeld (ook backend): records, tempo bij gelijke hartslag
                 (HR-reserve, alleen gelijkmatige loopjes), voorspelde 5 km
                 uit beste VDOT van 12 weken; voor scherm #/progress en export
  routeplan.js   routeplanner (0.13): OSM/Overpass-wegen, eigen graaf + Dijkstra, rondjes
                 met verlichting als criterium, bospaden-schakelaar, GPX en kaarttegels;
                 puur in de browser (cache 7 dagen in Cache API), scherm `#/route`
  weather.js     Open-Meteo-verwachting + kledingadvies; de browser haalt
                 het weer zelf op (server gaat niet naar buiten)
  storage.js     localStorage (`hl:`-prefix), dirty-vlag per record
  api.js         fetch-wrapper + sync()
  audio.js       Web Audio-piepjes (vooraf ingepland), stille keep-alive,
                 spraak, trillen
  runner.js      loop-engine op wandklok, pauze/skip/vorige, cue-planning
  access.js      Instellingen > API-toegang en Koppeling testen (#/settings/api|koppeling)
  app.js         router (#/...) en alle schermen
```

## Automatisch bijwerken (sinds 0.5.1)

- `checkForUpdate()` in `app.js` vergelijkt de shell-hash van
  `api/auth/status` met de versie bij het laden (bij terugkeer naar de app
  en elke 10 min) en herlaadt bij verschil, niet tijdens lopen/editor/
  dagboek. Nodig omdat een geïnstalleerde PWA dagen in het geheugen blijft.
- `sw.js` haalt shell-bestanden met `cache: 'no-cache'` (niet bij
  navigatie: daar mag geen RequestInit bij).

## Hoe het lopen werkt (niet zomaar veranderen)

- De positie in de training is **puur afgeleid van `Date.now()`**
  (`accumulatedMs` + `runningSince`), nooit van getelde interval-tikken. Zo
  klopt alles weer zodra de pagina na scherm-uit een tik krijgt. De toestand
  staat in `localStorage` (`hl:activeRun`), dus herladen = verder lopen.
- **Piepjes worden vooraf in de AudioContext-klok ingepland**
  (`Runner.cues()` → `Cues.schedule()`), omdat JS-timers met scherm uit
  stilvallen. Bij elke toestandswijziging én bij terugkeer naar de voorgrond
  wordt alles geannuleerd en opnieuw ingepland.
- Modus `background`: `navigator.audioSession.type = 'playback'` + stil
  WAV-bestand in een lus → audiosessie blijft actief met scherm uit (pauzeert
  op iOS andere muziek). Modus `mix`: `transient`, geen keep-alive, wake lock
  houdt het scherm aan.
- Spraak (`speechSynthesis`) kan niet vooraf ingepland worden; komt bij de
  eerstvolgende tik.
- Media Session-handlers → bediening via vergrendelscherm/oordopjes.
- **Nog niet op een echte iPhone getest** met scherm uit — dat is het eerste
  om te verifiëren bij klachten over gemiste signalen.

## Loopdagboek en weekoverzicht (sinds 0.3.0)

- Dagboekvelden staan in het history-record: `rpe` (1-10), `note`,
  `painArea` (waarde uit `Stats.PAIN_AREAS`, nooit hernoemen) en `painLevel`;
  `null` = niet ingevuld. Validatie in `Stats.cleanLog`, aangeroepen vanuit
  `cleanHistory` (geldt dus voor sync, admin-API en beide opslagen).
- "Gepland en gedaan" = een loopje met `trainingId` van die training op die
  lokale dag. Daarom bewaart `planTraining` geplande dagen 8 weken terug.
- Datums op de server altijd met tijdzone (`APP_TIMEZONE`, standaard
  Europe/Amsterdam): de container draait in UTC.

## Coach (sinds 0.4.0)

- Derde synccollectie **`profile`**: één record met vast id `athlete`
  (`validateBatch` dwingt dat af), velden in `PROFILE_INTS` + datums/naam in
  `store.js`. Postgres-migratie 3 (tabel `profile`). Nieuwe collectie = ook
  `api.js`, `storage.js`, snapshot/sync in beide stores en het admin-register.
- Stappen hebben optioneel `target` (sleutel uit `Workout.TARGETS`, nooit
  hernoemen); het tempo zelf volgt pas bij het lopen uit de VDOT van het
  profiel.
- Sinds 0.5.2 volgt de Coach de **Souplessemethode** (op verzoek van
  Daniël): `Zones.souplessePaces` (sp200/sp400/sp800 uit voorspelde 3/5/10
  km-tijden, ook in `trainingPaces`) en `generatePlan` bouwt 2-3 sessies per
  week uit 200/400 m-intervallen, wisselduurloop en 800-1000 m; geen
  Daniels-sessies meer. Herstel = dezelfde afstand als het interval, in tijd
  via `Workout.souplesseRecoverySeconds` (8:45 min/km incl. wandelen;
  bij 1000 m hooguit 800 m herstel, `souplesseRecoveryMeters`; test bewaakt dat); sessies blijven onder 1,5 uur.
- Schema op maat = gewone trainingen met `planId` en één `plannedDates`;
  ze staan niet bij "Mijn trainingen" maar wel in de planning. Verwijderen
  gaat per `planId`.

## Progressie (sinds 0.6.0)

- History-records hebben optioneel `distance` (m) en `avgHr`, handmatig
  (loopdagboek of `#/log/new`) of van het horloge. Bij een gematchte
  Strava-activiteit gaat de handmatige waarde voor (`Stats.combinedRuns`).
- Zonder streams is een record het snelste gemiddelde tempo over een loop
  van minstens die afstand (`exact` als de afstand binnen 2% ligt). Komt er
  een koppeling met per-seconde data, vervang dan alleen `Progress.records`
  door echte best efforts; schermen en export blijven gelijk.

## Strava (sinds 0.5.0)

- Collectie **`activities`** is `serverOnly`: alleen `strava.js` schrijft
  (`store.putServer`), de gewone sync neemt ze niet aan, de snapshot geeft
  ze wel mee. Id = `strava-<activiteit-id>`. Postgres-migratie 4.
- Tokens (access/refresh, schoenen, lastSync) staan als AES-256-GCM-blob in
  meta-sleutel `strava` (add-on: `/data/integrations.json`, Postgres:
  `app_meta` `meta:strava`); sleutel = HMAC van de sessiesleutel. Nooit in
  snapshot, export of admin-API.
- Client-id/-secret (sinds 0.9.4) in Instellingen → Strava: versleuteld in meta
  `strava-config` (`POST api/strava/config`, `…/config/remove`); het secret gaat
  nooit naar de browser. `STRAVA_CLIENT_ID/SECRET` gaan voor als terugval.
  Een andere app instellen of wissen kan pas na ontkoppelen.
- Ophalen: de browser roept `POST api/strava/sync` aan (hooguit eens
  per uur, of met de knop), sinds 0.9 ook via de webhook. Koppelen werkt alleen via de tunnel (redirect
  naar het publieke domein); `PUBLIC_URL` overschrijft de basis-URL.
- Matchen app-loopje ↔ Strava gebeurt in de browser/export
  (`Stats.combinedRuns`, ±20 min), niet in de opslag. Sinds 0.11 kan een
  los Strava-loopje in het analysescherm met de hand aan een training
  gekoppeld worden: dat maakt een history-record met `trainingId`,
  `completed: true` en `activityId` (vaste koppeling, gaat in
  `matchActivities` vóór de tijdmatch). Ontkoppelen = dat record verwijderen.
  Sinds 0.12 doet de server dat ook automatisch na elke Strava-sync
  (`backend/src/autoLink.js`, `afterSync` in `createStrava`): alleen
  Strava-loopjes van de laatste 3 dagen zonder match, keuze via
  `Stats.suggestLink` (dezelfde regel als het voorstel in het
  analysescherm), vast id `auto-<activiteit>` zodat de tombstone na
  ontkoppelen een nieuwe koppeling tegenhoudt.

## Meldingen, weekplanning en gedeelde agenda (sinds 0.7.0)

- **Web Push** eigen implementatie (`webpush.js`, geen `web-push`-package).
  VAPID-sleutels, abonnementen, voorkeuren en "al verstuurd" staan
  versleuteld in meta-sleutel `push` (niet in snapshot/admin-API). De
  planner (`notify.tick`, elke minuut vanuit `main()`) markeert vóór het
  versturen, zodat een fout bij de pushdienst geen spam geeft. 404/410 =
  abonnement weg. iOS: alleen als beginschermapp.
- Meldingen: trainingsdag (prefs.dayTime), zondag (prefs.weeklyTime) →
  `#/week`, belasting via `Coach.warnings` met `code` `load`/`planned`
  (hooguit eens per 7 dagen per code).
- **`plannedTimes`** in het trainingsrecord: `{ 'JJJJ-MM-DD': 'UU:MM' }`,
  alleen voor dagen in `plannedDates` (`cleanTimes` in workout.js). Niet in
  de admin-API (die behoudt onbekende velden bij update).
- **Microsoft Graph** (`graph.js`): app-only (client credentials),
  config uit `GRAPH_*` of versleuteld in meta `graph-config` (via
  Instellingen); mapping `trainingId|dag` → event-id in meta `graph`. Alleen
  eigen afspraken worden gewijzigd/verwijderd; venster -7 t/m +120 dagen.
  Sync na elke `POST api/sync` met trainingen/history (debounce 5 s) en elk
  kwartier. Daniëls gezamenlijke agenda = standaardagenda van het gedeelde
  M365-account (adres alleen in de instellingen, niet in de repo).
- Sinds 0.9.3 heeft elke afspraak een link `<appUrl>/#/run/<id>` (HTML-body,
  teksten ge-escaped). `appUrl` = `PUBLIC_URL`, anders geleerd uit een
  HTTPS-verzoek (`graph.learnUrl`: `x-forwarded-proto` + geldige host) en
  bewaard in meta `graph`; zonder bekende URL geen link.
- Inrichten gaat zoals in Aquatech (`hub/backend/src/platform/mail-graph-setup.js`):
  device code flow met de openbare client "Microsoft Graph Command Line
  Tools", daarna maakt `graphSetup.js` app "Hardlopen agenda" (tag
  `hardlopen-agenda`), service principal, appRoleAssignment
  Calendars.ReadWrite en een geheim van 24 maanden. Beheerderstoken alleen
  in het geheugen. Een app met dezelfde naam zonder tag wordt nooit aangeraakt.
- Scherm `#/week`: op zondag de komende week, anders de lopende; stelt
  volgende schematrainingen voor (`suggestionQueue`).

## Analyse per loopje (sinds 0.9.0)

- Gedeeld `frontend/js/analysis.js` (browser + backend): streams in compacte
  vorm `{t, d, hr, alt, cad}` (arrays per seconde), `bestEfforts`,
  `planSegments` (bron: horlogerondes als het aantal klopt → stepLog uit de
  app via de wandklok → het plan vanaf de start, met grenzen geschoven naar
  de echte tempowissel binnen 20 s), `analyse` (doel/oordeel, tempoverval,
  hartslagherstel, ontkoppeling).
- Streams staan **niet** in de snapshot: `store.getStream/putStream`
  (add-on: `/data/streams/<id>.json`, Postgres: migratie 5,
  `activity_streams`). Route `GET api/activities/<id>/detail` haalt zo nodig
  bij Strava op. `activities` heeft `laps`, `bestEfforts`, `detail`
  ('ok'/'none'/null) en `source` ('strava'/'health'); bij opnieuw syncen
  houdt `keepDetail` de details.
- `Runner` houdt `marks` bij (`[wandklok, verstreken-ms, loopt]` bij start,
  pauze, hervatten, skip/vorige); `finish` zet `stepLog` (stappen + marks)
  in het history-record (`cleanStepLog`). De positie komt nooit uit de marks.
- Strava-webhook: `GET/POST api/strava/webhook/<verifyToken>` zonder login
  (geheime callback-URL; `verifyToken` = HMAC van de sessiesleutel), alleen
  voor het eigen abonnement-id (meta `strava_webhook`) en de eigen atleet.
  Strava ondertekent meldingen niet: een melding plant alleen een sync in
  (20 s debounce); `delete` en `authorized:false` worden eerst bij Strava
  gecontroleerd (404 op de activiteit, geweigerd token) voor de tombstone of
  het vergeten van de koppeling.
- Apple Health: `frontend/js/health.js` leest `export.zip` in de browser
  (eigen zip-lezer + `DecompressionStream`, ZIP64); alleen samenvattingen
  naar `POST api/activities/import` (id `health-<start in s, base36>`,
  dubbel = start ±3 min). Een Strava-sync tombstonet Health-dubbels.
- Admin `GET /summary` (contract 1.6.0, `admin/summary.js`) voor
  REST-sensoren in Home Assistant.

## Apple Watch en planning (proef sinds 0.1.6)

- Een stap heeft naast `duration` een optionele `distance` (m). De app loopt
  altijd op tijd; de afstand is alleen voor de Watch-export
  (`Workout.toWatchPlan()` → `encodeWorkoutFile()`).
- Planning zit **in het trainingsrecord** (`plannedDates`, 'JJJJ-MM-DD'), niet
  in een eigen verzameling: zo werkt het zonder wijziging in zowel de
  JSON-opslag als een database-opslag die het hele record bewaart. Een
  ingeplande voorbeeld-/schematraining is een kopie met `fromPreset`.
- Het `.workout`-formaat is niet door Apple gedocumenteerd (indeling uit
  github.com/ayaanh03/workoutgen). Alleen buiten hardlopen met doel op
  tijd/afstand/open is gecontroleerd; breid niet uit zonder een echte export
  als referentie. Een gewijzigde training krijgt een nieuw UUID en komt dus
  als tweede workout op de Watch; de oude moet daar met de hand weg.
- De Watch plant niet op datum: het bestand zet de training alleen in de
  lijst. De datum bestaat alleen in Hardlooptool.

## Schema's (PROGRAMS)

- **Actief schema** (sinds 0.10.0): profielveld `activeProgram` = id uit
  `PROGRAMS`, `'custom'` (schema op maat) of `null` (alles tonen). Met een
  keuze tonen overzicht, `#/plan` en `#/week` alleen dat schema
  (`visiblePrograms`, `suggestionQueue`); de rest staat ingeklapt. Backend
  controleert alleen de vorm, zodat een verdwenen schema de sync niet breekt.

- Voortgang zit niet in een apart record: een loopje van een voorbeeld- of
  schematraining krijgt in de geschiedenis `trainingId = 'preset-<presetId>'`
  en `completed: true` bij afronden. Het schema telt die. **Hernoem daarom
  nooit een bestaande `presetId`** (bv. `c25k-w3-t1`), anders verdwijnt de
  voortgang van de gebruiker.
- Schematrainingen hebben naast `notes` (volledige uitleg, op het
  startscherm) een korte `summary` voor de lijst in de schemakaart.
- **souplesse5k** (`sp5k2-w<week>-t<n>`, tot 0.5.1 `sp5k-…`) volgt de Souplessemethode uit *Het
  duurloopmisverstand* (Klaas Lok): extensieve intervallen ~200/400/800 m
  snel maar ontspannen, herstel over dezelfde afstand (200 m snel, 200 m
  herstel; ~20 s wandelen aan begin en eind, daartussen dribbelen; sinds
  0.9.2, daarvoor even lang in tijd; bronnen in PR #19), wisselduurloop i.p.v. lange duurloop, max ~1,5 u.
  Sinds 0.5.1 **2 trainingen per week** (op verzoek van Daniël): t1 = korte
  intervallen (om de week 200/400 m), t2 = wisselduurloop/800 m om de week.
  Nieuwe indeling heeft eigen id's `sp5k2-w<week>-t<n>`; alle 24 oude
  `sp5k-w*-t*` staan met hun **oude inhoud** in `RETIRED_PRESETS` (vindbaar
  via `findPreset`, telt mee in de presetId-test). Een bestaande presetId
  mag nooit naar een andere training gaan wijzen.
  Het boek zelf was niet in te zien; de opbouw is gebaseerd op beschrijvingen
  van de methode (tempo's: 200 m ≈ 3 km-tempo, 400 m ≈ 5–10 km-tempo,
  800/1000 m ≈ 10 km-tempo of iets rustiger). Afstanden zijn omgezet naar
  tijd voor een loper van ~35 min op 5 km. Herstel na 200 m is bewust één
  stap: meer korte stappen geeft elke minuut een piep- en spraakconcert.

## Claude Code-automatisering (`.claude/`)

- **Hooks** (`.claude/settings.json`): na elke Edit/Write in
  `hardlopen/backend/{src,test}/` of `hardlopen/frontend/` draait
  `.claude/hooks/run-tests.js` de tests en geeft fouten terug.
  `.claude/hooks/guard-bash.js` blokkeert `pkill -f`/`--full` en elke force-push
  (ook `--force-with-lease` en `+<ref>`); een gewone push naar `master` mag.
- **`test/consistency.test.js`** bewaakt de drie shell-lijsten
  (index.html, `APP_SHELL_FILES`, `SHELL_FILES`) en dat geen `presetId` uit
  `test/known-preset-ids.json` verdwijnt. Nieuwe presetId → daar toevoegen.
- **Skills**: `/release` (alleen handmatig: bump, changelog, PR's naar
  master) en `nieuw-schema` (regels voor PRESETS/PROGRAMS).
- **Subagent** `security-reviewer`: bij wijzigingen in `backend/src/` en vóór
  een release.
- **MCP** (`.mcp.json`): Playwright, om de PWA in een browser te testen.

## Lokaal draaien en testen

```sh
cd hardlopen/backend && npm install
DATA_DIR=/tmp/hardlopen-test ACCESS_CODE=test PORT=3200 node src/server.js
npm test          # unit- en API-tests (ook in CI)
# Postgres-tests: docker run -d -e POSTGRES_PASSWORD=test -p 5432:5432 postgres:17-alpine
TEST_DATABASE_URL=postgres://postgres:test@127.0.0.1:5432/postgres npm test
```

In de cloud-sandbox moet `dockerd` eerst handmatig gestart worden
(`sudo dockerd &`). Voor een compose-test zonder `npm ci` in de build: bouw
`hardlopen:latest` met een Dockerfile zonder de `npm ci`-regel (lokale
`node_modules` gaan dan mee) en `docker compose up -d --no-build`.

Playwright/Chromium staat in de cloud-sandbox klaar
(`/opt/node22/lib/node_modules/playwright`, browsers in `/opt/pw-browsers`).

## Home Assistant

- Add-on-slug: **`246b612c_hardlopen`** (auto_update + watchdog aan);
  container-hostnaam `246b612c-hardlopen`. De repo-hash hangt af van de repository-URL; wordt
  de add-on-repo verwijderd en opnieuw toegevoegd, dan verandert de slug en
  moet de Cloudflared-verwijzing mee.
- **Cloudflared-add-on** (slug `9074a9fa_cloudflared`, lokale tunnel-modus):
  in `additional_hosts` staat
  `hardlopen.den-hollander.com → http://246b612c-hardlopen:3200`. Na
  wijzigen de Cloudflared-add-on herstarten; die maakt het DNS-record zelf aan.
- Logs: `ha_get_logs(source="supervisor", slug="246b612c_hardlopen")`.
- `access_code` heeft schema-type `password`, dus Supervisor checkt 'm tegen
  Have I Been Pwned (repair `issue_addon_pwned`). Oplossing is een nieuwe,
  willekeurige code — niet het schema-type naar `str` veranderen om de check
  te omzeilen. De repair verdwijnt pas bij de volgende periodieke
  Supervisor-check; tot die tijd blijft hij zichtbaar.

## Architecturen (amd64 + arm64)

- `config.yaml` → `arch: [aarch64, amd64]`. Er is geen voorgebouwde image:
  Supervisor bouwt de `Dockerfile` op de host zelf, voor de eigen CPU.
  `node:22-alpine` is multi-arch en er zijn **geen native npm-modules**
  (express en `pg`, puur JS; installeer nooit `pg-native`) — houd dat zo, of test een nieuwe native dependency
  expliciet op beide platforms.
- CI-job `docker` (in `ci.yml`) bouwt de image voor `linux/amd64` én
  `linux/arm64` (QEMU) en doet een smoketest op `/api/health`.
- In de cloud-sandbox: docker draait (x86_64), maar `npm ci` binnen een
  build komt niet door de agent-proxy en er is geen QEMU voor arm64. Test
  daar met `docker run -v $PWD:/app -w /app/backend node:22-alpine npm test`.
- **Verhuizing HA van Raspberry Pi naar Proxmox (Intel)**: herstel via een
  volledige HA-back-up houdt de add-on-repository, slug `246b612c_hardlopen`,
  `/data` (trainingen, geschiedenis, sessiesleutel) en opties intact; de
  add-on wordt bij het herstel opnieuw voor amd64 gebouwd. Controleer daarna
  dat de Cloudflared-route (`246b612c-hardlopen:3200`) nog klopt. Wordt de
  repo opnieuw toegevoegd in plaats van hersteld, dan verandert de slug —
  zie hierboven.

## Graphify (code-graph voor sessies)
Hulpmiddel in de sessie: Graphify (`graphifyy`, vaste versie in `.claude/hooks/graphify-start.sh`; opnieuw neerzetten of bijwerken met `bash scripts/graphify-install.sh`) bouwt bij sessiestart een kennisgraaf van de code (SessionStart-hook, geen model, geen sleutel; installatie van uv en graphifyy via PyPI, op vaste versie; de hook slaat CI over). Het zit niet in het product.
- `graphify def NAAM`, `graphify callers NAAM`, `graphify importers BESTAND`, `graphify outline BESTAND`, `graphify query "vraag"` geven file:line zonder brede greps. Leeg antwoord: val terug op `rg`.
- `graphify-out/` staat in `.gitignore` en wordt nooit gecommit. Na grote wijzigingen: `graphify update .`.
- Sturing: `.claude/hooks/graphify-guard.sh` geeft bij Grep/Read een hint met graph-treffers (blokkeert nooit). Docs: `graphify section "<kopje>"`. Geen `graphify claude install`.

## Extern zoeken en research: Firecrawl
- Gebruik standaard de Firecrawl-connector voor externe data en research: zoeken op het web, pagina's lezen, gestructureerde data (Alexandria), developer-docs, papers en wetgeving. Dus niet WebSearch, WebFetch of de `web-fetch`-agent.
- Zijn de Firecrawl-tools deferred, laad ze eerst met ToolSearch (zoekterm `firecrawl`). Geef subagents die extern zoeken dezelfde instructie mee.
- Alleen terugvallen op andere webtools als Firecrawl ontbreekt, faalt of niet geschikt is (pagina achter een login, lokale pagina). Meld dat in één regel.
- Zet nooit klantnamen, persoonsgegevens, interne hostnamen of secrets in zoekopdrachten of in `objective`.
