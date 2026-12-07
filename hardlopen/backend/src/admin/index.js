const crypto = require('crypto');
const express = require('express');

const { createTokenAuth } = require('./tokens');
const { createAuditLog } = require('./audit');
const { createRateLimiter } = require('../rateLimit');
const { CONTRACT_VERSION, COLLECTIONS, findCollection, describeCollection } = require('./collections');
const { buildOpenApi } = require('./openapi');
const { buildSummary } = require('./summary');

// Admin-API voor beheer vanuit een extern dashboard (server-naar-server).
// Gemount op /api/admin/v1. Alleen Authorization: Bearer <token>; cookies,
// ingress en de toegangscode tellen hier niet.

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const REQUEST_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function sendError(res, status, error, message, extra = {}) {
  res.status(status).json({ error, ...(message ? { message } : {}), ...extra });
}

function encodeCursor(item) {
  return Buffer.from(JSON.stringify({ c: item.changedAt, i: item.id })).toString('base64url');
}

function decodeCursor(raw) {
  try {
    const { c, i } = JSON.parse(Buffer.from(String(raw), 'base64url').toString('utf8'));
    if (Number.isFinite(c) && typeof i === 'string' && ID_RE.test(i)) return { changedAt: c, id: i };
  } catch {
    /* hieronder */
  }
  return null;
}

const wrapMw = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function parseIntParam(value, { min, max, fallback }) {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(String(value))) return NaN;
  const n = Number(value);
  return n < min || n > max ? NaN : n;
}

// access: tokens uit de app zelf (admin/accessStore.js). readToken/writeToken
// uit env of secret blijven als terugval werken.
function createAdminRouter({ store, access = null, readToken, writeToken, auditFile, appVersion, log = console.log, warn = console.warn, limits = {}, timeZone: summaryTimeZone }) {
  const tokens = createTokenAuth({ readToken, writeToken, warn });
  const audit = createAuditLog({ file: auditFile, log, warn });
  if (tokens.configured) log(`Admin-API: token(s) uit de serverconfiguratie actief (terugval; beheer tokens liever in de app).`);
  const router = express.Router();
  const ctx = { store };

  // Ook gebruikt door het scherm "Koppeling testen" (zelfde inhoud als /meta).
  async function meta() {
    const collections = [];
    for (const c of COLLECTIONS) collections.push({ ...describeCollection(c), count: await c.count(ctx) });
    return { contractVersion: CONTRACT_VERSION, app: 'hardlopen', appVersion, serverTime: Date.now(), collections };
  }

  // Sleutel = scope + soort actie, niet het IP: achter de tunnel komt alles
  // van cloudflared. Mislukte pogingen delen één emmer.
  const readLimiter = createRateLimiter({ windowMs: 60 * 1000, max: limits.read ?? 120, keyFn: (req) => `read:${req.admin?.scope}` });
  const writeLimiter = createRateLimiter({ windowMs: 60 * 1000, max: limits.write ?? 30, keyFn: (req) => `write:${req.admin?.scope}` });
  const failLimiter = createRateLimiter({ windowMs: 60 * 1000, max: limits.fail ?? 30, keyFn: () => 'unauthorized' });

  const enabled = async () => tokens.configured || Boolean(access && (await access.hasActiveTokens()));

  async function authenticate(header) {
    const envToken = tokens.authenticate(header);
    if (envToken) return { ...envToken, id: `env-${envToken.scope}`, name: `serverconfiguratie (${envToken.scope === 'write' ? 'schrijven' : 'lezen'})` };
    if (!access) return null;
    const match = /^Bearer\s+(\S+)\s*$/i.exec(String(header || ''));
    return match ? access.authenticate(match[1]) : null;
  }

  router.use(wrapMw(async (req, res, next) => {
    // Geen enkel geldig token ingesteld: de API bestaat niet.
    if (!(await enabled())) return sendError(res, 404, 'not_found');

    const given = req.headers['x-request-id'];
    req.requestId = typeof given === 'string' && REQUEST_ID_RE.test(given) ? given : crypto.randomUUID();
    res.setHeader('X-Request-Id', req.requestId);
    res.setHeader('Cache-Control', 'no-store');

    req.admin = await authenticate(req.headers.authorization);
    if (!req.admin) {
      return failLimiter(req, res, () => sendError(res, 401, 'unauthorized'));
    }
    // Laatst gebruikt / laatst gesynct (= een collectielijst opgehaald).
    if (access) {
      const isList = req.method === 'GET' && /^\/[^/]+\/?$/.test(req.path) && !/^\/(meta|openapi\.json)\/?$/i.test(req.path);
      access.touch(req.admin.id, { sync: isList }).catch((err) => warn(`Tokengebruik niet bijgewerkt: ${err.message}`));
    }

    // Auditregel pas na geslaagde authenticatie, en niet bij 429: anders kan
    // iedereen zonder token met een stroom verzoeken het auditbestand laten
    // roteren en zo de echte regels wegdrukken.
    if (WRITE_METHODS.has(req.method)) {
      const [collection, id] = req.path.split('/').filter(Boolean);
      res.on('finish', () => {
        if (res.statusCode === 429) return;
        const entry = {
          ts: Date.now(),
          requestId: req.requestId,
          scope: req.admin.scope,
          method: req.method,
          collection: collection && ID_RE.test(collection) ? collection : null,
          id: res.locals.auditId || (id && ID_RE.test(id) ? id : null),
          status: res.statusCode,
        };
        audit.write(entry);
        if (access) {
          access
            .audit({ action: 'api_write', actor: `token: ${req.admin.name}`, target: `${entry.method} ${entry.collection || '-'}${entry.id ? `/${entry.id}` : ''}`, status: entry.status, requestId: entry.requestId })
            .catch((err) => warn(`Auditregel niet opgeslagen: ${err.message}`));
        }
      });
    }

    if (WRITE_METHODS.has(req.method)) {
      if (!req.admin.scopes.includes('write')) return sendError(res, 403, 'forbidden');
      return writeLimiter(req, res, next);
    }
    return readLimiter(req, res, next);
  }));

  // JSON pas na de authenticatie parsen (de app-brede parser slaat
  // /api/admin/v1 over): zo krijgt een verzoek zonder geldig token altijd
  // 401/404, ook met kapotte JSON, en lopen parsefouten via de foutafhandeling
  // en auditregel hieronder.
  router.use(express.json({ limit: '1mb' }));

  const wrap = wrapMw;

  router.get('/meta', wrap(async (req, res) => {
    res.json(await meta());
  }));

  // Kerncijfers in één plat object, voor sensoren in Home Assistant
  // (REST-sensor met json_attributes) of een dashboardtegel (sinds 1.6.0).
  router.get('/summary', wrap(async (req, res) => {
    res.json(buildSummary(await store.snapshot(), { timeZone: summaryTimeZone }));
  }));

  router.get('/openapi.json', (req, res) => res.json(buildOpenApi({ appVersion })));

  // Zoekt de collectie op en controleert of de actie mag (405 + Allow).
  function collection(kind) {
    return (req, res, next) => {
      const c = findCollection(req.params.c);
      if (!c) return sendError(res, 404, 'not_found', 'Onbekende collectie');
      const allowed = kind === 'item'
        ? ['GET', ...(c.writable ? ['PUT'] : []), ...(c.deletable ? ['DELETE'] : [])]
        : ['GET', ...(c.creatable ? ['POST'] : [])];
      if (!allowed.includes(req.method)) {
        res.setHeader('Allow', allowed.join(', '));
        return sendError(res, 405, 'method_not_allowed', 'Deze collectie ondersteunt deze actie niet');
      }
      if (kind === 'item' && !ID_RE.test(req.params.id)) return sendError(res, 404, 'not_found', 'Record niet gevonden');
      req.collection = c;
      next();
    };
  }

  const ifMatchOf = (req) => {
    const raw = req.headers['if-match'];
    if (raw === undefined) return undefined;
    // Zowel 123 als "123" (ETag-stijl) accepteren.
    const n = Number(String(raw).trim().replace(/^W\//, '').replace(/^"|"$/g, ''));
    return Number.isFinite(n) ? n : -1;
  };

  router.get('/:c', collection('list'), wrap(async (req, res) => {
    const since = parseIntParam(req.query.since, { min: 0, max: Number.MAX_SAFE_INTEGER, fallback: 0 });
    const limit = parseIntParam(req.query.limit, { min: 1, max: 500, fallback: 100 });
    if (Number.isNaN(since)) return sendError(res, 400, 'invalid_request', 'since moet een tijd in epoch-milliseconden zijn');
    if (Number.isNaN(limit)) return sendError(res, 400, 'invalid_request', 'limit moet tussen 1 en 500 liggen');
    let after = null;
    if (req.query.cursor !== undefined) {
      after = decodeCursor(req.query.cursor);
      if (!after) return sendError(res, 400, 'invalid_request', 'Ongeldige cursor');
    }
    const page = await req.collection.list(ctx, { since, after, limit });
    res.json({
      items: page.items,
      nextCursor: page.more && page.items.length ? encodeCursor(page.items[page.items.length - 1]) : null,
      serverTime: page.serverTime,
    });
  }));

  router.get('/:c/:id', collection('item'), wrap(async (req, res) => {
    const item = await req.collection.get(ctx, req.params.id);
    if (!item) return sendError(res, 404, 'not_found', 'Record niet gevonden');
    res.json(item);
  }));

  router.post('/:c', collection('list'), wrap(async (req, res) => {
    const item = await req.collection.create(ctx, req.body);
    res.locals.auditId = item.id;
    res.status(201).json(item);
  }));

  router.put('/:c/:id', collection('item'), wrap(async (req, res) => {
    const ifMatch = ifMatchOf(req);
    if (ifMatch === undefined) return sendError(res, 428, 'precondition_required', 'Stuur de versie mee in If-Match');
    res.json(await req.collection.update(ctx, req.params.id, req.body, ifMatch));
  }));

  router.delete('/:c/:id', collection('item'), wrap(async (req, res) => {
    const ifMatch = ifMatchOf(req);
    if (ifMatch === undefined) return sendError(res, 428, 'precondition_required', 'Stuur de versie mee in If-Match');
    await req.collection.remove(ctx, req.params.id, ifMatch);
    res.status(204).end();
  }));

  router.use((req, res) => sendError(res, 404, 'not_found'));

  // Fouten uit opslag/validatie: status en Nederlandse melding doorgeven.
  // eslint-disable-next-line no-unused-vars
  router.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return sendError(res, 400, 'invalid_json', 'Ongeldige JSON');
    if (err.code === 'version_conflict') return sendError(res, 412, 'version_conflict', err.message, { current: err.current || null });
    const status = err.status && err.status < 500 ? err.status : 500;
    if (status >= 500) console.error(err);
    const code = status >= 500 ? 'internal_error' : err.code || 'invalid_request';
    return sendError(res, status, code, status >= 500 ? 'Interne fout' : err.message);
  });

  return { router, configured: tokens.configured, envTokens: tokens.list, enabled, meta };
}

module.exports = { createAdminRouter, encodeCursor, decodeCursor };
