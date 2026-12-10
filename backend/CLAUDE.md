# backend/CLAUDE.md

Laravel 13 als pure JSON-API. Geen Blade, geen webroutes. Alles onder `/api`, plus `/sanctum/csrf-cookie`, `/up`.

## Structuur

- `app/Domains/<Onderwerp>/` per domein:
  - `<onderwerp>-routes.php` met de routes (automatisch geladen door `routes/api.php`)
  - controllers, FormRequests, models, services en policies van dat domein, elk in een klein bestand
- `app/Support/` alleen voor domeinloze bouwstenen zonder models of tabellen (zie `docs/ARCHITECTUUR.md`).
- `app/Models/User.php` blijft op de standaardplek (Laravel-auth verwacht hem daar).
- Een domein gebruikt een ander domein alleen via een expliciete service, niet via diens models.

## Regels

- Elke route: `auth:sanctum` (tenzij bewust publiek), een `throttle`-limiet, en een FormRequest bij invoer.
- Antwoorden bevatten alleen expliciet gekozen velden (API Resources of arrays), nooit een heel model.
- Migraties: nieuw bestand `NNNN_<omschrijving>.php` en `database/laatste-migratie.txt` bijwerken.
  `tests/Unit/MigrationNumberingTest.php` bewaakt dit.
- `tests/Feature/Fundament/DatabaseConventionsTest.php` bewaakt PostgreSQL, uuid en timestamptz.
- Tests draaien op PostgreSQL (`app_test`); stel `DB_*` of `DB_URL` in via de omgeving.
