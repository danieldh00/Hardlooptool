<script setup lang="ts">
import AppIcon from '@/components/ui/AppIcon.vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import ChipTag from '@/components/ui/ChipTag.vue'
import { computed, ref } from 'vue'

import AppButton from '@/components/ui/AppButton.vue'
import WeekOverview from '@/components/WeekOverview.vue'
import { syncNow } from '@/composables/useAppState'
import { exportExcel } from '@/composables/useExport'
import { allWorkouts, formatDate, formatTime, workoutLine } from '@/domain/app-data'
import { SPORT_COLORS, SPORT_NAMES, SPORTS, sportOf, type SportKind } from '@/domain/sport'
import { painLabel } from '@/domain/stats'
import { Store, track } from '@/domain/storage'
import { formatDuration } from '@/domain/workout'

/** "Geschiedenis": week overview and all trainings (own and imported, matched together), all sports or one. */
const sport = ref<SportKind | null>(null)
const items = computed(() => {
  track()
  return allWorkouts().sort((a, b) => b.startedAt - a.startedAt)
})
const shown = computed(() => (sport.value ? items.value.filter((run) => run.sport === sport.value) : items.value))
const sports = computed(() => SPORTS.filter((kind) => items.value.some((run) => run.sport === kind)))

function remove(id: string): void {
  if (!confirm('Deze training uit de geschiedenis verwijderen?')) return
  Store.history.remove(id)
  void syncNow()
}
</script>

<template>
  <section>
    <PageHeader title="Geschiedenis">
      <AppButton
        size="small"
        @click="exportExcel"
      >
        <AppIcon name="download" /> Excel
      </AppButton>
    </PageHeader>
    <div class="head-actions">
      <AppButton
        size="small"
        to="/progress"
      >
        <AppIcon name="chart" /> Progressie
      </AppButton>
      <AppButton
        size="small"
        :to="sport ? `/log/new?sport=${sport}` : '/log/new'"
      >
        + Training toevoegen
      </AppButton>
    </div>
    <div
      v-if="sports.length > 1"
      class="sport-filter"
      role="group"
      aria-label="Toon sport"
      data-layout-scroll-x
    >
      <button
        type="button"
        :aria-pressed="sport === null"
        @click="sport = null"
      >
        Alles
      </button>
      <button
        v-for="kind in sports"
        :key="kind"
        type="button"
        :aria-pressed="sport === kind"
        :style="{ '--c': SPORT_COLORS[kind] }"
        @click="sport = kind"
      >
        {{ SPORT_NAMES[kind] }}
      </button>
    </div>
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
    <ul class="history">
      <template
        v-for="run in shown"
        :key="run.id"
      >
        <li
          v-if="run.fromStrava && run.activity"
          class="strava-run"
          :style="{ '--c': SPORT_COLORS[sportOf(run)] }"
        >
          <div>
            <strong><AppIcon :name="run.activity.source === 'health' ? 'heart' : 'activity'" /> {{ run.name }}</strong>
            <span class="muted">{{ SPORT_NAMES[sportOf(run)] }} · {{ formatDate(run.startedAt) }}, {{ formatTime(run.startedAt) }} · {{ run.activity.source === 'health' ? 'Apple Health' : 'Strava' }}</span>
            <span class="small">{{ workoutLine(run) }}</span>
          </div>
          <div class="h-right">
            <span>{{ formatDuration(run.elapsed) }}</span><RouterLink
              v-if="run.sport === 'run'"
              class="icon"
              :to="`/analyse/${run.id}`"
              aria-label="Aan training koppelen"
              title="Aan training koppelen"
            >
              <AppIcon name="link" />
            </RouterLink><RouterLink
              v-if="run.sport === 'run' && run.activity.source !== 'health'"
              class="icon"
              :to="`/analyse/${run.id}`"
              aria-label="Analyse"
              title="Analyse"
            >
              <AppIcon name="chart" />
            </RouterLink>
          </div>
        </li>
        <li
          v-else
          :style="{ '--c': SPORT_COLORS[sportOf(run)] }"
        >
          <div>
            <strong><AppIcon :name="run.completed ? 'check' : 'stop'" /> {{ run.name }}</strong>
            <span class="muted">{{ SPORT_NAMES[sportOf(run)] }} · {{ formatDate(run.startedAt) }}, {{ formatTime(run.startedAt) }}</span>
            <span
              v-if="run.rpe || run.painArea"
              class="log-chips"
            >
              <span
                v-if="run.rpe"
                :class="['chip', 'rpe-chip', `rpe-${String(run.rpe)}`]"
              >RPE {{ run.rpe }}</span>
              <ChipTag
v-if="run.painArea"
                class="pain-chip"
               
              ><AppIcon name="alert" /> {{ painLabel(run.painArea) }} {{ run.painLevel }}/10</ChipTag>
            </span>
            <span
              v-if="run.activity"
              class="small"
            >
              <AppIcon name="activity" /> {{ workoutLine(run) }}
            </span>
            <span
              v-else-if="workoutLine(run)"
              class="small"
            >{{ workoutLine(run) }}</span>
            <span
              v-if="run.note"
              class="log-note small"
            >{{ run.note }}</span>
          </div>
          <div class="h-right">
            <span>{{ formatDuration(run.elapsed) }}{{ run.completed ? '' : ` / ${formatDuration(run.planned ?? 0)}` }}</span>
            <RouterLink
              v-if="run.sport === 'run' && run.activity && run.activity.source !== 'health'"
              class="icon"
              :to="`/analyse/${run.id}`"
              aria-label="Analyse"
              title="Analyse"
            >
              <AppIcon name="chart" />
            </RouterLink>
            <RouterLink
              class="icon"
              :to="`/log/${run.id}`"
              aria-label="Gevoel en notitie"
              title="Gevoel en notitie"
            >
              <AppIcon name="edit" />
            </RouterLink>
            <button
              class="icon"
              aria-label="Verwijderen"
              @click="remove(run.id)"
            >
              <AppIcon name="close" />
            </button>
          </div>
        </li>
      </template>
    </ul>
  </section>
</template>
