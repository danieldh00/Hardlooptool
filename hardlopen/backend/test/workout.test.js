const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../../frontend/js/workout');

const sample = {
  name: '  Intervallen  ',
  items: [
    { type: 'step', kind: 'warmup', duration: 300 },
    { type: 'repeat', times: 3, steps: [{ type: 'step', kind: 'run', duration: 60 }, { type: 'step', kind: 'walk', duration: 90, label: 'Herstel' }] },
    { type: 'step', kind: 'cooldown', duration: 300 },
  ],
};

test('flatten zet herhaalblokken uit met rondenummers', () => {
  const steps = W.flatten(W.sanitizeTraining(sample));
  assert.equal(steps.length, 8);
  assert.deepEqual(steps[1], { kind: 'run', label: 'Hardlopen', duration: 60, rep: 1, reps: 3 });
  assert.equal(steps[2].label, 'Herstel');
  assert.equal(steps[6].rep, 3);
  assert.equal(steps[7].rep, undefined);
});

test('totalDuration en durationByKind', () => {
  const t = W.sanitizeTraining(sample);
  assert.equal(W.totalDuration(t), 300 + 3 * 150 + 300);
  assert.deepEqual(W.durationByKind(t), { warmup: 300, run: 180, walk: 270, cooldown: 300 });
});

test('sanitizeTraining trimt en weigert ongeldige invoer', () => {
  assert.equal(W.sanitizeTraining(sample).name, 'Intervallen');
  assert.throws(() => W.sanitizeTraining({ ...sample, name: ' ' }), /naam/);
  assert.throws(() => W.sanitizeTraining({ ...sample, items: [] }), /minstens/);
  assert.throws(() => W.sanitizeTraining({ name: 'x', items: [{ kind: 'vliegen', duration: 60 }] }), /Onbekend/);
  assert.throws(() => W.sanitizeTraining({ name: 'x', items: [{ kind: 'run', duration: 2 }] }), /minimaal/);
  assert.throws(() => W.sanitizeTraining({ name: 'x', items: [{ type: 'repeat', times: 0, steps: [{ kind: 'run', duration: 60 }] }] }), /Herhalen/);
  assert.throws(() => W.sanitizeTraining({ name: 'x', items: [{ type: 'repeat', times: 99, steps: [{ kind: 'run', duration: 4 * 3600 }] }] }), /maximaal/);
});

test('geneste herhaalblokken worden niet doorgelaten', () => {
  const nested = { name: 'x', items: [{ type: 'repeat', times: 2, steps: [{ type: 'repeat', times: 2, steps: [] }] }] };
  assert.throws(() => W.sanitizeTraining(nested), /Onbekend/);
});

test('alle voorbeeldschema\'s zijn geldig', () => {
  for (const preset of W.PRESETS) assert.doesNotThrow(() => W.sanitizeTraining(preset), preset.name);
});

test('tijdnotatie', () => {
  assert.equal(W.formatDuration(75), '1:15');
  assert.equal(W.formatDuration(3725), '1:02:05');
  assert.equal(W.formatSpoken(90), '1 minuut en 30 seconden');
  assert.equal(W.formatSpoken(120), '2 minuten');
  assert.equal(W.formatSpoken(3661), '1 uur, 1 minuut en 1 seconde');
  assert.equal(W.parseDuration('2:30'), 150);
  assert.equal(W.parseDuration('1:02:00'), 3720);
  assert.ok(Number.isNaN(W.parseDuration('2m')));
});

test('schema "Van 0 naar 5 km": 20 geldige trainingen met unieke ids', () => {
  const program = W.PROGRAMS.find((p) => p.id === 'c25k');
  assert.equal(program.trainings.length, 20);
  const ids = program.trainings.map((t) => t.presetId);
  assert.equal(new Set(ids).size, 20);
  for (const t of program.trainings) {
    assert.doesNotThrow(() => W.sanitizeTraining(t), t.name);
    // presetId moet als trainingId in de geschiedenis door de servervalidatie komen
    assert.match(`preset-${t.presetId}`, /^[A-Za-z0-9_-]{6,64}$/);
    assert.equal(W.findPreset(t.presetId), t);
  }
  // Week 1, training 1: 5 min wandelen, 8 × (1 min lopen + 2 min wandelen), 5 min wandelen
  const w1 = W.flatten(program.trainings[0]);
  assert.equal(w1.length, 18);
  assert.equal(W.totalDuration(program.trainings[0]), 300 + 8 * 180 + 300);
  // Week 5, training 2: 12 min lopen / 2 min wandelen × 3
  assert.equal(W.durationByKind(program.trainings[9]).run, 36 * 60);
});

test('schema "5 km sneller (Souplessemethode)": 8 weken × 2 geldige trainingen', () => {
  const program = W.PROGRAMS.find((p) => p.id === 'souplesse5k');
  assert.equal(program.trainings.length, 16);
  assert.deepEqual([...new Set(program.trainings.map((t) => t.session))], [1, 2]);
  // Oude derde trainingen blijven vindbaar (geschiedenis, kopieën).
  assert.equal(W.findPreset('sp5k-w2-t3').name, 'Week 2 – Training 3: 4 × 800 m');
  // Oude id's houden hun oude inhoud (voortgang), nieuwe indeling heeft eigen id's.
  assert.equal(W.findPreset('sp5k-w1-t2').name, 'Week 1 – Training 2: 6 × 400 m');
  assert.ok(program.trainings.every((t) => t.presetId.startsWith('sp5k2-')));
  const all = W.PROGRAMS.flatMap((p) => p.trainings).map((t) => t.presetId);
  assert.equal(new Set(all).size, all.length, 'presetIds uniek over alle schema\'s');
  for (const t of program.trainings) {
    assert.doesNotThrow(() => W.sanitizeTraining(t), t.name);
    assert.match(`preset-${t.presetId}`, /^[A-Za-z0-9_-]{6,64}$/);
    assert.ok(W.totalDuration(t) <= 90 * 60, `${t.name} blijft onder 1,5 uur`);
    // Souplesse-kern: herstel over dezelfde afstand als het interval (200 m snel, 200 m herstel).
    for (const item of t.items.filter((i) => i.type === 'repeat' && i.steps[0].kind === 'fast' && i.steps[0].distance)) {
      const [fast, ...rest] = item.steps;
      assert.equal(rest[rest.length - 1].distance, fast.distance, t.name);
      assert.equal(rest.reduce((sum, s) => sum + s.duration, 0), W.souplesseRecoverySeconds(fast.distance), t.name);
      assert.ok(rest.reduce((sum, s) => sum + s.duration, 0) > fast.duration, `${t.name}: herstel duurt langer dan het interval`);
    }
  }
  // Week 1, training 1: 10 min inlopen, 8 × (1 min snel + 200 m herstel = 1:45), 5 min uitlopen
  assert.equal(W.souplesseRecoverySeconds(200), 105);
  assert.equal(W.souplesseRecoverySeconds(400), 210);
  assert.equal(W.souplesseRecoverySeconds(800), 420);
  // Lok: 1000 m-intervallen met 800 m herstel.
  assert.equal(W.souplesseRecoveryMeters(1000), 800);
  assert.equal(W.souplesseRecoverySeconds(1000), 420);
  assert.equal(W.totalDuration(program.trainings[0]), 600 + 8 * (60 + 105) + 300);
  // Oude trainingen houden hun oude herstel (even lang in tijd).
  assert.equal(W.totalDuration(W.findPreset('sp5k-w1-t1')), 600 + 8 * 120 + 300);
});

test('afstand per stap en geplande dagen worden gevalideerd en bewaard', () => {
  const t = W.sanitizeTraining({
    name: 'Baan',
    fromPreset: 'sp5k-w1-t1',
    plannedDates: ['2026-12-20', '2026-12-10', '2026-12-20'],
    items: [{ type: 'step', kind: 'fast', duration: 120, distance: '400' }, { type: 'step', kind: 'easy', duration: 90, distance: '' }],
  });
  assert.equal(t.items[0].distance, 400);
  assert.equal('distance' in t.items[1], false);
  assert.deepEqual(t.plannedDates, ['2026-12-10', '2026-12-20']);
  assert.equal(t.fromPreset, 'sp5k-w1-t1');
  assert.equal('plannedDates' in W.sanitizeTraining(sample), false);

  const step = (over) => ({ name: 'x', items: [{ type: 'step', kind: 'run', duration: 60, ...over }] });
  assert.throws(() => W.sanitizeTraining(step({ distance: 5 })), { status: 400 });
  assert.throws(() => W.sanitizeTraining(step({ distance: 'veel' })), { status: 400 });
  assert.throws(() => W.sanitizeTraining({ ...step(), plannedDates: ['2026-02-30'] }), { status: 400 });
  assert.throws(() => W.sanitizeTraining({ ...step(), plannedDates: '2026-12-10' }), { status: 400 });
  assert.throws(() => W.sanitizeTraining({ ...step(), plannedDates: Array.from({ length: 61 }, (_, i) => `20${27 + Math.floor(i / 28)}-01-${String((i % 28) + 1).padStart(2, '0')}`) }), { status: 400 });
  assert.equal('fromPreset' in W.sanitizeTraining({ ...step(), fromPreset: '<script>' }), false);
});

test('toWatchPlan: warming-up/cooling-down aan de randen, afstand voor tijd, soorten naar inspanning/herstel', () => {
  const plan = W.toWatchPlan(W.sanitizeTraining({
    name: 'Mix',
    items: [
      { type: 'step', kind: 'warmup', duration: 600 },
      { type: 'repeat', times: 6, steps: [{ type: 'step', kind: 'fast', duration: 120, distance: 400 }, { type: 'step', kind: 'walk', duration: 20 }, { type: 'step', kind: 'easy', duration: 100, distance: 200 }] },
      { type: 'step', kind: 'run', duration: 300 },
      { type: 'step', kind: 'cooldown', duration: 300 },
    ],
  }));
  assert.deepEqual(plan, {
    name: 'Mix',
    warmup: { seconds: 600 },
    blocks: [
      { times: 6, steps: [{ purpose: 'work', goal: { meters: 400 } }, { purpose: 'recovery', goal: { seconds: 20 } }, { purpose: 'recovery', goal: { meters: 200 } }] },
      { times: 1, steps: [{ purpose: 'work', goal: { seconds: 300 } }] },
    ],
    cooldown: { seconds: 300 },
  });
  // Eén losse stap blijft een blok, ook als het een warming-up is.
  assert.deepEqual(W.toWatchPlan({ name: 'W', items: [{ type: 'step', kind: 'warmup', duration: 300 }] }).blocks.length, 1);
  assert.deepEqual(W.toWatchPlan({ name: 'W', items: [{ type: 'step', kind: 'warmup', duration: 300 }, { type: 'step', kind: 'cooldown', duration: 300 }] }), {
    name: 'W', warmup: { seconds: 300 }, blocks: [{ times: 1, steps: [{ purpose: 'recovery', goal: { seconds: 300 } }] }],
  });
});

test('souplesse-intervallen hebben een afstand voor de Watch; presetId en duur blijven gelijk', () => {
  const t = W.findPreset('sp5k2-w2-t1');
  const fast = t.items[1].steps[0];
  assert.equal(fast.distance, 400);
  assert.equal(fast.duration, 120);
  assert.doesNotThrow(() => W.sanitizeTraining(t));
  for (const p of [...W.PRESETS, ...W.PROGRAMS.flatMap((x) => x.trainings)]) assert.ok(W.toWatchPlan(p).blocks.length > 0, p.presetId);
});

test('plannedTimes: alleen geldige tijden bij geplande dagen', () => {
  const t = W.sanitizeTraining({
    name: 'Test',
    items: [{ type: 'step', kind: 'run', duration: 60 }],
    plannedDates: ['2026-12-08', '2026-12-10'],
    plannedTimes: { '2026-12-08': '19:00', '2026-12-10': '25:00', '2026-12-11': '07:00' },
  });
  assert.deepEqual(t.plannedTimes, { '2026-12-08': '19:00' });
  const none = W.sanitizeTraining({ name: 'Test', items: [{ type: 'step', kind: 'run', duration: 60 }], plannedTimes: ['19:00'] });
  assert.equal(none.plannedTimes, undefined);
});
