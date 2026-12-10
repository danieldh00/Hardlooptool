<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { RouterLink } from 'vue-router'

import WatchLink from '@/components/WatchLink.vue'
import { showToast, syncNow } from '@/composables/useAppState'
import { allRuns, formatDay, isoDay, planTraining, unplanTraining, upcoming, visiblePrograms } from '@/domain/app-data'
import * as Coach from '@/domain/coach'
import * as Stats from '@/domain/stats'
import { Store, track } from '@/domain/storage'
import * as Weather from '@/domain/weather'
import * as Workout from '@/domain/workout'

/** "Planning": plan a training on a day, list of upcoming planned trainings with the weather. */
const today = isoDay()
const training = ref('')
const date = ref(today)
const forecast = reactive<Record<string, string>>({})
const titles = reactive<Record<string, string>>({})

const all = computed(() => {
  track()
  return Store.trainings.all().sort((a, b) => a.name.localeCompare(b.name, 'nl'))
})
const own = computed(() => all.value.filter((record) => !record.planId))
const rows = computed(() =>
  all.value
    .flatMap((record) => upcoming(record).map((day) => ({ day, record })))
    .sort((a, b) => a.day.localeCompare(b.day) || a.record.name.localeCompare(b.record.name, 'nl')),
)
const warnings = computed(() => {
  track()
  return Coach.warnings({ history: allRuns(), trainings: Store.trainings.all(), today })
})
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
  void showWeather()
}

function unplan(id: string, day: string): void {
  if (!unplanTraining(id, day)) return
  void syncNow()
}

onMounted(() => void showWeather())
</script>

<template>
  <section>
    <div class="section-head">
      <h2>Planning</h2>
      <RouterLink
        class="btn small"
        to="/week"
      >
        📅 Deze week kiezen
      </RouterLink>
    </div>
    <p
      v-for="warning in warnings"
      :key="warning.code"
      class="warning small"
    >
      ⚠️ {{ warning.text }}
    </p>
    <form
      class="card plan-form"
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
        <button
          class="btn primary"
          type="submit"
        >
          Inplannen
        </button>
      </div>
      <p class="muted small">
        Een voorbeeld of schematraining komt als kopie bij "Mijn trainingen" te staan.
      </p>
    </form>
    <p
      v-if="rows.length === 0"
      class="muted"
    >
      Nog niets gepland.
    </p>
    <ul class="plan">
      <li
        v-for="{ day, record } in rows"
        :key="`${record.id}|${day}`"
      >
        <div class="plan-info">
          <span class="plan-day">{{ day === today ? 'Vandaag' : formatDay(day) }}{{ record.plannedTimes?.[day] ? ` · ${record.plannedTimes[day]}` : '' }}</span>
          <strong>{{ record.name }}</strong>
          <span class="muted small">{{ Workout.outline(record) }}</span>
          <span
            class="plan-weather small"
            :title="titles[day]"
          >{{ forecast[day] ?? '' }}</span>
        </div>
        <div class="plan-actions">
          <WatchLink
            :id="record.id"
            small
          />
          <RouterLink
            class="btn small"
            :to="`/run/${encodeURIComponent(record.id)}`"
          >
            ▶
          </RouterLink>
          <button
            class="icon"
            aria-label="Uit de planning halen"
            @click="unplan(record.id, day)"
          >
            ✕
          </button>
        </div>
      </li>
    </ul>
    <p
      v-if="!hasPlace"
      class="muted small"
    >
      🌤️ Stel bij Instellingen een plaats in om het weer bij je trainingen te zien.
    </p>
    <p class="muted small">
      ⌚ <strong>Naar Watch</strong> downloadt de training als Apple-workout. Open het bestand op je iPhone en bewaar het; daarna staat hij in de Workout-app op je Watch en blijft hij daar staan. Je kunt dus alles voor de komende weken in één keer klaarzetten. Stappen met een afstand eindigen op de Watch op afstand, de rest op tijd.
    </p>
  </section>
</template>
