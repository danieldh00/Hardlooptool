# Cloudflare Access voor de admin-API

Optionele extra laag: Cloudflare laat verzoeken naar `/api/admin/*` alleen
door als ze een **service token** meesturen. De app controleert daarnaast
altijd zelf het Bearer-token. Zet Access **alleen** op `/api/admin/*`: op de
hele hostnaam blokkeert het de PWA.

## Klikstappen (Cloudflare-dashboard → Zero Trust)

1. **Service token maken**: *Access controls → Service credentials → Service
   Tokens → Create Service Token*. Naam bv. `dashboard`, looptijd naar keuze
   (bv. 1 jaar of non-expiring). Kopieer **Client ID** en **Client Secret**
   meteen; het secret wordt maar één keer getoond.
2. **Applicatie maken**: *Access controls → Applications → Add an
   application → Self-hosted*. Naam `Hardlopen admin-API`. Bij de publieke
   hostnaam: domein van de app en **Path** `api/admin/*`.
3. **Policy toevoegen** (in dezelfde wizard of tab *Policies*): Action
   **Service Auth** (niet *Allow*: dan krijg je een loginscherm), Include →
   **Service Token** → het token uit stap 1. Opslaan.

## In het dashboard

Stuur bij elk verzoek drie headers mee:

```
Authorization: Bearer <token uit Instellingen > API-toegang>
CF-Access-Client-Id: <Client ID>
CF-Access-Client-Secret: <Client Secret>
```

## Controleren

- In de app, *Instellingen → Koppeling testen*: "Afgeschermd door Cloudflare
  Access" betekent dat Access ervoor staat (de browser heeft geen service
  token). "Bereikbaar: de API vraagt om een token" betekent dat Access er
  (nog) niet voor staat.
- Na de eerste sync van het dashboard staat "Dashboard laatst gesynct" op
  dat tijdstip.
- Verloopt het service token, dan krijgt het dashboard een 403 van
  Cloudflare (niet van de app); maak dan een nieuw token en vervang beide
  waarden in het dashboard.
