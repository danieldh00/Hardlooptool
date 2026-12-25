---
name: nieuwe-route
description: Voeg een API-route toe in een domeinmap met auth, rate limit, FormRequest, expliciete velden en tests op 401/403/404/422. Gebruik bij elk nieuw endpoint.
---

# Nieuwe API-route

1. Kijk eerst of een bestaand endpoint volstaat. Trainingen, geschiedenis en profiel lopen al via `/api/sync`.
2. Domeinmap: `backend/app/Domains/<Onderwerp>/`. Bestaat die nog niet, maak dan
   `<onderwerp>-routes.php` aan (wordt automatisch geladen door `routes/api.php`).
3. Route: altijd `auth:sanctum` (tenzij bewust publiek, dan uitleggen in de PR) en een `throttle:`-limiet.
4. Invoer: een FormRequest per actie (`<Actie><Onderwerp>Request.php`) die body, query en routeparameters
   valideert. Autorisatie via een Policy, aangeroepen in `authorize()` of de controller.
5. Controller: één kleine invokable controller per actie. Queries met `select([...])` op alleen de
   benodigde kolommen, relaties met `with()` (strict mode vangt N+1 en lazy loading).
6. Antwoord: alleen expliciet gekozen velden (API Resource of array), nooit een heel model.
   Tijden als ISO 8601 in UTC; de frontend toont ze in Europe/Amsterdam.
7. Tests in `backend/tests/Feature/Domains/<Onderwerp>/`: 401 zonder login, 403 zonder recht,
   404 bij onbekend id, 422 bij foute invoer, en het goede pad.
8. Draai `php artisan test`, `vendor/bin/phpstan analyse` en `vendor/bin/pint --test`.
9. Frontend gebruikt het endpoint via `frontend/src/api/<onderwerp>.ts` met een schema uit `zod/mini` voor het antwoord.
