# ADR 0004: Inloggen met Fortify (headless)

- Status: aangenomen
- Datum: 2026-12-10
- Besluit van: Daniël, 2026-12-10

## Context

Twee vaste gebruikers (Daniël en Janita). Geen registratie.

## Besluit

- Fortify headless: inloggen, uitloggen en wachtwoord wijzigen, in de app bij Meer > Jouw account.
- Een vergeten wachtwoord resetten en een account verwijderen kan alleen op de server (`auth:reset-password`, `auth:delete-user`).
- Wachtwoord minimaal 12 tekens, controle op gelekte wachtwoorden die bij uitval doorlaat.
- Inlogbegrenzing: 5 per minuut per account en IP, 20 per minuut per IP.
- Auditlog in een append-only tabel (databasetrigger).
- Tweestapsverificatie wordt bewust niet gebouwd; de opzet laat ruimte om het later toe te voegen.
- Open registratie is er niet. Het eerste account komt van de server (`php artisan auth:create-user`); daarna maakt iedereen die is
  ingelogd een account voor een ander aan bij Meer > Accounts, bevestigd met het eigen wachtwoord (Daniël, 2026-12-27).
