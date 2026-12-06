# Changelog

## 0.1.6

- **Proef: trainingen naar de Apple Watch.** Elke training heeft een knop
  **⌚ Naar Watch**: die downloadt de training als Apple-workout. Open het
  bestand op je iPhone en bewaar het; daarna staat hij in de Workout-app op
  je Watch (bij de aangepaste trainingen) en leidt de Watch je zelf door de
  intervallen. Dit gebruikt een bestandsformaat dat Apple niet documenteert
  en kan na een iOS-update stoppen met werken.
- **Afstand per stap.** In de editor kun je bij een stap een afstand in
  meters invullen. Op de Watch eindigt die stap dan op afstand in plaats van
  op tijd. In de app zelf loopt de stap nog steeds op de ingestelde tijd.
  De intervallen van het schema "5 km sneller" hebben hun afstand (200, 400,
  800 m) al.
- **Planning.** Nieuw tabblad waar je trainingen op een dag inplant en ze
  vooruit naar de Watch stuurt. Een voorbeeld of schematraining komt daarbij
  als kopie bij "Mijn trainingen" te staan.

## 0.1.5

- Beveiligingsupdate: onderliggende webserver-onderdelen bijgewerkt
  (body-parser 1.20.9, qs 6.16.2) tegen een recent gemeld
  denial-of-service-lek.

## 0.1.4

- **Nieuw schema: 5 km sneller (Souplessemethode).** 8 weken, 3 trainingen
  per week, naar de methode van Klaas Lok uit *Het duurloopmisverstand*: geen
  lange langzame duurlopen, maar korte intervallen (~200, ~400 en ~800 m)
  snel maar ontspannen, met een herstel dat even lang duurt als het interval
  (eerst even wandelen, dan dribbelen). Om de week een wisselduurloop met
  korte versnellingen; in week 8 een 5 km testloop.
- Het startscherm van een training toont nu de uitleg en techniektips.
- Schematrainingen staan in de lijst met een korte samenvatting.

## 0.1.3

- **Klaar voor Intel/AMD (amd64) én Raspberry Pi (arm64).** De add-on wordt
  nu bij elke wijziging automatisch voor beide architecturen gebouwd en
  getest, zodat een verhuizing van Home Assistant naar bijvoorbeeld een
  Proxmox-server zonder aanpassingen werkt.
- Onderliggend bijgewerkt naar Node.js 22 (Node 20 krijgt geen
  beveiligingsupdates meer).

## 0.1.2

- **Nieuw schema: Van 0 naar 5 km.** 10 weken, 2 trainingen per week: van
  1 minuut lopen / 2 minuten wandelen × 8 naar 5 km rustig. Elke training
  begint met 5 minuten stevig wandelen en eindigt met 5 minuten rustig
  wandelen.
- Het schema houdt bij welke trainingen je hebt afgerond (✅) en zet de
  volgende training bovenaan klaar met één Start-knop.
- Elke schematraining is ook te kopiëren en aan te passen (✎).

## 0.1.1

- De add-on start nu ook zonder ingevulde toegangscode (dan werkt alleen
  het Home Assistant-zijpaneel, tot je `access_code` invult).

## 0.1.0

- **Eerste versie.** Maak hardlooptrainingen met stappen (warming-up,
  hardlopen, snel, rustig dribbelen, wandelen, rust, cooling-down) en
  herhaalblokken ("8 × 1 minuut lopen, 1,5 minuut wandelen").
- **Loopscherm met automatische timers**: grote aftelklok, kleur per soort
  stap, wat er hierna komt, ronde X van Y en de totale voortgang. Je hoeft
  onderweg niets aan te raken.
- **Signalen**: 3-2-1-piepjes voor elke wissel, een lange piep bij de start
  van een nieuwe stap, een gesproken aankondiging ("Wandelen, 1 minuut en 30
  seconden, ronde 3 van 8") en trillen (Android). Optioneel een dubbel
  piepje halverwege.
- **Werkt met het scherm uit**: de piepjes worden vooraf ingepland in de
  audioklok, en bediening kan via het vergrendelscherm of de knoppen van je
  oordopjes (volgende/vorige stap, pauze).
- **Voorbeeldschema's** (Start to Run, intervallen, piramide, tempoloop) om
  te kopiëren en aan te passen.
- **Geschiedenis** van je gelopen trainingen met een weekoverzicht.
- **Offline en op meerdere toestellen**: alles staat lokaal en synchroniseert
  met de add-on zodra er verbinding is.
