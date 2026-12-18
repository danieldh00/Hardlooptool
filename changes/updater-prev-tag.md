---
bump: patch
---

Servertaak 0002: het vorige image wordt vóór de omschakeling lokaal getagd (`prev-<stack>`), niet erna. Daarna kon het al weggeruimd zijn en gaf de updater "kon … niet als prev taggen". Is een vorig image toch weg, dan wordt dat gelogd in plaats van als fout gemeld.
