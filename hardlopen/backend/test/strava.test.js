const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../src/server');
const { encrypt, decrypt, toActivity } = require('../src/strava');
const Stats = require('../../frontend/js/stats');

const SECRET = 'x'.repeat(64);

// Nep-Strava: legt aanroepen vast en geeft vaste antwoorden.
function fakeStrava({ activities = [], expiresIn = 21600, failToken = false } = {}) {
  const calls = [];
  const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
  const impl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const u = new URL(url);
    if (u.pathname === '/oauth/token') {
      if (failToken) return json({ message: 'Bad Request' }, 400);
      const params = new URLSearchParams(init.body);
      const n = calls.filter((c) => c.url.includes('/oauth/token')).length;
      return json({
        access_token: `access-${n}`,
        refresh_token: `refresh-${n}`,
        expires_at: Math.floor(Date.now() / 1000) + expiresIn,
        scope: 'read,activity:read_all,profile:read_all',
        athlete: params.get('grant_type') === 'authorization_code' ? { id: 42, firstname: 'Test', lastname: 'Loper' } : undefined,
      });
    }
    if (u.pathname === '/api/v3/athlete/activities') {
      const page = Number(u.searchParams.get('page'));
      return json(page === 1 ? activities : []);
    }
    if (u.pathname === '/api/v3/athlete') {
      return json({ shoes: [{ id: 'g1', name: 'Pegasus', distance: 612345.6, primary: true, retired: false }] });
    }
    if (u.pathname === '/oauth/deauthorize') return json({});
    return json({}, 404);
  };
  return { impl, calls };
}

function start(opts = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hardlopen-strava-'));
  const app = createApp({ dataDir, accessCode: 'geheim', secret: SECRET, stravaClientId: '123', stravaClientSecret: 'cs', ...opts });
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const base = `http://127.0.0.1:${server.address().port}`;
      resolve({ base, dataDir, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

async function login(base) {
  const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: 'geheim' }) });
  return (res.headers.get('set-cookie') || '').split(';')[0];
}

async function connect(srv, cookie) {
  const res = await fetch(`${srv.base}/api/strava/connect`, { headers: { cookie }, redirect: 'manual' });
  const state = new URL(res.headers.get('location')).searchParams.get('state');
  const stateCookie = (res.headers.get('set-cookie') || '').split(';')[0];
  return { res, state, stateCookie };
}

const run = (id, over = {}) => ({
  id, name: `Loop ${id}`, sport_type: 'Run', start_date: '2026-12-01T07:00:00Z',
  distance: 5000, moving_time: 1700, elapsed_time: 1750, total_elevation_gain: 12,
  average_heartrate: 150, max_heartrate: 172, gear_id: 'g1', ...over,
});

test('versleutelen: terug te lezen met dezelfde sleutel, niet met een andere', () => {
  const blob = encrypt(SECRET, { accessToken: 'a' });
  assert.ok(!blob.includes('accessToken'));
  assert.deepEqual(decrypt(SECRET, blob), { accessToken: 'a' });
  assert.equal(decrypt('y'.repeat(64), blob), null);
  assert.equal(decrypt(SECRET, 'kapot'), null);
});

test('toActivity zet een Strava-activiteit om', () => {
  const a = toActivity(run(9), 1000);
  assert.equal(a.id, 'strava-9');
  assert.equal(a.startedAt, Date.parse('2026-12-01T07:00:00Z'));
  assert.equal(a.distance, 5000);
  assert.equal(a.avgHr, 150);
});

test('Strava-routes vereisen inlog', async () => {
  const srv = await start();
  try {
    assert.equal((await fetch(`${srv.base}/api/strava/status`)).status, 401);
    assert.equal((await fetch(`${srv.base}/api/strava/sync`, { method: 'POST' })).status, 401);
    assert.equal((await fetch(`${srv.base}/api/strava/connect`, { redirect: 'manual' })).status, 401);
  } finally {
    await srv.close();
  }
});

test('zonder client-id: status niet geconfigureerd en koppelen geweigerd', async () => {
  const srv = await start({ stravaClientId: '', stravaClientSecret: '' });
  try {
    const cookie = await login(srv.base);
    const status = await (await fetch(`${srv.base}/api/strava/status`, { headers: { cookie } })).json();
    assert.equal(status.configured, false);
    assert.equal(status.connected, false);
    const res = await fetch(`${srv.base}/api/strava/connect`, { headers: { cookie }, redirect: 'manual' });
    assert.equal(res.status, 409);
  } finally {
    await srv.close();
  }
});

test('client-id en -secret instellen via Instellingen: versleuteld opgeslagen, wijzigen en wissen', async () => {
  const fake = fakeStrava();
  const srv = await start({ stravaClientId: '', stravaClientSecret: '', fetchImpl: fake.impl });
  try {
    const cookie = await login(srv.base);
    const post = (p, body) => fetch(`${srv.base}${p}`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const status = async () => (await fetch(`${srv.base}/api/strava/status`, { headers: { cookie } })).json();
    const secretValue = 'ab12'.repeat(10);

    assert.equal((await post('/api/strava/config', { clientId: 'abc', clientSecret: secretValue })).status, 400);
    assert.equal((await post('/api/strava/config', { clientId: '555', clientSecret: 'geen-hex' })).status, 400);
    assert.equal((await post('/api/strava/config', { clientId: '555', clientSecret: '' })).status, 400);
    const unauth = await fetch(`${srv.base}/api/strava/config`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientId: '555', clientSecret: secretValue }) });
    assert.equal(unauth.status, 401);

    assert.equal((await post('/api/strava/config', { clientId: '555', clientSecret: secretValue })).status, 200);
    let st = await status();
    assert.equal(st.configured, true);
    assert.equal(st.source, 'app');
    assert.equal(st.clientId, '555');
    assert.ok(!JSON.stringify(st).includes(secretValue), 'secret gaat nooit naar de browser');
    assert.ok(!fs.readFileSync(path.join(srv.dataDir, 'integrations.json'), 'utf8').includes(secretValue), 'secret staat versleuteld');

    // Koppelen gebruikt de ingestelde app; leeg secret houdt het bewaarde.
    const { res, state, stateCookie } = await connect(srv, cookie);
    assert.equal(new URL(res.headers.get('location')).searchParams.get('client_id'), '555');
    assert.equal((await post('/api/strava/config', { clientId: '555', clientSecret: '' })).status, 200);
    await fetch(`${srv.base}/api/strava/callback?state=${state}&code=abc&scope=read,activity:read_all`, { headers: { cookie: `${cookie}; ${stateCookie}` }, redirect: 'manual' });
    const tokenCall = fake.calls.find((call) => call.url.includes('/oauth/token'));
    assert.equal(new URLSearchParams(tokenCall.init.body).get('client_secret'), secretValue);

    // Gekoppeld: andere app instellen of wissen kan pas na ontkoppelen.
    assert.equal((await post('/api/strava/config', { clientId: '666', clientSecret: secretValue })).status, 409);
    assert.equal((await post('/api/strava/config/remove', {})).status, 409);
    await post('/api/strava/disconnect', {});
    assert.equal((await post('/api/strava/config/remove', {})).status, 200);
    st = await status();
    assert.equal(st.configured, false);
  } finally {
    await srv.close();
  }
});

test('client-id uit de serverconfiguratie gaat voor en is in de app niet te wijzigen', async () => {
  const srv = await start();
  try {
    const cookie = await login(srv.base);
    const st = await (await fetch(`${srv.base}/api/strava/status`, { headers: { cookie } })).json();
    assert.equal(st.source, 'env');
    const res = await fetch(`${srv.base}/api/strava/config`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ clientId: '555', clientSecret: 'ab12'.repeat(10) }) });
    assert.equal(res.status, 409);
  } finally {
    await srv.close();
  }
});

test('koppelen: redirect naar Strava met state-cookie en juiste redirect_uri', async () => {
  const srv = await start({ publicUrl: 'https://hardlopen.example.nl/' });
  try {
    const cookie = await login(srv.base);
    const { res, state, stateCookie } = await connect(srv, cookie);
    assert.equal(res.status, 302);
    const loc = new URL(res.headers.get('location'));
    assert.equal(loc.origin + loc.pathname, 'https://www.strava.com/oauth/authorize');
    assert.equal(loc.searchParams.get('redirect_uri'), 'https://hardlopen.example.nl/api/strava/callback');
    assert.equal(loc.searchParams.get('client_id'), '123');
    assert.match(loc.searchParams.get('scope'), /activity:read_all/);
    assert.ok(state.length >= 16);
    assert.equal(stateCookie, `hl_strava_state=${state}`);
    assert.match(res.headers.get('set-cookie'), /HttpOnly/);
  } finally {
    await srv.close();
  }
});

test('callback met verkeerde state koppelt niet', async () => {
  const fake = fakeStrava();
  const srv = await start({ fetchImpl: fake.impl });
  try {
    const cookie = await login(srv.base);
    const { stateCookie } = await connect(srv, cookie);
    const res = await fetch(`${srv.base}/api/strava/callback?state=anders&code=c&scope=read,activity:read_all`, { headers: { cookie: `${cookie}; ${stateCookie}` }, redirect: 'manual' });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), '../../#/settings?strava=fout');
    assert.equal(fake.calls.length, 0);
    // Zonder state-cookie ook niet.
    const res2 = await fetch(`${srv.base}/api/strava/callback?state=x&code=c&scope=activity:read`, { headers: { cookie }, redirect: 'manual' });
    assert.equal(res2.headers.get('location'), '../../#/settings?strava=fout');
  } finally {
    await srv.close();
  }
});

test('callback zonder activiteitsrechten of geweigerd koppelt niet', async () => {
  const fake = fakeStrava();
  const srv = await start({ fetchImpl: fake.impl });
  try {
    const cookie = await login(srv.base);
    let { state, stateCookie } = await connect(srv, cookie);
    let res = await fetch(`${srv.base}/api/strava/callback?state=${state}&code=c&scope=read`, { headers: { cookie: `${cookie}; ${stateCookie}` }, redirect: 'manual' });
    assert.equal(res.headers.get('location'), '../../#/settings?strava=rechten');
    ({ state, stateCookie } = await connect(srv, cookie));
    res = await fetch(`${srv.base}/api/strava/callback?state=${state}&error=access_denied`, { headers: { cookie: `${cookie}; ${stateCookie}` }, redirect: 'manual' });
    assert.equal(res.headers.get('location'), '../../#/settings?strava=geweigerd');
    assert.equal(fake.calls.length, 0);
  } finally {
    await srv.close();
  }
});

test('callback met fout bij Strava geeft nette melding', async () => {
  const fake = fakeStrava({ failToken: true });
  const srv = await start({ fetchImpl: fake.impl, warn: () => {} });
  try {
    const cookie = await login(srv.base);
    const { state, stateCookie } = await connect(srv, cookie);
    const res = await fetch(`${srv.base}/api/strava/callback?state=${state}&code=c&scope=read,activity:read_all`, { headers: { cookie: `${cookie}; ${stateCookie}` }, redirect: 'manual' });
    assert.equal(res.headers.get('location'), '../../#/settings?strava=fout');
  } finally {
    await srv.close();
  }
});

test('koppelen, ophalen (alleen loopjes), status met schoenen en ontkoppelen', async () => {
  const activities = [run(1), run(2, { sport_type: 'Ride' }), run(3, { sport_type: 'TrailRun', start_date: '2026-12-03T07:00:00Z' })];
  const fake = fakeStrava({ activities });
  const srv = await start({ fetchImpl: fake.impl });
  try {
    const cookie = await login(srv.base);
    const { state, stateCookie } = await connect(srv, cookie);
    const cb = await fetch(`${srv.base}/api/strava/callback?state=${state}&code=abc&scope=read,activity:read_all`, { headers: { cookie: `${cookie}; ${stateCookie}` }, redirect: 'manual' });
    assert.equal(cb.headers.get('location'), '../../#/settings?strava=gekoppeld');
    const tokenCall = fake.calls.find((c) => c.url.includes('/oauth/token'));
    const body = new URLSearchParams(tokenCall.init.body);
    assert.equal(body.get('code'), 'abc');
    assert.equal(body.get('client_secret'), 'cs');

    // Tokens staan versleuteld op schijf, niet leesbaar.
    const raw = fs.readFileSync(path.join(srv.dataDir, 'integrations.json'), 'utf8');
    assert.ok(!raw.includes('access-1'));
    assert.ok(!raw.includes('refresh-1'));

    const sync = await (await fetch(`${srv.base}/api/strava/sync`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: '{}' })).json();
    assert.equal(sync.imported, 2);
    assert.equal(sync.shoes[0].distance, 612346);
    const listCall = fake.calls.find((c) => c.url.includes('/athlete/activities'));
    assert.equal(listCall.init.headers.Authorization, 'Bearer access-1');

    const snap = await (await fetch(`${srv.base}/api/sync`, { headers: { cookie } })).json();
    assert.deepEqual(snap.activities.map((a) => a.id).sort(), ['strava-1', 'strava-3']);
    assert.ok(!JSON.stringify(snap).includes('access-1'));

    const status = await (await fetch(`${srv.base}/api/strava/status`, { headers: { cookie } })).json();
    assert.equal(status.connected, true);
    assert.equal(status.athlete, 'Test Loper');
    assert.equal(status.shoes[0].name, 'Pegasus');
    assert.ok(status.lastSync > 0);
    assert.equal(status.accessToken, undefined);

    // Opnieuw ophalen: zelfde activiteiten, geen dubbelen.
    await fetch(`${srv.base}/api/strava/sync`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: '{}' });
    const snap2 = await (await fetch(`${srv.base}/api/sync`, { headers: { cookie } })).json();
    assert.equal(snap2.activities.length, 2);

    const dis = await fetch(`${srv.base}/api/strava/disconnect`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(dis.status, 200);
    assert.ok(fake.calls.some((c) => c.url.includes('/oauth/deauthorize')));
    const after = await (await fetch(`${srv.base}/api/strava/status`, { headers: { cookie } })).json();
    assert.equal(after.connected, false);
    const sync3 = await fetch(`${srv.base}/api/strava/sync`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(sync3.status, 409);
  } finally {
    await srv.close();
  }
});

test('POST zonder JSON wordt geweigerd (CSRF via formulier)', async () => {
  const srv = await start({ fetchImpl: fakeStrava().impl });
  try {
    const cookie = await login(srv.base);
    for (const p of ['sync', 'disconnect']) {
      const res = await fetch(`${srv.base}/api/strava/${p}`, { method: 'POST', headers: { cookie, 'Content-Type': 'text/plain' }, body: 'x' });
      assert.equal(res.status, 415);
    }
  } finally {
    await srv.close();
  }
});

test('vreemde state of kapot state-cookie geeft geen serverfout', async () => {
  const srv = await start({ fetchImpl: fakeStrava().impl });
  try {
    const cookie = await login(srv.base);
    const res = await fetch(`${srv.base}/api/strava/callback?state=%C3%A9%C3%A9&code=c&scope=activity:read`, { headers: { cookie: `${cookie}; hl_strava_state=%` }, redirect: 'manual' });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), '../../#/settings?strava=fout');
  } finally {
    await srv.close();
  }
});

test('verlopen access-token wordt ververst', async () => {
  const fake = fakeStrava({ activities: [run(5)], expiresIn: 10 });
  const srv = await start({ fetchImpl: fake.impl });
  try {
    const cookie = await login(srv.base);
    const { state, stateCookie } = await connect(srv, cookie);
    await fetch(`${srv.base}/api/strava/callback?state=${state}&code=abc&scope=read,activity:read_all`, { headers: { cookie: `${cookie}; ${stateCookie}` }, redirect: 'manual' });
    await fetch(`${srv.base}/api/strava/sync`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: '{}' });
    const tokenCalls = fake.calls.filter((c) => c.url.includes('/oauth/token'));
    assert.equal(tokenCalls.length, 2);
    assert.equal(new URLSearchParams(tokenCalls[1].init.body).get('refresh_token'), 'refresh-1');
    const listCall = fake.calls.find((c) => c.url.includes('/athlete/activities'));
    assert.equal(listCall.init.headers.Authorization, 'Bearer access-2');
  } finally {
    await srv.close();
  }
});

test('activiteiten kunnen niet via de gewone sync worden ingestuurd', async () => {
  const srv = await start();
  try {
    const cookie = await login(srv.base);
    const res = await fetch(`${srv.base}/api/sync`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ activities: [{ id: 'strava-1', updatedAt: Date.now(), startedAt: Date.now(), distance: 1 }] }),
    });
    const snap = await (await fetch(`${srv.base}/api/sync`, { headers: { cookie } })).json();
    assert.ok(res.status === 400 || (snap.activities || []).length === 0);
    assert.equal((snap.activities || []).length, 0);
  } finally {
    await srv.close();
  }
});

test('matchActivities koppelt een Strava-loop aan een loopje rond dezelfde tijd', () => {
  const t = Date.parse('2026-12-01T07:00:00Z');
  const history = [{ id: 'h1', startedAt: t + 5 * 60000, durationSec: 1700 }, { id: 'h2', startedAt: t + 3 * 86400000, durationSec: 1200 }];
  const activities = [{ id: 'strava-1', startedAt: t, distance: 5000, movingTime: 1700 }, { id: 'strava-2', startedAt: t + 86400000, distance: 3000, movingTime: 1000 }];
  const runs = Stats.combinedRuns(history, activities);
  const h1 = runs.find((r) => r.id === 'h1');
  assert.equal(h1.activity.id, 'strava-1');
  assert.ok(runs.some((r) => r.id === 'strava-2'));
  assert.ok(!runs.some((r) => r.id === 'strava-1'));
  assert.equal(runs.find((r) => r.id === 'h2').activity, undefined);
});
