<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import * as Analysis from '@/domain/analysis'
import * as Workout from '@/domain/workout'

/**
 * Pace, heart rate and, from a watch that measures it, power over the training. Slide a finger over it to read the values at that point; it stays there
 * after you let go. The moment is shared (`at`, seconds from the start), so the map can show the same place.
 */
const props = defineProps<{
  streams: Analysis.Streams
  /** Steps of the training: seconds from the start and how hard they were, 0 to 1. */
  bands: { start: number; end: number; effort: number }[]
  speedLabel: string
  /** On foot: show steps per minute, both feet. */
  onFoot?: boolean
  paceText: (pace: number) => string
}>()
const at = defineModel<number | null>('at', { default: null })

const W = 340
const PACE = 100
const HEART = 130
const POWER = 70
const pts = computed(() => Analysis.chartSeries(props.streams, 360))
const endT = computed(() => props.streams.t[props.streams.t.length - 1] || 1)
const x = (t: number): number => (t / endT.value) * W

interface Lane {
  line: string
  y: (value: number) => number
  low: number
  high: number
}
function lane(values: { t: number; v: number }[], low: number, high: number, height: number, flip: boolean): Lane {
  const y = (value: number): number => {
    const part = (Math.min(high, Math.max(low, value)) - low) / (high - low || 1)
    return 8 + (flip ? part : 1 - part) * (height - 16)
  }
  return { y, low, high, line: values.map(({ t, v }) => `${x(t).toFixed(1)},${y(v).toFixed(1)}`).join(' ') }
}
const pace = computed<Lane | null>(() => {
  const values = pts.value.flatMap((p) => (p.pace ? [{ t: p.t, v: p.pace }] : []))
  const sorted = values.map(({ v }) => v).sort((a, b) => a - b)
  if (sorted.length < 2) return null
  // The slowest and fastest few points are standing still and GPS jumps.
  return lane(values, sorted[Math.floor(sorted.length * 0.03)] ?? 240, sorted[Math.floor(sorted.length * 0.97)] ?? 600, PACE, true)
})
const heart = computed<Lane | null>(() => {
  const values = pts.value.flatMap((p) => (p.hr ? [{ t: p.t, v: p.hr }] : []))
  if (values.length < 2) return null
  const all = values.map(({ v }) => v)
  return lane(values, Math.min(...all) - 5, Math.max(...all) + 5, HEART, false)
})
const power = computed<Lane | null>(() => {
  const values = pts.value.flatMap((p) => (typeof p.power === 'number' ? [{ t: p.t, v: p.power }] : []))
  if (values.length < 2) return null
  const all = values.map(({ v }) => v)
  return lane(values, Math.min(...all), Math.max(...all), POWER, false)
})
const steps = computed(() => props.onFoot && Boolean(props.streams.cad?.some((value) => value)))
/** Below the chart, so the values above it keep their place. */
const extra = computed(() => {
  const p = point.value
  return [
    ...(power.value ? [{ label: 'Vermogen', value: p?.power === null || !p ? '–' : `${String(p.power)} W` }] : []),
    ...(steps.value ? [{ label: 'Stappen per minuut', value: p?.cadence ? String(p.cadence * 2) : '–' }] : []),
  ]
})
/** Round heart rates to draw a line at, two to four of them. */
const ticks = computed(() => {
  const range = heart.value
  if (!range) return []
  const step = [10, 20, 25, 50].find((size) => (range.high - range.low) / size <= 4) ?? 50
  const out: number[] = []
  for (let v = Math.ceil((range.low + 3) / step) * step; v <= range.high - 3; v += step) out.push(v)
  return out
})

const point = computed(() => (at.value === null ? null : Analysis.pointAt(props.streams, at.value)))
const shown = computed(() => {
  const p = point.value
  return [
    { label: 'Hartslag', value: p?.hr ? String(p.hr) : '–', unit: p?.hr ? 'bpm' : '', heart: true },
    { label: props.speedLabel, value: p?.pace ? props.paceText(p.pace) : '–', unit: '' },
    { label: 'Tijd', value: p ? Workout.formatDuration(p.t) : '–', unit: '' },
    { label: 'Afstand', value: p ? Workout.formatDistance(Math.round(p.d)) : '–', unit: '' },
  ].filter((item) => !item.heart || heart.value)
})
const spoken = computed(() => (point.value ? [...shown.value.map((item) => `${item.label} ${item.value} ${item.unit}`.trim()), ...extra.value.map((item) => `${item.label} ${item.value}`)].join(', ') : 'Nog geen punt gekozen'))
const left = computed(() => (point.value ? `${((point.value.t / endT.value) * 100).toFixed(2)}%` : '0'))

const sliding = ref(false)
function read(event: PointerEvent): void {
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
  at.value = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)) * endT.value
}
function down(event: PointerEvent): void {
  sliding.value = true
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  read(event)
}
function move(event: PointerEvent): void {
  if (sliding.value || event.pointerType === 'mouse') read(event)
}
function key(event: KeyboardEvent): void {
  const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10, Home: -Infinity, End: Infinity }[event.key]
  if (step === undefined) return
  event.preventDefault()
  at.value = Math.min(endT.value, Math.max(0, (at.value ?? 0) + step * (endT.value / 100)))
}
watch(() => props.streams, () => {
  at.value = null
})
</script>

<template>
  <div class="training-chart">
    <p
      v-if="!point"
      class="tc-hint muted"
    >
      Schuif met je vinger over de grafiek om {{ heart ? 'je hartslag' : 'je tempo' }} op elk punt te zien.
    </p>
    <dl
      v-else
      class="tc-read"
    >
      <div
        v-for="item in shown"
        :key="item.label"
        :class="{ heart: item.heart }"
      >
        <dt>{{ item.label }}</dt>
        <dd>{{ item.value }}<small v-if="item.unit">{{ item.unit }}</small></dd>
      </div>
    </dl>
    <div
      class="tc-plot"
      role="slider"
      tabindex="0"
      aria-label="Punt in de training"
      :aria-valuemin="0"
      :aria-valuemax="Math.round(endT)"
      :aria-valuenow="Math.round(point?.t ?? 0)"
      :aria-valuetext="spoken"
      @pointerdown="down"
      @pointermove="move"
      @pointerup="sliding = false"
      @pointercancel="sliding = false"
      @keydown="key"
    >
      <div
        v-if="pace"
        class="tc-lane"
        :style="{ height: `${String(PACE)}px` }"
      >
        <svg
          :viewBox="`0 0 ${String(W)} ${String(PACE)}`"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <rect
            v-for="(band, index) in bands"
            :key="index"
            :x="x(band.start).toFixed(1)"
            :y="PACE * (1 - band.effort)"
            :width="Math.max(0.5, x(band.end) - x(band.start)).toFixed(1)"
            :height="PACE * band.effort"
            :class="{ hard: band.effort > 0.8 }"
          />
          <polyline
            class="tc-pace"
            :points="pace.line"
          />
        </svg>
        <span
          v-if="point?.pace"
          class="tc-dot"
          :style="{ left, top: `${pace.y(point.pace).toFixed(1)}px` }"
        />
      </div>
      <div
        v-if="heart"
        class="tc-lane"
        :style="{ height: `${String(HEART)}px` }"
      >
        <svg
          :viewBox="`0 0 ${String(W)} ${String(HEART)}`"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <line
            v-for="tick in ticks"
            :key="tick"
            x1="0"
            :x2="W"
            :y1="heart.y(tick)"
            :y2="heart.y(tick)"
          />
          <polyline
            class="tc-heart"
            :points="heart.line"
          />
        </svg>
        <span
          v-for="tick in ticks"
          :key="tick"
          class="tc-tick"
          :style="{ top: `${heart.y(tick).toFixed(1)}px` }"
          aria-hidden="true"
        >{{ tick }}</span>
        <span
          v-if="point?.hr"
          class="tc-dot heart"
          :style="{ left, top: `${heart.y(point.hr).toFixed(1)}px` }"
        />
      </div>
      <div
        v-if="power"
        class="tc-lane"
        :style="{ height: `${String(POWER)}px` }"
      >
        <svg
          :viewBox="`0 0 ${String(W)} ${String(POWER)}`"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <polyline
            class="tc-power"
            :points="power.line"
          />
        </svg>
        <span
          v-if="point && point.power !== null"
          class="tc-dot power"
          :style="{ left, top: `${power.y(point.power).toFixed(1)}px` }"
        />
      </div>
      <i
        v-if="point"
        class="tc-cursor"
        :style="{ left }"
      />
    </div>
    <dl
      v-if="extra.length > 0 && point"
      class="tc-extra"
    >
      <div
        v-for="item in extra"
        :key="item.label"
      >
        <dt>{{ item.label }}</dt>
        <dd>{{ item.value }}</dd>
      </div>
    </dl>
    <div class="an-legend">
      <span v-if="pace"><b style="background:var(--text)" />{{ speedLabel.toLowerCase() }} ({{ paceText(pace.high) }} tot {{ paceText(pace.low) }})</span><span v-if="heart"><b style="background:#fb923c" />hartslag ({{ heart.low + 5 }}–{{ heart.high - 5 }})</span><span v-if="power"><b style="background:var(--straw)" />vermogen ({{ power.low }} tot {{ power.high }} W)</span><span
        v-if="bands.length"
        class="muted"
      >blokken: hoe zwaar de stap was</span>
    </div>
  </div>
</template>
