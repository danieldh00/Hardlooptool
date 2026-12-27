# ADR 0028: trainingen per persoon uit een Apple Watch

Status: aanvaard (Daniël, 2026-12-26)

## Context

Daniël en Janita lopen samen. Hij neemt op met Garmin, zij draagt een Apple Watch die bij zijn iPhone hoort. Hij wil haar
trainingen en hartslag naast de zijne kunnen leggen, zonder externe koppeling, zonder kosten en met zo min mogelijk handelingen.
Een webapp mag Apple Gezondheid niet lezen, en voor een eigen iPhone-app is een betaald ontwikkelaarsaccount nodig.

## Besluit

- **Ophalen via de app Opdrachten van Apple.** Die start vanzelf aan het einde van een work-out op de Watch en kan een bestand naar
  een adres sturen. Een tweede start bij het openen van een app vangt op dat Gezondheid dicht is zolang de iPhone vergrendeld is.
- **WorkoutGPX maakt het bestand.** Opdrachten kan de route zelf niet uit Gezondheid halen. Deze gratis app heeft er een taak voor en
  levert GPX met tijd, plek, hoogte en hartslag. Hij heeft geen account en verzamelt volgens de App Store geen gegevens. Daniël koos
  hiervoor op 2026-12-27, toen hij ook de route wilde. De server leest elk GPX-bestand met tijden en hartslag, dus een andere app kan
  hem vervangen.
- **Losse metingen kunnen ook.** Stuurt de opdracht hartslag en afstand als tekst, dan herkent de server de trainingen aan de dichte
  reeks metingen. Een versie met route gaat voor op een versie zonder. Dubbel sturen is zonder gevolg.
- **Eigen tabellen met een eigenaar.** `person_feeds` en `person_workouts` hebben een `user_id`. Dit is een uitzondering op ADR 0011:
  de gedeelde geschiedenis voedt het schema, de records en de statistiek van één loper, en daar horen trainingen van een ander niet in.
- **Delen is een keuze van de eigenaar.** Standaard ziet alleen de eigenaar de trainingen. De schakelaar "Mijn trainingen delen"
  laat het andere account meekijken; uitzetten werkt meteen. Alleen de eigenaar kan verwijderen.
- **Toegang met een eigen sleutel.** De sleutel kan alleen meetwaarden afleveren, niets lezen. De server bewaart alleen de hash en
  toont hem één keer. Een nieuwe sleutel maakt de oude ongeldig.

## Afgewezen

- Strava van de tweede persoon: het API-beleid staat alleen tonen aan de eigenaar zelf toe, bewaart hooguit zeven dagen en vraagt
  een betaald abonnement.
- Health Auto Export en andere betaalde apps: extra kosten.
- De route met een tweede telefoon opnemen: Daniël wil dat niet.

## Gevolgen

- Een training zonder GPS, bijvoorbeeld binnen, komt via WorkoutGPX niet binnen.
- Alleen de laatste training wordt gestuurd. Twee trainingen met een vergrendelde iPhone ertussen leveren dus alleen de tweede op.
- Bij losse metingen is er geen route, wijken begin en einde een paar minuten af en telt een training pas vanaf tien minuten.
- Een work-out die Daniël zelf met de Watch opneemt, komt ook bij het gekoppelde account; die kan daar worden verwijderd.
- De opdracht moet één keer met de hand worden gemaakt: een kant-en-klaar bestand vraagt ondertekening door Apple.
