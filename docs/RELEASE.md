# Releases en versies

Versies volgen semver en worden volledig automatisch bepaald (ADR 0006). Nooit met de hand taggen of releasen.

## Fragmenten

Elke PR die app-code wijzigt, voegt een fragment toe in `changes/<korte-naam>.md`:

```markdown
---
bump: patch
---

Korte omschrijving voor de releasenotes, in het Nederlands.
```

- `patch`: fix of kleine verbetering · `minor`: nieuwe functie · `major`: ingrijpende of brekende wijziging.
- App-code = `backend/{app,bootstrap,config,database,lang,routes,resources,public}`, `backend/composer.*`,
  `frontend/{src,public}`, `frontend/index.html`, `frontend/vite.config.ts`, `frontend/package*.json`,
  `ops/docker/**` en `.dockerignore` (alles wat in de images komt). Tests, docs, CI en servertaken vallen erbuiten.
  Eén bron: `isAppPath` in `scripts/release/lib.mjs`, ook gebruikt door de pre-push-hook.
- Fragmenten blijven staan na een release. Welke al uitgebracht zijn, volgt uit de laatste tag.

## Checks en workflow

| Onderdeel | Wat het doet |
|---|---|
| `version-must-increase` (CI) | Faalt bij app-wijziging zonder fragment, bij een ongeldig fragment, of als de nieuwe versie niet hoger is dan de laatste release. Lokaal: `node scripts/release/check.mjs origin/master` |
| `release.yml` | Bij elke push naar `master` met nieuwe fragmenten: tag `vX.Y.Z` en een GitHub Release met de notes |
| `release-token-reminder.yml` | Opent dagelijks een issue als de token binnen 14 dagen verloopt of geen datum heeft |

## Release zonder image

De tag en de release bestaan al voordat de images gebouwd zijn. Mislukt die build, dan meldt de app een nieuwe versie die nog
niet te installeren is. Herstellen: GitHub → Actions → de mislukte run bij de tag → **Re-run failed jobs**. Daarna werkt de
server zichzelf binnen een kwartier bij.

## Release-token (`RELEASE_TOKEN`)

Een fine-grained personal access token, nodig omdat een tag van de standaardtoken geen vervolgworkflows (image-build) start.

1. GitHub → Settings → Developer settings → Fine-grained tokens → Generate new token.
2. Repository access: alleen `Hardlooptool`. Permissions: **Contents: Read and write**, verder niets.
3. Vervaldatum: bij voorkeur maximaal 1 jaar. De huidige token verloopt bewust niet (keuze Daniël, 2026-12-06): alleen Contents R/W op deze repo.
4. Zet de token als repo-secret `RELEASE_TOKEN`.
5. Leg de vervaldatum vast in `.github/release-token-expiry` (formaat `YYYY-MM-DD`, of `nooit` voor een token zonder vervaldatum) via een PR.

| Veld | Waarde |
|---|---|
| Vervaldatum | zie `.github/release-token-expiry` |
| Herinnering | issue 14 dagen vooraf, door `release-token-reminder.yml` |
