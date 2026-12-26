import { computed } from 'vue'

import { profile } from '@/domain/app-data'
import type { HeartLimits } from '@/domain/condition'
import { sessions } from '@/domain/sessions'
import { SPORTS } from '@/domain/sport'
import { Store, track } from '@/domain/storage'

/** All trainings of every sport, oldest first, shared by the screens that look across them. */
export const allSessions = computed(() => {
  track()
  return sessions(Store.history.all(), Store.activities.all())
})

export const sportsDone = computed(() => SPORTS.filter((sport) => allSessions.value.some((session) => session.sport === sport)))

export const heartLimits = computed<HeartLimits | null>(() => {
  track()
  const { maxHr, restHr } = profile()
  return maxHr && restHr ? { max: maxHr, rest: restHr } : null
})
