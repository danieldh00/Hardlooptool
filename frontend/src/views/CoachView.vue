<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'

import ChipTag from '@/components/ui/ChipTag.vue'
import { fetchStravaStatus, type Shoe } from '@/api/strava'
import LoadLine from '@/components/LoadLine.vue'
import ShoeList from '@/components/ShoeList.vue'
import AlertNote from '@/components/ui/AlertNote.vue'
import ActionRow from '@/components/ui/ActionRow.vue'
import AppButton from '@/components/ui/AppButton.vue'
import AppCard from '@/components/ui/AppCard.vue'
import FormField from '@/components/ui/FormField.vue'
import HintText from '@/components/ui/HintText.vue'
import SelectField from '@/components/ui/SelectField.vue'
import SheetPanel from '@/components/ui/SheetPanel.vue'
import StatTile from '@/components/ui/StatTile.vue'
import { isOnline, showToast, syncNow } from '@/composables/useAppState'
import { useSetting } from '@/composables/useSetting'
import { estimatedMaxHr } from '@/composables/useAthlete'
import { allRuns, CUSTOM_PROGRAM, currentVdot, daysUntil, formatDay, isoDay, plansList, profile, saveProfile, targetText } from '@/domain/app-data'
import * as Coach from '@/domain/coach'
import * as Stats from '@/domain/stats'
import { newId, Store, track } from '@/domain/storage'
import * as Workout from '@/domain/workout'
import * as Zones from '@/domain/zones'

/** "Coach": level and paces, heart-rate zones, race goal, load and the custom plan. */
const router = useRouter()
const today = isoDay()
const showSchemas = useSetting('showSchemas')
const tomorrow = Stats.addDays(today, 1)

const data = computed(() => {
  track()
  const athlete = profile()
  const vdot = currentVdot()
  return {
    athlete,
    vdot,
    paces: vdot ? Zones.trainingPaces(vdot) : null,
    hr: Zones.hrZones(athlete.maxHr ?? null, athlete.restHr ?? null),
    plans: plansList(),
    warnings: Coach.warnings({ history: allRuns(), trainings: Store.trainings.all(), today }),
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

/** Fills the forms from the stored profile (on load and after a save). */
function fill(): void {
  const p = profile()
  level.raceDistance = p.raceDistance ? String(p.raceDistance) : ''
  level.raceTime = durationText(p.raceTime)
  level.raceDate = p.raceDate ?? ''
  level.maxHr = p.maxHr ? String(p.maxHr) : ''
  level.restHr = p.restHr ? String(p.restHr) : ''
  goal.goalName = p.goalName ?? ''
  goal.goalDistance = p.goalDistance ? String(p.goalDistance) : ''
  goal.goalDate = p.goalDate ?? ''
  goal.goalTime = durationText(p.goalTime)
  plan.goalDistance = String(p.goalDistance && Coach.GOALS[p.goalDistance] ? p.goalDistance : 5000)
  plan.goalDate = p.goalDate && daysUntil(p.goalDate) >= 28 ? p.goalDate : ''
  plan.days = String(p.daysPerWeek === 3 ? 3 : 2)
}
fill()

function parseTime(text: string, message: string): number | null | undefined {
  if (!text.trim()) return null
  const seconds = Workout.parseDuration(text)
  if (!(seconds >= 60)) {
    showToast(message)
    return undefined
  }
  return seconds
}

function saveLevel(): void {
  const raceTime = parseTime(level.raceTime, 'Tijd als mm:ss of u:mm:ss')
  if (raceTime === undefined) return
  saveProfile({
    raceDistance: level.raceDistance ? Number(level.raceDistance) : null,
    raceTime,
    raceDate: level.raceDate || null,
    maxHr: level.maxHr ? Number(level.maxHr) : null,
    restHr: level.restHr ? Number(level.restHr) : null,
  })
  levelSheet.value = false
  saved()
}

function saveGoal(): void {
  const goalTime = parseTime(goal.goalTime, 'Streeftijd als mm:ss of u:mm:ss')
  if (goalTime === undefined) return
  saveProfile({
    goalName: goal.goalName.trim() || null,
    goalDistance: goal.goalDistance ? Number(goal.goalDistance) : null,
    goalDate: goal.goalDate || null,
    goalTime,
  })
  goalSheet.value = false
  saved()
}

function saved(): void {
  void syncNow()
  showToast('Opgeslagen')
  fill()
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

const weekRest = (week: Coach.PlanWeek): string => ` · ${Coach.PHASE_LABELS[week.phase]}${week.recovery ? ' · herstelweek' : ''} · ${String(week.minutes)} min`
const sessionName = (name: string): string => name.split(': ').slice(1).join(': ')
const sessionTargets = (session: Workout.Training): string[] => [...new Set(Workout.flatten(session as never).map((step) => step.target).filter(Boolean))] as string[]
const sessionCount = computed(() => (weeks.value ?? []).reduce((total, week) => total + week.sessions.length, 0))

function removePlan(id: string): void {
  const list = Store.trainings.all().filter((training) => training.planId === id)
  if (!confirm(`Dit schema (${String(list.length)} trainingen) uit je planning verwijderen? Je geschiedenis blijft staan.`)) return
  for (const training of list) Store.trainings.remove(training.id)
  void syncNow()
}
</script>

<template>
  <section class="coach">
    <h2>Coach</h2>
    <AlertNote
      v-for="warning in data.warnings"
      :key="warning.code"
    >
      {{ warning.text }}
    </AlertNote>

    <AppCard class="hero">
      <span class="kicker">Souplesse · 2× per week</span>
      <div class="route-stats">
        <StatTile
          :value="predicted5k ? Workout.formatDuration(predicted5k) : '–'"
          label="voorspelde 5 km"
        />
        <StatTile
          :value="data.vdot ? vdotText(data.vdot) : '–'"
          label="VDOT"
        />
      </div>
      <HintText v-if="!data.vdot">
        Vul een recente wedstrijd of tijdrit in voor je tempo's.
      </HintText>
      <div class="actions">
        <AppButton
          variant="primary"
          @click="levelSheet = true"
        >
          Niveau aanpassen
        </AppButton>
        <AppButton @click="goalSheet = true">
          Wedstrijddoel
        </AppButton>
      </div>
    </AppCard>
    <SheetPanel
      :open="levelSheet"
      title="Mijn niveau"
      @close="levelSheet = false"
    >
    <form @submit.prevent="saveLevel">
      <HintText>
        Vul een recente wedstrijd of tijdrit in (voluit gelopen, liefst 5 of 10 km). Daaruit volgen je tempo's voor de Souplessemethode (Klaas Lok).
      </HintText>
      <SelectField
        v-model="level.raceDistance"
        label="Afstand"
        name="raceDistance"
        :options="raceOptions"
      >
        <template #before>
          <option value="">
            Kies…
          </option>
        </template>
      </SelectField>
      <FormField
        v-model="level.raceTime"
        label="Tijd"
        name="raceTime"
        type="text"
        inputmode="numeric"
        placeholder="u:mm:ss of mm:ss"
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

    <AppCard
      v-if="data.vdot && data.paces"
      title="Jouw tempo's"
      :note="`VDOT ${vdotText(data.vdot)}`"
    >
      <AlertNote v-if="data.athlete.raceDate && daysUntil(data.athlete.raceDate) < -120">
        Je racetijd is ouder dan 4 maanden: loop een nieuwe tijdrit voor actuele tempo's.
      </AlertNote>
      <table class="zones">
        <template
          v-for="(zone, key) in Zones.SOUPLESSE_ZONES"
          :key="key"
        >
          <tr><th>{{ zone.label }}</th><td>{{ Zones.formatRange(data.paces[key]) }}</td></tr>
          <tr class="zone-use"><td colspan="2">{{ zone.use }}</td></tr>
        </template>
        <tr><th>{{ Zones.PACE_ZONES.easy.label }}</th><td>{{ Zones.formatRange(data.paces.easy) }}</td></tr>
        <tr class="zone-use"><td colspan="2">Inlopen, uitlopen, dribbelen en de wisselduurloop.</td></tr>
      </table>
      <HintText>
        Souplesse: snel maar ontspannen, herstel over dezelfde afstand (200 m snel, 200 m herstel: eerst ~20 s wandelen, dan dribbelen). Verzuren is niet de bedoeling.
      </HintText>
      <details>
        <summary class="muted small">
          Klassieke zones (Daniels)
        </summary>
        <table class="zones">
          <tr
            v-for="(zone, key) in Zones.PACE_ZONES"
            :key="key"
          >
            <th>{{ zone.label }}</th><td>{{ Zones.formatRange(data.paces[key]) }}</td>
          </tr>
        </table>
      </details>
      <h4>Voorspelde wedstrijdtijden</h4>
      <table class="zones">
        <tr
          v-for="distance in goalDistances"
          :key="distance.meters"
        >
          <th>{{ distance.label }}</th><td>{{ Workout.formatDuration(Zones.predictTime(data.vdot, distance.meters) ?? 0) }}</td>
        </tr>
      </table>
      <HintText>
        Stappen met een doeltempo (vlag-icoon in de editor) tonen en noemen dit tempo tijdens het lopen.
      </HintText>
    </AppCard>
    <AppCard
      v-if="data.hr"
      title="Hartslagzones"
      note="Karvonen"
    >
      <table class="zones">
        <tr
          v-for="zone in data.hr"
          :key="zone.label"
        >
          <th>{{ zone.label }}</th><td>{{ zone.bpm[0] }}–{{ zone.bpm[1] }} spm</td>
        </tr>
      </table>
    </AppCard>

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
      <FormField
        v-model="goal.goalTime"
        label="Streeftijd (optioneel)"
        name="goalTime"
        type="text"
        inputmode="numeric"
        placeholder="u:mm:ss of mm:ss"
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

    <AppCard title="Belasting">
      <LoadLine />
      <HintText>
        Belasting = RPE × minuten per loopje. De verhouding vergelijkt de afgelopen week met je gemiddelde van 4 weken: tussen 0,8 en 1,3 is veilig opbouwen, boven 1,5 neemt de kans op blessures duidelijk toe.
      </HintText>
    </AppCard>

    <AppCard
      v-if="showSchemas"
      as="form"
      title="Schema op maat"
      @submit.prevent
    >
      <HintText>
        Een schema naar je wedstrijd volgens de Souplessemethode: korte intervallen (~200/400 m) en om de week een wisselduurloop of ~800-1000 m, elke 4e week rustiger en afbouwen voor de wedstrijd. Geen lange langzame duurlopen. De trainingen komen in je planning, met doeltempo's uit je niveau.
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
            {{ sessionCount }} trainingen. Tevreden? Tik op Inplannen.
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
          <HintText as="span">{{ item.finished }}/{{ item.count }} gedaan · {{ formatDay(item.first ?? '') }} – {{ formatDay(item.last ?? '') }}<template v-if="item.next"> · volgende: {{ formatDay(item.next.d) }}</template></HintText>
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
