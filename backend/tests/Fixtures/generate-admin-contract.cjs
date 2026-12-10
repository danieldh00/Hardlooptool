// Generates admin-contract.json and resources/admin/programs.json from the previous (Node) admin-API, so the PHP
// implementation can be checked against it. Run from the repo root: node backend/tests/Fixtures/generate-admin-contract.cjs
const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, '../../../hardlopen/backend/src');
const { CONTRACT_VERSION, COLLECTIONS, describeCollection, findCollection } = require(path.join(src, 'admin/collections.js'));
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
