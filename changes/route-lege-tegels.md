---
bump: patch
---

Routeplanner herstel: sinds de app-container internet heeft haalt de server de wegen-tegels zelf op. Meldde Overpass bij drukte "runtime error" met een lege lijst, dan werd die lege tegel 30 dagen bewaard en faalde elke route in dat gebied. Zulke antwoorden gelden nu als fout (volgende mirror), een tegel zonder wegen blijft maar een dag bewaard, de oude tegels zijn vervallen (cache-sleutel v2) en er zit een pauze tussen tegels. Geeft de serverkaart toch geen bruikbaar wegennet, dan vraagt de pagina Overpass direct, zoals voorheen.
