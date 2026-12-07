// Bewaakt afspraken die niet in de code zelf af te dwingen zijn (zie CLAUDE.md).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { APP_SHELL_FILES } = require('../src/server');
const { PRESETS, PROGRAMS, RETIRED_PRESETS } = require('../../frontend/js/workout.js');

const FRONTEND = path.join(__dirname, '..', '..', 'frontend');
const read = (f) => fs.readFileSync(path.join(FRONTEND, f), 'utf8');

test('elk js-bestand staat in index.html, APP_SHELL_FILES en SHELL_FILES', () => {
  const onDisk = fs.readdirSync(path.join(FRONTEND, 'js')).filter((f) => f.endsWith('.js')).map((f) => `js/${f}`).sort();
  const inHtml = [...read('index.html').matchAll(/<script src="(js\/[^"]+)"/g)].map((m) => m[1]).sort();
  const inServer = APP_SHELL_FILES.filter((f) => f.startsWith('js/')).sort();
  const swList = read('sw.js').match(/const SHELL_FILES = \[([\s\S]*?)\]/);
  assert.ok(swList, 'SHELL_FILES niet gevonden in sw.js');
  const inSw = [...swList[1].matchAll(/'\.\/(js\/[^']+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(inHtml, onDisk, 'index.html <script>-tags wijken af van frontend/js/');
  assert.deepEqual(inServer, onDisk, 'APP_SHELL_FILES (server.js) wijkt af van frontend/js/');
  assert.deepEqual(inSw, onDisk, 'SHELL_FILES (sw.js) wijkt af van frontend/js/');
});

test('elk frontend-script is geldig JavaScript (anders blijft de app op "Laden…" hangen)', () => {
  const vm = require('vm');
  const files = [...fs.readdirSync(path.join(FRONTEND, 'js')).filter((f) => f.endsWith('.js')).map((f) => `js/${f}`), 'sw.js'];
  for (const file of files) {
    assert.doesNotThrow(() => new vm.Script(read(file), { filename: file }), `${file} bevat een syntaxfout`);
  }
});

test('presetIds zijn uniek en bestaande presetIds verdwijnen nooit', () => {
  // Uit een schema gehaalde trainingen staan in RETIRED_PRESETS en blijven vindbaar.
  const ids = [...PRESETS.map((p) => p.presetId), ...PROGRAMS.flatMap((p) => p.trainings.map((t) => t.presetId)), ...RETIRED_PRESETS.map((t) => t.presetId)];
  assert.equal(new Set(ids).size, ids.length, 'dubbele presetId');
  // Voortgang hangt aan trainingId = 'preset-<presetId>': hernoemen of
  // verwijderen wist de voortgang van de gebruiker. Nieuwe id's horen in
  // known-preset-ids.json erbij te komen; er gaat er nooit een uit.
  const known = JSON.parse(fs.readFileSync(path.join(__dirname, 'known-preset-ids.json'), 'utf8'));
  const missing = known.filter((id) => !ids.includes(id));
  assert.deepEqual(missing, [], 'presetId hernoemd of verwijderd');
});

test('schematrainingen hebben notes (summary is optioneel, valt terug op notes)', () => {
  for (const program of PROGRAMS) {
    for (const t of program.trainings) {
      assert.ok(t.notes, `${t.presetId} mist notes`);
    }
  }
});
