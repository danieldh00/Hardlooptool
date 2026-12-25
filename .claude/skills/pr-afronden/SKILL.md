---
name: pr-afronden
description: "Rond een branch af tot een mergeklare PR: checks lokaal, changes-fragment, STAND/ADR, PR-template en opvolging. Gebruik vóór elke PR."
---

# PR afronden

1. Lokaal groen voor de lagen die je hebt geraakt; de rest draait in CI:
   - backend: `php artisan test`, `vendor/bin/phpstan analyse`, `vendor/bin/pint --test`
   - frontend: `npm test`, `npm run type-check`, `npm run lint`
   - vangrails: `node --test ".claude/hooks/**/*.test.mjs"`
   - namen: `node scripts/check-project-names.mjs origin/master`
2. Fragment: bij app-wijzigingen `changes/<korte-naam>.md`:
   ```md
   ---
   bump: patch   # major | minor | patch
   ---

   Eén zin in het Nederlands over wat er voor de gebruiker verandert.
   ```
   Nooit zelf taggen of releases maken: dat doet de release-workflow (tags `vX.Y.Z` + GitHub Releases).
3. Docs: nieuw besluit in `docs/adr/NNNN-<onderwerp>.md`; nieuwe handmatige GitHub-stap in
   `docs/GITHUB-INSTELLINGEN.md`. `docs/STAND.md` bijwerken in deze PR; geen aparte PR alleen voor STAND.
4. PR-tekst in het Nederlands volgens `.github/pull_request_template.md`: wat en waarom, een checklist
   die klopt (zet erbij wat je niet hebt kunnen testen) en een onderbouwing van nieuwe dependencies.
5. Na openen: wacht op CI en de Claude-reviews. Die draaien bij elke push opnieuw, dus bundel je fixes in één push.
   - Los op met een fix: bugs, beveiligingsproblemen, een kapotte build of test, een gebroken harde regel. Controleer een
     bevinding eerst; een review kan ernaast zitten.
   - Beantwoord de rest kort en sluit het draadje. Open draadjes blokkeren de merge.
   - De labels `claude-review-ok` en `claude-security-ok` zet alleen Daniël (ADR 0009).
6. Merge zelf met squash zodra alles groen is, of zet auto-merge aan. Geef een eigen squashbericht mee zonder modelnamen: anders
   neemt GitHub de commitberichten over. Werk daarna de dashboardtaak bij als die er is.
