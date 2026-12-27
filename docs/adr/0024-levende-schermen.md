# ADR 0024: levende schermen en een nieuwe vormgeving

Status: aanvaard (Daniël, 2026-12-24: "Maak maar" op het prototype)

## Context

De app wordt een Workout tracker voor alle sporten. Daniël wil geen simpele icoontjes, maar een vormgeving die verrast: een
atleet die echt beweegt, passend bij de gebruiker (man of vrouw). ADR 0012 (UI blijft visueel identiek) gold voor de
omzetting en is daarmee klaar.

## Besluit

- ADR 0012 vervalt. Thema A krijgt nieuwe kleuren; thema B en C blijven.
- De tekenmotor staat in `frontend/src/studio/`: landschappen op canvas (`engine.js`) en een 3D-atleet in WebGL
  (`body.js`, `athlete.bin`). Geen 3D-bibliotheek: die is groter dan de hele motor.
- `engine.js` en `body.js` zijn gewone JavaScript met een getypeerde voorkant (`*.d.ts`). De rest van de app gebruikt alleen
  `SceneStage`, `SportPicker` en `EffortBars`.
- Zonder WebGL tekent de motor de atleet in 2D. Bij "Beperk beweging" staat het beeld stil.
- Man of vrouw staat bij het account (`users.athlete`), niet in het gedeelde profiel (ADR 0011).
- De positie in de training blijft afgeleid van de klok. Het beeld leest alleen mee en kan uit (Instellingen, Signalen).

## Gevolgen

- Het model (1,5 MB) laadt los van de eerste lading en komt daarna uit de browsercache.
- Twee eigen lettertypen (samen ongeveer 85 KB), zelf gehost vanwege de CSP.
- Het 3D-model komt uit MakeHuman (CC0).

## Aanvulling 24 december 2026: kleuren

Daniël vindt het paars niet mooi. Thema A is nu donkerblauw met groen. De landschappen krijgen natuurlijke kleuren: groene heuvels en bomen, een bakstenen sportzaal. De naam van de app staat niet meer op schermen met een grote titel; de titel begint onder de statusbalk van de iPhone.

## Aanvulling 24 december 2026: het hoofd

Het half realistische gezicht viel af. Hoofd, haar, helm en badmuts zijn nu eigen vormen (uit afstandsvelden) op het bestaande lichaam; ogen, wenkbrauwen en mond worden getekend in de shader. Het model is 1,8 MB en wordt één keer geladen.

## Aanvulling 2026-12-24: de bouw van de persoon

- Lengte, beenlengte, geboortejaar en gewicht staan bij het account (`users.height_cm`, `inseam_cm`, `birth_year`,
  `weight_kg`), net als man of vrouw. Alles mag leeg blijven. Max- en rusthartslag blijven in het profiel van de Coach.
  Man of vrouw en geboortejaar mag ook invullen wie voor dit account de Apple Watch koppelt (ADR 0028).
- De tekenmotor rekent in lichaamseenheden waarin elk been even lang is; `studio/stature.ts` vertaalt dat naar meters.
  Alleen op Pas en bij de meetlat is de schaal echt; in de landschappen volgen alleen de verhoudingen.
- De grens voor een lage cadans schuift mee met de lengte (Burns e.a. 2019, half gewogen omdat het om 20 toplopers gaat).

## Aanvulling 2026-12-24: elk scherm in deze stijl

- Eén vormtaal in `main.css`: grote koppen, vlakken zonder randen, ronde knoppen, schakelaars in plaats van vinkjes, geel
  voor getallen die tellen en groen voor wat je kunt doen. De regenboog van stapkleuren is weg; een training is één silhouet
  (`EffortBars`) waarin het zwaarste deel oplicht.
- De naam van de app staat niet meer boven de schermen; op de iPhone ligt daar alleen een sluier achter de klok.
- Schermen zonder eigen tab openen vanuit Meer via levende tegels (`SceneTiles`); Plan opent met een lage scène (`ScreenScene`).
- Schema's, de trainingslijst en "Naar Watch" zijn per toestel uit te zetten (`showSchemas`, `showTrainings`, `showWatch`).
  Uit betekent nergens meer te zien; de gegevens en de voortgang blijven staan.
- Ja/nee-vragen lopen via `ask()` (`composables/useAsk.ts`) in een eigen venster met de handeling op de knop; het
  venster van de browser blijft alleen als terugval. Een ander scherm openen telt als nee.
- De stapkleuren in `KINDS` wijken af van de oude app; de vergelijkingstest met de oude code kijkt daarom niet naar kleur.

## Aanvulling 2026-12-27: de atleet leeft mee

- Op het Dashboard volgen tempo, houding en gezicht het vormcijfer (`domain/athlete-mood.ts`). Onder de 28, de grens van "Neem
  een rustdag", wandelt de atleet. Een korte nacht volgens het horloge telt mee in het vormcijfer en geeft zware oogleden. Zonder
  horloge werkt alles op de trainingen alleen.
- Kleding en landschap volgen het weer van dit moment (Open-Meteo), met dezelfde grenzen als het kledingadvies bij Plan. De
  plaats is die bij Weer, anders het startpunt van de routeplanner, anders de start van de laatste training met GPS. Er gaat een
  op twee decimalen afgeronde plaats naar buiten. Zonder weer loopt de atleet in korte broek.
- De mannelijke atleet is Daniël en loopt altijd met een zwart petje, ook bij vorst en ook in beeld op de telefoon van een ander.
  Daarom is het een vaste regel in de tekenmotor en geen instelling. De vrouwelijke atleet krijgt bij vorst een muts.
- Muts en petje zijn eigen vormen in `athlete.bin`, op dezelfde plek als de helm. Mouwen, tight en handschoenen tekent de shader.
