# Changelog

## 0.14.2

- **Routeplanner: wegen ophalen betrouwbaarder**: de app vraagt de drie OpenStreetMap-servers nu tegelijk en pakt de snelste, in plaats van na elkaar. Een overbelaste server houdt je niet meer op. Gaat er toch iets mis, dan staat in de melding welke stap en welke server en waarom (bijv. "HTTP 429"), in plaats van een algemene tekst.

## 0.14.1

- **Routeplanner**: geen uitstapjes meer die een straat inlopen en langs dezelfde weg terugkeren. Routes waarvan meer dan 2% dubbel gelopen wordt, vallen af; hergebruik van een wegdeel kost bij het uitrekenen veel meer, zodat de lus echt rond loopt. De afstand kan daardoor iets afwijken van je wens. De routekaart heeft nu zoomknoppen (＋ − ⤢), slepen, scrollwiel en een groot-scherm-knop; dubbel gelopen stukken staan in paars.

## 0.14.0

- **Routeplanner** (tab 🗺️ Route): maakt rondjes van je gewenste afstand vanaf een startadres (of 📍 je locatie), met **verlichting als hoofdcriterium** voor het donker. Kies *Alleen verlicht* (onverlichte paden en bospaden vallen af; woonstraten zonder lit-tag in OpenStreetMap tellen als verlicht), *Liever verlicht* of *Maakt niet uit*. Los daarvan zet je **Bospaden toestaan** aan of uit, en kies je *Drukke wegen mijden* en *Alleen verharde paden*. Je krijgt tot drie verschillende routes op een kaart, gekleurd per verlichting (bevestigd, aangenomen, donker), met afstand en aandeel verlicht. **⬇ GPX** geeft een bestand voor je (toekomstige) Garmin of een app als Strava en Komoot; *Delen* opent het deelmenu. De wegen komen gratis uit OpenStreetMap en de route wordt in de browser uitgerekend: er is niets op de server bij gekomen. Verlichting in OpenStreetMap is niet overal ingevuld; de uitkomst is een hulp, geen garantie.

## 0.13.0

- **Instellingen overzichtelijker**: geen lange lijst meer, maar een overzicht met vier groepen (Training, Koppelingen, Planning en meldingen, Account en data). Elk onderdeel heeft een eigen pagina met terugknop: Signalen en geluid, Weer, Strava, Apple Health import, Meldingen, Agenda (inclusief Microsoft 365), Wachtwoord en API-toegang, Exporteren naar Excel. Geen functie is verdwenen.

## 0.12.0

- **Strava-loopjes worden automatisch gekoppeld**: komt er een nieuw loopje binnen van Strava (via de webhook of bij het openen van de app) dat niet met de timer in de app ging, dan zet de server het meteen bij de voorgestelde training en vinkt die af in je schema. Het voorstel is hetzelfde als in het analysescherm: eerst een ingeplande training van het schema dat je volgt, dan de eerstvolgende die nog niet gedaan is, en zonder gevolgd schema de training die die dag gepland stond. Alleen loopjes van de laatste drie dagen, zodat oude loopjes je schema niet afvinken. Verkeerde training? Open het loopje en tik op **Ontkoppelen**: dan blijft het los en koppelt de app het niet opnieuw. Daarna kun je het met de hand aan een andere training koppelen.

## 0.11.0

- **Strava-loopje aan een training koppelen**: open een Strava-loopje (🔗 of 📊 in de geschiedenis), kies de training en tik op **✓ Koppelen en afvinken**. De training telt dan als gedaan in je schema (*x van 16 trainingen gedaan*), in het weekoverzicht en bij de planning, en de analyse gebruikt die training als plan. De keuzelijst stelt zelf een training voor: een ingeplande training van het schema dat je volgt, anders de eerstvolgende die nog niet gedaan is. Ook trainingen die die dag gepland stonden en je eigen trainingen staan erin. Verkeerd gekozen? **Ontkoppelen** zet het loopje weer los; het Strava-loopje zelf blijft staan.
- Weekoverzicht: een ingeplande training uit een schema telt nu ook als gedaan als het loopje bij het schema zelf hoort.
- Admin-API: contract 1.8.0, veld `activityId` in `history` (alleen lezen).

## 0.10.0

- **Kies welk schema je volgt**: tik bij een schema op **⭐ Dit schema volgen**. Dan staat alleen dat schema bovenaan het overzicht, en klappen de andere schema's en de voorbeelden in onder *Andere schema's en voorbeelden*. In de planning en bij *Deze week kiezen* zie je alleen nog de trainingen van dat schema, en de weekplanning stelt de volgende trainingen daaruit voor. Wisselen of stoppen kan altijd met één tik (*Niet meer volgen*). Een schema op maat van de Coach wordt automatisch het schema dat je volgt. De keuze staat in je profiel en geldt dus op al je toestellen.
- Admin-API: contract 1.7.0, veld `activeProgram` in `profile`.

## 0.9.4

- **Strava instellen in de app**: Client ID en Client Secret van je Strava-API-app vul je nu in bij Instellingen → Strava, in plaats van in de serverconfiguratie. Het secret wordt versleuteld in de database bewaard en nooit meer getoond. `STRAVA_CLIENT_ID`/`STRAVA_CLIENT_SECRET` werken nog als terugval. De verouderde verwijzing naar de add-on-opties is weg.

## 0.9.3

- Elke afspraak in de gezamenlijke agenda heeft nu een link **▶ Training openen in Hardlopen**, die meteen het startscherm van die training opent. Bestaande afspraken krijgen de link bij de volgende ronde (binnen een kwartier).

## 0.9.2

- **Souplesse-herstel over afstand**: in het schema *5 km sneller* en het
  schema op maat is het herstel nu even lang in **afstand** als het interval
  (200 m snel, 200 m herstel), zoals de Souplessemethode het voorschrijft,
  in plaats van even lang in tijd. Eerst ~20 s wandelen, dan heel rustig
  dribbelen. In tijd: 200 m ≈ 1:45, 400 m ≈ 3:30, 800 m ≈ 7:00. Bij
  1000 m-intervallen (schema op maat voor 10 km en halve marathon) is het
  herstel 800 m, zoals in de tabel van Lok. Op de
  Watch is de dribbelstap een doel op afstand. Trainingen in het schema op
  maat blijven onder 1,5 uur; je voortgang in het schema blijft staan.
  Al gekopieerde of ingeplande trainingen veranderen niet vanzelf: maak het
  schema op maat opnieuw of kopieer de training opnieuw.

## 0.9.1

- **Hersteld**: de app bleef hangen op "Laden…" sinds 0.9.0 door een
  syntaxfout in `app.js` (de Apple Health-import stond midden in een andere
  functie). Een nieuwe test controleert nu dat elk frontend-script geldig
  JavaScript is, zodat dit niet meer door CI komt.

## 0.9.0

- **Analyse per loopje** (📊 in de geschiedenis): grafiek van tempo en
  hartslag over je geplande stappen, per stap plan en werkelijk met
  oordeel, tips over tempoverval, gelijkmatigheid, hartslagherstel en
  ontkoppeling, en je snelste stukken. Werkt ook voor loopjes met de Watch
  die alleen in Strava staan: kies de training van die dag.
- De app haalt bij Strava ook **rondes en per-seconde data** op (8 nieuwste
  loopjes per keer, de rest bij openen). **Persoonlijke records** komen nu
  uit je snelste stukken binnen een loopje, met 400 m erbij.
- Lopen met de app legt de **echte stapgrenzen** vast (ook bij pauze,
  overslaan of terug), zodat de analyse precies weet wanneer welke stap was.
- **Automatisch bijwerken** via een Strava-webhook (Instellingen → Strava).
- **Apple Health importeren**: oude loopjes uit `export.zip`, gelezen op je
  telefoon; dubbele loopjes worden overgeslagen.
- Excel-export: nieuw blad **Intervallen** (per stap plan en werkelijk).
- Admin-API: contract 1.6.0, `GET /summary` met kerncijfers voor sensoren in
  Home Assistant; `activities` met `source` en `bestEfforts`.
- PostgreSQL (standalone): schema-update naar versie 5 (tabel
  `activity_streams`), gaat automatisch. Add-on: per-seconde data in
  `/data/streams/`.

## 0.8.0

- **Afgeschermd**: zonder inlog toont de app alleen nog het inlogscherm
  (geen trainingen, schema's of navigatie). Je gegevens zelf gingen al
  alleen na inloggen over de lijn; nu is ook de app zelf dicht.
- **Inloggen met je eigen wachtwoord**: stel het in onder *Instellingen →
  Wachtwoord* (eerste keer bevestigen met de toegangscode). De toegangscode
  blijft ook werken.
- **API-toegang beheren in de app**: *Instellingen → Koppelingen /
  API-toegang*. Tokens voor je dashboard aanmaken (lezen of lezen en
  schrijven), één keer tonen met kopieerknop, daarna alleen de hint
  (…abcd) met laatst gebruikt en laatst gesynct; roteren en intrekken.
  Geen `.env` of ssh meer nodig.
- Beveiligd met een apart **beheerderswachtwoord** (eerste keer instellen
  met de toegangscode); elke wijziging vraagt het opnieuw. Alleen hashes in
  de database; alles komt in een auditlog dat je in de app ziet.
- **Koppeling testen**: is de admin-API aan en bereikbaar, welke versie en
  collecties publiceert hij en wanneer synchroniseerde het dashboard.
- Admin-API-contract ongewijzigd (1.4.0). Tokens uit `ADMIN_TOKEN_READ` /
  `ADMIN_TOKEN_WRITE` blijven als terugval werken.
- Handleiding Cloudflare Access (service token + Service Auth) in
  `docs/cloudflare-access-admin-api.md`.

## 0.7.1

- **Agendakoppeling automatisch inrichten**, net als in Aquatech: vul het
  e-mailadres van de agenda in, log in met een Microsoft-code als beheerder,
  en de app maakt zelf de app-registratie, de machtiging en het geheim aan.
  Handmatig instellen kan nog onder *Handmatig instellen*.
- Instellingen toont tot wanneer het clientgeheim geldig is.

## 0.7.0

- **Pushmeldingen** (Instellingen → Meldingen): herinnering op een
  trainingsdag, en een waarschuwing als je belasting te snel oploopt. De
  server verstuurt ze, ook als de app dicht is. Op iPhone: app op het
  beginscherm, iOS 16.4+.
- **Zondagavond: welke dagen rennen jullie deze week?** De melding opent het
  nieuwe scherm *Deze week*: dagen aanvinken, tijd kiezen, en de app vult de
  volgende trainingen uit je schema in.
- **Gezamenlijke agenda via Microsoft 365**: geplande trainingen komen
  automatisch als afspraak in jullie agenda en lopen mee met de planning.
  *Deze week* toont per dag de afspraken die er al staan. Eenmalig een
  app-registratie nodig, zie de documentatie.
- Een geplande dag kan een tijdstip hebben (planning en agenda).

## 0.6.0

- **Progressie** (Geschiedenis → 📈 Progressie): voorspelde 5 km- en
  10 km-tijd uit je beste prestatie van de laatste 12 weken (of je
  wedstrijdtijd uit het profiel), persoonlijke records op 1, 3, 5 en 10 km
  en de halve marathon, en je tempo bij dezelfde hartslag per maand, met
  grafieken.
- Bij een loopje kun je nu **afstand en gemiddelde hartslag** invullen
  (direct na het lopen of via ✎ in de geschiedenis). De geschiedenis toont
  afstand, tempo en hartslag; het weekoverzicht telt de kilometers mee.
- **Loopje toevoegen** zonder de app, bijvoorbeeld een wedstrijd of
  parkrun.
- Tempo bij gelijke hartslag telt alleen gelijkmatige loopjes; intervallen
  met snelle stukken of wandelpauzes niet.
- Excel-export: afstand, tempo en hartslag in Geschiedenis, nieuwe bladen
  Records en Progressie. Admin-API: contract 1.5.0 (velden `distance`,
  `avgHr` in history).

## 0.5.2

- **Coach volgens de Souplessemethode.** Je niveau geeft nu Souplesse-
  tempo's (~200 m, ~400 m, ~800-1000 m) als doeltempo; de klassieke zones
  staan ingeklapt eronder.
- **Schema op maat = Souplesse**: standaard 2 trainingen per week (of 3),
  korte intervallen en om de week een wisselduurloop of ~800-1000 m, met
  herstel even lang als het interval en zonder lange langzame duurlopen.
  Bestaande schema's in je planning blijven ongewijzigd.
- Schema 5 km sneller: de nieuwe indeling van 2 per week heeft eigen
  id's, zodat een eerder gelopen training niet als een andere training
  wordt afgevinkt. Voortgang in het schema begint daardoor opnieuw; je
  gelopen trainingen blijven in de geschiedenis.
- Doeltempo per stap: nieuwe keuzes Souplesse ~200/400/800 m. Admin-API:
  contract 1.4.0 (extra waarden voor `target`).

## 0.5.1

- **Schema 5 km sneller (Souplessemethode): 2 trainingen per week** in
  plaats van 3. Training 1 = korte intervallen (om de week ~200 m en
  ~400 m), training 2 = om de week een wisselduurloop en ~800 m-intervallen;
  week 8 eindigt met de 5 km-test. Al gelopen derde trainingen blijven in
  je geschiedenis staan.
- **Automatisch bijwerken**: de app controleert bij terugkeer (en elke
  10 minuten) of er een nieuwe versie is en herlaadt dan vanzelf, behalve
  tijdens het lopen of bewerken. Geen oude versie meer uit de cache.

## 0.5.0

- **Strava-koppeling** (alleen lezen): je loopjes uit Strava komen in de
  geschiedenis met afstand, tempo en hartslag. Loopjes die alleen in Strava
  staan tellen mee in het weekoverzicht (nu ook met kilometers), de
  belasting en de Excel-export (nieuw tabblad *Strava*, kolom Kilometers bij
  Weken). Instellen: zie Documentatie > Strava; nieuwe opties
  `strava_client_id` en `strava_client_secret`.
- **Schoenen** met kilometerstand bij de Coach, met een seintje vanaf
  600 km en vervangadvies vanaf 800 km.
- PostgreSQL (standalone): schema-update naar versie 4 (tabel
  `activities`), gaat automatisch.
- Admin-API: contract 1.3.0, collectie `activities` (alleen-lezen).
- Instellingen: blok Account (synchroniseerknop, uitloggen, versie) weg;
  synchroniseren gaat automatisch. Alleen als je niet ingelogd of offline
  bent staat er een melding.

## 0.4.0

- **Nieuw tabblad Coach.** Vul een recente wedstrijdtijd in en je krijgt je
  trainingstempo's per zone (VDOT, naar Jack Daniels), voorspelde tijden op
  5 km tot marathon en, met je hartslag, hartslagzones.
- **Doeltempo per stap.** In de editor per stap een zone kiezen; tijdens het
  lopen staat het tempo in beeld en noemt de stem het.
- **Wedstrijddoel** met aftelkaart en voorspelde eindtijd op het
  startscherm.
- **Belasting en blessuresignalen**: belasting per week (RPE × minuten) en
  de verhouding met je gemiddelde (ACWR); waarschuwingen bij snel opbouwen,
  pijn of een te volle planning.
- **Schema op maat** voor 5 km, 10 km of halve marathon: in fases naar je
  wedstrijddatum, met herstelweken en afbouwen, direct in je planning.
- Je profiel synchroniseert tussen je toestellen. PostgreSQL (standalone):
  schema-update naar versie 3 (tabel `profile`), gaat automatisch.
- Admin-API: contract 1.2.0, collectie `profile`; stappen kunnen een
  `target` (doeltempo) hebben.

## 0.3.0

- **Loopdagboek.** Na elke training vul je in hoe zwaar het voelde (RPE
  1-10), of je ergens pijn had (plek en score) en een korte notitie. Later
  aanpassen kan met ✎ in de geschiedenis.
- **Weekoverzicht** bovenaan de geschiedenis: looptijd per week, geplande
  trainingen gedaan, gemiddelde RPE, pijnmeldingen en het aantal weken op
  rij dat je liep. Twee weken achter elkaar pijn geeft een rustadvies.
  Geplande dagen blijven daarvoor 8 weken bewaard.
- **Exporteren naar Excel**: geschiedenis, planning en weken in één
  `.xlsx`-bestand.
- **Agenda-abonnement** op je planning (iPhone, Outlook, Google, Home
  Assistant), elk uur bijgewerkt.
- **Weer bij je planning** via Open-Meteo, met kledingadvies voor vandaag en
  morgen. Plaats instellen onder Instellingen → Weer.
- **Loopscholing, kracht en mobiliteit**: nieuwe stapsoort *Oefening* en drie
  nieuwe voorbeeldtrainingen (Loopscholing (ABC), Kracht voor lopers,
  Mobiliteit na het lopen).
- Admin-API: contract 1.1.0, `history` heeft de velden `rpe`, `note`,
  `painArea` en `painLevel`.

## 0.2.1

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

## 0.2.0

- **Admin-API voor beheer vanuit een dashboard** (server-naar-server) onder
  `/api/admin/v1`: trainingen en geschiedenis ophalen, aanmaken, wijzigen en
  verwijderen, en de schema's met voortgang inzien. Zelfbeschrijvend via
  `/meta` en `openapi.json` (contract 1.0.0). Zie de documentatie, sectie
  "Admin-API".
- Twee nieuwe opties: `admin_token_read` en `admin_token_write` (minimaal 32
  tekens). Leeg = API uit.
- Wijzigingen via de API komen via de gewone synchronisatie op je telefoon.
- Elke schrijfactie op de admin-API komt in een auditlog
  (`/data/admin-audit.jsonl`), zonder inhoud.
- PostgreSQL (standalone): schema-update naar versie 2 (kolom `changed_at`),
  gaat automatisch bij het starten.

## 0.1.6

- **Ook los van Home Assistant te draaien**, met de data in PostgreSQL
  (`docker-compose.yml` in de repo, handleiding in
  `docs/standalone-apps01.md`). Inclusief importscript om de bestaande data
  uit de add-on over te zetten.
- Het HA-zijpaneel zonder code werkt alleen nog binnen de add-on; standalone
  is de toegangscode altijd nodig.
- Toegangscode kan ook uit een bestand komen (`ACCESS_CODE_FILE`).
- Teksten in de app noemen niet meer alleen Home Assistant.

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
