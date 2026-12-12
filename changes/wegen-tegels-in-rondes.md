---
bump: patch
---

Routeplanner: bij een groot gebied (bv. 8 km) haalt de server de ontbrekende wegen-tegels binnen een tijdbudget van 35 s op en bewaart wat binnen is. De pagina vraagt opnieuw tot alles compleet is (met voortgang), in plaats van na 60 s te falen. Bij "Alleen verlicht" zonder passend rondje (bv. 20 km) toont de pagina automatisch de beste routes met "Liever verlicht" en legt dat uit. De foutmelding is eerlijker.
