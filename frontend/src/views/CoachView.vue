<script setup lang="ts">
import { ask } from '@/composables/useAsk'
import { computed, onMounted, reactive, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'

import ChipTag from '@/components/ui/ChipTag.vue'
import { fetchStravaStatus, type Shoe } from '@/api/strava'
import HeartZones from '@/components/HeartZones.vue'
import LoadLine from '@/components/LoadLine.vue'
import ShoeList from '@/components/ShoeList.vue'
import AlertNote from '@/components/ui/AlertNote.vue'
import ActionRow from '@/components/ui/ActionRow.vue'
import AppButton from '@/components/ui/AppButton.vue'
import AppCard from '@/components/ui/AppCard.vue'
import FormField from '@/components/ui/FormField.vue'
import HintText from '@/components/ui/HintText.vue'
import SelectField from '@/components/ui/SelectField.vue'
import TimeField from '@/components/ui/TimeField.vue'
import SheetPanel from '@/components/ui/SheetPanel.vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import StatTile from '@/components/ui/StatTile.vue'
import { isOnline, showToast, syncNow } from '@/composables/useAppState'
import { runnerNames, runners, runnerVdot } from '@/composables/useRunners'
import { useSetting } from '@/composables/useSetting'
import { estimatedMaxHr } from '@/composables/useAthlete'
import { currentDay } from '@/composables/useDay'
import { allRuns, CUSTOM_PROGRAM, currentVdot, daysUntil, formatDay, plansList, profile, saveProfile, targetText } from '@/domain/app-data'
import * as Coach from '@/domain/coach'
import * as Stats from '@/domain/stats'
import { newId, Store, track } from '@/domain/storage'
import { readTypedTime } from '@/domain/typed-time'
import type { ProfileRecord } from '@/domain/types'
import * as Workout from '@/domain/workout'
import * as Zones from '@/domain/zones'

/** "Coach": level and paces, heart-rate zones, race goal, load and the custom plan. */
const router = useRouter()
const today = currentDay
const showSchemas = useSetting('showSchemas')
const tomorrow = Stats.addDays(today.value, 1)

const data = computed(() => {
  track()
  const athlete = profile()
  const vdot = currentVdot()
  return {
    athlete,
    vdot,
    paces: vdot ? Zones.trainingPaces(vdot) : null,
    plans: plansList(),
    warnings: Coach.warnings({ history: allRuns(), trainings: Store.trainings.all(), today: today.value }),
  }
})
const levelSheet = ref(false)
const goalSheet = ref(false)
const predicted5k = computed(() => (data.value.vdot ? Zones.predictTime(data.value.vdot, 5000) : null))
const vdotText = (value: number): string => String(value).replace('.', ',')
const goalDistances = Zones.RACE_DISTANCES.filter((distance) => distance.meters >= 5000)
const distanceOptions = (list: typeof Zones.RACE_DISTANCES): { value: string; label: string }[] => list.map((distance) => ({ value: String(distance.meters), label: distance.label }))
const raceOptions = distanceOptions(Zones.RACE_DISTANCES)
const goalOptions = distanceOptions(goalDistances)
const planGoalOptions = Object.entries(Coach.GOALS).map(([meters, item]) => ({ value: meters, label: item.label }))
const dayOptions = [{ value: '2', label: '2' }, { value: '3', label: '3' }]

const durationText = (seconds: number | null | undefined): string => (seconds ? Workout.formatDuration(seconds) : '')

interface LevelForm { raceDistance: string; raceTime: string; raceDate: string; maxHr: string; restHr: string }
interface GoalForm { goalName: string; goalDistance: string; goalDate: string; goalTime: string }
interface PlanForm { goalDistance: string; goalDate: string; startDate: string; days: string }

const estimate = computed(() => estimatedMaxHr())
const level = reactive<LevelForm>({ raceDistance: '', raceTime: '', raceDate: '', maxHr: '', restHr: '' })
const goal = reactive<GoalForm>({ goalName: '', goalDistance: '', goalDate: '', goalTime: '' })
const plan = reactive<PlanForm>({ goalDistance: '5000', goalDate: '', startDate: tomorrow, days: '2' })

/** The level as it was when its sheet opened: only what is changed in the sheet is saved. */
let levelBefore: LevelForm = { ...level }
let goalBefore: GoalForm = { ...goal }
const levelErrors = reactive({ raceDistance: '', raceTime: '' })
const goalError = ref('')

function openLevel(): void {
  const p = profile()
  levelBefore = {
    raceDistance: p.raceDistance ? String(p.raceDistance) : '',
    raceTime: durationText(p.raceTime),
    raceDate: p.raceDate ?? '',
    maxHr: p.maxHr ? String(p.maxHr) : '',
    restHr: p.restHr ? String(p.restHr) : '',
  }
  Object.assign(level, levelBefore)
  Object.assign(levelErrors, { raceDistance: '', raceTime: '' })
  levelSheet.value = true
}

function openGoal(): void {
  const p = profile()
  goalBefore = { goalName: p.goalName ?? '', goalDistance: p.goalDistance ? String(p.goalDistance) : '', goalDate: p.goalDate ?? '', goalTime: durationText(p.goalTime) }
  Object.assign(goal, goalBefore)
  goalError.value = ''
  goalSheet.value = true
}

function fillPlan(): void {
  const p = profile()
  plan.goalDistance = String(p.goalDistance && Coach.GOALS[p.goalDistance] ? p.goalDistance : 5000)
  plan.goalDate = p.goalDate && daysUntil(p.goalDate) >= 28 ? p.goalDate : ''
  plan.days = String(p.daysPerWeek === 3 ? 3 : 2)
}
fillPlan()

/** The typed time in seconds, null when empty, undefined when it cannot be used. */
function parseTime(text: string): number | null | undefined {
  if (!text.trim()) return null
  const seconds = readTypedTime(text)
  // The server refuses a profile with a time outside these limits (ProfileCleaner).
  return seconds >= 60 && seconds <= 24 * 3600 ? seconds : undefined
}
const TIME_ERROR = 'Vul de tijd in als 27:30 of 1:05:00'

/** Leaves out what was not touched, so a value that came in from another device meanwhile stays. A number field gives a number. */
function changed<Form extends object>(form: Form, before: Form, values: Record<keyof Form, unknown>): Partial<ProfileRecord> {
  return Object.fromEntries((Object.keys(before) as (keyof Form)[]).filter((key) => String(form[key]) !== String(before[key])).map((key) => [key, values[key]]))
}

function saveLevel(): void {
  const raceTime = parseTime(level.raceTime)
  levelErrors.raceTime = raceTime === undefined ? TIME_ERROR : ''
  levelErrors.raceDistance = raceTime && !level.raceDistance ? 'Kies de afstand die bij deze tijd hoort' : ''
  if (levelErrors.raceTime || levelErrors.raceDistance) return
  saveProfile(changed(level, levelBefore, {
    raceDistance: level.raceDistance ? Number(level.raceDistance) : null,
    raceTime,
    raceDate: level.raceDate || null,
    maxHr: level.maxHr ? Number(level.maxHr) : null,
    restHr: level.restHr ? Number(level.restHr) : null,
  }))
  levelSheet.value = false
  saved()
}

function saveGoal(): void {
  const goalTime = parseTime(goal.goalTime)
  goalError.value = goalTime === undefined ? TIME_ERROR : ''
  if (goalError.value) return
  saveProfile(changed(goal, goalBefore, {
    goalName: goal.goalName.trim() || null,
    goalDistance: goal.goalDistance ? Number(goal.goalDistance) : null,
    goalDate: goal.goalDate || null,
    goalTime,
  }))
  goalSheet.value = false
  saved()
  fillPlan()
}

function saved(): void {
  void syncNow()
  showToast('Opgeslagen')
}

const goalNeeds = computed(() => {
  const p = data.value.athlete
  return p.goalDistance && p.goalTime ? Zones.vdotFromRace(p.goalDistance, p.goalTime) : null
})

// ---- shoes (Strava) ----
const shoes = ref<Shoe[]>([])
const activeShoes = computed(() => shoes.value.filter((shoe) => !shoe.retired))
onMounted(() => {
  if (!isOnline()) return
  fetchStravaStatus()
    .then((status) => {
      if (status.connected) shoes.value = status.shoes
    })
    .catch(() => undefined)
})

// ---- custom plan ----
const weeks = ref<Coach.PlanWeek[] | null>(null)

function planOptions(): Coach.PlanOptions {
  const athlete = profile()
  const distance = Number(plan.goalDistance)
  return {
    goalDistance: distance,
    goalDate: plan.goalDate,
    startDate: plan.startDate,
    daysPerWeek: Number(plan.days),
    vdot: currentVdot(),
    steadyVdot: runners.value ? runnerVdot('steady') : null,
    goalTime: athlete.goalDistance === distance ? (athlete.goalTime ?? null) : null,
    planId: `plan-${newId().slice(0, 12)}`,
  }
}

function submitPlan(mode: 'preview' | 'create'): void {
  const options = planOptions()
  let generated: Coach.PlanWeek[]
  try {
    generated = Coach.generatePlan(options)
  } catch (error) {
    showToast(error instanceof Error ? error.message : String(error))
    return
  }
  if (mode === 'create') {
    const trainings = Coach.planToTrainings(generated)
    for (const training of trainings) Store.trainings.put(training)
    saveProfile({ daysPerWeek: options.daysPerWeek ?? 2, activeProgram: CUSTOM_PROGRAM })
    void syncNow()
    showToast(`${String(trainings.length)} trainingen ingepland`)
    void router.push('/plan')
    return
  }
  weeks.value = generated
}

const weekRest = (week: Coach.PlanWeek): string => `, ${Coach.PHASE_LABELS[week.phase]}${week.recovery ? ', herstelweek' : ''}, ${String(week.minutes)} min`
const sessionName = (name: string): string => name.split(': ').slice(1).join(': ')
const sessionTargets = (session: Workout.Training): string[] => [...new Set(Workout.flatten(session as never).map((step) => step.target).filter(Boolean))] as string[]
const sessionCount = computed(() => (weeks.value ?? []).reduce((total, week) => total + week.sessions.length, 0))

async function removePlan(id: string): Promise<void> {
  const list = Store.trainings.all().filter((training) => training.planId === id)
  if (!(await ask({ title: 'Schema verwijderen?', text: `${String(list.length)} trainingen gaan uit je planning. Je geschiedenis blijft staan.`, yes: 'Verwijderen', danger: true }))) return
  for (const training of list) Store.trainings.remove(training.id)
  void syncNow()
}
</script>

<template>
  <section class="coach">
    <PageHeader title="Coach" />
    <p class="figure">
      <template v-if="predicted5k">
        <strong>{{ Workout.formatDuration(predicted5k) }}</strong> op 5 km, VDOT {{ vdotText(data.vdot ?? 0) }}
      </template>
      <template v-else>
        Vul een wedstrijd of tijdrit in voor je tempo's.
      </template>
    </p>
    <div class="plan-open">
      <AppButton
        variant="primary"
        @click="openLevel"
      >
        Niveau aanpassen
      </AppButton>
      <AppButton @click="openGoal">
        Wedstrijddoel
      </AppButton>
    </div>
    <AlertNote
      v-for="warning in data.warnings"
      :key="warning.code"
    >
      {{ warning.text }}
    </AlertNote>

    <SheetPanel
      :open="levelSheet"
      title="Mijn niveau"
      @close="levelSheet = false"
    >
    <form @submit.prevent="saveLevel">
      <HintText>
        Vul een recente wedstrijd of tijdrit in (voluit gelopen, liefst 5 of 10 km). Daaruit volgen je tempo's voor de Souplessemethode (Klaas Lok).
      </HintText>
      <HintText v-if="runners">
        Jullie lopen samen, dus vul hier de tijd van {{ runners.fast ?? 'de snelste' }} in. De tijd van {{ runnerNames.steady }} staat bij
        <RouterLink to="/settings/samen">
          Samen lopen
        </RouterLink>.
      </HintText>
      <SelectField
        v-model="level.raceDistance"
        label="Afstand"
        name="raceDistance"
        :options="raceOptions"
        :error="levelErrors.raceDistance"
      >
        <template #before>
          <option value="">
            Kies…
          </option>
        </template>
      </SelectField>
      <TimeField
        v-model="level.raceTime"
        label="Tijd"
        name="raceTime"
        :error="levelErrors.raceTime"
      />
      <FormField
        v-model="level.raceDate"
        label="Datum"
        name="raceDate"
        type="date"
        :max="today"
      />
      <div class="plan-add">
        <FormField
          v-model="level.maxHr"
          label="Max. hartslag"
          name="maxHr"
          type="number"
          inputmode="numeric"
          min="120"
          max="230"
        />
        <FormField
          v-model="level.restHr"
          label="Rusthartslag"
          name="restHr"
          type="number"
          inputmode="numeric"
          min="30"
          max="110"
        />
      </div>
      <HintText v-if="!level.maxHr && estimate">
        Weet je je maximum niet? Voor jouw leeftijd is het ongeveer {{ estimate }}.
        <AppButton @click="level.maxHr = String(estimate)">
          Vul {{ estimate }} in
        </AppButton>
      </HintText>
      <AppButton
        variant="primary"
        type="submit"
      >
        Opslaan
      </AppButton>
    </form>

    </SheetPanel>

    <section v-if="data.vdot && data.paces">
      <h2>Jouw tempo's</h2>
      <AlertNote v-if="data.athlete.raceDate && daysUntil(data.athlete.raceDate) < -120">
        Je racetijd is ouder dan 4 maanden: loop een nieuwe tijdrit voor actuele tempo's.
      </AlertNote>
      <ul class="pace-list">
        <li
          v-for="(zone, key) in Zones.SOUPLESSE_ZONES"
          :key="key"
        >
          <span><b>{{ zone.label }}</b><small>{{ zone.use }}</small></span><strong>{{ Zones.formatRange(data.paces[key]) }}</strong>
        </li>
        <li>
          <span><b>{{ Zones.PACE_ZONES.easy.label }}</b><small>Inlopen, uitlopen, dribbelen en de wisselduurloop.</small></span><strong>{{ Zones.formatRange(data.paces.easy) }}</strong>
        </li>
      </ul>
      <HintText>
        Loop snel maar ontspannen en herstel over dezelfde afstand: 20 seconden wandelen, dan dribbelen.
      </HintText>
      <details class="more">
        <summary>Klassieke zones (Daniels)</summary>
        <ul class="pace-list">
          <li
            v-for="(zone, key) in Zones.PACE_ZONES"
            :key="key"
          >
            <b>{{ zone.label }}</b><strong>{{ Zones.formatRange(data.paces[key]) }}</strong>
          </li>
        </ul>
      </details>
      <h2>Voorspelde wedstrijdtijden</h2>
      <div class="race-times">
        <StatTile
          v-for="distance in goalDistances"
          :key="distance.meters"
          :value="Workout.formatDuration(Zones.predictTime(data.vdot, distance.meters) ?? 0)"
          :label="distance.label"
        />
      </div>
    </section>
    <HeartZones />

    <div class="coach-shoes">
      <AppCard
        v-if="activeShoes.length"
        title="Schoenen"
        note="Strava"
      >
        <ShoeList :shoes="activeShoes" />
        <HintText>
          Een loopschoen gaat zo'n 600-800 km mee; daarna dempt hij merkbaar minder.
        </HintText>
      </AppCard>
    </div>

    <SheetPanel
      :open="goalSheet"
      title="Wedstrijddoel"
      @close="goalSheet = false"
    >
    <form @submit.prevent="saveGoal">
      <FormField
        v-model="goal.goalName"
        label="Naam"
        name="goalName"
        type="text"
        maxlength="60"
        placeholder="Bijv. Singelloop Utrecht"
      />
      <SelectField
        v-model="goal.goalDistance"
        label="Afstand"
        name="goalDistance"
        :options="goalOptions"
      >
        <template #before>
          <option value="">
            Kies…
          </option>
        </template>
      </SelectField>
      <FormField
        v-model="goal.goalDate"
        label="Datum"
        name="goalDate"
        type="date"
        :min="today"
      />
      <TimeField
        v-model="goal.goalTime"
        label="Streeftijd (optioneel)"
        name="goalTime"
        :error="goalError"
      />
      <HintText v-if="goalNeeds">
        Daarvoor heb je VDOT {{ vdotText(goalNeeds) }} nodig<template v-if="data.vdot">; nu {{ vdotText(data.vdot) }}</template>.
      </HintText>
      <AppButton
        variant="primary"
        type="submit"
      >
        Opslaan
      </AppButton>
    </form>
    </SheetPanel>

    <section>
      <h2>Belasting</h2>
      <LoadLine />
      <HintText>
        Zwaarte maal minuten, deze week tegen je gemiddelde van vier weken. Tussen 0,8 en 1,3 bouw je veilig op, boven 1,5 wordt de kans op blessures groter.
      </HintText>
    </section>

    <AppCard
      v-if="showSchemas"
      as="form"
      title="Schema op maat"
      @submit.prevent
    >
      <HintText>
        Korte intervallen van 200 en 400 m, om de week een wisselduurloop of 800 tot 1000 m. Elke vierde week is rustiger. De trainingen komen met jouw tempo's in je planning.
      </HintText>
      <SelectField
        v-model="plan.goalDistance"
        label="Doel"
        name="goalDistance"
        :options="planGoalOptions"
      />
      <FormField
        v-model="plan.goalDate"
        label="Wedstrijddatum"
        name="goalDate"
        type="date"
        :min="Stats.addDays(today, 28)"
        required
      />
      <FormField
        v-model="plan.startDate"
        label="Beginnen op"
        name="startDate"
        type="date"
        :min="today"
        required
      />
      <SelectField
        v-model="plan.days"
        label="Dagen per week"
        name="days"
        :options="dayOptions"
      />
      <HintText v-if="!data.vdot">
        Tip: vul eerst je niveau in, dan krijgen de stappen echte tempo's.
      </HintText>
      <ActionRow>
        <AppButton
          type="submit"
          @click.prevent="submitPlan('preview')"
        >
          Voorbeeld
        </AppButton>
        <AppButton
          variant="primary"
          type="submit"
          @click.prevent="submitPlan('create')"
        >
          Inplannen
        </AppButton>
      </ActionRow>
      <div class="plan-preview">
        <template v-if="weeks">
          <details
            v-for="week in weeks"
            :key="week.week"
            class="plan-week"
          >
            <summary><strong>Week {{ week.week }}</strong>{{ weekRest(week) }}</summary>
            <div
              v-for="session in week.sessions"
              :key="session.date"
              class="plan-session"
            >
              <span class="plan-day">{{ formatDay(session.date) }}</span>
              <strong>{{ sessionName(session.name) }}</strong>
              <HintText as="span">{{ Workout.outline(session) }}</HintText>
              <template
                v-for="target in sessionTargets(session)"
                :key="target"
              >
                <ChipTag>{{ targetText(target as never, data.vdot) }}</ChipTag>{{ ' ' }}
              </template>
            </div>
          </details>
          <HintText>
            {{ sessionCount }} trainingen.
          </HintText>
        </template>
      </div>
    </AppCard>

    <AppCard
      v-if="showSchemas && data.plans.length"
      title="Mijn schema's"
    >
      <div
        v-for="item in data.plans"
        :key="item.id"
        class="plan-row"
      >
        <div>
          <strong>{{ item.name }}</strong>
          <HintText as="span">{{ item.finished }}/{{ item.count }} gedaan, {{ formatDay(item.first ?? '') }} – {{ formatDay(item.last ?? '') }}<template v-if="item.next">, volgende: {{ formatDay(item.next.d) }}</template></HintText>
        </div>
        <AppButton
          variant="danger"
          size="small"
          @click="removePlan(item.id)"
        >
          Verwijderen
        </AppButton>
      </div>
    </AppCard>
  </section>
</template>
