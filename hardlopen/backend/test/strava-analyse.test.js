const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../src/server');

const SECRET = 'z'.repeat(64);
const ADMIN = 'r'.repeat(40);

// Nep-Strava met activiteiten, details, streams en webhook-abonnementen.
function fakeStrava({ activities = [] } = {}) {
  const calls = [];
  const gone = new Set();
  const state = { revoked: false };
  const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
  const secs = Array.from({ length: 601 }, (_, i) => i);
  const impl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const u = new URL(url);
    if (u.pathname === '/oauth/token') {
      const params = new URLSearchParams(init.body);
      return json({ access_token: 'acc', refresh_token: 'ref', expires_at: Math.floor(Date.now() / 1000) + 21600, scope: 'read,activity:read_all', athlete: params.get('grant_type') === 'authorization_code' ? { id: 42, firstname: 'Test' } : undefined });
    }
    if (u.pathname === '/api/v3/athlete/activities') return json(Number(u.searchParams.get('page')) === 1 ? activities : []);
    if (u.pathname === '/api/v3/athlete') return state.revoked ? json({ message: 'Authorization Error' }, 401) : json({ shoes: [] });
    let m = /^\/api\/v3\/activities\/(\d+)\/streams$/.exec(u.pathname);
    if (m) {
      if (m[1] === '2') return json({ message: 'Not Found' }, 404);
      // 10 min: 5 min op 3 m/s, dan 5 min op 4 m/s.
      return json({ time: { data: secs }, distance: { data: secs.map((s) => (s <= 300 ? 3 * s : 900 + 4 * (s - 300))) }, heartrate: { data: secs.map((s) => (s < 300 ? 140 : 165)) } });
    }
    m = /^\/api\/v3\/activities\/(\d+)$/.exec(u.pathname);
    if (m && gone.has(m[1])) return json({ message: 'Not Found' }, 404);
    if (m) return json({ id: Number(m[1]), laps: [{ start_index: 0, end_index: 300, distance: 900, elapsed_time: 300 }, { start_index: 300, end_index: 600, distance: 1200, elapsed_time: 300 }] });
    if (u.pathname === '/api/v3/push_subscriptions' && init.method === 'POST') return json({ id: 777 });
    if (u.pathname.startsWith('/api/v3/push_subscriptions/') && init.method === 'DELETE') return { ok: true, status: 204, json: async () => ({}) };
    return json({}, 404);
  };
  return { impl, calls, gone, state };
}

const run = (id, over = {}) => ({
  id, name: `Loop ${id}`, sport_type: 'Run', start_date: '2026-12-01T07:00:00Z',
  distance: 2100, moving_time: 600, elapsed_time: 600, total_elevation_gain: 3, average_heartrate: 152, max_heartrate: 168, ...over,
});

async function start(opts = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hardlopen-analyse-'));
  const app = createApp({ dataDir, accessCode: 'geheim', secret: SECRET, stravaClientId: '123', stravaClientSecret: 'cs', adminTokenRead: ADMIN, log: () => {}, warn: () => {}, ...opts });
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: 'geheim' }) });
  const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
  const post = (p, body = {}, extra = {}) => fetch(`${base}${p}`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(body) });
  const get = (p, headers = { cookie }) => fetch(`${base}${p}`, { headers });
  return { base, dataDir, cookie, post, get, close: () => new Promise((r) => server.close(r)) };
}

async function link(srv) {
  const res2 = await fetch(`${srv.base}/api/strava/connect`, { headers: { cookie: srv.cookie }, redirect: 'manual' });
  const state = new URL(res2.headers.get('location')).searchParams.get('state');
  const stateCookie = (res2.headers.get('set-cookie') || '').split(';')[0];
  await fetch(`${srv.base}/api/strava/callback?state=${state}&code=abc&scope=read,activity:read_all`, { headers: { cookie: `${srv.cookie}; ${stateCookie}` }, redirect: 'manual' });
}

test('sync haalt details op: rondes, streams en best efforts; detail-route geeft streams', async () => {
  const fake = fakeStrava({ activities: [run(1), run(2, { start_date: '2026-12-02T07:00:00Z' })] });
  const srv = await start({ fetchImpl: fake.impl });
  try {
    await link(srv);
    const sync = await (await srv.post('/api/strava/sync')).json();
    assert.equal(sync.imported, 2);
    assert.equal(sync.detailed, 2);
    const snap = await (await srv.get('/api/sync')).json();
    const a1 = snap.activities.find((a) => a.id === 'strava-1');
    const a2 = snap.activities.find((a) => a.id === 'strava-2');
    assert.equal(a1.detail, 'ok');
    assert.equal(a1.laps.length, 2);
    assert.equal(a1.laps[1].start, 300);
    assert.equal(a1.bestEfforts[1000], 250); // laatste km op 4 m/s
    assert.equal(a2.detail, 'none');
    // Streams niet in de snapshot, wel via de detail-route (zonder nieuwe Strava-aanroep).
    assert.ok(!JSON.stringify(snap).includes('"hr"'));
    const before = fake.calls.length;
    const detail = await (await srv.get('/api/activities/strava-1/detail')).json();
    assert.equal(detail.streams.t.length, 601);
    assert.equal(fake.calls.length, before);
    assert.ok(fs.existsSync(path.join(srv.dataDir, 'streams', 'strava-1.json')));
    // Opnieuw syncen houdt de details.
    await srv.post('/api/strava/sync');
    const again = (await (await srv.get('/api/sync')).json()).activities.find((a) => a.id === 'strava-1');
    assert.equal(again.detail, 'ok');
    assert.equal(again.bestEfforts[1000], 250);
    // Onbekend of zonder login.
    assert.equal((await srv.get('/api/activities/strava-999/detail')).status, 404);
    assert.equal((await srv.get('/api/activities/strava-1/detail', {})).status, 401);
  } finally {
    await srv.close();
  }
});

test('webhook: aanmelden met verificatietoken, meldingen alleen van het eigen abonnement', async () => {
  const fake = fakeStrava({ activities: [run(5)] });
  const srv = await start({ fetchImpl: fake.impl, publicUrl: 'https://hardlopen.example.nl' });
  try {
    await link(srv);
    await srv.post('/api/strava/sync');
    const on = await srv.post('/api/strava/webhook/enable');
    assert.equal(on.status, 200);
    const sub = fake.calls.find((c) => c.url.endsWith('/push_subscriptions'));
    const params = new URLSearchParams(sub.init.body);
    const token = params.get('verify_token');
    assert.ok(token.length >= 20);
    assert.equal(params.get('callback_url'), `https://hardlopen.example.nl/api/strava/webhook/${token}`);
    assert.equal((await (await srv.get('/api/strava/status')).json()).webhook, true);

    // Validatie door Strava (zonder cookie), alleen op de geheime URL.
    const ok = await fetch(`${srv.base}/api/strava/webhook/${token}?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=abc`);
    assert.deepEqual(await ok.json(), { 'hub.challenge': 'abc' });
    const bad = await fetch(`${srv.base}/api/strava/webhook/${token}?hub.mode=subscribe&hub.verify_token=fout&hub.challenge=abc`);
    assert.equal(bad.status, 403);
    const wrongPath = await fetch(`${srv.base}/api/strava/webhook/fout?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=abc`);
    assert.equal(wrongPath.status, 403);

    const hookAt = (path, body) => fetch(`${srv.base}/api/strava/webhook/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const hook = (body) => hookAt(token, body);
    const activity5 = async () => (await (await srv.get('/api/sync')).json()).activities.find((x) => x.id === 'strava-5');
    const del5 = { object_type: 'activity', aspect_type: 'delete', object_id: 5, owner_id: 42, subscription_id: 777 };

    // Zonder geheime URL of van een ander abonnement: niets.
    assert.equal((await hookAt('fout', del5)).status, 404);
    await hook({ ...del5, subscription_id: 1 });
    assert.ok(!(await activity5()).deleted);
    // Eigen abonnement, maar Strava kent de activiteit nog: niet wegzetten.
    await hook(del5);
    assert.ok(!(await activity5()).deleted);
    // Echt weg bij Strava: wel.
    fake.gone.add('5');
    await hook(del5);
    assert.equal((await activity5()).deleted, true);

    // Vervalste "toegang ingetrokken" laat de koppeling staan; een echte niet.
    const deauth = { object_type: 'athlete', aspect_type: 'update', object_id: 42, owner_id: 42, subscription_id: 777, updates: { authorized: 'false' } };
    await hook(deauth);
    assert.equal((await (await srv.get('/api/strava/status')).json()).connected, true);
    fake.state.revoked = true;
    await hook(deauth);
    assert.equal((await (await srv.get('/api/strava/status')).json()).connected, false);
    fake.state.revoked = false;
    await link(srv);

    // Uitzetten verwijdert het abonnement bij Strava.
    await srv.post('/api/strava/webhook/disable');
    assert.ok(fake.calls.some((c) => c.init.method === 'DELETE' && c.url.includes('/push_subscriptions/777')));
    assert.equal((await (await srv.get('/api/strava/status')).json()).webhook, false);
  } finally {
    await srv.close();
  }
});

test('webhook aanzetten weigert zonder https-adres', async () => {
  const fake = fakeStrava();
  const srv = await start({ fetchImpl: fake.impl });
  try {
    await link(srv);
    const res = await srv.post('/api/strava/webhook/enable');
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error, 'needs_https');
  } finally {
    await srv.close();
  }
});

test('Health-import: samenvattingen erin, dubbele overgeslagen, Strava wint later', async () => {
  const fake = fakeStrava({ activities: [run(8, { start_date: '2026-11-01T06:31:00Z' })] });
  const srv = await start({ fetchImpl: fake.impl });
  try {
    const list = [
      { startedAt: Date.parse('2026-11-01T06:30:00Z'), movingTime: 1890, elapsedTime: 1920, distance: 5120, avgHr: 151, name: 'Hardlopen (Watch)' },
      { startedAt: Date.parse('2020-06-01T16:00:00Z'), movingTime: 1200, elapsedTime: 1260, distance: 3219, avgHr: null },
      { startedAt: Date.parse('2020-06-01T16:01:00Z'), movingTime: 1200, elapsedTime: 1260, distance: 3219 }, // dubbel
      { startedAt: 'kapot' },
    ];
    const r = await (await srv.post('/api/activities/import', { activities: list })).json();
    assert.deepEqual(r, { imported: 2, skipped: 2 });
    let acts = (await (await srv.get('/api/sync')).json()).activities;
    assert.equal(acts.filter((a) => a.source === 'health' && !a.deleted).length, 2);
    // Nog een keer: alles al bekend.
    assert.deepEqual(await (await srv.post('/api/activities/import', { activities: list.slice(0, 2) })).json(), { imported: 0, skipped: 2 });
    // Strava levert hetzelfde loopje: de Health-versie vervalt.
    await link(srv);
    await srv.post('/api/strava/sync');
    acts = (await (await srv.get('/api/sync')).json()).activities;
    const nov = acts.filter((a) => Math.abs(a.startedAt - Date.parse('2026-11-01T06:30:00Z')) < 5 * 60000);
    assert.deepEqual(nov.filter((a) => !a.deleted).map((a) => a.id), ['strava-8']);
    assert.equal((await srv.post('/api/activities/import', { activities: 'nee' })).status, 400);
  } finally {
    await srv.close();
  }
});

test('admin /summary geeft kerncijfers voor Home Assistant', async () => {
  const srv = await start();
  try {
    const now = Date.now();
    const history = [{ id: 'hist-0001', updatedAt: now, trainingId: null, name: 'Rondje', startedAt: now - 3600000, elapsed: 1800, planned: 1800, completed: true, distance: 5000, avgHr: 150, rpe: 5 }];
    await srv.post('/api/sync', { trainings: [], history, profile: [] });
    const res = await fetch(`${srv.base}/api/admin/v1/summary`, { headers: { Authorization: `Bearer ${ADMIN}` } });
    assert.equal(res.status, 200);
    const s = await res.json();
    assert.equal(s.weekRuns >= 0, true);
    assert.equal(s.lastRunName, 'Rondje');
    assert.equal(s.lastRunKm, 5);
    assert.equal(s.lastRunPace, 360);
    assert.equal(s.lastRunAvgHr, 150);
    assert.ok('acwr' in s && 'predicted5k' in s);
    assert.equal((await fetch(`${srv.base}/api/admin/v1/summary`)).status, 401);
  } finally {
    await srv.close();
  }
});
