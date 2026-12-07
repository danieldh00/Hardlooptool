# ADR 0001: API-toegang beheren in de app zelf

- Status: aangenomen
- Datum: 2026-12-07

## Context

De admin-API (`/api/admin/v1`) gebruikte twee vaste tokens uit de
add-on-opties of `.env` (`ADMIN_TOKEN_READ`/`ADMIN_TOKEN_WRITE`). De app draait
inmiddels alleen nog als Docker-stack; een token aanmaken, intrekken of
roteren betekende dus ssh, `.env` bewerken en de container herstarten. Daniël
wil de koppeling met zijn dashboard volledig visueel kunnen beheren.

## Besluit

1. **Tokens in de opslag, alleen als hash.** Token = `hlt_` + 32 willekeurige
   bytes (base64url). Bewaard: SHA-256, laatste 4 tekens als hint, naam,
   scope (`read` of `write`), aangemaakt/ingetrokken. Het token zelf wordt
   één keer getoond. Een trage hash (scrypt) is voor 256 bits willekeur
   overbodig en zou elk API-verzoek vertragen.
2. **Opslag via `store.getMeta/setMeta`** (Postgres: `app_meta`, JSON:
   `integrations.json`). Werkt met beide backends en vraagt geen
   schemamigratie. Sleutels: `admin_tokens`, `admin_token_usage` (laatst
   gebruikt/gesynct, hooguit eens per minuut weggeschreven),
   `admin_password`, `admin_audit` (laatste 500 regels).
3. **Beheerder = apart wachtwoord** bovenop de toegangscode. De toegangscode
   staat op elk gekoppeld toestel; beheer van API-toegang vraagt meer. Het
   wachtwoord (scrypt, eigen salt) stel je de eerste keer in de app in,
   bevestigd met de toegangscode. Ontgrendelen geeft een cookie van 30 min
   (`SameSite=Strict`, `Path=/api/access`, gebonden aan de wachtwoordhash).
   **Elke wijziging vraagt het wachtwoord opnieuw.** Pogingen: 10 per 15 min.
4. **Wachtwoord vergeten** = reset met de toegangscode, waarbij **alle
   tokens worden ingetrokken**. Geen ssh nodig. Bewust geaccepteerd risico:
   wie de toegangscode heeft, kan zo het wachtwoord overnemen en een nieuw
   token maken. Dat gebeurt nooit stil (het dashboard valt uit, auditlog), en
   de toegangscode geeft via de sync al volledige toegang tot de data. Houd
   de toegangscode dus even geheim als het wachtwoord.
5. **Terugval:** tokens uit env/secret blijven werken naast de tokens uit de
   app. De admin-API bestaat (anders 404) zodra er één actief token is.
6. **Hetzelfde wachtwoord is ook een inlog** (op verzoek van Daniël): het
   inlogscherm accepteert de toegangscode of het wachtwoord en geeft dezelfde
   sessie-cookie. Zonder inlog toont de app alleen het inlogscherm (behalve
   een training die al loopt). Beheer blijft apart ontgrendelen.
7. **Auditlog** in de opslag (zichtbaar in de app) én als regel in de
   containerlog: wachtwoord ingesteld/gewijzigd/gereset, geweigerde
   pogingen, in- en uitloggen (geslaagd/geweigerd), ontgrendelen, token aangemaakt/geroteerd/ingetrokken en elke
   schrijfactie via de API (met tokennaam). Nooit tokens of wachtwoorden.

Het contract van `/api/admin/v1` verandert niet (blijft 1.4.0).

## Gevolgen

- Geen serverstap meer nodig voor de koppeling; `ADMIN_TOKEN_*` kan leeg.
- Rotatie: nieuw geheim met dezelfde naam en scope; het oude werkt direct
  niet meer. Er is (bewust) geen overlapperiode: het nieuwe token wordt
  getoond, het dashboard moet het meteen krijgen.
- Een verloren beheerderswachtwoord kost een nieuw token voor het dashboard.
- Meerdere app-containers tegelijk zijn niet voorzien (tokenlijst wordt
  30 s in het geheugen bewaard); er draait er één.
