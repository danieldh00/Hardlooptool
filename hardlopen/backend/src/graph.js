const crypto = require('crypto');
const Workout = require('../../frontend/js/workout');
const Stats = require('../../frontend/js/stats');
const { encrypt, decrypt } = require('./strava');
const { localParts } = require('./zonedTime');
const { createGraphSetup } = require('./graphSetup');
const { createRateLimiter } = require('./rateLimit');

// Gedeelde agenda via Microsoft Graph: geplande trainingen komen als
// afspraak in een Microsoft 365-agenda (bv. de gezamenlijke agenda van een
// gedeeld account) en lopen mee met de planning. Daarnaast leest het scherm
// "Deze week" de afspraken uit die agenda, zodat je ziet wanneer het past.
//
// Authenticatie: app-only (client credentials) met een eigen
// app-registratie in Entra ID en de toepassingsmachtiging
// Calendars.ReadWrite, bij voorkeur via RBAC for Applications beperkt tot
// die ene mailbox (zie DOCS.md). Geen gebruikerstoken dat kan verlopen; het
// clientgeheim wel (max. 24 maanden), daarom staat de vervaldatum in de status.
//
// Instellingen uit de omgeving (GRAPH_TENANT_ID, GRAPH_CLIENT_ID,
// GRAPH_CLIENT_SECRET, GRAPH_MAILBOX, optioneel GRAPH_CALENDAR_ID) of, als
// die leeg zijn, in de app ingevuld (versleuteld in meta `graph-config`).
// Welke afspraken van ons zijn staat in meta `graph` (training|dag -> id).

const LOGIN = 'https://login.microsoftonline.com';
const API = 'https://graph.microsoft.com/v1.0';
const TIMEOUT_MS = 15_000;
const PAST_DAYS = 7; // ✅ bij gelopen trainingen nog een week bijwerken
const AHEAD_DAYS = 120;
const MAX_CHANGES = 100; // per ronde; de rest bij de volgende
const MARKER = 'Gepland met Hardlopen';

// Graph kent Windows-tijdzonenamen het best.
const WINDOWS_TZ = { 'Europe/Amsterdam': 'W. Europe Standard Time', 'Europe/Brussels': 'Romance Standard Time', UTC: 'UTC' };

const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TENANT_RE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9-]+(\.[a-z0-9-]+)+)$/i;
const MAILBOX_RE = /^[^\s@/?#]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
const CALENDAR_RE = /^[A-Za-z0-9=_+/-]{10,300}$/;

function httpError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

function cleanConfig(input) {
  const c = {
    tenantId: String(input?.tenantId || '').trim(),
    clientId: String(input?.clientId || '').trim(),
    clientSecret: String(input?.clientSecret || '').trim(),
    mailbox: String(input?.mailbox || '').trim().toLowerCase(),
    calendarId: String(input?.calendarId || '').trim(),
  };
  if (!TENANT_RE.test(c.tenantId)) throw httpError(400, 'invalid_request', 'Ongeldige tenant (id of domein)');
  if (!GUID_RE.test(c.clientId)) throw httpError(400, 'invalid_request', 'Ongeldige client-id (GUID)');
  if (!c.clientSecret || c.clientSecret.length > 200) throw httpError(400, 'invalid_request', 'Vul het clientgeheim in');
  if (!MAILBOX_RE.test(c.mailbox)) throw httpError(400, 'invalid_request', 'Ongeldig e-mailadres van de agenda');
  if (c.calendarId && !CALENDAR_RE.test(c.calendarId)) throw httpError(400, 'invalid_request', 'Ongeldige agenda-id');
  const expires = String(input?.secretExpires || '');
  if (/^\d{4}-\d{2}-\d{2}/.test(expires)) c.secretExpires = expires.slice(0, 10);
  return c;
}

function configFromEnv(env = process.env) {
  if (!env.GRAPH_TENANT_ID && !env.GRAPH_CLIENT_ID) return null;
  return cleanConfig({ tenantId: env.GRAPH_TENANT_ID, clientId: env.GRAPH_CLIENT_ID, clientSecret: env.GRAPH_CLIENT_SECRET, mailbox: env.GRAPH_MAILBOX, calendarId: env.GRAPH_CALENDAR_ID });
}

const hashOf = (obj) => crypto.createHash('sha256').update(JSON.stringify(obj)).digest('base64url').slice(0, 16);

// Wandklok + minuten, als 'JJJJ-MM-DDTUU:MM:00' (Graph rekent in `timeZone`).
function wallPlus(day, time, minutes) {
  const [y, m, d] = day.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  return new Date(Date.UTC(y, m - 1, d, h, mi) + minutes * 60000).toISOString().slice(0, 19);
}

// Gewenste afspraken (sleutel `trainingId|dag`) binnen het venster.
const escapeHtml = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Link naar het startscherm van de training in de app.
function trainingLink(appUrl, id) {
  return `${appUrl}/#/run/${encodeURIComponent(id)}`;
}

function desiredEvents(snapshot, { today, timeZone, appUrl = '' }) {
  const from = Stats.addDays(today, -PAST_DAYS);
  const to = Stats.addDays(today, AHEAD_DAYS);
  const tz = WINDOWS_TZ[timeZone] || timeZone;
  const done = new Set(snapshot.history.filter((h) => !h.deleted).map((h) => `${h.trainingId}|${Stats.dayOf(h.startedAt, timeZone)}`));
  const out = new Map();
  for (const t of snapshot.trainings) {
    if (t.deleted) continue;
    for (const day of t.plannedDates || []) {
      if (day < from || day > to) continue;
      const key = `${t.id}|${day}`;
      const time = t.plannedTimes?.[day] || null;
      const minutes = Math.max(30, Math.ceil(Workout.totalDuration(t) / 60 / 15) * 15);
      const lines = [`Duur: ${Workout.formatDuration(Workout.totalDuration(t))}`, `Opbouw: ${Workout.outline(t)}`, t.notes || ''];
      const body = appUrl
        ? {
            contentType: 'html',
            content: `<p><a href="${escapeHtml(trainingLink(appUrl, t.id))}">▶ Training openen in Hardlopen</a></p>${lines
              .filter(Boolean)
              .map((l) => `<p>${escapeHtml(l).replace(/\n/g, '<br>')}</p>`)
              .join('')}<p><small>${MARKER}</small></p>`,
          }
        : { contentType: 'text', content: [...lines, '', MARKER].join('\n') };
      const event = {
        subject: `${done.has(key) ? '✅' : '🏃'} Hardlopen: ${t.name}`,
        body,
        start: { dateTime: time ? wallPlus(day, time, 0) : `${day}T00:00:00`, timeZone: tz },
        end: { dateTime: time ? wallPlus(day, time, minutes) : `${Stats.addDays(day, 1)}T00:00:00`, timeZone: tz },
        isAllDay: !time,
        showAs: time ? 'busy' : 'free',
        isReminderOn: false,
      };
      out.set(key, { day, event, hash: hashOf(event) });
    }
  }
  return out;
}

function createGraph({ store, secret, timeZone, publicUrl = '', fetchImpl = globalThis.fetch, now = () => Date.now(), warn = console.warn, env = process.env, setup = createGraphSetup({ fetchImpl, now }) }) {
  let envConfig = null;
  try {
    envConfig = configFromEnv(env);
  } catch (err) {
    warn(`Graph-instellingen in de omgeving ongeldig: ${err.message}`);
  }
  let token = null; // { value, expiresAt, for }
  // Adres van de app voor de link in de afspraak: PUBLIC_URL, anders het
  // https-adres waarop de app het laatst (ingelogd) gebruikt werd.
  let learnedUrl = '';
  function learnUrl(req) {
    if (publicUrl) return;
    const host = String(req.headers.host || '');
    if (req.headers['x-forwarded-proto'] === 'https' && /^[a-z0-9.-]+(:\d{1,5})?$/i.test(host)) learnedUrl = `https://${host.toLowerCase()}`;
  }

  let queue = Promise.resolve();
  function serial(fn) {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  }

  async function getConfig() {
    if (envConfig) return { ...envConfig, source: 'env' };
    const c = decrypt(secret, await store.getMeta('graph-config'));
    return c ? { ...c, source: 'app' } : null;
  }

  async function loadState() {
    return decrypt(secret, await store.getMeta('graph')) || { events: {} };
  }
  const saveState = (state) => store.setMeta('graph', encrypt(secret, state));

  async function accessToken(config) {
    const id = `${config.tenantId}|${config.clientId}|${hashOf(config.clientSecret)}`;
    if (token && token.for === id && token.expiresAt - 120_000 > now()) return token.value;
    const res = await fetchImpl(`${LOGIN}/${encodeURIComponent(config.tenantId)}/oauth2/v2.0/token`, {
      method: 'POST',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }).toString(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      const code = String(data.error_codes?.[0] || data.error || res.status);
      throw httpError(424, 'graph_auth', `Aanmelden bij Microsoft mislukt (${code}). Controleer tenant, client-id en clientgeheim.`);
    }
    token = { value: data.access_token, expiresAt: now() + (Number(data.expires_in) || 3600) * 1000, for: id };
    return token.value;
  }

  async function call(config, method, path, body, extraHeaders = {}) {
    const res = await fetchImpl(`${API}${path}`, {
      method,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Authorization: `Bearer ${await accessToken(config)}`, ...(body ? { 'Content-Type': 'application/json' } : {}), ...extraHeaders },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 204) return { status: 204, data: null };
    const data = await res.json().catch(() => null);
    return { status: res.status, data };
  }

  function failure(status) {
    if (status === 401 || status === 403) return httpError(424, 'graph_forbidden', 'Geen toegang tot de agenda. Controleer de machtiging Calendars.ReadWrite voor deze mailbox.');
    if (status === 404) return httpError(424, 'graph_not_found', 'Agenda of mailbox niet gevonden.');
    if (status === 429) return httpError(429, 'rate_limited', 'Microsoft vraagt om even te wachten; volgende ronde opnieuw.');
    return httpError(424, 'graph_error', `Microsoft Graph gaf een fout (${status}).`);
  }

  const mailboxPath = (c) => `/users/${encodeURIComponent(c.mailbox)}`;
  const calendarPath = (c) => (c.calendarId ? `${mailboxPath(c)}/calendars/${encodeURIComponent(c.calendarId)}` : `${mailboxPath(c)}/calendar`);

  // Zet de agenda gelijk aan de planning. Alleen afspraken die de app zelf
  // maakte worden gewijzigd of verwijderd.
  async function doSync() {
    const config = await getConfig();
    if (!config) return { configured: false };
    const state = await loadState();
    const today = localParts(now(), timeZone).day;
    const from = Stats.addDays(today, -PAST_DAYS);
    if (learnedUrl) state.appUrl = learnedUrl;
    const appUrl = publicUrl ? publicUrl.replace(/\/+$/, '') : state.appUrl || '';
    const desired = desiredEvents(await store.snapshot(), { today, timeZone, appUrl });
    const counts = { created: 0, updated: 0, deleted: 0 };
    let changes = 0;
    try {
      for (const [key, mapped] of Object.entries(state.events)) {
        if (desired.has(key)) continue;
        if (mapped.day < from) {
          delete state.events[key]; // verleden: laten staan, niet meer volgen
          continue;
        }
        if (changes++ >= MAX_CHANGES) break;
        const r = await call(config, 'DELETE', `${mailboxPath(config)}/events/${encodeURIComponent(mapped.id)}`);
        if (r.status !== 204 && r.status !== 404) throw failure(r.status);
        delete state.events[key];
        counts.deleted++;
      }
      for (const [key, want] of desired) {
        const mapped = state.events[key];
        if (mapped && mapped.hash === want.hash) continue;
        if (changes++ >= MAX_CHANGES) break;
        if (mapped) {
          const r = await call(config, 'PATCH', `${mailboxPath(config)}/events/${encodeURIComponent(mapped.id)}`, want.event);
          if (r.status === 200) {
            state.events[key] = { id: mapped.id, hash: want.hash, day: want.day };
            counts.updated++;
            continue;
          }
          if (r.status !== 404) throw failure(r.status);
          // Met de hand verwijderd: opnieuw aanmaken.
        }
        const r = await call(config, 'POST', `${calendarPath(config)}/events`, want.event);
        if (r.status !== 201 || !r.data?.id) throw failure(r.status);
        state.events[key] = { id: r.data.id, hash: want.hash, day: want.day };
        counts.created++;
      }
      state.lastSync = now();
      state.lastError = null;
    } catch (err) {
      state.lastError = { at: now(), message: err.message };
      await saveState(state);
      throw err;
    }
    await saveState(state);
    return { configured: true, ...counts };
  }

  let running = null;
  function sync() {
    if (!running) running = serial(doSync).finally(() => { running = null; });
    return running;
  }

  // Na een wijziging in de planning: even wachten, zodat meerdere syncs
  // vlak na elkaar één ronde opleveren.
  let timer = null;
  function schedule(delayMs = 5000) {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      sync().catch((err) => warn(`Agenda bijwerken mislukt: ${err.message}`));
    }, delayMs);
    timer.unref?.();
  }

  // Afspraken in de agenda voor 7 dagen vanaf `start` (voor "Deze week").
  async function week(start) {
    const config = await getConfig();
    if (!config) return { configured: false, events: [] };
    const state = await serial(loadState);
    const ours = new Set(Object.values(state.events).map((e) => e.id));
    const tz = WINDOWS_TZ[timeZone] || timeZone;
    const q = new URLSearchParams({
      startDateTime: `${start}T00:00:00`,
      endDateTime: `${Stats.addDays(start, 7)}T00:00:00`,
      $select: 'subject,start,end,isAllDay,showAs,isCancelled,sensitivity',
      $orderby: 'start/dateTime',
      $top: '200',
    });
    // startDateTime zonder offset telt in de tijdzone uit de Prefer-header.
    const r = await call(config, 'GET', `${calendarPath(config)}/calendarView?${q}`, null, { Prefer: `outlook.timezone="${tz}"` });
    if (r.status !== 200) throw failure(r.status);
    const events = (r.data?.value || [])
      .filter((e) => !e.isCancelled)
      .map((e) => ({
        day: String(e.start?.dateTime || '').slice(0, 10),
        endDay: String(e.end?.dateTime || '').slice(0, 10),
        start: e.isAllDay ? null : String(e.start?.dateTime || '').slice(11, 16),
        end: e.isAllDay ? null : String(e.end?.dateTime || '').slice(11, 16),
        // Privé-afspraken: alleen dat er iets staat, niet wat.
        subject: e.sensitivity === 'private' || e.sensitivity === 'confidential' ? 'Bezet' : String(e.subject || '(geen onderwerp)').slice(0, 120),
        allDay: Boolean(e.isAllDay),
        free: e.showAs === 'free',
        ours: ours.has(e.id),
      }));
    return { configured: true, events };
  }

  async function status() {
    const config = await getConfig();
    const state = await loadState();
    return {
      configured: Boolean(config),
      source: config?.source || null,
      mailbox: config?.mailbox || null,
      secretExpires: config?.secretExpires || null,
      lastSync: state.lastSync || null,
      lastError: state.lastError || null,
      events: Object.keys(state.events).length,
    };
  }

  // Instellingen uit de app: eerst testen (token + agenda lezen).
  async function configure(input) {
    if (envConfig) throw httpError(409, 'env_config', 'De koppeling staat in de serverconfiguratie (GRAPH_*) en kan hier niet gewijzigd worden.');
    const config = cleanConfig(input);
    token = null;
    const r = await call(config, 'GET', `${calendarPath(config)}?$select=name`);
    if (r.status !== 200) throw Object.assign(failure(r.status), { status: 400 });
    await serial(async () => {
      await store.setMeta('graph-config', encrypt(secret, config));
      await saveState({ events: {} });
    });
    return { calendar: r.data?.name || null };
  }

  // Ontkoppelen: toekomstige afspraken van de app opruimen, dan vergeten.
  async function disconnect() {
    if (envConfig) throw httpError(409, 'env_config', 'De koppeling staat in de serverconfiguratie (GRAPH_*); haal hem daar weg.');
    return serial(async () => {
      const config = await getConfig();
      const state = await loadState();
      const today = localParts(now(), timeZone).day;
      if (config) {
        for (const mapped of Object.values(state.events).filter((e) => e.day >= today)) {
          try {
            await call(config, 'DELETE', `${mailboxPath(config)}/events/${encodeURIComponent(mapped.id)}`);
          } catch (err) {
            warn(`Agenda-afspraak verwijderen mislukt: ${err.message}`);
          }
        }
      }
      await store.setMeta('graph-config', null);
      await store.setMeta('graph', null);
      token = null;
    });
  }

  // Automatisch inrichten (zoals in Aquatech): inloggen met een Microsoft-
  // code, daarna maakt graphSetup de app-registratie aan.
  async function saveProvisioned(result) {
    const config = cleanConfig({ tenantId: result.tenantId, clientId: result.clientId, clientSecret: result.clientSecret, mailbox: result.mailbox, secretExpires: result.secretExpires });
    token = null;
    await serial(async () => {
      await store.setMeta('graph-config', encrypt(secret, config));
      await saveState({ events: {} });
    });
  }

  function mount(app, { auth, limiter, wrap, requireJson }) {
    const setupLimiter = createRateLimiter({ windowMs: 60 * 60 * 1000, max: 10, keyFn: () => 'graph-setup' });
    const noEnv = (req, res, next) =>
      envConfig ? res.status(409).json({ error: 'env_config', message: 'De koppeling staat in de serverconfiguratie (GRAPH_*).' }) : next();

    app.post('/api/agenda/setup', auth, setupLimiter, requireJson, noEnv, wrap(async (req, res) => {
      const mailbox = String(req.body?.mailbox || '').trim().toLowerCase();
      if (!MAILBOX_RE.test(mailbox)) return res.status(400).json({ error: 'invalid_request', message: 'Vul het e-mailadres van de agenda in' });
      res.setHeader('Cache-Control', 'no-store');
      res.json(await setup.start({ mailbox }));
    }));

    app.post('/api/agenda/setup/:id/poll', auth, limiter, requireJson, noEnv, wrap(async (req, res) => {
      const outcome = await setup.poll(String(req.params.id));
      if (outcome.status !== 'done') return res.json({ status: outcome.status, message: outcome.message });
      await saveProvisioned(outcome.result);
      setup.cancel(String(req.params.id));
      // De nieuwe machtiging heeft bij Microsoft even nodig; de eerste
      // ronde over een minuut, daarna elk kwartier.
      schedule(60_000);
      const { organization, secretExpires, mailbox } = outcome.result;
      res.json({ status: 'done', organization, secretExpires, mailbox });
    }));

    app.post('/api/agenda/setup/:id/cancel', auth, limiter, requireJson, (req, res) => {
      setup.cancel(String(req.params.id));
      res.json({ ok: true });
    });

    app.get('/api/agenda/status', auth, limiter, wrap(async (req, res) => {
      learnUrl(req);
      res.setHeader('Cache-Control', 'no-store');
      res.json(await status());
    }));

    app.get('/api/agenda/week', auth, limiter, wrap(async (req, res) => {
      const start = String(req.query.start || '');
      if (!Workout.isDate(start)) return res.status(400).json({ error: 'invalid_request', message: 'Ongeldige startdatum' });
      res.setHeader('Cache-Control', 'no-store');
      res.json(await week(start));
    }));

    app.post('/api/agenda/sync', auth, limiter, requireJson, wrap(async (req, res) => {
      res.json(await sync());
    }));

    app.post('/api/agenda/config', auth, limiter, requireJson, wrap(async (req, res) => {
      const result = await configure(req.body || {});
      schedule(0);
      res.json({ ok: true, ...result });
    }));

    app.post('/api/agenda/disconnect', auth, limiter, requireJson, wrap(async (req, res) => {
      await disconnect();
      res.json({ ok: true });
    }));
  }

  return { mount, sync, schedule, week, status, configure, disconnect, getConfig, learnUrl };
}

module.exports = { createGraph, desiredEvents, trainingLink, cleanConfig, configFromEnv, MARKER };
