---
bump: minor
---

Snellere eerste lading en menuklik in de Vue-app: de sessiecontrole, de code van het startscherm en de eerste synchronisatie starten tegelijk (drie netwerkrondes in plaats van vier), het startscherm en de sync-client worden vooraf geladen via `modulepreload`, de andere tabschermen worden op een rustig moment alvast opgehaald, en `index.html` bevat een app-shell-skelet met kopbalk en tabbalk. Uiterlijk ongewijzigd.
