<script setup lang="ts">
import PageHeader from '@/components/ui/PageHeader.vue'
import TogetherLink from '@/components/TogetherLink.vue'
import TrainingChart from '@/components/TrainingChart.vue'
import WatchMetrics from '@/components/WatchMetrics.vue'
import TrainingEffort from '@/components/TrainingEffort.vue'
import StatTile from '@/components/ui/StatTile.vue'
import { ask } from '@/composables/useAsk'
import { calories } from '@/composables/useCalories'
import { effortOf } from '@/studio/scene'
import AppIcon from '@/components/ui/AppIcon.vue'
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import AppButton from '@/components/ui/AppButton.vue'
import { fetchActivityDetail, type ActivityDetail } from '@/api/activities'
import { ApiError } from '@/api/errors'
import { showToast, syncNow } from '@/composables/useAppState'
import {
  activeProgramId,
  allWorkouts,
  companionRuns,
  completedPresetIds,
  currentVdot,
  formatDate,
  formatDay,
  formatTime,
  isoDay,
  kindInfo,
  ownTrainings,
  presetTrainingId,
  removeRun,
  speedText,
} from '@/domain/app-data'
import AppCard from '@/components/ui/AppCard.vue'
import ActivityMap from '@/views/route/ActivityMap.vue'
import HintText from '@/components/ui/HintText.vue'
import SelectField from '@/components/ui/SelectField.vue'
import * as Analysis from '@/domain/analysis'
import { targetOf } from '@/domain/duo'
import { sourceName } from '@/domain/source'
import { hasDistance, sportOf, type SportKind } from '@/domain/sport'
import * as Stats from '@/domain/stats'
import { Store, track } from '@/domain/storage'
import { formatSet } from '@/domain/strength'
import type { Run } from '@/domain/types'
import * as Workout from '@/domain/workout'
import * as Zones from '@/domain/zones'

const TrainingFlight = defineAsyncComponent(() => import('@/views/flight/TrainingFlight.vue'))
const TrainingPlaces = defineAsyncComponent(() => import('@/views/insight/TrainingPlaces.vue'))

/** One training of any sport: route, chart, laps and how it felt. A run also gets plan against actual, best efforts and linking to a training. */
const route = useRoute()
const router = useRouter()

const id = computed(() => (typeof route.params.id === 'string' ? route.params.id : ''))
const run = computed<Run | undefined>(() => {
  track()
  return [...allWorkouts(), ...companionRuns()].find((candidate) => candidate.id === id.value)
})
const activity = computed(() => run.value?.activity ?? null)
const sport = computed<SportKind>(() => (run.value ? sportOf(run.value) : 'run'))
const isRun = computed(() => sport.value === 'run')
/** Pace in seconds per kilometre, in the unit of the sport. */
const paceText = (pace: number): string => speedText(sport.value, 1000 / pace)

type Choice = string | null
interface Plan {
  steps: Analysis.PlanStep[]
  label: string
  stepLog?: Run['stepLog']
}
interface Group {
  label: string
  items: { value: string; label: string }[]
}

/** Planned steps of the run: the log from the app, else its training, else nothing (a watch-only run). */
function plannedStepsFor(candidate: Run): Plan | null {
  if (candidate.stepLog?.steps.length) return { steps: candidate.stepLog.steps, label: candidate.name, stepLog: candidate.stepLog }
  const trainingId = candidate.trainingId
  if (trainingId) {
    const training = trainingId.startsWith('preset-') ? Workout.findPreset(trainingId.slice(7)) : Store.trainings.get(trainingId)
    if (training) return { steps: Workout.flatten(training), label: training.name }
  }
  return null
}

const trainingsPlannedOn = (day: string) => Store.trainings.all().filter((training) => sportOf(training) === 'run' && (training.plannedDates ?? []).includes(day))

/** Choices to link a run of the watch to a training: planned that day, the followed programme and own trainings. */
function linkChoices(day: string): Group[] {
  const groups: Group[] = []
  const planned = trainingsPlannedOn(day)
  if (planned.length) groups.push({ label: `Gepland op ${formatDay(day)}`, items: planned.map((training) => ({ value: `t:${training.id}`, label: training.name })) })
  const program = Workout.PROGRAMS.find((candidate) => candidate.id === activeProgramId())
  if (program) {
    const done = completedPresetIds()
    groups.push({ label: `Mijn schema: ${program.name}`, items: program.trainings.map((training) => ({ value: `p:${training.presetId}`, label: `${done.has(presetTrainingId(training.presetId)) ? '✓ ' : ''}${training.name}` })) })
  }
  const plannedIds = new Set(planned.map((training) => training.id))
  const own = ownTrainings()
    .filter((training) => sportOf(training) === 'run' && !plannedIds.has(training.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'nl'))
  if (own.length) groups.push({ label: 'Mijn trainingen', items: own.map((training) => ({ value: `t:${training.id}`, label: training.name })) })
  return groups
}

function resolveChoice(value: Choice): { training: Workout.Training; trainingId: string; presetId?: string } | null {
  if (!value || value === 'none') return null
  if (value.startsWith('p:')) {
    const training = Workout.findPreset(value.slice(2))
    return training ? { training, trainingId: presetTrainingId(training.presetId) } : null
  }
  const training = Store.trainings.get(value.slice(2))
  if (!training) return null
  return { training, trainingId: training.fromPreset ? presetTrainingId(training.fromPreset) : training.id }
}

function defaultChoice(groups: Group[], day: string, startedAt: number): Choice {
  const pick = Stats.suggestLink({ day, startedAt, trainings: Store.trainings.all(), history: Store.history.all(), programs: Workout.PROGRAMS, activeProgram: activeProgramId() })
  if (pick && 'presetId' in pick) return `p:${pick.presetId}`
  if (pick && 'trainingId' in pick) return `t:${pick.trainingId}`
  return groups.length ? 'none' : null
}

// ---- loading ----
const loading = ref(false)
const failure = ref('')
const detail = ref<ActivityDetail | null>(null)
const choice = ref<Choice>(null)
const groups = ref<Group[]>([])
let loadedFor = ''

async function load(): Promise<void> {
  const current = run.value
  const act = current?.activity
  detail.value = null
  failure.value = ''
  loading.value = false
  loadedFor = current?.id ?? ''
  if (!current || !act) return
  loading.value = true
  const day = isoDay(new Date(current.startedAt))
  groups.value = isRun.value && !plannedStepsFor(current) ? linkChoices(day) : []
  choice.value = defaultChoice(groups.value, day, current.startedAt)
  try {
    const result = await fetchActivityDetail(act.id)
    if (loadedFor !== current.id) return
    detail.value = result
  } catch (error) {
    if (loadedFor !== current.id) return
    const status = error instanceof ApiError ? error.status : 0
    failure.value = status === 409 ? `${sourceName(act)} is niet (meer) gekoppeld; koppel opnieuw in Instellingen.` : status === 429 ? `${sourceName(act)}-limiet bereikt; probeer het over een kwartier opnieuw.` : 'Ophalen lukte niet (offline?).'
  } finally {
    // An older request that ends later says nothing about the training on the screen now.
    if (loadedFor === current.id) loading.value = false
  }
}
// Also when the training itself arrives later: on a first start the screen can be ahead of the sync.
watch([id, () => run.value?.activity?.id], () => void load(), { immediate: true })

// ---- analysis ----
const own = computed(() => (run.value ? plannedStepsFor(run.value) : null))
const streams = computed(() => detail.value?.streams ?? null)
const gpsTrack = computed(() => (streams.value?.ll && streams.value.ll.length > 1 ? streams.value.ll : null))
/** The flight needs enough of a line to look at. */
const canFly = computed(() => gpsTrack.value !== null && (activity.value?.distance ?? 0) >= 200)
const flying = ref(false)
/** Counts lost drawings: a new number starts the flight on a new canvas. */
const contexts = ref(0)
const description = computed(() => detail.value?.activity?.description ?? null)
const laps = computed(() => detail.value?.activity?.laps ?? null)
const vdot = currentVdot()
const targetFor = (step: Analysis.PlanStep): Analysis.PaceTarget | null => {
  const target = targetOf(step)
  return target && vdot ? Zones.targetPace(vdot, target) : null
}

const plan = computed<Plan | null>(() => {
  if (!isRun.value) return null
  if (own.value) return own.value
  if (choice.value && choice.value !== 'none') {
    const training = resolveChoice(choice.value)?.training
    if (training) return { steps: Workout.flatten(training), label: training.name }
  }
  return null
})

const result = computed(() => {
  const act = activity.value
  if (!streams.value || !plan.value || !act) return null
  return Analysis.analyse({ steps: plan.value.steps, streams: streams.value, laps: laps.value, stepLog: plan.value.stepLog, activityStart: act.startedAt, targetFor })
})
/** The way back: the screen this training was opened from. */
const previous: unknown = (window.history.state as { back?: unknown } | null)?.back
const origin = typeof previous === 'string' && previous.startsWith('/progress') ? { name: 'Progressie', to: previous } : { name: 'Trainingen', to: '/history' }
const efforts = computed(() => {
  if (!isRun.value) return []
  const fromServer = detail.value?.activity?.bestEfforts
  // Runs that were stored before a distance was added (the marathon) get it from their own data.
  const own: Record<string, number> = streams.value ? Analysis.bestEfforts(streams.value) : {}
  const map = { ...own, ...fromServer }
  return Object.entries(map).sort((a, b) => Number(a[0]) - Number(b[0]))
})
const sourceText = computed(() => ({ laps: 'rondes van je horloge', app: 'de stappen zoals je ze in de app liep', plan: 'het plan, vanaf de start (geschat)' })[result.value?.source ?? 'plan'])
/** Laps of exactly a kilometre are the automatic ones of the watch: the table per kilometre already shows those. */
const autoLaps = computed(() => Analysis.isAutoLaps(laps.value ?? []))
const lapRows = computed(() => (!result.value && laps.value && !(streams.value && autoLaps.value) ? laps.value : null))
const decoupling = computed(() => (isRun.value && !result.value && streams.value ? Analysis.aerobicDecoupling(streams.value) : null))
const linkedByHand = computed(() => Boolean(run.value && !run.value.fromStrava && run.value.activityId && !run.value.stepLog))

const verdictText = (verdict: Analysis.Verdict | null): string => (verdict ? { ok: 'op tempo', slow: 'te traag', fast: 'te snel' }[verdict] : '')
const targetText = (target: Analysis.PaceTarget | null): string => (target ? (target.fromDistance ? Zones.formatPace(target.slow) : Zones.formatRange([target.slow, target.fast])) : '–')

type Segment = NonNullable<typeof result.value>['segments'][number]
function stepLine(seg: Segment): string {
  const parts: string[] = []
  if (seg.step.rep) parts.push(`${String(seg.step.rep)} van ${String(seg.step.reps)}`)
  if (seg.step.distance ?? seg.distance) parts.push(`${String(seg.step.distance ?? seg.distance)} m`)
  if (seg.target) parts.push(`doel ${targetText(seg.target)}`)
  if (seg.avgHr) parts.push(`${String(seg.avgHr)} bpm${seg.hrDrop && seg.hrDrop > 0 ? `, zakte ${String(seg.hrDrop)}` : ''}`)
  return parts.join(', ')
}
/** Length of the bar of a step: the fastest step fills the row. */
const paceWidth = (pace: number | null): number => {
  const paces = (result.value?.segments ?? []).map((seg) => seg.pace).filter((value): value is number => Boolean(value))
  return pace && paces.length ? Math.round((Math.min(...paces) / pace) * 100) : 0
}

// ---- chart ----
const bands = computed(() => (result.value?.segments ?? []).map((seg) => ({ start: seg.start ?? 0, end: seg.end ?? 0, effort: 0.12 + 0.8 * effortOf(seg.step.kind as Workout.StepKind) })))
/** Moment chosen in the chart, and where that was. */
const moment = ref<number | null>(null)
const place = computed(() => (streams.value && gpsTrack.value && moment.value !== null ? (gpsTrack.value[Analysis.pointAt(streams.value, moment.value)?.index ?? -1] ?? null) : null))

// ---- link / unlink ----
function link(): void {
  const picked = resolveChoice(choice.value)
  const act = activity.value
  if (!picked || !act) return
  const saved = Store.history.put({
    trainingId: picked.trainingId,
    name: picked.training.name,
    startedAt: act.startedAt,
    elapsed: Math.min(24 * 3600, Math.round(act.movingTime || act.elapsedTime || 0)),
    planned: Workout.totalDuration(picked.training),
    completed: true,
    distance: act.distance ? Math.round(act.distance) : null,
    avgHr: act.avgHr ? Math.round(act.avgHr) : null,
    activityId: act.id,
  })
  void syncNow()
  showToast('Gekoppeld: de training telt als gedaan')
  void router.push(`/analyse/${encodeURIComponent(saved.id)}`)
}

async function unlink(): Promise<void> {
  const current = run.value
  const act = activity.value
  if (!current || !act) return
  if (!(await ask({ title: 'Koppeling weghalen?', text: 'Het loopje van je horloge blijft gewoon staan.', yes: 'Ontkoppelen', danger: true }))) return
  removeRun(current)
  void syncNow()
  showToast('Ontkoppeld')
  void router.push(`/analyse/${encodeURIComponent(act.id)}`)
}

const felt = computed(() => {
  const current = run.value
  if (!current) return ''
  return [current.rpe ? `Zwaarte ${String(current.rpe)} van 10` : '', current.painArea ? `${Stats.painLabel(current.painArea)} ${String(current.painLevel)} van 10` : ''].filter(Boolean).join(', ')
})
/** The sets of a strength training, one line per exercise. */
const sets = computed(() => {
  const lines = new Map<string, string[]>()
  for (const set of run.value?.sets ?? []) lines.set(set.exercise, [...(lines.get(set.exercise) ?? []), formatSet(set)])
  return [...lines].map(([exercise, items]) => ({ exercise, text: items.join(', ') }))
})

const tiles = computed(() => {
  const act = activity.value
  const current = run.value
  if (!current) return []
  const seconds = act?.movingTime || current.elapsed
  const meters = current.distance ?? act?.distance ?? 0
  const hr = current.avgHr ?? act?.avgHr
  const list: { value: string; unit?: string; label: string }[] = []
  if (meters) list.push({ value: (meters / 1000).toLocaleString('nl-NL', { maximumFractionDigits: 2 }), unit: 'km', label: 'Afstand' })
  list.push({ value: Workout.formatDuration(Math.round(seconds)), label: 'Tijd' })
  if (meters && seconds && hasDistance(sport.value)) {
    const [value = '', ...unit] = speedText(sport.value, meters / seconds).split(' ')
    list.push({ value, unit: unit.join(' '), label: sport.value === 'ride' ? 'Snelheid' : 'Tempo' })
  }
  if (hr) list.push({ value: String(Math.round(hr)), unit: 'bpm', label: 'Hartslag' })
  if (act?.elevation && act.elevation >= 20) list.push({ value: String(Math.round(act.elevation)), unit: 'm', label: 'Hoogtemeters' })
  const burnt = calories(current)
  if (burnt) list.push({ value: burnt.kcal.toLocaleString('nl-NL'), unit: 'kcal', label: burnt.estimated ? 'Calorieën, geschat' : `Calorieën, via ${act ? sourceName(act) : 'Strava'}` })
  return list
})
</script>

<template>
  <template v-if="!run">
    <p class="muted">
      Training niet gevonden.
    </p>
    <AppButton
      to="/history"
    >
      Terug
    </AppButton>
  </template>
  <section
    v-else
    class="analysis"
  >
    <PageHeader
      :title="run.name"
      :back="origin.name"
      :back-to="origin.to"
    />
    <p class="analysis-when muted">
      {{ formatDate(run.startedAt) }} om {{ formatTime(run.startedAt) }}
    </p>
    <div class="analysis-tiles">
      <StatTile
        v-for="tile in tiles"
        :key="tile.label"
        :value="tile.value"
        :unit="tile.unit"
        :label="tile.label"
      />
    </div>
    <TogetherLink
      v-if="activity"
      :run="run"
    />
    <AppCard
      v-if="sets.length"
      title="Sets"
    >
      <ul class="records an-sets">
        <li
          v-for="item in sets"
          :key="item.exercise"
        >
          <span>{{ item.exercise }}</span><strong>{{ item.text }}</strong>
        </li>
      </ul>
    </AppCard>
    <AppCard v-if="!activity && isRun">
      <p class="small">
        Voor de analyse per stap is per-seconde data nodig. Koppel Garmin of Strava (Instellingen) en loop met je horloge mee; bij dit loopje is nog geen activiteit gevonden binnen 20 minuten van de start.
      </p>
    </AppCard>
    <p
      v-if="activity && (loading || failure)"
      class="muted small an-loading"
    >
      {{ failure || 'Gegevens ophalen…' }}
    </p>
    <template v-else-if="activity && detail">
      <AppCard v-if="gpsTrack || description">
        <ActivityMap
          v-if="gpsTrack"
          :track="gpsTrack"
          :mark="place"
        />
        <AppButton
          v-if="canFly"
          class="an-fly"
          @click="flying = true"
        >
          Vlieg over deze training
        </AppButton>
        <p
          v-if="description"
          class="small an-description"
          style="white-space:pre-line;margin:8px 0 0"
        >
          {{ description }}
        </p>
      </AppCard>
      <AppCard v-if="!streams">
        <p class="small">
          Van deze training zijn alleen de totalen bekend: er is geen verloop per seconde opgeslagen.
        </p>
      </AppCard>
      <AppCard
        v-else-if="streams.t.length > 1"
        class="an-chart-card"
      >
        <TrainingChart
          v-model:at="moment"
          :streams="streams"
          :bands="bands"
          :speed-label="sport === 'ride' ? 'Snelheid' : 'Tempo'"
          :pace-text="paceText"
          :on-foot="['run', 'walk', 'hike'].includes(sport)"
        />
      </AppCard>
      <TrainingFlight
        v-if="flying && streams"
        :key="contexts"
        :name="run.name"
        :streams="streams"
        :pace-text="paceText"
        @close="flying = false"
        @lost="contexts += 1"
      />
      <TrainingEffort
        :run="run"
        :streams="streams"
      />
      <WatchMetrics :activity="activity" />
      <TrainingPlaces
        v-if="gpsTrack && streams"
        :key="activity.id"
        :activity-id="activity.id"
        :sport="sport"
        :streams="streams"
        :track="gpsTrack"
      />
      <AppCard
        v-if="!own && groups.length"
        class="an-link"
      >
        <SelectField
          v-model="choice"
          label-class="an-choose small"
          label="Training:"
          name="plan"
          :groups="groups"
        >
          <option value="none">
            Geen training
          </option>
        </SelectField>
        <template v-if="choice && choice !== 'none'">
          <AppButton
            variant="primary"
            size="small"
            @click="link"
          >
            <AppIcon name="check" /> Koppelen en afvinken
          </AppButton>
          <HintText>
            Koppelen zet dit loopje bij de training: die telt dan als gedaan in je schema en planning.
          </HintText>
        </template>
      </AppCard>
      <p
        v-if="linkedByHand"
        class="an-linked small"
      >
        <AppIcon name="link" /> Gekoppeld aan deze training. <AppButton
          size="small"
          @click="unlink"
        >
          Ontkoppelen
        </AppButton>
      </p>
      <AppCard
        v-if="result"
        class="an-steps"
        title="Plan en werkelijk"
      >
        <HintText>
          Stapgrenzen uit {{ sourceText }}.
        </HintText>
        <ol class="step-result">
          <li
            v-for="(seg, index) in result.segments"
            :key="index"
            :class="`v-${seg.verdict ?? 'none'}`"
          >
            <div>
              <strong>{{ seg.step.label || kindInfo(seg.step.kind as Workout.StepKind).label }}</strong>
              <span>{{ stepLine(seg) }}</span>
            </div>
            <div class="step-pace">
              <b>{{ seg.pace ? Zones.formatPace(seg.pace) : '–' }}</b>
              <span class="an-verdict"><AppIcon
                v-if="seg.verdict === 'ok'"
                name="check"
              />{{ verdictText(seg.verdict) }}</span>
            </div>
            <i
              aria-hidden="true"
              :style="{ width: `${String(paceWidth(seg.pace))}%` }"
            />
          </li>
        </ol>
      </AppCard>
      <template v-if="result">
        <AppCard
          v-for="insight in result.insights"
          :key="insight.code + insight.text"
          :class="['an-tip', `an-${insight.level}`]"
        >
          {{ insight.text }}
        </AppCard>
      </template>
      <AppCard
        v-if="decoupling !== null"
        :class="['an-tip', `an-${decoupling > 0.05 ? 'warn' : 'good'}`]"
      >
        Ontkoppeling tempo/hartslag: {{ String(Math.round(decoupling * 1000) / 10).replace('.', ',') }}%. {{ decoupling > 0.05 ? 'Je hartslag liep op bij gelijk tempo.' : 'Onder 5%: rustig en stabiel gelopen.' }}
      </AppCard>
      <AppCard
        v-if="lapRows"
        title="Rondes"
      >
        <table>
          <thead>
            <tr><th>#</th><th>Afstand</th><th>Tijd</th><th>{{ sport === 'ride' ? 'Snelheid' : 'Tempo' }}</th></tr>
          </thead>
          <tbody>
            <tr
              v-for="(lap, index) in lapRows"
              :key="index"
            >
              <td>{{ index + 1 }}</td><td>{{ lap.distance }} m</td><td>{{ Workout.formatDuration(Math.round(lap.end - lap.start)) }}</td><td>{{ lap.distance > 20 && lap.end > lap.start ? speedText(sport, lap.distance / (lap.end - lap.start)) : '–' }}</td>
            </tr>
          </tbody>
        </table>
      </AppCard>
      <AppCard
        v-if="efforts.length"
        title="Snelste stukken in dit loopje"
      >
        <ul class="records">
          <li
            v-for="[meters, seconds] in efforts"
            :key="meters"
          >
            <span>{{ Workout.formatDistance(Number(meters)) }}</span><strong>{{ Workout.formatDuration(seconds) }}</strong><HintText as="span">{{ Zones.formatPace((seconds / Number(meters)) * 1000) }} /km</HintText>
          </li>
        </ul>
      </AppCard>
    </template>
    <AppCard
      v-if="!run.fromStrava"
      title="Hoe ging het"
    >
      <p
        v-if="felt"
        class="an-felt"
      >
        {{ felt }}
      </p>
      <p
        v-if="run.note"
        class="an-felt"
      >
        {{ run.note }}
      </p>
      <AppButton
        size="small"
        :to="`/log/${run.id}`"
      >
        <AppIcon name="edit" /> {{ felt || run.note ? 'Aanpassen' : 'Gevoel en notitie' }}
      </AppButton>
    </AppCard>
  </section>
</template>
