// Draait alleen als TEST_DATABASE_URL gezet is (CI start daarvoor een
// Postgres-service). LET OP: de tabellen in die database worden geleegd.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { Pool } = require('pg');
const { createApp } = require('../src/server');
const { createPgStore } = require('../src/pgStore');

const url = process.env.TEST_DATABASE_URL;
const opts = { skip: url ? false : 'TEST_DATABASE_URL niet gezet', concurrency: false };

async function reset() {
  const pool = new Pool({ connectionString: url });
  await pool.query('DROP TABLE IF EXISTS trainings, history, app_meta');
  await pool.end();
}

const training = (over = {}) => ({
  id: 'abcdef123',
  updatedAt: Date.now(),
  name: 'Test',
  items: [{ type: 'step', kind: 'run', duration: 600 }],
  ...over,
});
const run = (over = {}) => ({
  id: 'hist12345', updatedAt: Date.now(), trainingId: 'abcdef123', name: 'Test',
  startedAt: Date.now(), elapsed: 600, planned: 600, completed: true, ...over,
});

test('postgres: schema, laatste wijziging wint, tombstones', opts, async () => {
  await reset();
  const store = await createPgStore(url);
  try {
    const t1 = Date.now() - 10_000;
    let snap = await store.sync({ trainings: [training({ updatedAt: t1, name: 'Eerste' })] });
    assert.equal(snap.trainings[0].name, 'Eerste');
    snap = await store.sync({ trainings: [training({ updatedAt: t1 - 1, name: 'Oud' })] });
    assert.equal(snap.trainings[0].name, 'Eerste');
    snap = await store.sync({ trainings: [{ id: 'abcdef123', updatedAt: t1 + 1, deleted: true }], history: [run()] });
    assert.equal(snap.trainings[0].deleted, true);
    assert.equal(snap.history[0].elapsed, 600);
    assert.equal(await store.health(), true);
  } finally {
    await store.close();
  }
  // Opnieuw openen: migratie is idempotent, data blijft.
  const again = await createPgStore(url);
  try {
    const snap = await again.snapshot();
    assert.equal(snap.history.length, 1);
    const pool = new Pool({ connectionString: url });
    const { rows } = await pool.query('SELECT elapsed_s, completed, started_at FROM history');
    await pool.end();
    assert.equal(rows[0].elapsed_s, 600);
    assert.equal(rows[0].completed, true);
    assert.ok(rows[0].started_at instanceof Date);
  } finally {
    await again.close();
  }
});

test('postgres: ongeldige batch schrijft niets', opts, async () => {
  await reset();
  const store = await createPgStore(url);
  try {
    await assert.rejects(store.sync({ trainings: [training({ id: 'goed12345' }), training({ id: 'fout12345', items: [{ kind: 'run', duration: 1 }] })] }));
    assert.equal((await store.snapshot()).trainings.length, 0);
  } finally {
    await store.close();
  }
});

test('postgres: sessiesleutel blijft gelijk en API werkt via createApp', opts, async () => {
  await reset();
  const store = await createPgStore(url);
  const secret = await store.loadOrCreateSecret();
  assert.equal(await store.loadOrCreateSecret(), secret);
  const app = createApp({ store, accessCode: 'geheim', secret });
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: 'geheim' }) });
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const res = await fetch(`${base}/api/sync`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ trainings: [training()] }) });
    assert.equal((await res.json()).trainings.length, 1);
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health.storage, 'postgres');
  } finally {
    await new Promise((r) => server.close(r));
    await store.close();
  }
});

test('postgres: importscript zet hardlopen.json uit de add-on over', opts, async () => {
  await reset();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hardlopen-import-'));
  const file = path.join(dir, 'hardlopen.json');
  const secretFile = path.join(dir, 'session-secret');
  fs.writeFileSync(file, JSON.stringify({ trainings: { abcdef123: training() }, history: { hist12345: run(), kapot1234: { id: 'kapot1234' } } }));
  fs.writeFileSync(secretFile, 's'.repeat(64));
  const script = path.join(__dirname, '..', 'scripts', 'import-naar-postgres.js');
  const out = execFileSync(process.execPath, [script, '--bestand', file, '--sessiesleutel', secretFile], {
    env: { ...process.env, DATABASE_URL: url }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  });
  assert.match(out, /1 trainingen, 1 loopjes/);
  const store = await createPgStore(url);
  try {
    assert.equal(await store.loadOrCreateSecret(), 's'.repeat(64));
    assert.equal((await store.snapshot()).history.length, 1);
  } finally {
    await store.close();
  }
});

test('postgres: NUL-teken en dubbele id\'s in één batch geven geen fout', opts, async () => {
  await reset();
  const store = await createPgStore(url);
  try {
    const t = Date.now() - 10_000;
    const snap = await store.sync({
      trainings: [training({ name: 'Na\u0000am', notes: 'a\u0000b', updatedAt: t }), training({ name: 'Nieuwer', updatedAt: t + 1 })],
      history: [run({ name: 'Lo\u0000op', updatedAt: t }), run({ name: 'Lo\u0000op', updatedAt: t })],
    });
    assert.equal(snap.trainings.length, 1);
    assert.equal(snap.trainings[0].name, 'Nieuwer');
    assert.equal(snap.history.length, 1);
    assert.equal(snap.history[0].name, 'Lo op');
  } finally {
    await store.close();
  }
});
