<script setup lang="ts">
import { computed } from 'vue'

import { allRuns, isoDay } from '@/domain/app-data'
import * as Coach from '@/domain/coach'
import { track } from '@/domain/storage'

/** One line about the training load (acute vs. chronic, session-RPE × minutes). */
const load = computed(() => {
  track()
  return Coach.loadSummary({ history: allRuns(), today: isoDay() })
})
const labels = { laag: 'rustig aan', goed: 'goed opgebouwd', opletten: 'snel opgebouwd', hoog: 'te snel opgebouwd' } as const
const ratio = computed(() => String(load.value.ratio).replace('.', ','))
</script>

<template>
  <p
    v-if="load.ratio === null || load.status === null"
    class="muted small"
  >
    Belasting: {{ load.acute }} deze week (sessie-RPE × minuten). Na 3 weken lopen zie je hier of je niet te snel opbouwt.
  </p>
  <div
    v-else
    :class="['load', `load-${load.status}`]"
  >
    <div
      class="load-scale"
      aria-hidden="true"
    >
      <i :style="{ left: `${String(Math.min(98, Math.max(2, (load.ratio / 2) * 100)))}%` }" />
    </div>
    <p>
    Belasting deze week {{ load.acute }}, gemiddeld {{ load.chronic }}, verhouding <strong>{{ ratio }}</strong> ({{ labels[load.status] }}){{ load.unrated ? `. ${String(load.unrated)} loopje(s) zonder cijfer geteld als ${String(Coach.DEFAULT_RPE)}` : '' }}
    </p>
  </div>
</template>
