---
bump: minor
---

Routeplanner: "Gebied vooraf laden" draait nu op de achtergrond van de server. De knop Laden start een wachtrijtaak (`POST /api/roads/warm`) die het gebied (tot 20 km straal) ronde na ronde in de wegen-cache zet, ook als de app gesloten wordt. De pagina toont de voortgang (`GET /api/roads/warm`) en pakt een lopende taak weer op bij terugkomst.
