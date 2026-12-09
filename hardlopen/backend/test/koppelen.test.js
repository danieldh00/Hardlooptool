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
