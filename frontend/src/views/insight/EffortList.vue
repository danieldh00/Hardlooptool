<script setup lang="ts">
import { computed, ref } from 'vue'

import type { EffortRow } from '@/composables/useTracks'

/** Times on the same stretch, fastest first: the longer the bar, the faster. The training on the screen stands out. */
const props = defineProps<{ rows: EffortRow[]; current?: string; time: (row: EffortRow) => string; label: string }>()

const TOP = 5
const all = ref(false)
const sorted = computed(() => [...props.rows].sort((a, b) => a.seconds - b.seconds))
const shown = computed(() => sorted.value.map((row, index) => ({ row, place: index + 1 })).filter(({ row, place }) => all.value || place <= TOP || row.id === props.current))
const slowest = computed(() => sorted.value[sorted.value.length - 1]?.seconds ?? 1)
const width = (row: EffortRow): string => {
  const best = sorted.value[0]?.seconds ?? 1
  const low = (1 / slowest.value) * 0.85
  return `${String(Math.round(((1 / row.seconds - low) / (1 / best - low || 1)) * 100))}%`
}
const date = (day: string): string => new Date(`${day}T12:00:00`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' })
</script>

<template>
  <ol
    class="effort-list"
    :aria-label="label"
  >
    <li
      v-for="{ row, place } in shown"
      :key="row.id"
      :class="{ current: row.id === current }"
    >
      <component
        :is="row.id === current ? 'span' : 'RouterLink'"
        :to="row.id === current ? undefined : `/analyse/${encodeURIComponent(row.id)}`"
        class="effort-row"
      >
        <b>{{ place }}</b>
        <span>{{ date(row.day) }}<small v-if="row.detail">{{ row.detail }}</small></span>
        <strong>{{ time(row) }}</strong>
        <i
          aria-hidden="true"
          :style="{ width: width(row) }"
        />
      </component>
    </li>
  </ol>
  <button
    v-if="sorted.length > TOP && !all"
    type="button"
    class="btn-link"
    @click="all = true"
  >
    Alle {{ sorted.length }} tonen
  </button>
</template>

<style scoped>
.effort-list { margin: 8px 0 0; padding: 0; list-style: none; }
.effort-row { display: grid; grid-template-columns: 26px 1fr auto; gap: 6px 8px; align-items: center; padding: 10px 0; color: var(--text); text-decoration: none; }
b { color: var(--muted); font-stretch: var(--narrow); font-weight: 640; font-size: 1.1rem; font-variant-numeric: tabular-nums; }
small { display: block; color: var(--muted); font-size: .88rem; }
strong { font-stretch: var(--narrow); font-weight: 640; font-size: 1.35rem; line-height: 1; font-variant-numeric: tabular-nums; }
i { grid-column: 2 / -1; height: 5px; min-width: 2px; background: color-mix(in srgb, var(--text) 28%, var(--bg)); }
.current i { background: var(--accent); }
.current b, .current strong { color: var(--accent); }
.btn-link { display: block; min-height: 44px; padding: 0; border: 0; background: none; color: var(--accent); font: inherit; }
</style>
