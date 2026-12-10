import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { check } from '../rules/version-files.mjs';
import { bash, edit, makeRepo } from './helpers.mjs';

test('blocks editing VERSION and CHANGELOG.md in the repo root', () => {
  const dir = makeRepo({ VERSION: '0.1.0\n', 'CHANGELOG.md': '# Changelog\n' });
  for (const tool of ['Edit', 'Write', 'MultiEdit']) {
    assert.notEqual(check(edit(tool, { file_path: join(dir, 'VERSION') }, dir)), null, tool);
    assert.notEqual(check(edit(tool, { file_path: join(dir, 'CHANGELOG.md') }, dir)), null, tool);
  }
});

test('blocks shell writes to the generated files', () => {
  const dir = makeRepo({ VERSION: '0.1.0\n', 'CHANGELOG.md': '# Changelog\n' });
  for (const cmd of [
    'echo 0.2.0 > VERSION',
    'printf x >> CHANGELOG.md',
    "sed -i 's/0.1/0.2/' VERSION",
    'rm CHANGELOG.md',
    'git rm VERSION',
    'echo x | tee CHANGELOG.md',
    'npm version patch',
  ]) {
    assert.notEqual(check(bash(cmd, dir)), null, cmd);
  }
});

test('blocks manual tags and releases', () => {
  const dir = makeRepo();
  for (const cmd of [
    'git tag v1.2.3',
    'git tag -a v1.2.3 -m release',
    'git tag -d v1.2.3',
    'git push origin v1.2.3',
    'git push --tags',
    'git push origin refs/tags/v1.0.0',
    'gh release create v1.2.3',
    'gh api repos/o/r/releases -f tag_name=v1.2.3',
    'gh api -X POST repos/o/r/git/refs/tags -f ref=refs/tags/v1',
  ]) {
    assert.notEqual(check(bash(cmd, dir)), null, cmd);
  }
});

test('allows listing tags and releases', () => {
  const dir = makeRepo();
  for (const cmd of ['git tag', 'git tag -l "v*"', 'git tag --sort=-v:refname', 'gh release list', 'gh api repos/o/r/releases', 'git push -u origin feature']) {
    assert.equal(check(bash(cmd, dir)), null, cmd);
  }
});

test('allows reading them and editing other files', () => {
  const dir = makeRepo({ VERSION: '0.1.0\n' });
  for (const cmd of ['cat VERSION', 'git diff CHANGELOG.md', 'echo x > changes/mijn-wijziging.md']) {
    assert.equal(check(bash(cmd, dir)), null, cmd);
  }
  assert.equal(check(edit('Write', { file_path: join(dir, 'changes', 'x.md') }, dir)), null);
  assert.equal(check(edit('Read', { file_path: join(dir, 'VERSION') }, dir)), null);
  assert.equal(check(edit('Edit', { file_path: join(dir, 'docs', 'CHANGELOG.md') }, dir)), null);
});
