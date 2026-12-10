# ADR 0010: Versleutelde back-ups en bewaking

- Status: aangenomen
- Datum: 2026-12-10
- Besluit van: Daniël, 2026-12-10

## Context

De data (trainingen, geschiedenis, profiel) moet herstelbaar zijn.

## Besluit

- Dagelijkse versleutelde back-up van de database (restic), wekelijkse hersteltest.
- Gezondheidscontrole met een dead man's switch.
- Servertaken `0004` tot en met `0006` leggen dit vast.
