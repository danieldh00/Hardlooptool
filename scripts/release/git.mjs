// Git queries used by the release scripts. Read-only.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { isFragmentPath, parseFragment } from './lib.mjs'

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

/** Latest release tag (vX.Y.Z) reachable from HEAD, or null before the first release. */
export function lastReleaseTag(cwd) {
  try {
    return git(['describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*.[0-9]*.[0-9]*', 'HEAD'], cwd)
  } catch {
    return null
  }
}

/** Files changed between the merge base of `base` and HEAD, optionally limited by --diff-filter. */
export function changedFiles(base, cwd, filter) {
  const out = git(['diff', '--name-only', '--no-renames', ...(filter ? [`--diff-filter=${filter}`] : []), `${base}...HEAD`], cwd)
  return out === '' ? [] : out.split('\n')
}

/** Fragment paths added after `ref` (all current fragments when ref is null). */
export function fragmentPathsSince(ref, cwd) {
  const out = ref
    ? git(['diff', '--name-only', '--no-renames', '--diff-filter=A', ref, 'HEAD', '--', ':(glob)changes/*.md'], cwd)
    : git(['ls-files', '--', ':(glob)changes/*.md'], cwd)
  return out === '' ? [] : out.split('\n').filter(isFragmentPath)
}

export function readFragments(paths, cwd) {
  return paths.map((path) => parseFragment(path, readFileSync(join(cwd, path), 'utf8')))
}
