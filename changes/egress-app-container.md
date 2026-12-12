---
bump: patch
---

De `app`-container krijgt uitgaand internet (ADR 0023). Daardoor werken het ophalen van ontbrekende wegen-tegels via de server (routeplanner, ook "Gebied vooraf laden"), het inrichten van de Microsoft-agenda en het koppelen van Strava weer vanuit de app zelf. Het Graph-geheim blijft alleen in de queue-container.

Een mislukte laadtaak toont nu de foutmelding in de Route-pagina (ook bij een crash van de taak), zodat een hangende run niet meer onzichtbaar is.
