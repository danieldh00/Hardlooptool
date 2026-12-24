<script setup lang="ts">
import { computed } from 'vue'

import type { StepKind } from '@/domain/workout'

import { effortOf } from './scene'

/** A training as bars: width = time, height = effort. `progress` (0..1 per step) fills them during the training. */
const props = defineProps<{ steps: { kind: StepKind | 'ready'; duration: number }[]; progress?: number[] }>()
/** The hardest part of the training stands out. */
const peak = computed(() => Math.max(0.3, ...props.steps.map((step) => effortOf(step.kind))))
</script>

<template>
  <div
    class="effort-bars"
    aria-hidden="true"
  >
    <i
      v-for="(step, index) in steps"
      :key="index"
      :class="{ hot: effortOf(step.kind) >= peak && !progress }"
      :style="{ flexGrow: step.duration, height: `${28 + effortOf(step.kind) * 72}%`, '--p': progress?.[index] ?? 0, animationDelay: `${Math.min(index, 20) * 40}ms` }"
    />
  </div>
</template>
