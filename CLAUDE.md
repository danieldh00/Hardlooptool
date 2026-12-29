# Workout tracker

PWA voor Daniël en Janita om trainingen te plannen, te lopen met automatische signalen en terug te kijken. Begonnen als
hardlooptool, nu voor alle sporten. Repo, domein en stacknamen heten nog Hardlooptool.

| Map | Inhoud | Lees erbij |
|---|---|---|
| `backend/` | Laravel 13, PHP 8.5, JSON-API, PostgreSQL | `backend/CLAUDE.md` |
| `frontend/` | Vue 3, TypeScript strict, Vite | `frontend/CLAUDE.md` |
| `watch/` | app voor de Garmin Fenix (Monkey C), los gebouwd en met de hand geïnstalleerd | `watch/README.md` |
| `ops/` | Docker en servertaken voor de productie- en teststack | `ops/CLAUDE.md` |
| `.claude/` | hooks, skills en subagents | `.claude/CLAUDE.md` |
| `docs/` | werkwijze, architectuur, stand, besluiten (`adr/`) | `docs/WERKWIJZE.md`, `docs/ARCHITECTUUR.md` |
| `hardlopen/` | de oude app; staat uit, alleen nog naslag en testreferentie | `docs/oude-app.md` |

Productie draait op de nieuwe stack en werkt zichzelf bij na een release. Mergen naar `master` met een fragment in `changes/`
is dus uitrollen.

## Harde regels

- De repo is publiek: geen secrets, IP-adressen, interne hostnamen, tokens of persoonsgegevens in bestanden, commits en PR's.
- Alles naar `master` gaat via een PR. Mergen mag zonder akkoord zodra CI en beide Claude-reviews groen zijn.
- Vraag Daniël vooraf om akkoord bij: het verwijderen van `hardlopen/` of de oude database, het wissen of onomkeerbaar
  omzetten van gegevens, en wijzigingen aan DNS of de tunnel.
- Er mag geen trainingsdata verloren gaan, ook niet wat nog offline op een telefoon staat.
- Versies, tags en releases maakt alleen de release-workflow (`docs/RELEASE.md`).
- Noem geen modelnamen of model-ID's in commits, PR's, code of docs.
- Een export die Daniël vraagt is een Excel-bestand, geen CSV.

## Taal

Code, identifiers en codecommentaar in het Engels. UI-teksten, docs, ADR's, changes-fragmenten en PR-teksten in het Nederlands.
Taal in bestaande bestanden is geen reden voor een wijziging of een reviewopmerking.

## Domeinregels

Deze regels beschermen opgeslagen gegevens of het gebruik onderweg. De code staat in `frontend/src/domain/`, met tegenhangers
in `backend/app/`.

- **Opgeslagen waarden hernoem je nooit**: `presetId`, sporten (`SPORTS`), tempodoelen (`TARGETS`) en pijnplekken. De voortgang
  van een schema bestaat alleen uit loopjes met `trainingId = 'preset-<presetId>'`. Een bestaande `presetId` mag ook niet naar
  een andere training gaan wijzen; vervallen trainingen blijven in `RETIRED_PRESETS`.
- **De positie in een training volgt uit de wandklok** (`accumulatedMs` en `runningSince` in `runner.ts`), niet uit getelde
  timers. Timers staan stil als het scherm uit is. De toestand staat in `localStorage`, dus herladen is verder lopen.
- **Piepjes worden vooraf ingepland** in de klok van Web Audio (`audio.ts`), om dezelfde reden. Na elke toestandswijziging en
  bij terugkeer naar de app wordt alles opnieuw ingepland.
- **De app werkt offline en synchroniseert** via `/api/sync`: de laatste `updatedAt` wint, verwijderen is een tombstone en
  `changedAt` is oplopende servertijd (ADR 0014). `activities` schrijft alleen de server.
- **Gegevens zijn gedeeld** tussen beide accounts, dus geen `user_id` op datatabellen (ADR 0011). Lichaamsgegevens en de keuze
  man of vrouw staan wel per account (ADR 0024).
- **De Coach volgt de Souplessemethode van Klaas Lok**: standaard twee trainingen per week, herstel over dezelfde afstand als
  het interval (bij 1000 m hooguit 800 m).
- **De admin-API** (`/api/admin/v1`) heeft een vast contract met een extern dashboard: een veld erbij is een minor-versie, een
  veld weg of hernoemd vraagt een v2 (ADR 0015).

## Graphify (code-graph voor sessies)

Een SessionStart-hook bouwt een lokale kennisgraaf van de code in `graphify-out/` (niet committen). Hij is handig om te vinden
waar iets staat of wie iets gebruikt: `graphify def NAAM`, `graphify callers NAAM`, `graphify importers BESTAND`,
`graphify outline BESTAND`, `graphify query "vraag"`, `graphify section "<kopje>"`. Geeft hij niets, gebruik dan `rg`. Na grote
wijzigingen: `graphify update .`. Bijwerken van de tool gaat met `scripts/graphify-install.sh`, niet met `graphify claude install`.

## Zoeken op internet

Gebruik Firecrawl voor zoeken, pagina's lezen en documentatie; laad de tools met ToolSearch (`firecrawl`) als ze nog niet
geladen zijn en geef dit door aan subagents. Ontbreekt Firecrawl, faalt het of past het niet (een pagina achter een login, een
lokale pagina), gebruik dan een andere webtool en meld dat in één regel. Zet geen klantnamen, persoonsgegevens, interne
hostnamen of secrets in zoekopdrachten.
