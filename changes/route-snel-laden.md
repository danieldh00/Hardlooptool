---
bump: patch
---

Routes maken wacht niet meer op een koude of trage wegenkaart van de server: de pagina vraagt na 4 seconden, bij "nog bezig" of bij een fout ook direct OpenStreetMap en gebruikt het eerste antwoord, terwijl de server zijn cache verder vult. Eén tegel die blijft falen blokkeert de andere tegels niet meer, en een hangend verzoek stopt na 75 seconden.
