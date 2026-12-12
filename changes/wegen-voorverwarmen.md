---
bump: minor
---

Routeplanner: op de Route-pagina laadt de knop "Laden" een groot gebied (straal 2 tot 20 km, standaard 20 km) rond het startadres vooraf in de gedeelde wegen-cache van de server (`POST /api/roads/warm`). De pagina vraagt rondes aan tot alles binnen is, met voortgang en een stopknop. Daarna hoeft een route in dat gebied niet meer op OpenStreetMap te wachten.
