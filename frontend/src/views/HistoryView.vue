<script lang="ts">
/** Kept outside the component: returning from a training shows the same list. */
const PAGE = 50
const sport = ref<SportKind | null>(null)
const query = ref('')
const year = ref('')
const limit = ref(PAGE)
</script>

<script setup lang="ts">
import { fetchHiddenActivities, hideActivity, restoreActivity, type HiddenActivity } from '@/api/activities'
import { messageOf } from '@/api/errors'
import { ask } from '@/composables/useAsk'
import AppIcon from '@/components/ui/AppIcon.vue'
import { computed, ref, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'

import AppButton from '@/components/ui/AppButton.vue'
import SheetPanel from '@/components/ui/SheetPanel.vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import SportFilter from '@/components/SportFilter.vue'
import WeekOverview from '@/components/WeekOverview.vue'
import WorkoutRow from '@/components/WorkoutRow.vue'
import { calories, caloriesText } from '@/composables/useCalories'
import { showToast, syncNow } from '@/composables/useAppState'
import { exportExcel } from '@/composables/useExport'
import { allWorkouts, companionRuns, formatDate, formatTime } from '@/domain/app-data'
import { findWorkouts } from '@/domain/find-workouts'
import { sourceName } from '@/domain/source'
import { SPORT_NAMES, SPORTS, sportOf, type SportKind } from '@/domain/sport'
import { isCompanion } from '@/domain/stats'
import { Store, track } from '@/domain/storage'
import type { Run } from '@/domain/types'
import { formatDuration } from '@/domain/workout'

/** "Trainingen": everything you did (own and imported, matched together), newest first, to search by word, year and sport. */
const items = computed(() => {
  track()
  return allWorkouts().sort((a, b) => b.startedAt - a.startedAt)
})
const shown = computed(() => (sport.value ? items.value.filter((run) => run.sport === sport.value) : items.value))
const sports = computed(() => SPORTS.filter((kind) => items.value.some((run) => run.sport === kind)))

const yearText = computed(() => {
  const own = shown.value.filter((run) => new Date(run.startedAt).getFullYear() === new Date().getFullYear())
  const km = own.reduce((sum, run) => sum + (run.distance ?? 0), 0) / 1000
  return `${String(own.length)} ${own.length === 1 ? 'training' : 'trainingen'}${km >= 1 ? `, ${Math.round(km).toLocaleString('nl-NL')} km` : ''}`
})
/** The list also holds what the second runner of a duo training logged; the totals above do not. */
const listed = computed(() => {
  track()
  const companions = companionRuns().filter((run) => !sport.value || run.sport === sport.value)
  return [...shown.value, ...companions].sort((a, b) => b.startedAt - a.startedAt)
})
const yearOf = (run: Run): string => String(new Date(run.startedAt).getFullYear())
const years = computed(() => [...new Set(items.value.map(yearOf))])
const found = computed(() => findWorkouts(year.value ? listed.value.filter((run) => yearOf(run) === year.value) : listed.value, query.value))
const searching = computed(() => query.value.trim() !== '' || year.value !== '')
watch([sport, query, year], () => {
  limit.value = PAGE
})
/** A search is for this visit: it stays while you look at a training, not when you go somewhere else. */
onBeforeRouteLeave((to) => {
  if (to.name === 'analyse' || to.name === 'log') return
  query.value = ''
  year.value = ''
  limit.value = PAGE
})
/** The list per calendar month, newest first. */
const months = computed(() => {
  const list: { name: string; items: Run[] }[] = []
  for (const run of found.value.slice(0, limit.value)) {
    const name = new Date(run.startedAt).toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' })
    const last = list[list.length - 1]
    if (last?.name === name) last.items.push(run)
    else list.push({ name, items: [run] })
  }
  return list
})
const menu = ref<Run | null>(null)

async function remove(id: string): Promise<void> {
  const name = menu.value?.name ?? 'Deze training'
  menu.value = null
  if (!(await ask({ title: 'Training verwijderen?', text: `${name} gaat uit je trainingen.`, yes: 'Verwijderen', danger: true }))) return
  Store.history.remove(id)
  void syncNow()
}

/** A training of the watch would come back with the next import, so it is hidden instead of removed. */
async function hide(id: string): Promise<void> {
  const name = menu.value?.name ?? 'Deze training'
  menu.value = null
  if (!(await ask({ title: 'Training verbergen?', text: `${name} telt dan nergens meer mee. Onder aan deze lijst zet je hem terug.`, yes: 'Verbergen', danger: true }))) return
  try {
    await hideActivity(id)
    await syncNow()
    showToast('Training verborgen')
  } catch (error) {
    showToast(messageOf(error, 'Verbergen lukte niet'))
  }
}
const hidden = ref<HiddenActivity[] | null>(null)
async function showHidden(): Promise<void> {
  try {
    hidden.value = await fetchHiddenActivities()
  } catch (error) {
    showToast(messageOf(error, 'Ophalen lukte niet'))
  }
}
async function restore(id: string): Promise<void> {
  try {
    await restoreActivity(id)
    hidden.value = hidden.value?.filter((item) => item.id !== id) ?? null
    await syncNow()
    showToast('Training teruggezet')
  } catch (error) {
    showToast(messageOf(error, 'Terugzetten lukte niet'))
  }
}
</script>

<template>
  <section>
    <PageHeader title="Trainingen">
      <AppButton
        size="small"
        :to="sport ? `/log/new?sport=${sport}` : '/log/new'"
      >
        Toevoegen
      </AppButton>
    </PageHeader>
    <p
      class="lead"
      aria-live="polite"
    >
      {{ searching ? `${found.length} gevonden` : `${yearText} dit jaar` }}
    </p>
    <div
      v-if="items.length > 0"
      class="history-find"
    >
      <input
        v-model="query"
        type="search"
        aria-label="Zoek een training"
        placeholder="Zoek training"
        autocomplete="off"
        enterkeyhint="search"
      >
      <select
        v-if="years.length > 1"
        v-model="year"
        aria-label="Jaar"
      >
        <option value="">
          Alle jaren
        </option>
        <option
          v-for="item in years"
          :key="item"
        >
          {{ item }}
        </option>
      </select>
    </div>
    <SportFilter
      v-model="sport"
      :sports="sports"
      all
    />
    <WeekOverview
      v-if="!searching"
      :workouts="shown"
      :sport="sport ?? (sports.length === 1 ? sports[0] : null)"
    />
    <p
      v-if="found.length === 0"
      class="muted"
    >
      {{ searching ? 'Niets gevonden. Probeer een ander woord of kies alle jaren.' : 'Nog geen trainingen.' }}
    </p>
    <template
      v-for="month in months"
      :key="month.name"
    >
      <h2 class="month-name">
        {{ month.name }}
      </h2>
      <ul class="history">
        <WorkoutRow
          v-for="run in month.items"
          :key="run.id"
          :run="run"
        >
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
        </WorkoutRow>
      </ul>
    </template>
    <div class="history-end">
      <AppButton
        v-if="found.length > limit"
        @click="limit += 100"
      >
        Toon oudere trainingen
      </AppButton>
      <button
        v-if="items.length > 0"
        type="button"
        class="quiet"
        @click="exportExcel"
      >
        Alles naar Excel
      </button>
      <button
        type="button"
        class="quiet"
        @click="showHidden"
      >
        Verborgen trainingen
      </button>
    </div>
    <SheetPanel
      :open="hidden !== null"
      title="Verborgen trainingen"
      @close="hidden = null"
    >
      <p
        v-if="hidden?.length === 0"
        class="muted"
      >
        Je hebt geen trainingen verborgen.
      </p>
      <ul class="hidden-list">
        <li
          v-for="item in hidden"
          :key="item.id"
        >
          <span>{{ item.name }}<small class="muted">{{ formatDate(item.startedAt) }}, {{ formatDuration(item.elapsed) }}</small></span>
          <AppButton
            size="small"
            :aria-label="`Zet ${item.name} terug`"
            @click="restore(item.id)"
          >
            Terugzetten
          </AppButton>
        </li>
      </ul>
    </SheetPanel>
    <SheetPanel
      :open="menu !== null"
      :title="menu?.name ?? ''"
      @close="menu = null"
    >
      <template v-if="menu">
        <p class="session-about muted">
          {{ SPORT_NAMES[sportOf(menu)] }}, {{ formatDate(menu.startedAt) }} om {{ formatTime(menu.startedAt) }}{{ menu.activity ? `, via ${sourceName(menu.activity)}` : '' }}{{ menu.completed ? '' : `. Gestopt na ${formatDuration(menu.elapsed)} van ${formatDuration(menu.planned ?? 0)}` }}
        </p>
        <p
          v-if="!isCompanion(menu)"
          class="session-about"
        >
          <template v-if="calories(menu)">
            <strong>{{ caloriesText(menu) }}</strong>, {{ calories(menu)?.estimated ? 'geschat met je gewicht, de tijd en je snelheid' : `volgens ${menu.activity ? sourceName(menu.activity) : 'Strava'}` }}.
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
            v-if="menu.fromStrava && menu.sport === 'run'"
            :to="`/analyse/${menu.id}`"
          >
            <AppIcon name="link" /> Aan training koppelen
          </AppButton>
          <AppButton
            v-if="menu.fromStrava"
            class="danger-item"
            @click="hide(menu.id)"
          >
            <AppIcon name="trash" /> Verbergen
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

<style scoped>
.hidden-list { margin: 0; padding: 0; list-style: none; }
.hidden-list li { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 12px 0; border-bottom: 1px solid var(--line); }
.hidden-list small { display: block; font-size: .92rem; }
</style>
