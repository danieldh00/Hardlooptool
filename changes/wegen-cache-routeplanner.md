---
bump: minor
---

Routeplanner-backend: `GET /api/route/ways` levert de wegen rond een punt uit een gedeelde cache met vaste tegels van ongeveer 2 km (30 dagen geldig, gedeeld tussen toestellen), met Overpass-mirrors als bron en de oude tegel als terugval. De Vue-routepagina gebruikt dit endpoint in plaats van Overpass rechtstreeks.
