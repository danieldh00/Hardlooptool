# Workout tracker op het horloge

Connect IQ-app voor de Fenix 7 Pro en zijn varianten. Waarom en hoe het koppelen werkt: `docs/adr/0034-horloge-app.md`.

## Bouwen

1. Zet de Connect IQ SDK klaar en haal met de SDK Manager de apparaten uit `manifest.xml` op (vraagt een Garmin-login).
2. Maak één keer een sleutel. Bewaar hem buiten de repo:
   ```bash
   openssl genrsa -out key.pem 4096
   openssl pkcs8 -topk8 -inform PEM -outform DER -in key.pem -out key.der -nocrypt
   ```
3. Bouw. `SERVER_URL` is het adres van de app, zonder schuine streep aan het eind:
   ```bash
   SERVER_URL=https://voorbeeld.nl CIQ_SDK=/pad/naar/sdk CIQ_KEY=/pad/naar/key.der ./build.sh
   ```

De bestanden staan daarna in `build/`, één per type horloge.

## Installeren

Sluit het horloge met de kabel aan op een pc en kopieer het `.prg`-bestand van jouw type naar `GARMIN\Apps`. Koppel de kabel los
en open de app met START.

| Bestand | Horloge |
|---|---|
| `fenix7pro` | Fenix 7 Pro, 47 mm |
| `fenix7pronowifi` | Fenix 7 Pro, 47 mm zonder wifi |
| `fenix7spro` | Fenix 7S Pro, 42 mm |
| `fenix7xpro`, `fenix7xpronowifi` | Fenix 7X Pro, 51 mm, met en zonder wifi |
