const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');

const { createAuth, remoteIp } = require('./auth');
const { createStore } = require('./store');
const { createPgStore } = require('./pgStore');
const { createRateLimiter } = require('./rateLimit');
const { loadOptions, loadOrCreateSecret } = require('./options');
const { encodeWorkoutFile } = require('./workoutFile');
const { findPreset, toWatchPlan } = require('../../frontend/js/workout');
const { createAdminRouter } = require('./admin');
const { createAccessStore } = require('./admin/accessStore');
const { createManageRouter } = require('./admin/manage');
const { buildExport, DEFAULT_TZ } = require('./exportXlsx');
const { buildCalendar, calendarToken, tokenMatches } = require('./ics');
const { autoLink } = require('./autoLink');
const { createStrava, requireJson, SAME_RUN_MS } = require('./strava');
const { createNotifier } = require('./notify');
const { createGraph } = require('./graph');
const { cleanActivity } = require('./store');

const FRONTEND_DIR = path.join(__dirname, '..', '..', 'frontend');

// Moet gelijk blijven aan SHELL_FILES in frontend/sw.js en de <script>-tags
// in index.html: de hash hierover is de cacheversie van de service worker,
// dus elke wijziging aan een van deze bestanden komt vanzelf door op een
// geïnstalleerde PWA.
const APP_SHELL_FILES = [
  'index.html',
  'css/style.css',
  'js/workout.js',
  'js/stats.js',
  'js/weather.js',
  'js/routeplan.js',
  'js/zones.js',
  'js/coach.js',
  'js/progress.js',
  'js/analysis.js',
  'js/health.js',
  'js/storage.js',
  'js/api.js',
  'js/audio.js',
  'js/runner.js',
  'js/access.js',
  'js/app.js',
  'manifest.webmanifest',
];

// Versie van de add-on (config.yaml), voor /api/admin/v1/meta. De
// Dockerfile kopieert config.yaml mee naar /app/config.yaml.
function readAddonVersion() {
  if (process.env.APP_VERSION) return process.env.APP_VERSION;
  try {
    const yaml = fs.readFileSync(path.join(__dirname, '..', '..', 'config.yaml'), 'utf8');
    const match = /^version:\s*["']?([^"'\s]+)["']?\s*$/m.exec(yaml);
    if (match) return match[1];
  } catch {
    /* hieronder */
  }
  return 'onbekend';
}

function computeAppVersion() {
  const hash = crypto.createHash('sha256');
  for (const file of APP_SHELL_FILES) hash.update(fs.readFileSync(path.join(FRONTEND_DIR, file)));
  return hash.digest('hex').slice(0, 12);
}

// Express 4 vangt geen afgewezen promises op; zo komen fouten uit de
// (async) opslag toch bij de foutafhandeling onderaan.
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function createApp({
  dataDir,
  store = createStore(dataDir),
  accessCode,
  secret,
  trustIngress = false,
  adminTokenRead = '',
  adminTokenWrite = '',
  adminLimits,
  accessLimits,
  auditFile = dataDir ? path.join(dataDir, 'admin-audit.jsonl') : null,
  log = console.log,
  warn = console.warn,
  timeZone = DEFAULT_TZ,
  stravaClientId = '',
  stravaClientSecret = '',
  publicUrl = process.env.PUBLIC_URL || '',
  fetchImpl = globalThis.fetch,
  graphEnv = process.env,
}) {
  const auth = createAuth({ secret, getAccessCode: () => accessCode, trustIngress });
  // API-toegang die in de app beheerd wordt (tokens, beheerderswachtwoord, audit).
  const access = createAccessStore({ store, log });
  const appVersion = computeAppVersion();
  const app = express();
  app.locals.access = access;

  app.disable('x-powered-by');
  // De admin-API parset zelf, ná de tokencontrole (zie admin/index.js).
  // Hoofdletterongevoelig, net als de routering van Express zelf.
  const jsonParser = express.json({ limit: '1mb' });
  const ADMIN_PATH_RE = /^\/api\/admin\/v1(\/|$)/i;
  app.use((req, res, next) => (ADMIN_PATH_RE.test(req.path) ? next() : jsonParser(req, res, next)));
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });

  // Inloggen: streng begrensd per IP (achter de tunnel is dat het
  // cloudflared-adres, dus effectief een globale grens -- prima voor een
  // app met één gebruiker, en precies wat raden van de code onmogelijk maakt).
  const loginLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 10, keyFn: remoteIp });
  const apiLimiter = createRateLimiter({ windowMs: 10 * 1000, max: 60, keyFn: remoteIp });
  // Eigen emmer voor de agenda-feed (zonder login bereikbaar): anders kan
  // iemand zonder token via de tunnel de apiLimiter van de gebruiker opmaken.
  const calendarLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 30, keyFn: remoteIp });

  app.get('/api/auth/status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ authenticated: auth.isAuthenticated(req), configured: Boolean(accessCode), version: appVersion });
  });

  // Inloggen met de toegangscode of met het zelf ingestelde wachtwoord
  // (Instellingen > API-toegang; scrypt-hash in de opslag).
  app.post('/api/auth/login', loginLimiter, wrap(async (req, res) => {
    if (!accessCode) {
      return res.status(409).json({ error: 'not_configured', message: 'Er is nog geen toegangscode ingesteld (ACCESS_CODE op de server).' });
    }
    const given = String(req.body?.code ?? '');
    let via = null;
    // Een kapotte auditregel of wachtwoordopslag mag inloggen met de code niet blokkeren.
    const note = (entry) => access.audit(entry).catch((err) => warn(`Auditregel niet opgeslagen: ${err.message}`));
    if (auth.checkCode(given)) via = 'toegangscode';
    else if (await access.checkPassword(given).catch(() => false)) via = 'wachtwoord';
    if (!via) {
      await note({ action: 'login_rejected', actor: 'onbekend' });
      return res.status(401).json({ error: 'wrong_code', message: 'Onjuiste toegangscode of wachtwoord.' });
    }
    await note({ action: 'login', actor: via });
    auth.setCookie(req, res);
    res.json({ ok: true });
  }));

  app.post('/api/auth/logout', (req, res) => {
    auth.clearCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/sync', auth.requireAccess, apiLimiter, wrap(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await store.snapshot());
  }));

  // Meldingen en de gedeelde agenda (Microsoft Graph).
  const notifier = createNotifier({ store, secret, timeZone, publicUrl, fetchImpl, warn });
  const graph = createGraph({ store, secret, timeZone, publicUrl, fetchImpl, warn, env: graphEnv });
  app.locals.notifier = notifier;
  app.locals.graph = graph;

  app.post('/api/sync', auth.requireAccess, apiLimiter, wrap(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const result = await store.sync(req.body || {});
    // Planning gewijzigd: de agenda volgt (alleen als er iets binnenkwam).
    graph.learnUrl(req);
    if ((req.body?.trainings || []).length || (req.body?.history || []).length) graph.schedule();
    res.json(result);
  }));

  // Training als Apple `.workout`-bestand: openen op de iPhone zet hem in de
  // Workout-app op de Apple Watch. `id` is een eigen training of
  // 'preset-<presetId>' voor een voorbeeld-/schematraining. iOS herkent het
  // bestand aan de extensie, niet aan het MIME-type.
  app.get('/api/watch/:id.workout', auth.requireAccess, apiLimiter, async (req, res, next) => {
    try {
      const id = String(req.params.id);
      let training = null;
      if (id.startsWith('preset-')) training = findPreset(id.slice(7));
      else training = (await store.snapshot()).trainings.find((t) => t.id === id && !t.deleted) || null;
      if (!training) return res.status(404).json({ error: 'not_found', message: 'Training niet gevonden. Synchroniseer eerst.' });
      const file = encodeWorkoutFile(toWatchPlan(training));
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', 'attachment; filename="training.workout"');
      res.send(file);
    } catch (err) {
      next(err);
    }
  });

  // Excel-export van geschiedenis, planning en weekoverzicht.
  app.get('/api/export.xlsx', auth.requireAccess, apiLimiter, wrap(async (req, res) => {
    const snapshot = await store.snapshot();
    // Per-seconde data voor het blad Intervallen (laatste 200 loopjes met data).
    const streams = new Map();
    const withData = (snapshot.activities || []).filter((a) => !a.deleted && a.detail === 'ok').sort((a, b) => b.startedAt - a.startedAt).slice(0, 200);
    for (const a of withData) {
      const s = await store.getStream(a.id);
      if (s) streams.set(a.id, s);
    }
    const file = buildExport(snapshot, { timeZone, streams });
    const day = new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="hardlopen-${day}.xlsx"`);
    res.send(file);
  }));

  // Agenda-feed: het pad (met token) is alleen op te vragen als je ingelogd
  // bent; de feed zelf werkt zonder cookie, want agenda-apps hebben er geen.
  app.get('/api/calendar/info', auth.requireAccess, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ path: `api/calendar/${calendarToken(secret)}.ics` });
  });

  app.get('/api/calendar/:token.ics', calendarLimiter, wrap(async (req, res) => {
    if (!tokenMatches(secret, req.params.token)) return res.status(404).json({ error: 'not_found' });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'inline; filename="hardlopen.ics"');
    res.send(buildCalendar(await store.snapshot(), { timeZone }));
  }));

  // Strava: alleen lezen, tokens versleuteld in de opslag.
  createStrava({ store, secret, clientId: stravaClientId, clientSecret: stravaClientSecret, publicUrl, fetchImpl, warn, afterSync: () => autoLink({ store, timeZone, warn }) }).mount(app, {
    auth: auth.requireAccess,
    limiter: apiLimiter,
    wrap,
  });

  notifier.mount(app, { auth: auth.requireAccess, limiter: apiLimiter, wrap, requireJson });
  graph.mount(app, { auth: auth.requireAccess, limiter: apiLimiter, wrap, requireJson });
  // Import uit Apple Health (sinds 0.9): de browser leest export.zip zelf
  // en stuurt alleen een samenvatting per loopje. Dubbele loopjes (zelfde
  // start ±3 min als een al bekende activiteit) worden overgeslagen.
  app.post('/api/activities/import', auth.requireAccess, apiLimiter, wrap(async (req, res) => {
    const list = Array.isArray(req.body?.activities) ? req.body.activities : null;
    if (!list || list.length > 2000) return res.status(400).json({ error: 'invalid_request', message: 'Verwacht 1 tot 2000 loopjes.' });
    const now = Date.now();
    const known = ((await store.snapshot()).activities || []).filter((a) => !a.deleted).map((a) => a.startedAt);
    const fresh = [];
    for (const raw of list) {
      const startedAt = Math.round(Number(raw?.startedAt));
      if (!Number.isFinite(startedAt) || startedAt <= 0 || startedAt > now) continue;
      if (known.some((t) => Math.abs(t - startedAt) <= SAME_RUN_MS)) continue;
      let rec;
      try {
        rec = cleanActivity({ ...raw, id: `health-${Math.floor(startedAt / 1000).toString(36)}`, updatedAt: now, source: 'health', sport: 'Run', laps: null, bestEfforts: null, detail: null });
      } catch {
        continue;
      }
      known.push(startedAt);
      fresh.push(rec);
    }
    if (fresh.length) await store.putServer('activities', fresh);
    res.json({ imported: fresh.length, skipped: list.length - fresh.length });
  }));

  // 503 als de database weg is, zodat de Docker-healthcheck het ziet.
  app.get('/api/health', wrap(async (req, res) => {
    const ok = await store.health();
    res.status(ok ? 200 : 503).json({ ok, version: appVersion, storage: store.kind });
  }));

  // Admin-API voor het dashboard: eigen auth (Bearer-token), eigen limieten.
  const admin = createAdminRouter({
    store,
    access,
    readToken: adminTokenRead,
    writeToken: adminTokenWrite,
    auditFile,
    appVersion: readAddonVersion(),
    limits: adminLimits,
    timeZone,
    log,
    warn,
  });
  app.use('/api/admin/v1', admin.router);

  // Beheer van die toegang vanuit de app: Instellingen > API-toegang.
  app.use('/api/access', createManageRouter({ access, auth, secret, admin, limits: accessLimits }));

  app.use('/api', (req, res) => res.status(404).json({ error: 'not_found' }));

  // Dynamisch, zodat de cachenaam per deploy verandert en de browser het
  // script zelf nooit uit z'n HTTP-cache haalt.
  app.get('/sw.js', (req, res) => {
    const template = fs.readFileSync(path.join(FRONTEND_DIR, 'sw.js'), 'utf8');
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.send(template.replaceAll('__CACHE_VERSION__', appVersion));
  });

  app.use(express.static(FRONTEND_DIR, { index: 'index.html', setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));

  // De app gebruikt hash-routes (#/...), dus elk ander pad is gewoon de app.
  app.get('*', (req, res) => res.sendFile(path.join(FRONTEND_DIR, 'index.html')));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid_json', message: 'Ongeldige JSON' });
    const status = err.status && err.status < 500 ? err.status : 500;
    if (status >= 500) console.error(err);
    // Bij een 500 geen interne foutcode (bv. 22P05 van PostgreSQL) naar buiten.
    if (status >= 500) return res.status(500).json({ error: 'internal_error', message: 'Interne fout' });
    res.status(status).json({ error: err.code || 'internal_error', message: err.message });
  });

  return app;
}

const isTrue = (v) => /^(1|true|yes|on)$/i.test(String(v || '').trim());

async function main() {
  const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', '..', '..', 'data');
  const trustIngress = isTrue(process.env.HA_INGRESS);
  const { accessCode, adminTokenRead, adminTokenWrite, stravaClientId, stravaClientSecret } = loadOptions(dataDir);
  const port = Number(process.env.PORT) || 3200;

  let store;
  let secret;
  if (process.env.DATABASE_URL) {
    store = await createPgStore(process.env.DATABASE_URL);
    secret = process.env.SESSION_SECRET || (await store.loadOrCreateSecret());
  } else {
    fs.mkdirSync(dataDir, { recursive: true });
    store = createStore(dataDir);
    secret = loadOrCreateSecret(dataDir);
  }

  if (!accessCode) {
    if (!trustIngress) {
      // Standalone is de code de enige toegang: zonder code is de app onbruikbaar.
      console.error('Geen toegangscode ingesteld: zet ACCESS_CODE (of ACCESS_CODE_FILE).');
      process.exit(1);
    }
    console.warn('Geen toegangscode ingesteld: de app werkt alleen via het Home Assistant-zijpaneel (ingress) tot je access_code invult.');
  }

  // Standalone (Postgres, alleen-lezen container) is er geen /data: dan
  // alleen de regel in de log, tenzij ADMIN_AUDIT_FILE naar een volume wijst.
  const auditFile = process.env.ADMIN_AUDIT_FILE || (process.env.DATABASE_URL ? null : path.join(dataDir, 'admin-audit.jsonl'));
  let timeZone = process.env.APP_TIMEZONE || DEFAULT_TZ;
  try {
    new Intl.DateTimeFormat('nl-NL', { timeZone });
  } catch {
    console.warn(`Onbekende tijdzone APP_TIMEZONE=${timeZone}; ${DEFAULT_TZ} gebruikt.`);
    timeZone = DEFAULT_TZ;
  }
  const app = createApp({ dataDir, auditFile, store, accessCode, secret, trustIngress, adminTokenRead, adminTokenWrite, timeZone, stravaClientId, stravaClientSecret });
  const server = app.listen(port, () => {
    console.log(`Hardlopen luistert op poort ${port} (opslag: ${store.kind}, ingress: ${trustIngress ? 'aan' : 'uit'})`);
  });

  // Meldingen: elke minuut kijken of er iets verstuurd moet worden.
  // Agenda: elk kwartier gelijktrekken (ook zonder sync, bv. omdat een dag
  // voorbij is of iemand een afspraak met de hand verwijderde).
  const { notifier, graph } = app.locals;
  const quietly = (label) => (err) => console.warn(`${label}: ${err.message}`);
  const timers = [
    setInterval(() => notifier.tick().catch(quietly('Meldingen controleren mislukt')), 60 * 1000),
    setInterval(() => graph.sync().catch(quietly('Agenda bijwerken mislukt')), 15 * 60 * 1000),
  ];
  setTimeout(() => graph.sync().catch(quietly('Agenda bijwerken mislukt')), 20 * 1000).unref();

  // Netjes afsluiten bij `docker stop`: lopende verzoeken afmaken, pool sluiten.
  const shutdown = () => {
    timers.forEach(clearInterval);
    server.close(() =>
      app.locals.access
        .flushUsage(true)
        .catch(() => {})
        .then(() => store.close())
        .finally(() => process.exit(0)),
    );
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`Starten mislukt: ${err.message}`);
    process.exit(1);
  });
}

module.exports = { createApp, APP_SHELL_FILES, readAddonVersion };
