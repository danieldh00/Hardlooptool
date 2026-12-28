# ADR 0030: starten zonder internet

Status: aanvaard (2026-12-26), volgorde bij het openen gewijzigd (2026-12-28)

## Context

De app bewaart trainingen en loopjes op het toestel, maar de app zelf kwam bij elke start van de server. Heeft iOS de app
afgesloten en sta je in het bos zonder bereik, dan opende hij niet. Dan helpen ook bewaarde routes niet. Meldingen hebben een
service worker nodig om binnen te komen; die was er niet meer sinds de overstap naar de nieuwe app. Alleen toestellen die hem
nog van de oude app hadden, konden meldingen ontvangen.

## Besluit

- Een kleine eigen service worker (`frontend/service-worker.js`), zonder bibliotheek. De build zet de lijst met bestanden erin en
  schrijft hem naar `/sw.js`. Elke build heeft een eigen cache; de vorige wordt opgeruimd.
- Bij het openen gaat de bewaarde pagina voor, omdat al haar bestanden ook op het toestel staan. Eerst de server vragen gaf bij
  zwak bereik een nieuwe pagina zonder inhoud.
- Een nieuwe versie komt binnen als nieuwe service worker met eigen bestanden. Zijn die compleet, dan ververst de app zichzelf op
  een scherm zonder invoer of training (`useFreshBuild.ts`).
- De app onthoudt wie het laatst was ingelogd en toont daarmee meteen het scherm; `/api/me` controleert dat op de achtergrond. Een
  401 of uitloggen wist het. Tijdens een training blijft het scherm bij een verlopen login staan.
- Bestanden in `/assets/` hebben een hash in hun naam en komen uit de cache. Alle schermen worden vooraf bewaard, op een rustig
  moment na de start. Het 3D-model, de routes van het jaardoel en de Excel-export pas na het eerste gebruik.
- `/api` gaat er nooit doorheen. Gegevens blijven de taak van `localStorage` en de synchronisatie (ADR 0014).

## Gevolgen

- Vlak na een release opent de app nog even in de vorige versie.
- De app start zonder internet op een toestel waar hij minstens één keer met internet open was.
- Meldingen komen binnen op elk toestel dat ze aanzet.
- Een bestand dat buiten `/assets/` komt te staan, is zonder internet niet beschikbaar.
- In browsertests staat de service worker uit, omdat hij anders voor de nagebootste API gaat.
