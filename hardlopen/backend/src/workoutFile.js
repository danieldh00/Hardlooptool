// PROEF: maakt Apple `.workout`-bestanden (WorkoutKit "custom workout").
// Open je zo'n bestand op de iPhone, dan toont iOS een voorbeeld en zet het
// de training in de Workout-app op de Apple Watch (Workout > Aangepast). De
// Watch leidt dan zelf door de intervallen, op GPS-afstand, met tik en
// melding bij elke overgang.
//
// Apple documenteert dit formaat niet. Het is binaire protobuf; de indeling
// hieronder is overgenomen uit het open-source project workoutgen (MIT,
// github.com/ayaanh03/workoutgen, FORMAT.md), dat hem heeft afgeleid uit
// echte exports. Een iOS-update kan dit breken: alleen wat daar tegen een
// echte export is gecontroleerd wordt hier ondersteund (buiten hardlopen,
// doel op tijd/afstand/open, zonder alerts). Al het andere geeft een fout
// in plaats van een gok.
//
//   Bestand       9 string plan-UUID (hoofdletters), 11 Workout,
//                 1000 varint = 1, 1002 varint = 5 (vaste versiemarkeringen)
//   Workout       1 varint activiteit (37 = hardlopen), 2 varint locatie
//                 (3 = buiten), 3 string naam, 4 Step warming-up,
//                 5 Block (herhaald), 6 Step cooling-down
//   Block         1 IntervalStep (herhaald), 2 varint aantal herhalingen
//   IntervalStep  1 varint doel (1 = inspanning, 2 = herstel), 2 Step
//   Step          1 Goal
//   Goal          1 varint type (1 = tijd, 3 = afstand, 4 = open),
//                 2 Quantity tijd (eenheid 1 = seconden),
//                 4 Quantity afstand (eenheid 1 = meter)
//   Quantity      1 varint eenheid, 2 double waarde
'use strict';

const crypto = require('crypto');

const ACTIVITY_RUNNING = 37;
const LOCATION_OUTDOOR = 3;
const PURPOSE = { work: 1, recovery: 2 };
const GOAL = { time: 1, distance: 3, open: 4 };
const UNIT_SECONDS = 1;
const UNIT_METERS = 1;

const LIMITS = { nameLength: 80, maxBlocks: 50, maxSteps: 20, maxRepeat: 99, maxMeters: 100000, maxSeconds: 8 * 3600 };

function invalid(message) {
  const err = new Error(message);
  err.status = 400;
  err.code = 'invalid_workout';
  return err;
}

// --- protobuf-schrijver (alleen wat dit formaat nodig heeft) ---------------

function varint(n) {
  const out = [];
  let rest = n;
  while (rest > 0x7f) {
    out.push((rest % 0x80) | 0x80);
    rest = Math.floor(rest / 0x80);
  }
  out.push(rest);
  return Buffer.from(out);
}

function fVarint(field, n) {
  return Buffer.concat([varint(field * 8), varint(n)]);
}

function fDouble(field, x) {
  const value = Buffer.alloc(8);
  value.writeDoubleLE(x);
  return Buffer.concat([varint(field * 8 + 1), value]);
}

function fBytes(field, data) {
  const bytes = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
  return Buffer.concat([varint(field * 8 + 2), varint(bytes.length), bytes]);
}

// --- model -> bytes ---------------------------------------------------------

function quantity(unit, value) {
  return Buffer.concat([fVarint(1, unit), fDouble(2, value)]);
}

function positive(value, max, what) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || n > max) throw invalid(`Ongeldige ${what}: ${value}`);
  return n;
}

// Doel van een stap: { meters: 400 }, { seconds: 90 } of { open: true }.
function encodeGoal(goal) {
  if (!goal || typeof goal !== 'object') throw invalid('Een stap heeft een doel nodig');
  if (goal.open === true) return fVarint(1, GOAL.open);
  if (goal.meters != null) {
    return Buffer.concat([fVarint(1, GOAL.distance), fBytes(4, quantity(UNIT_METERS, positive(goal.meters, LIMITS.maxMeters, 'afstand')))]);
  }
  if (goal.seconds != null) {
    return Buffer.concat([fVarint(1, GOAL.time), fBytes(2, quantity(UNIT_SECONDS, positive(goal.seconds, LIMITS.maxSeconds, 'tijd')))]);
  }
  throw invalid('Een doel is een afstand (meters), een tijd (seconds) of open');
}

function encodeStep(goal) {
  return fBytes(1, encodeGoal(goal));
}

function encodeBlock(block) {
  if (!block || !Array.isArray(block.steps) || block.steps.length === 0) throw invalid('Een blok heeft minstens één stap nodig');
  if (block.steps.length > LIMITS.maxSteps) throw invalid(`Maximaal ${LIMITS.maxSteps} stappen per blok`);
  const times = block.times == null ? 1 : Number(block.times);
  if (!Number.isInteger(times) || times < 1 || times > LIMITS.maxRepeat) throw invalid(`Herhalen kan 1 tot ${LIMITS.maxRepeat} keer`);
  const steps = block.steps.map((step) => {
    const purpose = PURPOSE[step && step.purpose];
    if (!purpose) throw invalid(`Onbekend soort stap: ${step && step.purpose}`);
    return fBytes(1, Buffer.concat([fVarint(1, purpose), fBytes(2, encodeStep(step.goal))]));
  });
  return Buffer.concat([...steps, fVarint(2, times)]);
}

// Dezelfde training geeft steeds hetzelfde UUID, zodat opnieuw downloaden
// geen tweede plan oplevert. Vorm van een v4-UUID, zoals echte exports.
function planUuid(workoutBytes) {
  const hash = crypto.createHash('sha256').update(workoutBytes).digest();
  const b = Buffer.from(hash.subarray(0, 16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = b.toString('hex').toUpperCase();
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// plan = { name, warmup?: doel, blocks: [{ times?, steps: [{ purpose:
// 'work' | 'recovery', goal: doel }] }], cooldown?: doel }
function encodeWorkoutFile(plan, { uuid } = {}) {
  if (!plan || typeof plan !== 'object') throw invalid('Ongeldige training');
  const name = String(plan.name == null ? '' : plan.name).replace(/\s+/g, ' ').trim().slice(0, LIMITS.nameLength);
  if (!name) throw invalid('Geef de training een naam');
  if (!Array.isArray(plan.blocks) || plan.blocks.length === 0) throw invalid('Een training heeft minstens één blok nodig');
  if (plan.blocks.length > LIMITS.maxBlocks) throw invalid(`Maximaal ${LIMITS.maxBlocks} blokken per training`);

  const parts = [fVarint(1, ACTIVITY_RUNNING), fVarint(2, LOCATION_OUTDOOR), fBytes(3, name)];
  if (plan.warmup) parts.push(fBytes(4, encodeStep(plan.warmup)));
  for (const block of plan.blocks) parts.push(fBytes(5, encodeBlock(block)));
  if (plan.cooldown) parts.push(fBytes(6, encodeStep(plan.cooldown)));
  const workout = Buffer.concat(parts);

  return Buffer.concat([fBytes(9, (uuid || planUuid(workout)).toUpperCase()), fBytes(11, workout), fVarint(1000, 1), fVarint(1002, 5)]);
}

// Vaste proeftrainingen om de route op een echte iPhone + Watch te testen.
// `kort` is bedoeld om in vijf minuten wandelend te controleren of het
// bestand opent en of de Watch bij elke 100 m een tik geeft.
const PROEF_PLANS = {
  kort: {
    name: 'Proef kort 2x100 m',
    blocks: [{ times: 2, steps: [{ purpose: 'work', goal: { meters: 100 } }, { purpose: 'recovery', goal: { meters: 100 } }] }],
  },
  '6x400': {
    name: 'Proef 6x400 m',
    warmup: { open: true },
    blocks: [{ times: 6, steps: [{ purpose: 'work', goal: { meters: 400 } }, { purpose: 'recovery', goal: { meters: 200 } }] }],
    cooldown: { open: true },
  },
};

module.exports = { encodeWorkoutFile, PROEF_PLANS };
