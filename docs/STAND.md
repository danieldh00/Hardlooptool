# Stand van zaken

Bijgewerkt: 2027-01-01.

## Omzetting naar Laravel en Vue (ADR 0002)

| Fase | Inhoud | Stand |
|---|---|---|
| A | Inventaris van de huidige app | klaar |
| B | Omzetplan | akkoord Daniël |
| 0 | Fundament: skelet, CI, ops, Claude Code-inrichting | klaar |
| 1 | Auth en gebruikers | klaar |
| 2 | Domeinen: sync, schermen, export, admin-API (ADR 0014, 0015, 0021) | klaar |
| 3 | Koppelingen: Strava, agenda, push, Garmin (ADR 0020) | klaar |
| 4 | Cutover (`docs/CUTOVER.md`) | uitgevoerd op 2026-12-11 met servertaak 0010 |
| 5 | Oude code en oude database verwijderen | wacht op expliciet akkoord |

## Workout tracker (alle sporten)

| Stap | Inhoud | Stand |
|---|---|---|
| 1 | Veld `sport` op trainingen en geschiedenis (leeg = hardlopen), vertaling van Strava- en Garmin-namen | gemerged (PR 126) |
| 2a | Nieuw ontwerp (ADR 0024): scherm Vandaag met 3D-atleet en zes sporten, live training, man of vrouw per account | PR 128 |
| 2b | Scherm Pas: stappen per minuut en staplengte uit Strava, met advies | PR 130 |
| 2c | Jaardoel als vlucht over een echte route (ADR 0025) | af (PR 131) |
| 2c2 | Dashboard met 3D-lichaam | af (PR 132) |
| 2d | Sportfilter en sport kiezen bij loggen | af (PR 133) |
| 3 | Voortgang per sport | af (PR 134) |
| 4 | Kracht: sets en herhalingen | af (PR 134) |
| 5 | Paars eruit (donkerblauw met groen), titel vrij van statusbalk en appnaam | af (PR 135) |
| 6 | Nieuw hoofd voor de atleet (man en vrouw), labels op het Dashboard | af (PR 136) |
| 7 | App ververst zichzelf bij een nieuwe versie | af (PR 139) |
| 8a | Lengte, beenlengte en geboortejaar bij het account, atleet op ware grootte op Pas | PR 140 |
| 9a | Nieuwe stijl voor de hele app: gedeelde vormgeving, Vandaag onder de scène, Plan, Week, Meer, trainingseditor; schema's, trainingslijst en "Naar Watch" te verbergen | PR 141 |
| 9b | Nieuwe stijl: Coach, Progressie, Geschiedenis, analyse, dagboek, routeplanner, Garmin, toegang, inloggen, vraagvensters | PR 142 |
| 8b | Calorieën per training: waarde van Strava, anders schatting met gewicht, tijd en snelheid | gemerged (PR 143) |
| 8c | Geschiedenis: hele rij opent de training, detailscherm voor elke sport | gemerged (PR 144) |
| 8d | Natuurlijke wandelcyclus voor het lichaam op het Dashboard en de wandelscènes; Pas: voet op de afdruk, meetlijn en leesbare cijfers | gemerged (PR 145) |
| 8e | Gemodelleerde hardloopschoenen voor de atleet | gemerged (PR 146) |
| 8f | Dashboard: lichaam in volle loop, rechte benen, nieuw gezicht en haar | gemerged (PR 147) |
| 8g | Persoonlijke records: marathon erbij, tik opent de training; nieuwe broeken voor de atleet per sport | gemerged (PR 148) |
| 8h | App blijft op iPhone even breed als het scherm; uitzoomen en opzij schuiven kan niet meer | gemerged (PR 149) |
| 8i | Trainingsgrafiek: hartslag, tempo, tijd en afstand aflezen op elk punt, met stip op de kaart | gemerged (PR 150) |
| 8j | Nieuwe vormtaal voor de hele app: één letterfamilie, open lijsten met dunne lijnen, geschilderde landschappen, gewone teksten | gemerged (PR 151) |
| 8k | Route voor een precieze training: stappen op de kaart, snelle stukken op rustige wegen, bewaren bij de training (ADR 0026) | klaar |
| 8l | De atleet op het Dashboard leeft mee: tempo, houding en gezicht volgen je vorm en je nacht, kleding en landschap het weer | klaar; slaap nog niet met een echt horloge getest |
| 9c | Samen lopen (ADR 0027 en 0032): het Souplesse-schema op twee telefoons gelijk, ieder eigen stappen en tempo | klaar |
| 9d | Trainingen als tab met zoeken, laatste drie op Vandaag; Pas rustiger en onder Meer | klaar |
| 9e | Eigen getekende icoontjes in de balk onderin | klaar |
| 9f | Garmin als hoofdbron: stand en laatste fout in beeld, melding voor een verlopende sleutel, training verbergen (ADR 0033); kaarten met twee vingers en rustig bijwerken | klaar |
| 9g | Cijfers op Vandaag, Plan, Dashboard, Inzicht en in de analyse nagerekend; meldingen over belasting tellen ook loopjes van het horloge | klaar |
| 9h | Tijden zonder dubbele punt invoeren, starten bij slecht bereik (ADR 0030), Jouw account met uitloggen en wachtwoord | klaar |

## Functies die elders betaald zijn (2026-12-26)

Uitgangspunt: wat bij Strava en vergelijkbare apps achter een abonnement zit, kan hier zelf. Sociale functies vallen af.

| Deel | Inhoud | Stand |
|---|---|---|
| 1 | Per training: tijd per hartslag- en tempozone, tempo zonder heuvels, kilometers, belasting, weer; eigen hartslagzones | PR 159 |
| 2 | Trainingslog, conditie en vorm, eigen doelen, vergelijken met vorige maanden en jaren (`/inzicht`) | PR 162 |
| 3 | Warmtekaart, vaste rondjes, zelfde route vergelijken, eigen segmenten | deze PR |
| 4 | Training als 3D-vlucht over luchtfoto's | PR 165 |
| 5 | Routes met kaart bewaren voor onderweg zonder internet; starten zonder internet (ADR 0030) | PR 166 en 167 |
| 6 | Ontdek je omgeving: elk pad rond huis dat je liep licht op, met een schuif terug in de tijd, en routes langs paden waar je nooit was | klaar |

## Trainingen per persoon (2026-12-26)

| Deel | Inhoud | Stand |
|---|---|---|
| 1 | Trainingen uit een Apple Watch via de app Opdrachten, per account met deelschakelaar, scherm Samen (ADR 0028) | klaar; nog niet met een echte Watch getest |
| 1b | Route, hoogte en hartslag van de Watch via WorkoutGPX: kaart, vlucht en GPX-bestand | klaar; een echt bestand vanaf de iPhone komt aan, een nieuwe training moet nog |
| 1c | De koppeling voor een ander account maken: ontvanger kiezen, delen gaat aan, man of vrouw en geboortejaar invullen | klaar; nog niet met een echte Watch getest |
| 2 | Samen in beeld: beide lopers met eigen tempo en hartslag, prikkel per persoon, hartslag per vlot stuk, samen op de kaart met onderlinge afstand (ADR 0031) | klaar; nog niet met echte toestellen getest |

## Accounts (2026-12-27)

| Deel | Inhoud | Stand |
|---|---|---|
| 1 | Account voor een ander aanmaken in de app, bij Meer > Accounts (ADR 0004) | klaar |

## Audit van de hele app (2026-12-25)

| Deel | Inhoud | Stand |
|---|---|---|
| 1 | Gegevens bewaren: lopende training bij een nieuwe start, ongeldig record in de sync, volle opslag, klok die achterloopt, trainingseditor | klaar |
| 2 | Planning, sporten en tijden: gedaan-status, dag die omslaat, teksten per sport | klaar |
| 3 | Koppelingen en server: verversen van Strava-tokens, grenzen aan invoer, ontbrekende bestanden, terugdraaien van een update, bijgewerkte pakketten | klaar |

## Audit van de hele app (2026-12-27)

| Deel | Inhoud | Stand |
|---|---|---|
| Lopen en samen lopen | Piepjes met het scherm uit en na een onderbreking, eindsignaal, gelopen tijd na 'volgende', herstelweek en wedstrijddag van de Coach, Watch op tijd bij samen lopen | klaar; tien minuten met het scherm uit nog te testen op beide telefoons |
| Privacy | Russische kaartserver uit de routeplanner; naam van een ander project uit docs en code | klaar |

## Kaart bij een loopje

Het analysescherm toont de GPS-lijn (`ll` in de streams) en de beschrijving uit Strava of Garmin. Streams van vóór deze wijziging worden bij openen één keer opnieuw opgehaald. Bij Garmin komt de lijn uit het FIT-bestand van het horloge.

## Garmin

| Onderdeel | Stand |
|---|---|
| Sleutel, slaap, HRV, stress en Body Battery met grafieken | klaar (PR 122, PR 123); token ophalen gaat zoals in Garmins eigen client, met een echte sleutel nog te bevestigen |
| Trainingen ophalen, details uit het FIT-bestand, geen dubbele met Strava (ADR 0029) | klaar, nog niet getest met een echt horloge |
| Loop van het horloge bij de juiste training (wat die dag gepland staat gaat voor het schema), ook samen, en niet dubbel met de telefoon | klaar; bijgesteld na een echte loop |
| Vandaag toont na de training van vandaag hoe het ging, met tijd per herhaling en nieuwe records | klaar |
| Stress en Body Battery op het Dashboard; belasting, trainingseffect, vermogen en looptechniek per training; VO2max, slaapbehoefte en ademhaling | klaar, velden nog niet met het echte horloge bevestigd |
| Horloge-app (`watch/`, ADR 0034): training van vandaag en routes ophalen en starten | proef: server en app klaar; de horloge-app opent trainingen op de Fenix; een route sturen is nog niet bevestigd |
| VO2max met uitleg wat de schatting waard is; 5 km-voorspelling uit het snelste stuk van een training | klaar |
| Trainingen via Garmin zelf naar het horloge sturen | wacht op toegang tot de Training API van Garmin |

## Prestatie

Budget en meting: `docs/PRESTATIE.md` (CI-job `Perf`). Hoofdbundel 49,0 KB gzip; eerste lading niet trager dan 1,2x de oude app.

## Servertaken

| Onderdeel | Stand |
|---|---|
| Claude start servertaken via de poort op de Proxmox-host (ADR 0035): `ops/servertaken.sh` zegt wat er openstaat | klaar, nog niet op de echte server getest |
| De Claude-reviews worden rood bij een blokkerende bevinding of zonder uitkomst (ADR 0035) | klaar, werkt vanaf de eerste PR na de merge |

## Open punten

- Backend-tests draaien niet in een sandbox zonder PHP 8.5; daar is CI leidend.
- Handwerk Daniël: zie `docs/GITHUB-INSTELLINGEN.md`.
