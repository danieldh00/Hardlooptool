---
bump: patch
---

Gebied vooraf laden toont zelf waarom het hangt: bij een run die vastloopt of mislukt controleert de server (`GET /api/roads/diagnose`) of de app-container Overpass kan bereiken, of de wachtrij taken wegwerkt (wachtend, oudste, laatste mislukte taken) en of de cache grote waarden bewaart, en de Route-pagina toont dat onder de status.
