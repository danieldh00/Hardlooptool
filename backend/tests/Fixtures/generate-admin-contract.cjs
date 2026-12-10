// Generates admin-contract.json and resources/admin/programs.json from the previous (Node) admin-API, so the PHP
// implementation can be checked against it. Run from the repo root: node backend/tests/Fixtures/generate-admin-contract.cjs
const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, '../../../hardlopen/backend/src');
const { CONTRACT_VERSION, COLLECTIONS, describeCollection, findCollection } = require(path.join(src, 'admin/collections.js'));
const { buildSummary } = require(path.join(src, 'admin/summary.js'));
const { buildOpenApi } = require(path.join(src, 'admin/openapi.js'));
const Workout = require(path.join(__dirname, '../../../hardlopen/frontend/js/workout.js'));

const T = 1765000000000;
const fakeStore = (records) => ({
  get: async (name, id) => records[name]?.find((r) => r.id === id) || null,
  snapshot: async () => ({ history: records.history || [] }),
});

const records = {
  trainings: [
    { id: 'train-0001', updatedAt: T, changedAt: T + 5, name: 'Duurloop', items: [{ type: 'step', kind: 'run', duration: 600 }, { type: 'repeat', times: 3, steps: [{ type: 'step', kind: 'fast', duration: 60 }, { type: 'step', kind: 'walk', duration: 90 }] }] },
    { id: 'train-0002', updatedAt: T + 1, changedAt: T + 6, name: 'Met notitie', notes: 'rustig', items: [{ type: 'step', kind: 'run', duration: 300, distance: 1000, target: 'easy' }] },
    { id: 'train-0003', updatedAt: T + 2, changedAt: T + 7, deleted: true },
  ],
  history: [
    { id: 'hist-0001', updatedAt: T, changedAt: T + 1, trainingId: 'preset-c25k-w1-t1', name: 'Week 1', startedAt: T - 5000, elapsed: 1500, planned: 1500, completed: true, rpe: 5, note: 'goed', painArea: 'knie', painLevel: 2, distance: 3000, avgHr: 150, activityId: 'strava-1' },
    { id: 'hist-0002', updatedAt: T + 3, changedAt: T + 4, trainingId: null, name: 'Los', startedAt: T - 9000, elapsed: 600, planned: 0, completed: false, rpe: null, note: null, painArea: null, painLevel: null, distance: null, avgHr: null },
    { id: 'hist-0003', updatedAt: T + 4, changedAt: T + 9, trainingId: 'preset-c25k-w1-t1', name: 'Week 1 b', startedAt: T + 100000, elapsed: 1500, planned: 1500, completed: true },
  ],
  profile: [
    { id: 'athlete', updatedAt: T, changedAt: T + 2, raceDistance: 5000, raceTime: 1800, maxHr: 190, restHr: 55, goalName: 'Herfst 5 km', goalDistance: 5000, goalDate: '2027-05-01', goalTime: 1620, daysPerWeek: 3, activeProgram: 'souplesse5k', raceDate: '2026-10-01' },
  ],
  activities: [
    { id: 'strava-1', updatedAt: T, changedAt: T + 3, name: 'Ochtendloop', sport: 'Run', startedAt: T - 3000, distance: 5000, movingTime: 1500, elapsedTime: 1600, elevation: 12, avgHr: 150, maxHr: 175, gearId: 'g1', bestEfforts: { 1000: 280 } },
    { id: 'health-ab1', updatedAt: T, changedAt: T + 3, name: 'Health', sport: 'Run', startedAt: T - 4000, distance: 3000, movingTime: 900, elapsedTime: 900, source: 'health' },
  ],
};

// Summary cases: a fixed "now" (Thu 10 Dec 2026, 12:00 UTC) and deterministic data.
const NOW = Date.UTC(2026, 11, 10, 12, 0, 0);
const DAY = 86400000;
const at = (daysAgo, hour = 7, minute = 0) => Date.UTC(2026, 11, 10 - daysAgo, hour, minute);
const run = (id, startedAt, over = {}) => ({ id, updatedAt: startedAt, changedAt: startedAt, name: 'Loopje', startedAt, elapsed: 1800, planned: 1800, completed: true, trainingId: null, rpe: null, distance: null, avgHr: null, ...over });
const act = (id, startedAt, over = {}) => ({ id, updatedAt: startedAt, changedAt: startedAt, name: 'Strava', sport: 'Run', startedAt, distance: 5000, movingTime: 1500, elapsedTime: 1600, avgHr: 150, source: 'strava', ...over });
const training = (id, plannedDates, over = {}) => ({ id, updatedAt: T, changedAt: T, name: `Training ${id}`, items: [{ type: 'step', kind: 'run', duration: 600 }], plannedDates, ...over });
const richHistory = [
  run('run-00001', at(41), { distance: 4000, elapsed: 1500, rpe: 5 }),
  run('run-00002', at(38), { distance: 4200, elapsed: 1560, rpe: 6, avgHr: 150 }),
  run('run-00003', at(34), { distance: 5000, elapsed: 1700, rpe: 6 }),
  run('run-00004', at(31), { distance: 3000, elapsed: 1200 }),
  run('run-00005', at(27), { distance: 5200, elapsed: 1740, rpe: 7, avgHr: 160 }),
  run('run-00006', at(24), { elapsed: 900 }),
  run('run-00007', at(20), { distance: 6000, elapsed: 2100, rpe: 5, trainingId: 'train-0002' }),
  run('run-00008', at(17), { distance: 5000, elapsed: 1650, rpe: 7, painArea: 'knie', painLevel: 3 }),
  run('run-00009', at(13), { distance: 800, elapsed: 600 }),
  run('run-00010', at(10), { distance: 5000, elapsed: 1620, rpe: 6, activityId: 'strava-link' }),
  run('run-00011', at(3), { distance: 7000, elapsed: 2500, rpe: 8, trainingId: 'preset-c25k-w1-t1' }),
  run('run-00012', at(5, 18, 30), { distance: 5000, elapsed: 1500, rpe: 6, avgHr: 155 }),
  run('run-00013', at(4), { deleted: true }),
  run('run-00014', Date.UTC(2026, 11, 6, 23, 30), { distance: 3000, elapsed: 1000, rpe: 4 }),
  run('run-00015', at(1), { distance: 5100, elapsed: 1640, rpe: 7, trainingId: 'train-0002' }),
  run('run-00016', at(0, 7), { distance: null, elapsed: 1500, trainingId: null }),
];
const richActivities = [
  act('strava-link', at(10, 7, 40), { distance: 5100, movingTime: 1600 }),
  act('strava-near', at(5, 18, 40), { distance: 5050, movingTime: 1480, avgHr: 158 }),
  act('strava-solo', at(2), { distance: 10000, movingTime: 3300, elapsedTime: 3500, avgHr: 148, name: 'Lange duurloop' }),
  act('strava-gone', at(3), { deleted: true }),
  act('health-solo', at(15), { distance: 2000, movingTime: 700, source: 'health', avgHr: null }),
];
const richTrainings = [
  training('train-0001', [`2026-12-10`, `2026-12-12`], { name: 'Intervallen' }),
  training('train-0002', ['2026-12-09', '2026-12-14']),
  training('train-0003', ['2026-12-11'], { fromPreset: 'c25k-w1-t1' }),
  training('train-0004', ['2026-12-07'], { fromPreset: 'c25k-w1-t1' }),
  training('train-0005', ['2026-12-21'], { deleted: true }),
  training('train-0006', ['2026-12-08'], { name: 'Dinsdag' }),
];
const profile = (over = {}) => ({ id: 'athlete', updatedAt: T, changedAt: T, raceDistance: 5000, raceTime: 1620, ...over });
const summaryCases = [
  { name: 'rijk, Amsterdam', timeZone: 'Europe/Amsterdam', snapshot: { history: richHistory, activities: richActivities, trainings: richTrainings, profile: [profile({ raceDate: '2026-11-20' })] } },
  { name: 'rijk, UTC', timeZone: 'UTC', snapshot: { history: richHistory, activities: richActivities, trainings: richTrainings, profile: [profile({ raceDate: '2026-06-01' })] } },
  { name: 'leeg', timeZone: 'Europe/Amsterdam', snapshot: { history: [], activities: [], trainings: [], profile: [] } },
  { name: 'alleen profiel', timeZone: 'Europe/Amsterdam', snapshot: { history: [], activities: [], trainings: [], profile: [profile()] } },
  { name: 'korte historie', timeZone: 'Europe/Amsterdam', snapshot: { history: [run('run-00101', at(6), { distance: 3000, elapsed: 1100, rpe: 5 }), run('run-00102', at(2), { distance: 3500, elapsed: 1300 })], activities: [], trainings: [training('train-0101', ['2026-12-10'])], profile: [] } },
  { name: 'oude week zonder looptjes', timeZone: 'Europe/Amsterdam', snapshot: { history: [run('run-00201', at(12), { distance: 5000, elapsed: 1700, rpe: 6 }), run('run-00202', at(35), { elapsed: 1000 })], activities: [], trainings: [], profile: [profile({ raceDistance: null })] } },
];

const items = {};
(async () => {
  for (const c of COLLECTIONS) {
    if (c.name === 'programs') continue;
    items[c.name] = [];
    for (const r of records[c.name]) items[c.name].push({ input: r, output: await c.get({ store: fakeStore(records) }, r.id) });
  }
  const programs = await findCollection('programs').list({ store: fakeStore(records) }, { since: 0, limit: 500 });
  const out = {
    contractVersion: CONTRACT_VERSION,
    collections: COLLECTIONS.map(describeCollection),
    openapi: buildOpenApi({ appVersion: 'test' }),
    items,
    programs: programs.items,
    summary: { now: NOW, cases: summaryCases.map((c) => ({ ...c, output: buildSummary(c.snapshot, { timeZone: c.timeZone, now: NOW }) })) },
  };
  fs.writeFileSync(path.join(__dirname, 'admin-contract.json'), JSON.stringify(out, null, 1) + '\n');

  const defs = Workout.PROGRAMS.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    trainings: p.trainings.map((t) => ({ presetId: t.presetId, week: t.week, session: t.session, name: t.name, summary: t.summary || t.notes || '', totalDuration: Workout.totalDuration(t) })),
  }));
  fs.writeFileSync(path.join(__dirname, '../../resources/admin/programs.json'), JSON.stringify(defs, null, 1) + '\n');
})();
