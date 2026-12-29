# ADR 0005: Ingelogd blijven

- Status: aangenomen
- Datum: 2026-12-10
- Besluit van: Daniël, 2026-12-10

## Context

Op de telefoon wil je niet steeds opnieuw inloggen.

## Besluit

- Vinkje op het inlogscherm, standaard uit. Aan: lange remember-cookie, standaard 90 dagen (`AUTH_REMEMBER_MINUTES`).
- Het token roteert en vervalt bij een wachtwoordwijziging.
- `Overal elders uitloggen` (Meer > Jouw account) beëindigt alle andere sessies en trekt het vinkje op alle andere toestellen in.
- Het toestel waarop je dat doet of je wachtwoord wijzigt, blijft ingelogd: had het een geldige remember-cookie, dan krijgt het een nieuwe
  en beginnen de 90 dagen opnieuw.
