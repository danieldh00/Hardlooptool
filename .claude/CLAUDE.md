# .claude/CLAUDE.md

Claude Code-inrichting van dit project. Werkwijze voor mensen en agents: `docs/WERKWIJZE.md`.

| Pad | Inhoud |
|---|---|
| `settings.json` | permissies (allow: test, lint, typecheck, lezende git), hooks, vastgezette plugin |
| `hooks/guard.mjs` | PreToolUse-vangrails; één regel per bestand in `hooks/rules/` |
| `hooks/lint-file.mjs` | PostToolUse: ESLint (frontend) of Pint (backend) op het net bewerkte bestand |
| `hooks/session-start.sh` | SessionStart: git hooks, testdatabase, `TEST_DATABASE_URL`, `npm ci`, `composer install` |
| `hooks/__tests__/` | `node --test`-tests; elke regel heeft een eigen testbestand (afgedwongen door `guard.test.mjs`) |
| `skills/` | `/nieuwe-migratie`, `/nieuwe-route`, `/nieuw-scherm`, `/servertaak`, `/pr-afronden` |
| `agents/` | subagents `map`, `callers`, `tests`, `design` |

## Regels

- Hooks in plain Node (ESM, `.mjs`, JSDoc) zonder dependencies; draaien op Node 22+.
- Nieuwe vangrail: bestand in `hooks/rules/` met `name` en `check(input)`, registreren in `guard.mjs`,
  test in `hooks/__tests__/<regel>.test.mjs`. Zonder test faalt `guard.test.mjs`.
- Een vangrail die terecht iets blokkeert omzeil je niet; pas de aanpak aan of stem af met Daniël.
- `other-projects.local.txt` en `settings.local.json` zijn lokaal en staan in `.gitignore`.
