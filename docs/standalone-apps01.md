# Standalone draaien op apps01 (Proxmox VE)

Hardlopen draait hier los van Home Assistant: de app in één container, de
data in **PostgreSQL in een aparte container**. De HA-add-on blijft werken
zoals hij was (JSON-opslag in `/data`), zodat je kunt terugvallen tot de
overstap bevestigd is.

## Keuze: Docker Compose

| | Docker Compose (gekozen) | LXC + systemd + Node |
|---|---|---|
| Zelfde image als de add-on | ja, `hardlopen/Dockerfile` | nee, eigen Node-installatie |
| Postgres los van de app | eigen container + volume | apart installeren/beheren |
| In CI getest | ja (job `compose`) | nee |
| Updaten | `git pull && docker compose up -d --build` | `git pull`, `npm ci`, restart |
| Past bij je andere projecten | ja | nee |

apps01 als VM met Docker is het eenvoudigst. Is apps01 een LXC, zet dan in
Proxmox bij de container **Options → Features → nesting** (en voor een
unprivileged LXC ook **keyctl**) aan; anders start Docker niet goed.

## Wat er verandert t.o.v. de add-on

| | Add-on | Standalone |
|---|---|---|
| Opslag | `/data/hardlopen.json` | PostgreSQL (`DATABASE_URL`) |
| Inloggen | HA-zijpaneel zonder code, anders code | altijd de toegangscode |
| Configuratie | add-on-opties | `.env` (zie `.env.example`) |
| Sessiesleutel | `/data/session-secret` | tabel `app_meta` in Postgres |
| HA-zijpaneel | ja | nee (open de URL of zet een link op een dashboard) |

Ingress-vertrouwen staat alleen aan met `HA_INGRESS=true`; dat zet alleen
`hardlopen/config.yaml`. Standalone start de app niet zonder `ACCESS_CODE`.

Omgevingsvariabelen van de app:

| Variabele | Betekenis |
|---|---|
| `ACCESS_CODE` / `ACCESS_CODE_FILE` | toegangscode (of pad naar een Docker secret) |
| `DATABASE_URL` | `postgres://user:wachtwoord@host:5432/db`; zonder: JSON in `DATA_DIR` |
| `SESSION_SECRET` | optioneel; anders aangemaakt en bewaard in de database |
| `PORT` | standaard 3200 |

## 1. Installeren

### Met het installatiescript (aanbevolen)

Op apps01 (Debian/Ubuntu-VM), als gebruiker met sudo:

```sh
curl -fsSL https://raw.githubusercontent.com/danieldh00/Hardlooptool/master/scripts/install-standalone.sh | sudo bash
```

[`scripts/install-standalone.sh`](../scripts/install-standalone.sh) installeert
Docker (officiële apt-repo) als dat ontbreekt, haalt de repo op naar
`/opt/hardlopen`, maakt `.env` aan met een willekeurig databasewachtwoord,
vraagt de toegangscode (Enter = genereren), bouwt en start de containers,
biedt de data-import uit de add-on aan (stap 2A), zet een dagelijkse
`pg_dump` in cron en zet [automatisch bijwerken](#automatisch-bijwerken) aan.
Draait er op dezelfde host een cloudflared-container, dan wordt de app ook aan
diens Docker-netwerk gehangen (zie [Tunnel](#3-tunnel-omzetten)). Opnieuw
draaien mag altijd; een bestaande `.env` blijft staan. Zonder vragen, bv.:

```sh
curl -fsSL https://raw.githubusercontent.com/danieldh00/Hardlooptool/master/scripts/install-standalone.sh \
  | sudo NONINTERACTIVE=1 BRON_URL=http://<ha-ip>:3200 BRON_CODE='<code add-on>' bash
```

Alle opties staan bovenin het script (`BRANCH`, `INSTALL_DIR`, `ACCESS_CODE`,
`APP_PORT`, `APP_BIND`, `BRON_URL`, `BRON_CODE`, `BACKUP_DIR`, `AUTO_UPDATE`,
`UPDATE_INTERVAL`, `NOTIFY_URL`, `TUNNEL_NETWORK`).

### Met de hand

```sh
# op apps01
sudo mkdir -p /opt/hardlopen && sudo chown "$USER" /opt/hardlopen
git clone -b master https://github.com/danieldh00/Hardlooptool.git /opt/hardlopen
cd /opt/hardlopen
cp .env.example .env
sed -i "s|^ACCESS_CODE=.*|ACCESS_CODE=$(openssl rand -base64 18)|; s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(openssl rand -hex 24)|" .env
chmod 600 .env
docker compose up -d --build --wait
curl -s http://127.0.0.1:3200/api/health   # {"ok":true,...,"storage":"postgres"}
```

Wil je dezelfde toegangscode als nu (dan blijven telefoons ingelogd, zie stap
2B), zet dan de huidige `access_code` uit de add-on in `ACCESS_CODE`.

Draai je al een Postgres-container voor andere projecten en wil je die
delen: laat de `db`-service weg, maak daar een eigen database + gebruiker
`hardlopen` aan en zet `DATABASE_URL` direct in de compose-file. Het schema
wordt bij de eerste start automatisch aangemaakt.

## 2. Data overzetten uit de add-on

Het importscript zit in de image en is veilig om vaker te draaien: dezelfde
regel als de app ("laatste wijziging wint"). Gebruik `--droog` om eerst
alleen te tellen.

### A. Via de API van de add-on (aanbevolen)

Geen back-up nodig; de add-on is via de LAN-poort 3200 van Home Assistant
bereikbaar. Toestellen loggen na de overstap één keer opnieuw in.

```sh
cd /opt/hardlopen
read -rs BRON_CODE   # huidige access_code van de add-on
docker compose run --rm -e BRON_CODE="$BRON_CODE" app \
  node scripts/import-naar-postgres.js --url http://<ha-ip>:3200
```

### B. Vanuit het databestand (houdt toestellen ingelogd)

1. Maak in HA een gedeeltelijke, **onversleutelde** back-up van alleen de
   add-on: Ontwikkelaarshulpmiddelen → Acties →
   `hassio.backup_partial` met `addons: [246b612c_hardlopen]` en zonder
   wachtwoord. Download hem via Instellingen → Systeem → Back-ups.
2. Uitpakken en importeren (`--user root`, want `session-secret` is 0600):

```sh
mkdir /tmp/hl && tar -xf <back-up>.tar -C /tmp/hl
tar -xzf /tmp/hl/246b612c_hardlopen.tar.gz -C /tmp/hl
ls /tmp/hl/data          # hardlopen.json  session-secret  options.json
cd /opt/hardlopen
docker compose run --rm --user root -v /tmp/hl/data:/import:ro app \
  node scripts/import-naar-postgres.js --bestand /import/hardlopen.json \
  --sessiesleutel /import/session-secret
rm -rf /tmp/hl
```

Met dezelfde `ACCESS_CODE` als de add-on blijven bestaande cookies dan geldig.

Vangnet: de PWA bewaart alles ook lokaal en stuurt wijzigingen die de server
nog niet heeft bij de volgende sync mee, dus ook een loopje dat tijdens de
overstap op de telefoon stond gaat niet verloren.

## 3. Tunnel omzetten

Zelfde hostnaam houden (`hardlopen.den-hollander.com`), dan hoeft de
geïnstalleerde PWA niet opnieuw op het beginscherm.

- **Cloudflared-add-on in HA blijft de tunnel**: in `additional_hosts` de
  service wijzigen naar `http://<apps01-ip>:3200` en de add-on herstarten.
- **cloudflared-container op apps01** (zoals nu, tunnel "apps01"): ingress-regel
  `hardlopen.den-hollander.com → http://hardlopen-app-1:3200` en de route uit
  de HA-add-on halen. Het installatie- en updatescript vinden de
  cloudflared-container zelf en hangen de app aan diens netwerk via
  `docker-compose.override.yml` (gemaakt door
  [`scripts/tunnel-network.sh`](../scripts/tunnel-network.sh), staat in
  `.gitignore`). Dat overleeft het herbouwen van beide stacks; een handmatige
  `docker network connect` is niet meer nodig (mag blijven staan). Ander
  netwerk forceren: `TUNNEL_NETWORK=<naam>` in
  `/etc/default/hardlopen-update`; `TUNNEL_NETWORK=uit` = niet koppelen.
  Containernaam (`hardlopen-app-1`) en eigen netwerk (`hardlopen_default`)
  liggen vast via `name: hardlopen` in `docker-compose.yml`; de app is op het
  tunnelnetwerk ook bereikbaar als `hardlopen`.
- **cloudflared op de host zelf**: route naar `http://127.0.0.1:3200` en
  `APP_BIND=127.0.0.1` in `.env`.

## 4. Afronden

1. Op de telefoon: openen, zo nodig inloggen, controleren dat trainingen en
   geschiedenis er staan (Instellingen toont "Verbonden met de server").
2. Draai de import (2A) nog één keer om wijzigingen van tijdens de overstap
   mee te nemen.
3. Add-on **stoppen** en autostart uit. Nog niet verwijderen: verwijderen
   wist `/data`. Na een week zonder problemen kan hij weg.

## Automatisch bijwerken

> Staat stil sinds de overstap naar de nieuwe stack (2026-12-11): `scripts/auto-update.sh` stopt meteen, zodat een wijziging in
> `hardlopen/` de uitgezette oude app niet opnieuw start. Alleen met `FORCE=1` werkt het script nog zoals hieronder.

De systemd-timer `hardlopen-update.timer` draait elk kwartier
[`scripts/auto-update.sh`](../scripts/auto-update.sh). Een release (merge
naar `master`) staat dus binnen ongeveer een kwartier op apps01, zonder
handwerk. Per run:

1. `git fetch` van `master`. Niets nieuw: alleen de tunnelkoppeling
   controleren (cloudflared verhuisd → app opnieuw koppelen) en klaar.
2. Alleen docs/scripts gewijzigd: uitchecken, app niet herstarten.
3. Anders: `pg_dump` naar `/var/backups/hardlopen/voor-update-*.dump`
   (laatste 10 blijven staan; mislukt de dump, dan geen update), huidige image
   bewaren als `hardlopen:vorige`, nieuwe image bouwen met verse basisimage
   (`--pull`) en starten.
4. Controle: container healthy (`--wait`), draait echt op de nieuwe image en
   `/api/health` geeft `ok: true` (database bereikbaar).
5. Mislukt: terug naar de vorige commit en `hardlopen:vorige`. Heeft de nieuwe
   versie de database al gemigreerd (`schema_version` gewijzigd), dan wordt
   eerst de dump van stap 3 teruggezet. Die commit wordt daarna overgeslagen
   tot er een nieuwere op `master` staat, dus geen herstart-lus.

Een update herstart de app een paar seconden. Een lopende training loopt
gewoon door: de telefoon houdt de toestand lokaal bij en synct daarna.

Instellingen in `/etc/default/hardlopen-update` (aangemaakt door het
installatiescript): `BRANCH`, `BACKUP_DIR`, `KEEP_BACKUPS`, `NOTIFY_URL`,
`NOTIFY_SUCCESS`, `TUNNEL_NETWORK`. Met `NOTIFY_URL` krijg je een melding bij
elke update en vooral als er iets misgaat, bv. een geheim
[ntfy](https://ntfy.sh)-topic (`https://ntfy.sh/<lang-willekeurig-woord>`)
of een Home Assistant-webhook (`http://<ha>:8123/api/webhook/<id>`).
`NOTIFY_SUCCESS=0` = alleen bij fouten.

```sh
systemctl list-timers hardlopen-update.timer   # wanneer de volgende controle is
journalctl -u hardlopen-update -n 50           # wat er gebeurde
cat /var/lib/hardlopen-update/status           # laatste resultaat
sudo /opt/hardlopen/scripts/auto-update.sh     # nu meteen controleren
sudo FORCE=1 /opt/hardlopen/scripts/auto-update.sh  # eerder mislukte commit opnieuw proberen
sudo systemctl disable --now hardlopen-update.timer  # automatisch bijwerken uit
```

Elk kwartier is in te stellen met `UPDATE_INTERVAL` bij het installatiescript
(systemd `OnCalendar`, bv. `UPDATE_INTERVAL='*-*-* 04:00'` voor alleen 's
nachts) of met `systemctl edit hardlopen-update.timer`.

**Activeren op een bestaande installatie** (eenmalig, zodra deze wijziging op
`master` staat): het installatiescript opnieuw draaien. Het houdt `.env` en de
data, haalt `master` op, koppelt het tunnelnetwerk en zet de timer aan:

```sh
curl -fsSL https://raw.githubusercontent.com/danieldh00/Hardlooptool/master/scripts/install-standalone.sh \
  | sudo NONINTERACTIVE=1 bash
```

Optioneel met melding: `sudo NONINTERACTIVE=1 NOTIFY_URL=https://ntfy.sh/<topic> bash`.

## Beheer

```sh
cd /opt/hardlopen
docker compose logs -f app                         # logs
docker compose exec db psql -U hardlopen           # SQL, bv. loopjes per week:
#   SELECT date_trunc('week', started_at) wk, count(*), sum(elapsed_s)/60 min
#   FROM history WHERE NOT deleted GROUP BY 1 ORDER BY 1;
```

Back-up (naast de PVE-back-up van apps01); het installatiescript zet dit al
in `/etc/cron.d/hardlopen-backup`, met de hand bv.:

```sh
0 3 * * * cd /opt/hardlopen && docker compose exec -T db pg_dump -U hardlopen -Fc hardlopen > /var/backups/hardlopen-$(date +\%a).dump
```

Terugzetten: `docker compose exec -T db pg_restore -U hardlopen -d hardlopen --clean < bestand.dump`.

Teruggaan naar de add-on: add-on starten en de tunnelroute terugzetten.
Trainingen en loopjes die sinds de overstap alleen in Postgres staan, komen
niet vanzelf terug op de add-on; die zijn dan met de hand over te nemen.

## Admin-API (dashboard)

Geen serverstap nodig: tokens maak, roteer en trek je in via de app,
**Instellingen → Koppelingen / API-toegang** (zie `hardlopen/DOCS.md`,
sectie "Admin-API"). `ADMIN_TOKEN_READ`/`ADMIN_TOKEN_WRITE` in `.env` werken
nog als terugval maar mogen leeg blijven. Cloudflare Access op
`/api/admin/*`: `docs/cloudflare-access-admin-api.md`.
