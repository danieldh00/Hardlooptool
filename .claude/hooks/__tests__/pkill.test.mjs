import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../rules/pkill.mjs';
import { bash } from './helpers.mjs';

test('blocks pkill -f in all spellings', () => {
  for (const cmd of ['pkill -f php', 'pkill -9 -f "artisan serve"', 'pkill -fx vite', 'sudo pkill --full node', 'ls && pkill -f x']) {
    assert.notEqual(check(bash(cmd)), null, cmd);
  }
});

test('allows other process commands', () => {
  for (const cmd of ['pkill php', 'kill 1234', 'pgrep -f vite', 'echo "pkill"', 'git commit -m "no pkill here"']) {
    assert.equal(check(bash(cmd)), null, cmd);
  }
});

test('ignores non-Bash tools', () => {
  assert.equal(check({ toolName: 'Write', toolInput: { content: 'pkill -f x' }, cwd: '.', projectDir: '.' }), null);
});
