---
bump: patch
---

Herstel "Naar Watch": de route `api/watch/<id>.workout` ontbrak in de nieuwe backend (404). Apple `.workout`-encoder naar PHP overgezet (byte-identiek aan de oude app), eigen trainingen komen uit de database, voorbeeldschema's sturen hun plan mee in de link.
