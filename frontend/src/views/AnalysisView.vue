<script setup lang="ts">
import PageHeader from '@/components/ui/PageHeader.vue'
import StatTile from '@/components/ui/StatTile.vue'
import { ask } from '@/composables/useAsk'
import { calories } from '@/composables/useAthlete'
import { effortOf } from '@/studio/scene'
import AppIcon from '@/components/ui/AppIcon.vue'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import AppButton from '@/components/ui/AppButton.vue'
import { fetchActivityDetail, type ActivityDetail } from '@/api/activities'
import { ApiError } from '@/api/errors'
import { showToast, syncNow } from '@/composables/useAppState'
import {
  activeProgramId,
  allWorkouts,
  completedPresetIds,
  currentVdot,
  formatDate,
  formatDay,
  formatTime,
  isoDay,
  kindInfo,
  ownTrainings,
  presetTrainingId,
  speedText,
} from '@/domain/app-data'
import AppCard from '@/components/ui/AppCard.vue'
import ActivityMap from '@/views/route/ActivityMap.vue'
import HintText from '@/components/ui/HintText.vue'
import SelectField from '@/components/ui/SelectField.vue'
import * as Analysis from '@/domain/analysis'
import { hasDistance, sportOf, type SportKind } from '@/domain/sport'
import * as Stats from '@/domain/stats'
import { Store, track } from '@/domain/storage'
import { formatSet } from '@/domain/strength'
import type { Run } from '@/domain/types'
import * as Workout from '@/domain/workout'
import * as Zones from '@/domain/zones'

/** One training of any sport: route, chart, laps and how it felt. A run also gets plan against actual, best efforts and linking to a training. */
const route = useRoute()
const router = useRouter()

const id = computed(() => (typeof route.params.id === 'string' ? route.params.id : ''))
const run = computed<Run | undefined>(() => {
  track()
  return allWorkouts().find((candidate) => candidate.id === id.value)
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

const trainingsPlannedOn = (day: string) => Store.trainings.all().filter((training) => (training.plannedDates ?? []).includes(day))

/** Choices to link a Strava run to a training: planned that day, the followed programme and own trainings. */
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
    .filter((training) => !plannedIds.has(training.id))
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

function defaultChoice(groups: Group[], day: string): Choice {
  const pick = Stats.suggestLink({ day, trainings: Store.trainings.all(), history: Store.history.all(), programs: Workout.PROGRAMS, activeProgram: activeProgramId() })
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
  if (!current || !act) return
  loadedFor = current.id
  loading.value = true
  const day = isoDay(new Date(current.startedAt))
  groups.value = isRun.value && !plannedStepsFor(current) ? linkChoices(day) : []
  choice.value = defaultChoice(groups.value, day)
  try {
    const result = await fetchActivityDetail(act.id)
    if (loadedFor !== current.id) return
    detail.value = result
  } catch (error) {
    if (loadedFor !== current.id) return
    const status = error instanceof ApiError ? error.status : 0
    failure.value = status === 409 ? 'Strava is niet (meer) gekoppeld; koppel opnieuw in Instellingen.' : status === 429 ? 'Strava-limiet bereikt; probeer het over een kwartier opnieuw.' : 'Ophalen lukte niet (offline?).'
  } finally {
    loading.value = false
  }
}
// Also when the training itself arrives later: on a first start the screen can be ahead of the sync.
watch([id, () => run.value?.activity?.id], () => void load(), { immediate: true })

// ---- analysis ----
const own = computed(() => (run.value ? plannedStepsFor(run.value) : null))
const streams = computed(() => detail.value?.streams ?? null)
const gpsTrack = computed(() => (streams.value?.ll && streams.value.ll.length > 1 ? streams.value.ll : null))
const description = computed(() => detail.value?.activity?.description ?? null)
const laps = computed(() => detail.value?.activity?.laps ?? null)
const vdot = currentVdot()
const targetFor = (step: Analysis.PlanStep): Analysis.PaceTarget | null => (step.target && vdot ? Zones.targetPace(vdot, step.target as Workout.TargetKey) : null)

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
const origin = typeof previous === 'string' && previous.startsWith('/progress') ? { name: 'Progressie', to: previous } : { name: 'Geschiedenis', to: '/history' }
const efforts = computed(() => {
  if (!isRun.value) return []
  const fromServer = detail.value?.activity?.bestEfforts
  // Runs that were stored before a distance was added (the marathon) get it from their own data.
  const own: Record<string, number> = streams.value ? Analysis.bestEfforts(streams.value) : {}
  const map = { ...own, ...fromServer }
  return Object.entries(map).sort((a, b) => Number(a[0]) - Number(b[0]))
})
const sourceText = computed(() => ({ laps: 'rondes van je horloge', app: 'de stappen zoals je ze in de app liep', plan: 'het plan, vanaf de start (geschat)' })[result.value?.source ?? 'plan'])
const lapRows = computed(() => (!result.value && laps.value ? laps.value : null))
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
const chart = computed(() => {
  if (!streams.value) return null
  const pts = Analysis.chartSeries(streams.value, 360)
  if (pts.length < 2) return null
  const W = 340
  const H = 150
  const endT = pts[pts.length - 1]?.t || 1
  const x = (t: number): string => ((t / endT) * W).toFixed(1)
  const paces = pts.map((p) => p.pace).filter((p): p is number => Boolean(p)).sort((a, b) => a - b)
  const lo = paces[Math.floor(paces.length * 0.03)] || 240
  const hi = paces[Math.floor(paces.length * 0.97)] || 600
  const py = (p: number): string => (8 + ((Math.min(hi, Math.max(lo, p)) - lo) / (hi - lo || 1)) * (H - 16)).toFixed(1)
  const hrs = pts.map((p) => p.hr).filter((h): h is number => Boolean(h))
  const hlo = hrs.length ? Math.min(...hrs) - 5 : 0
  const hhi = hrs.length ? Math.max(...hrs) + 5 : 1
  const hy = (h: number): string => (H - 8 - ((h - hlo) / (hhi - hlo || 1)) * (H - 16)).toFixed(1)
  const line = (key: 'pace' | 'hr', fy: (v: number) => string): string =>
    pts
      .filter((p) => p[key])
      .map((p) => `${x(p.t)},${fy(p[key] as number)}`)
      .join(' ')
  const bands = (result.value?.segments ?? []).map((seg) => ({
    x: x(seg.start ?? 0),
    width: Math.max(0.5, Number(x(seg.end ?? 0)) - Number(x(seg.start ?? 0))).toFixed(1),
    effort: 0.12 + 0.8 * effortOf(seg.step.kind as Workout.StepKind),
  }))
  return { W, H, bands, pace: line('pace', py), hr: hrs.length ? line('hr', hy) : '', lo, hi, hlo, hhi, hasHr: hrs.length > 0 }
})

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
  if (!(await ask({ title: 'Koppeling weghalen?', text: 'Het Strava-loopje blijft gewoon staan.', yes: 'Ontkoppelen', danger: true }))) return
  Store.history.remove(current.id)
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
  const meters = act?.distance ?? current.distance ?? 0
  const hr = act?.avgHr ?? current.avgHr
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
  if (burnt) list.push({ value: burnt.kcal.toLocaleString('nl-NL'), unit: 'kcal', label: burnt.estimated ? 'Calorieën, geschat' : 'Calorieën, via Strava' })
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
        Voor de analyse per stap is per-seconde data nodig. Koppel Strava (Instellingen) en loop met je horloge mee; dit loopje heeft nog geen Strava-activiteit gevonden binnen 20 minuten van de start.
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
        />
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
        v-else-if="chart"
        class="an-chart-card"
      >
        <svg
          class="an-chart"
          :viewBox="`0 0 ${chart.W} ${chart.H}`"
          preserveAspectRatio="none"
          role="img"
          aria-label="Tempo en hartslag over de tijd"
        >
          <rect
            v-for="(band, index) in chart.bands"
            :key="index"
            :x="band.x"
            :y="chart.H * (1 - band.effort)"
            :width="band.width"
            :height="chart.H * band.effort"
            :class="{ hard: band.effort > 0.8 }"
          />
          <polyline
            :points="chart.pace"
            fill="none"
            stroke="#f1f5f9"
            stroke-width="1.4"
            vector-effect="non-scaling-stroke"
          />
          <polyline
            v-if="chart.hasHr"
            :points="chart.hr"
            fill="none"
            stroke="#fb923c"
            stroke-width="1.4"
            vector-effect="non-scaling-stroke"
          />
        </svg>
        <div class="an-legend">
          <span><b style="background:#f1f5f9" />{{ sport === 'ride' ? 'snelheid' : 'tempo' }} ({{ paceText(chart.hi) }} tot {{ paceText(chart.lo) }})</span><span v-if="chart.hasHr"><b style="background:#fb923c" />hartslag ({{ chart.hlo + 5 }}–{{ chart.hhi - 5 }})</span><span
            v-if="result?.segments.length"
            class="muted"
          >blokken: hoe zwaar de stap was</span>
        </div>
      </AppCard>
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
