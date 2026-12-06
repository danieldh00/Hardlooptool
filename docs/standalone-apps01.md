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
`pg_dump` in cron en maakt de twee admin-API-tokens voor het dashboard aan
(`ADMIN_TOKEN_READ`/`ADMIN_TOKEN_WRITE`, ook in een bestaande `.env` als ze
ontbreken). Aan het eind toont het de basis-URL (`…/api/admin/v1`) en de
tokens; `ADMIN_API=uit` slaat dit over.

Vanaf de Proxmox-host kan het ook in één keer via SSH (`-t` voor de vragen
en het sudo-wachtwoord):

```sh
ssh -t <gebruiker>@apps01 "curl -fsSL https://raw.githubusercontent.com/danieldh00/Hardlooptool/master/scripts/install-standalone.sh | sudo bash"
```

`qm guest exec` is hiervoor minder geschikt: geen terminal voor de vragen en
een time-out die korter is dan de eerste build. Opnieuw draaien = bijwerken; een bestaande `.env` blijft
staan. Zonder vragen, bv.:

```sh
curl -fsSL https://raw.githubusercontent.com/danieldh00/Hardlooptool/master/scripts/install-standalone.sh \
  | sudo NONINTERACTIVE=1 BRON_URL=http://<ha-ip>:3200 BRON_CODE='<code add-on>' bash
```

Alle opties staan bovenin het script (`BRANCH`, `INSTALL_DIR`, `ACCESS_CODE`,
`APP_PORT`, `APP_BIND`, `BRON_URL`, `BRON_CODE`, `BACKUP_DIR`).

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
- **cloudflared op apps01** (als je andere projecten daar al een tunnel
  hebben): ingress-regel `hardlopen.den-hollander.com → http://<host>:3200`
  (of `http://app:3200` als cloudflared op hetzelfde Docker-netwerk zit) en
  de route uit de HA-add-on halen. Draait cloudflared op de host zelf, zet
  dan `APP_BIND=127.0.0.1` in `.env`.

## 4. Afronden

1. Op de telefoon: openen, zo nodig inloggen, controleren dat trainingen en
   geschiedenis er staan (Instellingen toont "Verbonden met de server").
2. Draai de import (2A) nog één keer om wijzigingen van tijdens de overstap
   mee te nemen.
3. Add-on **stoppen** en autostart uit. Nog niet verwijderen: verwijderen
   wist `/data`. Na een week zonder problemen kan hij weg.

## Beheer

```sh
cd /opt/hardlopen
git pull && docker compose up -d --build --wait     # update (branch master)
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
