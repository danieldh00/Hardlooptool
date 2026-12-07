const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);

// API-toegang die in de app zelf beheerd wordt (Instellingen > API-toegang):
// tokens voor de admin-API, het beheerderswachtwoord en het auditlog. Alles
// staat via store.getMeta/setMeta in de opslag (Postgres: app_meta, JSON:
// integrations.json), dus het werkt met beide backends en zonder migratie.
//
// - Van een token bewaren we alleen de SHA-256 (het token zelf is 256 bits
//   willekeur, dus een trage hash voegt niets toe) en een hint (laatste 4).
// - Het wachtwoord staat als scrypt-hash met eigen salt.
// - Gebruik (laatst gebruikt / laatst gesynct) staat apart, zodat de
//   tokenlijst alleen bij beheeracties verandert.

const KEYS = { tokens: 'admin_tokens', usage: 'admin_token_usage', password: 'admin_password', audit: 'admin_audit' };
const TOKEN_PREFIX = 'hlt_';
const TOKEN_RE = /^hlt_[A-Za-z0-9_-]{43}$/;
const SCOPES = { read: ['read'], write: ['read', 'write'] };
const MAX_TOKENS = 50;
const MAX_AUDIT = 500;
const MIN_PASSWORD = 12;
const MAX_PASSWORD = 256;
const NAME_MAX = 60;
const USAGE_FLUSH_MS = 60 * 1000;
const CACHE_MS = 30 * 1000;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };

const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest();

function badRequest(message, code = 'invalid_request') {
  const err = new Error(message);
  err.status = 400;
  err.code = code;
  return err;
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const { N, r, p } = SCRYPT_PARAMS;
  const hash = await scrypt(password, salt, 32, { N, r, p, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [N, r, p] = parts.slice(1, 4).map(Number);
  const salt = Buffer.from(parts[4], 'base64url');
  const expected = Buffer.from(parts[5], 'base64url');
  const actual = await scrypt(String(password), salt, expected.length, { N, r, p, maxmem: 64 * 1024 * 1024 });
  return crypto.timingSafeEqual(actual, expected);
}

function checkNewPassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
    throw badRequest(`Kies een wachtwoord van minimaal ${MIN_PASSWORD} tekens.`, 'weak_password');
  }
  if (password.length > MAX_PASSWORD) throw badRequest('Wachtwoord is te lang.', 'weak_password');
}

function cleanName(name) {
  const value = String(name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!value) throw badRequest('Geef het token een naam, bv. "Dashboard".');
  if (value.length > NAME_MAX) throw badRequest(`Naam is te lang (max. ${NAME_MAX} tekens).`);
  return value;
}

function publicToken(t, usage = {}) {
  return {
    id: t.id,
    name: t.name,
    scope: t.scope,
    hint: `…${t.hint}`,
    createdAt: t.createdAt,
    revokedAt: t.revokedAt || null,
    rotatedTo: t.rotatedTo || null,
    lastUsedAt: usage.lastUsedAt || null,
    lastSyncAt: usage.lastSyncAt || null,
  };
}

function createAccessStore({ store, now = Date.now, log = console.log } = {}) {
  // Eén proces (één container): schrijfacties achter elkaar, zodat twee
  // gelijktijdige verzoeken elkaars lees-wijzig-schrijf niet overschrijven.
  let queue = Promise.resolve();
  const serial = (fn) => {
    const run = queue.then(fn, fn);
    queue = run.catch(() => {});
    return run;
  };

  async function readJson(key, fallback) {
    const raw = await store.getMeta(key);
    if (!raw) return fallback;
    try {
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }
  const writeJson = (key, value) => store.setMeta(key, JSON.stringify(value));

  let tokenCache = null;
  let tokenCacheAt = 0;
  async function loadTokens() {
    if (!tokenCache || now() - tokenCacheAt > CACHE_MS) {
      const list = await readJson(KEYS.tokens, []);
      tokenCache = Array.isArray(list) ? list : [];
      tokenCacheAt = now();
    }
    return tokenCache;
  }
  async function saveTokens(list) {
    // Ingetrokken tokens blijven zichtbaar, maar de lijst groeit niet onbeperkt.
    let pruned = list;
    while (pruned.length > MAX_TOKENS) {
      const idx = pruned.findIndex((t) => t.revokedAt);
      if (idx < 0) break;
      pruned = pruned.filter((_, i) => i !== idx);
    }
    await writeJson(KEYS.tokens, pruned);
    tokenCache = pruned;
    tokenCacheAt = now();
  }

  // --- gebruik (in het geheugen, hooguit eens per minuut weggeschreven) ---
  let usage = null;
  let usageDirty = false;
  let usageFlushedAt = 0;
  async function loadUsage() {
    if (!usage) {
      const stored = await readJson(KEYS.usage, {});
      usage = stored && typeof stored === 'object' ? stored : {};
    }
    return usage;
  }
  async function flushUsage(force = false) {
    if (!usageDirty || (!force && now() - usageFlushedAt < USAGE_FLUSH_MS)) return;
    usageDirty = false;
    usageFlushedAt = now();
    await serial(() => writeJson(KEYS.usage, usage));
  }

  // id: token-id of 'env-read'/'env-write'. sync = lijst opgehaald (dashboard-sync).
  async function touch(id, { sync = false } = {}) {
    const u = await loadUsage();
    const t = now();
    u[id] = { ...(u[id] || {}), lastUsedAt: t, ...(sync ? { lastSyncAt: t } : {}) };
    usageDirty = true;
    await flushUsage();
  }

  // --- tokens ---

  async function hasActiveTokens() {
    return (await loadTokens()).some((t) => !t.revokedAt);
  }

  // Geeft { id, name, scopes, scope } of null. Vergelijkt altijd alle actieve
  // tokens met timingSafeEqual.
  async function authenticate(raw) {
    const value = String(raw || '');
    if (!TOKEN_RE.test(value)) return null;
    const given = sha256(value);
    let found = null;
    for (const t of await loadTokens()) {
      if (t.revokedAt) continue;
      const match = crypto.timingSafeEqual(given, Buffer.from(t.hash, 'hex'));
      if (match && !found) found = t;
    }
    if (!found) return null;
    return { id: found.id, name: found.name, scope: found.scope, scopes: SCOPES[found.scope] };
  }

  function newToken() {
    const token = TOKEN_PREFIX + crypto.randomBytes(32).toString('base64url');
    return { token, hash: sha256(token).toString('hex'), hint: token.slice(-4) };
  }

  async function listTokens() {
    const u = await loadUsage();
    return (await loadTokens()).map((t) => publicToken(t, u[t.id])).reverse();
  }

  async function createToken({ name, scope }) {
    const cleanedName = cleanName(name);
    if (!Object.prototype.hasOwnProperty.call(SCOPES, scope)) throw badRequest('Scope moet "read" of "write" zijn.');
    return serial(async () => {
      const list = await loadTokens();
      if (list.filter((t) => !t.revokedAt).length >= MAX_TOKENS) throw badRequest('Te veel actieve tokens; trek er eerst een in.');
      const { token, hash, hint } = newToken();
      const record = { id: crypto.randomUUID(), name: cleanedName, scope, hash, hint, createdAt: now(), revokedAt: null };
      await saveTokens([...list, record]);
      return { token, item: publicToken(record) };
    });
  }

  function notFound() {
    const err = new Error('Token niet gevonden.');
    err.status = 404;
    err.code = 'not_found';
    return err;
  }

  async function revokeToken(id) {
    return serial(async () => {
      const list = await loadTokens();
      const t = list.find((x) => x.id === id);
      if (!t) throw notFound();
      if (t.revokedAt) return publicToken(t);
      const updated = { ...t, revokedAt: now() };
      await saveTokens(list.map((x) => (x.id === id ? updated : x)));
      return publicToken(updated);
    });
  }

  // Nieuw geheim met dezelfde naam en scope; het oude werkt meteen niet meer.
  async function rotateToken(id) {
    return serial(async () => {
      const list = await loadTokens();
      const old = list.find((x) => x.id === id);
      if (!old) throw notFound();
      if (old.revokedAt) throw badRequest('Een ingetrokken token kun je niet roteren; maak een nieuw token.');
      const { token, hash, hint } = newToken();
      const record = { id: crypto.randomUUID(), name: old.name, scope: old.scope, hash, hint, createdAt: now(), revokedAt: null };
      const t = now();
      await saveTokens([...list.map((x) => (x.id === id ? { ...x, revokedAt: t, rotatedTo: record.id } : x)), record]);
      return { token, item: publicToken(record), previous: id };
    });
  }

  async function revokeAll() {
    return serial(async () => {
      const t = now();
      const list = await loadTokens();
      const count = list.filter((x) => !x.revokedAt).length;
      await saveTokens(list.map((x) => (x.revokedAt ? x : { ...x, revokedAt: t })));
      return count;
    });
  }

  // --- beheerderswachtwoord ---

  let passwordCache;
  async function passwordHash() {
    if (passwordCache === undefined) passwordCache = (await store.getMeta(KEYS.password)) || null;
    return passwordCache;
  }

  async function setPassword(password) {
    checkNewPassword(password);
    const hash = await hashPassword(password);
    await serial(() => store.setMeta(KEYS.password, hash));
    passwordCache = hash;
  }

  async function checkPassword(password) {
    const stored = await passwordHash();
    if (!stored || typeof password !== 'string' || !password || password.length > MAX_PASSWORD) return false;
    return verifyPassword(password, stored);
  }

  // --- auditlog (in de opslag; daarnaast een regel in de containerlog) ---

  async function audit(entry) {
    const line = { ts: now(), ...entry };
    log(`audit ${line.action} actor=${line.actor || '-'}${line.target ? ` target=${line.target}` : ''}${line.status ? ` status=${line.status}` : ''}`);
    await serial(async () => {
      const list = await readJson(KEYS.audit, []);
      const next = [...(Array.isArray(list) ? list : []), line];
      await writeJson(KEYS.audit, next.slice(-MAX_AUDIT));
    });
  }

  async function auditLog(limit = 100) {
    const list = await readJson(KEYS.audit, []);
    return (Array.isArray(list) ? list : []).slice(-limit).reverse();
  }

  async function usageOf(id) {
    return (await loadUsage())[id] || {};
  }

  return {
    authenticate,
    hasActiveTokens,
    touch,
    flushUsage,
    usageOf,
    listTokens,
    createToken,
    revokeToken,
    rotateToken,
    revokeAll,
    passwordHash,
    setPassword,
    checkPassword,
    audit,
    auditLog,
  };
}

module.exports = { createAccessStore, hashPassword, verifyPassword, TOKEN_RE, MIN_PASSWORD, KEYS };
