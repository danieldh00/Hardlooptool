---
bump: patch
---

De smoketest van de hele stack (CI-job `images`) controleert nu ook de hoofdfuncties als ingelogde gebruiker via Caddy en de echte backend: opslaan en terugkrijgen van een training en loopje via sync, de Watch-download, en dat de routes van push, Strava, agenda, kalender, systeem en toegang antwoorden (geen 404 of 5xx).
