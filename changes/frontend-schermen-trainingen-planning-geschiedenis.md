---
bump: minor
---

Eerste schermen van de nieuwe Vue-app, pixel-identiek aan de oude app: Trainingen, trainingseditor, Planning en Geschiedenis. Domeinlogica (training, statistiek, zones, coach, weer) staat nu in TypeScript, met golden-tests tegen de oude JavaScript. Lokale opslag gebruikt dezelfde `hl:`-sleutels en hetzelfde sync-contract, dus bestaande lokale data en nog niet gesyncte wijzigingen blijven behouden.
