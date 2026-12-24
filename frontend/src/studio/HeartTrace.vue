<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef } from 'vue'

import { fitCanvas, runLoop } from './scene'

/** A heartbeat trace that runs at your own resting heart rate. A drawing, not a recording. */
const props = defineProps<{ rate: number }>()
const canvas = useTemplateRef('canvas')
let beats = 0
let stop: (() => void) | undefined

const bump = (f: number, middle: number, width: number, height: number): number => height * Math.exp(-(((f - middle) / width) ** 2))
function wave(k: number): number {
  const f = k - Math.floor(k)
  return bump(f, 0.1, 0.025, 0.12) - bump(f, 0.165, 0.008, 0.16) + bump(f, 0.18, 0.009, 1) - bump(f, 0.197, 0.009, 0.3) + bump(f, 0.36, 0.04, 0.2)
}
function draw(dt: number, quality: number, still: boolean): void {
  const view = canvas.value
  const c = view ? fitCanvas(view, quality) : null
  if (!view || !c) return
  const width = view.clientWidth
  const height = view.clientHeight
  if (!still) beats += (dt * props.rate) / 60
  const steps = 200
  const point = (i: number): [number, number] => [(i / steps) * (width - 8), height * 0.74 - wave(beats + 0.18 - (1 - i / steps) * 2.6) * height * 0.62]
  c.clearRect(0, 0, width, height)
  c.lineWidth = 3
  c.lineCap = 'round'
  for (let i = 0; i < steps; i++) {
    c.strokeStyle = `rgba(255,111,97,${(i / steps) ** 1.4})`
    c.beginPath()
    c.moveTo(...point(i))
    c.lineTo(...point(i + 1))
    c.stroke()
  }
  const [x, y] = point(steps)
  c.fillStyle = '#ff6f61'
  c.beginPath()
  c.arc(x, y, 4.5, 0, Math.PI * 2)
  c.fill()
}
onMounted(() => {
  stop = runLoop(draw, 40)
})
onBeforeUnmount(() => stop?.())
</script>

<template>
  <canvas
    ref="canvas"
    class="heart-trace"
    aria-hidden="true"
  />
</template>
