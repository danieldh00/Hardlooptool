# Dreigingsmodel

STRIDE per vertrouwensgrens. Bijwerken bij elke nieuwe grens (admin-API met bearer-token, Strava-webhook, push, agenda).
Open punten verwijzen naar een M0-nummer. De details staan in het auditrapport, dat bewust niet in deze publieke repo staat.

## Wat we beschermen

| Asset | Waarom |
|---|---|
| Trainingen, loopgeschiedenis, hartslag- en locatiegegevens van Daniël en Janita | Persoonsgegevens, alleen voor de twee accounts |
| Accounts: wachtwoordhash en sessies | Toegang tot alles; hashes met bcrypt, sessies versleuteld met `APP_KEY` |
| Geheimen per stack (`APP_KEY`, DB-wachtwoorden, tunneltoken, Graph-geheim) | Wie ze heeft, omzeilt de app |
| Back-ups (restic, off-site) | Bevatten database én geheimen; versleuteld met het restic-wachtwoord |
| Audit log | Bewijs bij een incident; append-only voor rol `app` |
| Toeleveringsketen: repo, Actions, GHCR-images | Een gemanipuleerde image draait met de rechten van de app |

## Aanvallers

- **Internet**: komt alleen via de Cloudflare-tunnel. Doel: wachtwoord raden, kwetsbaarheden in de app.
- **Gestolen apparaat of sessie** (Daniël of Janita): geldige app-sessie, tot 90 dagen bij "ingelogd blijven".
- **Toeleveringsketen**: kwaadaardige dependency, gekaapte action, gelekt token.
- **Toegang tot de host of de back-uplocatie**: lokale root op apps01, of de Storage Box.

## Vertrouwensgrenzen

```
[Internet] ─①─ Cloudflare Tunnel ─②─ web (Caddy) ─③─ app (PHP-FPM) ─④─ db
                                                              queue ─⑤─ internet (Graph)
[GitHub Actions/GHCR] ─⑥─ apps01 (servertaken, timers) ─⑦─ restic-repository (off-site)
```

| # | Grens | Dreiging (STRIDE) | Maatregel | Rest / bevinding |
|---|---|---|---|---|
| ① | Internet → Cloudflare | S: inloggen als een gebruiker; D: overbelasting | Eigen login met limiter per account en IP; Cloudflare vangt volume op | Geen Access of 2FA (bewuste keuze, ADR 0004) |
| ② | Tunnel → web | T/I: verkeer buiten de tunnel om | Geen host-poorten; alleen de tunnel komt binnen; HSTS, strikte CSP, `frame-ancestors 'none'` | Geen directe poort naar de host |
| ③ | web → app (API) | S: sessie stelen; T: CSRF | Fortify headless, Sanctum-CSRF, sessies versleuteld/Secure/strict, rate limits, FormRequests, expliciete velden | Gestolen sessie of "ingelogd blijven"-cookie (standaard 90 dagen, ADR 0005): "Overal elders uitloggen" of noodrem `auth:revoke-sessions`, beveiligingsmail na wijzigingen. Bewaking van fouten en mislukte jobs: **M0-04** |
| ③ | internet → `POST /api/people/receive` (geen sessie, ADR 0028) | S: metingen afleveren uit naam van een ander; D: grote of vele verzoeken | Eigen sleutel per account, alleen als hash bewaard; kan alleen afleveren, niet lezen; rate limit, controle van vorm en omvang in `WatchSamples` en `WorkoutFile` (XML zonder document type, dus zonder entiteiten); antwoord bevat alleen aantallen | Een account kan trainingen bij een ander account laten afleveren en daar man of vrouw en geboortejaar invullen; dat is bewust (ADR 0028), en trainingen die er al stonden blijven privé. Gelekte sleutel: valse trainingen in dat account. Nieuwe sleutel maken of uitzetten bij Meer > Apple Watch |
| ④ | app → db | T/E: SQL-injectie, rechten uitbreiden | Eloquent/bindings, rol `app` alleen DML, `audit_log` zonder UPDATE/DELETE, DDL alleen via `migrate`; Semgrep PHP/Laravel-regels in CI | — |
| ⑤ | queue → internet | I: geheim lekt; S: mail uit naam van anderen | Van de app-containers zitten `app`, `queue` en `scheduler` op egress (plus `cloudflared` voor de tunnel; `app` sinds ADR 0023 voor Overpass, agenda inrichten en Strava koppelen); Graph-geheim alleen in `queue`; RBAC for Applications op één postvak | Graph-geheim verloopt: roteren volgens `SLEUTELBELEID.md`. Restrisico: een gecompromitteerde `app` kan data naar buiten sturen; de app haalt nooit URL's op uit gebruikersinvoer (vaste hosts in config) |
| ⑥ | Actions/GHCR → host | T: gemanipuleerde image of workflow | Gepinde actions, ruleset met verplichte checks en reviews, Trivy, gitleaks, images op digest, servertaken vanaf vaste SHA | Open: **M0-01**, **M0-05** |
| ⑦ | host → back-uplocatie | I: back-up lezen; T/D: back-up wissen | restic-versleuteling, wachtwoord apart bewaard, eigen SSH-sleutel, wekelijkse hersteltest, dead man's switch | Open: bescherming tegen wissen door root op de host (bij go-live) |
| — | host zelf | E: root op apps01 | Containers non-root, read_only, cap_drop ALL (behalve `db`, zie `ops/CLAUDE.md`); servertaak 0007: automatische updates, SSH alleen met sleutels, NTP, controle op open poorten | Open: Proxmox-firewall aanzetten (actie Daniël, `ops/README.md`) |
| — | Claude → host | E: een servertaak te vroeg of zonder akkoord starten | Vaste acties, geen shell; alleen gemergde commits met beide reviews; wat niet in `ops/zonder-akkoord.txt` staat wacht op een ja (ADR 0035) | De poort staat op de Proxmox-host, buiten deze repo |

## Herzien wanneer

- Er een nieuwe ingang komt (admin-API, Strava-webhook).
- Er uploads of externe koppelingen bijkomen.
- Na elk incident (`docs/INCIDENT.md`).
