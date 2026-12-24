/** Sports the app knows. Values are stored in saved data: never rename them (mirror of backend App\Support\Sport). */
export const SPORTS = ['run', 'ride', 'swim', 'walk', 'hike', 'strength', 'mobility', 'other'] as const
export type SportKind = (typeof SPORTS)[number]

export const SPORT_NAMES: Record<SportKind, string> = { run: 'Hardlopen', ride: 'Fietsen', swim: 'Zwemmen', walk: 'Wandelen', hike: 'Hiken', strength: 'Kracht', mobility: 'Mobiliteit', other: 'Overig' }
export const SPORT_COLORS: Record<SportKind, string> = { run: '#ff6b4a', ride: '#ffdc2e', swim: '#4aa8ff', walk: '#9fd356', hike: '#4fc79a', strength: '#5ff0d0', mobility: '#f7b2c4', other: '#b8c4d2' }
/** Sports where distance means something. */
export const hasDistance = (sport: SportKind): boolean => sport !== 'strength' && sport !== 'mobility'

export function isSport(value: unknown): value is SportKind {
  return typeof value === 'string' && (SPORTS as readonly string[]).includes(value)
}

/** A record without a sport is a run (data from before the field existed). */
export function sportOf(record: { sport?: string | null }): SportKind {
  return isSport(record.sport) ? record.sport : 'run'
}

/** Maps a Strava sport_type or Garmin activity type to a sport; same rules as the backend. */
export function sportFromProvider(name: string | null | undefined): SportKind {
  const key = (name ?? '').replace(/[^A-Za-z]/g, '').toLowerCase()
  if (key.includes('running') || ['run', 'trailrun', 'virtualrun'].includes(key)) return 'run'
  if (key.includes('ride') || key.includes('cycling') || key.includes('biking')) return 'ride'
  if (key.includes('swim')) return 'swim'
  if (['walk', 'walking', 'casualwalking', 'speedwalking'].includes(key)) return 'walk'
  if (['hike', 'hiking'].includes(key)) return 'hike'
  if (['weighttraining', 'crossfit', 'strengthtraining', 'hiit', 'highintensityintervaltraining'].includes(key)) return 'strength'
  if (['yoga', 'pilates', 'stretching', 'mobility'].includes(key)) return 'mobility'
  return 'other'
}
