# Stand van zaken

Bijgewerkt: 2026-12-10.

## Omzetting naar Laravel en Vue (ADR 0002)

| Fase | Inhoud | Stand |
|---|---|---|
| A | Inventaris van de huidige app | klaar |
| B | Omzetplan | akkoord Daniël |
| 0 | Fundament: skelet, CI, ops, Claude Code-inrichting | in uitvoering (deze PR) |
| 1 | Auth en gebruikers | fundament klaar: inloggen, "Ingelogd blijven", auditlog |
| 2 | Domeinen één voor één | niet gestart |
| 3 | Achtergrondtaken, mail, koppelingen (Strava, agenda, push) | niet gestart |
| 4 | Cutover | wacht op expliciet akkoord |
| 5 | Oude code verwijderen | wacht op expliciet akkoord |

## Open punten fase 0

- Backend-tests lokaal niet gedraaid (sandbox heeft PHP 8.3, doel is 8.5); CI is leidend.
- `ops/servertaken/` bevat nog onderdelen uit de referentie-opzet (GitHub-token, externe bronnen, Access-variabelen) die weg moeten.
- `docs/beveiliging/`, `docs/WERKWIJZE.md`, `docs/INCIDENT.md` en `docs/GITHUB-INSTELLINGEN.md` zijn overgenomen en moeten op deze app worden toegespitst.
- Handwerk Daniël: zie `docs/GITHUB-INSTELLINGEN.md`.
