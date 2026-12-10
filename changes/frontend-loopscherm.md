---
bump: minor
---

Loopscherm in de nieuwe Vue-app: startscherm, lopen (piepjes, spraak, trillen, pauze/vorige/volgende, wake lock, mediabediening) en afrondscherm met dagboek. Loop-engine en audio zijn naar TypeScript overgezet, met golden-tests tegen de oude `runner.js`. Pixel-identiek aan de oude app voor alle vier de toestanden; lopende training in `hl:activeRun` blijft werken.
