import type { StripDay } from '@/components/ui/DayStrip.vue'
import { allWorkouts, isoDay, trainedDays } from '@/domain/app-data'
import { secondsOf } from '@/domain/sessions'
import { SPORT_COLORS, sportOf } from '@/domain/sport'
import * as Stats from '@/domain/stats'
import { Store, track } from '@/domain/storage'
import { totalDuration } from '@/domain/workout'

const LABELS = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo']

/** "45 min" or "1 u 05". */
export const minutesText = (minutes: number): string =>
  Math.round(minutes) < 60 ? `${String(Math.round(minutes))} min` : `${String(Math.floor(Math.round(minutes) / 60))} u ${String(Math.round(minutes) % 60).padStart(2, '0')}`

export interface WeekSummary {
  days: StripDay[]
  count: number
  minutes: number
  km: number
  /** Minutes of planned trainings from today on. */
  ahead: number
}

/** The current week: what was done per day in the colour of the sport, and what is still planned. */
export function thisWeek(): WeekSummary {
  track()
  const today = isoDay()
  const start = Stats.weekStart(today)
  const ticked = trainedDays()
  const workouts = allWorkouts()
  const week: WeekSummary = { days: [], count: 0, minutes: 0, km: 0, ahead: 0 }
  LABELS.forEach((label, index) => {
    const day = Stats.addDays(start, index)
    const done = workouts.filter((workout) => Stats.dayOf(workout.startedAt) === day)
    const planned = day < today || ticked.has(day) ? [] : Store.trainings.all().filter((training) => (training.plannedDates ?? []).includes(day))
    const bars = [
      ...done.map((workout) => ({ minutes: secondsOf(workout) / 60, color: SPORT_COLORS[sportOf(workout)] })),
      ...planned.map((training) => ({ minutes: totalDuration(training) / 60, color: SPORT_COLORS[sportOf(training)], planned: true })),
    ]
    week.count += done.length
    week.minutes += done.reduce((sum, workout) => sum + secondsOf(workout) / 60, 0)
    week.km += done.reduce((sum, workout) => sum + (workout.distance ?? 0) / 1000, 0)
    week.ahead += planned.reduce((sum, training) => sum + totalDuration(training) / 60, 0)
    week.days.push({ day, label, text: String(Number(day.slice(8))), state: done.length > 0 ? 'done' : planned.length > 0 ? 'planned' : undefined, today: day === today, bars })
  })
  return week
}
