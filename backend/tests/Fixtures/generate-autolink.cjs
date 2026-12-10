// Generates two files from the previous (Node) implementation. Run from the repo root:
//   node backend/tests/Fixtures/generate-autolink.cjs
// - backend/app/Domains/Strava/presets.json: order of the schedule programs and name/duration of every example
//   training (the server needs them to link a run to "the next training of the schedule").
// - backend/tests/Fixtures/autolink-contract.json: inputs and the output of planAutoLinks, so the PHP port is checked against it.
const fs = require('fs');
const path = require('path');
const Workout = require('../../../hardlopen/frontend/js/workout');
const { planAutoLinks } = require('../../../hardlopen/backend/src/autoLink');

const all = [...Workout.PRESETS, ...Workout.PROGRAMS.flatMap((p) => p.trainings)];
const presets = {};
for (const p of all) presets[p.presetId] = { name: p.name, duration: Workout.totalDuration(p) };
const programs = Object.fromEntries(Workout.PROGRAMS.map((p) => [p.id, p.trainings.map((t) => t.presetId)]));
fs.writeFileSync(path.join(__dirname, '../../app/Domains/Strava/presets.json'), `${JSON.stringify({ programs, presets }, null, 2)}\n`);

const TZ = 'Europe/Amsterdam';
const NOW = Date.parse('2026-12-10T10:00:00Z');
const H = 3600000;
const c25 = programs.c25k;
const act = (id, hoursAgo, over = {}) => ({ id: `strava-${id}`, updatedAt: 1, startedAt: NOW - hoursAgo * H, movingTime: 1500, elapsedTime: 1600, distance: 5000.4, avgHr: 150, source: 'strava', ...over });
const hist = (id, hoursAgo, over = {}) => ({ id, updatedAt: 1, startedAt: NOW - hoursAgo * H, elapsed: 1500, planned: 1500, completed: true, ...over });
const training = (over = {}) => ({ id: 'tr-000001', updatedAt: 1, name: 'Mijn duurloop', items: [{ type: 'step', kind: 'run', duration: 1800 }, { type: 'repeat', times: 2, steps: [{ type: 'step', kind: 'fast', duration: 60 }, { type: 'step', kind: 'walk', duration: 60 }] }], plannedDates: ['2026-12-10'], ...over });
const athlete = (activeProgram) => ({ id: 'athlete', updatedAt: 1, activeProgram });

const cases = {
  programNext: { snapshot: { trainings: [], history: [], activities: [act('1', 2)], profile: [athlete('c25k')] } },
  programSkipsDone: { snapshot: { trainings: [], history: [hist('h-000001', 100, { trainingId: `preset-${c25[0]}` })], activities: [act('1', 2)], profile: [athlete('c25k')] } },
  programPlannedCopy: { snapshot: { trainings: [training({ fromPreset: c25[3], name: 'Kopie', plannedDates: ['2026-12-10'] })], history: [], activities: [act('1', 2)], profile: [athlete('c25k')] } },
  plannedTraining: { snapshot: { trainings: [training()], history: [], activities: [act('1', 2)], profile: [] } },
  plannedCopyWithoutProgram: { snapshot: { trainings: [training({ fromPreset: c25[2] })], history: [], activities: [act('1', 2)], profile: [] } },
  nothingPlanned: { snapshot: { trainings: [training({ plannedDates: ['2026-12-01'] })], history: [], activities: [act('1', 2)], profile: [] } },
  alreadyMatchedByTime: { snapshot: { trainings: [training()], history: [hist('h-000001', 2.1, { trainingId: 'tr-000001' })], activities: [act('1', 2)], profile: [] } },
  alreadyMatchedById: { snapshot: { trainings: [training()], history: [hist('h-000001', 50, { activityId: 'strava-1' })], activities: [act('1', 2)], profile: [] } },
  tombstoneBlocks: { snapshot: { trainings: [training()], history: [{ id: 'auto-strava-1', updatedAt: 1, deleted: true }], activities: [act('1', 2)], profile: [] } },
  oldHealthFuture: { snapshot: { trainings: [training()], history: [], activities: [act('1', 100), act('2', 2, { source: 'health' }), act('3', -5)], profile: [] } },
  twoRunsSequential: { snapshot: { trainings: [], history: [], activities: [act('1', 5), act('2', 2)], profile: [athlete('c25k')] } },
  smallValues: { snapshot: { trainings: [training()], history: [], activities: [act('1', 2, { distance: 99, avgHr: 55, movingTime: 0, elapsedTime: 90000 })], profile: [] } },
  deletedThings: { snapshot: { trainings: [training({ deleted: true })], history: [], activities: [act('1', 2, { deleted: true })], profile: [athlete('onbekend')] } },
};
const out = {};
for (const [name, c] of Object.entries(cases)) {
  const existingIds = new Set((c.snapshot.history || []).map((h) => h.id));
  out[name] = { snapshot: c.snapshot, now: NOW, timeZone: TZ, expected: planAutoLinks({ snapshot: c.snapshot, now: NOW, timeZone: TZ, existingIds }) };
}
fs.writeFileSync(path.join(__dirname, 'autolink-contract.json'), `${JSON.stringify(out, null, 2)}\n`);
console.log(Object.entries(out).map(([k, v]) => `${k}: ${v.expected.length}`).join('\n'));
