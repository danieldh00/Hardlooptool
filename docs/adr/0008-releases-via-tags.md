# ADR 0008: Releases via tags en GitHub Releases

- Status: aangenomen
- Datum: 2026-12-10
- Besluit van: Daniël, 2026-12-10

## Context

Versies zijn semver en komen alleen uit de release-workflow.

## Besluit

- Elke PR met app-wijzigingen heeft een fragment in `changes/` met `bump: patch|minor|major`.
- Nooit met de hand taggen; geen VERSION- of CHANGELOG-bestand in de repo.
- Detail: `docs/RELEASE.md`.
