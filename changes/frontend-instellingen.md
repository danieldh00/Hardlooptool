---
bump: minor
---

Instellingen in de nieuwe Vue-app: hub met subpagina's (signalen en geluid, weer, Strava, Apple Health-import, meldingen, agenda, account en export), plus API-toegang (tokens, auditlog) en Koppeling testen. Apple Health-import (zip-lezer) is naar TypeScript overgezet met golden-tests. API-clients met Zod voor Strava, push, agenda, toegang en activiteiten-import volgen het oude contract (`/api/strava/*`, `/api/push/*`, `/api/agenda/*`, `/api/access/*`); de bijbehorende backend-routes komen in de koppelingen-thread. Gebouwd op de nieuwe ui-componenten; visueel gelijk aan de oude app op 1440 en 375 px.
