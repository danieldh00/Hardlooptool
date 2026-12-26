# ADR 0027: trainingen per persoon uit een Apple Watch

Status: aanvaard (Daniël, 2026-12-26)

## Context

Daniël en Janita lopen samen. Hij neemt op met Garmin, zij draagt een Apple Watch die bij zijn iPhone hoort. Hij wil haar
trainingen en hartslag naast de zijne kunnen leggen, zonder externe koppeling, zonder kosten en met zo min mogelijk handelingen.
Een webapp mag Apple Gezondheid niet lezen, en voor een eigen iPhone-app is een betaald ontwikkelaarsaccount nodig.

## Besluit

- **Ophalen via de app Opdrachten van Apple.** Die mag Gezondheid lezen en een verzoek naar een adres sturen, en start vanzelf aan
  het einde van een work-out op de Watch. Hij stuurt hartslag en afstand van de laatste drie dagen als tekst naar
  `POST /api/people/receive`. Een tweede start bij het openen van een app vangt op dat Gezondheid dicht is zolang de iPhone
  vergrendeld is.
- **De server herkent de trainingen.** Tijdens een work-out meet de Watch om de paar seconden, daarbuiten om de paar minuten. Een
  aaneengesloten dichte reeks is dus een training. Dubbel sturen is zonder gevolg.
- **Eigen tabellen met een eigenaar.** `person_feeds` en `person_workouts` hebben een `user_id`. Dit is een uitzondering op ADR 0011:
  de gedeelde geschiedenis voedt het schema, de records en de statistiek van één loper, en daar horen trainingen van een ander niet in.
- **Delen is een keuze van de eigenaar.** Standaard ziet alleen de eigenaar de trainingen. De schakelaar "Mijn trainingen delen"
  laat het andere account meekijken; uitzetten werkt meteen. Alleen de eigenaar kan verwijderen.
- **Toegang met een eigen sleutel.** De sleutel kan alleen meetwaarden afleveren, niets lezen. De server bewaart alleen de hash en
  toont hem één keer. Een nieuwe sleutel maakt de oude ongeldig.

## Afgewezen

- Strava van de tweede persoon: het API-beleid staat alleen tonen aan de eigenaar zelf toe, bewaart hooguit zeven dagen en vraagt
  een betaald abonnement.
- Health Auto Export en andere betaalde apps: extra kosten en een externe partij.

## Gevolgen

- Er is geen route. Begin en einde kunnen een paar minuten afwijken, omdat de Watch na afloop nog even dicht blijft meten.
- Trainingen korter dan ongeveer tien minuten worden niet herkend.
- Een work-out die Daniël zelf met de Watch opneemt, komt ook bij het gekoppelde account; die kan daar worden verwijderd.
- De opdracht moet één keer met de hand worden gemaakt: een kant-en-klaar bestand vraagt ondertekening door Apple.
