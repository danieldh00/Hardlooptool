---
name: pr-afronden
description: Rond een branch af tot een mergeklare PR: checks lokaal, changes-fragment, STAND/ADR, PR-template en opvolging. Gebruik vóór elke PR.
---

# PR afronden

1. Lokaal groen (alleen wat geraakt is, en de rest als het snel kan):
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
   `docs/GITHUB-INSTELLINGEN.md`. `docs/STAND.md` bijwerken in deze PR (gedaan, volgende pakketten); nooit een aparte PR alleen voor STAND.
4. PR-tekst in het Nederlands volgens `.github/pull_request_template.md`: wat en waarom, pakketcode
   (bijv. P0.4), checklist eerlijk ingevuld, nieuwe dependencies onderbouwd.
5. Na openen: wacht op CI en de Claude-reviews. Fix alleen blokkerende bevindingen (bug, beveiliging,
   kapotte build/tests, harde regel). Overige draadjes: kort antwoord en oplossen, geen fix-push. Na een
   geslaagde review slaat de workflow latere pushes over (labels `claude-review-ok`/`claude-security-ok`,
   ADR 0038); zet die labels nooit zelf. Auto-merge bij groene CI en geslaagde reviews.
