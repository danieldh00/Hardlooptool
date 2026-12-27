<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'

import AppButton from '@/components/ui/AppButton.vue'
import { formatDuration } from '@/domain/workout'
import { loadFigure } from '@/studio/figure'
import { createPair } from '@/studio/pair'
import { fitCanvas, runLoop } from '@/studio/scene'

/** Both runners at one moment of the training, each with their own pace and heart rate; Afspelen runs through the whole training. */
export interface Moment {
  name: string
  sex: 'm' | 'f'
  speed: number | null
  pace: string
  hr: number | null
  /** Share of the own maximum heart rate, null when that is unknown. */
  share: number | null
  label: string
}
const props = defineProps<{ people: Moment[]; end: number }>()
/** Seconds on the shared clock. */
const at = defineModel<number>('at', { required: true })

/** The whole training passes in a minute and a half. */
const PLAY_SECONDS = 90
const playing = ref(false)
const canvas = useTemplateRef('canvas')
const time = computed(() => formatDuration(Math.round(at.value)))

function toggle(): void {
  if (!playing.value && at.value >= props.end) at.value = 0
  playing.value = !playing.value
}

const pair = createPair()
let stop: (() => void) | undefined
/** On the clock, not per frame: the training must also pass in the same time on a slow device. */
let shown = 0
function play(): void {
  const now = performance.now()
  // A page that was hidden continues where it was.
  const passed = Math.min(1, (now - shown) / 1000)
  shown = now
  if (!playing.value) return
  at.value = Math.min(props.end, at.value + (passed * Math.max(props.end, PLAY_SECONDS)) / PLAY_SECONDS)
  if (at.value >= props.end) playing.value = false
}
onMounted(() => {
  void loadFigure()
  stop = runLoop((dt, quality, still) => {
    play()
    const view = canvas.value
    if (!view) return
    const place = view.getBoundingClientRect()
    if (place.bottom < 0 || place.top > window.innerHeight) return
    const c = fitCanvas(view, quality)
    if (c) pair.draw(c, view.clientWidth, view.clientHeight, props.people, dt, still)
  })
})
onBeforeUnmount(() => stop?.())
</script>

<template>
  <div class="pair">
    <div
      class="pair-scene"
      data-layout-ignore
    >
      <canvas
        ref="canvas"
        aria-hidden="true"
      />
      <section
        v-for="(person, index) in people"
        :key="index"
        :class="`line-${String(index)}`"
        :aria-label="person.name"
      >
        <h2>{{ person.name }}</h2>
        <p class="pair-heart">
          <strong>{{ person.hr ?? '–' }}</strong><span v-if="person.hr">bpm</span>
        </p>
        <p v-if="person.share !== null">
          {{ Math.round(person.share * 100) }}% van maximum
        </p>
        <p>{{ person.pace }}</p>
        <p
          v-if="person.label"
          class="pair-step"
        >
          {{ person.label }}
        </p>
      </section>
    </div>
    <div class="pair-play">
      <AppButton
        variant="primary"
        @click="toggle"
      >
        {{ playing ? 'Pauze' : 'Afspelen' }}
      </AppButton>
      <span>{{ time }} <small>van {{ formatDuration(Math.round(end)) }}</small></span>
    </div>
  </div>
</template>

<style scoped>
.pair { margin: 14px 0 18px; }
.pair-scene { position: relative; display: grid; grid-template-rows: 1fr 1fr; gap: 2px; height: clamp(430px, 62vh, 560px); margin: 0 calc(-1 * var(--page-pad)); overflow: hidden; background: #0b1a2c; color: #fff; }
canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
section { position: relative; display: flex; flex-direction: column; justify-content: center; width: 54%; padding: 0 0 0 var(--page-pad); }
h2 { margin: 0; font-size: 1.35rem; }
p { margin: 0; font-size: .95rem; line-height: 1.35; font-variant-numeric: tabular-nums; }
.pair-heart { display: flex; align-items: baseline; gap: 6px; margin: 2px 0 4px; color: var(--line-color); }
.pair-heart strong { font-stretch: var(--narrow); font-weight: 680; font-size: 3.6rem; line-height: .95; }
.pair-step { margin-top: 6px; font-weight: 600; }
.line-0 { --line-color: #8fc4f2; }
.line-1 { --line-color: #ffa877; }
.pair-play { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-top: 14px; }
.pair-play span { font-stretch: var(--narrow); font-weight: 640; font-size: 1.5rem; font-variant-numeric: tabular-nums; }
.pair-play small { color: var(--muted); font-size: 1rem; font-weight: 500; }
@media (min-width: 900px) {
  .pair-scene { margin: 0; }
}
</style>
