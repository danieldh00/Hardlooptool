<script setup lang="ts">
import { computed, reactive, ref } from 'vue'

import AppButton from '@/components/ui/AppButton.vue'
import FormField from '@/components/ui/FormField.vue'
import HintText from '@/components/ui/HintText.vue'
import SelectField from '@/components/ui/SelectField.vue'
import SheetPanel from '@/components/ui/SheetPanel.vue'
import { showToast, syncNow } from '@/composables/useAppState'
import { currentDay } from '@/composables/useDay'
import { allSessions } from '@/composables/useSessions'
import { profile, saveProfile } from '@/domain/app-data'
import { goalProgress } from '@/domain/insight'
import { hasDistance, SPORT_COLORS, SPORT_NAMES, SPORTS, type SportKind } from '@/domain/sport'
import { track } from '@/domain/storage'
import type { TrainingGoal } from '@/domain/types'

/** Own goals per week, month or year: how far along, whether that is on schedule, and the periods before. */
const MAX_GOALS = 12
const UNITS: Record<TrainingGoal['measure'], string> = { km: 'km', hours: 'uur', count: 'keer' }
const PERIODS: Record<TrainingGoal['period'], { name: string; now: string; row: string }> = {
  week: { name: 'week', now: 'deze week', row: 'weken' },
  month: { name: 'maand', now: 'deze maand', row: 'maanden' },
  year: { name: 'jaar', now: 'dit jaar', row: 'jaren' },
}
const goals = computed(() => {
  track()
  return profile().goals ?? []
})
const items = computed(() => goals.value.map((goal, index) => ({ goal, index, progress: goalProgress(goal, allSessions.value, currentDay.value) })))

const number = (value: number, goal: TrainingGoal): string => value.toLocaleString('nl-NL', { maximumFractionDigits: goal.measure !== 'count' && value < 1000 ? 1 : 0 })
const title = (goal: TrainingGoal): string => `${goal.sport ? SPORT_NAMES[goal.sport] : 'Alle sporten'}, ${number(goal.target, goal)} ${UNITS[goal.measure]} per ${PERIODS[goal.period].name}`
function status({ goal, progress }: (typeof items.value)[number]): string {
  if (progress.part >= 1) return `Gehaald${progress.streak > 1 ? `, ${String(progress.streak)} ${PERIODS[goal.period].row} op rij` : ''}.`
  const left = `Nog ${number(goal.target - progress.done, goal)} ${UNITS[goal.measure]}`
  const days = progress.daysLeft === 0 ? 'vandaag is de laatste dag' : `nog ${String(progress.daysLeft)} ${progress.daysLeft === 1 ? 'dag' : 'dagen'}`
  const ahead = (progress.part - progress.pace) * goal.target
  // A week is too short to call someone behind after two rest days.
  const schedule = goal.period === 'week' || Math.abs(progress.part - progress.pace) < 0.03 ? '' : ` Je ligt ${number(Math.abs(ahead), goal)} ${UNITS[goal.measure]} ${ahead > 0 ? 'voor' : 'achter'} op schema.`
  return `${left}, ${days}.${schedule}`
}
const color = (goal: TrainingGoal): string => (goal.sport ? SPORT_COLORS[goal.sport] : 'var(--accent)')
const height = (done: number, goal: TrainingGoal): string => `${String(Math.min(100, Math.round((done / goal.target) * 80)))}%`

// ---- add and change ----
const editing = ref<number | null>(null)
const open = ref(false)
const form = reactive({ sport: '', measure: 'km', period: 'week', target: '' })
const sportOptions = SPORTS.map((sport) => ({ value: sport, label: SPORT_NAMES[sport] }))
const measureOptions = computed(() => [
  ...(form.sport === '' || hasDistance(form.sport as SportKind) ? [{ value: 'km', label: 'Kilometers' }] : []),
  { value: 'hours', label: 'Uren' },
  { value: 'count', label: 'Aantal trainingen' },
])
function edit(index: number | null): void {
  const goal = index === null ? null : goals.value[index]
  Object.assign(form, goal ? { ...goal, sport: goal.sport ?? '', target: String(goal.target) } : { sport: 'run', measure: 'km', period: 'week', target: '' })
  editing.value = index
  open.value = true
}
function store(list: TrainingGoal[], text: string): void {
  saveProfile({ goals: list.length ? list : null })
  void syncNow()
  showToast(text)
  open.value = false
}
function save(): void {
  const target = Number(form.target)
  if (!Number.isInteger(target) || target < 1 || target > 100_000) {
    showToast('Vul een heel getal in, 1 of meer')
    return
  }
  const measure = measureOptions.value.some((option) => option.value === form.measure) ? form.measure : 'hours'
  const goal: TrainingGoal = { sport: form.sport === '' ? null : (form.sport as SportKind), measure: measure as TrainingGoal['measure'], period: form.period as TrainingGoal['period'], target }
  store(editing.value === null ? [...goals.value, goal] : goals.value.map((old, index) => (index === editing.value ? goal : old)), 'Opgeslagen')
}
</script>

<template>
  <div class="goals">
    <p v-if="items.length === 0">
      Stel een doel voor een week, maand of jaar. Alles wat je traint telt vanzelf mee.
    </p>
    <article
      v-for="item in items"
      :key="item.index"
      :style="{ '--c': color(item.goal) }"
    >
      <h2>{{ title(item.goal) }}</h2>
      <p class="goal-now">
        <strong>{{ number(item.progress.done, item.goal) }}</strong> {{ UNITS[item.goal.measure] }} {{ PERIODS[item.goal.period].now }}
      </p>
      <div
        class="goal-bar"
        role="img"
        :aria-label="`${String(Math.round(item.progress.part * 100))}% van je doel`"
      >
        <i :style="{ width: `${String(Math.min(100, item.progress.part * 100))}%` }" />
        <b
          v-if="item.progress.part < 1"
          :style="{ left: `${String(item.progress.pace * 100)}%` }"
        />
      </div>
      <p>{{ status(item) }}</p>
      <div
        v-if="item.progress.past.length > 1"
        class="goal-past"
        role="img"
        :aria-label="`Vorige ${PERIODS[item.goal.period].row}: ${item.progress.past.map((past) => `${number(past.done, item.goal)}${past.met ? ', gehaald' : ''}`).join('; ')}`"
      >
        <span
          v-for="past in item.progress.past"
          :key="past.start"
        ><i
          :class="{ met: past.met }"
          :style="{ height: height(past.done, item.goal) }"
        /></span>
      </div>
      <p
        v-if="item.progress.past.length > 1"
        class="muted small"
      >
        De {{ item.progress.past.length }} {{ PERIODS[item.goal.period].row }} hiervoor; de lijn is je doel.
      </p>
      <AppButton
        size="small"
        :aria-label="`Aanpassen: ${title(item.goal)}`"
        @click="edit(item.index)"
      >
        Aanpassen
      </AppButton>
    </article>
    <AppButton
      v-if="items.length < MAX_GOALS"
      variant="primary"
      @click="edit(null)"
    >
      Doel toevoegen
    </AppButton>
    <HintText v-if="items.length">
      Het streepje in de balk is waar je vandaag op schema zou zijn.
    </HintText>

    <SheetPanel
      :open="open"
      :title="editing === null ? 'Nieuw doel' : 'Doel aanpassen'"
      @close="open = false"
    >
      <form @submit.prevent="save">
        <SelectField
          v-model="form.sport"
          label="Sport"
          name="sport"
          :options="sportOptions"
        >
          <template #before>
            <option value="">
              Alle sporten samen
            </option>
          </template>
        </SelectField>
        <SelectField
          v-model="form.period"
          label="Per"
          name="period"
          :options="[{ value: 'week', label: 'Week' }, { value: 'month', label: 'Maand' }, { value: 'year', label: 'Jaar' }]"
        />
        <SelectField
          v-model="form.measure"
          label="Wat tel je"
          name="measure"
          :options="measureOptions"
        />
        <FormField
          v-model="form.target"
          label="Hoeveel"
          name="target"
          type="number"
          inputmode="numeric"
          min="1"
          max="100000"
          required
        />
        <div class="actions">
          <AppButton
            variant="primary"
            type="submit"
          >
            Opslaan
          </AppButton>
          <AppButton
            v-if="editing !== null"
            variant="danger"
            @click="store(goals.filter((_, index) => index !== editing), 'Doel verwijderd')"
          >
            Verwijderen
          </AppButton>
        </div>
      </form>
    </SheetPanel>
  </div>
</template>

<style scoped>
article { margin-bottom: 26px; padding-bottom: 26px; border-bottom: 1px solid var(--line); }
h2 { margin: 0 0 8px; font-size: 1.4rem; }
p { margin: 8px 0; }
.goal-now { color: var(--muted); }
.goal-now strong { color: var(--text); font-stretch: var(--narrow); font-weight: 640; font-size: 3.4rem; line-height: 1; font-variant-numeric: tabular-nums; }
.goal-bar { position: relative; height: 14px; background: var(--field); }
.goal-bar i { display: block; height: 100%; background: var(--c); }
.goal-bar b { position: absolute; top: -4px; bottom: -4px; width: 2px; margin-left: -1px; background: var(--text); }
.goal-past { position: relative; display: flex; gap: 6px; height: 70px; margin-top: 16px; }
/* 100% of the goal lies at 80% of the height, so doing more still shows. */
.goal-past::after { content: ''; position: absolute; left: 0; right: 0; bottom: 80%; height: 1px; background: var(--text); opacity: .5; }
.goal-past span { flex: 1; max-width: 48px; display: flex; align-items: flex-end; }
.goal-past i { width: 100%; min-height: 2px; background: color-mix(in srgb, var(--text) 24%, var(--bg)); }
.goal-past i.met { background: var(--c); }
</style>
