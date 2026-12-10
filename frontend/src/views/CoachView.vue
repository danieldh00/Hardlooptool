<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'

import { fetchStravaStatus, type Shoe } from '@/api/strava'
import LoadLine from '@/components/LoadLine.vue'
import { isOnline, showToast, syncNow } from '@/composables/useAppState'
import { allRuns, CUSTOM_PROGRAM, currentVdot, daysUntil, formatDay, isoDay, plansList, profile, saveProfile, targetText } from '@/domain/app-data'
import * as Coach from '@/domain/coach'
import * as Stats from '@/domain/stats'
import { newId, Store, track } from '@/domain/storage'
import * as Workout from '@/domain/workout'
import * as Zones from '@/domain/zones'

/** "Coach": level and paces, heart-rate zones, race goal, load and the custom plan. */
const router = useRouter()
const today = isoDay()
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
const vdotText = (value: number): string => String(value).replace('.', ',')
const goalDistances = Zones.RACE_DISTANCES.filter((distance) => distance.meters >= 5000)
const raceDistances = Zones.RACE_DISTANCES

const durationText = (seconds: number | null | undefined): string => (seconds ? Workout.formatDuration(seconds) : '')

interface LevelForm { raceDistance: string; raceTime: string; raceDate: string; maxHr: string; restHr: string }
interface GoalForm { goalName: string; goalDistance: string; goalDate: string; goalTime: string }
interface PlanForm { goalDistance: string; goalDate: string; startDate: string; days: string }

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
function shoeState(km: number): { icon: string; text: string } {
  return km >= 800 ? { icon: '🔴', text: 'vervangen' } : km >= 600 ? { icon: '🟡', text: 'binnenkort vervangen' } : { icon: '🟢', text: '' }
}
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
    <p
      v-for="warning in data.warnings"
      :key="warning.code"
      class="warning small"
    >
      ⚠️ {{ warning.text }}
    </p>

    <form
      class="card"
      @submit.prevent="saveLevel"
    >
      <h3>Mijn niveau</h3>
      <p class="muted small">
        Vul een recente wedstrijd of tijdrit in (voluit gelopen, liefst 5 of 10 km). Daaruit volgen je tempo's voor de Souplessemethode (Klaas Lok).
      </p>
      <label class="field">Afstand
        <select
          v-model="level.raceDistance"
          name="raceDistance"
        >
          <option value="">Kies…</option>
          <option
            v-for="distance in raceDistances"
            :key="distance.meters"
            :value="String(distance.meters)"
          >{{ distance.label }}</option>
        </select>
      </label>
      <label class="field">Tijd
        <input
          v-model="level.raceTime"
          name="raceTime"
          type="text"
          inputmode="numeric"
          placeholder="u:mm:ss of mm:ss"
        >
      </label>
      <label class="field">Datum <input
        v-model="level.raceDate"
        name="raceDate"
        type="date"
        :max="today"
      ></label>
      <div class="plan-add">
        <label class="field">Max. hartslag <input
          v-model="level.maxHr"
          name="maxHr"
          type="number"
          inputmode="numeric"
          min="120"
          max="230"
        ></label>
        <label class="field">Rusthartslag <input
          v-model="level.restHr"
          name="restHr"
          type="number"
          inputmode="numeric"
          min="30"
          max="110"
        ></label>
      </div>
      <button
        class="btn primary"
        type="submit"
      >
        Opslaan
      </button>
    </form>

    <div
      v-if="data.vdot && data.paces"
      class="card"
    >
      <h3>Jouw tempo's <span class="muted small">VDOT {{ vdotText(data.vdot) }}</span></h3>
      <p
        v-if="data.athlete.raceDate && daysUntil(data.athlete.raceDate) < -120"
        class="warning small"
      >
        Je racetijd is ouder dan 4 maanden: loop een nieuwe tijdrit voor actuele tempo's.
      </p>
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
      <p class="muted small">
        Souplesse: snel maar ontspannen, herstel over dezelfde afstand (200 m snel, 200 m herstel: eerst ~20 s wandelen, dan dribbelen). Verzuren is niet de bedoeling.
      </p>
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
      <p class="muted small">
        Stappen met een doeltempo (🎯 in de editor) tonen en noemen dit tempo tijdens het lopen.
      </p>
    </div>
    <div
      v-if="data.hr"
      class="card"
    >
      <h3>Hartslagzones <span class="muted small">Karvonen</span></h3>
      <table class="zones">
        <tr
          v-for="zone in data.hr"
          :key="zone.label"
        >
          <th>{{ zone.label }}</th><td>{{ zone.bpm[0] }}–{{ zone.bpm[1] }} spm</td>
        </tr>
      </table>
    </div>

    <div class="coach-shoes">
      <div
        v-if="activeShoes.length"
        class="card"
      >
        <h3>Schoenen <span class="muted small">Strava</span></h3>
        <ul class="shoes">
          <li
            v-for="shoe in activeShoes"
            :key="shoe.id ?? shoe.name"
          >
            <span>{{ shoeState(Math.round(shoe.distance / 1000)).icon }} {{ shoe.name }}<template v-if="shoe.primary">{{ ' ' }}<small class="muted">(standaard)</small></template></span>
            <span>{{ Math.round(shoe.distance / 1000) }} km<template v-if="shoeState(Math.round(shoe.distance / 1000)).text"> · {{ shoeState(Math.round(shoe.distance / 1000)).text }}</template></span>
          </li>
        </ul>
        <p class="muted small">
          Een loopschoen gaat zo'n 600-800 km mee; daarna dempt hij merkbaar minder.
        </p>
      </div>
    </div>

    <form
      class="card"
      @submit.prevent="saveGoal"
    >
      <h3>Wedstrijddoel</h3>
      <label class="field">Naam <input
        v-model="goal.goalName"
        name="goalName"
        type="text"
        maxlength="60"
        placeholder="Bijv. Singelloop Utrecht"
      ></label>
      <label class="field">Afstand <select
        v-model="goal.goalDistance"
        name="goalDistance"
      >
        <option value="">Kies…</option>
        <option
          v-for="distance in goalDistances"
          :key="distance.meters"
          :value="String(distance.meters)"
        >{{ distance.label }}</option>
      </select></label>
      <label class="field">Datum <input
        v-model="goal.goalDate"
        name="goalDate"
        type="date"
        :min="today"
      ></label>
      <label class="field">Streeftijd (optioneel)
        <input
          v-model="goal.goalTime"
          name="goalTime"
          type="text"
          inputmode="numeric"
          placeholder="u:mm:ss of mm:ss"
        >
      </label>
      <p
        v-if="goalNeeds"
        class="muted small"
      >
        Daarvoor heb je VDOT {{ vdotText(goalNeeds) }} nodig<template v-if="data.vdot">; nu {{ vdotText(data.vdot) }}</template>.
      </p>
      <button
        class="btn primary"
        type="submit"
      >
        Opslaan
      </button>
    </form>

    <div class="card">
      <h3>Belasting</h3>
      <LoadLine />
      <p class="muted small">
        Belasting = RPE × minuten per loopje. De verhouding vergelijkt de afgelopen week met je gemiddelde van 4 weken: tussen 0,8 en 1,3 is veilig opbouwen, boven 1,5 neemt de kans op blessures duidelijk toe.
      </p>
    </div>

    <form
      class="card"
      @submit.prevent
    >
      <h3>Schema op maat</h3>
      <p class="muted small">
        Een schema naar je wedstrijd volgens de Souplessemethode: korte intervallen (~200/400 m) en om de week een wisselduurloop of ~800-1000 m, elke 4e week rustiger en afbouwen voor de wedstrijd. Geen lange langzame duurlopen. De trainingen komen in je planning, met doeltempo's uit je niveau.
      </p>
      <label class="field">Doel <select
        v-model="plan.goalDistance"
        name="goalDistance"
      >
        <option
          v-for="(item, meters) in Coach.GOALS"
          :key="meters"
          :value="String(meters)"
        >{{ item.label }}</option>
      </select></label>
      <label class="field">Wedstrijddatum <input
        v-model="plan.goalDate"
        name="goalDate"
        type="date"
        :min="Stats.addDays(today, 28)"
        required
      ></label>
      <label class="field">Beginnen op <input
        v-model="plan.startDate"
        name="startDate"
        type="date"
        :min="today"
        required
      ></label>
      <label class="field">Dagen per week <select
        v-model="plan.days"
        name="days"
      >
        <option value="2">2</option>
        <option value="3">3</option>
      </select></label>
      <p
        v-if="!data.vdot"
        class="muted small"
      >
        Tip: vul eerst je niveau in, dan krijgen de stappen echte tempo's.
      </p>
      <div class="actions">
        <button
          class="btn"
          type="submit"
          @click.prevent="submitPlan('preview')"
        >
          Voorbeeld
        </button>
        <button
          class="btn primary"
          type="submit"
          @click.prevent="submitPlan('create')"
        >
          Inplannen
        </button>
      </div>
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
              <span class="muted small">{{ Workout.outline(session) }}</span>
              <template
                v-for="target in sessionTargets(session)"
                :key="target"
              >
                <span class="chip">{{ targetText(target as never, data.vdot) }}</span>{{ ' ' }}
              </template>
            </div>
          </details>
          <p class="muted small">
            {{ sessionCount }} trainingen. Tevreden? Tik op Inplannen.
          </p>
        </template>
      </div>
    </form>

    <div
      v-if="data.plans.length"
      class="card"
    >
      <h3>Mijn schema's</h3>
      <div
        v-for="item in data.plans"
        :key="item.id"
        class="plan-row"
      >
        <div>
          <strong>{{ item.name }}</strong>
          <span class="muted small">{{ item.finished }}/{{ item.count }} gedaan · {{ formatDay(item.first ?? '') }} – {{ formatDay(item.last ?? '') }}<template v-if="item.next"> · volgende: {{ formatDay(item.next.d) }}</template></span>
        </div>
        <button
          class="btn small danger"
          type="button"
          @click="removePlan(item.id)"
        >
          Verwijderen
        </button>
      </div>
    </div>
  </section>
</template>
