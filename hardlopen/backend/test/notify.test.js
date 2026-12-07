const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../src/server');
const { generateVapidKeys, vapidHeader, encrypt, validSubscription } = require('../src/webpush');
const { dueMessages, cleanPrefs, createNotifier, DEFAULT_PREFS } = require('../src/notify');
const { createStore } = require('../src/store');
const { localParts, zonedToUtc } = require('../src/zonedTime');

const TZ = 'Europe/Amsterdam';
const SECRET = 'y'.repeat(64);

// Abonnement zoals een browser het maakt, met de sleutels om te ontsleutelen.
function fakeBrowserSubscription(endpoint = 'https://web.push.apple.com/abc') {
  const ua = crypto.createECDH('prime256v1');
  ua.generateKeys();
  const auth = crypto.randomBytes(16);
  return {
    sub: { endpoint, keys: { p256dh: ua.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } },
    ua,
    auth,
  };
}

// Ontsleutelen zoals de browser (RFC 8291), om de versleuteling te toetsen.
function decryptAsBrowser(body, ua, auth) {
  const salt = body.subarray(0, 16);
  const idlen = body[20];
  const asPublic = body.subarray(21, 21 + idlen);
  const data = body.subarray(21 + idlen);
  const shared = ua.computeSecret(asPublic);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPublic]), 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const decipher = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
  decipher.setAuthTag(data.subarray(data.length - 16));
  const plain = Buffer.concat([decipher.update(data.subarray(0, data.length - 16)), decipher.final()]);
  assert.equal(plain[plain.length - 1], 2, 'laatste record eindigt op 0x02');
  return plain.subarray(0, plain.length - 1).toString('utf8');
}

test('webpush: versleuteling is door de browser te ontsleutelen', () => {
  const { sub, ua, auth } = fakeBrowserSubscription();
  const body = encrypt('{"title":"Hallo 🏃"}', sub.keys);
  assert.equal(body.readUInt32BE(16), 4096);
  assert.equal(decryptAsBrowser(body, ua, auth), '{"title":"Hallo 🏃"}');
});

test('webpush: VAPID-handtekening klopt en aud is de origin van het endpoint', () => {
  const keys = generateVapidKeys();
  const header = vapidHeader('https://web.push.apple.com/abc/def', keys, 'https://hardlopen.example.com', Date.UTC(2026, 11, 7));
  const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(header);
  assert.equal(k, keys.publicKey);
  const [h, c, sig] = jwt.split('.');
  const claims = JSON.parse(Buffer.from(c, 'base64url'));
  assert.equal(claims.aud, 'https://web.push.apple.com');
  assert.equal(claims.sub, 'https://hardlopen.example.com');
  const pub = Buffer.from(keys.publicKey, 'base64url');
  const key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') }, format: 'jwk' });
  assert.ok(crypto.verify('sha256', Buffer.from(`${h}.${c}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
});

test('webpush: alleen https-endpoints buiten het eigen netwerk', () => {
  const { sub } = fakeBrowserSubscription();
  assert.ok(validSubscription(sub));
  assert.ok(validSubscription({ ...sub, endpoint: 'https://fcm.googleapis.com/fcm/send/x' }));
  assert.ok(validSubscription({ ...sub, endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/x' }));
  for (const endpoint of ['http://web.push.apple.com/x', 'https://web.push.apple.com:8443/x', 'https://push.apple.com.evil.example/x', 'https://evil.example/x', 'https://0.0.0.0/x', 'https://169.254.169.254/x', 'https://localhost/x', 'https://192.168.2.1/x', 'https://10.0.0.1/x', 'https://intern/x', 'https://[::1]/x']) {
    assert.equal(validSubscription({ ...sub, endpoint }), null, endpoint);
  }
  assert.equal(validSubscription({ ...sub, keys: { p256dh: 'abc', auth: sub.keys.auth } }), null);
});

test('zonedTime: lokale tijd en terugrekenen over de zomertijdgrens', () => {
  const winter = zonedToUtc('2026-12-07', '19:00', TZ);
  assert.equal(new Date(winter).toISOString(), '2026-12-07T18:00:00.000Z');
  const summer = zonedToUtc('2026-07-01', '08:00', TZ);
  assert.equal(new Date(summer).toISOString(), '2026-07-01T06:00:00.000Z');
  assert.deepEqual(localParts(winter, TZ), { day: '2026-12-07', time: '19:00', weekday: 1 });
});

const training = (id, dates, extra = {}) => ({ id, updatedAt: 1, name: `Training ${id}`, items: [{ type: 'step', kind: 'run', duration: 1800 }], plannedDates: dates, ...extra });

test('meldingen: herinnering op een trainingsdag, één keer', () => {
  const snapshot = { trainings: [training('t1', ['2026-12-08'], { plannedTimes: { '2026-12-08': '19:00' } })], history: [] };
  const at = zonedToUtc('2026-12-08', '08:01', TZ);
  const early = dueMessages({ snapshot, prefs: DEFAULT_PREFS, sent: {}, now: zonedToUtc('2026-12-08', '07:59', TZ), timeZone: TZ });
  assert.equal(early.messages.length, 0);
  const due = dueMessages({ snapshot, prefs: DEFAULT_PREFS, sent: {}, now: at, timeZone: TZ });
  assert.equal(due.messages.length, 1);
  assert.match(due.messages[0].body, /Training t1 om 19:00 \(30 min\)/);
  const sent = Object.fromEntries(due.mark);
  assert.equal(dueMessages({ snapshot, prefs: DEFAULT_PREFS, sent, now: at + 60000, timeZone: TZ }).messages.length, 0);
});

test('meldingen: geen herinnering als de training al gelopen is', () => {
  const day = '2026-12-08';
  const snapshot = { trainings: [training('t1', [day])], history: [{ id: 'h1', trainingId: 't1', startedAt: zonedToUtc(day, '07:00', TZ), elapsed: 1800 }] };
  const due = dueMessages({ snapshot, prefs: DEFAULT_PREFS, sent: {}, now: zonedToUtc(day, '08:30', TZ), timeZone: TZ });
  assert.equal(due.messages.length, 0);
});

test('meldingen: zondagavond de vraag voor de komende week', () => {
  const sunday = '2026-12-13';
  const snapshot = { trainings: [training('t1', ['2026-12-15'])], history: [] };
  assert.equal(dueMessages({ snapshot, prefs: DEFAULT_PREFS, sent: { [`day:${sunday}`]: true }, now: zonedToUtc(sunday, '18:59', TZ), timeZone: TZ }).messages.length, 0);
  const due = dueMessages({ snapshot, prefs: DEFAULT_PREFS, sent: { [`day:${sunday}`]: true }, now: zonedToUtc(sunday, '19:00', TZ), timeZone: TZ });
  assert.equal(due.messages.length, 1);
  assert.equal(due.messages[0].url, '#/week');
  assert.match(due.messages[0].body, /al 1 training gepland/);
  const off = dueMessages({ snapshot, prefs: { ...DEFAULT_PREFS, weekly: false }, sent: { [`day:${sunday}`]: true }, now: zonedToUtc(sunday, '19:00', TZ), timeZone: TZ });
  assert.equal(off.messages.length, 0);
  assert.ok(off.mark.some(([k]) => k === `week:${sunday}`), 'wel gemarkeerd, zodat aanzetten om 19:30 niet alsnog stuurt');
});

test('meldingen: waarschuwing bij te snel oplopende belasting, hooguit eens per week', () => {
  const today = '2026-12-08';
  const history = [];
  // Vier weken rustig (2× 20 min), deze week ineens 5× 60 min.
  for (let d = 28; d >= 8; d -= 3) history.push({ id: `r${d}`, trainingId: null, startedAt: zonedToUtc(addDays(today, -d), '19:00', TZ), elapsed: 1200, rpe: 4 });
  for (let d = 5; d >= 1; d--) history.push({ id: `n${d}`, trainingId: null, startedAt: zonedToUtc(addDays(today, -d), '19:00', TZ), elapsed: 3600, rpe: 7 });
  const snapshot = { trainings: [], history };
  const at = zonedToUtc(today, '08:00', TZ);
  const due = dueMessages({ snapshot, prefs: DEFAULT_PREFS, sent: {}, now: at, timeZone: TZ });
  const warn = due.messages.find((m) => m.tag === 'warn-load');
  assert.ok(warn, 'waarschuwing verwacht');
  assert.equal(warn.url, '#/coach');
  const sent = Object.fromEntries(due.mark);
  const tomorrow = dueMessages({ snapshot, prefs: DEFAULT_PREFS, sent, now: at + 86400000, timeZone: TZ });
  assert.equal(tomorrow.messages.filter((m) => m.tag === 'warn-load').length, 0);
  const off = dueMessages({ snapshot, prefs: { ...DEFAULT_PREFS, load: false }, sent: {}, now: at, timeZone: TZ });
  assert.equal(off.messages.filter((m) => m.tag === 'warn-load').length, 0);
});

function addDays(iso, n) {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}

test('meldingen: voorkeuren worden gevalideerd', () => {
  assert.deepEqual(cleanPrefs({ trainingDay: 'ja', dayTime: '25:00', weeklyTime: '20:30', load: false }), { ...DEFAULT_PREFS, weeklyTime: '20:30', load: false });
});

test('meldingen: tick verstuurt naar alle toestellen en ruimt verlopen abonnementen op', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hardlopen-push-'));
  const store = createStore(dataDir);
  const day = '2026-12-08';
  await store.sync({ trainings: [training('t1abcd', [day])] });
  const a = fakeBrowserSubscription('https://web.push.apple.com/a');
  const b = fakeBrowserSubscription('https://fcm.googleapis.com/fcm/send/b');
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith('/b')) return { ok: false, status: 410 };
    return { ok: true, status: 201 };
  };
  const notifier = createNotifier({ store, secret: SECRET, timeZone: TZ, fetchImpl, now: () => zonedToUtc(day, '08:05', TZ), warn: () => {} });
  await notifier.update((data) => {
    data.subs = [{ ...a.sub, subject: 'https://x.example' }, { ...b.sub, subject: 'https://x.example' }];
  });
  const result = await notifier.tick();
  assert.equal(result.sent, 1);
  assert.equal(calls.length, 2);
  const payload = JSON.parse(decryptAsBrowser(Buffer.from(calls[0].init.body), a.ua, a.auth));
  assert.equal(payload.title, 'Vandaag hardlopen 🏃');
  assert.equal(calls[0].init.headers['Content-Encoding'], 'aes128gcm');
  assert.equal((await notifier.config()).devices, 1);
  assert.equal((await notifier.tick()).sent, 0, 'niet twee keer');
  // Opslag is versleuteld: geen endpoint in platte tekst.
  assert.ok(!fs.readFileSync(path.join(dataDir, 'integrations.json'), 'utf8').includes('web.push.apple.com'));
});

test('meldingen-API: alleen ingelogd, en abonnement wordt gecontroleerd', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hardlopen-pushapi-'));
  const app = createApp({ dataDir, accessCode: 'geheim', secret: SECRET, graphEnv: {} });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(`${base}/api/push/config`)).status, 401);
    const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: 'geheim' }) });
    const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
    const cfg = await (await fetch(`${base}/api/push/config`, { headers: { cookie } })).json();
    assert.equal(Buffer.from(cfg.publicKey, 'base64url').length, 65);
    assert.equal(cfg.devices, 0);
    const post = (p, body) => fetch(`${base}${p}`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal((await post('/api/push/subscribe', { subscription: { endpoint: 'https://192.168.2.1/x', keys: {} } })).status, 400);
    const ok = await post('/api/push/subscribe', { subscription: fakeBrowserSubscription().sub });
    assert.deepEqual(await ok.json(), { ok: true, devices: 1 });
    const prefs = await (await post('/api/push/prefs', { prefs: { weeklyTime: '20:00' } })).json();
    assert.equal(prefs.prefs.weeklyTime, '20:00');
    // Formulier van elders (geen JSON) wordt geweigerd.
    const form = await fetch(`${base}/api/push/test`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'a=1' });
    assert.equal(form.status, 415);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
