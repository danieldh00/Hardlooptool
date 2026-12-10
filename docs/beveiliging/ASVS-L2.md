# ASVS L2: stand per hoofdstuk

Bijwerken wanneer een pakket een eis raakt. ✓ = gedekt, ◐ = deels, ○ = open, n.v.t. = past niet bij deze app.

| Hoofdstuk | Stand | Hoe |
|---|---|---|
| V1 Architectuur | ◐ | ADR's 0001-0012; dreigingsmodel per vertrouwensgrens (`DREIGINGSMODEL.md`); open punten uit audit M0 |
| V2 Authenticatie | ✓ | Fortify, TOTP-2FA + herstelcodes, min. 12 tekens + HIBP, rate limits (ADR 0009) |
| V3 Sessiebeheer | ✓ | DB-sessies, versleuteld, HttpOnly/Secure/SameSite=strict, logout, noodrem |
| V4 Toegangscontrole | ◐ | Cloudflare Access-JWT gecontroleerd aan de origin (ADR 0013); `auth:sanctum` op elke route; één gebruiker, geen rollen. Policies per domein vanaf P1 |
| V5 Invoervalidatie | ◐ | FormRequests per endpoint (regel in CLAUDE.md); Zod in de SPA |
| V6 Cryptografie | ✓ | Laravel-encrypter (APP_KEY) voor 2FA-geheim, herstelcodes en sessies; bcrypt voor wachtwoorden |
| V7 Logging | ✓ | `audit_log` (append-only) voor beveiligingsgebeurtenissen; logs via stderr; gezondheidscheck meldt mislukte jobs en foutregels (0006) |
| V8 Gegevensbescherming | ◐ | Antwoorden met expliciete velden; back-ups versleuteld (P0.8) |
| V9 Communicatie | ✓ | TLS via Cloudflare, HSTS in Caddy (P0.7) |
| V10 Kwaadaardige code | ✓ | Gepinde actions, Dependabot, Trivy, CodeQL (TS, Actions), Semgrep (PHP, Laravel), gitleaks |
| V11 Bedrijfslogica | ○ | Vanaf P1 |
| V12 Bestanden | n.v.t. | Nog geen uploads |
| V13 API | ◐ | JSON-only, CSRF via Sanctum, throttle per route; MCP via OAuth 2.1 met PKCE en beperkte scope (ADR 0019) |
| V14 Configuratie | ◐ | Security-headers in Caddy, geheimen via `*_FILE`, debug uit in productie (P0.7) |

## Opgeloste gaten

- MCP-koppeling (ADR 0019): koppeltokens worden ingetrokken bij wachtwoordwijziging en noodrem (V3.3), schrijfacties via `/mcp` staan in het audit log met de OAuth-client (V7.1).

- Mislukte wachtwoordbevestiging komt in het audit log als `auth.password_confirmation_failed` (V7.1).
- `audit_log` is append-only op databaseniveau: rol `app` heeft geen UPDATE/DELETE/TRUNCATE (migratie 0006, rooktest) (V7.3). Migratie 0006 slaat de REVOKE over als rol `app` nog niet bestaat: de rol moet vóór de migratie bestaan (ops/docker/db/10-roles.sh); de rooktest is het vangnet.
