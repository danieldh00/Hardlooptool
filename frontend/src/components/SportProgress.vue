<script setup lang="ts">
import { computed, ref } from 'vue'

import LineChart from '@/components/LineChart.vue'
import { allWorkouts, formatDate, isoDay, speedText } from '@/domain/app-data'
import { hasDistance, SPORT_COLORS, type SportKind } from '@/domain/sport'
import { sportProgress, type SportBest } from '@/domain/sport-progress'
import { Store, track } from '@/domain/storage'
import { exerciseProgress, formatKg, formatSet, type ExerciseProgress } from '@/domain/strength'
import { formatDistance } from '@/domain/workout'

/** Progress in a sport besides running: this year, bests, months and, for strength, every exercise. */
const props = defineProps<{ sport: SportKind }>()
const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']

const data = computed(() => {
  track()
  return sportProgress(allWorkouts(), props.sport, isoDay())
})
const distance = computed(() => hasDistance(props.sport) && data.value.year.km >= 1)
const whole = (value: number): string => Math.round(value).toLocaleString('nl-NL')
const time = (minutes: number): string => (minutes < 60 ? `${whole(minutes)} min` : `${String(Math.floor(minutes / 60))} u ${String(Math.floor(minutes % 60)).padStart(2, '0')}`)
const amount = (item: { km: number; minutes: number }): string => (distance.value ? `${whole(item.km)} km` : time(item.minutes))

const compared = computed(() => {
  const { year, before } = data.value
  if (!before) return null
  const now = distance.value ? year.km : year.minutes
  const then = distance.value ? before.km : before.minutes
  if (then <= 0) return null
  const part = Math.round((now / then - 1) * 100)
  return part === 0 ? 'Evenveel als vorig jaar op deze dag.' : `${String(Math.abs(part))}% ${part > 0 ? 'meer' : 'minder'} dan vorig jaar op deze dag.`
})
const most = computed(() => Math.max(1, ...data.value.months.map((month) => (distance.value ? month.km : month.minutes))))

const BEST: Record<SportBest['kind'], string> = { far: 'Verste', long: 'Langste', fast: 'Snelste gemiddelde', high: 'Meeste hoogtemeters' }
function bestText(best: SportBest): string {
  if (best.kind === 'far') return formatDistance(Math.round(best.value))
  if (best.kind === 'long') return time(best.value / 60)
  if (best.kind === 'high') return `${whole(best.value)} m`
  return speedText(props.sport, best.value)
}

const exercises = computed(() => {
  track()
  return props.sport === 'strength' ? exerciseProgress(Store.history.all()) : []
})
const open = ref<string | null>(null)
const shown = computed(() => exercises.value.find((item) => item.exercise === open.value) ?? exercises.value[0] ?? null)
const strengthMonths = (item: ExerciseProgress): { month: string; value: number | null }[] =>
  data.value.months.map(({ month }) => {
    const values = item.points.filter((point) => isoDay(new Date(point.at)).startsWith(month)).map((point) => point.value)
    return { month, value: values.length > 0 ? Math.max(...values) : null }
  })
const strengthValue = computed(() => (value: number): string => (shown.value?.weighted ? `${whole(value)} kg` : `${whole(value)} x`))
</script>

<template>
  <div
    class="sport-progress"
    :style="{ '--c': SPORT_COLORS[sport] }"
  >
    <section v-if="shown">
      <h3>Je oefeningen</h3>
      <ul class="lifts">
        <li
          v-for="item in exercises"
          :key="item.exercise"
        >
          <button
            type="button"
            :aria-pressed="item === shown"
            @click="open = item.exercise"
          >
            <span>{{ item.exercise }}</span>
            <strong>{{ item.best.set.kg === null ? `${item.best.set.reps} keer` : formatKg(item.best.set.kg) }}</strong>
            <small>Beste set: {{ formatSet(item.best.set) }}, {{ formatDate(item.best.at) }}</small>
          </button>
        </li>
      </ul>
      <h4>{{ shown.exercise }} per maand</h4>
      <LineChart
        :points="strengthMonths(shown)"
        :format="strengthValue"
        :label="`${shown.exercise}: beste set per maand`"
      />
      <p>
        {{ shown.weighted ? 'Geschat gewicht dat je één keer kunt tillen, uit je beste set.' : 'Meeste herhalingen in één set.' }}
        Laatste keer: {{ shown.last.sets.map(formatSet).join(', ') }}.
      </p>
    </section>
    <section v-else-if="sport === 'strength'">
      <h3>Nog geen sets</h3>
      <p>Start een krachttraining en bewaar per oefening je herhalingen en gewicht. Achteraf invullen kan met het potlood in je geschiedenis.</p>
    </section>

    <section>
      <h3>{{ data.year.count }} {{ data.year.count === 1 ? 'training' : 'trainingen' }}, {{ time(data.year.minutes) }} dit jaar</h3>
      <p v-if="compared">
        {{ compared }}
      </p>
      <div class="month-bars">
        <div
          v-for="month in data.months"
          :key="month.month"
        >
          <b>{{ month.count > 0 ? (distance ? whole(month.km) : time(month.minutes)) : '' }}</b>
          <i :style="{ height: `${((distance ? month.km : month.minutes) / most) * 100}%` }" />
          <span>{{ MONTHS[Number(month.month.slice(5)) - 1] }}</span>
        </div>
      </div>
      <p>{{ distance ? 'Kilometers' : 'Tijd' }} per maand. Dit jaar samen {{ amount(data.year) }}.</p>
    </section>

    <section v-if="data.bests.length > 0">
      <h3>Je beste</h3>
      <ul class="bests">
        <li
          v-for="best in data.bests"
          :key="best.kind"
        >
          <span>{{ BEST[best.kind] }}</span>
          <strong>{{ bestText(best) }}</strong>
          <small>{{ best.workout.name }}, {{ formatDate(best.workout.startedAt) }}</small>
        </li>
      </ul>
    </section>

    <section v-if="distance">
      <h3>Gemiddelde snelheid</h3>
      <LineChart
        :points="data.months.map((month) => ({ month: month.month, value: month.speed }))"
        :format="(speed) => speedText(sport, speed).split(' ')[0] ?? ''"
        label="Gemiddelde snelheid per maand"
      />
    </section>
  </div>
</template>
