# ADR 0027: samen lopen op verschillend niveau

- Status: aangenomen, deels vervangen door ADR 0032 (losse duotrainingen, tempo van de rustigste loper)
- Datum: 2026-12-26
- Aanleiding: Daniël wil samen blijven trainen met iemand die rustiger loopt; beiden moeten een goede prikkel krijgen.

## Besluit

- Een duotraining is een gewone training met de stappen van de snelste loper. De ander krijgt voor sommige stappen een eigen
  versie (`frontend/src/domain/duo.ts`), gevonden op de naam van de stap. Elke stap duurt voor beiden even lang, dus de
  telefoons lopen gelijk zonder verbinding.
- Beide telefoons starten op de eerstvolgende halve minuut van de klok. Er is geen koppeling tussen de telefoons nodig, ook
  niet in het bos zonder bereik.
- Wie de telefoon draagt (`duoRole`) en de 5 km-tijd van de rustigste loper staan alleen op dat toestel. De wedstrijdtijd in het
  gedeelde profiel is van één loper en geldt voor de snelste.
- Omkeren heeft een eigen geluid, omdat gesproken tekst niet vooraf in te plannen is en met het scherm uit kan wegvallen.
- `history.duo` (`fast` of `steady`, migratie 0028) bewaart wiens telefoon het loopje vastlegde. De gegevens zijn gedeeld
  (ADR 0011) en het is dezelfde training. Een record met `steady` staat daarom wel in de geschiedenis, maar telt niet mee in
  totalen, belasting en records en koppelt niet aan een Strava-activiteit.

## Gevolgen

- Pauzeert of slaat één telefoon een stap over, dan lopen ze niet meer gelijk. Het startscherm zegt dat erbij.
- De namen van de stappen zijn de sleutel naar de versie van de ander: niet wijzigen, wel aanvullen. Een zelf hernoemde stap is
  voor beiden hetzelfde.
- Duotrainingen hebben geen afstanden: de Apple Watch zou een stap dan op afstand afsluiten.
