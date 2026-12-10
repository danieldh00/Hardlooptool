# ADR 0009: Eén Claude-review per PR

- Status: aangenomen
- Datum: 2026-12-10
- Besluit van: Daniël, 2026-12-10

## Context

Reviews door Claude (code en beveiliging) zijn verplichte controles.

## Besluit

- Eén echte review per PR; alleen blokkerende bevindingen worden opgelost, de rest krijgt een korte reactie.
- De labels `claude-review-ok` en `claude-security-ok` zet alleen de eigenaar.
- Geen fix-review-lus.
