const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../src/server');
const { hashPassword, verifyPassword } = require('../src/admin/accessStore');

const PASSWORD = 'correct paard batterij';
const quiet = () => {};

function start(opts = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hardlopen-access-'));
  const app = createApp({ dataDir, accessCode: 'geheim', secret: 'x'.repeat(64), log: quiet, warn: quiet, ...opts });
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const base = `http://127.0.0.1:${server.address().port}`;
      const jar = {};
      const cookieHeader = () => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
      const keep = (res) => {
        for (const c of res.headers.getSetCookie()) {
          const [pair] = c.split(';');
          const idx = pair.indexOf('=');
          const value = pair.slice(idx + 1);
          if (value) jar[pair.slice(0, idx)] = value;
          else delete jar[pair.slice(0, idx)];
        }
        return res;
      };
      const call = async (p, { method = 'GET', body, cookies = true } = {}) =>
        keep(
          await fetch(`${base}${p}`, {
            method,
            headers: { ...(cookies ? { Cookie: cookieHeader() } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
            body: body !== undefined ? JSON.stringify(body) : undefined,
          }),
        );
      const api = (p, token, { method = 'GET', body } = {}) =>
        fetch(`${base}/api/admin/v1${p}`, {
          method,
          headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
          body: body ? JSON.stringify(body) : undefined,
        });
      resolve({ base, dataDir, call, api, jar, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

async function withServer(opts, fn) {
  const srv = await start(opts);
  try {
    await fn(srv);
  } finally {
    await srv.close();
  }
}

async function loginAndSetPassword(call) {
  assert.equal((await call('/api/auth/login', { method: 'POST', body: { code: 'geheim' } })).status, 200);
  const res = await call('/api/access/password', { method: 'POST', body: { accessCode: 'geheim', newPassword: PASSWORD } });
  assert.equal(res.status, 200);
}

async function createToken(call, name = 'Dashboard', scope = 'write') {
  const res = await call('/api/access/tokens', { method: 'POST', body: { name, scope, password: PASSWORD } });
  assert.equal(res.status, 201);
  return res.json();
}

test('access: wachtwoordhash is scrypt en controleert juist', async () => {
  const hash = await hashPassword('een lang wachtwoord');
  assert.match(hash, /^scrypt\$/);
  assert.ok(!hash.includes('een lang wachtwoord'));
  assert.equal(await verifyPassword('een lang wachtwoord', hash), true);
  assert.equal(await verifyPassword('iets anders', hash), false);
});

test('access: alleen na inloggen met de toegangscode', () =>
  withServer({}, async ({ call }) => {
    assert.equal((await call('/api/access/status')).status, 401);
    assert.equal((await call('/api/access/tokens', { method: 'POST', body: { name: 'x', scope: 'read' } })).status, 401);
  }));

test('access: zonder tokens bestaat de admin-API niet; eerste wachtwoord vraagt de toegangscode', () =>
  withServer({}, async ({ call, api }) => {
    assert.equal((await api('/meta')).status, 404);
    await call('/api/auth/login', { method: 'POST', body: { code: 'geheim' } });
    assert.deepEqual(await (await call('/api/access/status')).json(), { passwordSet: false, unlocked: false, unlockedUntil: null });
    assert.equal((await call('/api/access/password', { method: 'POST', body: { accessCode: 'fout', newPassword: PASSWORD } })).status, 401);
    const weak = await call('/api/access/password', { method: 'POST', body: { accessCode: 'geheim', newPassword: 'kort' } });
    assert.equal(weak.status, 400);
    assert.equal((await weak.json()).error, 'weak_password');
    assert.equal((await call('/api/access/password', { method: 'POST', body: { accessCode: 'geheim', newPassword: PASSWORD } })).status, 200);
    const st = await (await call('/api/access/status')).json();
    assert.equal(st.passwordSet, true);
    assert.equal(st.unlocked, true);
  }));

test('access: beheer vereist ontgrendeling, wijzigen vereist het wachtwoord', () =>
  withServer({}, async ({ call, jar }) => {
    await loginAndSetPassword(call);
    delete jar.hardlopen_admin;
    assert.equal((await call('/api/access/tokens')).status, 403);
    assert.equal((await call('/api/access/unlock', { method: 'POST', body: { password: 'fout wachtwoord!' } })).status, 401);
    assert.equal((await call('/api/access/unlock', { method: 'POST', body: { password: PASSWORD } })).status, 200);
    assert.equal((await call('/api/access/tokens')).status, 200);
    const noConfirm = await call('/api/access/tokens', { method: 'POST', body: { name: 'Dashboard', scope: 'read' } });
    assert.equal(noConfirm.status, 401);
    assert.equal((await noConfirm.json()).error, 'wrong_password');
    // Uitloggen als beheerder
    await call('/api/access/lock', { method: 'POST' });
    assert.equal((await call('/api/access/tokens')).status, 403);
  }));

test('access: token één keer zichtbaar, alleen hash opgeslagen, werkt op de admin-API', () =>
  withServer({}, async ({ call, api, dataDir }) => {
    await loginAndSetPassword(call);
    const { token, item } = await createToken(call, 'Dashboard', 'write');
    assert.match(token, /^hlt_[A-Za-z0-9_-]{43}$/);
    assert.equal(item.hint, `…${token.slice(-4)}`);

    const list = await (await call('/api/access/tokens')).json();
    assert.equal(list.items.length, 1);
    assert.ok(!JSON.stringify(list).includes(token));
    assert.ok(!('hash' in list.items[0]));

    // Opslag bevat geen platte tekst.
    const stored = fs.readFileSync(path.join(dataDir, 'integrations.json'), 'utf8');
    assert.ok(!stored.includes(token));
    assert.ok(!stored.includes(PASSWORD));

    const meta = await api('/meta', token);
    assert.equal(meta.status, 200);
    assert.ok((await meta.json()).contractVersion);
    assert.equal((await api('/trainings', token)).status, 200);
    const created = await api('/trainings', token, { method: 'POST', body: { name: 'Via token', items: [{ type: 'step', kind: 'run', duration: 600 }] } });
    assert.equal(created.status, 201);

    const overview = await (await call('/api/access/overview')).json();
    assert.equal(overview.enabled, true);
    assert.ok(overview.lastUsedAt);
    assert.ok(overview.lastSyncAt);
    assert.ok(overview.collections.some((c) => c.name === 'trainings'));
    const audit = await (await call('/api/access/audit')).json();
    const actions = audit.items.map((e) => e.action);
    assert.ok(actions.includes('token_created'));
    assert.ok(actions.includes('api_write'));
    assert.ok(actions.includes('password_set'));
    assert.ok(!JSON.stringify(audit).includes(token));
  }));

test('access: lees-token mag niet schrijven', () =>
  withServer({}, async ({ call, api }) => {
    await loginAndSetPassword(call);
    const { token } = await createToken(call, 'Alleen lezen', 'read');
    assert.equal((await api('/trainings', token)).status, 200);
    assert.equal((await api('/trainings', token, { method: 'POST', body: { name: 'x', items: [] } })).status, 403);
    assert.equal((await call('/api/access/tokens', { method: 'POST', body: { name: 'x', scope: 'admin', password: PASSWORD } })).status, 400);
  }));

test('access: roteren en intrekken', () =>
  withServer({}, async ({ call, api }) => {
    await loginAndSetPassword(call);
    const first = await createToken(call);
    const rotated = await call(`/api/access/tokens/${first.item.id}/rotate`, { method: 'POST', body: { password: PASSWORD } });
    assert.equal(rotated.status, 200);
    const second = await rotated.json();
    assert.notEqual(second.token, first.token);
    assert.equal(second.item.name, first.item.name);
    assert.equal((await api('/meta', first.token)).status, 401);
    assert.equal((await api('/meta', second.token)).status, 200);

    const revoked = await call(`/api/access/tokens/${second.item.id}/revoke`, { method: 'POST', body: { password: PASSWORD } });
    assert.equal(revoked.status, 200);
    assert.ok((await revoked.json()).item.revokedAt);
    // Geen actief token meer: de API bestaat weer niet.
    assert.equal((await api('/meta', second.token)).status, 404);
    assert.equal((await call('/api/access/tokens/00000000-0000-0000-0000-000000000000/revoke', { method: 'POST', body: { password: PASSWORD } })).status, 404);
  }));

test('access: oud token uit de serverconfiguratie blijft als terugval werken', () =>
  withServer({ adminTokenRead: 'r'.repeat(40) }, async ({ call, api }) => {
    assert.equal((await api('/meta', 'r'.repeat(40))).status, 200);
    await loginAndSetPassword(call);
    const { token } = await createToken(call);
    assert.equal((await api('/meta', token)).status, 200);
    const overview = await (await call('/api/access/overview')).json();
    assert.equal(overview.envTokens.length, 1);
    assert.equal(overview.envTokens[0].scope, 'read');
  }));

test('access: nieuw wachtwoord beëindigt de beheersessie; reset met toegangscode trekt tokens in', () =>
  withServer({}, async ({ call, api, jar }) => {
    await loginAndSetPassword(call);
    const { token } = await createToken(call);
    const oldAdmin = jar.hardlopen_admin;
    const changed = await call('/api/access/password', { method: 'POST', body: { password: PASSWORD, newPassword: 'nog een ander wachtwoord' } });
    assert.equal(changed.status, 200);
    jar.hardlopen_admin = oldAdmin;
    assert.equal((await call('/api/access/tokens')).status, 403);

    // Wachtwoord vergeten: reset met de toegangscode.
    assert.equal((await call('/api/access/password', { method: 'POST', body: { reset: true, accessCode: 'fout', newPassword: PASSWORD } })).status, 401);
    const reset = await call('/api/access/password', { method: 'POST', body: { reset: true, accessCode: 'geheim', newPassword: PASSWORD } });
    assert.equal(reset.status, 200);
    assert.equal((await reset.json()).revoked, 1);
    assert.equal((await api('/meta', token)).status, 404);
  }));

test('access: te veel wachtwoordpogingen geeft 429', () =>
  withServer({ accessLimits: { password: 3 } }, async ({ call }) => {
    await call('/api/auth/login', { method: 'POST', body: { code: 'geheim' } });
    await call('/api/access/password', { method: 'POST', body: { accessCode: 'geheim', newPassword: PASSWORD } });
    const codes = [];
    for (let i = 0; i < 4; i += 1) codes.push((await call('/api/access/unlock', { method: 'POST', body: { password: 'fout fout fout' } })).status);
    assert.deepEqual(codes, [401, 401, 429, 429]);
  }));

test('access: inloggen met het zelf ingestelde wachtwoord (naast de toegangscode)', () =>
  withServer({}, async ({ call, base }) => {
    await loginAndSetPassword(call);
    const tryLogin = (code) => fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
    const ok = await tryLogin(PASSWORD);
    assert.equal(ok.status, 200);
    const cookie = ok.headers.get('set-cookie').split(';')[0];
    const sync = await fetch(`${base}/api/sync`, { headers: { Cookie: cookie } });
    assert.equal(sync.status, 200);
    assert.equal((await tryLogin('geheim')).status, 200);
    assert.equal((await tryLogin('verkeerd wachtwoord')).status, 401);
    // Zonder inlog geen data.
    assert.equal((await fetch(`${base}/api/sync`)).status, 401);
    const audit = await (await call('/api/access/audit')).json();
    assert.ok(audit.items.some((e) => e.action === 'login' && e.actor === 'wachtwoord'));
    assert.ok(audit.items.some((e) => e.action === 'login_rejected'));
  }));
