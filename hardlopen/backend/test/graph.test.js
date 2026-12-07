const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../src/server');
const { createGraph, desiredEvents, cleanConfig, MARKER } = require('../src/graph');
const { createStore } = require('../src/store');
const { zonedToUtc } = require('../src/zonedTime');

const TZ = 'Europe/Amsterdam';
const SECRET = 'z'.repeat(64);
const ENV = {
  GRAPH_TENANT_ID: 'contoso.onmicrosoft.com',
  GRAPH_CLIENT_ID: '11111111-2222-3333-4444-555555555555',
  GRAPH_CLIENT_SECRET: 'geheim',
  GRAPH_MAILBOX: 'samen@contoso.com',
};

// Nep-Graph: houdt afspraken bij in een Map.
function fakeGraph({ tokenFails = false } = {}) {
  const events = new Map();
  const calls = [];
  let n = 0;
  const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
  const impl = async (url, init = {}) => {
    const u = new URL(url);
    calls.push({ method: init.method || 'GET', path: u.pathname, search: u.search, headers: init.headers, body: init.body });
    if (u.hostname === 'login.microsoftonline.com') {
      if (tokenFails) return json({ error: 'invalid_client', error_codes: [7000215] }, 401);
      return json({ access_token: 'tok', expires_in: 3599 });
    }
    assert.equal(init.headers.Authorization, 'Bearer tok');
    const m = /^\/v1\.0\/users\/([^/]+)\/(calendar|events)(?:\/([^/]+))?(?:\/([^/]+))?$/.exec(u.pathname);
    if (!m) return json({ error: 'nope' }, 404);
    if (m[2] === 'calendar' && !m[3] && (init.method || 'GET') === 'GET') return json({ name: 'Agenda' });
    if (m[2] === 'calendar' && m[3] === 'events' && init.method === 'POST') {
      const id = `ev${++n}`;
      events.set(id, JSON.parse(init.body));
      return json({ id }, 201);
    }
    if (m[2] === 'calendar' && m[3] === 'calendarView') {
      return json({ value: [
        { id: 'priv', subject: 'Geheim', sensitivity: 'private', start: { dateTime: '2026-12-10T10:00:00.0000000' }, end: { dateTime: '2026-12-10T11:00:00.0000000' }, isAllDay: false, showAs: 'busy' },
        { id: 'other', subject: 'Janita werken', start: { dateTime: '2026-12-08T06:30:00.0000000' }, end: { dateTime: '2026-12-08T13:30:00.0000000' }, isAllDay: false, showAs: 'busy' },
        ...[...events].map(([id, e]) => ({ id, subject: e.subject, start: e.start, end: e.end, isAllDay: e.isAllDay, showAs: e.showAs })),
      ] });
    }
    if (m[2] === 'events') {
      const id = decodeURIComponent(m[3]);
      if (!events.has(id)) return json({ error: { code: 'ErrorItemNotFound' } }, 404);
      if (init.method === 'PATCH') {
        events.set(id, JSON.parse(init.body));
        return json({ id });
      }
      if (init.method === 'DELETE') {
        events.delete(id);
        return { ok: true, status: 204, json: async () => null };
      }
    }
    return json({}, 400);
  };
  return { impl, events, calls };
}

const training = (id, dates, extra = {}) => ({ id, updatedAt: Date.now(), name: `Training ${id}`, items: [{ type: 'step', kind: 'run', duration: 1500 }], plannedDates: dates, ...extra });

function setup(env = ENV, fake = fakeGraph(), today = '2026-12-07') {
  const store = createStore(fs.mkdtempSync(path.join(os.tmpdir(), 'hardlopen-graph-')));
  const graph = createGraph({ store, secret: SECRET, timeZone: TZ, fetchImpl: fake.impl, now: () => zonedToUtc(today, '12:00', TZ), warn: () => {}, env });
  return { store, graph, fake };
}

test('graph: instellingen worden gevalideerd', () => {
  assert.throws(() => cleanConfig({ ...ENV, tenantId: 'x' }), /tenant/);
  assert.throws(() => cleanConfig({ tenantId: 'a.b', clientId: 'nee', clientSecret: 's', mailbox: 'a@b.nl' }), /client-id/);
  assert.throws(() => cleanConfig({ tenantId: 'a.b', clientId: ENV.GRAPH_CLIENT_ID, clientSecret: 's', mailbox: 'a/../b@c.nl' }), /e-mailadres/);
  assert.equal(cleanConfig({ tenantId: 'a.b', clientId: ENV.GRAPH_CLIENT_ID, clientSecret: 's', mailbox: 'Samen@Contoso.com ' }).mailbox, 'samen@contoso.com');
});

test('graph: gewenste afspraken met tijd en hele dag', () => {
  const snapshot = {
    trainings: [training('t1', ['2026-12-08', '2026-12-10'], { plannedTimes: { '2026-12-08': '19:00' } }), training('gone', ['2026-12-08'], { deleted: true }), training('old', ['2026-11-01'])],
    history: [],
  };
  const want = desiredEvents(snapshot, { today: '2026-12-07', timeZone: TZ });
  assert.deepEqual([...want.keys()], ['t1|2026-12-08', 't1|2026-12-10']);
  const timed = want.get('t1|2026-12-08').event;
  assert.deepEqual(timed.start, { dateTime: '2026-12-08T19:00:00', timeZone: 'W. Europe Standard Time' });
  assert.equal(timed.end.dateTime, '2026-12-08T19:30:00', '25 min -> blok van 30');
  assert.equal(timed.isAllDay, false);
  assert.equal(timed.showAs, 'busy');
  assert.ok(timed.body.content.includes(MARKER));
  const allDay = want.get('t1|2026-12-10').event;
  assert.equal(allDay.isAllDay, true);
  assert.equal(allDay.end.dateTime, '2026-12-11T00:00:00');
  assert.equal(allDay.showAs, 'free');
});

test('graph: synchroniseren maakt, wijzigt en verwijdert alleen eigen afspraken', async () => {
  const { store, graph, fake } = setup();
  await store.sync({ trainings: [training('t1abcd', ['2026-12-08', '2026-12-10'], { plannedTimes: { '2026-12-08': '19:00' } })] });
  assert.deepEqual(await graph.sync(), { configured: true, created: 2, updated: 0, deleted: 0 });
  assert.equal(fake.events.size, 2);
  assert.ok(fake.calls.some((c) => c.method === 'POST' && c.path === '/v1.0/users/samen%40contoso.com/calendar/events'));
  // Niets gewijzigd: geen aanroepen naar Graph behalve lezen van de opslag.
  const before = fake.calls.length;
  assert.deepEqual(await graph.sync(), { configured: true, created: 0, updated: 0, deleted: 0 });
  assert.equal(fake.calls.length, before);
  // Verplaatsen: dinsdag 19:00 -> 20:00, donderdag eruit.
  const rec = await store.get('trainings', 't1abcd');
  await store.sync({ trainings: [{ ...rec, updatedAt: rec.updatedAt + 1, plannedDates: ['2026-12-08'], plannedTimes: { '2026-12-08': '20:00' } }] });
  assert.deepEqual(await graph.sync(), { configured: true, created: 0, updated: 1, deleted: 1 });
  assert.equal(fake.events.size, 1);
  assert.equal([...fake.events.values()][0].start.dateTime, '2026-12-08T20:00:00');
  // Met de hand verwijderd in Outlook: wordt opnieuw aangemaakt bij een wijziging.
  fake.events.clear();
  const rec2 = await store.get('trainings', 't1abcd');
  await store.sync({ trainings: [{ ...rec2, updatedAt: rec2.updatedAt + 1, name: 'Nieuwe naam' }] });
  assert.deepEqual(await graph.sync(), { configured: true, created: 1, updated: 0, deleted: 0 });
  assert.match([...fake.events.values()][0].subject, /Nieuwe naam/);
  const status = await graph.status();
  assert.equal(status.configured, true);
  assert.equal(status.source, 'env');
  assert.equal(status.events, 1);
  assert.equal(status.lastError, null);
});

test('graph: gelopen training krijgt een vinkje', async () => {
  const { store, graph, fake } = setup();
  await store.sync({ trainings: [training('t1abcd', ['2026-12-07'])] });
  await graph.sync();
  await store.sync({ history: [{ id: 'h1abcd', updatedAt: Date.now(), trainingId: 't1abcd', startedAt: zonedToUtc('2026-12-07', '09:00', TZ), elapsed: 1500, planned: 1500, name: 'x' }] });
  assert.equal((await graph.sync()).updated, 1);
  assert.match([...fake.events.values()][0].subject, /^✅/);
});

test('graph: aanmeldfout wordt bewaard en netjes gemeld', async () => {
  const { store, graph } = setup(ENV, fakeGraph({ tokenFails: true }));
  await store.sync({ trainings: [training('t1abcd', ['2026-12-08'])] });
  await assert.rejects(graph.sync(), (err) => err.status === 424 && /7000215/.test(err.message));
  const st = await graph.status();
  assert.match(st.lastError.message, /Aanmelden bij Microsoft mislukt/);
});

test('graph: zonder instellingen doet het niets', async () => {
  const { graph, fake } = setup({});
  assert.deepEqual(await graph.sync(), { configured: false });
  assert.deepEqual(await graph.week('2026-12-07'), { configured: false, events: [] });
  assert.equal(fake.calls.length, 0);
});

test('graph: weekoverzicht leest de agenda en markeert eigen afspraken', async () => {
  const { store, graph, fake } = setup();
  await store.sync({ trainings: [training('t1abcd', ['2026-12-09'], { plannedTimes: { '2026-12-09': '07:00' } })] });
  await graph.sync();
  const week = await graph.week('2026-12-07');
  assert.equal(week.events.length, 3);
  assert.equal(week.events.find((e) => e.day === '2026-12-10').subject, 'Bezet');
  week.events = week.events.filter((e) => e.day !== '2026-12-10');
  assert.deepEqual(week.events[0], { day: '2026-12-08', endDay: '2026-12-08', start: '06:30', end: '13:30', subject: 'Janita werken', allDay: false, free: false, ours: false });
  assert.equal(week.events[1].ours, true);
  const view = fake.calls.find((c) => c.path.endsWith('/calendarView'));
  assert.match(view.search, /startDateTime=2026-12-07T00%3A00%3A00/);
  assert.match(view.search, /endDateTime=2026-12-14T00%3A00%3A00/);
  assert.equal(view.headers.Prefer, 'outlook.timezone="W. Europe Standard Time"');
});

test('graph-API: koppelen vanuit de app, testen en ontkoppelen', async () => {
  const fake = fakeGraph();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hardlopen-graphapi-'));
  const app = createApp({ dataDir, accessCode: 'geheim', secret: SECRET, graphEnv: {}, fetchImpl: fake.impl });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(`${base}/api/agenda/status`)).status, 401);
    const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: 'geheim' }) });
    const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
    const get = async (p) => (await fetch(`${base}${p}`, { headers: { cookie } })).json();
    const post = (p, body) => fetch(`${base}${p}`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    assert.equal((await get('/api/agenda/status')).configured, false);
    const bad = await post('/api/agenda/config', { tenantId: 'x', clientId: 'y', clientSecret: 'z', mailbox: 'q' });
    assert.equal(bad.status, 400);
    const ok = await post('/api/agenda/config', { tenantId: ENV.GRAPH_TENANT_ID, clientId: ENV.GRAPH_CLIENT_ID, clientSecret: 'geheim', mailbox: ENV.GRAPH_MAILBOX });
    assert.deepEqual(await ok.json(), { ok: true, calendar: 'Agenda' });
    const st = await get('/api/agenda/status');
    assert.equal(st.configured, true);
    assert.equal(st.source, 'app');
    assert.equal(JSON.stringify(st).includes('geheim'), false, 'geheim nooit terug naar de browser');
    assert.equal(fs.readFileSync(path.join(dataDir, 'integrations.json'), 'utf8').includes('geheim'), false, 'versleuteld opgeslagen');
    assert.equal((await fetch(`${base}/api/agenda/week?start=morgen`, { headers: { cookie } })).status, 400);
    assert.equal((await post('/api/agenda/disconnect')).status, 200);
    assert.equal((await get('/api/agenda/status')).configured, false);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('graph: afspraak bevat een link naar de training in de app', () => {
  const snapshot = { trainings: [training('t1', ['2026-12-08'])], history: [] };
  const plain = desiredEvents(snapshot, { today: '2026-12-07', timeZone: TZ }).get('t1|2026-12-08').event;
  assert.equal(plain.body.contentType, 'text');
  const linked = desiredEvents(snapshot, { today: '2026-12-07', timeZone: TZ, appUrl: 'https://hardlopen.example.com' }).get('t1|2026-12-08').event;
  assert.equal(linked.body.contentType, 'html');
  assert.match(linked.body.content, /<a href="https:\/\/hardlopen\.example\.com\/#\/run\/t1">/);
  assert.ok(linked.body.content.includes(MARKER));
});

test('graph: app-adres wordt geleerd van een https-verzoek en zet de link in de afspraak', async () => {
  const { store, graph, fake } = setup();
  await store.sync({ trainings: [training('t1abcd', ['2026-12-08'], { name: 'A <b> & "c"' })] });
  graph.learnUrl({ headers: { host: 'evil"host', 'x-forwarded-proto': 'https' } });
  graph.learnUrl({ headers: { host: 'hardlopen.example.com', 'x-forwarded-proto': 'http' } });
  await graph.sync();
  assert.equal([...fake.events.values()][0].body.contentType, 'text', 'geen ongeldige host of http');
  graph.learnUrl({ headers: { host: 'Hardlopen.Example.com', 'x-forwarded-proto': 'https' } });
  assert.equal((await graph.sync()).updated, 1);
  const body = [...fake.events.values()][0].body;
  assert.match(body.content, /href="https:\/\/hardlopen\.example\.com\/#\/run\/t1abcd"/);
});
