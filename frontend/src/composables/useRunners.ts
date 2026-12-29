import { computed } from 'vue'

import { currentVdot, profile, saveProfile } from '@/domain/app-data'
import type { DuoRole } from '@/domain/duo'
import { lineFor, roleOf } from '@/domain/duo-plan'
import { Store, track } from '@/domain/storage'
import type { Runners } from '@/domain/types'
import type { Training } from '@/domain/workout'
import * as Zones from '@/domain/zones'
import { session } from '@/session'

/** Who run the schema together. Filled in once by one of them; the shared profile brings it to both phones. */
export const runners = computed<Runners | null>(() => {
  track()
  return profile().runners ?? null
})

export const runnerNames = computed<Record<DuoRole, string>>(() => ({ fast: runners.value?.fast || 'Snelste', steady: runners.value?.steady || 'Rustigste' }))

/** Whose phone this is: chosen on this phone, else the account that is signed in. */
export const duoRole = computed<DuoRole | null>(() => {
  track()
  return Store.settings().duoRole ?? roleOf(session.user?.name, runners.value)
})

/** Level per runner. The race of the profile is the one of the fastest. */
export function runnerVdot(role: DuoRole): number | null {
  track()
  if (role === 'fast') return currentVdot()
  // Until it is filled in for both, the time typed on this phone counts.
  const time = runners.value?.steadyTime ?? Store.settings().duoRaceTime
  return time ? Zones.vdotFromRace(5000, time) : null
}

/** What each of the two does in this training, the fastest first. */
export const runnerLines = (training: Pick<Training, 'items'>): { role: DuoRole; name: string; does: string; then: string }[] =>
  (['fast', 'steady'] as const).map((role) => ({ role, name: runnerNames.value[role], ...lineFor(training, role, runnerVdot(role)) }))

/** `other`: who is the fastest, when that is known. */
export function saveRunners(steady: string, steadyTime: number | null, other: string | null = null): void {
  const own = session.user?.name ?? null
  // Filled in by the steadier runner: keep the name of the other.
  const fast = other ?? (own !== null && roleOf(own, { fast: null, steady, steadyTime }) === 'fast' ? own : (runners.value?.fast ?? null))
  saveProfile({ runners: { fast, steady, steadyTime } })
}
