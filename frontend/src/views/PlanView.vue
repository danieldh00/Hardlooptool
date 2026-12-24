<script setup lang="ts">
import AlertNote from '@/components/ui/AlertNote.vue'
import DayStrip from '@/components/ui/DayStrip.vue'
import SheetPanel from '@/components/ui/SheetPanel.vue'
import HintText from '@/components/ui/HintText.vue'
import { computed, onMounted, reactive, ref } from 'vue'

import AppButton from '@/components/ui/AppButton.vue'
import AppCard from '@/components/ui/AppCard.vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import MonthGrid, { type MonthEvent } from '@/components/ui/MonthGrid.vue'
import StatTile from '@/components/ui/StatTile.vue'
import ScreenScene from '@/components/ScreenScene.vue'
import WatchLink from '@/components/WatchLink.vue'
import { showToast, syncNow } from '@/composables/useAppState'
import { useSetting } from '@/composables/useSetting'
import { minutesText, thisWeek } from '@/composables/useWeek'
import { allRuns, trainedDays, describeTraining, formatDay, isoDay, missedTrainings, planTraining, shiftPlanning, shiftWeeksNeeded, skipMissed, unplanTraining, upcoming, visiblePrograms } from '@/domain/app-data'
import * as Coach from '@/domain/coach'
import { sportOf } from '@/domain/sport'
import * as Stats from '@/domain/stats'
import { Store, track } from '@/domain/storage'
import * as Weather from '@/domain/weather'
import * as Workout from '@/domain/workout'
import EffortBars from '@/studio/EffortBars.vue'

/** "Planning": plan a training on a day, list of upcoming planned trainings with the weather. */
const today = isoDay()
const training = ref('')
const date = ref(today)
const sheet = ref(false)
const forecast = reactive<Record<string, string>>({})
const titles = reactive<Record<string, string>>({})

const all = computed(() => {
  track()
  return Store.trainings.all().sort((a, b) => a.name.localeCompare(b.name, 'nl'))
})
const showWatch = useSetting('showWatch')
const own = computed(() => all.value.filter((record) => !record.planId))
const rows = computed(() =>
  all.value
    .flatMap((record) => upcoming(record).map((day) => ({ day, record })))
    .sort((a, b) => a.day.localeCompare(b.day) || a.record.name.localeCompare(b.record.name, 'nl')),
)
/** Desktop: the row shown in the detail panel (first row until one is picked). */
const selectedKey = ref('')
const rowKey = (day: string, id: string): string => `${id}|${day}`
const current = computed(() => rows.value.find(({ day, record }) => rowKey(day, record.id) === selectedKey.value) ?? rows.value[0] ?? null)
/** Month calendar: every planned day with the training names; a day with a run counts as done. */
const monthEvents = computed(() => {
  const ran = trainedDays()
  const events: Record<string, MonthEvent[]> = {}
  for (const record of all.value) {
    for (const day of record.plannedDates ?? []) (events[day] ??= []).push({ text: record.name, done: ran.has(day) })
  }
  return events
})
function pickDay(day: string): void {
  const row = rows.value.find((item) => item.day === day)
  if (row) selectedKey.value = rowKey(day, row.record.id)
}
const warnings = computed(() => {
  track()
  return Coach.warnings({ history: allRuns(), trainings: Store.trainings.all(), today })
})
const week = computed(() => thisWeek())
/** The opening: the first training to come, in the landscape of its sport. */
const first = computed(() => rows.value[0] ?? null)
const programs = computed(() => visiblePrograms())
const hasPlace = computed(() => {
  track()
  return Boolean(Store.settings().weatherPlace)
})

/** Fills in the forecast for the planned days (within 16 days). */
async function showWeather(): Promise<void> {
  const place = Store.settings().weatherPlace
  if (!place || rows.value.length === 0) return
  let days: Record<string, Weather.Day>
  try {
    days = await Weather.forecast(place)
  } catch {
    return // no connection: without weather
  }
  for (const { day } of rows.value) {
    const entry = days[day]
    if (!entry) continue
    const described = Weather.describe(entry.code)
    const near = day <= Stats.addDays(today, 1)
    forecast[day] = `${described.icon} ${String(entry.tMax)}°/${String(entry.tMin)}° · ${String(entry.rain)}% regen · ${String(entry.wind)} km/u${near ? ` — ${Weather.clothing(entry)}` : ''}`
    titles[day] = described.text
  }
}

function submit(): void {
  if (!training.value || !Workout.isDate(date.value)) {
    showToast('Kies een training en een dag')
    return
  }
  if (!planTraining(training.value, date.value)) {
    showToast('Training niet gevonden')
    return
  }
  void syncNow()
  showToast('Ingepland')
  sheet.value = false
  void showWeather()
}

/** Missed planned trainings: shift the planning by whole weeks, or skip them. */
const missed = computed(() => {
  track()
  return missedTrainings(today)
})
const shiftWeeks = computed(() => shiftWeeksNeeded(missed.value, today))
function shiftAll(): void {
  const moved = shiftPlanning(shiftWeeks.value, today)
  if (!moved) return
  void syncNow()
  showToast(`${String(moved)} trainingen opgeschoven`)
}
function skipAll(): void {
  if (!skipMissed(today)) return
  void syncNow()
  showToast('Gemiste trainingen overgeslagen')
}

function unplan(id: string, day: string): void {
  if (!unplanTraining(id, day)) return
  void syncNow()
}

/** Row menu (phone): the planned row it was opened for, and the new day for "Andere dag kiezen". */
const menu = ref<{ day: string; id: string; name: string } | null>(null)
const moveTo = ref(today)
function openMenu(day: string, id: string, name: string): void {
  menu.value = { day, id, name }
  moveTo.value = day
}
function moveDay(): void {
  const open = menu.value
  if (!open || !Workout.isDate(moveTo.value) || moveTo.value === open.day) return
  const record = planTraining(open.id, moveTo.value, Store.trainings.get(open.id)?.plannedTimes?.[open.day])
  if (!record) return
  unplanTraining(open.id, open.day)
  void syncNow()
  showToast('Verplaatst')
  menu.value = null
}
function removeFromMenu(): void {
  if (menu.value) unplan(menu.value.id, menu.value.day)
  menu.value = null
}
/** Weekday and day number of a planned day, for the date block of a row. */
function dateBlock(day: string): { weekday: string; number: string } {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number)
  return { weekday: new Date(year, month - 1, date).toLocaleDateString('nl-NL', { weekday: 'short' }), number: String(date) }
}

onMounted(() => void showWeather())
</script>

<template>
  <section>
    <ScreenScene
      :sport="first ? sportOf(first.record) : 'run'"
      title="Planning"
    >
      <template v-if="first">
        {{ first.day === today ? 'Vandaag' : formatDay(first.day) }}{{ first.record.plannedTimes?.[first.day] ? ` om ${first.record.plannedTimes[first.day]}` : '' }}
        <strong>{{ first.record.name }}</strong>
      </template>
      <strong v-else>Nog niets gepland</strong>
    </ScreenScene>
    <AlertNote
      v-for="warning in warnings"
      :key="warning.code"
    >
      {{ warning.text }}
    </AlertNote>
    <AlertNote v-if="missed.length">
      Gemist: {{ missed.map((item) => `${item.name} (${formatDay(item.day)})`).join(', ') }}.
      <span class="plan-missed-actions">
        <AppButton
          size="small"
          @click="shiftAll"
        >
          {{ shiftWeeks === 1 ? 'Alles 1 week opschuiven' : `Alles ${String(shiftWeeks)} weken opschuiven` }}
        </AppButton>
        <AppButton
          size="small"
          @click="skipAll"
        >
          Overslaan
        </AppButton>
      </span>
    </AlertNote>
    <div class="plan-desk">
    <div class="pd-week">
      <h2>{{ week.ahead ? `Nog ${minutesText(week.ahead)} deze week` : 'Deze week' }}</h2>
      <DayStrip :days="week.days" />
    </div>
    <div class="plan-open pd-add">
      <AppButton
        variant="primary"
        @click="sheet = true"
      >
        Training inplannen
      </AppButton>
      <AppButton to="/week">
        Hele week
      </AppButton>
    </div>
    <AppCard class="pd-month">
      <MonthGrid
        :today="today"
        :events="monthEvents"
        :selected="current?.day"
        @select="pickDay"
      />
    </AppCard>
    <SheetPanel
      :open="sheet"
      title="Training inplannen"
      @close="sheet = false"
    >
    <form
      class="plan-form"
      @submit.prevent="submit"
    >
      <select
        v-model="training"
        name="training"
        aria-label="Training"
        required
      >
        <option value="">
          Kies een training…
        </option>
        <optgroup
          v-if="own.length"
          label="Mijn trainingen"
        >
          <option
            v-for="record in own"
            :key="record.id"
            :value="record.id"
          >
            {{ record.name }}
          </option>
        </optgroup>
        <optgroup
          v-for="program in programs"
          :key="program.id"
          :label="`Schema: ${program.name}`"
        >
          <option
            v-for="item in program.trainings"
            :key="item.presetId"
            :value="`preset:${item.presetId}`"
          >
            {{ item.name }}
          </option>
        </optgroup>
        <optgroup label="Voorbeelden">
          <option
            v-for="item in Workout.PRESETS"
            :key="item.presetId"
            :value="`preset:${item.presetId}`"
          >
            {{ item.name }}
          </option>
        </optgroup>
      </select>
      <div class="plan-add">
        <input
          v-model="date"
          name="date"
          type="date"
          :min="today"
          aria-label="Dag"
          required
        >
        <AppButton
          variant="primary"
          type="submit"
        >
          Inplannen
        </AppButton>
      </div>
      <HintText>
        Een voorbeeld komt als eigen kopie in je planning, die je kunt aanpassen.
      </HintText>
      <AppButton to="/edit/new">
        Zelf een training maken
      </AppButton>
    </form>
    </SheetPanel>
    <ul class="plan pd-list">
      <li
        v-for="{ day, record } in rows"
        :key="rowKey(day, record.id)"
        :class="{ selected: current !== null && rowKey(current.day, current.record.id) === rowKey(day, record.id), 'is-today': day === today }"
        @click="selectedKey = rowKey(day, record.id)"
      >
        <div class="plan-date">
          <small>{{ dateBlock(day).weekday }}</small>
          <b>{{ dateBlock(day).number }}</b>
        </div>
        <div class="plan-info">
          <span class="plan-day">{{ day === today ? 'Vandaag' : formatDay(day) }}{{ record.plannedTimes?.[day] ? ` · ${record.plannedTimes[day]}` : '' }}</span>
          <strong>{{ record.name }}</strong>
          <span class="plan-time small muted">{{ record.plannedTimes?.[day] ?? '' }}</span>
          <HintText as="span">{{ describeTraining(record) }}</HintText>
          <EffortBars :steps="Workout.flatten(record)" />
          <span
            class="plan-weather small"
            :title="titles[day]"
          >{{ forecast[day] ?? '' }}</span>
        </div>
        <div class="plan-actions">
          <RouterLink
            class="round"
            :class="{ go: day === today }"
            :to="`/run/${encodeURIComponent(record.id)}`"
            aria-label="Start training"
            @click.stop
          >
            <AppIcon name="play" />
          </RouterLink>
          <button
            class="round bare"
            aria-label="Meer opties"
            @click.stop="openMenu(day, record.id, record.name)"
          >
            <AppIcon name="more" />
          </button>
        </div>
      </li>
    </ul>
    <SheetPanel
      :open="menu !== null"
      :title="menu?.name ?? ''"
      @close="menu = null"
    >
      <div
        v-if="menu"
        class="sheet-menu"
      >
        <WatchLink
          v-if="showWatch"
          :id="menu.id"
        />
        <AppButton :to="`/edit/${encodeURIComponent(menu.id)}`">
          <AppIcon name="edit" /> Bewerken
        </AppButton>
        <div class="plan-add">
          <input
            v-model="moveTo"
            type="date"
            :min="today"
            aria-label="Andere dag"
          >
          <AppButton @click="moveDay">
            <AppIcon name="calendar" /> Verplaatsen
          </AppButton>
        </div>
        <AppButton
          class="danger-item"
          @click="removeFromMenu"
        >
          <AppIcon name="trash" /> Uit de planning halen
        </AppButton>
      </div>
    </SheetPanel>
    <AppCard
      v-if="current"
      class="plan-detail pd-detail hero"
    >
      <span class="kicker">{{ current.day === today ? 'Vandaag' : formatDay(current.day) }}{{ current.record.plannedTimes?.[current.day] ? ` · ${current.record.plannedTimes[current.day]}` : '' }}</span>
      <h2>{{ current.record.name }}</h2>
      <EffortBars
        :key="current.record.id"
        :steps="Workout.flatten(current.record)"
      />
      <div class="plan-detail-stats">
        <StatTile
          :value="Workout.formatDuration(Workout.totalDuration(current.record))"
          label="duur"
        />
        <StatTile
          :value="Workout.flatten(current.record).length"
          label="stappen"
        />
      </div>
      <span class="muted small">{{ forecast[current.day] ?? '' }}</span>
      <div class="plan-detail-actions">
        <AppButton
          variant="primary"
          :to="`/run/${encodeURIComponent(current.record.id)}`"
        >
          Start training
        </AppButton>
        <WatchLink
          v-if="showWatch"
          :id="current.record.id"
        />
        <AppButton @click="unplan(current.record.id, current.day)">
          Uit de planning halen
        </AppButton>
      </div>
    </AppCard>
    </div>
    <p
      v-if="!hasPlace"
      class="muted small"
    >
      Stel bij Instellingen een plaats in om het weer bij je trainingen te zien.
    </p>
    <HintText v-if="showWatch">
      <strong>Naar Watch</strong> downloadt de training als Apple-workout. Open het bestand op je iPhone en bewaar het; daarna staat hij in de Workout-app op je Watch en blijft hij daar staan. Je kunt dus alles voor de komende weken in één keer klaarzetten. Stappen met een afstand eindigen op de Watch op afstand, de rest op tijd.
    </HintText>
  </section>
</template>
