# .claude/CLAUDE.md

Claude Code-inrichting van dit project. Werkwijze voor mensen en agents: `docs/WERKWIJZE.md`.

| Pad | Inhoud |
|---|---|
| `settings.json` | permissies (allow: test, lint, typecheck, lezende git), hooks, vastgezette plugin |
| `hooks/guard.mjs` | PreToolUse-vangrails; één regel per bestand in `hooks/rules/` |
| `hooks/guard-bash.js` | PreToolUse: blokkeert force-push |
| `hooks/graphify-*.sh` | bouwt de code-graph bij de start en geeft hints bij zoekopdrachten |
| `hooks/lint-file.mjs` | PostToolUse: ESLint (frontend) of Pint (backend) op het net bewerkte bestand |
| `hooks/run-tests.js` | PostToolUse: tests van de oude app na een bewerking in `hardlopen/` |
| `hooks/session-start.sh` | SessionStart: git hooks, testdatabase, `TEST_DATABASE_URL`, `npm ci`, `composer install` |
| `hooks/__tests__/` | `node --test`-tests; elke regel heeft een eigen testbestand (afgedwongen door `guard.test.mjs`) |
| `skills/` | `/nieuwe-migratie`, `/nieuwe-route`, `/nieuw-scherm`, `/nieuw-schema`, `/servertaak`, `/pr-afronden` |
| `agents/` | subagents `map`, `callers`, `tests`, `design`, `security-reviewer` |

## Regels

- Hooks in plain Node (ESM, `.mjs`, JSDoc) zonder dependencies; draaien op Node 22+.
- Nieuwe vangrail: bestand in `hooks/rules/` met `name` en `check(input)`, registreren in `guard.mjs`,
  test in `hooks/__tests__/<regel>.test.mjs`. Zonder test faalt `guard.test.mjs`.
- Een vangrail die terecht iets blokkeert omzeil je niet; pas de aanpak aan of stem af met Daniël.
- Instructieteksten (`CLAUDE.md`, skills, agents, prompts in workflows): schrijf de huidige regel met de reden erbij, in hele zinnen
  en zonder hoofdletters voor nadruk. Geen geschiedenis, PR-nummers of "sinds versie". Zet niet neer wat Claude al uit de code
  haalt of vanzelf doet. Elke regel staat op één plek: het algemene in de hoofdmap, het bijzondere in de map waar het geldt.
- Controleer genoemde bestanden, commando's en ADR-nummers als je een tekst aanpast. Wat altijd moet gelden, hoort in een hook of
  in CI; de tekst legt het alleen uit.
- `other-projects.local.txt` en `settings.local.json` zijn lokaal en staan in `.gitignore`.
