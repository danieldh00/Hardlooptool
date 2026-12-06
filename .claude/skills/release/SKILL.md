---
name: release
description: Nieuwe versie van de Hardlopen-add-on uitbrengen - versie ophogen, changelog, PR van develop naar master.
disable-model-invocation: true
argument-hint: "[patch|minor|major] (standaard patch)"
---

# Release van de Hardlopen-add-on

Supervisor biedt alleen een update aan als `version` in
`hardlopen/config.yaml` hoger is dan wat er draait. Volg deze stappen in
volgorde en stop bij elke afwijking.

## 1. Uitgangssituatie

- `git fetch origin develop master` en controleer dat `develop` voorloopt op
  `master`: `git log --oneline origin/master..origin/develop`. Leeg = niets
  uit te brengen; meld dat en stop.
- Controleer dat CI op de laatste commit van `develop` groen is
  (`gh api repos/danieldh00/Hardlooptool/commits/<sha>/check-runs`).

## 2. Versie bepalen

- Huidige versie: `version` in `hardlopen/config.yaml` op `origin/develop`
  én op `origin/master`.
- Live versie: lees `installed_version` van het entity
  `update.hardlopen_update` via de Home Assistant-MCP (`ha_get_state`). Die
  kan hoger zijn dan de git-geschiedenis.
- Nieuwe versie = hoogste van die drie, opgehoogd volgens `$ARGUMENTS`
  (standaard patch). Semver zonder voorvoegsel, bv. `0.1.6`.

## 3. Branch, bump en changelog

- Tak af van `origin/develop` als `release/<versie>`.
- Zet `version: "<versie>"` in `hardlopen/config.yaml`.
- Voeg bovenaan `hardlopen/CHANGELOG.md` een sectie `## <versie>` toe, in het
  Nederlands, geschreven voor de gebruiker (wat merkt die?), niet als
  commitlijst. Baseer je op `git log origin/master..origin/develop` en de
  PR-titels. Stijl: zie bestaande entries (vetgedrukte kop voor grote
  wijzigingen, korte bullets).
- Draai `cd hardlopen/backend && npm test` en vanuit de repo-root
  `python3 scripts/check_addon_version.py origin/master` (zelfde check als CI).
- Commit: `Release <versie>` en push.

## 4. Pull requests

1. PR `release/<versie>` → `develop` (zodat develop de bump ook heeft).
2. Na merge: PR `develop` → `master` met titel `Release <versie>` en de
   changelog-sectie als beschrijving.
3. Wacht op groene checks, vooral `addon-version.yml` (faalt als de versie
   niet omhoog is gegaan) en de `docker`-job voor amd64 + arm64.

Mergen naar `master` zet de update bij de gebruiker klaar (auto_update staat
aan): **merge niet zelf** zonder expliciete opdracht.

## 5. Na de merge

- Controleer via `update.hardlopen_update` dat de nieuwe versie wordt
  aangeboden of al is geïnstalleerd, en bekijk de logs:
  `ha_get_logs(source="supervisor", slug="246b612c_hardlopen")`.
- Smoketest: `https://hardlopen.den-hollander.com/api/health`.
