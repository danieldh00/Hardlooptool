<script setup lang="ts">
import { computed, ref } from 'vue'

import { heartAt, type HeartPoint } from '@/domain/together'
import { formatDuration } from '@/domain/workout'

/** The heart rates of two people who trained at the same time, on one clock. Slide a finger over it to read both. */
const props = defineProps<{ people: { name: string; points: HeartPoint[] }[] }>()

const W = 340
const H = 170
const at = ref<number | null>(null)
const all = computed(() => props.people.flatMap((person) => person.points))
const end = computed(() => Math.max(1, ...all.value.map((point) => point.t)))
const low = computed(() => Math.min(...all.value.map((point) => point.hr)) - 5)
const high = computed(() => Math.max(...all.value.map((point) => point.hr)) + 5)
const y = (hr: number): number => 8 + (1 - (hr - low.value) / (high.value - low.value)) * (H - 16)
const lines = computed(() => props.people.map((person) => person.points.map((point) => `${((point.t / end.value) * W).toFixed(1)},${y(point.hr).toFixed(1)}`).join(' ')))
const ticks = computed(() => {
  const step = [10, 20, 25, 50].find((size) => (high.value - low.value) / size <= 4) ?? 50
  const out: number[] = []
  for (let v = Math.ceil((low.value + 3) / step) * step; v <= high.value - 3; v += step) out.push(v)
  return out
})
const now = computed(() => props.people.map((person) => ({ name: person.name, hr: at.value === null ? null : heartAt(person.points, at.value) })))
const spoken = computed(() => (at.value === null ? 'Nog geen moment gekozen' : now.value.map((person) => `${person.name} ${person.hr === null ? 'geen hartslag' : `${String(person.hr)} bpm`}`).join(', ')))
const left = computed(() => `${(((at.value ?? 0) / end.value) * 100).toFixed(2)}%`)

const sliding = ref(false)
function read(event: PointerEvent): void {
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
  at.value = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)) * end.value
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
  at.value = Math.min(end.value, Math.max(0, (at.value ?? 0) + step * (end.value / 100)))
}
</script>

<template>
  <div class="training-chart together-chart">
    <p
      v-if="at === null"
      class="tc-hint muted"
    >
      Schuif met je vinger over de grafiek om allebei de hartslagen op elk moment te zien.
    </p>
    <dl
      v-else
      class="tc-read"
    >
      <div
        v-for="(person, index) in now"
        :key="index"
        :class="['big', `line-${String(index)}`]"
      >
        <dt>{{ person.name }}</dt>
        <dd>{{ person.hr ?? '–' }}<small v-if="person.hr">bpm</small></dd>
      </div>
      <div>
        <dt>Tijd</dt>
        <dd>{{ formatDuration(Math.round(at)) }}</dd>
      </div>
    </dl>
    <div
      class="tc-plot"
      role="slider"
      tabindex="0"
      aria-label="Moment in de training"
      :aria-valuemin="0"
      :aria-valuemax="Math.round(end)"
      :aria-valuenow="Math.round(at ?? 0)"
      :aria-valuetext="spoken"
      @pointerdown="down"
      @pointermove="move"
      @pointerup="sliding = false"
      @pointercancel="sliding = false"
      @keydown="key"
    >
      <div
        class="tc-lane"
        :style="{ height: `${String(H)}px` }"
      >
        <svg
          :viewBox="`0 0 ${String(W)} ${String(H)}`"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <line
            v-for="tick in ticks"
            :key="tick"
            x1="0"
            :x2="W"
            :y1="y(tick)"
            :y2="y(tick)"
          />
          <polyline
            v-for="(line, index) in lines"
            :key="index"
            :class="`line-${String(index)}`"
            :points="line"
          />
        </svg>
        <span
          v-for="tick in ticks"
          :key="tick"
          class="tc-tick"
          :style="{ top: `${y(tick).toFixed(1)}px` }"
          aria-hidden="true"
        >{{ tick }}</span>
      </div>
      <i
        v-if="at !== null"
        class="tc-cursor"
        :style="{ left }"
      />
    </div>
    <div class="an-legend">
      <span
        v-for="(person, index) in people"
        :key="index"
      ><b :class="`line-${String(index)}`" />{{ person.name }}</span>
    </div>
  </div>
</template>

<style scoped>
.line-0 { --line-color: #74aee0; }
.line-1 { --line-color: var(--heart); }
.tc-lane polyline { stroke: var(--line-color); }
.tc-read .big dd { font-size: 2.1rem; line-height: .95; color: var(--line-color); }
.an-legend b { background: var(--line-color); }
</style>
