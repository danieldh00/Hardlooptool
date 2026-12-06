# Hardlopen — werkgeheugen

Home Assistant add-on: PWA om hardlooptrainingen te maken en te lopen met
automatische timers (piepjes, spraak, trillen), zodat er onderweg niet met
een stopwatch geklikt hoeft te worden. Repo `danieldh00/Hardlooptool`.
Live op **https://hardlopen.den-hollander.com** (Cloudflare-tunnel) en via
het **Hardlopen**-paneel in HA (ingress).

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
  (`backend/src/auth.js`). De header alleen is door iedereen te vervalsen;
  verkeer via de tunnel komt van het IP van de Cloudflared-add-on.
- **`webui` + gepubliceerde poort 3200 blijven staan** naast ingress: de
  tunnel en de geïnstalleerde PWA gaan via de poort.
- **Nieuw bestand in `frontend/js/`** → toevoegen aan drie lijsten die gelijk
  moeten blijven: `<script>`-tags in `index.html`, `APP_SHELL_FILES` in
  `backend/src/server.js` en `SHELL_FILES` in `frontend/sw.js`. Een test in
  `server.test.js` controleert dat elk bestand uit `sw.js` bestaat.
- UI-teksten, commentaar, changelog en docs in het **Nederlands**.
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
  store.js       /data/hardlopen.json, merge "laatste updatedAt wint", tombstones
  options.js     /data/options.json + sessiesleutel
  rateLimit.js   in-memory (login: 10 per 15 min)
  workoutFile.js Apple `.workout`-bestand (WorkoutKit, ongedocumenteerde
                 protobuf) voor de Workout-app op de Watch; route
                 `api/watch/<id>.workout`
hardlopen/backend/test/          node --test (Node 22): workout, runner, server (auth + sync)
hardlopen/frontend/js/
  workout.js     gedeeld model (ook door de backend ge-require'd): soorten,
                 validatie, flatten, tijdnotatie, voorbeeldschema's (PRESETS)
                 en meerweekse schema's (PROGRAMS: c25k = 0 naar 5 km,
                 souplesse5k = 5 km sneller volgens Klaas Lok)
  storage.js     localStorage (`hl:`-prefix), dirty-vlag per record
  api.js         fetch-wrapper + sync()
  audio.js       Web Audio-piepjes (vooraf ingepland), stille keep-alive,
                 spraak, trillen
  runner.js      loop-engine op wandklok, pauze/skip/vorige, cue-planning
  app.js         router (#/...) en alle schermen
```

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

- Voortgang zit niet in een apart record: een loopje van een voorbeeld- of
  schematraining krijgt in de geschiedenis `trainingId = 'preset-<presetId>'`
  en `completed: true` bij afronden. Het schema telt die. **Hernoem daarom
  nooit een bestaande `presetId`** (bv. `c25k-w3-t1`), anders verdwijnt de
  voortgang van de gebruiker.
- Schematrainingen hebben naast `notes` (volledige uitleg, op het
  startscherm) een korte `summary` voor de lijst in de schemakaart.
- **souplesse5k** (`sp5k-w<week>-t<n>`) volgt de Souplessemethode uit *Het
  duurloopmisverstand* (Klaas Lok): extensieve intervallen ~200/400/800 m
  snel maar ontspannen, herstel even lang als het interval (eerst ~20 s
  wandelen, dan dribbelen), wisselduurloop i.p.v. lange duurloop, max ~1,5 u.
  Het boek zelf was niet in te zien; de opbouw is gebaseerd op beschrijvingen
  van de methode (tempo's: 200 m ≈ 3 km-tempo, 400 m ≈ 5–10 km-tempo,
  800/1000 m ≈ 10 km-tempo of iets rustiger). Afstanden zijn omgezet naar
  tijd voor een loper van ~35 min op 5 km. Herstel van 1 min is bewust één
  stap: meer korte stappen geeft elke minuut een piep- en spraakconcert.

## Lokaal draaien en testen

```sh
cd hardlopen/backend && npm install
DATA_DIR=/tmp/hardlopen-test ACCESS_CODE=test PORT=3200 node src/server.js
npm test          # unit- en API-tests (ook in CI)
```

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
  (alleen express) — houd dat zo, of test een nieuwe native dependency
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
