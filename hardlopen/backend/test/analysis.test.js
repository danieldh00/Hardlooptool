const test = require('node:test');
const assert = require('node:assert/strict');
const Analysis = require('../../frontend/js/analysis');
const Runner = require('../../frontend/js/runner');

// Kunstmatige streams: per seconde een vaste snelheid per stuk.
// parts = [[seconden, m/s, hartslag], ...]
function makeStreams(parts) {
  const t = [0];
  const d = [0];
  const hr = [parts[0][2]];
  for (const [sec, speed, h] of parts) {
    for (let i = 0; i < sec; i++) {
      t.push(t[t.length - 1] + 1);
      d.push(d[d.length - 1] + speed);
      hr.push(h);
    }
  }
  return { t, d, hr, alt: null, cad: null };
}

test('compactStreams neemt Strava-streams (key_by_type) over', () => {
  const s = Analysis.compactStreams({ time: { data: [0, 1, 2] }, distance: { data: [0, 3.33, 6.71] }, heartrate: { data: [120, 121, 0] } });
  assert.deepEqual(s.t, [0, 1, 2]);
  assert.deepEqual(s.d, [0, 3.3, 6.7]);
  assert.deepEqual(s.hr, [120, 121, null]);
  assert.equal(Analysis.compactStreams({ time: { data: [0] }, distance: { data: [0] } }), null);
  assert.equal(Analysis.compactStreams(null), null);
});

test('bestEfforts vindt het snelste stuk binnen een loopje', () => {
  // 10 min rustig (2,5 m/s), 400 m in 80 s (5 m/s), 10 min rustig.
  const s = makeStreams([[600, 2.5, 140], [80, 5, 175], [600, 2.5, 150]]);
  const be = Analysis.bestEfforts(s);
  assert.equal(be[400], 80);
  // 1 km: 400 m snel + 600 m rustig (240 s) = 320 s
  assert.equal(be[1000], 320);
  assert.equal(be[5000], undefined); // loopje korter dan 5 km
});

test('bestEfforts negeert GPS-sprongen', () => {
  const s = makeStreams([[10, 2.5, 140], [2, 300, 140], [200, 2.5, 140]]);
  assert.equal(Analysis.bestEfforts(s)[400], undefined);
});

test('planSegments: afstandsstappen eindigen op afstand, de rest op tijd', () => {
  const s = makeStreams([[300, 2.5, 130], [90, 4.5, 170], [60, 1.5, 140]]);
  const steps = [
    { kind: 'warmup', duration: 300 },
    { kind: 'fast', duration: 90, distance: 400 },
    { kind: 'walk', duration: 60 },
  ];
  const { source, segments } = Analysis.planSegments({ steps, streams: s });
  assert.equal(source, 'plan');
  assert.equal(segments[0].end, 300);
  // 400 m bij 4,5 m/s = 88,9 s; de grens schuift naar de echte tempowissel
  // (na 90 s), zodat een kleine afwijking zich niet opstapelt.
  assert.ok(Math.abs(segments[1].end - 390) <= 1, `einde ${segments[1].end}`);
  assert.equal(segments[2].end - segments[2].start, 60);
});

test('planSegments: zonder snap zou de afwijking oplopen', () => {
  // Plan zegt 60 s herstel, je wandelde steeds 70 s: grenzen schuiven mee.
  const parts = [[120, 2.5, 130]];
  for (let i = 0; i < 4; i++) parts.push([80, 5, 170], [70, 1.2, 140]);
  const s = makeStreams(parts);
  const steps = [{ kind: 'warmup', duration: 120 }];
  for (let i = 0; i < 4; i++) steps.push({ kind: 'fast', duration: 80, distance: 400 }, { kind: 'walk', duration: 60 });
  const { segments } = Analysis.planSegments({ steps, streams: s });
  const fast = segments.filter((x) => x.step.kind === 'fast');
  assert.ok(Math.abs(fast[3].start - (120 + 3 * 150)) <= 1, `start ${fast[3].start}`);
});

test('planSegments: rondes van het horloge gaan voor als het aantal klopt', () => {
  const s = makeStreams([[100, 3, 130], [100, 3, 130]]);
  const steps = [{ kind: 'run', duration: 120 }, { kind: 'walk', duration: 60 }];
  const laps = [{ start: 0, end: 110 }, { start: 110, end: 200 }];
  const r = Analysis.planSegments({ steps, streams: s, laps });
  assert.equal(r.source, 'laps');
  assert.equal(r.segments[1].start, 110);
  // Ander aantal rondes: terug naar het plan.
  assert.equal(Analysis.planSegments({ steps, streams: s, laps: [laps[0]] }).source, 'plan');
});

test('stapgrenzen uit de app: pauze en overslaan via de marks', () => {
  const t0 = 1_700_000_000_000;
  let st = Runner.create({ steps: [{ kind: 'ready', duration: 5 }, { kind: 'run', duration: 60 }, { kind: 'walk', duration: 60 }], trainingId: 'x', name: 'x' });
  st = { ...st, startedAt: t0, runningSince: t0, marks: [[t0, 0, 1]] };
  st = Runner.pause(st, t0 + 35_000); // 5 s aanloop + 30 s lopen
  st = Runner.resume(st, t0 + 95_000); // een minuut stil
  st = Runner.skip(st, t0 + 105_000); // na 40 s lopen naar wandelen
  st = Runner.pause(st, t0 + 165_000);
  const log = Analysis.stepLogFromRun(st);
  assert.deepEqual(log.steps.map((x) => x.kind), ['run', 'walk']);
  assert.deepEqual(Analysis.wallRangeForStep(log, 0), [t0 + 5000, t0 + 105_000]);
  assert.deepEqual(Analysis.wallRangeForStep(log, 1), [t0 + 105_000, t0 + 165_000]);
  // Via de wandklok over de streams (activiteit startte 5 s na de app).
  const s = makeStreams([[200, 3, 140]]);
  const r = Analysis.planSegments({ steps: log.steps, streams: s, stepLog: log, activityStart: t0 + 5000 });
  assert.equal(r.source, 'app');
  assert.deepEqual(r.segments.map((x) => [x.start, x.end]), [[0, 100], [100, 160]]);
});

test('analyse: doeltempo, tempoverval en hartslagherstel', () => {
  // 4 × 400 m met 90 s wandelen; laatste twee duidelijk trager.
  const parts = [[300, 2.5, 130]];
  const speeds = [5, 5, 4.6, 4.5];
  for (const v of speeds) parts.push([400 / v, v, 175], [90, 1.2, 140]);
  const s = makeStreams(parts.map(([sec, v, h]) => [Math.round(sec), v, h]));
  const steps = [{ kind: 'warmup', duration: 300 }];
  for (let rep = 1; rep <= 4; rep++) steps.push({ kind: 'fast', duration: 80, distance: 400, rep, reps: 4, target: 'sp400' }, { kind: 'walk', duration: 90, rep, reps: 4 });
  const result = Analysis.analyse({ steps, streams: s, targetFor: () => ({ slow: 205, fast: 195 }) });
  const fast = result.segments.filter((x) => x.step.kind === 'fast');
  assert.equal(fast.length, 4);
  assert.equal(fast[0].pace, 200);
  assert.equal(fast[0].verdict, 'ok');
  assert.equal(fast[3].verdict, 'slow');
  assert.ok(result.insights.some((i) => i.code === 'fade'));
  // Hartslag van 175 naar 140 binnen de eerste minuut wandelen.
  assert.equal(result.hrRecovery, 35);
});

test('analyse zonder doel bij afstandsstap: geplande tijd op die afstand is het doel', () => {
  const s = makeStreams([[100, 4, 170]]);
  const r = Analysis.analyse({ steps: [{ kind: 'fast', duration: 100, distance: 400 }], streams: s });
  assert.equal(r.segments[0].target.slow, 250);
  assert.equal(r.segments[0].verdict, 'ok');
});

test('aerobe ontkoppeling: oplopende hartslag bij gelijk tempo', () => {
  const s = makeStreams([[600, 3, 140], [1200, 3, 145], [1200, 3, 160]]);
  const dec = Analysis.aerobicDecoupling(s);
  assert.ok(dec > 0.05, `ontkoppeling ${dec}`);
  assert.equal(Analysis.aerobicDecoupling(makeStreams([[600, 3, 140]])), null);
});

test('lapsFromStrava rekent rondes om naar seconden', () => {
  const s = makeStreams([[100, 3, 130]]);
  const laps = Analysis.lapsFromStrava([{ start_index: 0, end_index: 40, distance: 120 }, { start_index: 40, end_index: 100, distance: 180 }], s);
  assert.deepEqual(laps.map((l) => [l.start, l.end, l.distance]), [[0, 40, 120], [40, 100, 180]]);
});
