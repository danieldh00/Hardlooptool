import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../rules/server-commands.mjs';
import { bash } from './helpers.mjs';

test('blocks ad-hoc server access', () => {
  for (const cmd of [
    'ssh beheer@server',
    'scp dump.sql server:/tmp',
    'rsync -av dist/ server:/srv/app',
    'DOCKER_HOST=ssh://server docker ps',
    'docker -H ssh://server ps',
    'docker --context prod compose up -d',
    'docker context use prod',
    'ansible-playbook site.yml',
    'cd ops && ssh server uptime',
  ]) {
    assert.notEqual(check(bash(cmd)), null, cmd);
  }
});

test('allows local docker, rsync and git', () => {
  for (const cmd of ['docker compose -f ops/compose.yml config', 'rsync -a src/ /tmp/src', 'git push -u origin feature', 'grep ssh docs/WERKWIJZE.md']) {
    assert.equal(check(bash(cmd)), null, cmd);
  }
});
