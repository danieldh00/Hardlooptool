import { computed, ref, watch, type ComputedRef, type Ref } from 'vue'

import { fetchActivityDetail } from '@/api/activities'
import type { PersonWorkoutDetail } from '@/api/people'
import { athleteSex, estimatedMaxHr } from '@/composables/useAthlete'
import type { Streams } from '@/domain/analysis'
import { allWorkouts, profile } from '@/domain/app-data'
import { track } from '@/domain/storage'
import { duoSteps, heartOnClock, repeatsOf, trainedTogether, type HeartPoint } from '@/domain/together'
import type { Run } from '@/domain/types'

export interface Person {
  name: string
  sex: 'm' | 'f'
  streams: Streams
  startedAt: number
  points: HeartPoint[]
  heartMax: number | null
  /** What to say when there is no judgement for this person. */
  missing: string
}

const NO_HEART = 'Er is te weinig hartslag gemeten om dit te bepalen.'

/** The training of the other person next to one from the Apple Watch: who is who, and both on one clock. */
export function useTogether(workout: Ref<PersonWorkoutDetail | null>) {
  const otherStreams = ref<Streams | null>(null)
  const loading = ref(false)

  const other = computed<Run | null>(() => {
    track()
    const mine = workout.value
    return mine ? trainedTogether(mine, allWorkouts()) : null
  })

  // The heart rate of the other is extra: without it the numbers still stand next to each other.
  watch(() => other.value?.activity?.id, async (id) => {
    otherStreams.value = null
    loading.value = Boolean(id)
    if (!id) return
    let found: Streams | null = null
    try {
      found = (await fetchActivityDetail(id)).streams ?? null
    } catch {
      found = null
    }
    if (other.value?.activity?.id !== id) return
    otherStreams.value = found
    loading.value = false
  }, { immediate: true })

  const names = computed<[string, string]>(() => (workout.value?.own ? ['De ander', 'Jij'] : ['Jij', workout.value?.person ?? '']))
  const zero = computed(() => Math.min(workout.value?.startedAt ?? 0, other.value?.activity?.startedAt ?? Infinity))

  /** The one of the app first, then the one with the Watch. Null unless both have a heart rate. */
  const people: ComputedRef<[Person, Person] | null> = computed(() => {
    const [mine, activity, streams] = [workout.value, other.value?.activity, otherStreams.value]
    if (!mine || !activity || !streams) return null
    // The shared profile is of the one who trains with the app (ADR 0027).
    const otherMax = profile().maxHr ?? (mine.own ? null : estimatedMaxHr())
    const sexOf = (athlete: 'male' | 'female' | null | undefined): 'm' | 'f' => (athlete === 'female' ? 'f' : 'm')
    const first: Person = {
      name: names.value[0],
      sex: mine.own ? sexOf(mine.otherAthlete) : athleteSex.value,
      streams,
      startedAt: activity.startedAt,
      points: heartOnClock(streams, activity.startedAt, zero.value),
      heartMax: otherMax,
      missing: otherMax ? NO_HEART : 'De maximale hartslag is nog niet bekend. Vul hem in bij Coach.',
    }
    const max = mine.heartMax ?? null
    const second: Person = {
      name: names.value[1],
      sex: sexOf(mine.athlete),
      streams: mine.streams,
      startedAt: mine.startedAt,
      points: heartOnClock(mine.streams, mine.startedAt, zero.value),
      heartMax: max,
      missing: max ? NO_HEART : mine.own ? 'Vul je geboortejaar in bij Meer, Jouw atleet. Daaruit volgt je maximale hartslag.' : `Het geboortejaar van ${mine.person} is nog niet ingevuld. Dat kan in het eigen account, bij Meer, Jouw atleet.`,
    }
    return first.points.length > 1 && second.points.length > 1 ? [first, second] : null
  })

  const steps = computed(() => (other.value?.duo === 'fast' && other.value.stepLog ? duoSteps(other.value.stepLog, zero.value) : []))
  const repeats = computed(() => (people.value ? repeatsOf(steps.value, people.value.map((person) => heartOnClock(person.streams, person.startedAt, zero.value, Infinity))) : []))
  const end = computed(() => Math.max(1, ...(people.value ?? []).map((person) => (person.startedAt - zero.value) / 1000 + (person.streams.t[person.streams.t.length - 1] ?? 0))))

  return { other, loading, names, zero, people, steps, repeats, end }
}
