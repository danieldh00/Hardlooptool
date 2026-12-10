import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { RULES } from '../guard.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const guard = join(here, '..', 'guard.mjs');

/** @param {object} payload */
function run(payload) {
  return spawnSync('node', [guard], { input: JSON.stringify(payload), encoding: 'utf8', env: { ...process.env, OTHER_PROJECT_NAMES: '' } });
}

test('every rule in rules/ is registered and has its own test file', () => {
  const ruleFiles = readdirSync(join(here, '..', 'rules')).filter((f) => f.endsWith('.mjs'));
  assert.equal(RULES.length, ruleFiles.length);
  const tests = new Set(readdirSync(here));
  for (const file of ruleFiles) assert.ok(tests.has(file.replace('.mjs', '.test.mjs')), `missing test for ${file}`);
});

test('exits 2 with a reason when a rule blocks', () => {
  const result = run({ tool_name: 'Bash', tool_input: { command: 'pkill -f php' }, cwd: here });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /pkill-f/);
});

test('exits 0 silently when nothing blocks', () => {
  const result = run({ tool_name: 'Bash', tool_input: { command: 'ls' }, cwd: here });
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
});
