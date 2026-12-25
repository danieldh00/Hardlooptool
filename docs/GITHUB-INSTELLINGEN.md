# GitHub-instellingen (handmatig door Daniël)

Repo-instellingen kan Claude vanuit de cloudomgeving niet wijzigen. Deze lijst is de bron van waarheid.

## Secrets (Settings → Secrets and variables → Actions)

| Secret | Waarvoor | Hoe |
|---|---|---|
| `RELEASE_TOKEN` | Release-workflow: tag en GitHub Release | Fine-grained PAT, alleen deze repo, Contents R/W (`docs/RELEASE.md`) |
| `CLAUDE_CODE_OAUTH_TOKEN` | Claude code review en Claude security review | Token van je Claude-abonnement: `claude setup-token` |
| `OTHER_PROJECT_NAMES` | Check `guards`: geen namen van andere projecten in bestanden, commits en PR-teksten | Komma-gescheiden lijst. Zet dezelfde lijst als variabele in de Claude-cloudomgeving, of lokaal in `.claude/other-projects.local.txt`. Zonder secret slaagt de check met een melding. **Nog niet zetten:** controleer eerst met de lokale lijst of `node scripts/check-project-names.mjs` schoon is; oude bestanden kunnen nog namen bevatten. |

## Dependabot-secrets (Settings → Secrets and variables → Dependabot)

Dependabot-PR's zien de Actions-secrets niet, alleen deze lijst.

| Secret | Waarvoor | Hoe |
|---|---|---|
| `CLAUDE_CODE_OAUTH_TOKEN` | Claude-reviews op Dependabot-PR's | Dezelfde waarde als het Actions-secret |

## GitHub App

- De Claude GitHub App moet op deze repo geïnstalleerd zijn: https://github.com/apps/claude

## Ruleset op `master` (Settings → Rules → Rulesets)

- Verplichte checks: `test`, `typecheck`, `lint`, `build`, `coverage`, `secrets`, `trivy`,
  `codeql (javascript-typescript)`, `codeql (actions)`, `version-must-increase`, `guards`, `e2e`, `review`,
  `security` (de jobnamen van de Claude-reviewworkflows). Later aangevuld met `images` en `semgrep`. Importeerbare versie: `docs/github/ruleset-master.json`.
- 0 approvals, reviewdraadjes moeten opgelost zijn.
- Block force pushes, Restrict deletions.
- Geen bypass-lijst.

## Packages (GHCR)

- Na de eerste push op `master` bestaan `hardlooptool-app` en `hardlooptool-web` onder Packages.
  Zet beide op Public (Package settings → Change visibility); er zitten geen geheimen in.
  Anders heeft de server een token met alleen `read:packages` nodig.
- Package settings → Manage Actions access: deze repo met rol Write.
- Na P0.7: `images` als verplichte check.

## Overig

- De repo is publiek (ADR 0003). Settings → Actions → General: "Require approval for all external contributors".
- De ruleset staat als importeerbare JSON in `docs/github/ruleset-master.json`.

- Settings → General: Allow auto-merge aan.
- Settings → Advanced Security: Secret scanning en Push protection aan.
