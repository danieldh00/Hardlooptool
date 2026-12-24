import { computed } from 'vue'

import { saveAthlete, type Athlete } from '@/api/auth'
import { session, setAthlete } from '@/session'

/** Which athlete to draw. Stored with the account, so it is asked once and follows the user to every device. */
export const athleteSex = computed<'m' | 'f'>(() => (session.user?.athlete === 'female' ? 'f' : 'm'))

/** True for a signed-in user who has not picked an athlete yet. */
export const athleteUnknown = computed(() => session.user !== null && session.user.athlete === null)

export async function chooseAthlete(athlete: Athlete): Promise<void> {
  await saveAthlete(athlete)
  setAthlete(athlete)
}
