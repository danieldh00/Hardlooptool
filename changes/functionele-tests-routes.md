---
bump: patch
---

Minder regressies na een update. Een contracttest in CI controleert dat elke API-route van de oude app in de nieuwe API bestaat (of als bekend gat is vastgelegd). Na elke update op de server controleert `0002-stack-bijwerken.sh` nu ook of de hoofdroutes antwoorden (geen 404 op bestaande routes); klopt dat niet, dan draait de stack automatisch terug naar de vorige versie.

Bekend gat, nu zichtbaar: `GET /api/export.xlsx` (Excel-export) bestaat nog niet in de nieuwe API.
