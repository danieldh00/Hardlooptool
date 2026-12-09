const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../src/server');
const { createStore } = require('../src/store');
const { COLLECTIONS, FIELD_TYPES } = require('../src/admin/collections');
const { createAuditLog } = require('../src/admin/audit');

const READ = 'r'.repeat(40);
const WRITE = 'w'.repeat(40);
const quiet = () => {};

function start(opts = {}) {
  const dataDir = opts.dataDir || fs.mkdtempSync(path.join(os.tmpdir(), 'hardlopen-admin-'));
  const logs = [];
  const app = createApp({
    dataDir,
    accessCode: 'geheim',
    secret: 'x'.repeat(64),
    adminTokenRead: READ,
    adminTokenWrite: WRITE,
    log: (line) => logs.push(line),
    warn: (line) => logs.push(`WARN ${line}`),
    ...opts,
  });
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const base = `http://127.0.0.1:${server.address().port}`;
      const api = (p, { token = WRITE, method = 'GET', body, headers = {} } = {}) =>
        fetch(`${base}/api/admin/v1${p}`, {
          method,
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...headers,
          },
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
      resolve({ base, dataDir, api, logs, close: () => new Promise((r) => server.close(r)) });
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

const steps = [{ type: 'step', kind: 'run', duration: 600 }];

async function login(base) {
  const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: 'geheim' }) });
  return (res.headers.get('set-cookie') || '').split(';')[0];
}

// --- Auth -------------------------------------------------------------------

test('admin: zonder tokens bestaat de API niet (404)', () =>
  withServer({ adminTokenRead: '', adminTokenWrite: '' }, async ({ api }) => {
    assert.equal((await api('/meta')).status, 404);
    assert.equal((await api('/trainings', { method: 'POST', body: { name: 'x', items: steps } })).status, 404);
  }));

test('admin: ontbrekend of fout token geeft 401', () =>
  withServer({}, async ({ api }) => {
    const none = await api('/meta', { token: null });
    assert.equal(none.status, 401);
    assert.deepEqual(await none.json(), { error: 'unauthorized' });
    assert.equal((await api('/meta', { token: 'f'.repeat(40) })).status, 401);
    assert.equal((await api('/meta', { headers: { Authorization: `Basic ${READ}` }, token: null })).status, 401);
  }));

test('admin: lees-token mag lezen maar niet schrijven (403)', () =>
  withServer({}, async ({ api }) => {
    assert.equal((await api('/meta', { token: READ })).status, 200);
    const created = await (await api('/trainings', { body: { name: 'A', items: steps }, method: 'POST' })).json();
    const put = await api(`/trainings/${created.id}`, { token: READ, method: 'PUT', body: { name: 'B' }, headers: { 'If-Match': String(created.version) } });
    assert.equal(put.status, 403);
    assert.deepEqual(await put.json(), { error: 'forbidden' });
    assert.equal((await api('/trainings', { token: READ, method: 'POST', body: { name: 'C', items: steps } })).status, 403);
  }));

test('admin: cookie of ingress-header geeft geen toegang', () =>
  withServer({ trustIngress: true }, async ({ base, api }) => {
    const cookie = await login(base);
    assert.match(cookie, /^hardlopen_session=/);
    assert.equal((await api('/meta', { token: null, headers: { Cookie: cookie } })).status, 401);
    assert.equal((await api('/meta', { token: null, headers: { 'X-Ingress-Path': '/api/hassio_ingress/abc' } })).status, 401);
  }));

test('admin: token korter dan 32 tekens wordt geweigerd (met waarschuwing)', () =>
  withServer({ adminTokenRead: 'kort-token', adminTokenWrite: '' }, async ({ api, logs }) => {
    // Het enige token is ongeldig, dus de API is onzichtbaar.
    assert.equal((await api('/meta', { token: 'kort-token' })).status, 404);
    assert.ok(logs.some((l) => l.startsWith('WARN admin_token_read is korter dan 32')));
  }));

test('admin: kort schrijftoken naast geldig leestoken: 401', () =>
  withServer({ adminTokenWrite: 'nog-te-kort' }, async ({ api }) => {
    assert.equal((await api('/meta', { token: 'nog-te-kort' })).status, 401);
    assert.equal((await api('/meta', { token: READ })).status, 200);
  }));

test('admin: X-Request-Id terug, anders zelf gegenereerd; Cache-Control no-store', () =>
  withServer({}, async ({ api }) => {
    const res = await api('/meta', { headers: { 'X-Request-Id': 'dashboard-123' } });
    assert.equal(res.headers.get('x-request-id'), 'dashboard-123');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const gen = await api('/meta');
    assert.match(gen.headers.get('x-request-id'), /^[0-9a-f-]{36}$/);
  }));

// --- Contract ---------------------------------------------------------------

test('admin: /meta en openapi.json zijn consistent', () =>
  withServer({}, async ({ api }) => {
    const meta = await (await api('/meta', { token: READ })).json();
    assert.equal(meta.contractVersion, '1.8.0');
    assert.equal(meta.app, 'hardlopen');
    assert.match(meta.appVersion, /^\d+\.\d+\.\d+$/);
    assert.ok(Math.abs(meta.serverTime - Date.now()) < 5000);
    assert.deepEqual(meta.collections.map((c) => c.name), ['trainings', 'history', 'profile', 'activities', 'programs']);

    const res = await api('/openapi.json', { token: READ });
    const text = await res.text();
    const doc = JSON.parse(text); // geldige JSON
    assert.equal(doc.openapi, '3.1.0');
    assert.equal(doc.info.version, meta.contractVersion);

    for (const c of meta.collections) {
      for (const f of c.fields) assert.ok(FIELD_TYPES.includes(f.type), `${c.name}.${f.name}`);
      const P = c.name[0].toUpperCase() + c.name.slice(1);
      const schema = doc.components.schemas[`${P}Item`];
      assert.ok(schema, `schema voor ${c.name}`);
      const props = Object.keys(schema.properties).filter((k) => !['id', 'version', 'updatedAt', 'changedAt'].includes(k));
      assert.deepEqual(props, c.fields.map((f) => f.name), c.name);
      for (const f of c.fields) {
        assert.equal(schema.properties[f.name]['x-field-type'], f.type);
        assert.equal(schema.properties[f.name]['x-editable'], f.editable);
        if (f.schemaRef) assert.ok(doc.components.schemas[f.schemaRef.split('/').pop()], f.schemaRef);
      }
      assert.ok(doc.paths[`/${c.name}`].get);
      assert.equal(Boolean(doc.paths[`/${c.name}`].post), c.creatable);
      assert.equal(Boolean(doc.paths[`/${c.name}/{id}`].put), c.writable);
      assert.equal(Boolean(doc.paths[`/${c.name}/{id}`].delete), c.deletable);
    }
    // Alle $refs in het document bestaan.
    for (const ref of text.match(/"\$ref":"[^"]+"/g)) {
      const name = ref.slice(8, -1).split('/').pop();
      assert.ok(doc.components.schemas[name], ref);
    }
  }));

test('admin: register gebruikt alleen bekende veldtypes', () => {
  for (const c of COLLECTIONS) for (const f of c.fields) assert.ok(FIELD_TYPES.includes(f.type));
});

// --- CRUD -------------------------------------------------------------------

test('admin: CRUD op trainings, alleen editable velden, tombstone in de lijst', () =>
  withServer({}, async ({ api, dataDir }) => {
    const res = await api('/trainings', { method: 'POST', body: { name: 'Intervallen', notes: 'Hard', items: steps, totalDuration: 1, id: 'eigenid99' } });
    assert.equal(res.status, 201);
    const t = await res.json();
    assert.notEqual(t.id, 'eigenid99'); // server kiest het id
    assert.equal(t.totalDuration, 600); // berekend, invoer genegeerd
    assert.equal(t.version, t.updatedAt);
    assert.equal((await (await api(`/trainings/${t.id}`)).json()).name, 'Intervallen');

    // Het opgehaalde item kan ongewijzigd (met aanpassing) terug.
    const put = await api(`/trainings/${t.id}`, { method: 'PUT', body: { ...t, name: 'Nieuw' }, headers: { 'If-Match': String(t.version) } });
    assert.equal(put.status, 200);
    const t2 = await put.json();
    assert.equal(t2.name, 'Nieuw');
    assert.equal(t2.notes, 'Hard');
    assert.ok(t2.version > t.version);

    const del = await api(`/trainings/${t.id}`, { method: 'DELETE', headers: { 'If-Match': String(t2.version) } });
    assert.equal(del.status, 204);
    const gone = await (await api(`/trainings/${t.id}`)).json();
    assert.equal(gone.deleted, true);
    const list = await (await api('/trainings')).json();
    assert.deepEqual(Object.keys(list.items[0]).sort(), ['changedAt', 'deleted', 'id', 'updatedAt', 'version']);
    assert.equal((await api(`/trainings/${t.id}`, { method: 'PUT', body: { name: 'x' }, headers: { 'If-Match': String(gone.version) } })).status, 404);
    assert.equal((await api('/trainings/bestaatniet1')).status, 404);
    assert.equal((await api('/onbekend')).status, 404);

    // Op schijf: het JSON-bestand van de add-on.
    const disk = JSON.parse(fs.readFileSync(path.join(dataDir, 'hardlopen.json'), 'utf8'));
    assert.equal(disk.trainings[t.id].deleted, true);
  }));

test('admin: history aanmaken, wijzigen en type-controle', () =>
  withServer({}, async ({ api }) => {
    const res = await api('/history', { method: 'POST', body: { name: 'Handmatig', startedAt: Date.now() - 3600_000, elapsed: 1800, planned: 1800, completed: true, trainingId: 'preset-c25k-w1-t1' } });
    assert.equal(res.status, 201);
    const h = await res.json();
    assert.equal(h.trainingId, 'preset-c25k-w1-t1');
    const bad = await api(`/history/${h.id}`, { method: 'PUT', body: { completed: 'ja' }, headers: { 'If-Match': String(h.version) } });
    assert.equal(bad.status, 400);
    assert.match((await bad.json()).message, /completed/);
    const ok = await api(`/history/${h.id}`, { method: 'PUT', body: { elapsed: 1700 }, headers: { 'If-Match': String(h.version) } });
    assert.equal((await ok.json()).elapsed, 1700);
    const missing = await api('/history', { method: 'POST', body: { name: 'Zonder tijd' } });
    assert.equal(missing.status, 400);
    // Een trainingId die de opslag niet accepteert geeft 400, niet stil null.
    for (const trainingId of ['kort', 'met spatie 123', 'preset-c25k/w1']) {
      const badRef = await api(`/history/${h.id}`, { method: 'PUT', body: { trainingId }, headers: { 'If-Match': String((await (await api(`/history/${h.id}`)).json()).version) } });
      assert.equal(badRef.status, 400, trainingId);
      assert.match((await badRef.json()).message, /trainingId/);
    }
    const noRef = await api('/history', { method: 'POST', body: { startedAt: Date.now() - 1000, elapsed: 10, planned: 10, trainingId: null } });
    assert.equal(noRef.status, 201);
    assert.equal((await noRef.json()).trainingId, null);
  }));

test('admin: programs is alleen-lezen en telt afgeronde schematrainingen', () =>
  withServer({}, async ({ api }) => {
    await api('/history', { method: 'POST', body: { startedAt: Date.now(), elapsed: 60, planned: 60, completed: true, trainingId: 'preset-c25k-w1-t1' } });
    await api('/history', { method: 'POST', body: { startedAt: Date.now(), elapsed: 60, planned: 600, completed: false, trainingId: 'preset-c25k-w1-t2' } });
    const list = await (await api('/programs', { token: READ })).json();
    const c25k = list.items.find((p) => p.id === 'c25k');
    assert.equal(c25k.completedCount, 1);
    assert.equal(c25k.trainingCount, 20);
    assert.equal(c25k.trainings.find((t) => t.presetId === 'c25k-w1-t1').completed, true);
    assert.equal(c25k.nextTraining, c25k.trainings[1].name);
    assert.equal((await (await api('/programs/c25k')).json()).completedCount, 1);

    for (const [method, p] of [['POST', '/programs'], ['PUT', '/programs/c25k'], ['DELETE', '/programs/c25k']]) {
      const res = await api(p, { method, body: {}, headers: { 'If-Match': '1' } });
      assert.equal(res.status, 405, `${method} ${p}`);
      assert.ok(res.headers.get('allow'));
    }
  }));

test('admin: since + cursor-paginering in volgorde van changedAt', () =>
  withServer({}, async ({ api }) => {
    const ids = [];
    for (let i = 0; i < 7; i++) ids.push((await (await api('/trainings', { method: 'POST', body: { name: `T${i}`, items: steps } })).json()).id);
    const seen = [];
    let cursor = null;
    let pages = 0;
    do {
      const res = await (await api(`/trainings?limit=3${cursor ? `&cursor=${cursor}` : ''}`)).json();
      seen.push(...res.items.map((i) => i.id));
      cursor = res.nextCursor;
      pages += 1;
    } while (cursor);
    assert.deepEqual(seen, ids);
    assert.equal(pages, 3);

    const all = await (await api('/trainings')).json();
    const since = all.items[4].changedAt;
    const later = await (await api(`/trainings?since=${since}`)).json();
    assert.deepEqual(later.items.map((i) => i.id), ids.slice(4));

    assert.equal((await api('/trainings?limit=0')).status, 400);
    assert.equal((await api('/trainings?limit=501')).status, 400);
    assert.equal((await api('/trainings?since=abc')).status, 400);
    assert.equal((await api('/trainings?cursor=kapot')).status, 400);
  }));

// --- If-Match en validatie --------------------------------------------------

test('admin: If-Match ontbreekt → 428, verouderd → 412 met current', () =>
  withServer({}, async ({ api }) => {
    const t = await (await api('/trainings', { method: 'POST', body: { name: 'A', items: steps } })).json();
    assert.equal((await api(`/trainings/${t.id}`, { method: 'PUT', body: { name: 'B' } })).status, 428);
    assert.equal((await api(`/trainings/${t.id}`, { method: 'DELETE' })).status, 428);
    const t2 = await (await api(`/trainings/${t.id}`, { method: 'PUT', body: { name: 'B' }, headers: { 'If-Match': `"${t.version}"` } })).json();
    const stale = await api(`/trainings/${t.id}`, { method: 'PUT', body: { name: 'C' }, headers: { 'If-Match': String(t.version) } });
    assert.equal(stale.status, 412);
    const body = await stale.json();
    assert.equal(body.error, 'version_conflict');
    assert.equal(body.current.version, t2.version);
    assert.equal(body.current.name, 'B');
    assert.equal((await api(`/trainings/${t.id}`, { method: 'DELETE', headers: { 'If-Match': String(t.version) } })).status, 412);
  }));

test('admin: ongeldige training → 400 met Nederlandse melding, opslag ongewijzigd', () =>
  withServer({}, async ({ api, dataDir }) => {
    const t = await (await api('/trainings', { method: 'POST', body: { name: 'A', items: steps } })).json();
    const before = fs.readFileSync(path.join(dataDir, 'hardlopen.json'), 'utf8');
    const res = await api(`/trainings/${t.id}`, { method: 'PUT', body: { items: [{ type: 'step', kind: 'run', duration: 1 }] }, headers: { 'If-Match': String(t.version) } });
    assert.equal(res.status, 400);
    assert.match((await res.json()).message, /Een stap duurt minimaal 5 seconden/);
    const empty = await api('/trainings', { method: 'POST', body: { name: '', items: steps } });
    assert.equal(empty.status, 400);
    assert.equal((await empty.json()).message, 'Geef de training een naam');
    assert.equal(fs.readFileSync(path.join(dataDir, 'hardlopen.json'), 'utf8'), before);
  }));

// --- Samenwerking met /api/sync --------------------------------------------

test('admin: wijziging verschijnt via /api/sync; oudere PWA-sync overschrijft niet', () =>
  withServer({}, async ({ base, api }) => {
    const cookie = await login(base);
    const sync = (body) => fetch(`${base}/api/sync`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
    // Toestel met een klok die een uur voorloopt.
    const ahead = Date.now() + 3600_000;
    await sync({ trainings: [{ id: 'pwa123456', updatedAt: ahead, name: 'Van de telefoon', items: steps }] });
    const t = await (await api('/trainings/pwa123456')).json();
    const res = await api('/trainings/pwa123456', { method: 'PUT', body: { name: 'Van het dashboard' }, headers: { 'If-Match': String(t.version) } });
    const edited = await res.json();
    assert.ok(edited.version > ahead);

    const snap = await (await fetch(`${base}/api/sync`, { headers: { Cookie: cookie } })).json();
    assert.equal(snap.trainings[0].name, 'Van het dashboard');
    assert.equal(snap.trainings[0].updatedAt, edited.version);

    const after = await sync({ trainings: [{ id: 'pwa123456', updatedAt: ahead, name: 'Oude kopie', items: steps }] });
    assert.equal(after.trainings[0].name, 'Van het dashboard');
  }));

test('admin: offline gewijzigd record met oude updatedAt komt toch mee via since', () =>
  withServer({}, async ({ base, api }) => {
    const cookie = await login(base);
    const first = await (await api('/trainings')).json();
    await fetch(`${base}/api/sync`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ trainings: [{ id: 'offline12', updatedAt: Date.now() - 86_400_000, name: 'Gisteren offline', items: steps }] }),
    });
    const next = await (await api(`/trainings?since=${first.serverTime}`)).json();
    assert.deepEqual(next.items.map((i) => i.id), ['offline12']);
  }));

// --- Rate limit en audit ----------------------------------------------------

test('admin: rate limit per scope → 429', () =>
  withServer({ adminLimits: { read: 3, write: 2 } }, async ({ api }) => {
    for (let i = 0; i < 3; i++) assert.equal((await api('/meta', { token: READ })).status, 200);
    const res = await api('/meta', { token: READ });
    assert.equal(res.status, 429);
    assert.ok(res.headers.get('retry-after'));
    // Schrijven heeft een eigen emmer.
    assert.equal((await api('/trainings', { method: 'POST', body: { name: 'A', items: steps } })).status, 201);
    assert.equal((await api('/trainings', { method: 'POST', body: { name: 'B', items: steps } })).status, 201);
    assert.equal((await api('/trainings', { method: 'POST', body: { name: 'C', items: steps } })).status, 429);
  }));

test('admin: auditregel per schrijfactie, zonder inhoud of token', () =>
  withServer({}, async ({ api, dataDir, logs }) => {
    const t = await (await api('/trainings', { method: 'POST', body: { name: 'Geheime naam', items: steps }, headers: { 'X-Request-Id': 'req-1' } })).json();
    await api(`/trainings/${t.id}`, { token: READ, method: 'PUT', body: { name: 'x' }, headers: { 'If-Match': '1' } });
    await api(`/trainings/${t.id}`, { token: 'f'.repeat(40), method: 'DELETE' });
    await api(`/trainings/${t.id}`, { method: 'PUT', body: { name: 'y' }, headers: { 'If-Match': '1' } });
    await api('/trainings', { token: READ }); // lezen: geen auditregel

    const file = path.join(dataDir, 'admin-audit.jsonl');
    const raw = fs.readFileSync(file, 'utf8');
    const lines = raw.trim().split('\n').map((l) => JSON.parse(l));
    // Zonder geldig token (401) geen auditregel.
    assert.deepEqual(lines.map((l) => l.status), [201, 403, 412]);
    assert.deepEqual(Object.keys(lines[0]).sort(), ['collection', 'id', 'method', 'requestId', 'scope', 'status', 'ts']);
    assert.equal(lines[0].requestId, 'req-1');
    assert.equal(lines[0].id, t.id);
    assert.equal(lines[0].scope, 'write');
    assert.equal(lines[1].scope, 'read');
    assert.ok(!raw.includes('Geheime naam'));
    assert.ok(!raw.includes(READ) && !raw.includes(WRITE) && !raw.includes('f'.repeat(40)));
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.ok(logs.some((l) => l.startsWith('admin-api POST trainings') && l.includes('201')));
    assert.ok(!logs.join('\n').includes('Geheime naam'));
  }));

test('admin: auditlog roteert bij de maximale grootte', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hardlopen-audit-'));
  const file = path.join(dir, 'admin-audit.jsonl');
  const audit = createAuditLog({ file, maxBytes: 200, log: quiet });
  for (let i = 0; i < 10; i++) audit.write({ ts: i, requestId: `r${i}`, scope: 'write', method: 'PUT', collection: 'trainings', id: 'abcdef', status: 200 });
  assert.ok(fs.existsSync(`${file}.1`));
  assert.ok(fs.statSync(file).size < 400);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['admin-audit.jsonl', 'admin-audit.jsonl.1']);
});

test('store: upsert en remove houden de limieten en atomisch wegschrijven aan', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hardlopen-store-'));
  const store = createStore(dir);
  const t = await store.upsert('trainings', { id: 'abcdef123', name: 'A', items: steps }, { create: true });
  await assert.rejects(store.upsert('trainings', { id: 'abcdef123', name: 'A', items: steps }, { create: true }), { status: 409 });
  await assert.rejects(store.upsert('trainings', { id: 'abcdef123', name: 'B' }, { ifMatch: t.updatedAt }), { status: 400 });
  await assert.rejects(store.upsert('onbekend', { id: 'abcdef123' }, { create: true }), { status: 404 });
  const removed = await store.remove('trainings', 'abcdef123', { ifMatch: t.updatedAt });
  assert.equal(removed.deleted, true);
  assert.ok(!fs.existsSync(path.join(dir, 'hardlopen.json.tmp')));
  assert.equal(createStore(dir).snapshot !== undefined, true);
  assert.equal((await createStore(dir).get('trainings', 'abcdef123')).deleted, true);
});

test('admin: kapotte JSON zonder geldig token geeft 401, met token 400', () =>
  withServer({}, async ({ api, base }) => {
    const raw = (p, headers) => fetch(`${base}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: '{kapot' });
    const anon = await raw('/api/admin/v1/trainings', {});
    assert.equal(anon.status, 401);
    assert.deepEqual(await anon.json(), { error: 'unauthorized' });
    assert.equal((await raw('/API/Admin/V1/trainings', {})).status, 401);
    const authed = await raw('/api/admin/v1/trainings', { Authorization: `Bearer ${WRITE}` });
    assert.equal(authed.status, 400);
    assert.equal((await authed.json()).error, 'invalid_json');
    // De rest van de app parset nog steeds zelf.
    assert.equal((await raw('/api/auth/login', {})).status, 400);
  }));

test('admin: kapotte JSON met uitgeschakelde API geeft 404', () =>
  withServer({ adminTokenRead: '', adminTokenWrite: '' }, async ({ base }) => {
    const res = await fetch(`${base}/api/admin/v1/trainings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{kapot' });
    assert.equal(res.status, 404);
  }));

test('admin: 401 en 429 komen niet in het auditbestand', () =>
  withServer({ adminLimits: { write: 1, fail: 2 } }, async ({ api, dataDir }) => {
    assert.equal((await api('/trainings', { method: 'POST', body: { name: 'A', items: steps } })).status, 201);
    assert.equal((await api('/trainings', { method: 'POST', body: { name: 'B', items: steps } })).status, 429);
    for (let i = 0; i < 4; i++) await api('/trainings', { token: 'f'.repeat(40), method: 'POST', body: { name: 'x', items: steps } });
    const lines = fs.readFileSync(path.join(dataDir, 'admin-audit.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.deepEqual(lines.map((l) => l.status), [201]);
  }));
