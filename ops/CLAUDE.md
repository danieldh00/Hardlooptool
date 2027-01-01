# ops/CLAUDE.md

Docker-inrichting en serverwerk voor apps01. Besluit: `docs/adr/0007-docker-deploy.md`.
Werkinstructie voor Daniël: `ops/README.md`.

## Regels

- **Geen hostnamen, IP-adressen, tokens of geheimen** in deze map: de repo is publiek. Alles wat per
  server verschilt staat in `<stackmap>/.env` en `<stackmap>/secrets/` op de server.
- Claude voert nooit losse commando's uit op de server. Serverwerk = een servertaak in `servertaken/` plus een taak in
  `servertaken.sh` (skill `/servertaak`), gestart via de poort of door Daniël, vanaf een vaste commit-SHA (ADR 0035).
- Base images en actions vastgezet op digest/SHA. Bijwerken in een eigen PR.
- Containers draaien als non-root, `read_only`, `cap_drop: [ALL]`, `no-new-privileges`. Uitzondering: `db`
  (entrypoint start als root, houdt alleen CHOWN/DAC_OVERRIDE/FOWNER/SETGID/SETUID, niet read_only). Er worden geen
  poorten op de host gepubliceerd; de enige ingang is de Cloudflare Tunnel. Enige uitzondering: bij
  `TUNNEL_MODE=loopback` (cloudflared met host-netwerk) publiceert web op `127.0.0.1` (`compose.loopback.yaml`).
- De app gebruikt databaserol `app` (alleen DML). Alleen de service `migrate` gebruikt `app_migrate`
  (DDL). De superuser is alleen voor init en servertaken.
- Migraties zijn achterwaarts compatibel met de vorige image (expand/contract), zodat terugrollen van
  images altijd kan.
- Wijzig je compose of Dockerfiles, draai dan `ops/smoke-test.sh` (CI-job `images` doet dat ook).
