# ADR 0012: De UI blijft visueel identiek

- Status: aangenomen
- Datum: 2026-12-10
- Besluit van: Daniël, 2026-12-10

## Context

Alleen de code verandert; de gebruiker mag geen verschil zien.

## Besluit

- De huidige `style.css` gaat 1-op-1 mee, met dezelfde DOM-opbouw en dezelfde hash-routes (`#/plan`, `#/history`, ...).
- Dit gaat vóór de algemene ontwerpregels (mockups met drie opties, vaste schermopbouw).
- Bewaking: Playwright-screenshotbaseline van de oude app tegenover de nieuwe op 1440 en 375 px.
