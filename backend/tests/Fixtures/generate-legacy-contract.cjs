// Generates legacy-contract.json: inputs and the output of the previous (Node) validation, so the PHP cleaners
// can be checked against it. Run from the repo root: node backend/tests/Fixtures/generate-legacy-contract.cjs
const fs = require('fs');
const path = require('path');
const store = require(path.join(__dirname, '../../../hardlopen/backend/src/store.js'));

const T = 1765000000000;
const meta = { id: 'abcdef12', updatedAt: T };
const step = (over = {}) => ({ type: 'step', kind: 'run', duration: 60, ...over });
const training = (over = {}) => ({ ...meta, name: 'Test', items: [step()], ...over });
const run = (over = {}) => ({ ...meta, startedAt: T - 3600000, elapsed: 1800, planned: 1800, completed: true, ...over });
const activity = (over = {}) => ({ ...meta, id: 'strava-12345', startedAt: T - 7200000, distance: 5000.4, movingTime: 1500, ...over });

const cases = {
  trainings: [
    training(),
    training({ deleted: true, name: '' }),
    training({ deleted: 1, items: [] }),
    training({ deleted: '0', items: [] }),
    training({ deleted: 0 }),
    training({ deleted: '' }),
    training({ name: '  Rustig \u0000 duurloopje\t ' }),
    training({ name: '😀'.repeat(10) }),
    training({ name: 'x'.repeat(100) }),
    training({ name: '   ' }),
    training({ name: 123456 }),
    training({ items: [] }),
    training({ items: 'nee' }),
    training({ items: [step({ kind: 'sprint' })] }),
    training({ items: [step({ duration: 4 })] }),
    training({ items: [step({ duration: '300' })] }),
    training({ items: [step({ duration: 299.5 })] }),
    training({ items: [step({ duration: 4 * 3600 + 1 })] }),
    training({ items: [step({ distance: 5 })] }),
    training({ items: [step({ distance: 400.6, target: 'sp400', label: ' 400 m  snel ' })] }),
    training({ items: [step({ distance: '' , target: ''})] }),
    training({ items: [step({ target: 'nonsense' })] }),
    training({ items: [{ type: 'repeat', times: 8, steps: [step({ kind: 'fast', duration: 90 }), step({ kind: 'walk', duration: 90 })] }] }),
    training({ items: [{ type: 'repeat', times: 0, steps: [step()] }] }),
    training({ items: [{ type: 'repeat', times: 100, steps: [step()] }] }),
    training({ items: [{ type: 'repeat', times: 2, steps: [] }] }),
    training({ items: [{ type: 'repeat', times: 2, steps: [{ type: 'repeat', times: 2, steps: [step()] }] }] }),
    training({ items: [{ type: 'repeat', times: 99, steps: [step({ duration: 4 * 3600 })] }] }),
    training({ items: Array.from({ length: 51 }, () => step()) }),
    training({ notes: 'regel 1\r\nregel 2\twaarde\u0007' }),
    training({ notes: '  ' }),
    training({ fromPreset: 'c25k-w3-t1', planId: 'plan-1' }),
    training({ fromPreset: 'bad id!', planId: 5 }),
    training({ plannedDates: ['2026-12-12', '2026-12-10', '2026-12-10'], plannedTimes: { '2026-12-10': '07:30', '2026-12-12': '25:00', '2026-12-30': '08:00' } }),
    training({ plannedDates: ['2026-02-30'] }),
    training({ plannedDates: 'x' }),
    training({ plannedDates: Array.from({ length: 61 }, (_, i) => `2027-01-${String((i % 28) + 1).padStart(2, '0')}-${i}`) }),
    training({ plannedTimes: ['08:00'] }),
    training({ id: 'abc' }),
    training({ id: 'bad id!' }),
    training({ id: 123456 }),
    training({ updatedAt: 0 }),
    training({ updatedAt: '1765000000001' }),
    training({ updatedAt: 4102444800000 }),
    training({ updatedAt: 'nope' }),
  ],
  history: [
    run(),
    run({ deleted: true }),
    run({ name: '', trainingId: 'preset-c25k-w3-t1' }),
    run({ name: 'Tempo ' + 'x'.repeat(100) }),
    run({ trainingId: 'abc', activityId: 'strava-1' }),
    run({ trainingId: 123456 }),
    run({ startedAt: 0 }),
    run({ startedAt: 'abc' }),
    run({ startedAt: '1765000000000.6' }),
    run({ elapsed: -1 }),
    run({ elapsed: 24 * 3600 + 1 }),
    run({ elapsed: '1500.5' }),
    run({ elapsed: null }),
    run({ planned: undefined }),
    run({ completed: 'false' }),
    run({ completed: 0 }),
    run({ rpe: 7, note: '  zwaar\n gevoel ', painArea: 'knie', painLevel: 3 }),
    run({ rpe: 11 }),
    run({ rpe: 6.5 }),
    run({ rpe: '8' }),
    run({ rpe: '' }),
    run({ painArea: 'knie' }),
    run({ painLevel: 5 }),
    run({ painArea: 'oor' }),
    run({ painArea: 'rug', painLevel: 11 }),
    run({ note: 'n'.repeat(600) }),
    run({ distance: 5000.4, avgHr: 150.6 }),
    run({ distance: 50 }),
    run({ avgHr: 300 }),
    run({ distance: '', avgHr: '' }),
    run({ stepLog: { steps: [{ kind: 'run', duration: 300, label: 'Rustig', distance: 400, target: 'easy', rep: 1, reps: 8 }], marks: [[1765000000000, 0, 1], [1765000300000, 300000, 0]] } }),
    run({ stepLog: { steps: [{ kind: 'sprint', duration: 300 }], marks: [] } }),
    run({ stepLog: { steps: [{ kind: 'run', duration: 0 }], marks: [] } }),
    run({ stepLog: { steps: [], marks: [[0, 0, 1]] } }),
    run({ stepLog: { steps: [], marks: [[1, 2]] } }),
    run({ stepLog: { steps: [], marks: [[1765000000000, 99999999999, 1]] } }),
    run({ stepLog: { steps: [] } }),
    run({ stepLog: 'x' }),
    run({ stepLog: { steps: [{ kind: 'run', duration: 60, rep: '2', reps: 3 }], marks: [[1765000000000, 5.5, 'ja']] } }),
  ],
  profile: [
    { ...meta, id: 'athlete' },
    { ...meta, id: 'athlete', deleted: true },
    { ...meta, id: 'athlete', raceDistance: 5000, raceTime: 1800, maxHr: 190, restHr: 55, goalDistance: 10000, goalTime: 3600, daysPerWeek: 2, raceDate: '2026-12-01', goalDate: '2027-03-01', goalName: '  10 km  \u0000 Harde ', activeProgram: 'souplesse5k' },
    { ...meta, id: 'athlete', raceDistance: 399 },
    { ...meta, id: 'athlete', raceDistance: 5000.5 },
    { ...meta, id: 'athlete', raceDistance: '5000' },
    { ...meta, id: 'athlete', maxHr: 'hoog' },
    { ...meta, id: 'athlete', daysPerWeek: 7 },
    { ...meta, id: 'athlete', raceDate: '2026-13-01' },
    { ...meta, id: 'athlete', goalDate: 20261201 },
    { ...meta, id: 'athlete', activeProgram: 'custom' },
    { ...meta, id: 'athlete', activeProgram: 'Bad Program' },
    { ...meta, id: 'athlete', activeProgram: '' },
    { ...meta, id: 'athlete', goalName: 'g'.repeat(100) },
  ],
  activities: [
    activity(),
    activity({ deleted: true }),
    activity({ source: 'health', name: '', sport: '' }),
    activity({ source: 'other', name: 'Ochtendloop', sport: 'Trail', gearId: 'g123', elevation: 12.5, avgHr: 150, maxHr: 175 }),
    activity({ gearId: '' }),
    activity({ startedAt: 0 }),
    activity({ distance: 'abc', movingTime: '' , elapsedTime: null }),
    activity({ laps: [{ start: 0, end: 300, distance: 1000.4, name: ' ronde 1 ' }, { start: '300', end: 600 }, null] }),
    activity({ laps: [] }),
    activity({ laps: 'nee' }),
    activity({ laps: Array.from({ length: 310 }, (_, i) => ({ start: i, end: i + 1, distance: 10 })) }),
    activity({ bestEfforts: { 400: 90.4, 1000: 250, 5000: 1500, 50: 10, 200000: 99, 3000: -1 } }),
    activity({ bestEfforts: { 1000: 250, '1e3': 240 } }),
    activity({ bestEfforts: [90, 250] }),
    activity({ bestEfforts: {} }),
    activity({ bestEfforts: 'x' }),
    activity({ detail: 'ok' }),
    activity({ detail: 'none' }),
    activity({ detail: 'maybe' }),
  ],
};

const cleaners = { trainings: store.cleanTraining, history: store.cleanHistory, profile: store.cleanProfile, activities: store.cleanActivity };
const out = [];
for (const [collection, inputs] of Object.entries(cases)) {
  for (const input of inputs) {
    // JSON round trip: exactly what the PHP side receives (undefined keys disappear).
    const raw = JSON.parse(JSON.stringify(input));
    try {
      out.push({ collection, input: raw, ok: true, output: JSON.parse(JSON.stringify(cleaners[collection](raw))) });
    } catch (error) {
      out.push({ collection, input: raw, ok: false, error: error.message });
    }
  }
}
fs.writeFileSync(path.join(__dirname, 'legacy-contract.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`${out.length} cases (${out.filter((c) => c.ok).length} valid)`);
