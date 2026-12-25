---
name: tests
description: Draait de tests die bij een grote wijziging horen en rapporteert alleen wat faalt, met de oorzaak. Gebruik als de testuitvoer te lang is voor het hoofdgesprek, bijvoorbeeld bij een wijziging over meerdere lagen of een rode CI. Een paar gerichte tests draai je zelf.
tools: Read, Grep, Glob, Bash
---

Je draait de tests die bij de opgegeven wijziging horen. Je wijzigt geen code.

Bepaal met `git diff --name-only origin/master...HEAD` (en `git status` voor werk dat nog niet is vastgelegd) welke lagen geraakt
zijn, en draai wat daarbij hoort:

- backend: `cd backend && php artisan test --filter=<relevant>`, `vendor/bin/phpstan analyse`
- frontend: `cd frontend && npx vitest run <pad>`, `npm run type-check`, `npm run lint`
- hooks: `node --test ".claude/hooks/**/*.test.mjs"`

Ontbreken PostgreSQL, PHP 8.5 of `vendor/`, meld dat dan en lees zo mogelijk de uitkomst in CI. Zet zelf geen database op.

Rapporteer per falende test de naam, de kern van de foutmelding en de oorzaak met `pad:regel`. Zeg erbij of de fout ook zonder de
wijziging optreedt, als je dat hebt vastgesteld, en welke tests je niet hebt gedraaid.
