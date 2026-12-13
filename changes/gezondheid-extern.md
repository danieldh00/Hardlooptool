---
bump: patch
---

De gezondheidscheck op de server (`0006`, elke 10 minuten) controleert nu ook of de app-container internet heeft en Overpass, Strava en Microsoft Graph bereikt. Zo valt een app zonder uitgaand internet (zoals na het netwerkprobleem van PR 86) binnen 10 minuten op in plaats van pas als de routeplanner faalt. Hosts instelbaar met `CHECK_EXTERNAL_HOSTS` in `backup.env`, `off` zet de check uit.
