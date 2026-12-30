<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'

import { useRunResult } from '@/composables/useRunResult'
import { nameParts, speedText } from '@/domain/app-data'
import { secondsOf } from '@/domain/sessions'
import { hasDistance, SPORT_COLORS, sportOf } from '@/domain/sport'
import type { Run } from '@/domain/types'
import { formatDuration } from '@/domain/workout'

/** The training that was done today, on the start screen: the numbers, and in a few words and bars how it went. */
const props = defineProps<{ run: Run }>()
const emit = defineEmits<{ next: [] }>()

const heading = computed(() => {
  const { what, where } = nameParts(props.run.name)
  return { above: ['Vandaag gedaan', where.toLocaleLowerCase('nl')].filter(Boolean).join(', '), title: where ? what : props.run.name }
})
const numbers = computed(() => {
  const { run } = props
  const sport = sportOf(run)
  const seconds = secondsOf(run)
  const list: { value: string; unit: string }[] = []
  if (run.distance) list.push({ value: (run.distance / 1000).toLocaleString('nl-NL', { minimumFractionDigits: 1, maximumFractionDigits: 2 }), unit: 'km' })
  list.push({ value: formatDuration(Math.round(seconds)), unit: seconds < 3600 ? 'min' : 'uur' })
  if (run.distance && seconds && hasDistance(sport)) {
    const [value = '', ...unit] = speedText(sport, run.distance / seconds).split(' ')
    list.push({ value, unit: unit.join(' ') })
  }
  if (run.avgHr) list.push({ value: String(Math.round(run.avgHr)), unit: 'bpm' })
  return list
})
const result = useRunResult(() => props.run)
</script>

<template>
  <div class="today-plan today-result">
    <div class="result-top">
      <span class="today-label">{{ heading.above }}</span>
      <button
        type="button"
        @click="emit('next')"
      >
        Volgende training
      </button>
    </div>
    <h2>{{ heading.title }}</h2>
    <ul class="result-numbers">
      <li
        v-for="item in numbers"
        :key="item.unit"
      >
        <b>{{ item.value }}</b> <small>{{ item.unit }}</small>
      </li>
    </ul>
    <template v-if="result">
      <strong class="result-title">{{ result.title }}</strong>
      <span
        v-if="result.line"
        class="result-line"
      >{{ result.line }}</span>
      <ol
        v-if="result.bars.length"
        class="result-bars"
        :aria-label="result.barsLabel"
        :style="{ '--c': SPORT_COLORS[sportOf(run)] }"
      >
        <li
          v-for="(bar, index) in result.bars"
          :key="index"
        >
          <span :class="{ 'visually-hidden': result.bars.length > 10 }">{{ bar.text }}</span>
          <i
            aria-hidden="true"
            :style="{ height: `calc((100% - 20px) * ${bar.share.toFixed(3)})`, animationDelay: `${String(index * 40)}ms` }"
          />
        </li>
      </ol>
    </template>
  </div>
  <RouterLink
    class="today-go"
    :to="`/analyse/${encodeURIComponent(run.id)}`"
  >
    Bekijk je training
  </RouterLink>
</template>
