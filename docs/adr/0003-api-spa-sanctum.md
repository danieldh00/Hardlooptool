# ADR 0003: Eén origin: API en SPA met Sanctum-cookies

- Status: aangenomen
- Datum: 2026-12-10
- Besluit van: Daniël, 2026-12-10

## Context

Browser, nginx/Caddy `web` (SPA en proxy), `app` (PHP-FPM), `queue` en `scheduler`, PostgreSQL.

## Besluit

- Eén origin: `web` serveert de SPA en proxyt `/api`, `/sanctum` en `/up` naar Laravel.
- Sanctum in SPA-modus (sessiecookie plus CSRF), geen bearer-tokens voor de browser.
- De admin-API (`/api/admin/v1`, contract 1.8.0) krijgt in fase 2 eigen bearer-tokens, los van de SPA-sessie.
