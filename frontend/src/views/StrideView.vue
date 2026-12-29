<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'

import { fetchActivityDetail } from '@/api/activities'
import AppButton from '@/components/ui/AppButton.vue'
import ListRow from '@/components/ui/ListRow.vue'
import { athleteSex, athleteStature } from '@/composables/useAthlete'
import { useMetronome } from '@/composables/useMetronome'
import { formatDate } from '@/domain/app-data'
import { sportFromProvider } from '@/domain/sport'
import { stepAdvice, stepStats, type StepStats } from '@/domain/steps'
import { Store, track } from '@/domain/storage'
import type { Activity } from '@/domain/types'
import { formRows, type MetricRow } from '@/domain/watch-metrics'
import { formatDuration } from '@/domain/workout'
import { loadFigure } from '@/studio/figure'
import { fitCanvas, runLoop } from '@/studio/scene'
import { createStride, type StrideGoal } from '@/studio/stride'

/** "Pas": the athlete runs with the steps per minute and step length the watch measured, next to the advice. */
interface Session {
  id: string
  name: string
  date: string
  startedAt: number
  walking: boolean
  stats: StepStats | null
  /** Power and form; steps and step length are already on the screen. */
  form: MetricRow[]
}

const SHOWN = 6
const sessions = ref<Session[]>([])
const loading = ref(true)
const failed = ref(false)
const picked = ref('')
const advised = ref(false)
const slow = ref(false)
const metronome = useMetronome()
const canvas = useTemplateRef('canvas')
const beat = useTemplateRef<HTMLElement>('beat')

/**
 * The latest runs and walks with steps. Not every watch sends its steps along, so the last ones with an average
 * cadence are used, however old. Before the server has filled that field: simply the latest ones.
 */
const walks = computed(() => {
  track()
  return Store.activities
    .all()
    .filter((activity) => activity.source !== 'health' && activity.detail !== 'none' && ['run', 'walk', 'hike'].includes(sportFromProvider(activity.sport ?? 'Run')))
    .sort((a, b) => b.startedAt - a.startedAt)
})
const recent = computed(() => {
  const measured = walks.value.filter((activity) => (activity.avgCadence ?? 0) > 0)
  return (measured.length ? measured : walks.value).slice(0, SHOWN)
})
/** Set when newer sessions exist but came in without steps: the numbers on screen are then from an older day. */
const outdated = computed(() => {
  const newest = sessions.value[0]
  const later = newest ? walks.value.filter((activity) => activity.startedAt > newest.startedAt).length : 0
  return newest && later >= SHOWN ? newest.date : null
})

const formOf = (activity: Activity): MetricRow[] => formRows(activity).filter((row) => !['Stappen per minuut', 'Paslengte'].includes(row.label))

const session = computed(() => sessions.value.find((item) => item.id === picked.value) ?? null)
const stats = computed(() => session.value?.stats ?? null)
const advice = computed(() => (stats.value ? stepAdvice(stats.value, session.value?.walking ?? false, athleteStature.value.tall) : null))
const hasGoal = computed(() => advice.value !== null && advice.value.cadence !== stats.value?.cadence)
const shown = computed(() => {
  if (!stats.value || !advice.value) return null
  const source = advised.value ? advice.value : stats.value
  return { cadence: source.cadence, length: source.length, pace: formatDuration(Math.round(1000 / ((source.cadence * source.length) / 60))) }
})
const goal = computed<StrideGoal>(() => ({
  cadence: shown.value?.cadence ?? 170,
  length: shown.value?.length ?? 1,
  walking: session.value?.walking ?? false,
  overstride: hasGoal.value && !advised.value,
}))
const bars = computed(() => {
  const values = stats.value?.perKm ?? []
  if (values.length < 2 || !advice.value) return null
  const low = Math.min(...values, advice.value.cadence) - 6
  const high = Math.max(...values, advice.value.cadence) + 3
  const height = (value: number): number => ((value - low) / (high - low)) * 100
  return { items: values.map((value) => ({ value, height: height(value) })), goal: hasGoal.value ? height(advice.value.cadence) : null, label: `Stappen per minuut per kilometer: ${values.join(', ')}` }
})

let ticket = 0
async function load(): Promise<void> {
  const mine = ++ticket
  const results = await Promise.all(
    recent.value.map(async (activity): Promise<Session | 'error'> => {
      const walking = sportFromProvider(activity.sport ?? 'Run') !== 'run'
      try {
        const { streams } = await fetchActivityDetail(activity.id)
        return { id: activity.id, name: activity.name, date: formatDate(activity.startedAt), startedAt: activity.startedAt, walking, stats: streams ? stepStats(streams, walking) : null, form: formOf(activity) }
      } catch {
        return 'error'
      }
    }),
  )
  if (mine !== ticket) return
  sessions.value = results.filter((result): result is Session => result !== 'error' && result.stats !== null)
  failed.value = sessions.value.length === 0 && results.includes('error')
  if (!session.value) picked.value = sessions.value[0]?.id ?? ''
  loading.value = false
}
// Compare ids: a background sync hands out new objects for the same activities.
watch(() => recent.value.map((activity) => activity.id).join(), load, { immediate: true })
watch(picked, () => {
  advised.value = false
  metronome.stop()
})

const stride = createStride(goal.value)
let stop: (() => void) | undefined
onMounted(() => {
  void loadFigure()
  stop = runLoop((dt, quality, still) => {
    if (!canvas.value) return
    const c = fitCanvas(canvas.value, quality)
    if (!c) return
    stride.scene.sex = athleteSex.value
    stride.stature = athleteStature.value
    stride.draw(c, canvas.value.clientWidth, canvas.value.clientHeight, goal.value, dt, slow.value, still)
    if (beat.value) beat.value.style.transform = `scale(${1 + stride.pulse * 0.9})`
  })
})
onBeforeUnmount(() => stop?.())

function toggleBeat(): void {
  if (metronome.playing.value) metronome.stop()
  else if (advice.value) metronome.start(advice.value.cadence)
}
</script>

<template>
  <div class="stride">
    <div
      class="stride-scene"
      data-layout-ignore
    >
      <canvas
        ref="canvas"
        role="img"
        aria-label="Atleet die loopt met jouw stappen per minuut en staplengte"
      />
      <div
        v-if="shown"
        class="stride-numbers"
      >
        <p class="stride-main">
          <strong>{{ shown.cadence }}</strong>
          <span><i ref="beat" />stappen per minuut</span>
        </p>
      </div>
    </div>
    <div
      v-if="session && advice && stats"
      class="stride-info"
    >
      <div
        v-if="hasGoal"
        class="stride-switch"
        role="group"
        aria-label="Vergelijk"
      >
        <button
          type="button"
          :aria-pressed="!advised"
          @click="advised = false"
        >
          {{ outdated ? 'Zo liep je toen' : 'Zo loop je nu' }}
        </button>
        <button
          type="button"
          :aria-pressed="advised"
          @click="advised = true"
        >
          Zo is het advies
        </button>
      </div>
      <p
        v-if="outdated"
        class="stride-outdated"
      >
        Gemeten op {{ outdated }}. Daarna kwamen er geen stappen meer mee.
      </p>
      <h1>{{ advice.title }}</h1>
      <p>{{ advice.text }}</p>
      <div class="stride-actions">
        <AppButton
          variant="primary"
          @click="toggleBeat"
        >
          {{ metronome.playing.value ? 'Stop de maat' : `Maat van ${String(advice.cadence)}` }}
        </AppButton>
      </div>
      <details class="more">
        <summary>Meer over je pas</summary>
        <dl
          v-if="shown"
          class="stride-facts"
        >
          <div><dt>Per stap</dt><dd>{{ shown.length.toFixed(2).replace('.', ',') }} m</dd></div>
          <div><dt>Per kilometer</dt><dd>{{ shown.pace }}</dd></div>
          <div
            v-for="row in session.form"
            :key="row.label"
          >
            <dt>{{ row.label }}</dt><dd>{{ row.value }}</dd>
          </div>
        </dl>
        <ListRow
          v-model="slow"
          type="checkbox"
          label="Vertraagd bekijken"
        />
      <section v-if="bars">
        <h2>Per kilometer</h2>
        <div
          class="stride-bars"
          role="img"
          :aria-label="bars.label"
        >
          <i
            v-for="(bar, index) in bars.items"
            :key="index"
            :style="{ height: `${String(bar.height)}%` }"
          ><b v-if="bars.items.length <= 10">{{ bar.value }}</b></i>
          <em
            v-if="bars.goal !== null"
            :style="{ bottom: `${String(bars.goal)}%` }"
          ><span>advies {{ advice.cadence }}</span></em>
        </div>
      </section>
      <section>
        <h2>Gemeten trainingen</h2>
        <div class="stride-sessions">
          <button
            v-for="item in sessions"
            :key="item.id"
            type="button"
            :aria-pressed="item.id === picked"
            @click="picked = item.id"
          >
            <span><strong>{{ item.name }}</strong>{{ item.date }}</span><b>{{ item.stats?.cadence }}</b>
          </button>
        </div>
      </section>
      </details>
    </div>
    <div
      v-else
      class="stride-info"
    >
      <h1>{{ loading ? 'Stappen ophalen' : failed ? 'Ophalen lukt nu niet' : 'Nog geen stappen gemeten' }}</h1>
      <p v-if="loading">
        De app leest de cadans uit je laatste trainingen.
      </p>
      <p v-else-if="failed">
        De stappen van je trainingen zijn nu niet op te halen. Probeer het straks opnieuw.
      </p>
      <template v-else>
        <p>Je trainingen kwamen binnen zonder stappen: niet elk horloge stuurt die mee. Zodra er een training met stappen binnenkomt, zie je hier je stappen per minuut, je staplengte en advies.</p>
        <AppButton to="/settings/garmin">
          Garmin bekijken
        </AppButton>
      </template>
    </div>
  </div>
</template>
