const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../src/server');
const { createGraphSetup, loginProblem, APP_TAG } = require('../src/graphSetup');

const SECRET = 'q'.repeat(64);
const ROLE_ID = 'ef54d2bf-783f-4e0f-bca1-3210c0444d99';

// Nep-Microsoft: device code, token en de Graph-beheeraanroepen.
function fakeMicrosoft({ pendingPolls = 1, existingApp = null, loginError = null } = {}) {
  const calls = [];
  let polls = 0;
  const json = (body, status = 200) => ({ status, ok: status < 400, json: async () => body });
  const impl = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method || 'GET';
    calls.push({ method, path: u.pathname, search: decodeURIComponent(u.search), body: init.body, redirect: init.redirect });
    if (u.pathname.endsWith('/devicecode')) {
      if (loginError) return json({ error: 'invalid_request', error_description: loginError }, 400);
      return json({ device_code: 'dc', user_code: 'ABCD-1234', verification_uri: 'https://microsoft.com/devicelogin', expires_in: 900, interval: 5 });
    }
    if (u.pathname.endsWith('/token')) {
      if (polls++ < pendingPolls) return json({ error: 'authorization_pending' }, 400);
      return json({ access_token: 'admin-token' });
    }
    assert.equal(init.headers.Authorization, 'Bearer admin-token');
    if (u.pathname === '/v1.0/organization') return json({ value: [{ id: '11111111-2222-3333-4444-555555555555', displayName: 'Den Hollander' }] });
    if (u.pathname === '/v1.0/servicePrincipals' && method === 'GET') {
      if (u.search.includes('00000003-0000-0000-c000-000000000000')) return json({ value: [{ id: 'graph-sp', appRoles: [{ id: ROLE_ID, value: 'Calendars.ReadWrite', allowedMemberTypes: ['Application'] }] }] });
      return json({ value: [] });
    }
    if (u.pathname === '/v1.0/applications' && method === 'GET') return json({ value: existingApp ? [existingApp] : [] });
    if (u.pathname === '/v1.0/applications' && method === 'POST') return json({ id: 'app-obj', appId: '99999999-8888-7777-6666-555555555555' }, 201);
    if (u.pathname === '/v1.0/servicePrincipals' && method === 'POST') return json({ id: 'app-sp' }, 201);
    if (u.pathname === '/v1.0/servicePrincipals/graph-sp/appRoleAssignedTo') return json({ id: 'x' }, 201);
    if (/\/applications\/[^/]+\/addPassword$/.test(u.pathname)) return json({ secretText: 'nieuw-geheim' });
    return json({ error: { code: 'NotFound' } }, 404);
  };
  return { impl, calls };
}

test('graph-inrichting: inloggen, dan app, machtiging en geheim aanmaken', async () => {
  let t = Date.UTC(2026, 11, 7, 12);
  const ms = fakeMicrosoft();
  const setup = createGraphSetup({ fetchImpl: ms.impl, now: () => t });
  const s = await setup.start({ mailbox: 'samen@contoso.com' });
  assert.equal(s.userCode, 'ABCD-1234');
  assert.equal((await setup.poll(s.id)).status, 'pending');
  assert.equal((await setup.poll(s.id)).status, 'pending', 'niet vaker dan het interval bij Microsoft');
  t += 5000;
  const done = await setup.poll(s.id);
  assert.equal(done.status, 'done');
  assert.equal(done.result.clientSecret, 'nieuw-geheim');
  assert.equal(done.result.mailbox, 'samen@contoso.com');
  assert.equal(done.result.secretExpires.slice(0, 10), '2028-12-07');
  const created = ms.calls.find((c) => c.method === 'POST' && c.path === '/v1.0/applications');
  const body = JSON.parse(created.body);
  assert.deepEqual(body.tags, [APP_TAG]);
  assert.equal(body.requiredResourceAccess[0].resourceAccess[0].id, ROLE_ID);
  const grant = ms.calls.find((c) => c.path.endsWith('/appRoleAssignedTo'));
  assert.equal(JSON.parse(grant.body).appRoleId, ROLE_ID);
  assert.ok(ms.calls.every((c) => c.redirect === 'error'));
});

test('graph-inrichting: een vreemde app met dezelfde naam wordt niet aangeraakt', async () => {
  const ms = fakeMicrosoft({ pendingPolls: 0, existingApp: { id: 'x', appId: 'y', tags: [] } });
  const setup = createGraphSetup({ fetchImpl: ms.impl });
  const s = await setup.start({ mailbox: 'a@b.nl' });
  await assert.rejects(setup.poll(s.id), /niet door Hardlopen is aangemaakt/);
  assert.equal(ms.calls.filter((c) => c.method === 'POST' && c.path.startsWith('/v1.0/')).length, 0);
});

test('graph-inrichting: Microsoft-foutcode wordt een leesbare melding', () => {
  assert.match(loginProblem({ error_description: 'AADSTS65001: consent' }), /toestemming/);
  assert.match(loginProblem({ error_description: 'AADSTS12345: iets' }), /AADSTS12345/);
});

test('graph-inrichting via de API: koppeling opgeslagen, geheim nooit naar de browser', async () => {
  const ms = fakeMicrosoft({ pendingPolls: 0 });
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hardlopen-setup-'));
  const app = createApp({ dataDir, accessCode: 'geheim', secret: SECRET, graphEnv: {}, fetchImpl: ms.impl });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(`${base}/api/agenda/setup`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
    const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: 'geheim' }) });
    const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
    const post = (p, body) => fetch(`${base}${p}`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    assert.equal((await post('/api/agenda/setup', { mailbox: 'geen-adres' })).status, 400);
    const s = await (await post('/api/agenda/setup', { mailbox: 'Samen@Contoso.com' })).json();
    assert.equal(s.userCode, 'ABCD-1234');
    const done = await (await post(`/api/agenda/setup/${s.id}/poll`)).json();
    assert.equal(done.status, 'done');
    assert.equal(JSON.stringify(done).includes('nieuw-geheim'), false);
    const st = await (await fetch(`${base}/api/agenda/status`, { headers: { cookie } })).json();
    assert.equal(st.configured, true);
    assert.equal(st.mailbox, 'samen@contoso.com');
    assert.equal(st.source, 'app');
    assert.match(st.secretExpires, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(fs.readFileSync(path.join(dataDir, 'integrations.json'), 'utf8').includes('nieuw-geheim'), false);
    assert.equal((await (await post(`/api/agenda/setup/${s.id}/poll`)).json()).status, 'expired', 'sessie is na afloop weg');
  } finally {
    await new Promise((r) => server.close(r));
  }
});
