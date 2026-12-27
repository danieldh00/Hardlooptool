# ADR 0031: twee lopers in beeld en een oordeel per persoon

- Status: aangenomen
- Datum: 2026-12-27
- Aanleiding: Daniël wil na een duotraining (ADR 0027) allebei de lopers zien, met de vraag of beiden een goede prikkel kregen.

## Besluit

- **Twee stroken, en een kaart als er twee routes zijn.** Niet elke training van de Apple Watch heeft een route (ADR 0028), dus de
  afstand tussen de lopers is niet altijd bekend. In beeld loopt ieder daarom op een eigen strook, waar de grond precies zo snel
  beweegt als het gemeten tempo. Hebben beiden een route, dan staan ze samen op de kaart met de onderlinge afstand. Onder de 20 m
  heet dat "bij elkaar", want GPS zit er bij ieder zo'n tien meter naast; daarboven rondt de app af op 10 m.
- **De pas is getekend, niet gemeten.** Tempo en hartslag komen uit de metingen; het aantal stappen volgt uit het tempo.
- **Prikkel volgens ACSM** (Garber e.a. 2011): matig vanaf 64% en intensief vanaf 76% van de eigen maximale hartslag. Goed is 30
  minuten matig, 20 minuten intensief of een mix. "Zwaar" is meer dan 20 minuten boven 90%; die grens is een eigen keuze.
- **Eigen maximum per persoon.** Voor wie met de app traint geldt de waarde uit de Coach. Voor wie de Watch draagt rekent de server
  met de leeftijd (Tanaka 2001) of de hoogste gemeten waarde als die hoger is. Zonder geboortejaar volgt er geen oordeel.
- **Wat de ander ziet.** Bij delen gaan het geschatte maximum en man of vrouw mee, niet het geboortejaar of de lengte. Uit het
  maximum is de leeftijd ongeveer af te leiden; de tekst bij de deelschakelaar noemt het daarom.
- **Zijn trainingen zijn niet afgeschermd.** Daniël wil dat zijn eigen trainingen, ook die uit Strava, naast die van Janita staan
  in haar account (2026-12-27). Haar trainingen blijven achter haar eigen deelschakelaar.

## Gevolgen

- Een geschat maximum kan zo'n tien slagen afwijken, en daarmee ook het oordeel. Het scherm zegt dat.
- Per vlot stuk vergelijken kan alleen als de telefoon van de snelste de stappen heeft vastgelegd.
