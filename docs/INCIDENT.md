# Incidentdraaiboek

Kort en uitvoerbaar. Claude voert nooit commando's uit op de server; alles hieronder doet Daniël, of het
staat in een servertaak.

## 1. Eerst

1. **Inperken**: bij vermoeden van misbruik de tunnel stoppen: `dc stop cloudflared` in de stackmap (`dc`: zie sectie 3).
2. **Vastleggen**: tijdstip, wat je ziet en wat je doet, in het logboek hieronder.
3. **Bewijs bewaren**: `dc logs --no-color > /root/incident-<datum>.log` en een export van
   `audit_log` (`psql ... -c "\copy audit_log to '/root/audit-<datum>.csv' csv header"`), vóór herstarts.

## 2. Scenario's

| Situatie | Actie |
|---|---|
| Account vermoedelijk overgenomen | `dc exec app php artisan auth:revoke-sessions <adres>`, wachtwoord wijzigen bij Meer > Jouw account, `audit_log` nalopen |
| Apparaat met "Ingelogd blijven" kwijt | op een ander toestel Meer > Jouw account > Overal elders uitloggen, of op de server `dc exec app php artisan auth:revoke-sessions <adres>`; bij twijfel ook wachtwoord wijzigen (ADR 0004) |
| Wachtwoord vergeten | `dc exec queue php artisan auth:reset-password <adres>` vraagt een nieuw wachtwoord en logt het account overal uit; `queue`, omdat die container mag controleren of het wachtwoord gelekt is |
| Account met een verkeerd adres | `dc exec app php artisan auth:delete-user <adres>`; de gedeelde trainingen blijven staan, een account met eigen trainingen van de Apple Watch wordt geweigerd |
| Geheim gelekt | zie `docs/beveiliging/SLEUTELBELEID.md` (kolom "Bij lek") |
| Update maakt de site kapot | servertaak 0002 rolt zelf terug als de start mislukt. Start de nieuwe versie wel maar werkt hij niet goed: `sudo /opt/hardlopen/<stack>/repo/ops/servertaken/0002-stack-bijwerken.sh <stack> --terug`. De timer slaat de kapotte versie daarna over en staat op mislukt tot er een nieuwere release is |
| Schijf vol | `docker system df`, `docker image prune -a --filter until=168h`, logs (`journalctl --vacuum-time=14d`) |
| Database kapot of verloren | herstel uit back-up (sectie 3) |
| Hersteltest of back-up faalt | `journalctl -u hardlopen-backup@<stack>` / `hardlopen-hersteltest@<stack>`; repository bereikbaar? `restic snapshots`. Na het oplossen de taak opnieuw starten (`systemctl start hardlopen-hersteltest@<stack>`) of `systemctl reset-failed …`, anders blijft de gezondheidscheck tot de volgende run `/fail` pingen |
| apps01 helemaal weg | nieuwe host, servertaak 0001 met dezelfde SHA, dan geheimen en database uit de back-up (sectie 3) |

## 3. Herstellen uit back-up

Vereist `/etc/hardlopen/backup.env` en het restic-wachtwoord (wachtwoordmanager).

```sh
set -a; . /etc/hardlopen/backup.env; set +a   # alleen in een root-shell, nooit in scripts
restic snapshots --tag <stack>                  # kies een snapshot-ID
restic restore <id> --target /root/herstel
cd /opt/hardlopen/<stack>
dc() { docker compose -f repo/ops/compose.yaml --env-file .env --env-file images.env "$@"; }
dc stop app queue scheduler web cloudflared
# app_key altijd uit de back-up: sessies en versleutelde velden zijn ermee versleuteld.
# De DB-wachtwoorden NIET: die horen bij het draaiende cluster (zie "Nieuwe host" hieronder).
install -m 0444 /root/herstel/opt/hardlopen/<stack>/.backup-staging/secrets/app_key secrets/app_key
dc exec -T db dropdb -U postgres --if-exists app_herstel
dc exec -T db createdb -U postgres -O app_migrate -T template0 app_herstel
dc exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d app_herstel <<'SQL'
REVOKE ALL ON DATABASE app_herstel FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE app_herstel TO app;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
ALTER SCHEMA public OWNER TO app_migrate;
GRANT USAGE ON SCHEMA public TO app;
ALTER DEFAULT PRIVILEGES FOR ROLE app_migrate IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app;
ALTER DEFAULT PRIVILEGES FOR ROLE app_migrate IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO app;
ALTER DEFAULT PRIVILEGES FOR ROLE app_migrate IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO app;
SQL
dc exec -T db pg_restore -U postgres -d app_herstel --no-owner --role=app_migrate --exit-on-error < /root/herstel/opt/hardlopen/<stack>/.backup-staging/app.dump
# controleren (bijv. aantallen in users, audit_log), dan omwisselen (verbindingen zijn gestopt):
dc exec -T db psql -U postgres -c "ALTER DATABASE app RENAME TO app_oud" -c "ALTER DATABASE app_herstel RENAME TO app"
ops/servertaken/0002-stack-bijwerken.sh <stack> --force
```

**Nieuwe host (apps01 helemaal weg).** De DB-wachtwoorden worden alleen gezet als het datavolume voor het eerst
wordt aangemaakt. Zet daarom de hele map `secrets/` uit de back-up terug **vóór** de eerste `up` van de stack:
0001 draaien, dan `cp -a /root/herstel/opt/hardlopen/<stack>/.backup-staging/secrets/. secrets/` (0001 overschrijft
bestaande geheimen niet), pas daarna 0002, en dan de stappen hierboven vanaf `dropdb`. Draait `db` al met nieuwe
wachtwoorden, zet dan alleen `app_key` terug (zoals hierboven).

Een **gelekt** geheim zet je nooit terug uit een back-up (daar staat dezelfde waarde in): roteren volgens
`docs/beveiliging/SLEUTELBELEID.md`.

Na herstel: `/up` controleren, inloggen, `app_oud` pas na een week verwijderen, logboek bijwerken.
Open op **beide telefoons** de app terwijl er internet is. Wat na de back-up is vastgelegd staat daar nog op, en de app stuurt
alles wat de server mist of ouder heeft vanzelf opnieuw. Wis tot die tijd geen app-gegevens op een telefoon.
Dezelfde rollen- en restorestappen test servertaak 0005 elke week.

## 4. Achteraf

- Oorzaak en verbetering in het logboek; zo nodig een issue of servertaak.
- Persoonsgegevens gelekt? Binnen 72 uur beoordelen of het een meldplichtig datalek is (AVG art. 33).

## Logboek

| Datum | Wat | Actie | Door |
|---|---|---|---|
