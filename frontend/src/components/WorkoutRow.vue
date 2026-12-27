<script setup lang="ts">
import ChipTag from '@/components/ui/ChipTag.vue'
import { caloriesText } from '@/composables/useCalories'
import { formatTime, workoutLine } from '@/domain/app-data'
import { SPORT_COLORS, SPORT_NAMES, sportOf } from '@/domain/sport'
import { isCompanion, painLabel } from '@/domain/stats'
import type { Run } from '@/domain/types'
import { formatDuration } from '@/domain/workout'

/** One training in a `.history` list; the whole row opens it. `brief` leaves out how it went. The slot is for a menu button. */
defineProps<{ run: Run; brief?: boolean }>()
const weekday = (at: number): string => new Date(at).toLocaleDateString('nl-NL', { weekday: 'short' })
</script>

<template>
  <li :style="{ '--c': SPORT_COLORS[sportOf(run)] }">
    <div
      class="history-day"
      aria-hidden="true"
    >
      <small>{{ weekday(run.startedAt) }}</small><b>{{ new Date(run.startedAt).getDate() }}</b>
    </div>
    <div class="history-text">
      <RouterLink
        class="history-open"
        :to="`/analyse/${encodeURIComponent(run.id)}`"
      >
        {{ run.name }}
      </RouterLink>
      <span>{{ workoutLine(run) || `${SPORT_NAMES[sportOf(run)]}, ${formatTime(run.startedAt)}` }}{{ isCompanion(run) ? ', tweede loper' : '' }}</span>
      <template v-if="!brief">
        <span
          v-if="run.rpe || run.painArea"
          class="log-chips"
        >
          <span
            v-if="run.rpe"
            :class="['chip', 'rpe-chip', `rpe-${String(run.rpe)}`]"
          >zwaarte {{ run.rpe }}</span>
          <ChipTag
            v-if="run.painArea"
            class="pain-chip"
          >{{ painLabel(run.painArea).toLowerCase() }} {{ run.painLevel }}/10</ChipTag>
        </span>
        <span
          v-if="run.note"
          class="log-note"
        >{{ run.note }}</span>
      </template>
    </div>
    <b class="history-time">{{ formatDuration(run.elapsed) }}<small v-if="!brief && caloriesText(run)">{{ caloriesText(run) }}</small></b>
    <slot />
  </li>
</template>
