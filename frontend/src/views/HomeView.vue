<script setup lang="ts">
import { computed } from 'vue'

import HintText from '@/components/ui/HintText.vue'
import AlertNote from '@/components/ui/AlertNote.vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import AppButton from '@/components/ui/AppButton.vue'
import DayStrip, { type StripDay } from '@/components/ui/DayStrip.vue'
import StatTile from '@/components/ui/StatTile.vue'
import TodayCard from '@/components/TodayCard.vue'
import CustomPlanCard from '@/components/CustomPlanCard.vue'
import GoalCard from '@/components/GoalCard.vue'
import ProgramCard from '@/components/ProgramCard.vue'
import TrainingCard from '@/components/TrainingCard.vue'
import { activeProgramId, allRuns, completedPresetIds, CUSTOM_PROGRAM, isoDay, ownTrainings, plansList, presetTrainingId, profile, weekTotals } from '@/domain/app-data'
import * as Coach from '@/domain/coach'
import AppCard from '@/components/ui/AppCard.vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import { prediction } from '@/domain/progress'
import { formatDuration } from '@/domain/workout'
import * as Stats from '@/domain/stats'
import { Store, track } from '@/domain/storage'
import { PRESETS, PROGRAMS } from '@/domain/workout'

/** "Trainingen": goal, warnings, followed schema, own trainings, other schemas and examples. */
const trainings = computed(() => ownTrainings().sort((a, b) => a.name.localeCompare(b.name, 'nl')))
const active = computed(() => Store.activeRun())
const followed = computed(() => activeProgramId())
const followedProgram = computed(() => PROGRAMS.find((program) => program.id === followed.value))
const showCustomOther = computed(() => plansList().length > 0 && followed.value !== CUSTOM_PROGRAM)
const others = computed(() => PROGRAMS.filter((program) => program.id !== followed.value))
const otherCount = computed(() => others.value.length + (showCustomOther.value ? 1 : 0))
const warnings = computed(() => Coach.warnings({ history: allRuns(), trainings: Store.trainings.all(), today: isoDay() }))

const WEEKDAYS = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo']
/** Current week: done = a run that day, planned = a planned training, today = the current day. */
const week = computed<StripDay[]>(() => {
  track()
  const today = isoDay()
  const start = Stats.weekStart(today)
  const ran = new Set(allRuns().map((run) => Stats.dayOf(run.startedAt)))
  return WEEKDAYS.map((label, index) => {
    const day = Stats.addDays(start, index)
    const planned = Store.trainings.all().some((training) => (training.plannedDates ?? []).includes(day))
    const state = ran.has(day) ? 'done' : day === today ? 'today' : planned ? 'planned' : undefined
    return { day, label, text: state === 'done' ? '✓' : String(Number(day.slice(8))), state }
  })
})
/** Desktop dashboard tiles: predicted 5 km, VDOT, load status, runs in the last 4 weeks. */
const tiles = computed(() => {
  track()
  const today = isoDay()
  const runs = allRuns()
  const predicted = prediction(runs, { profile: profile() })
  const load = Coach.loadSummary({ history: runs, today })
  const since = Stats.addDays(today, -27)
  const recent = runs.filter((run) => Stats.dayOf(run.startedAt) >= since).length
  const loadText = { laag: 'Rustig', goed: 'Goed', opletten: 'Let op', hoog: 'Te hoog' }
  return [
    { value: predicted?.time ? formatDuration(predicted.time) : '–', label: 'voorspelde 5 km' },
    { value: predicted ? String(predicted.vdot).replace('.', ',') : '–', label: 'VDOT' },
    { value: load.status ? loadText[load.status] : '–', label: 'weekbelasting' },
    { value: recent, label: 'loopjes laatste 4 weken' },
  ]
})
const totals = computed(() => {
  track()
  return weekTotals()
})
/** One-line summary of the followed schema: progress and the week of the next training. */
const programSummary = computed(() => {
  track()
  const program = followedProgram.value
  if (!program) return null
  const done = completedPresetIds()
  const count = program.trainings.filter((training) => done.has(presetTrainingId(training.presetId))).length
  const next = program.trainings.find((training) => !done.has(presetTrainingId(training.presetId)))
  const weeks = new Set(program.trainings.map((training) => training.week)).size
  return { name: program.name, count, total: program.trainings.length, text: next ? `Week ${String(next.week)} van ${String(weeks)}` : 'Afgerond' }
})
</script>

<template>
  <div class="home-top">
    <TodayCard />
    <div class="home-week">
      <DayStrip :days="week" />
      <div class="home-block week-stats">
        <StatTile
          :value="totals.runs"
          label="loopjes"
        />
        <StatTile
          :value="totals.km"
          label="km"
        />
        <StatTile
          :value="totals.time"
          label="tijd"
        />
      </div>
    </div>
  </div>
  <div class="home-tiles">
    <AppCard
      v-for="tile in tiles"
      :key="tile.label"
    >
      <StatTile
        :value="tile.value"
        :label="tile.label"
      />
    </AppCard>
  </div>
  <div class="home-cols">
  <div class="home-col">
  <GoalCard />
  <AlertNote
    v-for="warning in warnings"
    :key="warning.code"
  >
    {{ warning.text }}
  </AlertNote>
  <RouterLink
    v-if="active && !active.finished"
    class="resume card"
    to="/run/active"
  >
    <strong>▶ Training bezig: {{ active.name }}</strong>
    <span>Tik om verder te gaan</span>
  </RouterLink>
  <details
    v-if="followed === CUSTOM_PROGRAM || programSummary"
    class="schema-fold"
  >
    <summary>
      <div class="schema-fold-text">
        <span class="kicker">Mijn schema</span>
        <strong>{{ programSummary?.name ?? 'Op maat' }}</strong>
        <div
          v-if="programSummary"
          class="program-progress"
        >
          <span :style="{ width: `${String((programSummary.count / programSummary.total) * 100)}%` }" />
        </div>
        <HintText v-if="programSummary">
          {{ programSummary.text }} · {{ programSummary.count }} van {{ programSummary.total }} gedaan
        </HintText>
      </div>
      <AppIcon name="chevron" />
    </summary>
    <CustomPlanCard
      v-if="followed === CUSTOM_PROGRAM"
      :followed="true"
    />
    <ProgramCard
      v-if="followedProgram"
      :program="followedProgram"
      :followed="true"
    />
  </details>
  </div>
  <div class="home-col">
  <section>
    <PageHeader title="Mijn trainingen">
      <AppButton
        variant="primary" size="small"
        to="/edit/new"
      >
        + Nieuw
      </AppButton>
    </PageHeader>
    <p
      v-if="trainings.length === 0"
      class="muted"
    >
      Nog geen eigen trainingen. Maak er een of begin met een voorbeeld hieronder.
    </p>
    <TrainingCard
      v-for="training in trainings"
      :key="training.id"
      :training="training"
    />
  </section>
  </div>
  </div>
  <details
    v-if="followed"
    class="other-programs"
  >
    <summary>
      <strong>Andere schema's en voorbeelden</strong> <HintText as="span">{{ otherCount }} schema{{ otherCount === 1 ? '' : "'s" }} · {{ PRESETS.length }} voorbeelden</HintText>
    </summary>
    <ProgramCard
      v-for="program in others"
      :key="program.id"
      :program="program"
    />
    <CustomPlanCard
      v-if="showCustomOther"
      :followed="false"
    />
    <section>
      <h2>Voorbeelden</h2>
      <TrainingCard
        v-for="preset in PRESETS"
        :key="preset.presetId"
        :training="preset"
        preset
      />
    </section>
  </details>
  <template v-else>
    <p class="card muted small">
      Volg je een schema? Tik bij dat schema op <strong>Dit schema volgen</strong>: dan staat alleen dat schema hier en in de planning, en klappen de andere in.
    </p>
    <ProgramCard
      v-for="program in others"
      :key="program.id"
      :program="program"
    />
    <CustomPlanCard
      v-if="showCustomOther"
      :followed="false"
    />
    <section>
      <h2>Voorbeelden</h2>
      <TrainingCard
        v-for="preset in PRESETS"
        :key="preset.presetId"
        :training="preset"
        preset
      />
    </section>
  </template>
</template>
