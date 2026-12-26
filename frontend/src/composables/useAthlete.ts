import { computed } from 'vue'

import { saveAthlete, savePhysique, type Athlete, type Physique } from '@/api/auth'
import { caloriesOf, type Calories } from '@/domain/calories'
import { isCompanion } from '@/domain/companion'
import type { Run } from '@/domain/types'
import { patchUser, session } from '@/session'
import type { Stature } from '@/studio/stature'

/** Which athlete to draw. Stored with the account, so it is asked once and follows the user to every device. */
export const athleteSex = computed<'m' | 'f'>(() => (session.user?.athlete === 'female' ? 'f' : 'm'))

/** True for a signed-in user who has not picked an athlete yet. */
export const athleteUnknown = computed(() => session.user !== null && session.user.athlete === null)

const metres = (cm: number | null | undefined): number | null => (cm ? cm / 100 : null)

/** Height and inseam in metres, for the build of the athlete. */
export const athleteStature = computed<Stature>(() => ({ tall: metres(session.user?.heightCm), inseam: metres(session.user?.inseamCm) }))

/** Calories of a training for this user; null when Strava has none and the weight is unknown, or for the second runner (not the weight of this account). */
export const calories = (run: Run): Calories | null => isCompanion(run) ? null : caloriesOf(run, session.user?.weightKg)

/** "ca. 410 kcal" for an estimate, "412 kcal" from Strava. */
export function caloriesText(run: Run): string {
  const found = calories(run)
  return found ? `${found.estimated ? 'ca. ' : ''}${found.kcal.toLocaleString('nl-NL')} kcal` : ''
}

/** True for a user with an athlete but without a height (not for a backend that does not know the field yet). */
export const heightUnknown = computed(() => Boolean(session.user?.athlete) && session.user?.heightCm === null)

/** Estimated maximum heart rate for the age (Tanaka 2001: 208 - 0.7 x age). Null without a year of birth. */
export function estimatedMaxHr(year = new Date().getFullYear()): number | null {
  const born = session.user?.birthYear
  return born ? Math.round(208 - 0.7 * (year - born)) : null
}

export async function chooseAthlete(athlete: Athlete): Promise<void> {
  await saveAthlete(athlete)
  patchUser({ athlete })
}

export async function changePhysique(changes: Partial<Physique>): Promise<void> {
  const { heightCm = null, inseamCm = null, birthYear = null, weightKg = null } = session.user ?? {}
  const physique = { heightCm, inseamCm, birthYear, weightKg, ...changes }
  await savePhysique(physique)
  patchUser(physique)
}
