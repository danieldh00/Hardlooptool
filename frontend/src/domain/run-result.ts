import type { Analysis, AnalysedSegment, PaceTarget, Streams, Verdict } from './analysis'
import { splits } from './effort'
import { records, type RunInput } from './progress'
import { formatDuration } from './workout'
import { formatPace } from './zones'

/** How a finished run went, in a few words and one row of bars: for the start screen, right after the training. */

export interface ResultBar {
  /** Time of a repetition over a distance, otherwise the pace. */
  text: string
  /** Speed as a share of the fastest bar. */
  share: number
  verdict: Verdict | null
}

export interface RunResult {
  title: string
  /** The numbers behind the title. */
  line: string
  bars: ResultBar[]
  barsLabel: string
  notes: string[]
}

/** Below this share of the planned time the training was cut short. */
const COMPLETE = 0.85
/** More bars than this are too thin to read. */
const MAX_BARS = 24
const EFFORTS = new Set(['run', 'fast'])

const mean = (values: number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length

/** The repetitions the training is about: the largest group of the same kind and length. */
function mainReps(segments: AnalysedSegment[]): AnalysedSegment[] {
  const groups = new Map<string, AnalysedSegment[]>()
  for (const segment of segments) {
    if (!EFFORTS.has(segment.step.kind) || !segment.step.rep || !segment.pace) continue
    const key = `${segment.step.kind}|${String(segment.step.distance ?? segment.step.duration)}`
    groups.set(key, [...(groups.get(key) ?? []), segment])
  }
  const best = [...groups.values()].sort((a, b) => b.length - a.length)[0] ?? []
  return best.length >= 2 ? best : []
}

/** Pace as the runner knows it: the time over the distance of the repetition, or per kilometre. */
const spoken = (pace: number, meters?: number): string => (meters ? formatDuration(Math.round((pace * meters) / 1000)) : `${formatPace(pace)} /km`)

function targetText(target: PaceTarget | null, meters?: number): string {
  if (!target) return ''
  const [fast, slow] = [spoken(target.fast, meters), spoken(target.slow, meters)]
  return fast === slow ? `, doel ${fast}` : `, doel ${fast} tot ${slow}`
}

const toBars = (items: { pace: number; text: string; verdict: Verdict | null }[]): ResultBar[] => {
  const fastest = Math.min(...items.map((item) => item.pace))
  return items.map(({ pace, text, verdict }) => ({ text, verdict, share: fastest / pace }))
}

interface Input {
  analysis: Analysis | null
  streams: Streams | null
  /** Seconds. */
  elapsed: number
  planned: number
}

export function runResult({ analysis, streams, elapsed, planned }: Input): RunResult {
  const reps = mainReps(analysis?.segments ?? [])
  const insights = analysis?.insights ?? []
  const has = (code: string): boolean => insights.some((insight) => insight.code === code)
  const first = reps[0]?.step
  const total = first?.reps ?? reps.length
  const short = reps.length > 0 ? reps.length < total : planned > 0 && elapsed < planned * COMPLETE
  const count = (verdict: Verdict): number => reps.filter((rep) => rep.verdict === verdict).length

  let title = 'Training gedaan'
  if (short) title = 'Eerder gestopt dan gepland'
  else if (has('fade')) title = 'Zwaar op het eind'
  else if (reps.length > 0 && count('slow') > reps.length / 2) title = 'Trager dan de bedoeling'
  else if (reps.length > 0 && count('fast') > reps.length / 2) title = has('even') ? 'Snel en heel gelijkmatig' : 'Sneller dan de bedoeling'
  else if (has('negative')) title = 'Sterk geëindigd'
  else if (has('even')) title = 'Heel gelijkmatig gelopen'
  else if (reps.length > 0 && count('ok') > reps.length / 2) title = 'Mooi op tempo'
  else if (analysis?.decoupling !== null && analysis?.decoupling !== undefined) title = analysis.decoupling > 0.05 ? 'Hartslag liep op' : 'Rustig en stabiel gelopen'

  // The averages of the repetitions say more than the average of the whole run with its recovery.
  let line = ''
  if (first) {
    const pace = mean(reps.map((rep) => rep.pace ?? 0))
    line = `${short ? `${String(reps.length)} van ${String(total)}, g` : 'G'}emiddeld ${spoken(pace, first.distance)}${first.distance ? ` per ${String(first.distance)} m` : ''}${targetText(reps[0]?.target ?? null, first.distance)}`
  } else if (planned > 0) {
    line = `${formatDuration(Math.round(elapsed))} van ${formatDuration(planned)} gepland`
  }

  const kilometres = reps.length > 0 || !streams ? [] : splits(streams).filter((split) => split.meters > 900)
  const bars = reps.length > 0
    ? toBars(reps.map((rep) => ({ pace: rep.pace ?? 0, text: first?.distance ? spoken(rep.pace ?? 0, first.distance) : formatPace(rep.pace ?? 0), verdict: rep.verdict })))
    : toBars(kilometres.map((split) => ({ pace: split.pace, text: formatPace(split.pace), verdict: null })))
  return {
    title,
    line,
    bars: bars.length > 1 && bars.length <= MAX_BARS ? bars : [],
    barsLabel: reps.length === 0 ? 'Tempo per kilometer' : first?.distance ? `Tijd per ${String(first.distance)} m` : 'Tempo per herhaling',
    notes: insights.map((insight) => insight.text),
  }
}

/** Distances this run was faster on than every run before it. A first time on a distance is no record. */
export function newRecords(run: RunInput, runs: RunInput[]): { label: string; time: number; before: number }[] {
  const before = new Map(records(runs.filter((other) => other.startedAt < run.startedAt && other.id !== run.id)).map((record) => [record.meters, record.time]))
  return records([run]).flatMap(({ meters, label, time }) => {
    const old = before.get(meters)
    return old !== undefined && time < old ? [{ label, time, before: old }] : []
  })
}
