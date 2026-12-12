---
bump: patch
---

Gebied vooraf laden blijft niet meer op "0 van N" hangen als de wachtrij van de server de taak niet oppakt. De server meldt hoe lang het geleden is dat er voortgang was en wat het midden van het gebied is. Is er 45 seconden niets gebeurd, dan laadt de pagina zelf ronde na ronde (`POST /api/roads/warm/step`, dezelfde logica als de taak) zolang ze openstaat, met een duidelijke melding. Een mislukte run toont de foutmelding.
