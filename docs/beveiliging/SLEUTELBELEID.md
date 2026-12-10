# Sleutelbeleid

Alle geheimen staan alleen op apps01 (of in Cloudflare/GitHub), nooit in de repo.

| Geheim | Waar | Wie maakt het | Rotatie | Bij lek |
|---|---|---|---|---|
| `app_key` | `<stack>/secrets/app_key` | servertaak 0001 | alleen bij lek | nieuwe sleutel + `APP_PREVIOUS_KEYS`; alle sessies vervallen |
| DB-wachtwoorden (`postgres`, `app_migrate`, `app`) | `<stack>/secrets/db_*` | servertaak 0001 | jaarlijks | `ALTER ROLE ... PASSWORD`, bestand vervangen, stack herstarten |
| Tunneltoken | `<stack>/secrets/tunnel_token` | Cloudflare | bij lek | token roteren in Zero Trust, bestand vervangen |
| restic-wachtwoord | `/etc/hardlopen/restic-password` + wachtwoordmanager | Daniël | nooit (wel bij lek: `restic key add/remove`) | nieuwe key toevoegen, oude verwijderen |
| SSH-sleutel Storage Box | `/root/.ssh/` | Daniël | jaarlijks | sleutel intrekken op de Storage Box |
| Ping-URL's | `/etc/hardlopen/backup.env` | Daniël | bij lek | nieuwe check aanmaken |
| `RELEASE_TOKEN` (fine-grained PAT, Contents RW) | GitHub-secret | Daniël | bij lek (verloopt niet, keuze Daniël) | intrekken in GitHub, nieuw token als secret |
| `CLAUDE_CODE_OAUTH_TOKEN` | GitHub-secret (Actions + Dependabot) | Daniël | bij lek of verlopen | `claude setup-token`, secret vervangen |

## Regels

- Rechten: `secrets/` 0700, bestanden 0444 (leesbaar voor de container-gebruiker); `/etc/hardlopen/*` 0600/0400, eigenaar root.
- De back-up bevat `secrets/`: wie het restic-wachtwoord heeft, heeft alle stackgeheimen. Bewaar het
  alleen in de wachtwoordmanager en op apps01.
- Elke rotatie komt in het incident- of beheerlog (`docs/INCIDENT.md`, sectie logboek).
