// Pure helpers for changelog fragments and semantic versions. No dependencies, no I/O.
// A fragment is changes/<name>.md with YAML-like front matter holding one field: bump.

export const BUMPS = ['patch', 'minor', 'major']

/** Paths whose change counts as an app change and therefore needs a fragment. */
const APP_PATHS = [
  /^backend\/(app|bootstrap|config|database|lang|routes|resources|public)\//,
  /^backend\/composer\.(json|lock)$/,
  /^frontend\/(src|public)\//,
  /^frontend\/(index\.html|vite\.config\.ts)$/,
  /^frontend\/package(-lock)?\.json$/,
  // Everything that ends up in the published images.
  /^ops\/docker\//,
  /^\.dockerignore$/,
]

/** Changelog fragment path: changes/<name>.md at the top level, README excluded. */
export function isFragmentPath(path) {
  return /^changes\/(?!README\.md$)[^/]+\.md$/.test(path)
}

export function isAppPath(path) {
  return APP_PATHS.some((re) => re.test(path))
}

/**
 * Parses a fragment. Throws with a readable message when it is malformed.
 * @returns {{ name: string, bump: 'patch'|'minor'|'major', body: string }}
 */
export function parseFragment(name, text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text)
  if (!match) {
    throw new Error(`${name}: front matter ontbreekt (verwacht '---', 'bump: patch|minor|major', '---')`)
  }
  const fields = Object.fromEntries(
    match[1]
      .split(/\r?\n/)
      .filter((line) => line.trim() !== '')
      .map((line) => {
        const i = line.indexOf(':')
        return i === -1 ? [line.trim(), ''] : [line.slice(0, i).trim(), line.slice(i + 1).trim()]
      }),
  )
  const unknown = Object.keys(fields).filter((key) => key !== 'bump')
  if (unknown.length > 0) {
    throw new Error(`${name}: onbekend veld '${unknown.join("', '")}'`)
  }
  if (!BUMPS.includes(fields.bump)) {
    throw new Error(`${name}: bump moet patch, minor of major zijn, niet '${fields.bump ?? ''}'`)
  }
  const body = match[2].trim()
  if (body === '') {
    throw new Error(`${name}: omschrijving ontbreekt`)
  }
  return { name, bump: fields.bump, body }
}

export function highestBump(fragments) {
  return fragments.reduce(
    (best, f) => (BUMPS.indexOf(f.bump) > BUMPS.indexOf(best) ? f.bump : best),
    fragments.length > 0 ? 'patch' : null,
  )
}

export function parseVersion(text) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(text.trim())
  if (!match) throw new Error(`Ongeldige versie '${text}'`)
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) }
}

export function formatVersion(v) {
  return `${v.major}.${v.minor}.${v.patch}`
}

export function bumpVersion(version, bump) {
  const v = parseVersion(version)
  if (bump === 'major') return formatVersion({ major: v.major + 1, minor: 0, patch: 0 })
  if (bump === 'minor') return formatVersion({ major: v.major, minor: v.minor + 1, patch: 0 })
  if (bump === 'patch') return formatVersion({ major: v.major, minor: v.minor, patch: v.patch + 1 })
  throw new Error(`Onbekende bump '${bump}'`)
}

export function compareVersions(a, b) {
  const x = parseVersion(a)
  const y = parseVersion(b)
  return x.major - y.major || x.minor - y.minor || x.patch - y.patch
}

/** Release notes in Dutch, grouped by impact, fragments in name order. */
export function releaseNotes(version, fragments) {
  const sections = [
    ['major', 'Ingrijpende wijzigingen'],
    ['minor', 'Nieuw'],
    ['patch', 'Verbeteringen en fixes'],
  ]
  const sorted = [...fragments].sort((a, b) => a.name.localeCompare(b.name))
  const parts = [`## ${version}`]
  for (const [bump, title] of sections) {
    const items = sorted.filter((f) => f.bump === bump)
    if (items.length > 0) {
      parts.push(`### ${title}`, items.map((f) => `- ${f.body.replace(/\n+/g, ' ')}`).join('\n'))
    }
  }
  return parts.join('\n\n') + '\n'
}
