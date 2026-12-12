<script setup lang="ts">
import AppIcon from '@/components/ui/AppIcon.vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import ChipTag from '@/components/ui/ChipTag.vue'
import { computed } from 'vue'

import AppButton from '@/components/ui/AppButton.vue'
import WeekOverview from '@/components/WeekOverview.vue'
import { isOnline, showToast, syncNow } from '@/composables/useAppState'
import { activityLine, allRuns, formatDate, formatTime, runLine } from '@/domain/app-data'
import { painLabel } from '@/domain/stats'
import { Store, track } from '@/domain/storage'
import { formatDuration } from '@/domain/workout'
import { session } from '@/session'

/** "Geschiedenis": week overview and all runs (own and imported, matched together). */
const items = computed(() => {
  track()
  return allRuns().sort((a, b) => b.startedAt - a.startedAt)
})

/** Downloads the Excel export; first syncs so the server has everything. */
async function exportExcel(): Promise<void> {
  if (!session.user) {
    showToast('Log eerst in om te exporteren')
    return
  }
  if (!isOnline()) {
    showToast('Geen verbinding met de server')
    return
  }
  await syncNow()
  if (!isOnline()) {
    showToast('Synchroniseren mislukt, probeer het opnieuw')
    return
  }
  location.href = '/api/export.xlsx'
}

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
        to="/log/new"
      >
        + Loopje toevoegen
      </AppButton>
    </div>
    <WeekOverview />
    <p
      v-if="items.length === 0"
      class="muted"
    >
      Nog geen trainingen gelopen.
    </p>
    <ul class="history">
      <template
        v-for="run in items"
        :key="run.id"
      >
        <li
          v-if="run.fromStrava && run.activity"
          class="strava-run"
        >
          <div>
            <strong><AppIcon :name="run.activity.source === 'health' ? 'heart' : 'activity'" /> {{ run.name }}</strong>
            <span class="muted">{{ formatDate(run.startedAt) }}, {{ formatTime(run.startedAt) }} · {{ run.activity.source === 'health' ? 'Apple Health' : 'Strava' }}</span>
            <span class="small">{{ activityLine(run.activity) }}</span>
          </div>
          <div class="h-right">
            <span>{{ formatDuration(run.elapsed) }}</span><RouterLink
              class="icon"
              :to="`/analyse/${run.id}`"
              aria-label="Aan training koppelen"
              title="Aan training koppelen"
            >
              <AppIcon name="link" />
            </RouterLink><RouterLink
              v-if="run.activity.source !== 'health'"
              class="icon"
              :to="`/analyse/${run.id}`"
              aria-label="Analyse"
              title="Analyse"
            >
              <AppIcon name="chart" />
            </RouterLink>
          </div>
        </li>
        <li v-else>
          <div>
            <strong><AppIcon :name="run.completed ? 'check' : 'stop'" /> {{ run.name }}</strong>
            <span class="muted">{{ formatDate(run.startedAt) }}, {{ formatTime(run.startedAt) }}</span>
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
              <AppIcon name="activity" /> {{ activityLine(run.activity) }}
            </span>
            <span
              v-else-if="runLine(run)"
              class="small"
            >{{ runLine(run) }}</span>
            <span
              v-if="run.note"
              class="log-note small"
            >{{ run.note }}</span>
          </div>
          <div class="h-right">
            <span>{{ formatDuration(run.elapsed) }}{{ run.completed ? '' : ` / ${formatDuration(run.planned ?? 0)}` }}</span>
            <RouterLink
              v-if="run.activity && run.activity.source !== 'health'"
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
