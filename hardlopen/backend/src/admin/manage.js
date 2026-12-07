const crypto = require('crypto');
const express = require('express');

const { createRateLimiter } = require('../rateLimit');
const { parseCookies } = require('../auth');

// Beheer van de API-toegang vanuit de app zelf (Instellingen > API-toegang).
// Gemount op /api/access. Drie lagen:
// 1. ingelogd met de toegangscode (gewone sessie-cookie);
// 2. beheerder ontgrendeld met het beheerderswachtwoord (korte cookie,
//    SameSite=Strict, vervalt na ADMIN_SESSION_MS en bij een nieuw wachtwoord);
// 3. elke wijziging vraagt het wachtwoord opnieuw (bevestiging in de body).
// Elke actie komt in het auditlog (accessStore.audit).

const ADMIN_COOKIE = 'hardlopen_admin';
const ADMIN_SESSION_MS = 30 * 60 * 1000;
const ID_RE = /^[0-9a-f-]{36}$/;

function hmac(secret, value) {
  return crypto.createHmac('sha256', secret).update(value).digest('base64url');
}

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

function httpError(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function createManageRouter({ access, auth, secret, admin, now = Date.now, limits = {} }) {
  const router = express.Router();
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

  // Wachtwoordpogingen: één emmer (achter de tunnel komt alles van één IP).
  const passwordLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: limits.password ?? 10, keyFn: () => 'admin-password' });

  // De cookie hangt aan de wachtwoordhash: nieuw wachtwoord = uitgelogd.
  const fingerprint = (hash) => hmac(secret, `admin:${hash}`).slice(0, 16);

  async function adminSession(req) {
    const hash = await access.passwordHash();
    if (!hash) return null;
    const raw = parseCookies(req.headers.cookie)[ADMIN_COOKIE];
    if (typeof raw !== 'string') return null;
    const [exp, fp, sig] = raw.split('.');
    if (!exp || !fp || !sig) return null;
    if (!safeEqual(sig, hmac(secret, `${exp}.${fp}`))) return null;
    if (!safeEqual(fp, fingerprint(hash))) return null;
    const until = Number(exp);
    return Number.isFinite(until) && until > now() ? { until } : null;
  }

  function setAdminCookie(req, res, hash) {
    const exp = now() + ADMIN_SESSION_MS;
    const payload = `${exp}.${fingerprint(hash)}`;
    const attrs = [`${ADMIN_COOKIE}=${payload}.${hmac(secret, payload)}`, 'Path=/api/access', `Max-Age=${ADMIN_SESSION_MS / 1000}`, 'HttpOnly', 'SameSite=Strict'];
    if (req.headers['x-forwarded-proto'] === 'https') attrs.push('Secure');
    res.setHeader('Set-Cookie', attrs.join('; '));
    return exp;
  }

  const clearAdminCookie = (res) => res.setHeader('Set-Cookie', `${ADMIN_COOKIE}=; Path=/api/access; Max-Age=0; HttpOnly; SameSite=Strict`);

  // De limiter is synchroon: bij te veel pogingen stuurt hij zelf 429 en
  // roept next niet aan. Dan gooien we een fout die de foutafhandeling
  // hieronder negeert (antwoord is al verstuurd).
  function limitPasswordAttempt(req, res) {
    let passed = false;
    passwordLimiter(req, res, () => {
      passed = true;
    });
    if (!passed) throw Object.assign(new Error('rate_limited'), { alreadySent: true });
  }

  // Controleert het wachtwoord, met limiet; gooit 401/429.
  async function confirmPassword(req, res) {
    limitPasswordAttempt(req, res);
    if (await access.checkPassword(req.body?.password)) return;
    await access.audit({ action: 'password_rejected', actor: 'beheerder', target: req.path });
    throw httpError(401, 'wrong_password', 'Onjuist beheerderswachtwoord.');
  }

  const requireAdmin = wrap(async (req, res, next) => {
    req.adminSession = await adminSession(req);
    if (!req.adminSession) return res.status(403).json({ error: 'admin_required', message: 'Ontgrendel eerst het beheer met je beheerderswachtwoord.' });
    next();
  });

  router.use(auth.requireAccess);
  router.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  router.get('/status', wrap(async (req, res) => {
    const session = await adminSession(req);
    res.json({ passwordSet: Boolean(await access.passwordHash()), unlocked: Boolean(session), unlockedUntil: session?.until || null });
  }));

  // Wachtwoord instellen (eerste keer, met toegangscode), wijzigen (met het
  // huidige wachtwoord) of resetten (met toegangscode). Bewuste keuze (ADR
  // 0001): wie de toegangscode heeft kan zo het wachtwoord overnemen en een
  // nieuw token maken. Dat is niet stil: alle bestaande tokens worden
  // ingetrokken (het dashboard valt uit) en het staat in het auditlog. De
  // toegangscode geeft via /api/sync toch al volledige toegang tot de data.
  router.post('/password', wrap(async (req, res) => {
    const { newPassword, accessCode, reset } = req.body || {};
    const current = await access.passwordHash();
    let action;
    if (!current || reset === true) {
      limitPasswordAttempt(req, res);
      if (!auth.checkCode(String(accessCode ?? ''))) {
        await access.audit({ action: 'password_rejected', actor: 'ingelogd toestel', target: 'toegangscode' });
        throw httpError(401, 'wrong_code', 'Onjuiste toegangscode.');
      }
      action = current ? 'password_reset' : 'password_set';
    } else {
      await confirmPassword(req, res);
      action = 'password_changed';
    }
    await access.setPassword(newPassword);
    let revoked = 0;
    if (action === 'password_reset') revoked = await access.revokeAll();
    await access.audit({ action, actor: 'beheerder', ...(revoked ? { target: `${revoked} token(s) ingetrokken` } : {}) });
    const until = setAdminCookie(req, res, await access.passwordHash());
    res.json({ ok: true, unlockedUntil: until, revoked });
  }));

  router.post('/unlock', wrap(async (req, res) => {
    if (!(await access.passwordHash())) throw httpError(409, 'no_password', 'Stel eerst een beheerderswachtwoord in.');
    await confirmPassword(req, res);
    const until = setAdminCookie(req, res, await access.passwordHash());
    await access.audit({ action: 'unlocked', actor: 'beheerder' });
    res.json({ ok: true, unlockedUntil: until });
  }));

  router.post('/lock', (req, res) => {
    clearAdminCookie(res);
    res.json({ ok: true });
  });

  router.get('/tokens', requireAdmin, wrap(async (req, res) => {
    res.json({ items: await access.listTokens(), env: admin.envTokens });
  }));

  router.post('/tokens', requireAdmin, wrap(async (req, res) => {
    await confirmPassword(req, res);
    const { token, item } = await access.createToken({ name: req.body?.name, scope: req.body?.scope });
    await access.audit({ action: 'token_created', actor: 'beheerder', target: `${item.name} (${item.scope}, ${item.hint})` });
    res.status(201).json({ token, item });
  }));

  router.post('/tokens/:id/rotate', requireAdmin, wrap(async (req, res) => {
    if (!ID_RE.test(req.params.id)) throw httpError(404, 'not_found', 'Token niet gevonden.');
    await confirmPassword(req, res);
    const { token, item } = await access.rotateToken(req.params.id);
    await access.audit({ action: 'token_rotated', actor: 'beheerder', target: `${item.name} (${item.scope}, nieuw ${item.hint})` });
    res.json({ token, item });
  }));

  router.post('/tokens/:id/revoke', requireAdmin, wrap(async (req, res) => {
    if (!ID_RE.test(req.params.id)) throw httpError(404, 'not_found', 'Token niet gevonden.');
    await confirmPassword(req, res);
    const item = await access.revokeToken(req.params.id);
    await access.audit({ action: 'token_revoked', actor: 'beheerder', target: `${item.name} (${item.scope}, ${item.hint})` });
    res.json({ item });
  }));

  router.get('/audit', requireAdmin, wrap(async (req, res) => {
    res.json({ items: await access.auditLog(100) });
  }));

  // Voor "Koppeling testen": wat de API publiceert en wanneer hij gebruikt is.
  router.get('/overview', requireAdmin, wrap(async (req, res) => {
    const tokens = await access.listTokens();
    const env = [];
    for (const t of admin.envTokens) env.push({ ...t, ...(await access.usageOf(`env-${t.scope}`)) });
    const all = [...tokens.filter((t) => !t.revokedAt), ...env];
    const latest = (key) => all.reduce((max, t) => Math.max(max, t[key] || 0), 0) || null;
    res.json({
      enabled: await admin.enabled(),
      basePath: 'api/admin/v1',
      ...(await admin.meta()),
      activeTokens: tokens.filter((t) => !t.revokedAt).length,
      envTokens: env,
      lastUsedAt: latest('lastUsedAt'),
      lastSyncAt: latest('lastSyncAt'),
    });
  }));

  router.use((req, res) => res.status(404).json({ error: 'not_found' }));

  // eslint-disable-next-line no-unused-vars
  router.use((err, req, res, next) => {
    if (err.alreadySent || res.headersSent) return;
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid_json', message: 'Ongeldige JSON' });
    const status = err.status && err.status < 500 ? err.status : 500;
    if (status >= 500) {
      console.error(err);
      return res.status(500).json({ error: 'internal_error', message: 'Interne fout' });
    }
    res.status(status).json({ error: err.code || 'invalid_request', message: err.message });
  });

  return router;
}

module.exports = { createManageRouter, ADMIN_COOKIE, ADMIN_SESSION_MS };
