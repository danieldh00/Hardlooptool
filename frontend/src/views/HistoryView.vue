<script setup lang="ts">
import { ask } from '@/composables/useAsk'
import AppIcon from '@/components/ui/AppIcon.vue'
import ChipTag from '@/components/ui/ChipTag.vue'
import { computed, ref } from 'vue'

import AppButton from '@/components/ui/AppButton.vue'
import SheetPanel from '@/components/ui/SheetPanel.vue'
import ScreenScene from '@/components/ScreenScene.vue'
import SportFilter from '@/components/SportFilter.vue'
import WeekOverview from '@/components/WeekOverview.vue'
import { calories, caloriesText } from '@/composables/useAthlete'
import { syncNow } from '@/composables/useAppState'
import { exportExcel } from '@/composables/useExport'
import { allWorkouts, formatDate, formatTime, workoutLine } from '@/domain/app-data'
import { SPORT_COLORS, SPORT_NAMES, SPORTS, sportOf, type SportKind } from '@/domain/sport'
import { painLabel } from '@/domain/stats'
import { Store, track } from '@/domain/storage'
import type { Run } from '@/domain/types'
import { formatDuration } from '@/domain/workout'

/** "Geschiedenis": week overview and all trainings (own and imported, matched together), all sports or one. */
const sport = ref<SportKind | null>(null)
const items = computed(() => {
  track()
  return allWorkouts().sort((a, b) => b.startedAt - a.startedAt)
})
const shown = computed(() => (sport.value ? items.value.filter((run) => run.sport === sport.value) : items.value))
const sports = computed(() => SPORTS.filter((kind) => items.value.some((run) => run.sport === kind)))

const latest = computed<SportKind>(() => (items.value[0] ? sportOf(items.value[0]) : 'run'))
const yearText = computed(() => {
  const own = shown.value.filter((run) => new Date(run.startedAt).getFullYear() === new Date().getFullYear())
  const km = own.reduce((sum, run) => sum + (run.distance ?? 0), 0) / 1000
  return `${String(own.length)} ${own.length === 1 ? 'training' : 'trainingen'}${km >= 1 ? `, ${Math.round(km).toLocaleString('nl-NL')} km` : ''}`
})
/** The list per calendar month, newest first. */
const months = computed(() => {
  const list: { name: string; items: Run[] }[] = []
  for (const run of shown.value) {
    const name = new Date(run.startedAt).toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' })
    const last = list[list.length - 1]
    if (last?.name === name) last.items.push(run)
    else list.push({ name, items: [run] })
  }
  return list
})
const weekday = (at: number): string => new Date(at).toLocaleDateString('nl-NL', { weekday: 'short' })
const menu = ref<Run | null>(null)

async function remove(id: string): Promise<void> {
  const name = menu.value?.name ?? 'Deze training'
  menu.value = null
  if (!(await ask({ title: 'Training verwijderen?', text: `${name} gaat uit je geschiedenis.`, yes: 'Verwijderen', danger: true }))) return
  Store.history.remove(id)
  void syncNow()
}
</script>

<template>
  <section>
    <ScreenScene
      :sport="sport ?? latest"
      title="Geschiedenis"
    >
      Dit jaar
      <strong>{{ yearText }}</strong>
    </ScreenScene>
    <div class="head-actions">
      <AppButton
        variant="primary"
        :to="sport ? `/log/new?sport=${sport}` : '/log/new'"
      >
        Training toevoegen
      </AppButton>
      <AppButton @click="exportExcel">
        <AppIcon name="download" /> Excel
      </AppButton>
    </div>
    <SportFilter
      v-model="sport"
      :sports="sports"
      all
    />
    <WeekOverview
      :workouts="shown"
      :sport="sport ?? (sports.length === 1 ? sports[0] : null)"
    />
    <p
      v-if="items.length === 0"
      class="muted"
    >
      Nog geen trainingen.
    </p>
    <template
      v-for="month in months"
      :key="month.name"
    >
      <h2 class="month-name">
        {{ month.name }}
      </h2>
      <ul class="history">
        <li
          v-for="run in month.items"
          :key="run.id"
          :style="{ '--c': SPORT_COLORS[sportOf(run)] }"
        >
          <div
            class="history-day"
            aria-hidden="true"
          >
            <small>{{ weekday(run.startedAt) }}</small><b>{{ new Date(run.startedAt).getDate() }}</b>
          </div>
          <div class="history-text">
            <strong>{{ run.name }}</strong>
            <span>{{ workoutLine(run) || `${SPORT_NAMES[sportOf(run)]}, ${formatTime(run.startedAt)}` }}</span>
            <span
              v-if="run.rpe || run.painArea"
              class="log-chips"
            >
              <span
                v-if="run.rpe"
                :class="['chip', 'rpe-chip', `rpe-${String(run.rpe)}`]"
              >Zwaarte {{ run.rpe }}</span>
              <ChipTag
                v-if="run.painArea"
                class="pain-chip"
              >{{ painLabel(run.painArea) }} {{ run.painLevel }}/10</ChipTag>
            </span>
            <span
              v-if="run.note"
              class="log-note"
            >{{ run.note }}</span>
          </div>
          <b class="history-time">{{ formatDuration(run.elapsed) }}<small v-if="caloriesText(run)">{{ caloriesText(run) }}</small></b>
          <button
            type="button"
            class="round bare"
            :aria-label="`Meer over ${run.name}`"
            @click="menu = run"
          >
            <AppIcon
              name="more"
              class="dots"
            />
          </button>
        </li>
      </ul>
    </template>
    <SheetPanel
      :open="menu !== null"
      :title="menu?.name ?? ''"
      @close="menu = null"
    >
      <template v-if="menu">
        <p class="session-about muted">
          {{ SPORT_NAMES[sportOf(menu)] }}, {{ formatDate(menu.startedAt) }} om {{ formatTime(menu.startedAt) }}{{ menu.activity ? `, via ${menu.activity.source === 'health' ? 'Apple Health' : 'Strava'}` : '' }}{{ menu.completed ? '' : `. Gestopt na ${formatDuration(menu.elapsed)} van ${formatDuration(menu.planned ?? 0)}` }}
        </p>
        <p class="session-about">
          <template v-if="calories(menu)">
            <strong>{{ caloriesText(menu) }}</strong>, {{ calories(menu)?.estimated ? 'geschat met je gewicht, de tijd en je snelheid' : 'volgens Strava' }}.
          </template>
          <RouterLink
            v-else
            to="/settings/atleet"
          >
            Vul je gewicht in voor de calorieën
          </RouterLink>
        </p>
        <div class="sheet-menu">
          <AppButton
            v-if="menu.sport === 'run' && menu.activity && menu.activity.source !== 'health'"
            variant="primary"
            :to="`/analyse/${menu.id}`"
          >
            <AppIcon name="chart" /> Analyse
          </AppButton>
          <AppButton
            v-if="menu.fromStrava && menu.sport === 'run'"
            :to="`/analyse/${menu.id}`"
          >
            <AppIcon name="link" /> Aan training koppelen
          </AppButton>
          <template v-if="!menu.fromStrava">
            <AppButton :to="`/log/${menu.id}`">
              <AppIcon name="edit" /> Gevoel en notitie
            </AppButton>
            <AppButton
              class="danger-item"
              @click="remove(menu.id)"
            >
              <AppIcon name="trash" /> Verwijderen
            </AppButton>
          </template>
        </div>
      </template>
    </SheetPanel>
  </section>
</template>
