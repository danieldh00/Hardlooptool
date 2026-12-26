<script setup lang="ts">
import { computed, ref } from 'vue'

/** Lines over days that you read by sliding a finger over them. The chosen day stays after letting go. */
export interface SlideLine {
  name: string
  color: string
  values: number[]
  /** Thick for the line it is about; dashed from this index on (what is still to come). */
  strong?: boolean
  dashedFrom?: number
}
const props = defineProps<{
  lines: SlideLine[]
  /** Number of positions on the horizontal axis; a line may be shorter. */
  length: number
  label: string
  /** Text for assistive technology at a position. */
  spoken: (index: number) => string
  ticks: { at: number; text: string }[]
  /** Vertical line, for example today. */
  mark?: number
}>()
const at = defineModel<number>('at', { required: true })

const W = 340
const H = 180
const x = (index: number): number => (index / Math.max(1, props.length - 1)) * W
const high = computed(() => Math.max(1e-6, ...props.lines.flatMap((line) => line.values)) * 1.06)
const y = (value: number): number => H - (value / high.value) * (H - 6)
const path = (values: number[], from: number): string => values.map((value, i) => `${i === 0 ? 'M' : 'L'}${x(from + i).toFixed(1)} ${y(value).toFixed(1)}`).join('')
const drawn = computed(() =>
  props.lines.flatMap((line) => {
    const cut = line.dashedFrom ?? line.values.length
    const parts = [{ ...line, d: path(line.values.slice(0, cut), 0), dashed: false }]
    if (cut < line.values.length) parts.push({ ...line, d: path(line.values.slice(cut - 1), cut - 1), dashed: true })
    return parts
  }),
)
const left = (index: number): string => `${((index / Math.max(1, props.length - 1)) * 100).toFixed(2)}%`

const sliding = ref(false)
const limit = (index: number): number => Math.min(props.length - 1, Math.max(0, index))
function read(event: PointerEvent): void {
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
  at.value = limit(Math.round(((event.clientX - box.left) / box.width) * (props.length - 1)))
}
function down(event: PointerEvent): void {
  sliding.value = true
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  read(event)
}
function key(event: KeyboardEvent): void {
  const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -7, PageUp: 7, Home: -Infinity, End: Infinity }[event.key]
  if (step === undefined) return
  event.preventDefault()
  at.value = limit(at.value + step)
}
</script>

<template>
  <div class="slide-chart">
    <div
      class="plot"
      role="slider"
      tabindex="0"
      :aria-label="label"
      :aria-valuemin="0"
      :aria-valuemax="length - 1"
      :aria-valuenow="at"
      :aria-valuetext="spoken(at)"
      @pointerdown="down"
      @pointermove="sliding || $event.pointerType === 'mouse' ? read($event) : undefined"
      @pointerup="sliding = false"
      @pointercancel="sliding = false"
      @keydown="key"
    >
      <svg
        :viewBox="`0 0 ${W} ${H}`"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path
          v-for="(line, index) in drawn"
          :key="index"
          :d="line.d"
          :stroke="line.color"
          :stroke-width="line.strong ? 4 : 2"
          :stroke-dasharray="line.dashed ? '3 5' : undefined"
        />
      </svg>
      <i
        v-if="mark !== undefined"
        class="mark"
        :style="{ left: left(mark) }"
      />
      <i
        class="cursor"
        :style="{ left: left(at) }"
      />
    </div>
    <div
      class="ticks"
      aria-hidden="true"
    >
      <span
        v-for="(tick, index) in ticks"
        :key="tick.at"
        :style="{ left: left(tick.at), transform: index === 0 && tick.at === 0 ? 'none' : tick.at >= length - 1 ? 'translateX(-100%)' : 'translateX(-50%)' }"
      >{{ tick.text }}</span>
    </div>
  </div>
</template>

<style scoped>
.plot { position: relative; height: 200px; background: var(--panel); cursor: crosshair; touch-action: pan-y; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
svg { display: block; width: 100%; height: 100%; }
path { fill: none; stroke-linejoin: round; stroke-linecap: round; vector-effect: non-scaling-stroke; }
i { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; pointer-events: none; }
.cursor { background: var(--text); }
.mark { width: 1px; background: var(--muted); opacity: .6; }
.ticks { position: relative; height: 1.6em; margin-top: 6px; color: var(--muted); font-size: .85rem; }
.ticks span { position: absolute; white-space: nowrap; }
</style>
