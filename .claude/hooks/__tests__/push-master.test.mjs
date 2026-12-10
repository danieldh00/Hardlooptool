import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../rules/push-master.mjs';
import { bash, git, makeRepo } from './helpers.mjs';

test('blocks explicit pushes to master or main', () => {
  const dir = makeRepo();
  for (const cmd of [
    'git push origin master',
    'git push -u origin HEAD:master',
    'git push origin feature:refs/heads/master',
    'git push --force origin +master',
    'git -C . push origin main',
    'git push --all origin',
    'git push --mirror',
    'git fetch && git push origin master',
  ]) {
    assert.notEqual(check(bash(cmd, dir)), null, cmd);
  }
});

test('blocks a bare push while on master', () => {
  const dir = makeRepo();
  git(['checkout', '-q', 'master'], dir);
  assert.notEqual(check(bash('git push', dir)), null);
  assert.notEqual(check(bash('git push origin', dir)), null);
});

test('allows pushing a feature branch', () => {
  const dir = makeRepo();
  for (const cmd of ['git push -u origin feature', 'git push', 'git push origin HEAD:feature', 'git push origin --delete old-master-copy']) {
    assert.equal(check(bash(cmd, dir)), null, cmd);
  }
});
