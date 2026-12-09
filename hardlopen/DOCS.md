# Hardlopen

Maak je hardlooptrainingen vooraf en laat je tijdens het lopen leiden door
piepjes en een stem — geen stopwatch meer waar je steeds op moet klikken.

## Installatie

1. Vul onder **Configuratie** een `access_code` in (een wachtwoord naar
   keuze). Die heb je nodig om de app buiten Home Assistant om te openen,
   bijvoorbeeld op je telefoon via `https://hardlopen.den-hollander.com`.
2. Start de add-on.
3. Open de app via het **Hardlopen**-paneel in het HA-zijmenu (geen code
   nodig), of via de tunnel-URL en log daar één keer in met de code.
   Het toestel onthoudt de inlog een jaar. Wijzig je de code, dan moeten alle
   toestellen opnieuw inloggen.

   Gebruik een **unieke, willekeurige code** (bv. uit je wachtwoordmanager).
   Home Assistant controleert wachtwoordvelden tegen de datalek-database van
   Have I Been Pwned; een bekende of eerder gelekte code geeft de
   reparatiemelding "Onveilige wachtwoorden aangetroffen in de configuratie
   van de app".

## Op je telefoon zetten

Open `https://hardlopen.den-hollander.com` in Safari (iPhone) of Chrome
(Android) en kies **Deel → Zet op beginscherm** (iPhone) of **App
installeren** (Android). De app werkt daarna ook zonder bereik.

## Cloudflare-tunnel

De app luistert op poort 3200. In de Cloudflared-add-on staat daarvoor bij
`additional_hosts`:

```yaml
- hostname: hardlopen.den-hollander.com
  service: http://<slug-met-streepjes>-hardlopen:3200
```

`<slug-met-streepjes>` is de slug van deze add-on met `_` vervangen door `-`
(bv. `a1b2c3d4-hardlopen`).

## Trainingen maken

- Een training bestaat uit **stappen** (soort + duur + optionele eigen
  omschrijving) en **herhaalblokken** (een reeks stappen die X keer
  herhaald wordt).
- De gekleurde balk laat de opbouw van de hele training zien.
- **Schema "Van 0 naar 5 km"**: 10 weken met 2 trainingen per week. De
  volgende training staat bovenaan klaar; afgeronde trainingen krijgen een
  ✅ (een gestopte training telt niet mee). Bij de laatste training (5 km)
  duurt het loopblok 40 minuten: ben je eerder bij 5 km, tik dan op ⏭.
- **Schema "5 km sneller (Souplessemethode)"**: 8 weken, 2 trainingen per
  week, naar Klaas Lok (*Het duurloopmisverstand*). Training 1 is korte
  intervallen (om de week ~200 m en ~400 m), training 2 afwisselend een
  wisselduurloop of ~800 m-intervallen; week 8 eindigt met een 5 km testloop. Snel maar
  **ontspannen** lopen staat centraal: verzuren of voluit gaan is niet de
  bedoeling. De app rekent in tijd: de intervallen zijn afgestemd op
  ongeveer 35 minuten op de 5 km (200 m ≈ 1 min, 400 m ≈ 2 min,
  800 m ≈ 4 min). Ben je sneller of langzamer, kopieer de training dan met ✎
  en pas de duur aan. Houd minstens één rustdag tussen de trainingen.
- Onder **Voorbeelden** staan kant-en-klare schema's; "Kopiëren en
  aanpassen" maakt er een eigen training van.
- **Loopscholing, kracht en mobiliteit**: de stapsoort **Oefening** is voor
  alles wat geen hardlopen is. Bij de voorbeelden staan *Loopscholing (ABC)*,
  *Kracht voor lopers* en *Mobiliteit na het lopen*, met uitleg per oefening.

## Na het lopen: loopdagboek

- Na elke training (vanaf 30 seconden) vraagt de app **hoe zwaar het
  voelde** (RPE, 1 = heel licht tot 10 = maximaal), of je **pijn of
  klachten** had (plek en score 1-10) en een korte **notitie**. Overslaan
  mag; later invullen of aanpassen kan met ✎ in de geschiedenis.
- **Weekoverzicht** (bovenaan Geschiedenis): per week de looptijd, het aantal
  loopjes, hoeveel geplande trainingen je hebt gedaan, de gemiddelde RPE en
  hoe vaak je pijn meldde. Meld je twee weken achter elkaar pijn, dan geeft
  de app een rustadvies (geen diagnose).
- Een geplande training telt als gedaan als je **die training op die dag**
  loopt (bijv. via ▶ in de planning). Geplande dagen blijven 8 weken staan.

## Coach: niveau, doel en schema op maat

Tabblad **🎯 Coach**:

- **Mijn niveau**: vul een recente wedstrijd of tijdrit in (liefst 5 of
  10 km, voluit gelopen). De app berekent je **VDOT** en daaruit je
  **Souplesse-tempo's** (Klaas Lok): ~200 m rond je 3 km-tempo, ~400 m
  tussen je 10 en 5 km-tempo, ~800-1000 m rond je 10 km-tempo, plus rustig
  tempo en voorspelde tijden op 5 km tot marathon. De klassieke zones
  (Daniels) staan ingeklapt eronder. Met maximale en rusthartslag krijg je ook hartslagzones
  (Karvonen). Is je racetijd ouder dan 4 maanden, dan vraagt de app om een
  nieuwe tijdrit.
- **Doeltempo per stap**: in de editor kies je per stap 🎯 een zone. Tijdens
  het lopen staat het tempo onder de stap en noemt de stem het mee ("tempo 4
  minuut 50 per kilometer"). De training bewaart alleen de zone, dus de
  tempo's schuiven mee als je een snellere tijd invult.
- **Wedstrijddoel**: naam, afstand, datum en eventueel een streeftijd. Op het
  startscherm staat een aftelkaart met je voorspelde tijd; in de laatste
  twee weken een tip over afbouwen.
- **Belasting**: per loopje RPE × minuten. De verhouding van de afgelopen
  week tot je gemiddelde van 4 weken (ACWR) staat ook in het weekoverzicht.
  Boven 1,3 of bij pijn (ernstig, of twee keer op dezelfde plek) toont de
  app een waarschuwing op het startscherm, de planning en de Coach-pagina;
  ook als je de komende week veel meer hebt gepland dan je gewend bent.
  Loopjes zonder RPE tellen als 5.
- **Schema op maat** volgens de Souplessemethode (5 km, 10 km, halve
  marathon; 4-24 weken vooruit, 2 of 3 dagen per week, standaard 2): korte
  intervallen (om de week ~200 en ~400 m) en om de week een wisselduurloop
  of ~800-1000 m-intervallen, herstel over dezelfde afstand als het interval (200 m snel, 200 m wandelen en dribbelen), geen lange
  langzame duurlopen en max ~1,5 uur. Het aantal herhalingen loopt op in
  fases (basis, opbouw, wedstrijdspecifiek, afbouwen), elke 4e week
  rustiger, in de wedstrijdweek alleen 6 × 200 m en de dag voor de
  wedstrijd rust. Bekijk eerst het **Voorbeeld**; **Inplannen** zet
  alle trainingen in je planning (niet bij "Mijn trainingen"). Onder *Mijn
  schema's* zie je de voortgang en kun je een schema weer verwijderen.

## Exporteren naar Excel

**Geschiedenis → 📊 Excel** (of Instellingen → Exporteren) downloadt een
`.xlsx` met drie tabbladen: *Geschiedenis* (alle loopjes met RPE, pijn en
notitie), *Planning* (met status gedaan/niet gedaan/gepland) en *Weken*.
De app synchroniseert eerst, zodat alles erin staat. Tijden staan in de
tijdzone `Europe/Amsterdam` (standalone aan te passen met `APP_TIMEZONE`).

## Agenda en weer

- **Agenda**: onder Instellingen → Agenda staat een link (`webcal://…`) om je
  planning als agenda te abonneren in iPhone, Outlook of Google Agenda, of
  als kalender in Home Assistant (integratie *Remote Calendar*). De agenda
  wordt elk uur bijgewerkt; een gelopen training krijgt ✅. De link bevat een
  geheim token: iedereen met de link ziet je planning (alleen-lezen). Een
  nieuwe link maak je door de sessiesleutel te vernieuwen (add-on:
  `/data/session-secret` verwijderen en herstarten; standalone:
  `docker compose exec db psql -U hardlopen -c "DELETE FROM app_meta WHERE key = 'session_secret'"`
  en `docker compose restart app`); daarmee log je ook op alle toestellen uit.
  Via het Home Assistant-zijpaneel is de link niet te zien: een agenda-app
  kan niet via Home Assistant inloggen, open de app daarvoor via de tunnel.
- **Weer**: stel onder Instellingen → Weer een plaats in (of gebruik je
  locatie, afgerond op ~1 km). De planning toont dan bij trainingen in de
  komende 16 dagen de verwachting, en voor vandaag en morgen een
  kledingadvies. Bron: [Open-Meteo](https://open-meteo.com) (gratis, zonder
  account); je telefoon haalt het weer zelf op, de server niet.

## Weekplanning en meldingen

- **Deze week** (Planning → *📅 Deze week kiezen*, of via de melding op
  zondagavond): vink de dagen aan waarop je loopt en kies een tijd. De app
  stelt de volgende trainingen uit het schema voor waar je mee bezig bent
  (anders *5 km sneller*); per dag kun je een andere training kiezen. Is de
  gezamenlijke agenda gekoppeld, dan zie je per dag de afspraken die er al
  staan. Op zondag gaat het scherm over de komende week, anders over de
  lopende; met ‹ › blader je.
- **Meldingen** (Instellingen → Meldingen → *Meldingen aanzetten*, per
  toestel):
  - herinnering op een trainingsdag (standaard 08:00), met naam en tijd;
  - zondagavond (standaard 19:00): *Welke dagen rennen jullie deze week?*,
    tikken opent *Deze week*;
  - waarschuwing als je belasting te snel oploopt (belasting deze week
    > 1,3× je gemiddelde, of veel meer gepland dan je gewend bent), hooguit
    eens per week per soort.
  De server verstuurt de meldingen (Web Push, gratis), ook als de app dicht
  is. Op iPhone werkt dat alleen als de app **op het beginscherm** staat
  (iOS 16.4+): open de app daar en zet meldingen aan. Tijden en keuzes
  gelden voor alle toestellen; een partner kan de app met dezelfde
  toegangscode installeren en krijgt dan dezelfde meldingen.

## Gezamenlijke agenda (Microsoft 365)

Geplande trainingen komen automatisch als afspraak in een Microsoft
365-agenda, bijvoorbeeld de agenda van een gedeeld account. Met een tijd
wordt het een afspraak van de duur van de training (afgerond op een
kwartier, *bezet*), zonder tijd een hele-dag-afspraak (*vrij*). Verplaatsen
of uit de planning halen werkt de agenda bij (binnen een paar seconden na
synchroniseren, en elk kwartier); een gelopen training krijgt ✅. De app
wijzigt alleen afspraken die hij zelf heeft gemaakt; afspraken uit het
verleden blijven staan.

**Automatisch instellen** (aanbevolen, zoals in Aquatech): Instellingen →
*Gezamenlijke agenda* → e-mailadres van de agenda invullen → *Inrichten met
Microsoft*. Open de getoonde link, vul de code in en log in met een
**globale beheerder** van jullie Microsoft 365. De app maakt dan zelf de
app-registratie *Hardlopen agenda* aan, met de toepassingsmachtiging
Calendars.ReadWrite en een clientgeheim van 24 maanden. De inlog van de
beheerder wordt alleen hiervoor gebruikt en niet bewaard. De machtiging
geldt voor alle mailboxen in de tenant; beperken tot de gedeelde mailbox
kan met stap 3 hieronder (alleen de PowerShell-regels; daarna in Entra de
Graph-machtiging van de app weghalen). De eerste afspraken verschijnen na
ongeveer een minuut. Opnieuw inrichten (bv. als het geheim bijna verloopt)
maakt een nieuw geheim voor dezelfde app.

Handmatig instellen (beheerder van de Microsoft 365-tenant):

1. [Entra-beheercentrum](https://entra.microsoft.com) → *Identiteit →
   Toepassingen → App-registraties → Nieuwe registratie*. Naam bv.
   *Hardlopen agenda*, alleen deze organisatie, geen omleidings-URI.
2. *Certificaten en geheimen → Nieuw clientgeheim* (24 maanden). Kopieer de
   **waarde**. Noteer op *Overzicht* de **Toepassings-id (client)** en de
   **Map-id (tenant)**.
3. Toegang geven tot **alleen de gedeelde mailbox** (aanbevolen), in
   Exchange Online PowerShell (`Install-Module ExchangeOnlineManagement`):
   ```powershell
   Connect-ExchangeOnline
   # Object-id: Entra → Bedrijfstoepassingen → Hardlopen agenda → Object-id
   New-ServicePrincipal -AppId <client-id> -ObjectId <object-id> -DisplayName "Hardlopen agenda"
   New-ManagementScope -Name "Hardlopen agenda" -RecipientRestrictionFilter "PrimarySmtpAddress -eq '<gedeeld-adres>'"
   New-ManagementRoleAssignment -App <client-id> -Role "Application Calendars.ReadWrite" -CustomResourceScope "Hardlopen agenda"
   Test-ServicePrincipalAuthorization -Identity <client-id> -Resource <gedeeld-adres>
   ```
   Geef de app dan **geen** Graph-machtiging in Entra zelf: die geldt voor
   alle mailboxen. (Snel maar ruimer: *API-machtigingen → Microsoft Graph →
   Toepassingsmachtigingen → Calendars.ReadWrite → Beheerderstoestemming
   verlenen*.)
4. In de app: Instellingen → *Gezamenlijke agenda* → tenant, client-id,
   clientgeheim en het e-mailadres van de agenda invullen → *Koppelen*. De app
   test de verbinding meteen. Het geheim staat versleuteld in de database en
   gaat nooit terug naar de browser. Liever op de server? Zet
   `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID`, `GRAPH_CLIENT_SECRET`,
   `GRAPH_MAILBOX` (en optioneel `GRAPH_CALENDAR_ID` voor een andere agenda
   dan de standaardagenda) in `.env`; die gaan dan voor.

Het clientgeheim verloopt na hooguit 24 maanden. Daarna staat onder
Instellingen *Aanmelden bij Microsoft mislukt (7000222)*: maak een nieuw
geheim, ontkoppel en koppel opnieuw (of pas `.env` aan).

## Strava en schoenen

Hardlooptool kan je loopjes uit Strava ophalen (alleen lezen). Een loopje
dat je ook met de app liep, krijgt de afstand, het tempo en de hartslag uit
Strava erbij; een loopje dat alleen in Strava staat (bv. met de Watch zonder
de app) telt mee in het weekoverzicht, de belasting en de Excel-export
(extra tabblad *Strava*). Je schoenen met kilometerstand staan bij de
Coach; vanaf 600 km krijg je een seintje, vanaf 800 km het advies te
vervangen.

**Eenmalig instellen** (gratis, geen abonnement nodig):

1. Ga naar <https://www.strava.com/settings/api> en maak een API-app.
   Naam en website mag je zelf kiezen; zet **Authorization Callback Domain**
   op het domein van de app, bijvoorbeeld `hardlopen.den-hollander.com`
   (zonder `https://`).
2. Vul **Client ID** en **Client Secret** in de app in: Instellingen →
   Strava. Het secret wordt versleuteld (met de sessiesleutel) in de
   database bewaard en gaat nooit terug naar de browser; laat je het veld
   later leeg, dan blijft het bewaarde staan. Een andere API-app instellen
   kan pas na ontkoppelen. `STRAVA_CLIENT_ID` en `STRAVA_CLIENT_SECRET` in
   `.env` werken nog als terugval en gaan dan voor (de app toont ze niet
   als formulier).
3. Kies daarna Instellingen → Strava → *Koppelen met Strava*, via het
   publieke adres (Strava stuurt je terug naar dat domein).

De eerste keer haalt de app een jaar terug op; daarna bij openen hooguit
eens per uur, of met *Nu ophalen*. Alleen hardloopactiviteiten (Run,
TrailRun, VirtualRun) komen binnen. De tokens staan versleuteld met de
sessiesleutel; wordt die vernieuwd, dan moet je opnieuw koppelen.
*Ontkoppelen* trekt de toegang bij Strava in en wist de tokens; de
opgehaalde loopjes blijven staan. Draait de app achter een proxy die
`X-Forwarded-Proto` niet doorgeeft, zet dan `PUBLIC_URL`
(bv. `https://hardlopen.den-hollander.com`).

**Automatisch bijwerken (webhook).** Zet bij Instellingen → Strava
*Automatisch bijwerken* aan (via de tunnel, het moet een https-adres zijn).
Strava meldt dan elk nieuw, gewijzigd of verwijderd loopje direct aan de
app; die haalt het binnen een halve minuut op, ook als de app op je telefoon
dicht is. Per Strava-API-app kan er één abonnement zijn. De
callback-URL is zonder inlog bereikbaar, maar bevat een geheim token en
accepteert alleen meldingen van het eigen abonnement en de eigen atleet.
Een melding laat alleen ophalen inplannen; een verwijderd loopje of
ingetrokken toegang wordt eerst bij Strava zelf gecontroleerd.

## Apple Health importeren

Oudere loopjes (van vóór Strava, of van de iPhone zonder Watch) haal je uit
je Gezondheid-export: Gezondheid-app → je profielfoto → *Exporteer alle
gezondheidsgegevens*, bewaar `export.zip` (bijvoorbeeld in Bestanden) en
kies het bij Instellingen → Apple Health. De app leest het bestand **op je
telefoon** (ook bij een export van een paar GB); alleen per loopje start,
duur, afstand en hartslag gaan naar de server. Loopjes die binnen 3 minuten
van een bekend loopje starten worden overgeslagen, en komt hetzelfde loopje
later uit Strava, dan vervalt de Health-versie. Er zit geen per-seconde
data bij, dus geen analyse per stap. Nodig: iOS 16.4 of nieuwer.

## Analyse per loopje

Bij een loopje met Strava-gegevens staat in de geschiedenis een 📊. Daar
zie je:

- een **grafiek** van tempo en hartslag, met de geplande stappen als
  gekleurde achtergrond;
- **plan en werkelijk** per stap: doeltempo (uit je zone bij de Coach, of
  de geplande tijd op de afstand), gelopen tempo, hartslag en een oordeel
  (✓, te snel, te traag);
- **tips**: tempoverval in de laatste herhalingen, gelijkmatigheid,
  hartslagherstel in de eerste minuut na een inspanning en, bij een rustige
  duurloop, de ontkoppeling tussen tempo en hartslag (onder 5% is goed);
- je **snelste stukken** in dat loopje (400 m, 1, 3, 5, 10 km, halve
  marathon). Die tellen ook mee voor de persoonlijke records bij
  Progressie.

De stapgrenzen komen, in deze volgorde, uit de rondes van je horloge (als
het aantal rondes gelijk is aan het aantal stappen), uit de app (als je de
training met de app liep) of uit het plan vanaf de start; dan schuift de app
elke grens naar de echte tempowissel binnen 20 seconden. Liep je met de
Watch en staat het loopje alleen in Strava, dan kies je bovenaan welke
training van die dag erbij hoort.

De per-seconde data haalt de app bij het ophalen voor de 8 nieuwste
loopjes alvast op (2 Strava-verzoeken per loopje), de rest zodra je ze
opent. Excel-export: blad **Intervallen** met per stap plan en werkelijk.

## Tijdens het lopen

- Bovenaan de huidige stap met de resterende tijd, daaronder wat er straks
  komt en de totale voortgang.
- ⏮ gaat terug naar het begin van de stap (of binnen 3 seconden naar de
  vorige), ⏭ slaat de stap over, ⏸ pauzeert.
- Dezelfde bediening werkt via het vergrendelscherm en de knoppen van je
  oordopjes.
- Wordt de app per ongeluk gesloten, dan loopt de klok gewoon door: bij
  openen ga je direct terug naar het loopscherm (tik één keer om het geluid
  weer aan te zetten).

### Scherm uit of muziek?

Onder **Instellingen → Scherm uit / muziek**:

| Keuze | Scherm uit | Eigen muziek (Spotify e.d.) |
|---|---|---|
| Blijft werken met scherm uit (standaard) | ✅ piepjes gaan door | ⚠️ op iPhone wordt je muziek gepauzeerd |
| Over mijn muziek heen | ❌ scherm moet aan blijven | ✅ piepjes over je muziek heen |

Gesproken aankondigingen komen bij een uitgeschakeld scherm soms iets later
of niet (de browser pauzeert dan JavaScript); de piepjes zijn vooraf
ingepland en komen wel precies op tijd.

## Opslag

Trainingen, geschiedenis, profiel en Strava-loopjes staan in
`/data/hardlopen.json`, de versleutelde Strava-tokens in
`/data/integrations.json`; beide gaan mee in de back-ups van Home Assistant.

## Admin-API (beheer vanuit een dashboard)

Een aparte, versiebeheerde API waarmee een ander systeem (bv. je eigen
dashboard op een andere server) de data kan **ophalen en beheren**,
server-naar-server. Los van de app zelf: geen cookie, geen toegangscode,
geen ingress — alleen een Bearer-token.

### Instellen (in de app)

Alles gaat in de app, zonder serverstap: **Instellingen → Koppelingen /
API-toegang**.

1. De eerste keer stel je een **beheerderswachtwoord** in (min. 12 tekens),
   bevestigd met de toegangscode. Daarna ontgrendel je het beheer met dat
   wachtwoord (30 minuten); elke wijziging vraagt het opnieuw.
2. **Token aanmaken**: naam (bv. "Dashboard") en scope *Lezen* of *Lezen en
   schrijven*. Het token (`hlt_…`) wordt **één keer** getoond met een
   kopieerknop; daarna zie je alleen de hint (`…abcd`), wanneer het laatst
   gebruikt is en wanneer het dashboard laatst synchroniseerde.
3. **Roteren** geeft een nieuw token met dezelfde naam en scope; het oude
   werkt direct niet meer. **Intrekken** zet het token meteen uit.
4. **Koppeling testen** laat zien of de API aan en bereikbaar is, welke
   app- en contractversie en welke collecties hij publiceert, en wanneer het
   dashboard voor het laatst gesynct heeft. Je kunt er ook een token plakken
   om het te proberen.

De app bewaart van een token alleen een SHA-256-hash en van het wachtwoord
een scrypt-hash. **Wachtwoord vergeten?** Reset met de toegangscode; alle
tokens worden dan ingetrokken (maak daarna een nieuw token voor het
dashboard). **Toegangscode uitgelekt?** Vervang dan de code én reset het
wachtwoord: het wachtwoord blijft anders gewoon werken als inlog. In het
auditlog (`Wachtwoord ingesteld/gereset`) zie je of iemand anders het heeft
gezet. Zonder actief token bestaat de API niet (alle paden onder
`/api/admin/` geven 404). Ontwerpkeuzes: `docs/adr/0001-api-toegang-in-de-app.md`.

**Terugval (niet meer nodig):** tokens uit de serverconfiguratie werken nog
naast die uit de app: `ADMIN_TOKEN_READ` / `ADMIN_TOKEN_WRITE` (of
`*_FILE`), minimaal 32 tekens. Ze staan in de app als "terugval" vermeld.

Het dashboard stuurt bij elk verzoek `Authorization: Bearer <token>` mee.
Fout of ontbrekend token: `401 {"error":"unauthorized"}`; leestoken op een
schrijfactie: `403 {"error":"forbidden"}`. Limieten per scope: 120
leesverzoeken en 30 schrijfverzoeken per minuut (daarboven `429` met
`Retry-After`).

### Extra laag: Cloudflare Access

Zet in Cloudflare Zero Trust een Access-applicatie **alleen** op
`/api/admin/*` met een policy *Service Auth* en een service token voor het
dashboard; het dashboard stuurt dan ook `CF-Access-Client-Id` en
`CF-Access-Client-Secret` mee. Klikstappen: `docs/cloudflare-access-admin-api.md`.

Dit is een extra laag: de app controleert de tokens zelf ook en is zonder
Access net zo streng (vergelijking in constante tijd, geen cookie of ingress,
rate limit, auditlog).

### Contract (v1)

Basis-URL: `https://<domein-van-de-app>/api/admin/v1` (staat ook in *Koppeling testen*). Alle
antwoorden zijn JSON met `Cache-Control: no-store`; tijden in
epoch-milliseconden, duren in seconden. Stuur een `X-Request-Id` mee om
verzoeken terug te vinden in de auditlog (anders maakt de server er een).

| Pad | Scope | Wat |
|---|---|---|
| `GET /meta` | read | contractversie, appversie, collecties met velden en aantallen |
| `GET /openapi.json` | read | hetzelfde als OpenAPI 3.1 |
| `GET /{collectie}?since=&limit=&cursor=` | read | lijst, oplopend op `changedAt`, inclusief tombstones |
| `GET /{collectie}/{id}` | read | één item (of tombstone), anders 404 |
| `POST /{collectie}` | write | nieuw item → 201; server kiest `id` en `version` |
| `PUT /{collectie}/{id}` + `If-Match` | write | wijzigen → 200 |
| `DELETE /{collectie}/{id}` + `If-Match` | write | verwijderen → 204 (tombstone) |

Collecties in v1: `trainings` (trainingen), `history` (gelopen trainingen;
handmatig toevoegen kan; sinds contract 1.1.0 met de dagboekvelden `rpe`,
`note`, `painArea` en `painLevel`, `null` als niet ingevuld), `profile`
(sinds 1.2.0: het profiel van de loper, één item met id `athlete`; alleen
lezen en wijzigen, met berekende `vdot`; sinds 1.7.0 met `activeProgram`,
het schema dat de loper volgt), `activities` (sinds 1.3.0: uit
Strava opgehaalde loopjes, alleen-lezen; sinds 1.6.0 met `source` en
`bestEfforts`) en `programs` (de schema's met voortgang,
alleen-lezen: schrijven geeft `405`).

**Samenvatting voor Home Assistant** (sinds 1.6.0): `GET /summary` (scope
read) geeft één plat object met `weekKm`, `weekRuns`, `weekMinutes`,
`weekPlanned`, `weekPlannedDone`, `streakWeeks`, `acwr`, `loadStatus`,
`lastRunAt`, `lastRunName`, `lastRunKm`, `lastRunPace` (s/km),
`lastRunAvgHr`, `predicted5k` (s), `nextTrainingDate` en
`nextTrainingName`. Voorbeeld in `configuration.yaml` (token in
`secrets.yaml`):

```yaml
rest:
  - resource: http://246b612c-hardlopen:3200/api/admin/v1/summary
    headers:
      Authorization: !secret hardlopen_admin_token   # "Bearer <admin_token_read>"
    scan_interval: 900
    sensor:
      - name: Hardlopen km deze week
        value_template: "{{ value_json.weekKm }}"
        unit_of_measurement: km
      - name: Hardlopen belasting
        value_template: "{{ value_json.acwr }}"
        json_attributes: [loadStatus, lastRunName, lastRunKm, lastRunAvgHr, nextTrainingDate, nextTrainingName]
      - name: Hardlopen voorspelde 5 km
        value_template: "{{ (value_json.predicted5k / 60) | round(1) if value_json.predicted5k else none }}"
        unit_of_measurement: min
```

Elk item heeft `id`, `version` (= `updatedAt`), `updatedAt`, `changedAt` en de
velden uit `/meta`. Een verwijderd item is een tombstone:
`{ id, version, updatedAt, changedAt, deleted: true }`.

**Ophalen (pull).** Eerste keer zonder `since`; volg `nextCursor` tot die
`null` is. Bewaar de `serverTime` van de eerste pagina en gebruik die de
volgende keer als `since`. `since` is inclusief, dus een item kan twee keer
langskomen: verwerk idempotent op `id` + `version`. Er wordt gefilterd en
gesorteerd op `changedAt` (servertijd van de laatste wijziging) en niet op
`updatedAt`, omdat `updatedAt` van de klok van het toestel komt: een loopje
dat offline is opgeslagen en pas later synchroniseert, zou anders gemist
worden.

**Wijzigen.** Stuur bij `PUT` en `DELETE` de `version` mee als `If-Match`
(`123` of `"123"`). Zonder `If-Match` → `428`. Is het item intussen gewijzigd
→ `412 { error: "version_conflict", current: <item> }`. Bij `PUT` worden
**alleen velden met `editable: true` overgenomen**; andere sleutels (`id`,
`version`, berekende velden zoals `totalDuration`, onbekende velden) worden
genegeerd, zodat je een opgehaald item gewoon aangepast kunt terugsturen.
Velden die je weglaat blijven ongewijzigd. Ongeldige invoer → `400` met een
Nederlandse `message` (dezelfde controles als in de app). Wijzigingen via de
API krijgen een `updatedAt` die altijd hoger is dan de vorige, zodat de
telefoons ze bij de volgende sync overnemen.

Veldtypes: `text`, `textarea`, `number`, `integer`, `boolean`, `datetime`
(epoch ms), `duration` (seconden), `enum` (met `options`), `reference` (met
`collection`) en `json` (met `schemaRef` naar `openapi.json`). Een veld kan
`editable`, `required`, `maxLength`, `min`, `max` en `description` hebben.

### Versiebeleid

- `contractVersion` volgt semver en staat in `/meta` en `openapi.json`.
- **Minor** (1.x.0): iets toevoegen — een veld, een collectie, een veldtype,
  een optionele parameter. Een dashboard dat `/meta` volgt hoeft niets te
  doen; onbekende velden en types negeren.
- **Major**: een veld verwijderen, hernoemen of van type/betekenis
  veranderen. Dat komt onder een nieuw pad (`/api/admin/v2`); v1 blijft dan
  een tijd naast v2 bestaan en de CHANGELOG meldt wanneer v1 verdwijnt.
- In de code: alle collecties staan in één register
  (`backend/src/admin/collections.js`); `/meta`, `openapi.json` en de routes
  worden daaruit afgeleid.

### Auditlog

In de app: *API-toegang → Auditlog* (laatste 500 regels, bewaard in de
database): wachtwoord ingesteld/gewijzigd/gereset, geweigerde pogingen,
ontgrendelen, tokens aangemaakt/geroteerd/ingetrokken en elke schrijfactie
via de API (met de naam van het token) — zonder inhoud, tokens of
wachtwoorden. Daarnaast staat er een korte regel in de containerlog
(`docker compose logs app`), en als `ADMIN_AUDIT_FILE` naar een gekoppeld
volume wijst ook een JSON-regel per schrijfactie in dat bestand (`ts`,
`requestId`, `scope`, `method`, `collection`, `id`, `status`; bij 5 MB
geroteerd naar `.1`). Verzoeken zonder geldig token (401) en boven de rate
limit (429) worden niet gelogd, zodat zo'n stroom de echte regels niet kan
wegdrukken.
