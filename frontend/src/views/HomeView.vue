<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue'

import AppButton from '@/components/ui/AppButton.vue'
import DayStrip from '@/components/ui/DayStrip.vue'
import StatTile from '@/components/ui/StatTile.vue'
import TodayStage from '@/components/TodayStage.vue'
import CustomPlanCard from '@/components/CustomPlanCard.vue'
import GoalCard from '@/components/GoalCard.vue'
import RecentWorkouts from '@/components/RecentWorkouts.vue'
import ProgramCard from '@/components/ProgramCard.vue'
import TrainingCard from '@/components/TrainingCard.vue'
import { activeProgramId, allRuns, CUSTOM_PROGRAM, isoDay, isSchemaCopy, ownTrainings, plansList, profile } from '@/domain/app-data'
import { showToast } from '@/composables/useAppState'
import { useSetting } from '@/composables/useSetting'
import { resultOfToday } from '@/composables/useToday'
import { minutesText, thisWeek } from '@/composables/useWeek'
import * as Coach from '@/domain/coach'
import { prediction } from '@/domain/progress'
import { formatDuration } from '@/domain/workout'
import * as Stats from '@/domain/stats'
import { track } from '@/domain/storage'
import { PRESETS, PROGRAMS } from '@/domain/workout'

const ResultNotes = defineAsyncComponent(() => import('@/components/ResultNotes.vue'))

/** "Vandaag": the scene with the training of today, the week, the goal, the followed schema and the own trainings. */
const trainings = computed(() => ownTrainings().filter((training) => !isSchemaCopy(training)).sort((a, b) => a.name.localeCompare(b.name, 'nl')))
const followed = computed(() => activeProgramId())
const followedProgram = computed(() => PROGRAMS.find((program) => program.id === followed.value))
const showCustomOther = computed(() => plansList().length > 0 && followed.value !== CUSTOM_PROGRAM)
const others = computed(() => PROGRAMS.filter((program) => program.id !== followed.value))
const otherCount = computed(() => others.value.length + (showCustomOther.value ? 1 : 0))

const ranToday = computed(() => resultOfToday('run'))
const week = computed(() => thisWeek())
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
    { value: recent, label: 'keer hardlopen in 4 weken' },
  ]
})
/** Everything that belongs to a schema or the list can be switched off; it stays stored. */
const showSchemas = useSetting('showSchemas')
const showTrainings = useSetting('showTrainings')
function hide(which: 'showSchemas' | 'showTrainings'): void {
  if (which === 'showSchemas') showSchemas.value = false
  else showTrainings.value = false
  showToast('Verborgen. Terugzetten: Meer, Weergave')
}
</script>

<template>
  <TodayStage />
  <ResultNotes
    v-if="ranToday"
    :run="ranToday"
  />
  <section class="home-week">
    <h2>{{ week.count ? `${minutesText(week.minutes)} deze week` : 'Nog niets gedaan deze week' }}</h2>
    <DayStrip :days="week.days" />
    <p v-if="week.count || week.ahead">
      {{ week.count ? `${String(week.count)} ${week.count === 1 ? 'training' : 'trainingen'}${week.km >= 0.1 ? `, ${week.km.toFixed(1).replace('.', ',')} km` : ''}.` : '' }}
      {{ week.ahead ? `Nog ${minutesText(week.ahead)} gepland.` : '' }}
    </p>
  </section>
  <RecentWorkouts />
  <div class="home-tiles">
    <StatTile
      v-for="tile in tiles"
      :key="tile.label"
      :value="tile.value"
      :label="tile.label"
    />
  </div>
  <GoalCard />
  <div class="home-cols">
    <div
      v-if="showSchemas && followed"
      class="home-col"
    >
      <CustomPlanCard
        v-if="followed === CUSTOM_PROGRAM"
        :followed="true"
      />
      <ProgramCard
        v-if="followedProgram"
        :program="followedProgram"
        :followed="true"
      />
    </div>
    <section
      v-if="showTrainings"
      class="home-col"
    >
      <div class="list-head">
        <h2>Mijn trainingen</h2>
        <AppButton
          size="small"
          to="/edit/new"
        >
          Nieuw
        </AppButton>
      </div>
      <p
        v-if="trainings.length === 0"
        class="muted"
      >
        Nog geen eigen trainingen. Maak er een, of begin met een voorbeeld.
      </p>
      <TrainingCard
        v-for="training in trainings"
        :key="training.id"
        :training="training"
      />
      <details class="more">
        <summary>{{ PRESETS.length }} voorbeelden</summary>
        <TrainingCard
          v-for="preset in PRESETS"
          :key="preset.presetId"
          :training="preset"
          preset
        />
      </details>
      <button
        type="button"
        class="quiet"
        @click="hide('showTrainings')"
      >
        Trainingen hier verbergen
      </button>
    </section>
  </div>
  <section v-if="showSchemas">
    <details
      class="more"
      :open="!followed"
    >
      <summary>{{ followed ? otherCount === 1 ? 'Nog een schema' : `Nog ${String(otherCount)} schema's` : "Schema's om te volgen" }}</summary>
      <ProgramCard
        v-for="program in others"
        :key="program.id"
        :program="program"
      />
      <CustomPlanCard
        v-if="showCustomOther"
        :followed="false"
      />
    </details>
    <button
      type="button"
      class="quiet"
      @click="hide('showSchemas')"
    >
      Schema's verbergen
    </button>
  </section>
</template>
