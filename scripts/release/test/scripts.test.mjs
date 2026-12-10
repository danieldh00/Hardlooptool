// Runs check.mjs and release.mjs against a throwaway git repository.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const checkScript = join(here, '..', 'check.mjs')
const releaseScript = join(here, '..', 'release.mjs')

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'release-test-'))
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'master')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'Test')
  git('config', 'commit.gpgsign', 'false')
  git('config', 'tag.gpgsign', 'false')
  const write = (path, text) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  const commit = (message) => {
    git('add', '-A')
    git('commit', '-q', '-m', message)
  }
  write('README.md', 'x')
  commit('init')
  return { dir, git, write, commit }
}

const run = (script, args, cwd) => spawnSync('node', [script, ...args], { cwd, encoding: 'utf8' })

test('check fails when app code changes without a fragment', () => {
  const r = repo()
  r.git('checkout', '-q', '-b', 'feature')
  r.write('backend/app/Foo.php', '<?php')
  r.commit('app change')
  const result = run(checkScript, ['master'], r.dir)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /zonder fragment/)
})

test('check passes with a fragment and reports the next version', () => {
  const r = repo()
  r.git('tag', 'v1.2.3')
  r.git('checkout', '-q', '-b', 'feature')
  r.write('backend/app/Foo.php', '<?php')
  r.write('changes/foo.md', '---\nbump: minor\n---\n\nFoo toegevoegd.\n')
  r.commit('app change with fragment')
  const result = run(checkScript, ['master'], r.dir)
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /Versie na merge: 1\.3\.0/)
})

test('check fails when only an existing fragment is edited', () => {
  const r = repo()
  r.write('changes/old.md', '---\nbump: patch\n---\n\nOud.\n')
  r.commit('old fragment')
  r.git('tag', 'v1.0.0')
  r.git('checkout', '-q', '-b', 'feature')
  r.write('backend/app/Foo.php', '<?php')
  r.write('changes/old.md', '---\nbump: patch\n---\n\nOud, aangepast.\n')
  r.commit('app change, edited old fragment')
  const result = run(checkScript, ['master'], r.dir)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /zonder fragment/)
})

test('check fails when the only new fragment re-adds a path that existed at the last tag', () => {
  const r = repo()
  r.write('changes/old.md', '---\nbump: patch\n---\n\nOud.\n')
  r.commit('old fragment')
  r.git('tag', 'v1.0.0')
  r.git('rm', '-q', 'changes/old.md')
  r.commit('remove old fragment')
  r.git('checkout', '-q', '-b', 'feature')
  r.write('backend/app/Foo.php', '<?php')
  r.write('changes/old.md', '---\nbump: minor\n---\n\nOpnieuw.\n')
  r.commit('app change, re-added fragment')
  const result = run(checkScript, ['master'], r.dir)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /niet hoger/)
})

test('check passes for docs-only changes without a fragment', () => {
  const r = repo()
  r.git('checkout', '-q', '-b', 'docs')
  r.write('docs/STAND.md', 'stand')
  r.commit('docs')
  assert.equal(run(checkScript, ['master'], r.dir).status, 0)
})

test('check fails on a malformed fragment', () => {
  const r = repo()
  r.git('checkout', '-q', '-b', 'feature')
  r.write('changes/bad.md', 'geen front matter')
  r.commit('bad fragment')
  const result = run(checkScript, ['master'], r.dir)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /front matter ontbreekt/)
})

test('release computes the version from fragments since the last tag only', () => {
  const r = repo()
  r.write('changes/old.md', '---\nbump: major\n---\n\nAl uitgebracht.\n')
  r.commit('old')
  r.git('tag', 'v1.0.0')
  r.write('changes/new.md', '---\nbump: patch\n---\n\nKleine fix.\n')
  r.commit('new')
  const notes = join(r.dir, 'notes.md')
  const result = run(releaseScript, [notes], r.dir)
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stdout.trim(), 'version=1.0.1')
})

test('release outputs an empty version when nothing is pending', () => {
  const r = repo()
  r.git('tag', 'v0.1.0')
  const result = run(releaseScript, [join(r.dir, 'notes.md')], r.dir)
  assert.equal(result.stdout.trim(), 'version=')
})

test('first release starts from 0.0.0', () => {
  const r = repo()
  r.write('changes/basis.md', '---\nbump: minor\n---\n\nBasis.\n')
  r.commit('basis')
  const result = run(releaseScript, [join(r.dir, 'notes.md')], r.dir)
  assert.equal(result.stdout.trim(), 'version=0.1.0')
})
