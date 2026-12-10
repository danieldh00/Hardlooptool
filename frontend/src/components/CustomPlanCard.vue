<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'

import { CUSTOM_PROGRAM, formatDay, isoDay, plansList } from '@/domain/app-data'
import * as Workout from '@/domain/workout'

import FollowButton from './FollowButton.vue'

/** Card for the plan made by the Coach: progress and the next training. */
defineProps<{ followed: boolean }>()

const plan = computed(() => {
  const plans = plansList()
  return plans.find((candidate) => candidate.next) ?? plans[plans.length - 1]
})
</script>

<template>
  <section>
    <div class="section-head">
      <h2>{{ followed ? '⭐ Mijn schema' : 'Schema' }}: op maat</h2>
      <FollowButton
        :id="CUSTOM_PROGRAM"
        :followed="followed"
      />
    </div>
    <article class="card program">
      <template v-if="plan">
        <p class="notes">
          {{ plan.name }} · {{ plan.first ? formatDay(plan.first) : '' }} t/m {{ plan.last ? formatDay(plan.last) : '' }}
        </p>
        <div class="program-progress">
          <span :style="{ width: `${String(plan.count ? (plan.finished / plan.count) * 100 : 0)}%` }" />
        </div>
        <p class="muted small">
          {{ plan.finished }} van {{ plan.count }} trainingen gedaan
        </p>
        <div
          v-if="plan.next"
          class="program-next"
        >
          <div>
            <strong>Volgende: {{ plan.next.t.name }}</strong>
            <span class="muted small">{{ plan.next.d === isoDay() ? 'Vandaag' : formatDay(plan.next.d) }} · {{ Workout.outline(plan.next.t) }}</span>
          </div>
          <RouterLink
            class="btn primary"
            :to="`/run/${encodeURIComponent(plan.next.t.id)}`"
          >
            ▶ Start
          </RouterLink>
        </div>
        <p v-else>
          <strong>🎉 Schema afgerond!</strong>
        </p>
      </template>
      <p
        v-else
        class="muted"
      >
        Nog geen schema op maat. Maak er een bij de Coach.
      </p>
      <div class="actions">
        <RouterLink
          class="btn small"
          to="/coach"
        >
          Naar de Coach
        </RouterLink> <RouterLink
          class="btn small"
          to="/plan"
        >
          Planning
        </RouterLink>
      </div>
    </article>
  </section>
</template>
