import { caloriesOf, type Calories } from '@/domain/calories'
import { isCompanion } from '@/domain/companion'
import type { Run } from '@/domain/types'
import { session } from '@/session'

/* Apart from useAthlete, because the start of the app needs that one and not this. */

/** Calories of a training for this user; null when Strava has none and the weight is unknown, or for the second runner (not the weight of this account). */
export const calories = (run: Run): Calories | null => isCompanion(run) ? null : caloriesOf(run, session.user?.weightKg)

/** "ca. 410 kcal" for an estimate, "412 kcal" from Strava. */
export function caloriesText(run: Run): string {
  const found = calories(run)
  return found ? `${found.estimated ? 'ca. ' : ''}${found.kcal.toLocaleString('nl-NL')} kcal` : ''
}
