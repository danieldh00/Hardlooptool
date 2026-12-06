const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { encodeWorkoutFile, PROEF_PLANS } = require('../src/workoutFile');
const { createApp } = require('../src/server');

const UUID = 'ABCDEF01-2345-4789-8ABC-DEF012345678';

// Minimale protobuf-lezer, los van de schrijver in src/, zodat de test de
// structuur onafhankelijk controleert.
function fields(buf) {
  const out = [];
  let i = 0;
  const readVarint = () => {
    let value = 0;
    let factor = 1;
    for (;;) {
      const byte = buf[i++];
      value += (byte & 0x7f) * factor;
      factor *= 0x80;
      if (byte < 0x80) return value;
    }
  };
  while (i < buf.length) {
    const key = readVarint();
    const field = Math.floor(key / 8);
    const wire = key % 8;
    if (wire === 0) out.push({ field, value: readVarint() });
    else if (wire === 1) {
      out.push({ field, value: buf.readDoubleLE(i) });
      i += 8;
    } else if (wire === 2) {
      const len = readVarint();
      out.push({ field, value: buf.subarray(i, i + len) });
      i += len;
    } else throw new Error(`onverwacht wire-type ${wire}`);
  }
  return out;
}

const one = (list, field) => list.find((f) => f.field === field)?.value;
const all = (list, field) => list.filter((f) => f.field === field).map((f) => f.value);

function goalOf(stepBytes) {
  const goal = fields(one(fields(stepBytes), 1));
  const type = one(goal, 1);
  if (type === 4) return { open: true };
  const q = fields(one(goal, type === 3 ? 4 : 2));
  assert.equal(one(q, 1), 1); // meter resp. seconde
  return type === 3 ? { meters: one(q, 2) } : { seconds: one(q, 2) };
}

test('korte proef komt byte voor byte overeen met de met de hand uitgeschreven indeling', () => {
  const q100 = '0801' + '11' + '0000000000005940'; // Quantity: meter, 100.0
  const step = '0a0f' + '0803' + '220b' + q100; // Step { Goal { afstand } }
  const block = '0a15' + '0801' + '1211' + step + '0a15' + '0802' + '1211' + step + '1002';
  const name = Buffer.from('Proef kort 2x100 m').toString('hex');
  const workout = '0825' + '1003' + '1a12' + name + '2a30' + block;
  const expected = '4a24' + Buffer.from(UUID).toString('hex') + '5a4a' + workout + 'c03e01' + 'd03e05';
  assert.equal(encodeWorkoutFile(PROEF_PLANS.kort, { uuid: UUID }).toString('hex'), expected);
});

test('6x400 m: warming-up, herhaalblok op afstand en cooling-down', () => {
  const file = fields(encodeWorkoutFile(PROEF_PLANS['6x400']));
  assert.deepEqual(file.map((f) => f.field), [9, 11, 1000, 1002]);
  assert.match(one(file, 9).toString(), /^[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/);
  assert.equal(one(file, 1000), 1);
  assert.equal(one(file, 1002), 5);

  const workout = fields(one(file, 11));
  assert.equal(one(workout, 1), 37); // hardlopen
  assert.equal(one(workout, 2), 3); // buiten
  assert.equal(one(workout, 3).toString(), 'Proef 6x400 m');
  assert.deepEqual(goalOf(one(workout, 4)), { open: true });
  assert.deepEqual(goalOf(one(workout, 6)), { open: true });

  const blocks = all(workout, 5).map(fields);
  assert.equal(blocks.length, 1);
  assert.equal(one(blocks[0], 2), 6);
  const steps = all(blocks[0], 1).map(fields);
  assert.deepEqual(steps.map((s) => [one(s, 1), goalOf(one(s, 2))]), [[1, { meters: 400 }], [2, { meters: 200 }]]);
});

test('tijdsdoel, vast UUID per inhoud en afwijzen van ongeldige invoer', () => {
  const plan = { name: ' Tijd ', blocks: [{ steps: [{ purpose: 'work', goal: { seconds: 90 } }] }] };
  const a = encodeWorkoutFile(plan);
  assert.deepEqual(a, encodeWorkoutFile(plan));
  assert.notDeepEqual(one(fields(a), 9), one(fields(encodeWorkoutFile(PROEF_PLANS.kort)), 9));
  const workout = fields(one(fields(a), 11));
  assert.equal(one(workout, 3).toString(), 'Tijd');
  const block = fields(one(workout, 5));
  assert.equal(one(block, 2), 1);
  assert.deepEqual(goalOf(one(fields(one(block, 1)), 2)), { seconds: 90 });

  const bad = [
    {},
    { name: 'x', blocks: [] },
    { name: 'x', blocks: [{ steps: [] }] },
    { name: 'x', blocks: [{ times: 0, steps: [{ purpose: 'work', goal: { meters: 100 } }] }] },
    { name: 'x', blocks: [{ steps: [{ purpose: 'sprint', goal: { meters: 100 } }] }] },
    { name: 'x', blocks: [{ steps: [{ purpose: 'work', goal: { meters: -5 } }] }] },
    { name: 'x', blocks: [{ steps: [{ purpose: 'work', goal: {} }] }] },
  ];
  for (const plan of bad) assert.throws(() => encodeWorkoutFile(plan), { status: 400 });
});

test('proefbestand via de API: alleen na inlog, als download met .workout-naam', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hardlopen-test-'));
  const app = createApp({ dataDir, accessCode: 'geheim', secret: 'x'.repeat(64) });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(`${base}/api/proef/kort.workout`)).status, 401);
    const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: 'geheim' }) });
    const headers = { Cookie: login.headers.get('set-cookie').split(';')[0] };

    const res = await fetch(`${base}/api/proef/6x400.workout`, { headers });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/octet-stream');
    assert.match(res.headers.get('content-disposition'), /filename="proef-6x400\.workout"/);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), encodeWorkoutFile(PROEF_PLANS['6x400']));

    assert.equal((await fetch(`${base}/api/proef/bestaat-niet.workout`, { headers })).status, 404);
    assert.equal((await fetch(`${base}/api/proef/__proto__.workout`, { headers })).status, 404);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
