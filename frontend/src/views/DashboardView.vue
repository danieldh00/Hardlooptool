<script setup lang="ts">
import { computed, ref } from 'vue'

import { minutesText as time } from '@/composables/useWeek'
import ListRow from '@/components/ui/ListRow.vue'
import { athleteSex } from '@/composables/useAthlete'
import { currentDay } from '@/composables/useDay'
import { useGarminDays } from '@/composables/useGarminDays'
import { useOutside } from '@/composables/useOutside'
import { allRuns, profile } from '@/domain/app-data'
import { moodOf, moodText, outfitFor, skyOf } from '@/domain/athlete-mood'
import { fitnessChange, formCurve, freshness, muscleLoad, ZONES, type Zone } from '@/domain/condition'
import { goalProgress } from '@/domain/insight'
import { average, buildSeries, latest, stressWord, vo2maxText, type DayPoint } from '@/domain/garmin'
import { prediction } from '@/domain/progress'
import { sessions, type LoggedSession } from '@/domain/sessions'
import { SPORT_COLORS as COLORS, SPORT_NAMES as NAMES, type SportKind } from '@/domain/sport'
import { addDays, weekStart } from '@/domain/stats'
import { Store, track } from '@/domain/storage'
import { formatDuration } from '@/domain/workout'
import BodyStage, { type BodySpot } from '@/studio/BodyStage.vue'
import HeartTrace from '@/studio/HeartTrace.vue'

/** "Dashboard": your body with the load of your trainings, how fresh you are, and the week, night and months behind it. */
const MUSCLES: Record<Zone, { zone: number; name: string }> = {
  shoulders: { zone: 1, name: 'schouders' },
  core: { zone: 3, name: 'romp' },
  thighs: { zone: 4, name: 'bovenbenen' },
  calves: { zone: 5, name: 'kuiten' },
}
const today = currentDay
const selected = ref(-1)
const contexts = ref(0)

const garmin = useGarminDays(30)
const watchData = computed(() => (garmin.value ? buildSeries(garmin.value) : null))
/** An older measurement says nothing about today. */
const recent = (points: DayPoint[]): number | null => latest(points.filter((point) => point.day >= addDays(today.value, -1)))
const restingHr = computed(() => (watchData.value ? recent(watchData.value.restingHr) : null))
const hrv = computed(() => {
  const points = watchData.value?.hrv
  const now = points ? recent(points) : null
  const usual = points ? average(points) : null
  return now !== null && usual !== null ? { hrv: now, usualHrv: usual } : null
})
const night = computed(() => {
  const stages = watchData.value?.stages
  const last = stages?.[stages.length - 1]
  return last && last.day >= addDays(today.value, -1) ? last : null
})

const sleepNeed = computed(() => watchData.value?.sleepNeed.find((point) => point.day === night.value?.day)?.value ?? null)
/** Stress and Body Battery of today; right after midnight, or before the watch reached the phone, those of yesterday. */
const strain = computed(() => {
  const data = watchData.value
  const level = data?.stress.filter((point) => point.day >= addDays(today.value, -1) && point.value !== null).pop()
  if (!data || !level || level.value === null) return null
  const { day } = level
  const on = (points: DayPoint[]): number | null => points.find((point) => point.day === day)?.value ?? null
  return { day, level: Math.round(level.value), times: data.stressTimes.find((item) => item.day === day) ?? null, battery: on(data.batteryNow), high: on(data.batteryHigh), low: on(data.batteryLow) }
})
const batteryText = computed(() => {
  const s = strain.value
  if (!s || s.high === null || s.low === null) return null
  const range = `tussen ${String(s.low)} en ${String(s.high)}`
  return s.battery === null || s.day !== today.value ? `Body Battery ${range}.` : `Body Battery ${String(s.battery)}, vandaag ${range}.`
})

/** Hours slept last night and what is usual; with only a few nights known, seven hours. */
const sleep = computed(() => {
  const nights = watchData.value?.sleepHours ?? []
  const hours = nights.find((point) => point.day === today.value)?.value ?? null
  if (hours === null || hours <= 0) return null
  const known = nights.filter((point) => point.value !== null && point.day < today.value)
  return { hours, usual: known.length >= 7 ? average(known) ?? 7 : 7 }
})

const all = computed<LoggedSession[]>(() => {
  track()
  return sessions(Store.history.all(), Store.activities.all())
})
const heart = computed(() => {
  track()
  const { maxHr, restHr } = profile()
  return maxHr && restHr ? { max: maxHr, rest: restHr } : null
})
const muscles = computed(() => muscleLoad(all.value, Date.now(), heart.value))
const curve = computed(() => formCurve(all.value, today.value, 84, heart.value))
const fresh = computed(() => freshness(curve.value, hrv.value, sleep.value))
const outside = useOutside()
const mood = computed(() => moodOf(fresh.value, sleep.value?.hours))
const outfit = computed(() => outfitFor(outside.value))
const sky = computed(() => skyOf(outside.value))
const moodLine = computed(() => moodText(mood.value, fresh.value, outside.value, sleep.value?.hours, athleteSex.value))

const percent = (value: number): string => `${Math.round(value * 100)}%`
const spots = computed<BodySpot[]>(() => {
  const list: BodySpot[] = (all.value.length === 0 ? [] : ZONES).map((zone) => ({ zone: MUSCLES[zone].zone, value: percent(muscles.value[zone]), label: MUSCLES[zone].name, load: muscles.value[zone] }))
  if (restingHr.value !== null) list.push({ zone: 2, value: String(restingHr.value), label: 'rusthartslag', load: 0.6 })
  return list.sort((a, b) => a.zone - b.zone)
})
const heaviest = computed(() => ZONES.reduce((a, b) => (muscles.value[b] > muscles.value[a] ? b : a)))
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

const story = computed(() => {
  if (selected.value === 2) return hrv.value ? `Rusthartslag ${String(restingHr.value)}. Je HRV is ${String(Math.round(hrv.value.hrv))} ms, gemiddeld ${String(Math.round(hrv.value.usualHrv))}.` : `Rusthartslag ${String(restingHr.value)} slagen per minuut.`
  const picked = ZONES.find((zone) => MUSCLES[zone].zone === selected.value)
  if (picked) return `${capital(MUSCLES[picked].name)}: ${percent(muscles.value[picked])} belast. ${advice(muscles.value[picked])}`
  if (all.value.length === 0) return 'Nog geen trainingen. Loop je eerste, of koppel Garmin of Strava bij Meer.'
  const top = muscles.value[heaviest.value]
  if (top < 0.15) return 'Je spieren zijn uitgerust.'
  return `Je ${MUSCLES[heaviest.value].name} zijn het zwaarst belast. ${advice(top)}`.replace('Je romp zijn', 'Je romp is')
})
function advice(load: number): string {
  return load > 0.7 ? 'Spaar die vandaag.' : load > 0.4 ? 'Neem de tijd om warm te worden.' : 'Die kan weer wat hebben.'
}

const start = computed(() => weekStart(today.value))
const DAYS = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo']
const week = computed(() => {
  const days = DAYS.map((label, index) => {
    const day = addDays(start.value, index)
    return { label, day, items: all.value.filter((session) => session.day === day) }
  })
  const most = Math.max(45, ...days.map((day) => day.items.reduce((sum, item) => sum + item.minutes, 0)))
  const minutes = days.reduce((sum, day) => sum + day.items.reduce((part, item) => part + item.minutes, 0), 0)
  return { days, most, minutes }
})
const usualWeek = computed(() => all.value.filter((session) => session.day >= addDays(start.value, -28) && session.day < start.value).reduce((sum, item) => sum + item.minutes, 0) / 4)

const year = computed(() => {
  const totals = new Map<SportKind, { km: number; minutes: number; count: number }>()
  for (const session of all.value) {
    if (!session.day.startsWith(today.value.slice(0, 4))) continue
    const total = totals.get(session.sport) ?? { km: 0, minutes: 0, count: 0 }
    totals.set(session.sport, { km: total.km + session.km, minutes: total.minutes + session.minutes, count: total.count + 1 })
  }
  const list = [...totals].map(([sport, total]) => ({ sport, ...total })).sort((a, b) => b.minutes - a.minutes)
  return { list, most: Math.max(1, ...list.map((item) => item.minutes)) }
})
const whole = (value: number): string => Math.round(value).toLocaleString('nl-NL')

const W = 340
const H = 130
const form = computed(() => {
  const days = curve.value
  const last = days[days.length - 1]
  if (!last || last.fitness < 4) return null
  const high = Math.max(...days.map((day) => Math.max(day.fitness, day.fatigue))) * 1.05
  const path = (read: (index: number) => number): string => days.map((_, i) => `${i === 0 ? 'M' : 'L'}${((i / (days.length - 1)) * W).toFixed(1)} ${(H - (read(i) / high) * (H - 8)).toFixed(1)}`).join('')
  const change = fitnessChange(days)
  return {
    fitness: path((i) => days[i]?.fitness ?? 0),
    fatigue: path((i) => days[i]?.fatigue ?? 0),
    end: H - (last.fitness / high) * (H - 8),
    title: change === null ? 'Conditie, 12 weken' : change > 4 ? `Je conditie is ${change}% hoger dan 12 weken terug` : change < -4 ? `Je conditie is ${-change}% lager dan 12 weken terug` : 'Je conditie is stabiel',
  }
})
const fiveKm = computed(() => {
  track()
  const found = prediction(allRuns(), { profile: profile() })
  if (!found?.time) return null
  // A training is no race: you can run at least this fast.
  return { time: found.time, text: `Voorspelling 5 km: ${formatDuration(found.time)}${found.source === 'run' ? ' of sneller' : ''}.` }
})
const vo2max = computed(() => {
  track()
  const value = watchData.value ? latest(watchData.value.vo2max) : null
  return value === null ? null : vo2maxText(value, allRuns(), fiveKm.value?.time ?? null)
})

const goalHint = computed(() => {
  track()
  const goals = profile().goals ?? []
  if (goals.length === 0) return 'zelf stellen'
  const met = goals.filter((goal) => goalProgress(goal, all.value, today.value).part >= 1).length
  return `${String(met)} van ${String(goals.length)} gehaald`
})

const STAGES = [
  { key: 'deep', name: 'Diep', color: '#4d7bb5' },
  { key: 'rem', name: 'Rem', color: '#8bb9cf' },
  { key: 'light', name: 'Licht', color: '#c9d3d4' },
  { key: 'awake', name: 'Wakker', color: '#ee8d5b' },
] as const
/** Without the stages of zero minutes: they would still get a sliver in the bar. */
const nightStages = computed(() => STAGES.filter((stage) => night.value?.[stage.key]))
const STRESS = [
  { key: 'rest', name: 'Rust', color: '#4d7bb5' },
  { key: 'low', name: 'Laag', color: '#8bb9cf' },
  { key: 'medium', name: 'Gemiddeld', color: '#f2c14e' },
  { key: 'high', name: 'Hoog', color: '#ee8d5b' },
] as const
const hours = (value: number): string => `${Math.floor(Math.round(value * 60) / 60)}:${String(Math.round(value * 60) % 60).padStart(2, '0')}`
</script>

<template>
  <div class="dash">
    <div class="dash-hero">
      <BodyStage
        :key="contexts"
        v-model="selected"
        :spots="spots"
        :heart-rate="restingHr"
        :mood="mood"
        :outfit="outfit"
        :sky="sky"
        @lost="contexts += 1"
      />
      <p
        v-if="fresh"
        class="dash-score"
      >
        <strong>{{ fresh.score }}%</strong>fris
      </p>
      <div class="dash-story">
        <h1>{{ fresh?.title ?? 'Je lichaam' }}</h1>
        <p>{{ story }}</p>
        <p
          v-if="moodLine"
          class="dash-mood"
        >
          {{ moodLine }}
        </p>
      </div>
    </div>
    <div class="dash-grid">
      <section>
        <h2>{{ time(week.minutes) }} gesport deze week</h2>
        <div
          class="dash-week"
          role="img"
          :aria-label="week.days.map((day) => `${day.label}: ${day.items.length ? day.items.map((item) => `${NAMES[item.sport]} ${time(item.minutes)}`).join(', ') : 'rust'}`).join('; ')"
        >
          <div
            v-for="day in week.days"
            :key="day.day"
            :data-today="day.day === today || undefined"
          >
            <span>
              <i
                v-for="item in day.items"
                :key="item.at"
                :style="{ height: `${(item.minutes / week.most) * 100}%`, background: COLORS[item.sport] }"
              />
            </span>
            <b>{{ day.label }}</b>
          </div>
        </div>
        <p v-if="usualWeek > 5">
          Een gewone week is bij jou {{ time(usualWeek) }}.
        </p>
      </section>

      <section v-if="restingHr !== null">
        <h2>{{ restingHr }} slagen in rust</h2>
        <HeartTrace :rate="restingHr" />
        <p v-if="hrv">
          HRV {{ Math.round(hrv.hrv) }} ms, gemiddeld {{ Math.round(hrv.usualHrv) }}.
        </p>
      </section>

      <section v-if="night">
        <h2>{{ hours(night.deep + night.rem + night.light) }} uur geslapen{{ night.day === today ? '' : ', gisteren' }}</h2>
        <div
          class="dash-night"
          aria-hidden="true"
        >
          <i
            v-for="stage in nightStages"
            :key="stage.key"
            :style="{ flexGrow: night[stage.key], background: stage.color }"
          />
        </div>
        <ul class="dash-keys">
          <li
            v-for="stage in nightStages"
            :key="stage.key"
          >
            <i :style="{ background: stage.color }" />{{ stage.name }} {{ hours(night[stage.key]) }}
          </li>
        </ul>
        <p v-if="night.rem === 0">
          Je horloge herkende geen remslaap.
        </p>
        <p v-if="sleepNeed !== null">
          Volgens Garmin had je {{ hours(sleepNeed) }} uur nodig.
        </p>
      </section>

      <section v-if="strain">
        <h2>Stress {{ strain.level }}, {{ stressWord(strain.level) }}{{ strain.day === today ? '' : ', gisteren' }}</h2>
        <template v-if="strain.times">
          <div
            class="dash-night"
            aria-hidden="true"
          >
            <i
              v-for="part in STRESS.filter((item) => strain?.times?.[item.key])"
              :key="part.key"
              :style="{ flexGrow: strain.times[part.key], background: part.color }"
            />
          </div>
          <ul class="dash-keys">
            <li
              v-for="part in STRESS"
              :key="part.key"
            >
              <i :style="{ background: part.color }" />{{ part.name }} {{ hours(strain.times[part.key] / 60) }}
            </li>
          </ul>
        </template>
        <p v-if="batteryText">
          {{ batteryText }}
        </p>
      </section>

      <section v-if="form">
        <h2>{{ form.title }}</h2>
        <svg
          class="dash-form"
          :viewBox="`0 0 ${W} ${H}`"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path
            class="area"
            :d="`${form.fitness}L${W} ${H}L0 ${H}Z`"
          />
          <path
            class="tired"
            :d="form.fatigue"
            pathLength="1"
          />
          <path
            class="fit"
            :d="form.fitness"
            pathLength="1"
          />
        </svg>
        <ul class="dash-keys">
          <li><i class="fit" />Conditie</li>
          <li><i class="tired" />Vermoeidheid</li>
        </ul>
        <p v-if="fiveKm">
          {{ fiveKm.text }}
        </p>
        <p v-if="vo2max">
          {{ vo2max }}
        </p>
      </section>

      <section v-if="year.list.length > 0">
        <h2>Dit jaar</h2>
        <ul class="dash-year">
          <li
            v-for="item in year.list"
            :key="item.sport"
          >
            <span>{{ NAMES[item.sport] }}</span>
            <strong>{{ item.km >= 1 ? `${whole(item.km)} km` : `${item.count} keer` }}</strong>
            <i :style="{ width: `${(item.minutes / year.most) * 100}%`, background: COLORS[item.sport] }" />
            <small>{{ time(item.minutes) }}</small>
          </li>
        </ul>
      </section>

      <section class="dash-more">
        <ListRow
          to="/inzicht/vorm"
          title="Conditie en vorm"
        />
        <ListRow
          to="/inzicht/doelen"
          title="Doelen"
          :hint="goalHint"
        />
        <ListRow
          to="/inzicht/log"
          title="Trainingslog"
        />
        <ListRow
          to="/progress"
          title="Records en progressie"
        />
        <ListRow
          to="/history"
          title="Alle trainingen"
        />
        <ListRow
          to="/garmin"
          title="Garmin"
          :hint="garmin ? 'slaap, HRV, stress' : 'horloge koppelen'"
        />
      </section>
    </div>
    <p class="dash-note">
      Geschat uit de duur en zwaarte van je trainingen.
    </p>
  </div>
</template>
