// Strava-loopje met de hand koppelen aan een training (sinds 0.11).
const test = require('node:test');
const assert = require('node:assert/strict');
const Stats = require('../../frontend/js/stats');
const { cleanHistory } = require('../src/store');

const day = Date.UTC(2026, 11, 8, 16, 25);
const activity = (over = {}) => ({ id: 'strava-1001', startedAt: day, distance: 4020, movingTime: 1950, avgHr: 153, ...over });
const run = (over = {}) => ({ id: 'run1234567', updatedAt: 1, name: 'Week 1 – Training 1', startedAt: day, elapsed: 1950, planned: 2220, completed: true, ...over });

test('cleanHistory bewaart een geldige activityId en negeert onzin', () => {
  assert.equal(cleanHistory(run({ activityId: 'strava-1001' })).activityId, 'strava-1001');
  assert.equal(cleanHistory(run({ activityId: '../etc' })).activityId, null);
  assert.equal(cleanHistory(run()).activityId, null);
});

test('vaste koppeling gaat voor de automatische match op tijd', () => {
  const near = activity({ id: 'strava-near', startedAt: day + 60_000 });
  const linked = activity({ id: 'strava-far', startedAt: day + 3 * 3600_000 });
  const matches = Stats.matchActivities([run({ activityId: 'strava-far' })], [near, linked]);
  assert.equal(matches.get('run1234567').id, 'strava-far');
  // De andere activiteit blijft een los Strava-loopje.
  const runs = Stats.combinedRuns([run({ activityId: 'strava-far' })], [near, linked]);
  assert.equal(runs.length, 2);
  assert.ok(runs.some((r) => r.fromStrava && r.id === 'strava-near'));
});

test('gekoppeld loopje verschijnt niet meer los en telt als schematraining', () => {
  const runs = Stats.combinedRuns([run({ trainingId: 'preset-sp5k2-w1-t1', activityId: 'strava-1001' })], [activity()]);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].trainingId, 'preset-sp5k2-w1-t1');
  assert.equal(runs[0].activity.id, 'strava-1001');
});

test('weekoverzicht: ingeplande schemakopie is gedaan met een loopje van het voorbeeld', () => {
  const trainings = [{ id: 'copy123456', fromPreset: 'sp5k2-w1-t1', plannedDates: ['2026-12-08'] }];
  const history = [run({ trainingId: 'preset-sp5k2-w1-t1' })];
  const [week] = Stats.weekSummaries({ history, trainings, weeks: 1, today: '2026-12-09', timeZone: 'Europe/Amsterdam' });
  assert.equal(week.planned, 1);
  assert.equal(week.plannedDone, 1);
});

// ---------- automatisch koppelen (0.12) ----------
const fs = require('fs');
const os = require('os');
const path = require('path');
const { planAutoLinks, autoLink, autoLinkId } = require('../src/autoLink');
const { createStore } = require('../src/store');

const TZ = 'Europe/Amsterdam';
const now = day + 2 * 3600_000;
const snap = (over = {}) => ({ trainings: [], history: [], profile: [{ id: 'athlete', activeProgram: 'souplesse5k' }], activities: [activity()], ...over });

test('suggestLink: eerstvolgende niet-gedane schematraining', () => {
  const pick = Stats.suggestLink({ day: '2026-12-08', programs: require('../../frontend/js/workout').PROGRAMS, activeProgram: 'souplesse5k', history: [run({ trainingId: 'preset-sp5k2-w1-t1' })] });
  assert.deepEqual(pick, { presetId: 'sp5k2-w1-t2' });
});

test('suggestLink: zonder schema de training die die dag gepland stond', () => {
  const trainings = [{ id: 'plan123456', plannedDates: ['2026-12-08'] }];
  assert.deepEqual(Stats.suggestLink({ day: '2026-12-08', trainings, timeZone: TZ }), { trainingId: 'plan123456' });
  assert.equal(Stats.suggestLink({ day: '2026-12-09', trainings, timeZone: TZ }), null);
});

test('planAutoLinks koppelt een nieuw los loopje aan de volgende schematraining', () => {
  const [rec] = planAutoLinks({ snapshot: snap(), now, timeZone: TZ });
  assert.equal(rec.id, autoLinkId('strava-1001'));
  assert.equal(rec.trainingId, 'preset-sp5k2-w1-t1');
  assert.equal(rec.activityId, 'strava-1001');
  assert.equal(rec.completed, true);
  assert.ok(rec.planned > 0);
});

test('planAutoLinks slaat over: oud loopje, al gematcht, ontkoppeld, Health, niets voor te stellen', () => {
  assert.equal(planAutoLinks({ snapshot: snap(), now: day + 5 * 86400000, timeZone: TZ }).length, 0);
  assert.equal(planAutoLinks({ snapshot: snap({ history: [run({ startedAt: day + 60_000 })] }), now, timeZone: TZ }).length, 0);
  assert.equal(planAutoLinks({ snapshot: snap(), now, timeZone: TZ, existingIds: new Set([autoLinkId('strava-1001')]) }).length, 0);
  assert.equal(planAutoLinks({ snapshot: snap({ activities: [activity({ id: 'health-abcdef', source: 'health' })] }), now, timeZone: TZ }).length, 0);
  assert.equal(planAutoLinks({ snapshot: snap({ profile: [] }), now, timeZone: TZ }).length, 0);
});

test('twee loopjes op een rij krijgen twee verschillende schematrainingen', () => {
  const recs = planAutoLinks({ snapshot: snap({ activities: [activity(), activity({ id: 'strava-1002', startedAt: day + 3600_000 * 1.5 })] }), now, timeZone: TZ });
  assert.deepEqual(recs.map((r) => r.trainingId), ['preset-sp5k2-w1-t1', 'preset-sp5k2-w1-t2']);
});

test('autoLink schrijft in de opslag en koppelt na ontkoppelen niet opnieuw', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hl-auto-'));
  const store = createStore(dir);
  await store.sync({ profile: [{ id: 'athlete', updatedAt: 1, activeProgram: 'souplesse5k' }] });
  await store.putServer('activities', [{ ...activity(), updatedAt: 1, name: 'Namiddagloop', sport: 'Run' }]);
  assert.equal(await autoLink({ store, timeZone: TZ, now }), 1);
  const rec = await store.get('history', autoLinkId('strava-1001'));
  assert.equal(rec.trainingId, 'preset-sp5k2-w1-t1');
  assert.equal(await autoLink({ store, timeZone: TZ, now }), 0);
  await store.sync({ history: [{ id: rec.id, deleted: true, updatedAt: rec.updatedAt + 1 }] }); // Ontkoppelen in de app
  assert.equal(await autoLink({ store, timeZone: TZ, now }), 0);
});
