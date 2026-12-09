const crypto = require('crypto');
const { parseCookies } = require('./auth');
const Analysis = require('../../frontend/js/analysis');
const { createRateLimiter } = require('./rateLimit');
const { remoteIp } = require('./auth');

// Koppeling met Strava (OAuth 2, alleen lezen): loopjes en schoenen ophalen.
// Ophalen gebeurt als de app erom vraagt (bij openen, hooguit eens per uur,
// of met de knop) en, als de webhook aanstaat (sinds 0.9), zodra Strava
// meldt dat er een activiteit bij is gekomen of veranderd. Tokens staan versleuteld (AES-256-GCM, sleutel
// afgeleid van de sessiesleutel) in de opslag (store.getMeta/setMeta), nooit
// in de snapshot of de admin-API.
//
// Instellen: maak op https://www.strava.com/settings/api een eigen API-app
// met als "Authorization Callback Domain" het domein van de app, en vul
// client-id en -secret in via Instellingen → Strava (versleuteld in meta
// `strava-config`). STRAVA_CLIENT_ID/STRAVA_CLIENT_SECRET in `.env` gaan voor,
// als terugval voor een serverconfiguratie.

const AUTHORIZE_URL = 'https://www.strava.com/oauth/authorize';
const TOKEN_URL = 'https://www.strava.com/oauth/token';
const DEAUTH_URL = 'https://www.strava.com/oauth/deauthorize';
const API = 'https://www.strava.com/api/v3';
const SCOPE = 'read,activity:read_all,profile:read_all';
const RUN_TYPES = new Set(['Run', 'TrailRun', 'VirtualRun']);
const FIRST_IMPORT_DAYS = 365;
const MAX_PAGES = 10; // 10 × 200 activiteiten per keer, ruim binnen de limiet van Strava
const STATE_COOKIE = 'hl_strava_state';
// Per sync hooguit zoveel activiteiten met details (rondes + streams, 2
// verzoeken per stuk) bijwerken; de rest volgt bij een volgende sync of
// zodra je het loopje opent. Strava staat 100 leesverzoeken per 15 min toe.
const DETAIL_BATCH = 8;
const STREAM_KEYS = 'time,distance,heartrate,altitude,cadence';
const WEBHOOK_DEBOUNCE_MS = 20_000;
// Een import uit Apple Health en een Strava-activiteit zijn hetzelfde
// loopje als ze binnen 3 minuten van elkaar starten.
const SAME_RUN_MS = 3 * 60 * 1000;
const TIMEOUT_MS = 15_000;

function keyFrom(secret) {
  return crypto.createHmac('sha256', String(secret)).update('hardlopen-integrations-v1').digest();
}

function encrypt(secret, obj) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyFrom(secret), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64url')).join('.');
}

function decrypt(secret, text) {
  if (!text) return null;
  try {
    const [iv, tag, data] = String(text).split('.').map((p) => Buffer.from(p, 'base64url'));
    const decipher = crypto.createDecipheriv('aes-256-gcm', keyFrom(secret), iv);
    decipher.setAuthTag(tag);
    return JSON.parse(Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8'));
  } catch {
    return null; // andere sessiesleutel of kapot: opnieuw koppelen
  }
}

// Strava-activiteit -> record voor de collectie `activities`.
function toActivity(a, now) {
  return {
    id: `strava-${a.id}`,
    updatedAt: now,
    name: a.name,
    sport: a.sport_type || a.type,
    startedAt: Date.parse(a.start_date),
    distance: a.distance,
    movingTime: a.moving_time,
    elapsedTime: a.elapsed_time,
    elevation: a.total_elevation_gain,
    avgHr: a.average_heartrate ?? null,
    maxHr: a.max_heartrate ?? null,
    gearId: a.gear_id || null,
  };
}

// Bij opnieuw ophalen de details (rondes, best efforts) van eerder houden:
// de lijst-API van Strava geeft ze niet mee.
function keepDetail(next, existing) {
  if (!existing || existing.deleted || !existing.detail) return next;
  return { ...next, laps: existing.laps || null, bestEfforts: existing.bestEfforts || null, detail: existing.detail };
}

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ab.length > 0 && ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

// POST-routes alleen met JSON: een formulier van een ander (sub)domein kan
// geen application/json sturen zonder CORS-preflight, en die staat niet aan.
function requireJson(req, res, next) {
  if (!req.is('application/json')) return res.status(415).json({ error: 'unsupported_media_type', message: 'Verwacht JSON.' });
  next();
}

const notConfigured = () => Object.assign(new Error('Strava is nog niet ingesteld: vul client-id en -secret in bij Instellingen → Strava.'), { status: 409, code: 'not_configured' });
const httpError = (status, code, message) => Object.assign(new Error(message), { status, code });

// Client-id is een getal, het secret 40 hextekens (ruimer toegestaan).
function cleanCredentials(input) {
  const clientId = String(input?.clientId ?? '').trim();
  const clientSecret = String(input?.clientSecret ?? '').trim();
  if (!/^\d{1,12}$/.test(clientId)) throw httpError(400, 'invalid_request', 'Client-id is een getal, zoals Strava het toont.');
  if (clientSecret && !/^[0-9a-f]{20,80}$/i.test(clientSecret)) throw httpError(400, 'invalid_request', 'Client-secret bestaat uit letters a-f en cijfers (40 tekens).');
  return { clientId, clientSecret };
}

function createStrava({ store, secret, clientId: envClientId, clientSecret: envClientSecret, publicUrl = '', fetchImpl = globalThis.fetch, now = () => Date.now(), warn = console.warn, afterSync = null }) {
  const envCredentials = envClientId && envClientSecret ? { clientId: String(envClientId), clientSecret: String(envClientSecret) } : null;

  // Client-id en -secret: uit de serverconfiguratie (env) of anders uit
  // Instellingen (versleuteld in meta `strava-config`).
  async function credentials() {
    if (envCredentials) return { ...envCredentials, source: 'env' };
    const stored = decrypt(secret, await store.getMeta('strava-config'));
    return stored?.clientId && stored?.clientSecret ? { clientId: stored.clientId, clientSecret: stored.clientSecret, source: 'app' } : null;
  }

  async function requireCredentials() {
    const found = await credentials();
    if (!found) throw notConfigured();
    return found;
  }

  async function loadTokens() {
    return decrypt(secret, await store.getMeta('strava'));
  }

  async function saveTokens(tokens) {
    await store.setMeta('strava', tokens ? encrypt(secret, tokens) : null);
  }

  // Basis-URL van de app zoals de browser hem ziet. Achter de tunnel zet
  // cloudflared X-Forwarded-Proto; PUBLIC_URL gaat voor als die gezet is.
  function baseUrl(req) {
    if (publicUrl) return publicUrl.replace(/\/+$/, '');
    const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
    return `${proto}://${req.headers.host}`;
  }

  const redirectUri = (req) => `${baseUrl(req)}/api/strava/callback`;

  function authorizeUrl(req, state, { clientId }) {
    const q = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: redirectUri(req), approval_prompt: 'auto', scope: SCOPE, state });
    return `${AUTHORIZE_URL}?${q}`;
  }

  async function tokenRequest(params) {
    const { clientId, clientSecret } = await requireCredentials();
    const res = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...params }).toString(),
    });
    if (!res.ok) throw Object.assign(new Error(`Strava weigerde de aanvraag (${res.status})`), { status: 502, code: 'strava_error' });
    return res.json();
  }

  async function exchangeCode(code) {
    const t = await tokenRequest({ code, grant_type: 'authorization_code' });
    const tokens = {
      accessToken: t.access_token,
      refreshToken: t.refresh_token,
      expiresAt: t.expires_at * 1000,
      athlete: t.athlete ? { id: t.athlete.id, name: [t.athlete.firstname, t.athlete.lastname].filter(Boolean).join(' ') } : null,
      scope: t.scope || null,
      lastSync: 0,
      shoes: [],
    };
    await saveTokens(tokens);
    return tokens;
  }

  // Geldig access-token, zo nodig ververst (Strava: 6 uur geldig).
  async function freshTokens() {
    const tokens = await loadTokens();
    if (!tokens) throw Object.assign(new Error('Strava is niet gekoppeld'), { status: 409, code: 'not_connected' });
    if (tokens.expiresAt - 60_000 > now()) return tokens;
    const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: tokens.refreshToken });
    const next = { ...tokens, accessToken: t.access_token, refreshToken: t.refresh_token, expiresAt: t.expires_at * 1000 };
    await saveTokens(next);
    return next;
  }

  async function api(tokens, path, { allow404 = false } = {}) {
    const res = await fetchImpl(`${API}${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Authorization: `Bearer ${tokens.accessToken}` } });
    if (allow404 && res.status === 404) return null;
    if (res.status === 401) {
      throw Object.assign(new Error('Strava-koppeling verlopen: koppel opnieuw'), { status: 409, code: 'not_connected' });
    }
    if (res.status === 429) throw Object.assign(new Error('Strava-limiet bereikt, probeer het over een kwartier opnieuw'), { status: 429, code: 'rate_limited' });
    if (!res.ok) throw Object.assign(new Error(`Strava gaf een fout (${res.status})`), { status: 502, code: 'strava_error' });
    return res.json();
  }

  // Haalt nieuwe loopjes op sinds de vorige keer (eerste keer: een jaar
  // terug) en de schoenen met kilometerstand.
  // Eén Strava-actie tegelijk (sync, verversen, ontkoppelen): voorkomt dat
  // twee toestellen tegelijk verversen of dat een sync een net ontkoppelde
  // koppeling weer terugzet. Een lopende sync wordt hergebruikt.
  let queue = Promise.resolve();
  let running = null;
  function serial(fn) {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  }

  function sync() {
    if (!running) running = serial(doSync).finally(() => { running = null; });
    return running;
  }

  async function doSync() {
    let tokens = await freshTokens();
    const startedAt = now();
    const afterMs = tokens.lastSync ? tokens.lastSync - 7 * 86400000 : startedAt - FIRST_IMPORT_DAYS * 86400000;
    const after = Math.floor(afterMs / 1000);
    let imported = 0;
    for (let page = 1; page <= MAX_PAGES; page++) {
      const list = await api(tokens, `/athlete/activities?after=${after}&per_page=200&page=${page}`);
      if (!Array.isArray(list) || list.length === 0) break;
      const runs = [];
      for (const a of list.filter((x) => RUN_TYPES.has(x.sport_type || x.type))) {
        // Details (rondes, best efforts) van een eerdere keer bewaren.
        const existing = await store.get('activities', `strava-${a.id}`);
        runs.push(keepDetail(toActivity(a, startedAt), existing));
      }
      if (runs.length) {
        await store.putServer('activities', runs);
        await dropHealthDuplicates(runs, startedAt);
      }
      imported += runs.length;
      if (list.length < 200) break;
    }
    let shoes = tokens.shoes || [];
    try {
      const athlete = await api(tokens, '/athlete');
      shoes = (athlete.shoes || []).map((s) => ({ id: s.id, name: s.name || s.nickname || 'Schoen', distance: Math.round(s.distance || 0), primary: Boolean(s.primary), retired: Boolean(s.retired) }));
    } catch (err) {
      warn(`Schoenen ophalen uit Strava mislukt: ${err.message}`);
    }
    const current = await loadTokens();
    if (current?.refreshToken) await saveTokens({ ...current, lastSync: startedAt, shoes });
    // Nieuwste loopjes zonder details alvast ophalen (streams voor de analyse).
    let detailed = 0;
    try {
      const snap = await store.snapshot();
      const todo = (snap.activities || [])
        .filter((a) => !a.deleted && a.source !== 'health' && !a.detail)
        .sort((a, b) => b.startedAt - a.startedAt)
        .slice(0, DETAIL_BATCH);
      for (const a of todo) {
        await fetchDetail(tokens, a);
        detailed++;
      }
    } catch (err) {
      // Limiet bereikt of Strava even weg: volgende keer verder.
      warn(`Details ophalen uit Strava gestopt: ${err.message}`);
    }
    // Nieuwe loopjes automatisch aan de voorgestelde training koppelen
    // (autoLink.js, via server.js). Een fout mag de sync niet breken.
    let linked = 0;
    if (afterSync) {
      try {
        linked = (await afterSync()) || 0;
      } catch (err) {
        warn(`Na de Strava-sync: ${err.message}`);
      }
    }
    return { imported, detailed, linked, lastSync: startedAt, shoes };
  }

  // Rondes en per-seconde data van één activiteit ophalen en opslaan, met
  // de snelste stukken (best efforts) erbij in het activiteitrecord.
  async function fetchDetail(tokens, activity) {
    const sid = String(activity.id).replace(/^strava-/, '');
    if (!/^\d{1,20}$/.test(sid)) throw Object.assign(new Error('Geen Strava-activiteit'), { status: 400, code: 'invalid_request' });
    const raw = await api(tokens, `/activities/${sid}/streams?keys=${STREAM_KEYS}&key_by_type=true`, { allow404: true });
    const streams = raw ? Analysis.compactStreams(raw) : null;
    let laps = null;
    const full = await api(tokens, `/activities/${sid}`, { allow404: true });
    if (full && Array.isArray(full.laps) && full.laps.length > 1) laps = Analysis.lapsFromStrava(full.laps, streams);
    if (streams) await store.putStream(activity.id, streams);
    const next = {
      ...activity,
      updatedAt: Math.max(now(), (activity.updatedAt || 0) + 1),
      laps,
      bestEfforts: streams ? Analysis.bestEfforts(streams) : null,
      detail: streams ? 'ok' : 'none',
    };
    await store.putServer('activities', [next]);
    return { activity: next, streams };
  }

  // Detail-data van een activiteit voor het analysescherm. Haalt bij Strava
  // op als het nog niet in de opslag staat (en Strava gekoppeld is).
  function detail(id) {
    return serial(async () => {
      const activity = await store.get('activities', id);
      if (!activity || activity.deleted) throw Object.assign(new Error('Loopje niet gevonden'), { status: 404, code: 'not_found' });
      const cached = await store.getStream(id);
      if (cached || activity.detail === 'none' || activity.source === 'health') return { activity, streams: cached };
      const tokens = await freshTokens();
      return fetchDetail(tokens, activity);
    });
  }

  // Een Health-import van hetzelfde loopje vervalt zodra Strava het heeft.
  async function dropHealthDuplicates(runs, stamp) {
    const snap = await store.snapshot();
    const health = (snap.activities || []).filter((a) => !a.deleted && a.source === 'health');
    const gone = health.filter((h) => runs.some((r) => Math.abs(r.startedAt - h.startedAt) <= SAME_RUN_MS));
    if (gone.length) await store.putServer('activities', gone.map((h) => ({ id: h.id, updatedAt: Math.max(stamp, h.updatedAt + 1), deleted: true })));
  }

  // ---------- webhook ----------
  // Strava belt de app als er een activiteit bijkomt, verandert of weg is.
  // Het verificatietoken is afgeleid van de sessiesleutel; het id van de
  // abonnement staat in meta-sleutel `strava_webhook`.

  const verifyToken = crypto.createHmac('sha256', String(secret)).update('hardlopen-strava-webhook-v1').digest('base64url').slice(0, 32);
  let webhookTimer = null;

  async function webhookInfo() {
    try {
      return JSON.parse((await store.getMeta('strava_webhook')) || 'null');
    } catch {
      return null;
    }
  }

  function scheduleSync() {
    if (webhookTimer) return;
    webhookTimer = setTimeout(() => {
      webhookTimer = null;
      sync().catch((err) => warn(`Strava-sync na webhook mislukt: ${err.message}`));
    }, WEBHOOK_DEBOUNCE_MS);
    webhookTimer.unref?.();
  }

  // Strava ondertekent meldingen niet en abonnement-id en atleet-id zijn
  // niet geheim. Daarom komt een melding alleen binnen op een geheime
  // callback-URL, en wordt een destructieve melding (verwijderen, toegang
  // ingetrokken) eerst bij Strava zelf gecontroleerd.
  async function handleEvent(event) {
    const info = await webhookInfo();
    const tokens = await loadTokens();
    if (!info || !tokens?.athlete || String(event?.subscription_id) !== String(info.id) || String(event?.owner_id) !== String(tokens.athlete.id)) return false;
    if (event.object_type === 'athlete' && event.updates?.authorized === 'false') {
      // Toegang ingetrokken op strava.com? Pas vergeten als Strava het token weigert.
      const revoked = await serial(async () => {
        try {
          await api(await freshTokens(), '/athlete');
          return false;
        } catch (err) {
          if (err.code !== 'not_connected' && err.code !== 'strava_error') throw err;
          if (err.code === 'strava_error' && !/\((400|401)\)/.test(err.message)) throw err;
          await saveTokens(null);
          return true;
        }
      });
      return revoked;
    }
    if (event.object_type !== 'activity' || !/^\d{1,20}$/.test(String(event.object_id))) return false;
    if (event.aspect_type === 'delete') {
      const id = `strava-${event.object_id}`;
      const existing = await store.get('activities', id);
      if (!existing || existing.deleted) return true;
      // Alleen wegzetten als Strava de activiteit echt niet meer kent.
      const still = await api(await freshTokens(), `/activities/${event.object_id}`, { allow404: true });
      if (still) return false;
      await store.putServer('activities', [{ id, updatedAt: Math.max(now(), existing.updatedAt + 1), deleted: true }]);
      return true;
    }
    scheduleSync();
    return true;
  }

  async function enableWebhook(req) {
    const { clientId, clientSecret } = await requireCredentials();
    await freshTokens();
    const callback = `${baseUrl(req)}/api/strava/webhook/${verifyToken}`;
    if (!callback.startsWith('https://')) throw Object.assign(new Error('Automatisch bijwerken kan alleen via het publieke https-adres van de app (de tunnel), niet via Home Assistant.'), { status: 409, code: 'needs_https' });
    const current = await webhookInfo();
    if (current) return current;
    const res = await fetchImpl(`${API}/push_subscriptions`, {
      method: 'POST',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, callback_url: callback, verify_token: verifyToken }).toString(),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.id) {
      warn(`Strava-webhook aanmaken mislukt (${res.status}): ${JSON.stringify(body).slice(0, 300)}`);
      throw Object.assign(new Error('Strava weigerde automatisch bijwerken. Staat er al een abonnement op deze API-app?'), { status: 502, code: 'strava_error' });
    }
    const info = { id: body.id, callback };
    await store.setMeta('strava_webhook', JSON.stringify(info));
    return info;
  }

  async function disableWebhook() {
    const info = await webhookInfo();
    const creds = info ? await credentials() : null;
    if (info && creds) {
      const { clientId, clientSecret } = creds;
      try {
        const q = new URLSearchParams({ client_id: clientId, client_secret: clientSecret });
        await fetchImpl(`${API}/push_subscriptions/${encodeURIComponent(info.id)}?${q}`, { method: 'DELETE', signal: AbortSignal.timeout(TIMEOUT_MS) });
      } catch (err) {
        warn(`Strava-webhook verwijderen mislukt: ${err.message}`);
      }
    }
    await store.setMeta('strava_webhook', null);
  }

  async function status() {
    const tokens = await loadTokens();
    const creds = await credentials();
    return {
      configured: Boolean(creds),
      source: creds?.source || null,
      clientId: creds?.clientId || null,
      connected: Boolean(tokens?.refreshToken),
      athlete: tokens?.athlete?.name || null,
      lastSync: tokens?.lastSync || null,
      shoes: tokens?.shoes || [],
      webhook: Boolean(await webhookInfo()),
    };
  }

  function disconnect() {
    return serial(doDisconnect);
  }

  // Client-id en -secret opslaan vanuit Instellingen. Een leeg secret houdt
  // het bewaarde (bij dezelfde client-id). Een andere API-app kan pas na
  // ontkoppelen: de tokens horen bij de app waarmee gekoppeld is.
  function configure(input) {
    return serial(async () => {
      if (envCredentials) throw httpError(409, 'env_config', 'Strava staat in de serverconfiguratie (STRAVA_CLIENT_ID/SECRET) en kan hier niet gewijzigd worden.');
      const next = cleanCredentials(input);
      const current = await credentials();
      if (!next.clientSecret) {
        if (current?.clientId !== next.clientId) throw httpError(400, 'invalid_request', 'Vul het client-secret in.');
        next.clientSecret = current.clientSecret;
      }
      const tokens = await loadTokens();
      if (tokens?.refreshToken && current && current.clientId !== next.clientId) throw httpError(409, 'connected', 'Ontkoppel Strava eerst; daarna kun je een andere API-app instellen.');
      await store.setMeta('strava-config', encrypt(secret, next));
      return { clientId: next.clientId };
    });
  }

  // Ingestelde client-id en -secret wissen (alleen als er niet gekoppeld is).
  function removeConfig() {
    return serial(async () => {
      if (envCredentials) throw httpError(409, 'env_config', 'Strava staat in de serverconfiguratie (STRAVA_CLIENT_ID/SECRET); haal het daar weg.');
      if ((await loadTokens())?.refreshToken) throw httpError(409, 'connected', 'Ontkoppel Strava eerst.');
      await store.setMeta('strava-config', null);
    });
  }

  async function doDisconnect() {
    const tokens = await loadTokens();
    if (tokens) {
      try {
        const fresh = await freshTokens();
        await fetchImpl(DEAUTH_URL, { method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Authorization: `Bearer ${fresh.accessToken}` } });
      } catch (err) {
        warn(`Strava-autorisatie intrekken mislukt: ${err.message}`);
      }
    }
    await saveTokens(null);
    await disableWebhook();
  }

  // Routes; `auth` is de requireAccess-middleware, `limiter` de API-limiet.
  function mount(app, { auth, limiter, wrap }) {
    app.get('/api/strava/status', auth, limiter, wrap(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.json(await status());
    }));

    // Start van de koppeling: browser gaat naar Strava. `state` staat ook
    // in een kortlevend cookie, tegen CSRF op de callback.
    app.post('/api/strava/config', auth, limiter, requireJson, wrap(async (req, res) => {
      res.json(await configure(req.body || {}));
    }));

    app.post('/api/strava/config/remove', auth, limiter, requireJson, wrap(async (req, res) => {
      await removeConfig();
      res.json({ ok: true });
    }));

    app.get('/api/strava/connect', auth, limiter, wrap(async (req, res) => {
      const creds = await credentials();
      if (!creds) return res.status(409).json({ error: 'not_configured', message: notConfigured().message });
      const state = crypto.randomBytes(16).toString('base64url');
      const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
      res.setHeader('Set-Cookie', `${STATE_COOKIE}=${state}; Path=/; Max-Age=600; HttpOnly; SameSite=Lax${secure}`);
      res.redirect(302, authorizeUrl(req, state, creds));
    }));

    app.get('/api/strava/callback', auth, limiter, wrap(async (req, res) => {
      const expected = parseCookies(req.headers.cookie)[STATE_COOKIE] || '';
      const given = String(req.query.state || '');
      res.setHeader('Set-Cookie', `${STATE_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`);
      const ok = safeEqual(given, expected);
      // Relatief terug naar de app (callback staat op <basis>/api/strava/callback).
      if (!ok) return res.redirect(302, '../../#/settings?strava=fout');
      if (req.query.error || !req.query.code) return res.redirect(302, '../../#/settings?strava=geweigerd');
      const scope = String(req.query.scope || '');
      if (!scope.includes('activity:read')) return res.redirect(302, '../../#/settings?strava=rechten');
      try {
        await exchangeCode(String(req.query.code));
      } catch (err) {
        warn(`Strava-koppeling mislukt: ${err.message}`);
        return res.redirect(302, '../../#/settings?strava=fout');
      }
      res.redirect(302, '../../#/settings?strava=gekoppeld');
    }));

    app.post('/api/strava/sync', auth, limiter, requireJson, wrap(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.json(await sync());
    }));

    app.post('/api/strava/webhook/enable', auth, limiter, requireJson, wrap(async (req, res) => {
      await enableWebhook(req);
      res.json({ ok: true });
    }));

    app.post('/api/strava/webhook/disable', auth, limiter, requireJson, wrap(async (req, res) => {
      await disableWebhook();
      res.json({ ok: true });
    }));

    // Webhook van Strava: zonder login (Strava heeft geen cookie), maar
    // alleen op de geheime callback-URL (token = HMAC van de sessiesleutel)
    // en voor het eigen abonnement en de eigen atleet. Een melding plant
    // alleen een sync in; verwijderen gebeurt pas na controle bij Strava.
    const hookLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 60, keyFn: remoteIp });
    const hookToken = (req) => safeEqual(String(req.params.token || ''), verifyToken);
    app.get('/api/strava/webhook/:token', hookLimiter, (req, res) => {
      const ok = hookToken(req) && req.query['hub.mode'] === 'subscribe' && safeEqual(String(req.query['hub.verify_token'] || ''), verifyToken);
      if (!ok) return res.status(403).json({ error: 'forbidden' });
      res.json({ 'hub.challenge': String(req.query['hub.challenge'] || '') });
    });

    app.post('/api/strava/webhook/:token', hookLimiter, wrap(async (req, res) => {
      if (!hookToken(req)) return res.status(404).json({ error: 'not_found' });
      try {
        await handleEvent(req.body || {});
      } catch (err) {
        warn(`Strava-webhookmelding niet verwerkt: ${err.message}`);
      }
      res.json({ ok: true }); // altijd 200: anders blijft Strava het opnieuw proberen
    }));

    // Rondes + per-seconde data van één loopje (analysescherm).
    app.get('/api/activities/:id/detail', auth, limiter, wrap(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      if (!/^[A-Za-z0-9_-]{6,64}$/.test(req.params.id)) return res.status(404).json({ error: 'not_found' });
      res.json(await detail(req.params.id));
    }));

    app.post('/api/strava/disconnect', auth, limiter, requireJson, wrap(async (req, res) => {
      await disconnect();
      res.json({ ok: true });
    }));
  }

  return { mount, status, sync, disconnect, exchangeCode, freshTokens, authorizeUrl, configure, removeConfig, credentials, detail, handleEvent, verifyToken };
}

module.exports = { createStrava, encrypt, decrypt, toActivity, keepDetail, requireJson, RUN_TYPES, SAME_RUN_MS };
