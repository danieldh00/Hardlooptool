# ADR 0007: Docker-deploy met GHCR-images en pull-updates

- Status: aangenomen
- Datum: 2026-12-10
- Besluit van: Daniël, 2026-12-10

## Context

Drie images uit één set Dockerfiles (app, web, db), gepind op digest, non-root, read-only, met healthchecks.

## Besluit

- Geen host-poorten behalve via de tunnel.
- Aparte test- en productiestack: test volgt `master`, productie volgt releases.
- Serverwerk gaat nooit als los commando in de chat maar als genummerd, idempotent script in `ops/servertaken/` met vaste commit-SHA en afvinklijst.
