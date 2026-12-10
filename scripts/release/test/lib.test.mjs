import assert from 'node:assert/strict'
import { test } from 'node:test'

import { bumpVersion, compareVersions, highestBump, isAppPath, isFragmentPath, parseFragment, releaseNotes } from '../lib.mjs'

test('parseFragment reads bump and body', () => {
  assert.deepEqual(parseFragment('changes/a.md', '---\nbump: minor\n---\n\nNieuwe functie.\n'), {
    name: 'changes/a.md',
    bump: 'minor',
    body: 'Nieuwe functie.',
  })
})

test('parseFragment rejects missing front matter, bad bump, unknown field and empty body', () => {
  assert.throws(() => parseFragment('x.md', 'Geen front matter'), /front matter ontbreekt/)
  assert.throws(() => parseFragment('x.md', '---\nbump: huge\n---\nTekst'), /bump moet/)
  assert.throws(() => parseFragment('x.md', '---\nbump: patch\nversion: 2\n---\nTekst'), /onbekend veld/)
  assert.throws(() => parseFragment('x.md', '---\nbump: patch\n---\n\n'), /omschrijving ontbreekt/)
})

test('highestBump picks the largest bump, null for none', () => {
  assert.equal(highestBump([]), null)
  assert.equal(highestBump([{ bump: 'patch' }, { bump: 'major' }, { bump: 'minor' }]), 'major')
})

test('bumpVersion and compareVersions follow semver', () => {
  assert.equal(bumpVersion('0.0.0', 'minor'), '0.1.0')
  assert.equal(bumpVersion('1.2.3', 'patch'), '1.2.4')
  assert.equal(bumpVersion('v1.2.3', 'major'), '2.0.0')
  assert.ok(compareVersions('1.10.0', '1.9.9') > 0)
  assert.equal(compareVersions('1.0.0', 'v1.0.0'), 0)
})

test('isAppPath distinguishes app code from tests, docs and CI', () => {
  assert.ok(isAppPath('backend/app/Domains/Status/StatusController.php'))
  assert.ok(isAppPath('frontend/src/main.ts'))
  assert.ok(isAppPath('backend/composer.lock'))
  assert.ok(isAppPath('ops/docker/web/Caddyfile'))
  assert.ok(isAppPath('ops/docker/app/entrypoint.sh'))
  assert.ok(isAppPath('.dockerignore'))
  assert.ok(!isAppPath('ops/servertaken/0002-stack-bijwerken.sh'))
  assert.ok(!isAppPath('backend/tests/Unit/X.php'))
  assert.ok(!isAppPath('docs/STAND.md'))
  assert.ok(!isAppPath('.github/workflows/ci.yml'))
})

test('releaseNotes groups by impact', () => {
  const notes = releaseNotes('1.1.0', [
    { name: 'changes/b.md', bump: 'patch', body: 'Fix.' },
    { name: 'changes/a.md', bump: 'minor', body: 'Nieuw scherm.' },
  ])
  assert.equal(notes, '## 1.1.0\n\n### Nieuw\n\n- Nieuw scherm.\n\n### Verbeteringen en fixes\n\n- Fix.\n')
})

test('isFragmentPath accepts top-level fragments only, not the README', () => {
  assert.equal(isFragmentPath('changes/foo.md'), true)
  assert.equal(isFragmentPath('changes/README.md'), false)
  assert.equal(isFragmentPath('changes/sub/foo.md'), false)
})
