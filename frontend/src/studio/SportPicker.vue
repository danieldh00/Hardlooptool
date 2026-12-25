<script setup lang="ts">
import { onMounted, useTemplateRef, watch } from 'vue'

import type { SportKind } from '@/domain/sport'

import { SPORTS } from './engine.js'
import { reducedMotion } from './scene'

/** The sports as one line of words; the landscape behind it changes along. */
const model = defineModel<SportKind>({ required: true })
const list = useTemplateRef<HTMLElement>('list')
const items = SPORTS.map((sport) => ({ id: sport.id as SportKind, name: sport.name }))

function reveal(sport: SportKind, smooth: boolean): void {
  const box = list.value
  const button = box?.children[items.findIndex((item) => item.id === sport)] as HTMLElement | undefined
  if (box && button && box.scrollWidth > box.clientWidth && typeof box.scrollTo === 'function') {
    box.scrollTo({ left: button.offsetLeft - (Number.parseFloat(getComputedStyle(box).paddingLeft) || 0), behavior: smooth && !reducedMotion() ? 'smooth' : 'auto' })
  }
}
watch(model, (sport) => {
  reveal(sport, true)
})
onMounted(() => {
  reveal(model.value, false)
})
</script>

<template>
  <div
    ref="list"
    class="sport-pick"
    role="group"
    aria-label="Kies een sport"
    data-layout-scroll-x
  >
    <button
      v-for="item in items"
      :key="item.id"
      type="button"
      :aria-pressed="model === item.id"
      @click="model = item.id"
    >
      {{ item.name }}
    </button>
  </div>
</template>
