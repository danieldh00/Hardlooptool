<script setup lang="ts">
import AppIcon from '@/components/ui/AppIcon.vue'
import { computed } from 'vue'
import { RouterLink } from 'vue-router'

import { currentVdot, daysUntil, formatDay, profile } from '@/domain/app-data'
import * as Workout from '@/domain/workout'
import * as Zones from '@/domain/zones'

/** Card with the goal (race) of the profile: days to go and the predicted time. */
const goal = computed(() => {
  const p = profile()
  if (!p.goalDate || daysUntil(p.goalDate) < 0) return null
  const vdot = currentVdot()
  const days = daysUntil(p.goalDate)
  const distance = p.goalDistance ? Workout.formatDistance(p.goalDistance) : ''
  const prediction = vdot && p.goalDistance ? Zones.predictTime(vdot, p.goalDistance) : null
  return { p, days, distance, prediction, date: p.goalDate }
})
</script>

<template>
  <RouterLink
    v-if="goal"
    class="card goal"
    to="/coach"
  >
    <strong><AppIcon name="flag" /> {{ goal.p.goalName || `Doel: ${goal.distance}` }}</strong>
    <span>{{ goal.days === 0 ? 'Vandaag!' : `Nog ${goal.days} dag${goal.days === 1 ? '' : 'en'}` }} · {{ formatDay(goal.date) }}{{ goal.distance && goal.p.goalName ? ` · ${goal.distance}` : '' }}</span>
    <span
      v-if="goal.prediction"
      class="muted small"
    >Voorspelling: {{ Workout.formatDuration(goal.prediction) }}{{ goal.p.goalTime ? ` · doel ${Workout.formatDuration(goal.p.goalTime)}` : '' }}</span>
    <p
      v-if="goal.days <= 14 && goal.days > 0"
      class="muted small"
    >Laatste twee weken: minder kilometers, wel korte stukjes op tempo. Je wordt nu niet fitter, wel uitgeruster.</p>
  </RouterLink>
</template>
