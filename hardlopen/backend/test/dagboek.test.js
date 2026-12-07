// Release 0.3: loopdagboek (RPE/pijn/notitie), weekoverzicht, Excel-export,
// agenda-feed en weer-hulpfuncties.
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('zlib');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Stats = require('../../frontend/js/stats');
const Weather = require('../../frontend/js/weather');
const Workout = require('../../frontend/js/workout');
const { cleanHistory } = require('../src/store');
const { writeXlsx, colName, wallClockMs } = require('../src/xlsx');
const { buildExportSheets, buildExport } = require('../src/exportXlsx');
const { buildCalendar, calendarToken, tokenMatches, fold, escapeText } = require('../src/ics');
const { createApp } = require('../src/server');

const run = (over = {}) => ({ id: 'run123456', updatedAt: Date.now(), name: 'Loopje', startedAt: Date.UTC(2026, 11, 7, 7, 0), elapsed: 1800, planned: 1800, completed: true, ...over });

// Leest een zip (alleen wat xlsx.js schrijft: deflate, geen data descriptors).
function unzip(buf) {
  const files = {};
  let off = 0;
  while (buf.readUInt32LE(off) === 0x04034b50) {
    const size = buf.readUInt32LE(off + 18);
    const nameLen = buf.readUInt16LE(off + 26);
    const extra = buf.readUInt16LE(off + 28);
    const name = buf.slice(off + 30, off + 30 + nameLen).toString('utf8');
    const start = off + 30 + nameLen + extra;
    const data = zlib.inflateRawSync(buf.slice(start, start + size));
    assert.equal(zlib.crc32(data), buf.readUInt32LE(off + 14), `crc van ${name}`);
    files[name] = data.toString('utf8');
    off = start + size;
  }
  assert.equal(buf.readUInt32LE(off), 0x02014b50, 'central directory volgt');
  return files;
}

test('dagboek: RPE, pijn en notitie worden gevalideerd en opgeschoond', () => {
  const h = cleanHistory(run({ rpe: 7, painArea: 'knie', painLevel: 4, note: '  zware benen\u0000 ' }));
  assert.equal(h.rpe, 7);
  assert.equal(h.painArea, 'knie');
  assert.equal(h.painLevel, 4);
  assert.equal(h.note, 'zware benen');
  const empty = cleanHistory(run());
  assert.deepEqual([empty.rpe, empty.note, empty.painArea, empty.painLevel], [null, null, null, null]);
  // Pijnscore zonder plek vervalt; plek zonder score wordt 1.
  assert.equal(cleanHistory(run({ painLevel: 5 })).painLevel, null);
  assert.equal(cleanHistory(run({ painArea: 'kuit' })).painLevel, 1);
  assert.throws(() => cleanHistory(run({ rpe: 11 })), /RPE/);
  assert.throws(() => cleanHistory(run({ rpe: 2.5 })), /RPE/);
  assert.throws(() => cleanHistory(run({ painArea: 'oor' })), /pijnplek/);
  assert.equal(cleanHistory(run({ note: 'x'.repeat(900) })).note.length, Stats.NOTE_LENGTH);
});

test('weekoverzicht: gepland vs. gedaan, looptijd, RPE en reeks', () => {
  const today = '2026-12-09'; // woensdag, week 50
  const at = (iso, h = 8) => new Date(`${iso}T${String(h).padStart(2, '0')}:00:00`).getTime();
  const history = [
    { id: 'a', trainingId: 't1', startedAt: at('2026-12-07'), elapsed: 1200, rpe: 4 },
    { id: 'b', trainingId: 'x', startedAt: at('2026-12-08'), elapsed: 600, rpe: 7, painArea: 'knie' },
    { id: 'c', trainingId: 't1', startedAt: at('2026-12-01'), elapsed: 900 },
    { id: 'd', trainingId: 't1', startedAt: at('2026-11-24'), elapsed: 900, deleted: true },
    { id: 'e', trainingId: 't1', startedAt: at('2026-11-17'), elapsed: 900 },
  ];
  const trainings = [{ id: 't1', plannedDates: ['2026-12-07', '2026-12-10', '2026-12-02'] }];
  const weeks = Stats.weekSummaries({ history, trainings, weeks: 4, today });
  assert.equal(weeks[0].start, '2026-12-07');
  assert.equal(weeks[0].week, 50);
  assert.deepEqual(
    { planned: weeks[0].planned, done: weeks[0].plannedDone, runs: weeks[0].runs, seconds: weeks[0].seconds, rpe: weeks[0].avgRpe, pain: weeks[0].pain },
    { planned: 2, done: 1, runs: 2, seconds: 1800, rpe: 5.5, pain: 1 }
  );
  assert.equal(weeks[1].plannedDone, 0); // 2 dec gepland, 1 dec gelopen: telt niet
  assert.equal(weeks[2].runs, 0); // verwijderd loopje telt niet
  assert.equal(Stats.weekStreak({ history, today }), 2);
  assert.equal(Stats.isoWeek('2026-01-01'), 1);
  assert.equal(Stats.isoWeek('2027-01-01'), 53);
  assert.equal(Stats.dayOf(Date.UTC(2026, 11, 7, 23, 30), 'Europe/Amsterdam'), '2026-12-08');
});

test('xlsx: geldig zipbestand met bladen, kopregel, datums en escaping', () => {
  assert.deepEqual([colName(0), colName(25), colName(26), colName(701)], ['A', 'Z', 'AA', 'ZZ']);
  const buf = writeXlsx([
    { name: 'Blad: één/twee', columns: [{ header: 'Tekst' }, { header: 'Duur', type: 'duration' }, { header: 'Dag', type: 'date' }, { header: 'Ok', type: 'bool' }], rows: [['<a & "b">', 90, Date.UTC(2026, 0, 1), true], [null, null, null, false]] },
    { name: 'Tweede', columns: [{ header: 'X', type: 'integer' }], rows: [] },
  ]);
  const files = unzip(buf);
  for (const f of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']) assert.ok(files[f], f);
  assert.match(files['xl/workbook.xml'], /name="Blad  één twee"/);
  const sheet = files['xl/worksheets/sheet1.xml'];
  assert.match(sheet, /&lt;a &amp; &quot;b&quot;&gt;/);
  assert.match(sheet, /<c r="C2" s="2"><v>46023<\/v><\/c>/); // 1-1-2026
  assert.match(sheet, /<c r="B2" s="4"><v>0\.0010416/); // 90 s als fractie van een dag
  assert.ok(!sheet.includes('r="A3"'), 'lege cel wordt overgeslagen');
  assert.equal(wallClockMs(Date.UTC(2026, 6, 1, 10, 0), 'Europe/Amsterdam'), Date.UTC(2026, 6, 1, 12, 0));
});

test('export: geschiedenis, planning met status en weken', () => {
  const snapshot = {
    trainings: [{ id: 't1', name: 'Intervallen', updatedAt: 1, items: [{ type: 'step', kind: 'run', duration: 600 }], plannedDates: ['2026-12-07', '2026-12-08', '2026-12-20'] }],
    history: [run({ trainingId: 't1', rpe: 6, painArea: 'kuit', painLevel: 2, note: 'Wind' }), run({ id: 'weg123456', deleted: true })],
  };
  const [hist, plan, weeks] = buildExportSheets(snapshot, { today: '2026-12-10' });
  assert.equal(hist.rows.length, 1);
  assert.deepEqual(hist.rows[0].slice(5, 10), [6, 'Pittig', 'Kuit', 2, 'Wind']);
  assert.deepEqual(plan.rows.map((r) => r[4]), ['Gedaan', 'Niet gedaan', 'Gepland']);
  assert.ok(weeks.rows.length >= 1);
  assert.ok(buildExport(snapshot).length > 1000);
});

test('agenda: hele-dag-afspraken, escaping, vouwen en token', () => {
  const snapshot = {
    trainings: [{ id: 't1', name: 'Tempo, rustig; kort', updatedAt: Date.UTC(2026, 11, 1), notes: 'Regel 1\nRegel 2 '.repeat(10), items: [{ type: 'step', kind: 'run', duration: 1200 }], plannedDates: ['2026-12-07', '2026-12-31'] }],
    history: [run({ trainingId: 't1' })],
  };
  const ics = buildCalendar(snapshot);
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101/);
  assert.match(ics, /SUMMARY:✅ Tempo\\, rustig\\; kort/); // 7 dec gelopen
  assert.match(ics, /SUMMARY:🏃 Tempo/);
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, `te lange regel: ${line}`);
  assert.equal(escapeText('a;b,c\\d\r\ne\rf'), 'a\\;b\\,c\\\\d\\ne\\nf');
  assert.equal(fold('é'.repeat(50)).split('\r\n ').join(''), 'é'.repeat(50));
  const token = calendarToken('geheim');
  assert.equal(token.length, 32);
  assert.ok(tokenMatches('geheim', token));
  assert.ok(!tokenMatches('ander', token));
  assert.ok(!tokenMatches('geheim', token.slice(1)));
});

test('weer: verwachting omzetten, omschrijving en kledingadvies', () => {
  const days = Weather.parseForecast({ daily: { time: ['2026-12-07'], weather_code: [61], temperature_2m_max: [4.4], temperature_2m_min: [-0.6], precipitation_probability_max: [80], wind_speed_10m_max: [34.2] } });
  assert.deepEqual(days['2026-12-07'], { code: 61, tMax: 4, tMin: -1, rain: 80, wind: 34 });
  assert.equal(Weather.describe(61).text, 'Regen');
  const tip = Weather.clothing(days['2026-12-07']);
  assert.match(tip, /handschoenen/);
  assert.match(tip, /regenjasje/);
  assert.match(tip, /wind/);
  assert.match(tip, /gladheid/);
  assert.match(Weather.forecastUrl({ lat: 52.09, lon: 5.12 }), /latitude=52\.09&longitude=5\.12/);
});

test('loopscholing en kracht: stapsoort drill en geldige voorbeelden', () => {
  assert.ok(Workout.KINDS.drill);
  for (const id of ['loopscholing-abc', 'kracht-lopers', 'mobiliteit-na']) {
    const p = Workout.findPreset(id);
    assert.ok(p, id);
    assert.doesNotThrow(() => Workout.sanitizeTraining(p));
    assert.ok(Workout.flatten(p).some((s) => s.kind === 'drill'));
  }
  assert.equal(Workout.outline({ items: [{ type: 'step', duration: 600 }, { type: 'repeat', times: 4, steps: [{ distance: 400, duration: 90 }, { duration: 60 }] }] }), '10:00 · 4 × (400 m + 1:00)');
});

// --- routes -----------------------------------------------------------------

function start() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hardlopen-test-'));
  const app = createApp({ dataDir, accessCode: 'geheim', secret: 's'.repeat(64), log: () => {}, warn: () => {} });
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve({ base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) }));
  });
}

test('routes: export en agenda-info alleen ingelogd, feed alleen met juist token', async () => {
  const srv = await start();
  try {
    assert.equal((await fetch(`${srv.base}/api/export.xlsx`)).status, 401);
    assert.equal((await fetch(`${srv.base}/api/calendar/info`)).status, 401);
    assert.equal((await fetch(`${srv.base}/api/calendar/${'x'.repeat(32)}.ics`)).status, 404);

    const login = await fetch(`${srv.base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: 'geheim' }) });
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const body = {
      trainings: [{ id: 'train1234', updatedAt: Date.now(), name: 'Rustig', items: [{ type: 'step', kind: 'run', duration: 900 }], plannedDates: ['2026-12-24'] }],
      history: [run({ rpe: 5 })],
    };
    const sync = await fetch(`${srv.base}/api/sync`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal(sync.status, 200);
    assert.equal((await sync.json()).history[0].rpe, 5);

    const xlsx = await fetch(`${srv.base}/api/export.xlsx`, { headers: { Cookie: cookie } });
    assert.equal(xlsx.status, 200);
    assert.match(xlsx.headers.get('content-type'), /spreadsheetml/);
    assert.match(xlsx.headers.get('content-disposition'), /hardlopen-\d{4}-\d{2}-\d{2}\.xlsx/);
    const files = unzip(Buffer.from(await xlsx.arrayBuffer()));
    assert.match(files['xl/worksheets/sheet1.xml'], /Loopje/);

    const info = await (await fetch(`${srv.base}/api/calendar/info`, { headers: { Cookie: cookie } })).json();
    assert.match(info.path, /^api\/calendar\/[A-Za-z0-9_-]{32}\.ics$/);
    const feed = await fetch(`${srv.base}/${info.path}`); // zonder cookie
    assert.equal(feed.status, 200);
    assert.match(feed.headers.get('content-type'), /text\/calendar/);
    assert.match(await feed.text(), /DTSTART;VALUE=DATE:20261224/);
  } finally {
    await srv.close();
  }
});
