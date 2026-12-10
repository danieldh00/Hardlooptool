#!/usr/bin/env node
// CI check "version-must-increase" for a pull request.
// Usage: node scripts/release/check.mjs <base-ref>
// Fails when app code changed without a new fragment in changes/, when a fragment is malformed,
// or when the version computed from the pending fragments is not higher than the last release.
import { bumpVersion, compareVersions, highestBump, isAppPath, isFragmentPath } from './lib.mjs'
import { changedFiles, fragmentPathsSince, lastReleaseTag, readFragments } from './git.mjs'

const base = process.argv[2]
if (!base) {
  console.error('Gebruik: check.mjs <base-ref>')
  process.exit(2)
}
const cwd = process.cwd()

try {
  const changed = changedFiles(base, cwd)
  const appChanges = changed.filter(isAppPath)
  const newFragments = changedFiles(base, cwd, 'A').filter(isFragmentPath)

  const tag = lastReleaseTag(cwd)
  const current = tag ? tag.slice(1) : '0.0.0'
  const pending = readFragments(fragmentPathsSince(tag, cwd), cwd)
  // Validate new fragments that are not pending, e.g. a path that already existed at the tag (deleted and re-added).
  readFragments(newFragments.filter((p) => !pending.some((f) => f.name === p)), cwd)

  if (appChanges.length > 0 && newFragments.length === 0) {
    console.error('App-code gewijzigd zonder fragment in changes/. Voeg changes/<naam>.md toe:')
    console.error('---\nbump: patch|minor|major\n---\n\nKorte omschrijving voor de releasenotes.')
    console.error(`Gewijzigde app-bestanden:\n  ${appChanges.join('\n  ')}`)
    process.exit(1)
  }

  const bump = highestBump(pending)
  const next = bump ? bumpVersion(current, bump) : current
  // Also catches a "new" fragment whose path already existed at the last tag (deleted and re-added): it is not pending.
  if (appChanges.length > 0 && compareVersions(next, current) <= 0) {
    console.error(`Versie ${next} is niet hoger dan de laatste release ${current}.`)
    process.exit(1)
  }
  console.log(`Laatste release: ${current}. Versie na merge: ${next} (${pending.length} fragment(en)).`)
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
}
