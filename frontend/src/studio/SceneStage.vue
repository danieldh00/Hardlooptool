<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'

import { athleteSex, athleteStature } from '@/composables/useAthlete'
import type { SportKind } from '@/domain/sport'

import { advance, blend, burst, drawBack, drawFront, keepTrail, lerp, one, palette, spawn, SPORTS, type Layout } from './engine.js'
import { loadFigure } from './figure'
import { fitCanvas, newScene, reducedMotion, runLoop, sceneIndex, sceneVars } from './scene'
import { applyStature } from './stature'

/** A living landscape with the athlete of this account. The title rises from behind the hills; the slot lies on top. */
const props = withDefaults(
  defineProps<{
    sport: SportKind
    title: string
    /** Effort 0..1: pace, lean and dust follow it. */
    effort?: number
    /** Walk through a running scene (recovery steps). */
    walking?: boolean
    paused?: boolean
    cheering?: boolean
    /** Progress 0..1 of the training: the sun climbs with it. */
    progress?: number
    live?: boolean
    maxFps?: number
  }>(),
  { effort: 0.35, progress: 0, maxFps: 60 },
)

const root = useTemplateRef('root')
const back = useTemplateRef('back')
const front = useTemplateRef('front')
const heading = useTemplateRef<HTMLElement>('heading')
const scene = newScene(props.sport, athleteSex.value)
const vars = computed(() => sceneVars(props.sport))
const letters = computed(() => Array.from(props.title))
const clock = computed(() => /^\d+:/.test(props.title))
const titleStyle = ref<Record<string, string>>({})
let zoom = 1
let stop: (() => void) | undefined
let observer: ResizeObserver | undefined

/** A strip above other content; on a phone with a notch it is a bit taller, never most of the screen. */
const isStrip = (height: number): boolean => height < 480 || height < window.innerHeight * 0.6

function layout(width: number, height: number): Layout {
  const phone = width <= 860
  const size = scene.w.reduce((sum, weight, index) => sum + weight * (SPORTS[index]?.zoom ?? 1), 0)
  // A strip above other content: the athlete stands low and fills most of the height.
  const strip = isStrip(height)
  const ground = strip ? 0.88 : phone ? (props.live ? 0.63 : height < 640 ? 0.52 : 0.535) : 0.66
  return { gy: height * ground, u: Math.min(height * (strip ? 0.4 : phone ? 0.2 : 0.245), width * 0.4) * size * zoom, cx: width * 0.5 }
}

/** Makes the title as wide as the scene allows and lets it sit right behind the head of the athlete. */
function fitTitle(): void {
  const el = heading.value
  const box = root.value
  if (!el || !box) return
  const { clientWidth: width, clientHeight: height } = box
  const phone = width <= 860
  el.style.fontSize = '100px'
  const natural = Math.max(1, [...el.children].reduce((sum, child) => sum + (child as HTMLElement).offsetWidth, 0))
  const size = Math.min(((width * 0.92) / natural) * 100, height * (isStrip(height) ? 0.42 : phone ? 0.24 : 0.34))
  el.style.fontSize = `${size}px`
  const at = layout(width, height)
  const behindHead = at.gy - 1.83 * at.u - size * (clock.value || props.title.length > 8 ? 0.72 : 0.62)
  titleStyle.value = { top: `max(calc(var(--scene-top) + ${String(props.live ? (phone ? 112 : 106) : phone ? 26 : 48)}px), ${String(behindHead)}px)` }
}

function riseTitle(): void {
  const el = heading.value
  if (!el || reducedMotion() || clock.value || typeof el.animate !== 'function') return
  ;[...el.children].forEach((letter, index) => {
    letter.animate([{ transform: `translateY(${(root.value?.clientHeight ?? 0) * 0.5}px) rotate(${index % 2 ? 9 : -9}deg)` }, { transform: 'none' }], {
      duration: 900,
      delay: index * 38,
      easing: 'cubic-bezier(.16,1.25,.3,1)',
      fill: 'backwards',
    })
  })
}

function draw(dt: number, quality: number, still: boolean): void {
  if (!back.value || !front.value || !root.value) return
  const ease = (rate: number): number => (still ? 1 : 1 - Math.exp(-dt * rate))
  const target = sceneIndex(props.sport)
  const weights = scene.w.map((weight, index) => {
    const next = lerp(weight, index === target ? 1 : 0, ease(4.2))
    return next < 0.002 ? 0 : next
  })
  const sum = weights.reduce((a, b) => a + b, 0)
  scene.w = weights.map((weight) => weight / sum)
  scene.pal = palette(scene.w)
  scene.sex = athleteSex.value
  applyStature(scene, athleteStature.value)
  scene.I = lerp(scene.I, props.paused ? 0 : props.effort, ease(2.4))
  scene.cheer = lerp(scene.cheer, props.cheering ? 1 : 0, ease(6))
  scene.lift = lerp(scene.lift, props.progress * 0.5, ease(1))
  zoom = lerp(zoom, props.live && root.value.clientWidth > 860 ? 1.04 + scene.I * 0.05 : 1, ease(2))
  const movement = props.walking ? one(3) : scene.w
  scene.gait = movement.map((weight, index) => lerp(scene.gait?.[index] ?? scene.w[index] ?? 0, weight, ease(4.2)))
  if (!still) advance(scene, props.paused ? dt * 0.12 : dt)
  scene.all = [...scene.gait.map((weight) => weight * (1 - scene.cheer)), scene.cheer]
  scene.pose = blend(scene.all, scene.phase, scene.I)
  const { clientWidth: width, clientHeight: height } = root.value
  const at = layout(width, height)
  const behind = fitCanvas(back.value, quality)
  const before = fitCanvas(front.value, quality)
  if (!behind || !before) return
  drawBack(behind, width, height, scene, at)
  before.clearRect(0, 0, width, height)
  drawFront(before, width, height, scene, at)
  if (!still) {
    keepTrail(scene, at)
    spawn(scene, at, dt, width)
  }
}

watch(
  () => props.sport,
  () => {
    scene.trails = { wr: [], an: [] }
  },
)
watch(
  () => props.cheering,
  (cheering) => {
    if (cheering && !reducedMotion()) burst(scene)
  },
  { immediate: true },
)
// Digits of the clock tick in place; anything else gets the full entrance.
watch(
  () => [props.title.replace(/\d/g, '0'), props.live] as const,
  () => {
    void nextTick(() => {
      fitTitle()
      riseTitle()
    })
  },
)

onMounted(() => {
  void loadFigure()
  fitTitle()
  riseTitle()
  if (root.value && typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(fitTitle)
    observer.observe(root.value)
  }
  if ('fonts' in document) void document.fonts.ready.then(fitTitle)
  stop = runLoop(draw, props.maxFps)
})

onBeforeUnmount(() => {
  stop?.()
  observer?.disconnect()
})
</script>

<template>
  <div
    ref="root"
    class="scene"
    :style="vars"
    data-layout-ignore
  >
    <canvas
      ref="back"
      aria-hidden="true"
    />
    <component
      :is="live ? 'div' : 'h1'"
      ref="heading"
      :class="['scene-title', { clock }]"
      :style="titleStyle"
      :aria-label="live ? undefined : title"
      :role="live ? 'timer' : undefined"
    >
      <span
        v-for="(letter, index) in letters"
        :key="index"
        :aria-hidden="live ? undefined : 'true'"
      >{{ letter }}</span>
    </component>
    <canvas
      ref="front"
      aria-hidden="true"
    />
    <slot />
  </div>
</template>
