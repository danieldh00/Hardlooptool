<script setup lang="ts">
import { computed } from 'vue'

export interface ChartPoint {
  month: string
  value: number | null
}

const props = withDefaults(
  defineProps<{
    points: ChartPoint[]
    format: (value: number) => string
    label: string
    /** Lower is better (pace): faster is drawn on top. */
    invert?: boolean
  }>(),
  { invert: false },
)

const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']
const W = 320
const H = 140
const pad = { l: 44, r: 10, t: 12, b: 24 }

const values = computed(() => props.points.map((point) => point.value).filter((value): value is number => value !== null))

/** Computed chart geometry; null when fewer than two months have data. */
const chart = computed(() => {
  const vals = values.value
  if (vals.length < 2) return null
  let lo = Math.min(...vals)
  let hi = Math.max(...vals)
  if (hi - lo < 1e-9) {
    lo -= 1
    hi += 1
  }
  const span = hi - lo
  lo -= span * 0.15
  hi += span * 0.15
  const x = (index: number): number => pad.l + (index * (W - pad.l - pad.r)) / Math.max(props.points.length - 1, 1)
  const y = (value: number): number => {
    const fraction = (value - lo) / (hi - lo)
    return pad.t + (props.invert ? fraction : 1 - fraction) * (H - pad.t - pad.b)
  }
  const coords = props.points.flatMap((point, index) => (point.value === null ? [] : [{ cx: x(index), cy: y(point.value) }]))
  const path = coords.map(({ cx, cy }, index) => `${index ? 'L' : 'M'}${cx.toFixed(1)},${cy.toFixed(1)}`).join(' ')
  const best = props.invert ? Math.min(...vals) : Math.max(...vals)
  const worst = props.invert ? Math.max(...vals) : Math.min(...vals)
  return {
    coords,
    path,
    best,
    worst,
    bestY: y(best),
    worstY: y(worst),
    labels: props.points.map((point, index) => ({ text: MONTHS[Number(point.month.slice(5)) - 1] ?? '', x: x(index) })),
  }
})
</script>

<template>
  <p
    v-if="!chart"
    class="muted small"
  >
    Nog te weinig maanden met gegevens voor een grafiek.
  </p>
  <svg
    v-else
    class="chart"
    :viewBox="`0 0 ${W} ${H}`"
    role="img"
    :aria-label="label"
  >
    <line
      class="grid"
      :x1="pad.l"
      :x2="W - pad.r"
      :y1="chart.bestY.toFixed(1)"
      :y2="chart.bestY.toFixed(1)"
    />
    <line
      class="grid"
      :x1="pad.l"
      :x2="W - pad.r"
      :y1="chart.worstY.toFixed(1)"
      :y2="chart.worstY.toFixed(1)"
    />
    <text
      class="axis"
      :x="pad.l - 6"
      :y="(chart.bestY + 4).toFixed(1)"
      text-anchor="end"
    >{{ format(chart.best) }}</text>
    <text
      class="axis"
      :x="pad.l - 6"
      :y="(chart.worstY + 4).toFixed(1)"
      text-anchor="end"
    >{{ format(chart.worst) }}</text>
    <path
      class="line"
      :d="chart.path"
    />
    <circle
      v-for="(coord, index) in chart.coords"
      :key="index"
      class="dot"
      :cx="coord.cx.toFixed(1)"
      :cy="coord.cy.toFixed(1)"
      r="3.5"
    />
    <text
      v-for="(item, index) in chart.labels"
      :key="index"
      class="axis"
      :x="item.x.toFixed(1)"
      :y="H - 6"
      text-anchor="middle"
    >{{ item.text }}</text>
  </svg>
</template>
