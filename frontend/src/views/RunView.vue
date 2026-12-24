<script setup lang="ts">
import { caloriesText } from '@/composables/useAthlete'
import { ask } from '@/composables/useAsk'
import AppIcon from '@/components/ui/AppIcon.vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'

import ChipTag from '@/components/ui/ChipTag.vue'
import HintText from '@/components/ui/HintText.vue'
import AppButton from '@/components/ui/AppButton.vue'
import LogForm from '@/components/LogForm.vue'
import { syncNow } from '@/composables/useAppState'
import { currentVdot, kindInfo, presetTrainingId, READY, summaryChips, targetText } from '@/domain/app-data'
import { stepLogFromRun } from '@/domain/analysis'
import * as Audio from '@/domain/audio'
import * as Runner from '@/domain/runner'
import type { RunStep } from '@/domain/runner'
import { Store } from '@/domain/storage'
import { lastSet, setIndexAt } from '@/domain/strength'
import type { HistoryRecord, StrengthSet } from '@/domain/types'
import * as Workout from '@/domain/workout'
import * as Zones from '@/domain/zones'
import { sportOf, type SportKind } from '@/domain/sport'
import EffortBars from '@/studio/EffortBars.vue'
import SceneStage from '@/studio/SceneStage.vue'
import SetLogger from '@/studio/SetLogger.vue'
import { effortOf, sceneVars } from '@/studio/scene'

/**
 * "Loopscherm": the pre-start screen, the run itself and the "done" screen. The position in the run is
 * derived from the wall clock only (see the legacy `runner.js`); beeps are scheduled ahead in the audio clock.
 */
const route = useRoute()
const router = useRouter()

type Phase = 'missing' | 'prestart' | 'active' | 'done'
const phase = ref<Phase>('missing')
const training = ref<(Workout.Training & { id?: string; fromPreset?: string; notes?: string }) | null>(null)
const state = ref<Runner.RunState | null>(null)
const now = ref(Date.now())
const showUnlockHint = ref(false)
const done = ref<{ sport: SportKind; completed: boolean; elapsed: number; planned: number; name: string; saved: HistoryRecord | null } | null>(null)

const settings = Store.settings()
const vdot = currentVdot()

let timer: ReturnType<typeof setInterval> | undefined
let wakeLock: WakeLockSentinel | null = null
let lastIndex = -1
let finishedHandled = false

const themeMeta = (): Element | null => document.querySelector('meta[name=theme-color]')
const setTheme = (color: string): void => {
  themeMeta()?.setAttribute('content', color)
}

function resolveTraining(id: string): (Workout.Training & { id: string; fromPreset?: string; notes?: string }) | null {
  const decoded = decodeURIComponent(id)
  if (decoded.startsWith('preset:')) {
    const preset = Workout.findPreset(decoded.slice(7))
    return preset ? { ...preset, id: presetTrainingId(preset.presetId) } : null
  }
  return Store.trainings.get(decoded)
}

// ---- pre-start ----

const prestart = computed(() => {
  const current = training.value
  if (!current) return null
  const steps = Workout.flatten(current)
  return { steps, chips: summaryChips(current) }
})

function go(): void {
  const current = training.value
  if (!current) return
  Audio.unlock(settings)
  const steps: RunStep[] = Workout.flatten(current)
  if (settings.leadIn > 0) steps.unshift({ kind: 'ready', label: READY.label, duration: settings.leadIn })
  // A planned copy of an example/programme counts in the history as the example itself, so programme progress counts.
  const trainingId = current.fromPreset ? presetTrainingId(current.fromPreset) : (current.id ?? '')
  const kind = sportOf(current)
  Store.saveActiveRun(Runner.create({ steps, trainingId, name: current.name, ...(kind === 'run' ? {} : { sport: kind }) }))
  void router.push('/run/active')
}

// ---- active run ----

const position = computed(() => (state.value ? Runner.position(state.value, now.value) : null))
const current = computed(() => {
  const pos = position.value
  const run = state.value
  if (!pos?.step || !run) return null
  const step = pos.step
  const realSteps = run.steps.filter((candidate) => candidate.kind !== 'ready').length
  const realIndex = run.steps.slice(0, pos.index + 1).filter((candidate) => candidate.kind !== 'ready').length
  const next = run.steps[pos.index + 1]
  const total = Runner.totalMs(run)
  const target = step.target ? targetText(step.target, vdot) : ''
  return {
    label: step.label,
    rep: step.rep ? `Ronde ${String(step.rep)} van ${String(step.reps)}` : '',
    target: target || '',
    time: Workout.formatDuration(Math.ceil(pos.stepRemainingMs / 1000)),
    next: next ? { color: kindInfo(next.kind).color, label: next.label, duration: Workout.formatDuration(next.duration) } : null,
    count: step.kind === 'ready' ? '' : `Stap ${String(realIndex)}/${String(realSteps)}`,
    elapsed: `${Workout.formatDuration(pos.elapsedMs / 1000)} bezig`,
    remaining: `nog ${Workout.formatDuration((total - pos.elapsedMs) / 1000)}`,
    running: Runner.isRunning(run),
    kind: step.kind,
    progress: total > 0 ? pos.elapsedMs / total : 0,
    bars: run.steps.map((_, index) => (index < pos.index ? 1 : index === pos.index ? pos.stepElapsedMs / (step.duration * 1000) : 0)),
  }
})

/** Strength: the set to fill in now, starting from the previous set of the same exercise. */
const setNow = computed(() => {
  const run = state.value
  const index = run && position.value && sportOf(run) === 'strength' ? setIndexAt(run.steps, position.value.index) : null
  const exercise = index === null ? undefined : run?.steps[index]?.label
  if (!run || index === null || !exercise) return null
  const same = run.steps.flatMap((step, i) => (step.kind === 'drill' && step.label === exercise ? [i] : []))
  const earlier = same.filter((i) => i < index && run.sets?.[i]).pop()
  return { index, exercise, number: same.indexOf(index) + 1, of: same.length, saved: run.sets?.[index] ?? null, start: earlier === undefined ? lastSet(Store.history.all(), exercise) : (run.sets?.[earlier] ?? null) }
})
function saveSet(index: number, set: StrengthSet): void {
  if (!state.value) return
  state.value = { ...state.value, sets: { ...state.value.sets, [index]: set } }
  Store.saveActiveRun(state.value)
}

function persist(next: Runner.RunState): void {
  state.value = next
  Store.saveActiveRun(next)
  Audio.schedule(Runner.cues(next))
  updateMediaSession()
  tick()
}

function announce(pos: Runner.Position, run: Runner.RunState): void {
  const step = pos.step
  if (!step) return
  if (step.kind === 'ready') {
    Audio.speak(`Klaar voor de start. ${run.name}.`)
    return
  }
  const rep = step.rep ? `, ronde ${String(step.rep)} van ${String(step.reps)}` : ''
  const seconds = Math.round(pos.stepRemainingMs / 1000)
  const pace = step.target ? Zones.targetPace(vdot, step.target) : null
  Audio.speak(`${step.label}, ${Workout.formatSpoken(seconds)}${rep}${pace ? `, tempo ${Zones.spokenPace(pace.mid)}` : ''}`)
}

function tick(): void {
  const run = state.value
  if (!run || finishedHandled) return
  now.value = Date.now()
  const pos = Runner.position(run, now.value)
  if (pos.index >= run.steps.length) {
    finish(true)
    return
  }
  if (pos.index !== lastIndex) {
    if (lastIndex !== -1 && Runner.isRunning(run)) {
      announce(pos, run)
      Audio.vibrate([300, 100, 300])
    } else if (lastIndex === -1 && Runner.isRunning(run) && pos.stepElapsedMs < 1500) {
      announce(pos, run)
    }
    lastIndex = pos.index
    setTheme(kindInfo(pos.step?.kind ?? 'run').color)
    updateMediaSession()
  }
}

function stopLoop(): void {
  clearInterval(timer)
  timer = undefined
  document.removeEventListener('visibilitychange', onVisible)
  if (wakeLock) void wakeLock.release().catch(() => undefined)
  wakeLock = null
  Audio.cancelAll()
}

function finish(completed: boolean): void {
  const run = state.value
  if (!run || finishedHandled) return
  finishedHandled = true
  const final = Runner.pause(run)
  // The lead-in ('Klaar voor de start') does not count as running time.
  const raw = Math.round(Runner.elapsedMs(final) / 1000)
  const lead = run.steps[0]?.kind === 'ready' ? run.steps[0].duration : 0
  const elapsed = Math.max(0, raw - lead)
  const planned = run.steps.filter((step) => step.kind !== 'ready').reduce((sum, step) => sum + step.duration, 0)
  const sets = Object.entries(run.sets ?? {}).sort(([a], [b]) => Number(a) - Number(b)).map(([, set]) => set)
  let saved: HistoryRecord | null = null
  if (elapsed >= 30) {
    saved = Store.history.put({ trainingId: run.trainingId, name: run.name, startedAt: run.startedAt, elapsed, planned, completed, stepLog: stepLogFromRun(final), ...(run.sport ? { sport: run.sport } : {}), ...(sets.length > 0 ? { sets } : {}) })
    void syncNow()
  }
  Store.saveActiveRun(null)
  stopLoop()
  if (completed) {
    Audio.speak('Training voltooid. Goed gedaan!')
    Audio.vibrate([500, 200, 500, 200, 800])
  }
  setTimeout(() => {
    Audio.release()
  }, completed ? 4000 : 0)
  done.value = { sport: sportOf(run), completed, elapsed, planned, name: run.name, saved }
  phase.value = 'done'
  setTheme('#0b1424')
}

async function requestWakeLock(): Promise<void> {
  try {
    if ('wakeLock' in navigator && !wakeLock && document.visibilityState === 'visible') {
      wakeLock = await navigator.wakeLock.request('screen')
      wakeLock.addEventListener('release', () => {
        wakeLock = null
      })
    }
  } catch {
    wakeLock = null
  }
}

function updateMediaSession(): void {
  const run = state.value
  if (!run || !('mediaSession' in navigator)) return
  const pos = Runner.position(run)
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: pos.step ? `${pos.step.label}${pos.step.rep ? ` (${String(pos.step.rep)}/${String(pos.step.reps)})` : ''}` : 'Klaar',
      artist: run.name,
      album: 'Workout tracker',
    })
    navigator.mediaSession.playbackState = Runner.isRunning(run) ? 'playing' : 'paused'
  } catch {
    /* not supported */
  }
}

function setupMediaSession(): void {
  if (!('mediaSession' in navigator)) return
  const handlers: [MediaSessionAction, () => void][] = [
    ['play', () => {
        if (state.value) persist(Runner.resume(state.value))
      }],
    ['pause', () => {
        if (state.value) persist(Runner.pause(state.value))
      }],
    ['nexttrack', () => {
        if (state.value) persist(Runner.skip(state.value))
      }],
    ['previoustrack', () => {
        if (state.value) persist(Runner.previous(state.value))
      }],
  ]
  for (const [action, handler] of handlers) {
    try {
      navigator.mediaSession.setActionHandler(action, handler)
    } catch {
      /* action not supported */
    }
  }
}

function onVisible(): void {
  if (document.visibilityState !== 'visible' || !state.value) return
  // Back from the background: realign the clock and reschedule everything.
  Audio.resumeIfNeeded()
  Audio.schedule(Runner.cues(state.value))
  void requestWakeLock()
  tick()
}

/** Every tap is a chance to (re)unlock audio, e.g. after reloading the page in the middle of a run. */
function control(action: 'toggle' | 'skip' | 'prev' | 'stop'): void {
  const run = state.value
  if (!run) return
  Audio.unlock(Store.settings())
  showUnlockHint.value = false
  if (action === 'toggle') persist(Runner.isRunning(run) ? Runner.pause(run) : Runner.resume(run))
  else if (action === 'skip') persist(Runner.skip(run))
  else if (action === 'prev') persist(Runner.previous(run))
  else void askStop()
}

async function askStop(): Promise<void> {
  if (await ask({ title: 'Training stoppen?', text: state.value && Runner.elapsedMs(state.value) >= 30_000 ? 'Wat je al deed komt in je geschiedenis.' : 'Korter dan 30 seconden komt niet in je geschiedenis.', yes: 'Stoppen', no: 'Doorgaan', danger: true })) finish(false)
}

function startActive(run: Runner.RunState): void {
  state.value = run
  phase.value = 'active'
  lastIndex = -1
  finishedHandled = run.finished
  document.addEventListener('visibilitychange', onVisible)
  setupMediaSession()
  void requestWakeLock()
  // After a reload the audio is not unlocked yet: then a tap is needed.
  Audio.resumeIfNeeded()
  Audio.schedule(Runner.cues(run))
  showUnlockHint.value = Runner.isRunning(run) && Runner.elapsedMs(run) > 2000
  timer = setInterval(tick, 250)
  tick()
}

async function init(id: string): Promise<void> {
  stopLoop()
  const active = Store.activeRun()
  if (id === 'active' && active) {
    startActive(active)
    return
  }
  const found = resolveTraining(id)
  training.value = found
  if (!found) {
    phase.value = 'missing'
    return
  }
  if (active && !active.finished && !(await ask({ title: 'Er loopt nog een training', text: `${active.name} is nog bezig. Die stoppen en deze starten?`, yes: 'Stoppen en starten', no: 'Verder met die', danger: true }))) {
    void router.replace('/run/active')
    return
  }
  phase.value = 'prestart'
}

watch(
  () => String(route.params.id),
  (id) => {
    done.value = null
    void init(id)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  stopLoop()
  setTheme('#0b1424')
})
</script>

<template>
  <template v-if="phase === 'missing'">
    <p class="muted">
      Training niet gevonden.
    </p>
    <AppButton
      to="/"
    >
      Terug
    </AppButton>
  </template>

  <div
    v-else-if="phase === 'prestart' && training && prestart"
    class="prestart has-scene"
  >
    <SceneStage
      class="start-scene"
      :sport="sportOf(training)"
      :title="Workout.formatDuration(Workout.totalDuration(training))"
      :effort="0.2"
    />
    <h2>{{ training.name }}</h2>
    <EffortBars :steps="prestart.steps" />
    <div class="chips">
      <ChipTag
        v-for="chip in prestart.chips"
        :key="chip.kind"
       
      ><i :style="{ background: chip.color }" />{{ chip.label }} {{ chip.duration }}</ChipTag>
    </div>
    <p
      v-if="training.notes"
      class="prestart-notes"
    >
      {{ training.notes }}
    </p>
    <AppButton
      variant="primary" class="huge"
      data-act="go"
      @click="go"
    >
      Start
    </AppButton>
    <HintText>
      Tip: zet het volume omhoog. {{ settings.audioMode === 'background'
        ? 'De piepjes gaan door met het scherm uit; muziek van een andere app wordt op iPhone daarbij gepauzeerd.'
        : 'Houd het scherm aan (de app voorkomt vergrendelen waar dat kan); de piepjes spelen over je muziek heen.' }}
    </HintText>
    <AppButton
      to="/"
    >
      Terug
    </AppButton>
  </div>

  <div
    v-else-if="phase === 'active' && state && current"
    class="runner live"
    :style="sceneVars(sportOf(state))"
    data-layout-ignore
  >
    <SceneStage
      :sport="sportOf(state)"
      :title="current.time"
      :effort="effortOf(current.kind)"
      :walking="['walk', 'rest'].includes(current.kind) && sportOf(state) === 'run'"
      :paused="!current.running"
      :progress="current.progress"
      :max-fps="settings.liveScene ? 30 : 1"
      live
    />
    <div class="live-top">
      <div class="run-top">
        <span class="run-name">{{ state.name }}</span>
        <span class="run-count">{{ current.count }}</span>
      </div>
      <div class="now-label">
        {{ current.running ? current.label : 'Pauze' }}
      </div>
      <div
        v-if="current.rep"
        class="now-rep"
      >
        {{ current.rep }}
      </div>
      <div
        v-if="current.target"
        class="now-target"
      >
        {{ current.target }}
      </div>
    </div>
    <div class="live-bottom">
      <SetLogger
        v-if="setNow"
        :exercise="setNow.exercise"
        :number="setNow.number"
        :of="setNow.of"
        :start="setNow.start"
        :saved="setNow.saved"
        @save="saveSet(setNow.index, $event)"
      />
      <div class="next">
        <template v-if="current.next">
          Straks <strong>{{ current.next.label }}</strong>, {{ current.next.duration }}
        </template>
        <template v-else>
          Laatste stap!
        </template>
      </div>
      <EffortBars
        :steps="state.steps"
        :progress="current.bars"
      />
      <div class="run-times">
        <span class="t-elapsed">{{ current.elapsed }}</span><span class="t-remaining">{{ current.remaining }}</span>
      </div>
      <p
        class="unlock-hint"
        :hidden="!showUnlockHint"
      >
        Tik op afspelen om het geluid weer aan te zetten
      </p>
      <div class="controls">
        <button
          data-act="prev"
          aria-label="Vorige stap"
          @click="control('prev')"
        >
          <AppIcon name="prev" />
        </button>
        <button
          data-act="toggle"
          class="toggle"
          aria-label="Pauze/verder"
          @click="control('toggle')"
        >
          <AppIcon :name="current.running ? 'pause' : 'play'" />
        </button>
        <button
          data-act="skip"
          aria-label="Volgende stap"
          @click="control('skip')"
        >
          <AppIcon name="next" />
        </button>
      </div>
      <button
        class="live-stop"
        data-act="stop"
        @click="control('stop')"
      >
        Training stoppen
      </button>
    </div>
  </div>

  <div
    v-else-if="phase === 'done' && done"
    class="done"
  >
    <SceneStage
      class="start-scene"
      :sport="done.sport"
      :title="done.completed ? 'Klaar' : 'Gestopt'"
      :cheering="done.completed"
      :effort="0.1"
    />
    <h2>{{ done.completed ? 'Training voltooid!' : 'Training gestopt' }}</h2>
    <p class="big-total">
      {{ Workout.formatDuration(done.elapsed) }}
    </p>
    <p class="muted">
      {{ done.name }}{{ done.completed ? '' : `, ${String(Math.round((done.elapsed / done.planned) * 100))}% van het schema` }}<template v-if="done.saved && caloriesText(done.saved)">, {{ caloriesText(done.saved) }}</template>
    </p>
    <p
      v-if="done.elapsed < 30"
      class="muted small"
    >
      Korter dan 30 seconden: niet in de geschiedenis gezet.
    </p>
    <LogForm
      v-if="done.saved"
      :id="done.saved.id"
      title="Hoe ging het?"
      @saved="router.push('/history')"
    />
    <RouterLink
      :class="['btn', { primary: !done.saved }]"
      to="/"
    >
      {{ done.saved ? 'Overslaan' : 'Naar overzicht' }}
    </RouterLink>{{ ' ' }}<AppButton
      to="/history"
    >
      Geschiedenis
    </AppButton>
  </div>
</template>
