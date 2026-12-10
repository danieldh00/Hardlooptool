import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linterFor } from '../lint-file.mjs';

test('picks ESLint for frontend code and Pint for backend PHP', () => {
  assert.equal(linterFor('/repo/frontend/src/App.vue', '/repo')?.tool, 'eslint');
  assert.equal(linterFor('/repo/frontend/src/api/status.ts', '/repo')?.tool, 'eslint');
  assert.equal(linterFor('/repo/backend/app/Models/User.php', '/repo')?.tool, 'pint');
});

test('skips everything else', () => {
  for (const file of ['/repo/docs/STAND.md', '/repo/frontend/src/assets/main.css', '/repo/backend/composer.json', '/elsewhere/x.ts']) {
    assert.equal(linterFor(file, '/repo'), null, file);
  }
});
