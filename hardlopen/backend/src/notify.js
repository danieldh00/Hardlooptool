const Workout = require('../../frontend/js/workout');
const Stats = require('../../frontend/js/stats');
const Coach = require('../../frontend/js/coach');
const { encrypt, decrypt } = require('./strava');
const { generateVapidKeys, sendPush, validSubscription } = require('./webpush');
const { localParts, isTime } = require('./zonedTime');

// Pushmeldingen (Web Push): herinnering op trainingsdagen, de vraag op
// zondagavond welke dagen er deze week gelopen wordt, en een waarschuwing
// als de belasting te snel oploopt. De server plant alles zelf in (elke
// minuut een controle), dus de telefoon hoeft de app niet open te hebben.
//
// Alles staat versleuteld in één meta-sleutel `push`: VAPID-sleutels (bij
// de eerste keer aangemaakt), abonnementen per toestel, voorkeuren en wat
// er al verstuurd is. Niet in de snapshot of de admin-API.

const DEFAULT_PREFS = { trainingDay: true, dayTime: '08:00', weekly: true, weeklyTime: '19:00', load: true };
const MAX_SUBS = 10;
// Na dit tijdstip geen herinnering voor vandaag meer (server lag eruit).
const LATEST = '21:00';
// Dezelfde soort waarschuwing hooguit eens per week.
const WARN_EVERY_DAYS = 7;
const WARN_CODES = new Set(['load', 'planned']);

function cleanPrefs(input, base = DEFAULT_PREFS) {
  const out = { ...base };
  if (!input || typeof input !== 'object') return out;
  for (const key of ['trainingDay', 'weekly', 'load']) if (typeof input[key] === 'boolean') out[key] = input[key];
  for (const key of ['dayTime', 'weeklyTime']) if (isTime(input[key])) out[key] = input[key];
  return out;
}

// Geplande, nog niet gelopen trainingen op `day`.
function plannedOn(snapshot, day, timeZone) {
  const done = new Set(snapshot.history.filter((h) => !h.deleted).map((h) => `${h.trainingId}|${Stats.dayOf(h.startedAt, timeZone)}`));
  return snapshot.trainings
    .filter((t) => !t.deleted && (t.plannedDates || []).includes(day) && !done.has(`${t.id}|${day}`))
    .map((t) => ({ name: t.name, time: t.plannedTimes?.[day] || null, duration: Workout.totalDuration(t) }))
    .sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')));
}

function countPlanned(snapshot, from, to) {
  return snapshot.trainings.filter((t) => !t.deleted).reduce((n, t) => n + (t.plannedDates || []).filter((d) => d >= from && d <= to).length, 0);
}

// Inhoud van de meldingen; los te testen.
function dueMessages({ snapshot, prefs, sent, now, timeZone }) {
  const { day, time, weekday } = localParts(now, timeZone);
  const out = [];
  const mark = [];
  if (time > LATEST) return { messages: out, mark };

  if (time >= prefs.dayTime && !sent[`day:${day}`]) {
    mark.push(`day:${day}`);
    if (prefs.trainingDay) {
      const list = plannedOn(snapshot, day, timeZone);
      if (list.length) {
        const body = list.map((t) => `${t.name}${t.time ? ` om ${t.time}` : ''} (${Math.round(t.duration / 60)} min)`).join(', ');
        out.push({ title: 'Vandaag hardlopen 🏃', body, url: '#/plan', tag: `day-${day}` });
      }
    }
    if (prefs.load) {
      const warnings = Coach.warnings({ history: snapshot.history, trainings: snapshot.trainings, today: day, timeZone });
      for (const w of warnings.filter((x) => WARN_CODES.has(x.code))) {
        const last = sent[`warn:${w.code}`];
        if (last && last > Stats.addDays(day, -WARN_EVERY_DAYS)) continue;
        mark.push(`warn:${w.code}`);
        out.push({ title: w.level === 'hoog' ? 'Let op je belasting ⚠️' : 'Rustig opbouwen', body: w.text, url: '#/coach', tag: `warn-${w.code}` });
      }
    }
  }

  // Zondagavond: welke dagen lopen we de komende week (ma t/m zo)?
  if (weekday === 0 && time >= prefs.weeklyTime && !sent[`week:${day}`]) {
    mark.push(`week:${day}`);
    if (prefs.weekly) {
      const n = countPlanned(snapshot, Stats.addDays(day, 1), Stats.addDays(day, 7));
      out.push({
        title: 'Welke dagen rennen jullie deze week?',
        body: n ? `Er ${n === 1 ? 'staat al 1 training' : `staan al ${n} trainingen`} gepland. Tik om de dagen te kiezen of aan te passen.` : 'Tik om jullie trainingsdagen te kiezen; ze komen ook in de gezamenlijke agenda.',
        url: '#/week',
        tag: `week-${day}`,
      });
    }
  }
  return { messages: out, mark: mark.map((k) => (k.startsWith('warn:') ? [k, day] : [k, true])) };
}

function createNotifier({ store, secret, timeZone, publicUrl = '', fetchImpl = globalThis.fetch, now = () => Date.now(), warn = console.warn }) {
  // Eén bewerking tegelijk op de meta-sleutel.
  let queue = Promise.resolve();
  function serial(fn) {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  }

  async function load() {
    const data = decrypt(secret, await store.getMeta('push')) || {};
    if (!data.vapid?.publicKey) {
      data.vapid = generateVapidKeys();
      data.subs = [];
      await store.setMeta('push', encrypt(secret, data));
    }
    return { vapid: data.vapid, subs: data.subs || [], prefs: cleanPrefs(data.prefs), sent: data.sent || {} };
  }

  const save = (data) => store.setMeta('push', encrypt(secret, data));

  function update(fn) {
    return serial(async () => {
      const data = await load();
      const result = await fn(data);
      await save(data);
      return result;
    });
  }

  async function config() {
    const data = await serial(load);
    return { publicKey: data.vapid.publicKey, prefs: data.prefs, devices: data.subs.length };
  }

  // Verstuurt naar alle toestellen; ruimt verlopen abonnementen op.
  async function broadcast(data, message) {
    let sent = 0;
    const gone = new Set();
    for (const sub of data.subs) {
      try {
        const r = await sendPush(sub, message, { vapidKeys: data.vapid, subject: sub.subject, fetchImpl });
        if (r.ok) sent++;
        else if (r.gone) gone.add(sub.endpoint);
        else warn(`Pushmelding geweigerd (${r.status}) door ${new URL(sub.endpoint).host}`);
      } catch (err) {
        warn(`Pushmelding versturen mislukt: ${err.message}`);
      }
    }
    if (gone.size) data.subs = data.subs.filter((s) => !gone.has(s.endpoint));
    return { sent, removed: gone.size };
  }

  // Elke minuut vanuit server.js. Markeert vóór het versturen, zodat een
  // fout bij de pushdienst niet elke minuut een nieuwe poging geeft.
  async function tick() {
    return update(async (data) => {
      if (!data.subs.length) return { sent: 0 };
      const snapshot = await store.snapshot();
      const at = now();
      const { messages, mark } = dueMessages({ snapshot, prefs: data.prefs, sent: data.sent, now: at, timeZone });
      for (const [key, value] of mark) data.sent[key] = value;
      // Oude markeringen opruimen (ouder dan 60 dagen).
      const cutoff = Stats.addDays(localParts(at, timeZone).day, -60);
      for (const key of Object.keys(data.sent)) {
        const day = key.startsWith('warn:') ? data.sent[key] : key.slice(key.indexOf(':') + 1);
        if (typeof day === 'string' && day < cutoff) delete data.sent[key];
      }
      let total = 0;
      for (const message of messages) total += (await broadcast(data, message)).sent;
      return { sent: total, messages: messages.length };
    });
  }

  function subjectFor(req) {
    if (publicUrl) return publicUrl.replace(/\/+$/, '');
    const proto = req.headers['x-forwarded-proto'] === 'https' || req.secure ? 'https' : 'http';
    return proto === 'https' ? `https://${req.headers.host}` : 'mailto:hardlopen@localhost.invalid';
  }

  function mount(app, { auth, limiter, wrap, requireJson }) {
    app.get('/api/push/config', auth, limiter, wrap(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.json(await config());
    }));

    app.post('/api/push/subscribe', auth, limiter, requireJson, wrap(async (req, res) => {
      const sub = validSubscription(req.body?.subscription);
      if (!sub) return res.status(400).json({ error: 'invalid_request', message: 'Ongeldig pushabonnement' });
      const devices = await update((data) => {
        data.subs = [...data.subs.filter((s) => s.endpoint !== sub.endpoint), { ...sub, subject: subjectFor(req), createdAt: now() }].slice(-MAX_SUBS);
        return data.subs.length;
      });
      res.json({ ok: true, devices });
    }));

    app.post('/api/push/unsubscribe', auth, limiter, requireJson, wrap(async (req, res) => {
      const endpoint = String(req.body?.endpoint || '');
      const devices = await update((data) => {
        data.subs = data.subs.filter((s) => s.endpoint !== endpoint);
        return data.subs.length;
      });
      res.json({ ok: true, devices });
    }));

    app.post('/api/push/prefs', auth, limiter, requireJson, wrap(async (req, res) => {
      const prefs = await update((data) => {
        data.prefs = cleanPrefs(req.body?.prefs, data.prefs);
        return data.prefs;
      });
      res.json({ ok: true, prefs });
    }));

    app.post('/api/push/test', auth, limiter, requireJson, wrap(async (req, res) => {
      const result = await update((data) => broadcast(data, { title: 'Hardlopen', body: 'Testmelding: meldingen werken op dit toestel 👍', url: '#/settings', tag: 'test' }));
      res.json(result);
    }));
  }

  return { mount, tick, config, update };
}

module.exports = { createNotifier, dueMessages, cleanPrefs, plannedOn, DEFAULT_PREFS };
