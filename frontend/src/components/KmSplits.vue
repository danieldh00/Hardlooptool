<script setup lang="ts">
import { computed } from 'vue'

import type { Split } from '@/domain/effort'

/** The training per kilometre: the longer the bar, the faster. With hills also the pace without the hills. */
const props = defineProps<{ splits: Split[]; paceText: (pace: number) => string; speedLabel: string }>()

const hilly = computed(() => props.splits.some((split) => Math.abs(split.pace - split.flatPace) >= 3))
const heart = computed(() => props.splits.some((split) => split.hr !== null))
const range = computed(() => {
  const speeds = props.splits.map((split) => 1 / split.pace)
  return { low: Math.min(...speeds) * 0.8, high: Math.max(...speeds) }
})
const width = (split: Split): string => `${String(Math.round(((1 / split.pace - range.value.low) / (range.value.high - range.value.low || 1)) * 100))}%`
const km = (split: Split): string => (split.until / 1000).toLocaleString('nl-NL', { maximumFractionDigits: 1 })
const bare = (text: string): string => text.split(' ')[0] ?? ''
</script>

<template>
  <table class="km-splits">
    <thead>
      <tr>
        <th scope="col">
          Km
        </th>
        <th scope="col">
          {{ speedLabel }}
        </th>
        <th
          v-if="hilly"
          scope="col"
        >
          Vlak
        </th>
        <th
          v-if="hilly"
          scope="col"
        >
          Hoogte
        </th>
        <th
          v-if="heart"
          scope="col"
        >
          Hartslag
        </th>
      </tr>
    </thead>
    <tbody>
      <tr
        v-for="split in splits"
        :key="split.until"
      >
        <td>{{ km(split) }}</td>
        <td class="split-pace">
          <i
            aria-hidden="true"
            :style="{ width: width(split) }"
          /><b>{{ bare(paceText(split.pace)) }}</b>
        </td>
        <td v-if="hilly">
          {{ bare(paceText(split.flatPace)) }}
        </td>
        <td v-if="hilly">
          {{ split.climb === null ? '' : `${split.climb > 0 ? '+' : ''}${String(split.climb)} m` }}
        </td>
        <td v-if="heart">
          {{ split.hr ?? '' }}
        </td>
      </tr>
    </tbody>
  </table>
</template>

<style scoped>
.km-splits { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
:is(th, td) { padding: 7px 0 7px 10px; border-bottom: 1px solid var(--line); text-align: right; white-space: nowrap; }
:is(th, td):first-child { padding-left: 0; text-align: left; }
th { color: var(--muted); font-size: .88rem; font-weight: 400; }
.split-pace, th:nth-child(2) { width: 50%; text-align: left; }
.split-pace { position: relative; }
.split-pace i { position: absolute; left: 10px; top: 5px; bottom: 5px; min-width: 3px; max-width: calc(100% - 10px); background: var(--field); }
.split-pace b { position: relative; padding-left: 8px; font-weight: 640; }
</style>
