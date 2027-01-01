# Werkwijze

Hoe er aan dit project gewerkt wordt, door Daniël en door Claude. Harde regels: `CLAUDE.md`.
Inrichting van Claude Code: `.claude/CLAUDE.md`.

## Zelfstandig werken

Claude bouwt, test en merget zonder tussentijds akkoord, ook bij visueel werk: Daniël ziet het resultaat in de app en komt erop
terug als het anders moet. Een mockup vooraf maakt Claude alleen als hij erom vraagt. Vooraf akkoord is wel nodig voor de
onomkeerbare stappen onder "Harde regels" in `CLAUDE.md` en voor een keuze die het doel van de opdracht verandert.

## Threads

- Maximaal 3 parallelle threads, elk in een eigen codegebied, ongeveer 5 PR's per thread.
- Migraties en kernbestanden (`docs/ARCHITECTUUR.md`) wijzigt één thread tegelijk.
- Migraties zijn achterwaarts compatibel met de vorige image (expand/contract), omdat terugrollen alleen
  de image terugzet en niet de database. Details in de skill `/nieuwe-migratie`.
- Elk onderwerp is een eigen PR of een paar kleine PR's.

## Van wijziging tot merge

1. Branch vanaf `master`. Nooit direct naar `master` pushen (vangrail en pre-push-hook blokkeren het).
2. Houd de wijziging bij de opdracht. Zie je iets anders dat beter kan, noem het dan in de PR.
3. Bij app-wijzigingen (`backend/`, `frontend/`) een fragment `changes/<naam>.md` met `bump:`.
   De pre-push-hook weigert een push zonder fragment en draait `version-must-increase`.
   Versies zijn git-tags (`vX.Y.Z`) met GitHub Releases; die maakt alleen de release-workflow.
4. PR in het Nederlands volgens de template. Skill `/pr-afronden` loopt alles na.
5. Mergen mag zelfstandig, maar alleen met groene CI en geslaagde Claude code review en Claude
   security review. De reviews draaien bij elke push. Los alleen
   blokkerende bevindingen op, gebundeld in één push; beantwoord de overige kort en merge (ADR 0009).
6. `docs/STAND.md` werk je bij in dezelfde PR, vóór de merge (geen aparte PR); besluiten staan in `docs/adr/`.

## Claude Code-inrichting

Bij de start van elke sessie zet `.claude/hooks/session-start.sh` alles klaar: git hooks
(`core.hooksPath=.githooks`), de testdatabase `app_test` op PostgreSQL, `TEST_DATABASE_URL` en `DB_*`,
`npm ci` en `composer install` als die ontbreken.

### Vangrails (PreToolUse)

| Regel | Blokkeert |
|---|---|
| `pkill-f` | `pkill -f` en varianten |
| `push-master` | push naar `master`/`main`, `--all`, `--mirror`, kale push vanaf `master` |
| `version-files` | handmatige versietags (`git tag v*`, tags pushen), `gh release create`, release-API-calls, `npm version`, een `VERSION`- of `CHANGELOG.md`-bestand |
| `applied-migrations` | wijzigen, verplaatsen of verwijderen van migraties die al op `master` staan |
| `other-projects` | namen van andere projecten in bestanden, commando's, commits en PR-teksten |
| `server-commands` | `ssh`, `scp`, `sftp`, `rsync` naar een host, `docker -H`/`--context`/`DOCKER_HOST`, ansible |

De vangrails zijn heuristisch: ze lezen het commando, geen volledige shell. Ze zijn een vangnet,
geen vervanging van de ruleset en CI. Elke regel heeft een eigen test; CI draait ze in de workflow `guards`.

### Overige hooks

- **PreToolUse, tweede script** (`guard-bash.js`): blokkeert elke force-push.
- **PreToolUse, Graphify**: hint met treffers uit de code-graph bij een zoekopdracht. Blokkeert nooit.
- **PostToolUse**: ESLint op het net bewerkte frontendbestand (fouten gaan terug naar Claude),
  Pint formatteert het net bewerkte PHP-bestand. Bij een bewerking in `hardlopen/` draaien de tests van de oude app.
- **pre-push** (`.githooks/pre-push`): geen push naar `master`, geen versietags, geen app-wijziging
  zonder fragment, en `scripts/release/check.mjs` (version-must-increase) als die bestaat.

### Namen van andere projecten

De repo is publiek, dus de lijst met namen staat er niet in. Bronnen:

- lokaal: `.claude/other-projects.local.txt` (één naam per regel, staat in `.gitignore`)
- cloudomgeving en CI: variabele/secret `OTHER_PROJECT_NAMES` (komma-gescheiden)

`scripts/check-project-names.mjs` controleert alle bestanden, de commits van de PR en de PR-titel en
-tekst. Zonder lijst slaat de check over met een melding. De namen zelf worden nooit gelogd.

### Skills en subagents

| Skill | Wanneer |
|---|---|
| `/nieuwe-migratie` | elke schemawijziging |
| `/nieuwe-route` | elk nieuw API-endpoint |
| `/nieuw-scherm` | elk nieuw of ingrijpend gewijzigd scherm |
| `/nieuw-schema` | wijzigingen aan ingebouwde trainingen en schema's |
| `/servertaak` | alles wat op de server moet gebeuren |
| `/pr-afronden` | vóór elke PR |
| `/claude-code-setup:claude-automation-recommender` | periodiek: aanbevelingen voor nieuwe automatisering (officiële Anthropic-plugin, vastgezet op commit `6690391`) |

| Subagent | Doel |
|---|---|
| `map` | een groot, onbekend codegebied in kaart brengen |
| `callers` | alle gebruikers van een symbool, route of veld vinden |
| `tests` | tests over meerdere lagen draaien en alleen falende rapporteren |
| `design` | nieuwe schermen nameten op 1440 en 375 px en met axe |
| `security-reviewer` | wijzigingen aan inloggen, rechten, geheimen, uitgaand verkeer en `ops/` |

Een subagent begint zonder voorkennis en kost dus extra. Gebruik er een voor groot, zelfstandig werk; een paar bestanden lezen of
een gerichte test draaien gaat sneller in het hoofdgesprek.

De plugin bijwerken: nieuwe commit-SHA van `anthropics/claude-plugins-official` in
`.claude/settings.json` zetten, in een eigen PR met de reden.

## Serverwerk

Nooit losse commando's op de server vanuit de chat. Serverwerk is een servertaak in
`ops/servertaken/` (skill `/servertaak`), op een vaste commit-SHA, met een afvinklijst.
Claude start die via de poort op de Proxmox-host, of Daniël voert die uit. Wat openstaat bepaalt `ops/servertaken.sh`; wat
niet in `ops/zonder-akkoord.txt` staat, wacht op een ja van Daniël (ADR 0035).

## Audits

Per mijlpaal (M0 na het fundament, M1 na de features) een security-, techniek- en structuuraudit,
met het rapport in Excel.
