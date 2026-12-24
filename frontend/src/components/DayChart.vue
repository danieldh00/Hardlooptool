<script setup lang="ts">
import { computed } from 'vue'

import type { DayPoint } from '@/domain/garmin'

export interface DayLine {
  label: string
  points: DayPoint[]
  tone?: 'main' | 'alt'
}

const props = withDefaults(
  defineProps<{
    lines: DayLine[]
    label: string
    unit?: string
    /** Optional shaded band (for example the HRV baseline). */
    band?: { low: number; high: number } | null
  }>(),
  { unit: '', band: null },
)

const W = 320
const H = 140
const pad = { l: 36, r: 10, t: 12, b: 22 }

/** "2026-12-10" as "10 dec". */
const dayText = (day?: string): string => (day ? new Date(`${day}T12:00:00`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }) : '')

const chart = computed(() => {
  const first = props.lines[0]?.points ?? []
  const all = props.lines.flatMap((line) => line.points.flatMap((point) => (point.value === null ? [] : [point.value])))
  if (all.length < 2) return null
  let lo = Math.min(...all, ...(props.band ? [props.band.low] : []))
  let hi = Math.max(...all, ...(props.band ? [props.band.high] : []))
  if (hi - lo < 1e-9) {
    lo -= 1
    hi += 1
  }
  const margin = (hi - lo) * 0.1
  lo -= margin
  hi += margin
  const x = (index: number): number => pad.l + (index * (W - pad.l - pad.r)) / Math.max(first.length - 1, 1)
  const y = (value: number): number => pad.t + (1 - (value - lo) / (hi - lo)) * (H - pad.t - pad.b)
  const paths = props.lines.map((line) => {
    let path = ''
    let pen = false
    line.points.forEach((point, index) => {
      if (point.value === null) {
        pen = false
        return
      }
      path += `${pen ? 'L' : 'M'}${x(index).toFixed(1)},${y(point.value).toFixed(1)} `
      pen = true
    })
    return { label: line.label, tone: line.tone ?? 'main', path: path.trim() }
  })
  const ticks = [0, Math.floor((first.length - 1) / 2), first.length - 1].map((index) => ({ x: x(index), text: dayText(first[index]?.day) }))
  return {
    paths,
    ticks,
    top: { y: y(Math.max(...all)), text: String(Math.round(Math.max(...all))) },
    bottom: { y: y(Math.min(...all)), text: String(Math.round(Math.min(...all))) },
    band: props.band ? { y1: y(props.band.high), y2: y(props.band.low) } : null,
  }
})
</script>

<template>
  <p
    v-if="!chart"
    class="muted small"
  >
    Nog te weinig dagen met gegevens voor een grafiek.
  </p>
  <svg
    v-else
    class="chart day-chart"
    :viewBox="`0 0 ${W} ${H}`"
    role="img"
    :aria-label="label"
  >
    <rect
      v-if="chart.band"
      class="band"
      :x="pad.l"
      :width="W - pad.l - pad.r"
      :y="chart.band.y1.toFixed(1)"
      :height="(chart.band.y2 - chart.band.y1).toFixed(1)"
    />
    <line
      class="grid"
      :x1="pad.l"
      :x2="W - pad.r"
      :y1="chart.top.y.toFixed(1)"
      :y2="chart.top.y.toFixed(1)"
    />
    <line
      class="grid"
      :x1="pad.l"
      :x2="W - pad.r"
      :y1="chart.bottom.y.toFixed(1)"
      :y2="chart.bottom.y.toFixed(1)"
    />
    <text
      class="axis"
      :x="pad.l - 6"
      :y="(chart.top.y + 4).toFixed(1)"
      text-anchor="end"
    >{{ chart.top.text }}{{ unit }}</text>
    <text
      class="axis"
      :x="pad.l - 6"
      :y="(chart.bottom.y + 4).toFixed(1)"
      text-anchor="end"
    >{{ chart.bottom.text }}{{ unit }}</text>
    <path
      v-for="line in chart.paths"
      :key="line.label"
      class="line"
      :class="{ alt: line.tone === 'alt' }"
      :d="line.path"
    />
    <text
      v-for="(tick, index) in chart.ticks"
      :key="index"
      class="axis"
      :x="tick.x.toFixed(1)"
      :y="H - 6"
:text-anchor="index === chart.ticks.length - 1 ? 'end' : 'middle'"
    >{{ tick.text }}</text>
  </svg>
</template>

<style scoped>
.day-chart .band {
  fill: var(--accent, #22c55e);
  opacity: 0.12;
}

.day-chart .line.alt {
  stroke: var(--muted, #94a3b8);
}
</style>
