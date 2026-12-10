---
name: servertaak
description: Leg serverwerk vast als versiebeheerde servertaak met afvinklijst, in plaats van losse commando's. Gebruik voor alles wat op de server moet gebeuren.
---

# Servertaak

Claude voert nooit zelf commando's uit op een server (vangrail `server-commands`). Serverwerk wordt een
servertaak die Daniël op de server draait vanaf een vaste commit-SHA.

1. Maak `ops/servertaken/NNNN-<omschrijving>.sh` (volgend vrij nummer).
2. Opbouw van het script:
   - `#!/usr/bin/env bash` en `set -euo pipefail`
   - een kopblok met doel, vereisten, verwachte duur en hoe je het terugdraait
   - idempotent: twee keer draaien mag geen schade doen
   - controleert vooraf zijn aannames (juiste map, compose-project, vrije schijfruimte) en stopt anders
   - logt elke stap leesbaar
3. **Geen hostnamen, IP-adressen, gebruikersnamen of geheimen** in het script: de repo is publiek.
   Lees ze uit de serveromgeving (`/etc/...`-bestand of omgevingsvariabelen) en documenteer welke.
4. Voeg de taak toe aan de afvinklijst in `ops/servertaken/README.md` (en later in de app) met:
   nummer, doel, commit-SHA om te draaien, en de controle achteraf.
5. Geef Daniël in de PR de exacte aanroep, bijvoorbeeld:
   `git -C /opt/<project> fetch && git -C /opt/<project> checkout <sha> && ops/servertaken/NNNN-....sh`
