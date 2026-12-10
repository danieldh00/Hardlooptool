#!/usr/bin/env node
// Computes the next release on master from fragments added since the last tag.
// Usage: node scripts/release/release.mjs <notes-file>
// Writes the release notes to <notes-file> and prints `version=X.Y.Z` (empty when nothing to release),
// which the release workflow appends to $GITHUB_OUTPUT. It never edits files in the repository.
import { writeFileSync } from 'node:fs'

import { bumpVersion, highestBump, releaseNotes } from './lib.mjs'
import { fragmentPathsSince, lastReleaseTag, readFragments } from './git.mjs'

const notesFile = process.argv[2]
if (!notesFile) {
  console.error('Gebruik: release.mjs <notes-file>')
  process.exit(2)
}
const cwd = process.cwd()
const tag = lastReleaseTag(cwd)
const fragments = readFragments(fragmentPathsSince(tag, cwd), cwd)
const bump = highestBump(fragments)

if (!bump) {
  console.log('version=')
} else {
  const version = bumpVersion(tag ? tag.slice(1) : '0.0.0', bump)
  writeFileSync(notesFile, releaseNotes(version, fragments))
  console.log(`version=${version}`)
}
