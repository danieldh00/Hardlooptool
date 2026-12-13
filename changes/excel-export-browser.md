---
bump: minor
---

Excel-export werkt weer. De knop "Exporteren" gaf een 404 omdat `/api/export.xlsx` niet naar de nieuwe stack was overgezet. Het bestand wordt nu in de browser gemaakt uit de lokale data (na synchroniseren), met dezelfde tabbladen en kolommen als voorheen: Geschiedenis, Planning, Weken, Records, Progressie, Strava en Intervallen (voor de 25 meest recente loopjes met per-secondedata). Een test vergelijkt de uitvoer met die van de oude app. Werkt daardoor ook offline.
