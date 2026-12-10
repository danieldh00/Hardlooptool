import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { findProjectNames, loadProjectNames } from '../lib/project-names.mjs';
import { check } from '../rules/other-projects.mjs';
import { bash, edit, makeRepo } from './helpers.mjs';

const env = { OTHER_PROJECT_NAMES: 'Zonnepaneel, Kluswijzer' };

test('blocks names in written files, edits and commands', () => {
  const dir = makeRepo();
  assert.notEqual(check(edit('Write', { file_path: join(dir, 'a.md'), content: 'Zie ook zonnepaneel.' }, dir), env), null);
  assert.notEqual(check(edit('Edit', { file_path: join(dir, 'a.md'), new_string: 'KLUSWIJZER' }, dir), env), null);
  assert.notEqual(check(edit('MultiEdit', { file_path: 'a', edits: [{ new_string: 'kluswijzer-api' }] }, dir), env), null);
  assert.notEqual(check(bash('git commit -m "port from Kluswijzer"', dir), env), null);
});

test('matches whole words only and allows clean text', () => {
  assert.deepEqual(findProjectNames('zonnepanelen', ['zonnepaneel']), []);
  const dir = makeRepo();
  assert.equal(check(edit('Write', { file_path: 'a.md', content: 'Projecten en ideeën' }, dir), env), null);
});

test('is a no-op without a name list', () => {
  const dir = makeRepo();
  assert.equal(check(bash('echo Kluswijzer', dir), {}), null);
});

test('reads the git-ignored local list', () => {
  const dir = makeRepo({ '.claude/x': '' });
  writeFileSync(join(dir, '.claude', 'other-projects.local.txt'), '# comment\nGeheimProject\n');
  assert.deepEqual(loadProjectNames(dir, {}), ['GeheimProject']);
  assert.notEqual(check(bash('echo geheimproject', dir), {}), null);
});
