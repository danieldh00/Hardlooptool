<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'

import type { Athlete } from '@/api/auth'
import { chooseAthlete } from '@/composables/useAthlete'
import { useSubmit } from '@/composables/useSubmit'
import { advance, blend, drawBack, drawFront } from '@/studio/engine.js'
import { loadFigure } from '@/studio/figure'
import { fitCanvas, newScene, runLoop } from '@/studio/scene'

/** Asked once per account: which athlete joins you. Fills the screen until there is an answer. */
const emit = defineEmits<{ done: [] }>()
const people: { id: Athlete; label: string; scene: ReturnType<typeof newScene> }[] = [
  { id: 'male', label: 'Man', scene: newScene('run', 'm') },
  { id: 'female', label: 'Vrouw', scene: newScene('run', 'f', 0.6) },
]
const root = useTemplateRef<HTMLElement>('root')
const picked = ref<Athlete | null>(null)
const { busy, error, run } = useSubmit()
let stop: (() => void) | undefined

function draw(dt: number, quality: number, still: boolean): void {
  root.value?.querySelectorAll('canvas').forEach((canvas, index) => {
    const scene = people[index]?.scene
    const c = fitCanvas(canvas, quality)
    if (!scene || !c) return
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    const at = { gy: h * 0.76, u: Math.min(h * 0.31, w * 0.4), cx: w * (index === 0 ? 0.7 : w > h ? 0.6 : 0.32) }
    if (!still) advance(scene, dt)
    scene.all = [...scene.w, 0]
    scene.pose = blend(scene.all, scene.phase, scene.I)
    drawBack(c, w, h, scene, at)
    drawFront(c, w, h, scene, at)
  })
}

async function choose(athlete: Athlete): Promise<void> {
  picked.value = athlete
  await run(async () => {
    await chooseAthlete(athlete)
    emit('done')
  })
}

onMounted(() => {
  void loadFigure()
  stop = runLoop(draw, 40)
})
onBeforeUnmount(() => stop?.())
</script>

<template>
  <section
    ref="root"
    class="athlete-choice"
    aria-labelledby="athlete-choice-title"
    data-layout-ignore
  >
    <button
      v-for="person in people"
      :key="person.id"
      type="button"
      :disabled="busy"
      :aria-pressed="picked === person.id"
      @click="choose(person.id)"
    >
      <canvas aria-hidden="true" /><b>{{ person.label }}</b>
    </button>
    <header>
      <h2 id="athlete-choice-title">
        Wie gaat er sporten?
      </h2>
      <p>{{ error || 'Eén keer kiezen, daarna weet de app het.' }}</p>
    </header>
  </section>
</template>
