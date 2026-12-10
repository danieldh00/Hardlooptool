# ADR 0006: Mail via Microsoft Graph over de wachtrij

- Status: aangenomen
- Datum: 2026-12-10
- Besluit van: Daniël, 2026-12-10

## Context

Beveiligingsmeldingen per mail.

## Besluit

- Alle mail loopt via een queue-job (databasewachtrij), nooit synchroon in een verzoek.
- Verzenden via Microsoft Graph (app-registratie met clientgeheim in een secretbestand); zonder configuratie de `log`-mailer.
- Alleen `queue` heeft internettoegang en het Graph-geheim.
