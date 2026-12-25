---
name: nieuwe-migratie
description: Maak een nieuwe databasemigratie volgens de projectregels (positioneel nummer, uuid, timestamptz, centen). Gebruik bij elke schemawijziging.
---

# Nieuwe migratie

Er loopt één migratie tegelijk. Kijk of een open PR er ook een toevoegt en stem dan af met die thread. Kijk vlak voor de merge
nog eens of `master` intussen een nieuwe migratie heeft (`git fetch origin master`) en nummer de jouwe dan door; dat mag zolang
hij niet op `master` staat.

1. Lees `backend/database/laatste-migratie.txt`. Het nieuwe nummer is dat nummer + 1, vier cijfers.
2. Maak `backend/database/migrations/NNNN_<omschrijving_in_snake_case>.php`. Wijzig nooit een migratie
   die al op `master` staat (de vangrail `applied-migrations` blokkeert dat); maak een nieuwe.
3. Schrijf de migratie met deze regels:
   - `$table->uuid('id')->primary();` en in het model `use HasUuids;`
   - tijden: `timestampTz(...)`, `timestampsTz()`, `softDeletesTz()` alleen als het domein dat vraagt
     (standaard: archiveren via `archived_at`, geen harde deletes)
   - geld: `bigInteger('<naam>_cents')`, nooit float/decimal
   - foreign keys met `foreignUuid(...)->constrained()` en een bewuste `onDelete`
   - indexen op kolommen waarop gefilterd of gesorteerd wordt
   - een werkende `down()`
   - achterwaarts compatibel met de vorige image (expand/contract): de servertaak rolt bij een mislukte
     update alleen de image terug, niet de database. Een kolom of tabel weghalen of hernoemen gaat in twee
     PR's: eerst stopt de code met gebruiken (en schrijft eventueel naar beide), pas in een latere release
     verdwijnt hij. Een nieuwe kolom is nullable of heeft een default.
4. Zet het nieuwe nummer in `backend/database/laatste-migratie.txt`.
5. Draai `cd backend && php artisan test --filter='MigrationNumberingTest|DatabaseConventionsTest'`
   en daarna de volledige backend-tests.
6. Voeg een fragment toe in `changes/` (skill `/pr-afronden`).
