# Dreigingsmodel

STRIDE per vertrouwensgrens. Bijwerken bij elke nieuwe grens (P5: MCP-endpoint, token-auth, artifact-viewer).
Open punten verwijzen naar een M0-nummer. De details staan in het auditrapport, dat bewust niet in deze publieke repo staat.

## Wat we beschermen

| Asset | Waarom |
|---|---|
| Projecten en ideeën van Daniël (vanaf P1) | Vertrouwelijk, alleen voor de eigenaar |
| Account: wachtwoordhash, TOTP-geheim, herstelcodes | Toegang tot alles; TOTP en codes versleuteld met `APP_KEY` |
| Geheimen per stack (`APP_KEY`, DB-wachtwoorden, tunneltoken, Graph-geheim) | Wie ze heeft, omzeilt de app |
| Back-ups (restic, off-site) | Bevatten database én geheimen; versleuteld met het restic-wachtwoord |
| Audit log | Bewijs bij een incident; append-only voor rol `app` |
| Toeleveringsketen: repo, Actions, GHCR-images | Een gemanipuleerde image draait met de rechten van de app |

## Aanvallers

- **Internet**: komt alleen bij Cloudflare. Doel: inloggen, kwetsbaarheden in de app.
- **Gestolen apparaat of sessie van Daniël**: heeft een geldige Access-sessie en mogelijk een app-sessie.
- **Toeleveringsketen**: kwaadaardige dependency, gekaapte action, gelekt token.
- **Toegang tot de host of de back-uplocatie**: lokale root op apps01, of de Storage Box.

## Vertrouwensgrenzen

```
[Internet] ─①─ Cloudflare Access + Tunnel ─②─ web (Caddy) ─③─ app (PHP-FPM) ─④─ db
[claude.ai] ─⑧─ Tunnel (Access-bypass, alleen machinepaden) ─ web ─ app (/mcp, /oauth)
                                                              queue ─⑤─ internet (Graph)
[GitHub Actions/GHCR] ─⑥─ apps01 (servertaken, timers) ─⑦─ restic-repository (off-site)
```

| # | Grens | Dreiging (STRIDE) | Maatregel | Rest / bevinding |
|---|---|---|---|---|
| ① | Internet → Cloudflare | S: inloggen als Daniël; D: overbelasting | Access-beleid (alleen Daniël, 2FA bij de IdP); Cloudflare vangt volume op | Origin controleert de Access-JWT (ADR 0013, **M0-02**) |
| ② | Tunnel → web | T/I: verkeer langs Access heen | Geen host-poorten; alleen de tunnel komt binnen; HSTS, strikte CSP, `frame-ancestors 'none'` | Zie ① |
| ③ | web → app (API) | S: sessie stelen; T: CSRF; E: zonder 2FA verder | Fortify + verplichte TOTP op alle API-routes, Sanctum-CSRF, sessies versleuteld/Secure/strict, rate limits, FormRequests, expliciete velden | Gestolen sessie of "ingelogd blijven"-cookie (max. 30 dagen, ADR 0030): "Overal elders uitloggen" in de app of noodrem `auth:revoke-sessions`, beveiligingsmail na wijzigingen. Bewaking van fouten en mislukte jobs: **M0-04** |
| ④ | app → db | T/E: SQL-injectie, rechten uitbreiden | Eloquent/bindings, rol `app` alleen DML, `audit_log` zonder UPDATE/DELETE, DDL alleen via `migrate`; Semgrep PHP/Laravel-regels in CI | — |
| ⑤ | queue → internet | I: geheim lekt; S: mail uit naam van anderen | Van de app-containers zitten alleen `queue`/`scheduler` op egress (plus `cloudflared` voor de tunnel); Graph-geheim alleen in `queue`; RBAC for Applications op één postvak | Graph-geheim verloopt: roteren volgens `SLEUTELBELEID.md` |
| ⑥ | Actions/GHCR → host | T: gemanipuleerde image of workflow | Gepinde actions, ruleset met verplichte checks en reviews, Trivy, gitleaks, images op digest, servertaken vanaf vaste SHA | Open: **M0-01**, **M0-05** |
| ⑦ | host → back-uplocatie | I: back-up lezen; T/D: back-up wissen | restic-versleuteling, wachtwoord apart bewaard, eigen SSH-sleutel, wekelijkse hersteltest, dead man's switch | Open: bescherming tegen wissen door root op de host (bij go-live) |
| ⑧ | claude.ai → `/mcp`, `/oauth/token`, `/oauth/register`, OAuth-metadata (ADR 0019) | S: token stelen of zelf een client registreren; E: meer doen dan bedoeld; D: registratie overspoelen | Buiten Access, maar: OAuth 2.1 met PKCE, toestemming alleen achter Access + login + 2FA, registratie alleen met claude.ai/claude.com-redirects (10/uur per IP, 50/dag), access token 60 min, `/mcp` eist ook 2FA, 60 aanroepen/min, tools zonder verwijderen of archiveren, audit per schrijfactie, intrekken via wachtwoordwijziging of noodrem | Gestolen refresh token werkt tot 30 dagen of tot intrekken; geen eigen beheerscherm voor koppelingen (nog); de gedeelde registratielimiet (50/dag) kan door anderen worden opgemaakt, dan kan opnieuw koppelen pas de volgende dag (bestaande koppeling blijft werken) |
| — | host zelf | E: root op apps01 | Containers non-root, read_only, cap_drop ALL (behalve `db`, zie `ops/CLAUDE.md`); servertaak 0007: automatische updates, SSH alleen met sleutels, NTP, controle op open poorten | Open: Proxmox-firewall aanzetten (actie Daniël, `ops/README.md`) |

## Herzien wanneer

- Er een nieuwe ingang komt (iframe-viewer voor live artifacts op een eigen subdomein). `/mcp` is opgenomen als ⑧.
- Er uploads of externe koppelingen bijkomen.
- Na elk incident (`docs/INCIDENT.md`).
