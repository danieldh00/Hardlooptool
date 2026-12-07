// Progressie (0.6): records, tempo bij gelijke hartslag, voorspelde 5 km,
// opslag van afstand/hartslag en de Excel-bladen.
const test = require('node:test');
const assert = require('node:assert/strict');
const Progress = require('../../frontend/js/progress');
const Stats = require('../../frontend/js/stats');
const Zones = require('../../frontend/js/zones');
const Workout = require('../../frontend/js/workout');
const { cleanHistory } = require('../src/store');
const { buildExportSheets } = require('../src/exportXlsx');

const NOW = Date.UTC(2026, 11, 7, 12, 0);
const DAY = 86400000;
let n = 0;
const run = (over = {}) => ({ id: `run${String(++n).padStart(6, '0')}`, updatedAt: 1, name: 'Loopje', startedAt: NOW - 3 * DAY, elapsed: 1800, planned: 1800, completed: true, trainingId: null, ...over });

test('progressie: metrics negeert loopjes zonder (zinnige) afstand', () => {
  assert.equal(Progress.metrics(run()), null);
  assert.equal(Progress.metrics(run({ distance: 500 })), null, 'korter dan 1 km');
  assert.equal(Progress.metrics(run({ distance: 50000, elapsed: 1800 })), null, 'tikfout: 1:00 /km');
  const m = Progress.metrics(run({ distance: 5000, elapsed: 1500, avgHr: 150 }));
  assert.equal(m.pace, 300);
  assert.equal(m.avgHr, 150);
  // Strava: beweegtijd telt, niet de totale tijd.
  const s = Progress.metrics(run({ distance: 5000, elapsed: 1700, activity: { movingTime: 1500 } }));
  assert.equal(s.pace, 300);
});

test('progressie: records per afstand, exact of ondergrens', () => {
  const runs = [
    run({ distance: 5000, elapsed: 1500, startedAt: NOW - 60 * DAY }), // 5:00 /km, precies 5 km
    run({ distance: 10050, elapsed: 3200, startedAt: NOW - 3 * DAY }), // 5:18 /km
    run({ distance: 1000, elapsed: 270, startedAt: NOW - 20 * DAY }), // 4:30 /km
    run({ distance: 4950, elapsed: 1600, startedAt: NOW - 1 * DAY }), // 5:23, trager dan de eerste
  ];
  const recs = Progress.records(runs, { now: NOW });
  const by = Object.fromEntries(recs.map((r) => [r.label, r]));
  assert.equal(by['1 km'].time, 270);
  assert.equal(by['1 km'].exact, true);
  assert.equal(by['5 km'].time, 1500);
  assert.equal(by['5 km'].exact, true);
  assert.equal(by['5 km'].recent, false);
  assert.equal(by['10 km'].exact, true, '10,05 km valt binnen 2%');
  assert.equal(by['10 km'].recent, true);
  assert.equal(by['3 km'].exact, false, '3 km komt uit een langere loop');
  assert.equal(by['3 km'].time, 900);
  assert.equal(by['Halve marathon'], undefined);
});

test('progressie: referentiehartslag en tempo bij gelijke hartslag', () => {
  assert.equal(Progress.referenceHr({}), 145);
  assert.equal(Progress.referenceHr({ maxHr: 190, restHr: 50 }), 148);
  const m = Progress.metrics(run({ distance: 5000, elapsed: 1800, avgHr: 160 }));
  // Hartslag hoger dan referentie -> omgerekend tempo trager dan gelopen.
  const at145 = Progress.paceAtHr(m, 145, 60);
  assert.ok(at145 > m.pace);
  assert.equal(Math.round(Progress.paceAtHr(m, 160, 60)), 360);
});

test('progressie: trend per maand, sneller bij dezelfde hartslag', () => {
  const month = (i) => NOW - i * 31 * DAY;
  const runs = [
    run({ distance: 5000, elapsed: 1950, avgHr: 150, startedAt: month(4) }),
    run({ distance: 5000, elapsed: 1900, avgHr: 150, startedAt: month(2) }),
    run({ distance: 5000, elapsed: 1800, avgHr: 150, startedAt: month(0) - DAY }),
    run({ distance: 5000, elapsed: 1500, avgHr: 150, startedAt: month(0) - DAY, trainingId: 'int' }), // intervallen
  ];
  const isSteady = Progress.steadyFilter([{ id: 'int', items: [{ type: 'repeat', times: 6, steps: [{ kind: 'fast', duration: 90 }, { kind: 'walk', duration: 90 }] }] }]);
  const t = Progress.efficiencyTrend(runs, { now: NOW, months: 6, timeZone: 'Europe/Amsterdam', isSteady });
  assert.equal(t.series.length, 6);
  assert.equal(t.series.filter((s) => s.pace !== null).length, 3);
  assert.equal(t.points.length, 3, 'intervaltraining telt niet mee');
  assert.ok(t.change < 0, 'sneller geworden');
});

test('progressie: gelijkmatig of interval', () => {
  assert.equal(Progress.isSteadyTraining({ items: [{ type: 'step', kind: 'warmup', duration: 300 }, { type: 'step', kind: 'run', duration: 1800 }] }), true);
  assert.equal(Progress.isSteadyTraining({ items: [{ type: 'step', kind: 'fast', duration: 300 }] }), false);
  const filter = Progress.steadyFilter([], Workout.findPreset);
  // Souplesse-intervallen zijn geen gelijkmatige loop.
  assert.equal(filter({ trainingId: 'preset-sp5k2-w1-t1' }), false);
  assert.equal(filter({ trainingId: null }), true);
});

test('progressie: voorspelde 5 km uit beste recente prestatie of profiel', () => {
  const runs = [run({ distance: 5000, elapsed: 1500, startedAt: NOW - 10 * DAY }), run({ distance: 5000, elapsed: 1300, startedAt: NOW - 200 * DAY })];
  const p = Progress.prediction(runs, { now: NOW });
  assert.equal(p.source, 'run');
  assert.equal(p.vdot, Zones.vdotFromRace(5000, 1500), 'oude snelle loop telt niet');
  assert.ok(Math.abs(p.time - 1500) <= 3);
  const withRace = Progress.prediction(runs, { now: NOW, profile: { raceDistance: 10000, raceTime: 2900, raceDate: '2026-11-01' } });
  assert.equal(withRace.source, 'profile');
  assert.ok(withRace.time < 1500);
  const oldRace = Progress.prediction(runs, { now: NOW, profile: { raceDistance: 10000, raceTime: 2900, raceDate: '2025-01-01' } });
  assert.equal(oldRace.source, 'run');
  assert.equal(Progress.prediction([], { now: NOW }), null);
});

test('progressie: afstand en hartslag in de geschiedenis gevalideerd', () => {
  const h = cleanHistory(run({ distance: 5210.4, avgHr: '148' }));
  assert.equal(h.distance, 5210);
  assert.equal(h.avgHr, 148);
  const empty = cleanHistory(run({ distance: '', avgHr: null }));
  assert.equal(empty.distance, null);
  assert.equal(empty.avgHr, null);
  assert.throws(() => cleanHistory(run({ distance: 5 })), /afstand/);
  assert.throws(() => cleanHistory(run({ avgHr: 300 })), /hartslag/);
});

test('progressie: handmatige afstand gaat voor Strava, hartslag van Strava als die ontbreekt', () => {
  const h = run({ distance: 5000, startedAt: NOW });
  const a = { id: 'strava-1', startedAt: NOW + 60000, distance: 5100, avgHr: 150, movingTime: 1500 };
  const [r] = Stats.combinedRuns([h], [a]);
  assert.equal(r.distance, 5000);
  assert.equal(r.avgHr, 150);
});

test('progressie: Excel-bladen Records en Progressie', () => {
  const snapshot = {
    trainings: [],
    history: [run({ distance: 5000, elapsed: 1500, avgHr: 150, startedAt: Date.UTC(2026, 11, 1, 7) })],
    profile: [],
  };
  const sheets = buildExportSheets(snapshot, { today: '2026-12-07' });
  const names = sheets.map((s) => s.name);
  assert.ok(names.includes('Records'));
  assert.ok(names.includes('Progressie'));
  const hist = sheets[0];
  assert.deepEqual(hist.rows[0].slice(-3), [5, 300, 150]);
  const recs = sheets.find((s) => s.name === 'Records');
  assert.deepEqual(recs.rows.map((r) => r[0]), ['1 km', '3 km', '5 km']);
  // Zonder afstanden geen lege bladen.
  const none = buildExportSheets({ trainings: [], history: [run()], profile: [] }, { today: '2026-12-07' });
  assert.ok(!none.some((s) => s.name === 'Records'));
});
