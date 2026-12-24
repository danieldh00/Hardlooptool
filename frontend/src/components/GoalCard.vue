<script setup lang="ts">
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
    class="goal"
    to="/coach"
  >
    <strong>{{ goal.days === 0 ? 'Nu' : goal.days }}</strong>
    <span><b>{{ goal.days === 0 ? 'Vandaag is het zover' : `${goal.days === 1 ? 'dag' : 'dagen'} tot ${goal.p.goalName || goal.distance || 'je doel'}` }}</b>
      <small>{{ formatDay(goal.date) }}<template v-if="goal.prediction">, voorspelling {{ Workout.formatDuration(goal.prediction) }}{{ goal.p.goalTime ? `, doel ${Workout.formatDuration(goal.p.goalTime)}` : '' }}</template></small></span>
    <p v-if="goal.days <= 14 && goal.days > 0">Laatste twee weken: minder kilometers, wel korte stukjes op tempo. Je wordt nu niet fitter, wel uitgeruster.</p>
  </RouterLink>
</template>
