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
- Haal alleen de kolommen op die je nodig hebt, geen `SELECT *`; PHPStan staat op max.
- Uitgaande verzoeken gaan alleen naar vaste hosts uit de config, nooit naar een URL uit invoer (ADR 0023).
- Geheimen van koppelingen staan versleuteld via `Integrations/IntegrationStore.php` en komen niet in antwoorden of logs.
- Tests draaien op PostgreSQL (`app_test`); de SessionStart-hook zet `DB_*` klaar. Heeft de omgeving geen PHP 8.5 of lukt
  `composer install` niet, dan is CI leidend: lees de annotaties van `test`, `typecheck` en `lint` en meld dat je lokaal niet
  hebt getest.
