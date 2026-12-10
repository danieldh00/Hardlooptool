# Ops: draaien op apps01

Twee stacks op dezelfde host, elk met een eigen database, geheimen en Cloudflare Tunnel:

| Stack | Volgt | Image-tag | Bijwerken |
|---|---|---|---|
| `hardlopen-test` | `master` | `:master` | automatisch, timer elke 15 min |
| `hardlopen-prod` | releases | `:stable` | automatisch, timer elke 15 min (verandert alleen bij een release) |

```
Cloudflare Access ─ Tunnel ─ cloudflared ─ web (Caddy :8080) ─ app (PHP-FPM :9000) ─ db (PostgreSQL)
                                                               queue, scheduler ──┘
```

Netwerken: `data` (db + Laravel-services), `web` (Caddy + app), `tunnel` (cloudflared + Caddy) zijn
intern; alleen `egress` (cloudflared, queue, scheduler) heeft internet, voor de tunnel en mail
(uitgaande calls lopen via queue-jobs, niet vanuit `app`).

## Mappen op de server

```
/opt/hardlopen/<stack>/
├─ repo/          checkout van deze repo op een vaste commit (compose, servertaken)
├─ .env           stack-instellingen (0600), sjabloon: ops/stack.env.example
├─ images.env     vastgezette image-digests (schrijft servertaak 0002)
├─ images.prev.env vorige digests, voor terugrollen
└─ secrets/       0700; bestanden 0444: app_key, db_*_password, tunnel_token, graph_client_secret en github_token (beide mogen leeg); map external_sources/ (0755, per bron een submap)
```

## Eerste installatie: in één keer vanaf de Proxmox-host (aanbevolen)

Servertaak 0008 draait op de PVE-host en richt de VM `apps01` volledig in via de QEMU guest agent:
Docker, stack `hardlopen-test`, geheimen, hostnaam, koppeling aan je bestaande cloudflared-container,
eerste start, update-timer en controle van `/up`. `<sha>` is de commit op `master` (staat in de PR).

- [ ] In de VM: `qemu-guest-agent` geïnstalleerd en "QEMU Guest Agent" aan in de VM-opties
      (of gebruik `--ssh root@<adres>`).
- [ ] Cloudflare Access: applicatie op de hostname, alleen Daniël, met verplichte 2FA bij de IdP.
- [ ] GHCR-packages `hardlooptool-app` en `hardlooptool-web` publiek (zie `docs/GITHUB-INSTELLINGEN.md`).
- [ ] Op de PVE-host als root:
      ```sh
      curl -fsSLO https://raw.githubusercontent.com/danieldh00/Hardlooptool/<sha>/ops/servertaken/0008-vanaf-pve-inrichten.sh
      less 0008-vanaf-pve-inrichten.sh
      bash 0008-vanaf-pve-inrichten.sh <sha>
      ```
      Opties: `--vm <naam|vmid>` (standaard `apps01`), `--cloudflared <container>` (standaard automatisch),
      `--own-tunnel` (eigen tunnel per stack, vraagt het token), `--loopback` (bestaande cloudflared met
      `network_mode: host`; het script vraagt hier zelf om), `--prod` (pas na P0.6 en een release).
- [ ] In je bestaande tunnel: public hostname → de route die het script aan het eind toont:
      `http://hardlopen-test-web:8080`, of `http://localhost:18080` met `--loopback`
      (web luistert dan alleen op 127.0.0.1, `TUNNEL_MODE=loopback`; vereist Docker Engine 28+).
- [ ] Controle: `https://<hostnaam>/up` geeft 200 achter Access.

Nogmaals draaien met een nieuwere SHA is veilig (idempotent). Via de agent zie je de uitvoer pas aan het
eind; live meekijken kan in de VM met `tail -f /var/log/hardlopen-inrichten.log`.

## Eerste installatie met de hand (per stack)

Afvinklijst; voer uit in deze volgorde. `<sha>` is de commit op `master` die je wilt draaien.
Gebruik je je bestaande cloudflared-container, zet dan in `.env` `TUNNEL_MODE=shared` en
`SHARED_CLOUDFLARED_CONTAINER=<naam>` en sla de tunnel- en tokenstappen over.
Wissel je later van modus (`TUNNEL_MODE` in `.env`), draai dan `0002-stack-bijwerken.sh <stack> --force`.
0002 ruimt een oude eigen cloudflared zelf op en koppelt een gedeelde los; de volgende timerrun doet dat ook.

- [ ] Cloudflare Zero Trust: maak een tunnel (remote-managed) per stack en kopieer het token.
      Public hostname van de tunnel → service `http://web:8080`.
- [ ] Cloudflare Access: applicatie op die hostname, alleen Daniël, met verplichte 2FA bij de IdP.
- [ ] GHCR-packages `hardlooptool-app` en `hardlooptool-web` publiek (zie `docs/GITHUB-INSTELLINGEN.md`),
      of `docker login ghcr.io` op de server met een token met alleen `read:packages`.
- [ ] `sudo git clone https://github.com/danieldh00/Hardlooptool.git /tmp/bp && sudo git -C /tmp/bp checkout <sha> && sudo /tmp/bp/ops/servertaken/0001-stack-aanmaken.sh hardlopen-test <sha>`
- [ ] Vul in `/opt/hardlopen/hardlopen-test/.env`: `APP_URL`, `APP_DOMAIN`, en uit de Access-applicatie
      `CF_ACCESS_TEAM_DOMAIN` (`<team>.cloudflareaccess.com`) en `CF_ACCESS_AUD` (Application Audience Tag), ADR 0013.
- [ ] Tunneltoken als geheim (plak het token, Enter, Ctrl-D):
      `sudo sh -c 'umask 077; cat > /opt/hardlopen/hardlopen-test/secrets/tunnel_token && chmod 0444 /opt/hardlopen/hardlopen-test/secrets/tunnel_token'`
- [ ] `sudo /opt/hardlopen/hardlopen-test/repo/ops/servertaken/0002-stack-bijwerken.sh hardlopen-test`
- [ ] Timer: `sudo cp /opt/hardlopen/hardlopen-test/repo/ops/systemd/hardlopen-update@.* /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now hardlopen-update@hardlopen-test.timer`
- [ ] Controle: `https://<hostnaam>/up` geeft 200 achter Access; `systemctl list-timers 'hardlopen-update@*'`.
- [ ] Account aanmaken (eenmalig; vraagt het wachtwoord twee keer, min. 12 tekens, gecontroleerd tegen HIBP):
      `sudo docker compose -p hardlopen-test exec queue php artisan auth:create-owner <jouw adres> --name=Daniël`.
      Log daarna in via `https://<hostnaam>/inloggen` en stel direct 2FA in (verplicht).
- [ ] Back-ups en bewaking: zie hieronder (eenmalig per host, daarna timers per stack).

Productie: dezelfde stappen met `hardlopen-prod`, pas na de eerste release (tag `vX.Y.Z` → image `:stable`).

## Mail via Microsoft Graph

Besluit: ADR 0012. Zolang `MAIL_MAILER=log` staat, gaat mail naar de containerlog en is `secrets/graph_client_secret`
een lege plaatshouder. Afvinklijst om mail aan te zetten (eenmalig per tenant, daarna per stack):

- [ ] Kies een afzenderpostvak (bij voorkeur een gedeeld postvak zonder licentie, bijv. `hardlopen@<jouw domein>`).
- [ ] Entra ID → App-registraties → Nieuw: naam "Hardlopen mail", één tenant, geen redirect-URI.
      Noteer tenant-ID en client-ID. **Geef géén Graph-API-machtiging `Mail.Send` in Entra**: die geldt voor alle postvakken.
- [ ] Certificaten en geheimen → nieuw clientgeheim (max. 24 maanden; zet een herinnering in je agenda om te roteren).
- [ ] Exchange Online PowerShell (RBAC for Applications, vervangt Application Access Policies), beperkt tot het ene postvak:
      ```powershell
      New-ServicePrincipal -AppId <client-id> -ObjectId <object-id van de enterprise-app> -DisplayName "Hardlopen mail"
      New-ManagementScope -Name "Hardlopen mail" -RecipientRestrictionFilter "PrimarySmtpAddress -eq 'hardlopen@<jouw domein>'"
      New-ManagementRoleAssignment -App <client-id> -Role "Application Mail.Send" -CustomResourceScope "Hardlopen mail"
      Test-ServicePrincipalAuthorization -Identity <client-id> -Resource hardlopen@<jouw domein>
      ```
- [ ] Per stack in `.env`: `MAIL_MAILER=graph`, `MAIL_FROM_ADDRESS=<afzenderpostvak>`, `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID`.
- [ ] Clientgeheim (plakken, Enter, Ctrl-D):
      `sudo sh -c 'umask 077; cat > /opt/hardlopen/<stack>/secrets/graph_client_secret && chmod 0444 /opt/hardlopen/<stack>/secrets/graph_client_secret'`
- [ ] `sudo /opt/hardlopen/<stack>/repo/ops/servertaken/0002-stack-bijwerken.sh <stack> --force` (past de `.env`-wijzigingen toe),
      daarna `sudo docker compose -p <stack> restart queue` (het entrypoint leest het geheim alleen bij de start).
- [ ] Controle: `sudo docker compose -p <stack> exec queue php artisan mail:test <jouw adres>`; komt er niets, dan
      `sudo docker compose -p <stack> exec queue php artisan queue:failed`.

## GitHub-issues als taken (P1d, ADR 0021)

De app haalt elke 5 minuten de issues op van de GitHub-repo die bij een project hoort (alleen lezen, geen webhook).
GitHub koppel je in Hardlopen: **Instellingen → Koppelingen → GitHub → GitHub-app aanmaken** (na bevestiging met je wachtwoord),
op GitHub de app aanmaken en de repo's kiezen. Gekozen repo's worden vanzelf projecten. Geen servercommando of herstart.

Voorwaarde: `APP_URL` in `.env` is het adres waarop je Hardlopen opent (GitHub stuurt je daarheen terug).

Terugval zonder GitHub App: een fine-grained token (alleen *Issues: Read-only* en *Metadata: Read-only*) in
`secrets/github_token`, daarna `sudo docker compose -p <stack> restart queue`. Alleen `queue` krijgt dat bestand; het
entrypoint zet `GITHUB_TOKEN_FILE` om naar `GITHUB_TOKEN` (leeg bestand = geen terugval). Een geïnstalleerde app gaat voor: met een installatie geldt dit token voor geen enkel project meer, dus voeg een repo dan toe aan de installatie.

## Externe bronnen (ADR 0018, 0020)

Het token van een bron stel je in Hardlopen in: Instellingen → Bronnen → Instellen → Toegang (na bevestiging met je wachtwoord).
Het staat versleuteld in de database; opslaan start meteen een synchronisatie als test. Geen servercommando of herstart.

- [ ] Instellingen → Bronnen → Nieuwe bron, met het adres (https).
- [ ] Toegang: token van de bron plakken en opslaan.
- [ ] Staat de bron achter Cloudflare Access: maak een service token (Zero Trust → Access → Service auth) en vul client-id
      en client-secret in bij "Cloudflare Access".

Terugval (oude werkwijze, blijft werken): zonder token in de app leest `queue` de map
`secrets/external_sources/<geheimnaam>/` (`token`, optioneel `cf_access_client_id` en `cf_access_client_secret`), met de
geheimnaam die bij de bron is ingevuld. Een token in de app gaat voor het bestand.

## MCP-koppeling (ADR 0019)

Claude (claude.ai) praat via `/mcp` met Hardlopen. De machinepaden staan buiten Cloudflare Access; toestemming geven
blijft achter Access, je eigen login en 2FA. De tokensleutel maakt de app bij de eerste start zelf aan
(storage-volume); daarvoor is geen servertaak nodig. Afvinklijst per stack:

- [ ] Zero Trust → Access → Applications → Add → Self-hosted, naam bijv. "Hardlopen MCP". Voeg dezelfde hostname toe
      met elk van deze paden: `mcp`, `oauth/token`, `oauth/register`, `.well-known/oauth-protected-resource*` en
      `.well-known/oauth-authorization-server*`. Policy: actie **Bypass**, include **Everyone**. Een specifieker pad wint van de
      bestaande applicatie op de hostname; verder blijft alles achter Access.
- [ ] Controle: `https://<host>/.well-known/oauth-authorization-server` geeft JSON zonder Access-login, en
      `https://<host>/oauth/authorize` en `https://<host>/` vragen nog wel om de Access-login.
- [ ] claude.ai → Settings → Connectors → Add custom connector: naam "Hardlopen", URL `https://<host>/mcp`, geen
      client-id of -secret invullen. Klik Connect, log in (Access, wachtwoord, 2FA) en kies Toestaan.
- [ ] Intrekken: Instellingen → AI-koppeling → Intrekken (per app); alles tegelijk: wachtwoord wijzigen, of de noodrem `auth:revoke-sessions` (trekt ook alle koppeltokens in).
- [ ] Bouwer met eigen Claude (geplande taak): Instellingen → Gebruikers → gebruiker met rol bouwer en zijn projecten;
      dan Instellingen → Koppelingen → Bouwtokens → Bouwtoken aanmaken en de getoonde MCP-configuratie in de taak zetten
      (ADR 0034). Geen uitnodiging of 2FA nodig voor die bouwer. Intrekken: Intrekken bij het token.
- Nieuwe tools (zoals `activity-overview`, ADR 0023, en `search`, ADR 0024) verschijnen in claude.ai na de update vanzelf; zie je ze niet, open
  dan de connector in Settings → Connectors en kies opnieuw verbinden. Live artifacts gebruiken dezelfde connector.

## Servertaken

| Taak | Doel |
|---|---|
| `0001-stack-aanmaken.sh <stack> <sha>` | mappen, repo op commit, geheimen, `.env`-sjabloon |
| `0002-stack-bijwerken.sh <stack> [--force]` | nieuwste images van het kanaal; migreren, herstarten, healthcheck, bij falen terugrollen |
| `0003-repo-bijwerken.sh <stack> <sha>` | infrawijziging (ops/) doorvoeren: repo naar nieuwe commit, dan 0002 |
| `0004-backup.sh <stack>` | versleutelde back-up (database, geheimen, .env) naar restic; retentie 7/4/12 |
| `0005-hersteltest.sh <stack>` | laatste back-up terugzetten in een wegwerpdatabase en controleren |
| `0006-gezondheid.sh <stack>` | schijf, containers, mislukte units, back-upleeftijd, `failed_jobs` en foutregels in de app-logs; pingt de monitoring. `failed_jobs` loopt niet vanzelf leeg: na `queue:failed` met `queue:retry all` opnieuw proberen of met `queue:forget <id>` / `queue:flush` weggooien. Zolang de check daardoor rood staat, komt een nieuw probleem niet als nieuw alarm binnen: ruim mislukte jobs dus snel op |
| `0007-host-beveiligen.sh [--apply]` | host (geen stack): automatische updates (ook Docker Engine), SSH alleen met sleutels, NTP; meldt poorten die naar buiten luisteren |
| `0008-vanaf-pve-inrichten.sh <sha> [opties]` | op de PVE-host: alles hieronder in één keer, via de guest agent |
| `0009-apps01-inrichten.sh` | in de VM (aangeroepen door 0008): Docker, 0001, `.env`, tunnel, 0002, timer, `/up` |

App-wijzigingen komen vanzelf binnen via images. Wijzigingen in `ops/` vragen servertaak 0003 met
de nieuwe SHA (staat in de PR).

## Host beveiligen (audit M0-03)

Eenmalig per host, en opnieuw na een OS-upgrade. Zonder `--apply` controleert de taak alleen.

- [ ] Zorg dat je met een SSH-sleutel inlogt (staat in `~/.ssh/authorized_keys`). Zonder sleutel slaat de taak SSH over.
- [ ] `sudo /opt/hardlopen/hardlopen-test/repo/ops/servertaken/0007-host-beveiligen.sh --apply`
- [ ] Open een **nieuwe** SSH-sessie vóór je de huidige sluit; lukt dat niet, dan in de oude sessie
      `sudo rm /etc/ssh/sshd_config.d/10-hardlopen.conf && { sudo systemctl reload ssh 2>/dev/null || true; }`
      (bij socket-activatie is `ssh.service` inactief; nieuwe verbindingen lezen de config dan vanzelf).
- [ ] Proxmox-firewall voor deze VM aan: inkomend alles dicht behalve SSH vanaf je beheernetwerk; uitgaand open
      (tunnel, GHCR, apt, back-ups). De VM zelf publiceert geen poorten.
- [ ] Draai de taak daarna zonder `--apply`: verwacht "host in orde". Docker Engine-updates herstarten de containers
      automatisch (`restart: unless-stopped`); liever handmatig, zet dan `HARDEN_DOCKER_UPDATES=0` bij `--apply`.

## Back-ups en bewaking (ADR 0010)

Eenmalig per host, daarna per stack de timers. Herstellen: `docs/INCIDENT.md`.

- [ ] `sudo apt install restic curl`
- [ ] Hetzner Storage Box: SSH-sleutel voor root aanmaken (`ssh-keygen -t ed25519`), publieke sleutel op de
      Storage Box zetten, host en poort in `/root/.ssh/config`.
- [ ] Wachtwoord: `sudo sh -c 'umask 077; mkdir -p /etc/hardlopen; openssl rand -base64 32 > /etc/hardlopen/restic-password; chmod 0400 /etc/hardlopen/restic-password'`,
      en **direct een kopie in je wachtwoordmanager** (zonder dit wachtwoord is de back-up onbruikbaar).
- [ ] `sudo install -m 0600 /opt/hardlopen/hardlopen-test/repo/ops/backup.env.example /etc/hardlopen/backup.env`
      en vul `RESTIC_REPOSITORY` in.
- [ ] Monitoring: per stack drie checks bij een ping-dienst (bijv. healthchecks.io): back-up (dagelijks, marge 2 uur),
      hersteltest (wekelijks, marge 1 dag), gezondheid (elke 10 min, marge 15 min). Zet de URL's in `backup.env`
      (`…_PING_URL_TEST` en `…_PING_URL_PROD`).
- [ ] Repository aanmaken: `sudo sh -c 'set -a; . /etc/hardlopen/backup.env; restic init'`
- [ ] Per stack: `sudo /opt/hardlopen/<stack>/repo/ops/servertaken/0004-backup.sh <stack>` en daarna
      `0005-hersteltest.sh <stack>`; beide eindigen met "klaar" / "hersteltest geslaagd".
- [ ] Timers: `sudo cp /opt/hardlopen/<stack>/repo/ops/systemd/hardlopen-{backup,hersteltest,gezondheid}@.* /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now hardlopen-backup@<stack>.timer hardlopen-hersteltest@<stack>.timer hardlopen-gezondheid@<stack>.timer`
- [ ] Controle: `systemctl list-timers 'hardlopen-*'` en de checks staan op groen bij de ping-dienst.

## Lokaal of in CI testen

Servertaken: `bash ops/servertaken/tests/0002.test.sh` en `backup.test.sh` (nep-docker/restic, draait in `guards`).

`ops/smoke-test.sh <app-image> <web-image>` start de hele stack met wegwerpgeheimen en controleert de
keten web → app → db, de beveiligingsheaders, noindex en de databaserollen.
