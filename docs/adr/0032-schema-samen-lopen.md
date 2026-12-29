# ADR 0032: het Souplesse-schema is een schema voor twee

- Status: aangenomen
- Datum: 2026-12-27
- Aanleiding: Daniël wil dat het Souplesse-schema zelf samen gelopen wordt, zonder losse duotrainingen ernaast, en dat het
  overzichtelijker wordt.

## Besluit

- **Elke training uit het Souplesse-schema en het schema op maat van de Coach is een training voor twee.** Na een vlot stuk keert de
  snelste om en gaat terug naar de ander, die rustig doorloopt. Het herstel duurt volgens de methode even lang als dezelfde afstand
  dribbelen, en dat is ruim genoeg om weer bij elkaar te komen.
- **De opgeslagen trainingen veranderen niet.** `stepsForRole` maakt de versie per loper pas bij het starten, op de naam van de stap.
  Voortgang, geplande dagen en eigen aanpassingen blijven daardoor staan, en er is geen omzetting van gegevens nodig.
- **De losse duotrainingen worden niet meer aangeboden.** `DUO_SESSIONS` blijft vindbaar voor wat al gelopen of gepland is.
- **Wie er meeloopt staat in het gedeelde profiel** (`profile.runners`, migratie 0032): twee namen en de 5 km-tijd van de rustigste
  loper. Een van beiden vult het in, voor allebei de telefoons. De naam van het account bepaalt van wie een telefoon is; op het
  startscherm van een training is dat te wijzigen.
- **Eén keer alleen lopen kan.** Dan gelden de opgeslagen stappen. Loopt de rustigste alleen, dan telt de training wel voor de
  voortgang van het schema en niet voor de totalen, want die zijn van de snelste (ADR 0027).
- **Minder tegelijk in beeld.** De eerste pagina toont de volgende training met per loper één regel. Het schema toont de week waarin
  je zit; de rest zit achter "Alle weken". De planning toont twee weken.

## Gevolgen

- De duur van een vlot stuk is voor beiden gelijk. De snelste loopt dus meer meters dan in de naam van de training staat, de ander
  soms minder.
- Een wisselduurloop is voor de snelste een rustige dag: het tempo is dat van de ander.
- Zijn er twee lopers ingevuld, dan krijgt ook de Apple Watch de stappen op tijd in plaats van op afstand. Anders lopen Watch en
  telefoon na een paar herhalingen uit elkaar.
- De wedstrijd van het schema op maat loopt ieder voor zich: geen keerpunten, en een blok dat lang genoeg is voor de rustigste.
- De namen van de stappen in `workout.ts` en `coach.ts` zijn de sleutel naar de versie voor twee. Een andere naam vraagt een regel in
  `duo.ts`; de test in `duo.spec.ts` controleert elke training.
