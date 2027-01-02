# ADR 0035: Servertaken starten via de poort van Daniël

Datum: 2027-01-01. Status: geaccepteerd.

## Context

Daniël draaide elke servertaak zelf, met een commando op de server. Hij wil dat Claude dat kan doen. Op de Proxmox-host staat
daarvoor een poort met vaste acties: bekijken, tonen wat openstaat, en starten. Een shell zit er niet bij. De poort vraagt van
een project één script dat kan zeggen wat er openstaat. Deze repo had alleen losse, genummerde scripts.

## Besluit

- `ops/servertaken.sh` is de ingang, met de acties `status`, `openstaand-check` (exitcode 10 en regels `  - NNN-naam` als er iets
  openstaat) en `openstaand-run`. De losse servertaken blijven bestaan; het script roept ze aan.
- Een taak staat open als de server dat zegt. Elke taak heeft een controle die alleen leest. Er is geen lijst met gedane taken
  op de server, dus ook wat iemand met de hand deed telt mee.
- Taak `001-ops-bijwerken`: een stack gebruikt een oudere `ops/` dan de commit. Ze draait servertaak 0003 en gaat nooit terug
  naar een oudere commit. Mislukt het halverwege, dan blijft ze openstaan. Een stack op kanaal `master` doet dit zelf en telt niet mee.
- Taak `002-bijwerken-vanuit-de-app`: de timer van "Nu bijwerken" (servertaak 0011) staat uit.
- De poort neemt alleen een commit die via een PR op `master` staat en waarvan beide Claude-reviews groen zijn.
- `ops/zonder-akkoord.txt` noemt de taken die Claude zonder vraag vooraf mag starten. Taak 001 staat er niet in, omdat ze de
  nieuwste images installeert en migraties kan draaien. Alles wat er niet in staat, wacht op een ja van Daniël.

## Overwogen

- Een lijst met gedane taken op de server: loopt uit de pas zodra iemand een taak met de hand draait, en een wijziging in `ops/`
  zou elke keer een nieuwe taak vragen.
- De genummerde scripts zelf als lijst: de meeste vragen argumenten of draaien al via een timer.

## Gevolgen

- Nieuw serverwerk krijgt naast zijn script een taak in `ops/servertaken.sh`, anders ziet de poort het niet.
- De vangrail `server-commands` blijft: Claude gebruikt geen ssh of andere losse servercommando's.
- De checks `review` en `security` worden rood bij een blokkerende bevinding en als de review geen uitkomst geeft. De poort ziet
  alleen de kleur van de check.
- De poort zelf staat niet in deze repo. Daniël installeert hem en bepaalt welke projecten mogen.
