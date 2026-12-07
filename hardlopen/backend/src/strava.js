const crypto = require('crypto');
const { parseCookies } = require('./auth');

// Koppeling met Strava (OAuth 2, alleen lezen): loopjes en schoenen ophalen.
// Geen webhook: de app vraagt om op te halen (bij openen, hooguit eens per
// uur, of met de knop). Tokens staan versleuteld (AES-256-GCM, sleutel
// afgeleid van de sessiesleutel) in de opslag (store.getMeta/setMeta), nooit
// in de snapshot of de admin-API.
//
// Instellen: maak op https://www.strava.com/settings/api een eigen API-app
// met als "Authorization Callback Domain" het domein van de app, en vul
// client-id en -secret in (add-on-opties strava_client_id/_secret of
// STRAVA_CLIENT_ID/STRAVA_CLIENT_SECRET).

const AUTHORIZE_URL = 'https://www.strava.com/oauth/authorize';
const TOKEN_URL = 'https://www.strava.com/oauth/token';
const DEAUTH_URL = 'https://www.strava.com/oauth/deauthorize';
const API = 'https://www.strava.com/api/v3';
const SCOPE = 'read,activity:read_all,profile:read_all';
const RUN_TYPES = new Set(['Run', 'TrailRun', 'VirtualRun']);
const FIRST_IMPORT_DAYS = 365;
const MAX_PAGES = 10; // 10 × 200 activiteiten per keer, ruim binnen de limiet van Strava
const STATE_COOKIE = 'hl_strava_state';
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

function createStrava({ store, secret, clientId, clientSecret, publicUrl = '', fetchImpl = globalThis.fetch, now = () => Date.now(), warn = console.warn }) {
  const configured = Boolean(clientId && clientSecret);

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

  function authorizeUrl(req, state) {
    const q = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: redirectUri(req), approval_prompt: 'auto', scope: SCOPE, state });
    return `${AUTHORIZE_URL}?${q}`;
  }

  async function tokenRequest(params) {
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

  async function api(tokens, path) {
    const res = await fetchImpl(`${API}${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Authorization: `Bearer ${tokens.accessToken}` } });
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
      const runs = list.filter((a) => RUN_TYPES.has(a.sport_type || a.type)).map((a) => toActivity(a, startedAt));
      if (runs.length) await store.putServer('activities', runs);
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
    return { imported, lastSync: startedAt, shoes };
  }

  async function status() {
    const tokens = await loadTokens();
    return {
      configured,
      connected: Boolean(tokens?.refreshToken),
      athlete: tokens?.athlete?.name || null,
      lastSync: tokens?.lastSync || null,
      shoes: tokens?.shoes || [],
    };
  }

  function disconnect() {
    return serial(doDisconnect);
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
  }

  // Routes; `auth` is de requireAccess-middleware, `limiter` de API-limiet.
  function mount(app, { auth, limiter, wrap }) {
    app.get('/api/strava/status', auth, limiter, wrap(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.json(await status());
    }));

    // Start van de koppeling: browser gaat naar Strava. `state` staat ook
    // in een kortlevend cookie, tegen CSRF op de callback.
    app.get('/api/strava/connect', auth, limiter, (req, res) => {
      if (!configured) return res.status(409).json({ error: 'not_configured', message: 'Vul eerst strava_client_id en strava_client_secret in.' });
      const state = crypto.randomBytes(16).toString('base64url');
      const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
      res.setHeader('Set-Cookie', `${STATE_COOKIE}=${state}; Path=/; Max-Age=600; HttpOnly; SameSite=Lax${secure}`);
      res.redirect(302, authorizeUrl(req, state));
    });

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

    app.post('/api/strava/disconnect', auth, limiter, requireJson, wrap(async (req, res) => {
      await disconnect();
      res.json({ ok: true });
    }));
  }

  return { mount, status, sync, disconnect, exchangeCode, freshTokens, authorizeUrl, configured };
}

module.exports = { createStrava, encrypt, decrypt, toActivity, requireJson, RUN_TYPES };
