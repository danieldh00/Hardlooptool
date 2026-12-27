<script setup lang="ts">
import { computed } from 'vue'

import HintText from '@/components/ui/HintText.vue'
import { MODERATE, stimulusAdvice, stimulusTitle, VIGOROUS, type Stimulus } from '@/domain/stimulus'

/** Whether both got a good training stimulus: the answer first, then the minutes per person it is based on. */
const props = defineProps<{ people: { name: string; heartMax: number | null; stimulus: Stimulus | null; missing: string }[]; duo: boolean }>()

const judged = computed(() => props.people.flatMap(({ name, stimulus }) => (stimulus ? [{ name, level: stimulus.level }] : [])))
const minutes = (seconds: number): string => `${String(Math.round(seconds / 60))} min`
const rows = computed(() =>
  props.people.map((person) => {
    const { stimulus, heartMax } = person
    if (!stimulus || !heartMax) return { ...person, parts: [], advice: null }
    const total = stimulus.easy + stimulus.moderate + stimulus.vigorous
    const [from, hard] = [Math.round(heartMax * MODERATE), Math.round(heartMax * VIGOROUS)]
    return {
      ...person,
      advice: stimulusAdvice(stimulus.level, props.duo),
      parts: [
        { label: 'Licht', range: `onder ${String(from)} bpm`, seconds: stimulus.easy, width: (stimulus.easy / total) * 100 },
        { label: 'Matig', range: `${String(from)} tot ${String(hard)}`, seconds: stimulus.moderate, width: (stimulus.moderate / total) * 100 },
        { label: 'Intensief', range: `vanaf ${String(hard)} bpm`, seconds: stimulus.vigorous, width: (stimulus.vigorous / total) * 100 },
      ],
    }
  }),
)
</script>

<template>
  <section class="stimulus">
    <h2>{{ judged.length ? stimulusTitle(judged) : 'Prikkel nog niet te bepalen' }}</h2>
    <div
      v-for="(row, index) in rows"
      :key="index"
      :class="`line-${String(index)}`"
    >
      <h3>{{ row.name }}</h3>
      <p v-if="!row.stimulus">
        {{ row.missing }}
      </p>
      <template v-else>
        <div
          class="stimulus-bar"
          aria-hidden="true"
        >
          <i
            v-for="part in row.parts"
            :key="part.label"
            :style="{ width: `${part.width.toFixed(1)}%` }"
          />
        </div>
        <dl>
          <div
            v-for="part in row.parts"
            :key="part.label"
          >
            <dt>{{ part.label }}</dt>
            <dd>{{ minutes(part.seconds) }}<small>{{ part.range }}</small></dd>
          </div>
        </dl>
        <p v-if="row.advice">
          {{ row.advice }}
        </p>
      </template>
    </div>
    <HintText v-if="judged.length">
      Goed is minstens 30 minuten matig of 20 minuten intensief, of een mix, gemeten aan ieders eigen maximale hartslag. Is dat maximum geschat, dan kan het zo'n tien slagen schelen.
    </HintText>
  </section>
</template>

<style scoped>
section { margin-top: 38px; }
.stimulus > div { padding: 14px 0; border-bottom: 1px solid var(--line); }
.line-0 { --line-color: #74aee0; }
.line-1 { --line-color: var(--heart); }
p { margin: 8px 0 0; }
.stimulus-bar { display: flex; gap: 2px; height: 14px; margin: 10px 0; }
.stimulus-bar i { background: var(--line-color); }
.stimulus-bar i:nth-child(1) { opacity: .28; }
.stimulus-bar i:nth-child(2) { opacity: .6; }
dl { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 0; }
dt { color: var(--muted); font-size: .88rem; }
dd { margin: 0; font-stretch: var(--narrow); font-weight: 640; font-size: 1.35rem; line-height: 1.15; font-variant-numeric: tabular-nums; }
small { display: block; margin-top: 2px; color: var(--muted); font-family: var(--font-body); font-stretch: 100%; font-weight: 400; font-size: .85rem; }
</style>
