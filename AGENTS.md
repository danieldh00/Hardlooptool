# AGENTS.md

Instructies voor andere AI-tools. Inhoud gelijk aan CLAUDE.md; bij verschil wint CLAUDE.md.

Hardlooptool: PWA voor hardlooptrainingen met automatische timers. Bezig met omzetting van `hardlopen/` (Node, vanilla JS)
naar `backend/` (Laravel 13, PHP 8.5, JSON-API) en `frontend/` (Vue 3, TypeScript strict). Zie `docs/adr/0002-omzetting-laravel-vue.md`.

- De UI moet visueel identiek blijven (ADR 0012).
- Nieuwe stack: PostgreSQL overal, uuid, timestamptz, FormRequests, PHPStan max, vue-tsc strict, Zod voor API-antwoorden.
- Nooit direct naar `master`; elke app-PR heeft een fragment in `changes/`; versies alleen via de release-workflow.
- Geen hostnamen, IP-adressen of secrets in de repo.
- Details: `CLAUDE.md`, `backend/CLAUDE.md`, `frontend/CLAUDE.md`, `docs/WERKWIJZE.md`.
