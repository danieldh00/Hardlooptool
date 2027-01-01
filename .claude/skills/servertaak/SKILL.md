---
name: servertaak
description: Leg serverwerk vast als versiebeheerde servertaak met afvinklijst, in plaats van losse commando's. Gebruik voor alles wat op de server moet gebeuren.
---

# Servertaak

Claude voert nooit losse commando's uit op een server (vangrail `server-commands`). Serverwerk is een script dat draait vanaf
een vaste commit-SHA. Claude start het via de poort op de Proxmox-host (connector Servertaken), of Daniël doet dat (ADR 0035).

1. Maak `ops/servertaken/NNNN-<omschrijving>.sh` (volgend vrij nummer).
2. Opbouw van het script:
   - `#!/usr/bin/env bash` en `set -euo pipefail`
   - een kopblok met doel, vereisten, verwachte duur en hoe je het terugdraait
   - idempotent: twee keer draaien mag geen schade doen
   - controleert vooraf zijn aannames (juiste map, compose-project, vrije schijfruimte) en stopt anders
   - logt elke stap leesbaar
3. **Geen hostnamen, IP-adressen, gebruikersnamen of geheimen** in het script: de repo is publiek.
   Lees ze uit de serveromgeving (`/etc/...`-bestand of omgevingsvariabelen) en documenteer welke.
4. Zet de taak in `ops/servertaken.sh`: een id `NNN-<omschrijving>` in `TASKS`, `open_<id>` die op de server kijkt en niets
   verandert (0 = open, 1 = gedaan), en `run_<id>` die het script aanroept. Een gewijzigd bestand in `ops/` heeft geen eigen taak
   nodig: `001-ops-bijwerken` merkt dat zelf.
5. Alleen als de taak niets wist en terug te draaien is: een regel met de reden in `ops/zonder-akkoord.txt`. Anders wacht ze op
   een ja van Daniël.
6. Breid `ops/servertaken/tests/servertaken.test.sh` uit, en de tabellen in `ops/README.md`.
7. Na de merge: vraag de poort wat openstaat, leg Daniël in gewone taal voor wat zijn ja nodig heeft, start het en meld de afloop.
