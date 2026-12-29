/**
 * Sheets of the Excel export: history, planning, weeks, records, progress, activities and intervals.
 * Same content and column order as the export of the previous app. Times are in the user's time zone.
 */
import * as Analysis from '../analysis'
import { targetOf } from '../duo'
import * as Progress from '../progress'
import { sourceName } from '../source'
import { sportFromProvider, SPORT_NAMES, sportOf } from '../sport'
import * as Stats from '../stats'
import type { Activity, HistoryRecord, ProfileRecord, Run } from '../types'
import * as Workout from '../workout'
import type { TrainingRecord } from '../workout'
import * as Zones from '../zones'
import { dayMs, type Sheet, wallClockMs } from './xlsx'

type Profile = Partial<ProfileRecord>

export const DEFAULT_TIME_ZONE = 'Europe/Amsterdam'

type Streams = NonNullable<Analysis.AnalyseInput['streams']>

export interface ExportInput {
  trainings: TrainingRecord[]
  history: HistoryRecord[]
  activities: Activity[]
  profile: ProfileRecord | null
  /** Per-second data by activity id (only for the activities that have it). */
  streams?: Map<string, { streams: Streams; laps?: Analysis.AnalyseInput['laps'] }>
  timeZone?: string
  /** 'YYYY-MM-DD'; for tests. */
  today?: string
}

const km = (meters: number | null | undefined): number | null => (meters ? Math.round(meters / 10) / 100 : null)

export function buildExportSheets(input: ExportInput): Sheet[] {
  const timeZone = input.timeZone ?? DEFAULT_TIME_ZONE
  const trainings = input.trainings.filter((t) => !t.deleted)
  const history = input.history.filter((h) => !h.deleted).sort((a, b) => b.startedAt - a.startedAt)
  const activities = input.activities.filter((a) => !a.deleted).sort((a, b) => b.startedAt - a.startedAt)
  const profile: Profile = input.profile ?? {}
  const day = input.today ?? Stats.dayOf(Date.now(), timeZone)
  const runs = Stats.combinedRuns(history, activities)

  const historySheet: Sheet = {
    name: 'Geschiedenis',
    columns: [
      { header: 'Datum en tijd', type: 'datetime', width: 17 },
      { header: 'Training', width: 34 },
      { header: 'Gelopen', type: 'duration', width: 10 },
      { header: 'Gepland', type: 'duration', width: 10 },
      { header: 'Afgerond', type: 'bool', width: 10 },
      { header: 'RPE (1-10)', type: 'integer', width: 11 },
      { header: 'Gevoel', width: 15 },
      { header: 'Pijn', width: 18 },
      { header: 'Pijnscore (1-10)', type: 'integer', width: 15 },
      { header: 'Notitie', width: 50 },
      { header: 'Afstand (km)', type: 'number', width: 12 },
      { header: 'Tempo (/km)', type: 'duration', width: 11 },
      { header: 'Gem. hartslag', type: 'integer', width: 13 },
      { header: 'Sport', width: 12 },
    ],
    rows: history.map((h) => {
      const pace = Stats.paceOf(h.distance, h.elapsed)
      return [
        wallClockMs(h.startedAt, timeZone),
        Stats.isCompanion(h) ? `${h.name} (tweede loper)` : h.name,
        h.elapsed,
        h.planned,
        h.completed,
        h.rpe ?? null,
        h.rpe ? Stats.RPE_LABELS[h.rpe] : null,
        h.painArea ? Stats.painLabel(h.painArea) : null,
        h.painLevel ?? null,
        h.note || null,
        km(h.distance),
        pace ? Math.round(pace) : null,
        h.avgHr ?? null,
        SPORT_NAMES[sportOf(h)],
      ]
    }),
  }

  const isDone = Stats.plannedDone(history, timeZone)
  const planned = trainings
    .flatMap((t) => (t.plannedDates ?? []).map((d) => ({ d, t })))
    .sort((a, b) => a.d.localeCompare(b.d) || a.t.name.localeCompare(b.t.name, 'nl'))
  const planSheet: Sheet = {
    name: 'Planning',
    columns: [
      { header: 'Datum', type: 'date', width: 12 },
      { header: 'Training', width: 34 },
      { header: 'Duur', type: 'duration', width: 10 },
      { header: 'Opbouw', width: 50 },
      { header: 'Status', width: 12 },
    ],
    rows: planned.map(({ d, t }) => [dayMs(d), t.name, Workout.totalDuration(t), Workout.outline(t), isDone(t, d) ? 'Gedaan' : d < day ? 'Niet gedaan' : 'Gepland']),
  }

  const weeks = Stats.weekSummaries({ history: runs, logged: history, trainings, weeks: 52, today: day, timeZone }).filter((w) => w.runs || w.planned)
  const weekSheet: Sheet = {
    name: 'Weken',
    columns: [
      { header: 'Week vanaf', type: 'date', width: 12 },
      { header: 'Weeknummer', type: 'integer', width: 12 },
      { header: 'Loopjes', type: 'integer', width: 9 },
      { header: 'Looptijd', type: 'duration', width: 10 },
      { header: 'Kilometers', type: 'number', width: 11 },
      { header: 'Gepland', type: 'integer', width: 9 },
      { header: 'Gepland en gedaan', type: 'integer', width: 17 },
      { header: 'Gem. RPE', type: 'number', width: 10 },
      { header: 'Keer pijn', type: 'integer', width: 10 },
    ],
    rows: weeks.map((w) => [dayMs(w.start), w.week, w.runs, w.seconds, w.km, w.planned, w.plannedDone, w.avgRpe, w.pain]),
  }

  const sheets = [historySheet, planSheet, weekSheet, ...progressSheets(runs, { trainings, profile, timeZone, today: day })]
  if (history.some((h) => h.sets?.length)) sheets.push(strengthSheet(history, timeZone))
  if (activities.length) sheets.push(activitySheet(activities, timeZone))
  const intervals = intervalSheet(runs, { streams: input.streams ?? new Map(), trainings, profile, timeZone })
  if (intervals) sheets.push(intervals)
  return sheets
}

function strengthSheet(history: HistoryRecord[], timeZone: string): Sheet {
  return {
    name: 'Kracht',
    columns: [
      { header: 'Datum en tijd', type: 'datetime', width: 17 },
      { header: 'Training', width: 34 },
      { header: 'Oefening', width: 26 },
      { header: 'Set', type: 'integer', width: 6 },
      { header: 'Herhalingen', type: 'integer', width: 12 },
      { header: 'Gewicht (kg)', type: 'number', width: 13 },
    ],
    rows: history.flatMap((h) => {
      const done = new Map<string, number>()
      return (h.sets ?? []).map((set) => {
        const number = (done.get(set.exercise) ?? 0) + 1
        done.set(set.exercise, number)
        return [wallClockMs(h.startedAt, timeZone), h.name, set.exercise, number, set.reps, set.kg]
      })
    }),
  }
}

function activitySheet(activities: Activity[], timeZone: string): Sheet {
  return {
    name: 'Activiteiten',
    columns: [
      { header: 'Datum en tijd', type: 'datetime', width: 17 },
      { header: 'Naam', width: 34 },
      { header: 'Afstand (km)', type: 'number', width: 12 },
      { header: 'Beweegtijd', type: 'duration', width: 11 },
      { header: 'Tempo (/km)', type: 'duration', width: 11 },
      { header: 'Hoogtemeters', type: 'integer', width: 12 },
      { header: 'Gem. hartslag', type: 'integer', width: 13 },
      { header: 'Max. hartslag', type: 'integer', width: 13 },
      { header: 'Sport', width: 12 },
      { header: 'Bron', width: 13 },
    ],
    rows: activities.map((a) => {
      const pace = Stats.paceOf(a.distance, a.movingTime)
      return [wallClockMs(a.startedAt, timeZone), a.name, km(a.distance), a.movingTime, pace ? Math.round(pace) : null, a.elevation, a.avgHr, a.maxHr, SPORT_NAMES[sportFromProvider(a.sport || 'Run')], sourceName(a)]
    }),
  }
}

/** Plan steps of a run, in the same order as the analysis screen. */
function stepsFor(run: Run, trainings: TrainingRecord[], timeZone: string): { steps: Analysis.AnalyseInput['steps']; stepLog?: Analysis.AnalyseInput['stepLog'] } | null {
  if (run.stepLog?.steps.length) return { steps: run.stepLog.steps, stepLog: run.stepLog }
  const id = run.trainingId
  if (id) {
    const t = id.startsWith('preset-') ? Workout.findPreset(id.slice(7)) : trainings.find((x) => x.id === id)
    if (t?.items) return { steps: Workout.flatten(t) }
  }
  const day = Stats.dayOf(run.startedAt, timeZone)
  const planned = trainings.find((t) => (t.plannedDates ?? []).includes(day))
  return planned ? { steps: Workout.flatten(planned) } : null
}

const VERDICT: Record<string, string> = { ok: 'binnen doel', slow: 'te traag', fast: 'te snel' }
const SOURCE: Record<string, string> = { laps: 'rondes', app: 'app', plan: 'plan (geschat)' }

/** Sheet Intervallen: per step of every run with per-second data, the plan next to what was run. */
function intervalSheet(runs: Run[], { streams, trainings, profile, timeZone }: { streams: NonNullable<ExportInput['streams']>; trainings: TrainingRecord[]; profile: Profile; timeZone: string }): Sheet | null {
  const vdot = profile.raceDistance && profile.raceTime ? Zones.vdotFromRace(profile.raceDistance, profile.raceTime) : null
  const targetFor = (step: { label?: string; target?: string }) => {
    const target = targetOf(step)
    return target && vdot ? Zones.targetPace(vdot, target) : null
  }
  const rows: Sheet['rows'] = []
  const sorted = runs.filter((r) => r.activity && streams.has(r.activity.id)).sort((a, b) => b.startedAt - a.startedAt)
  for (const run of sorted) {
    const plan = stepsFor(run, trainings, timeZone)
    const data = run.activity ? streams.get(run.activity.id) : undefined
    if (!plan || !data || !run.activity) continue
    const result = Analysis.analyse({ steps: plan.steps, streams: data.streams, laps: data.laps ?? null, stepLog: plan.stepLog ?? null, activityStart: run.activity.startedAt, targetFor })
    result.segments.forEach((seg, i) => {
      rows.push([
        wallClockMs(run.startedAt, timeZone),
        run.name,
        i + 1,
        seg.step.label || (Workout.KINDS as Record<string, { label: string } | undefined>)[seg.step.kind]?.label || seg.step.kind,
        seg.step.rep ? `${seg.step.rep}/${seg.step.reps}` : null,
        seg.step.duration,
        seg.step.distance || null,
        seg.target ? Math.round(seg.target.fast) : null,
        seg.target ? Math.round(seg.target.slow) : null,
        seg.duration,
        seg.distance,
        seg.pace,
        seg.avgHr,
        seg.maxHr,
        seg.verdict ? (VERDICT[seg.verdict] ?? null) : null,
        result.source ? (SOURCE[result.source] ?? null) : null,
      ])
    })
  }
  if (!rows.length) return null
  return {
    name: 'Intervallen',
    columns: [
      { header: 'Datum en tijd', type: 'datetime', width: 17 },
      { header: 'Loopje', width: 30 },
      { header: 'Stap', type: 'integer', width: 6 },
      { header: 'Soort', width: 18 },
      { header: 'Herhaling', width: 10 },
      { header: 'Gepland', type: 'duration', width: 10 },
      { header: 'Geplande afstand (m)', type: 'integer', width: 19 },
      { header: 'Doel snel (/km)', type: 'duration', width: 14 },
      { header: 'Doel rustig (/km)', type: 'duration', width: 15 },
      { header: 'Gelopen', type: 'duration', width: 10 },
      { header: 'Afstand (m)', type: 'integer', width: 11 },
      { header: 'Tempo (/km)', type: 'duration', width: 11 },
      { header: 'Gem. hartslag', type: 'integer', width: 13 },
      { header: 'Max. hartslag', type: 'integer', width: 13 },
      { header: 'Oordeel', width: 12 },
      { header: 'Stapgrenzen uit', width: 15 },
    ],
    rows,
  }
}

/** Records and the monthly trend (pace at equal heart rate, best VDOT). Only when there are runs with a distance. */
function progressSheets(runs: Run[], { trainings, profile, timeZone, today }: { trainings: TrainingRecord[]; profile: Profile; timeZone: string; today: string }): Sheet[] {
  const now = Date.parse(`${today}T12:00:00Z`)
  const sum = Progress.summary(runs, { profile, timeZone, now, months: 12, isSteady: Progress.steadyFilter(trainings, Workout.findPreset) })
  if (!sum.counted) return []
  const vdotByMonth = new Map(sum.vdotTrend.map((v) => [v.month, v]))
  return [
    {
      name: 'Records',
      columns: [
        { header: 'Afstand', width: 16 },
        { header: 'Tijd', type: 'duration', width: 10 },
        { header: 'Tempo (/km)', type: 'duration', width: 11 },
        { header: 'Datum', type: 'datetime', width: 17 },
        { header: 'Loopje', width: 34 },
        { header: 'Gelopen afstand (km)', type: 'number', width: 19 },
        { header: 'Precies deze afstand', type: 'bool', width: 19 },
      ],
      rows: sum.records.map((r) => [r.label, r.time, r.pace, wallClockMs(r.run.startedAt, timeZone), r.run.name, km(r.run.meters), r.exact]),
    },
    {
      name: 'Progressie',
      columns: [
        { header: 'Maand', type: 'date', width: 12 },
        { header: `Tempo bij ${sum.trend.refHr} bpm (/km)`, type: 'duration', width: 22 },
        { header: 'Loopjes met hartslag', type: 'integer', width: 19 },
        { header: 'Beste VDOT', type: 'number', width: 11 },
        { header: 'Voorspelde 5 km', type: 'duration', width: 15 },
      ],
      rows: sum.trend.series.map((s) => [dayMs(`${s.month}-01`), s.pace, s.runs, vdotByMonth.get(s.month)?.vdot ?? null, vdotByMonth.get(s.month)?.time5k ?? null]),
    },
  ]
}
