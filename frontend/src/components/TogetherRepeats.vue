<script setup lang="ts">
import type { Repeat } from '@/domain/together'
import { formatDuration } from '@/domain/workout'

/** Every fast part of a duo training: how high both hearts went and how far they came down again. */
defineProps<{ names: string[]; repeats: Repeat[] }>()
/** Jumps to that moment in the picture and the chart. */
const emit = defineEmits<{ pick: [at: number] }>()
</script>

<template>
  <section>
    <h2>Per vlot stuk</h2>
    <p class="muted">
      De hoogste hartslag en hoeveel slagen hij daarna zakte.
    </p>
    <table class="repeats">
      <thead>
        <tr>
          <th scope="col">
            Start
          </th>
          <th
            v-for="name in names"
            :key="name"
            scope="col"
          >
            {{ name }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="(repeat, index) in repeats"
          :key="index"
        >
          <th scope="row">
            <button
              type="button"
              :aria-label="`Toon vlot stuk ${String(index + 1)} in beeld`"
              @click="emit('pick', repeat.start)"
            >
              {{ formatDuration(Math.round(repeat.start)) }}
            </button>
          </th>
          <td
            v-for="(person, who) in repeat.people"
            :key="who"
          >
            {{ person.peak ?? '–' }}<small v-if="person.drop !== null">zakte {{ person.drop }}</small>
          </td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<style scoped>
section { margin-top: 38px; }
p { margin: 0; }
.repeats { width: 100%; margin: 8px 0 14px; border-collapse: collapse; }
th, td { padding: 9px 0 9px 10px; border-bottom: 1px solid var(--line); text-align: right; }
th:first-child { padding-left: 0; text-align: left; }
td { font-stretch: var(--narrow); font-weight: 640; font-size: 1.2rem; font-variant-numeric: tabular-nums; white-space: nowrap; }
small { display: inline-block; min-width: 66px; color: var(--muted); font-stretch: 100%; font-weight: 400; font-size: .85rem; }
button { min-height: 32px; padding: 0 8px 0 0; border: 0; background: none; color: var(--accent); font: inherit; font-weight: 600; font-variant-numeric: tabular-nums; cursor: pointer; }
</style>
