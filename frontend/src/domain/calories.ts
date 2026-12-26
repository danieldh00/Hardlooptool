import { sportOf, type SportKind } from './sport'
import type { Run } from './types'

/**
 * Calories of a training. What Garmin or Strava reports goes first; otherwise an estimate from body weight, time and speed with
 * the MET values of the 2024 Adult Compendium of Physical Activities (1 MET = 1 kcal per kg per hour).
 */
export interface Calories {
  kcal: number
  estimated: boolean
}

/** Speed in km/h and its MET, slow to fast; between two points we draw a straight line. */
const BY_SPEED: Partial<Record<SportKind, [number, number][]>> = {
  run: [[5, 3.3], [6.6, 6.5], [7.3, 7.8], [8.2, 8.5], [9.1, 9], [9.9, 9.3], [10.8, 10.5], [11.3, 11], [12.1, 11.8], [12.9, 12], [13.8, 12.5], [14.5, 13], [16.1, 14.8], [17.7, 16.8], [19.3, 18.5]],
  ride: [[8.9, 3.5], [15.1, 5.8], [17.6, 6.8], [20.8, 8], [24.1, 10], [28.2, 12], [32.2, 16.8]],
  walk: [[2.4, 2.3], [3.5, 2.8], [4, 3], [5, 3.8], [6, 4.8], [6.8, 5.5], [7.6, 7], [8.4, 8.5]],
  swim: [[2.1, 5.8], [2.7, 8], [4.1, 10.5], [4.9, 14.5]],
}
/** Without a distance, and for sports where speed says little. */
const GENERAL: Record<SportKind, number> = { run: 7.5, ride: 7, swim: 5.8, walk: 3.5, hike: 5.3, strength: 3.5, mobility: 2.3, other: 3.8 }

export function metOf(sport: SportKind, kmh: number | null): number {
  const table = BY_SPEED[sport]
  if (!table || !kmh) return GENERAL[sport]
  let before = table[0] as [number, number]
  if (kmh <= before[0]) return before[1]
  for (const point of table) {
    if (kmh <= point[0]) return before[1] + ((kmh - before[0]) / (point[0] - before[0])) * (point[1] - before[1])
    before = point
  }
  return before[1]
}

/** Null when the source has nothing and the weight is unknown. */
export function caloriesOf(run: Run, weightKg: number | null | undefined): Calories | null {
  const measured = run.activity?.calories
  if (measured) return { kcal: measured, estimated: false }
  const seconds = run.activity?.movingTime || run.elapsed
  if (!weightKg || seconds < 60) return null
  const meters = run.activity?.distance ?? run.distance ?? 0
  const met = metOf(sportOf(run), meters ? (meters / seconds) * 3.6 : null)
  return { kcal: Math.max(10, Math.round((met * weightKg * seconds) / 36_000) * 10), estimated: true }
}
