// 0.5/0.6: zones (VDOT), doeltempo per stap, profiel, belasting en schema op maat.
const test = require('node:test');
const assert = require('node:assert/strict');
const Zones = require('../../frontend/js/zones');
const Coach = require('../../frontend/js/coach');
const Workout = require('../../frontend/js/workout');
const { cleanProfile, validateBatch, createStore } = require('../src/store');
const fs = require('fs');
const os = require('os');
const path = require('path');

test('VDOT en voorspellingen kloppen met de tabellen van Daniels', () => {
  const vdot = Zones.vdotFromRace(5000, 25 * 60);
  assert.ok(Math.abs(vdot - 38.3) < 0.2, String(vdot));
  // Daniels VDOT 38: 10 km ~51:57, HM ~1:55:07, marathon ~3:58
  assert.ok(Math.abs(Zones.predictTime(vdot, 10000) - (51 * 60 + 57)) < 30);
  assert.ok(Math.abs(Zones.predictTime(vdot, 21098) - (115 * 60 + 7)) < 90);
  assert.ok(Math.abs(Zones.predictTime(vdot, 5000) - 1500) < 3);
  const p = Zones.trainingPaces(vdot);
  // T ~5:21/km en I ~4:55/km bij VDOT 38; tempo's lopen op van E naar R.
  assert.ok(p.threshold[1] >= 310 && p.threshold[0] <= 330, Zones.formatRange(p.threshold));
  assert.ok(p.interval[1] >= 280 && p.interval[0] <= 300, Zones.formatRange(p.interval));
  assert.ok(p.easy[1] > p.marathon[0] && p.marathon[1] > p.threshold[0] && p.threshold[1] > p.interval[0] && p.interval[1] > p.repetition[0]);
  assert.equal(Zones.vdotFromRace(0, 100), null);
  assert.equal(Zones.formatPace(312), '5:12');
  assert.equal(Zones.spokenPace(305), '5 nul 5 per kilometer');
  const hr = Zones.hrZones(190, 50);
  assert.deepEqual(hr[1].bpm, [134, 148]);
  assert.equal(Zones.hrZones(90, 50), null);
});

test('stap met doeltempo wordt bewaard, onbekend tempo geweigerd', () => {
  const t = Workout.sanitizeTraining({ name: 'X', items: [{ type: 'step', kind: 'fast', duration: 120, target: 'interval' }], planId: 'plan-abc' });
  assert.equal(t.items[0].target, 'interval');
  assert.equal(t.planId, 'plan-abc');
  assert.equal(Workout.flatten(t)[0].target, 'interval');
  assert.throws(() => Workout.sanitizeTraining({ name: 'X', items: [{ type: 'step', kind: 'fast', duration: 120, target: 'sprint' }] }), /doeltempo/);
  assert.equal(Workout.sanitizeTraining({ name: 'X', items: [{ type: 'step', kind: 'run', duration: 60 }], planId: 'x y' }).planId, undefined);
});

test('profiel: validatie, vast id en opslag via sync', async () => {
  const p = cleanProfile({ id: 'athlete', updatedAt: Date.now(), raceDistance: 5000, raceTime: 1500, goalDate: '2027-04-11', goalName: ' Singelloop ', maxHr: '' });
  assert.equal(p.raceTime, 1500);
  assert.equal(p.maxHr, null);
  assert.equal(p.goalName, 'Singelloop');
  assert.throws(() => cleanProfile({ id: 'athlete', updatedAt: Date.now(), raceTime: 10 }), /raceTime/);
  assert.throws(() => cleanProfile({ id: 'athlete', updatedAt: Date.now(), goalDate: '2027-02-30' }), /goalDate/);
  assert.equal(p.activeProgram, null);
  assert.equal(cleanProfile({ id: 'athlete', updatedAt: Date.now(), activeProgram: 'souplesse5k' }).activeProgram, 'souplesse5k');
  assert.equal(cleanProfile({ id: 'athlete', updatedAt: Date.now(), activeProgram: 'custom' }).activeProgram, 'custom');
  assert.throws(() => cleanProfile({ id: 'athlete', updatedAt: Date.now(), activeProgram: '<script>' }), /activeProgram/);
  assert.throws(() => cleanProfile({ id: 'athlete', updatedAt: Date.now(), activeProgram: 42 }), /activeProgram/);
  assert.equal(validateBatch({ profile: [{ id: 'iets-anders', updatedAt: Date.now() }] }).profile[0].id, 'athlete');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hardlopen-test-'));
  const store = createStore(dir);
  const snap = await store.sync({ profile: [{ id: 'athlete', updatedAt: Date.now(), raceDistance: 10000, raceTime: 2700 }] });
  assert.equal(snap.profile[0].raceDistance, 10000);
  assert.equal((await createStore(dir).snapshot()).profile[0].raceTime, 2700);
});

test('belasting: sessie-RPE, ACWR en waarschuwingen', () => {
  const today = '2026-12-20';
  const at = (iso) => new Date(`${iso}T08:00:00`).getTime();
  const days = (from, n, step) => [...Array(n)].map((_, i) => ({ id: `r${from}${i}`, startedAt: at(addDays(from, i * step)), elapsed: 1800, rpe: 5 }));
  function addDays(iso, n) {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  // 4 weken lang 3× 30 min RPE 5 → stabiel
  const steady = days('2026-11-23', 12, 2);
  const s = Coach.loadSummary({ history: steady, today });
  assert.ok(s.ratio !== null);
  // Laatste week flink meer: 4× 60 min RPE 7
  const spike = [...days('2026-11-23', 9, 2), ...[14, 15, 17, 19].map((d, i) => ({ id: `s${i}`, startedAt: at(`2026-12-${d}`), elapsed: 3600, rpe: 7 }))];
  const sp = Coach.loadSummary({ history: spike, today });
  assert.ok(sp.ratio > 1.5, String(sp.ratio));
  assert.equal(sp.status, 'hoog');
  const w = Coach.warnings({ history: spike, today });
  assert.ok(w.some((x) => /belasting/.test(x.text)));
  // Te weinig historie: geen verhouding
  assert.equal(Coach.loadSummary({ history: [{ startedAt: at('2026-12-19'), elapsed: 1800, rpe: 5 }], today }).ratio, null);
  // Flinke pijn deze week
  const pain = Coach.warnings({ history: [{ startedAt: at('2026-12-18'), elapsed: 1800, painArea: 'knie', painLevel: 6 }], today });
  assert.ok(pain.some((x) => /Knie, 6\/10/i.test(x.text)));
  // Herhaalde lichte pijn op dezelfde plek
  const rep = Coach.warnings({ history: [9, 12].map((d) => ({ startedAt: at(`2026-12-${d}`), elapsed: 1800, painArea: 'kuit', painLevel: 2 })), today });
  assert.ok(rep.some((x) => /Kuit: 2×/.test(x.text)));
});

test('schema op maat volgt de Souplessemethode: 2× per week, herstel over dezelfde afstand, wedstrijd', () => {
  const weeks = Coach.generatePlan({ goalDistance: 10000, goalDate: '2027-03-21', startDate: '2026-12-08', vdot: 38.3, planId: 'plan-t' });
  assert.equal(weeks.length, 15);
  assert.deepEqual([...new Set(weeks.map((w) => w.phase))], ['base', 'build', 'peak', 'taper']);
  assert.ok(weeks[3].recovery && weeks[7].recovery);
  assert.ok(weeks[3].minutes < weeks[1].minutes, 'herstelweek is lichter dan dezelfde soort week ervoor');
  assert.ok(weeks.slice(0, -1).every((w) => w.sessions.length <= 2), 'standaard 2 trainingen per week');
  const last = weeks[weeks.length - 1];
  const race = last.sessions[last.sessions.length - 1];
  assert.equal(race.date, '2027-03-21');
  assert.match(race.name, /Wedstrijd/);
  assert.ok(!last.sessions.some((s) => s.date === '2027-03-20'), 'rustdag voor de wedstrijd');
  const trainings = Coach.planToTrainings(weeks);
  assert.ok(trainings.every((t) => t.planId === 'plan-t' && t.plannedDates.length === 1));
  assert.ok(trainings.every((t) => t.plannedDates[0] >= '2026-12-08'));
  for (const target of ['sp200', 'sp400', 'sp800']) assert.ok(trainings.some((t) => Workout.flatten(t).some((s) => s.target === target)), target);
  assert.ok(trainings.some((t) => /Wisselduurloop/.test(t.name)));
  assert.ok(!trainings.some((t) => /Lange duurloop|Drempel/.test(t.name)), 'geen lange langzame duurloop');
  for (const t of trainings) {
    assert.ok(Workout.totalDuration(t) <= 90 * 60 || /Wedstrijd/.test(t.name), `${t.name} max 1,5 uur`);
    // Souplesse-kern: herstel over dezelfde afstand als het interval.
    for (const item of t.items.filter((i) => i.type === 'repeat' && i.steps[0].distance)) {
      const [fast, ...rest] = item.steps;
      assert.equal(rest[rest.length - 1].distance, Math.min(fast.distance, 800), t.name);
      assert.equal(rest.reduce((sum, s) => sum + s.duration, 0), Workout.souplesseRecoverySeconds(fast.distance), t.name);
    }
  }
  // 400 m-tempo uit VDOT 38,3 (~51:50 op 10 km): tussen 10 en 5 km-tempo -> ~2 min per 400 m
  const s400 = trainings.flatMap((t) => Workout.flatten(t)).find((s) => s.target === 'sp400');
  assert.ok(s400.duration >= 110 && s400.duration <= 130, `400 m in ${s400.duration} s`);
  // Standaard di + za
  const dows = new Set(trainings.slice(0, 4).map((t) => new Date(`${t.plannedDates[0]}T00:00:00Z`).getUTCDay()));
  assert.deepEqual([...dows].sort(), [2, 6]);
  assert.throws(() => Coach.generatePlan({ goalDistance: 10000, goalDate: '2026-12-20', startDate: '2026-12-08' }), /4 weken/);
  assert.throws(() => Coach.generatePlan({ goalDistance: 42195, goalDate: '2027-06-01', startDate: '2026-12-08' }), /halve marathon/);
  for (const g of [5000, 21098]) {
    for (const days of [2, 3]) {
      const w = Coach.generatePlan({ goalDistance: g, goalDate: '2027-04-11', startDate: '2026-12-08', daysPerWeek: days, planId: 'p' });
      assert.ok(w.slice(0, -1).every((x) => x.sessions.length <= days));
      assert.ok(Coach.planToTrainings(w).length > 0);
    }
  }
});

test('Souplesse-tempo\'s uit de VDOT', () => {
  const p = Zones.souplessePaces(38.3);
  assert.ok(p.sp200[1] < p.sp400[1] && p.sp400[1] < p.sp800[0], 'sneller naarmate korter');
  assert.ok(Zones.trainingPaces(38.3).sp400, 'ook via trainingPaces (doeltempo per stap)');
  assert.equal(Zones.souplessePaces(null), null);
});
