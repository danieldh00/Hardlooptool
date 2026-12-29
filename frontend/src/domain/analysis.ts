import type { RunState } from './runner'
import type { StepLog } from './types'
import type { Step } from './workout'

/**
 * Compact log of a run for the history: the steps (without the lead-in) and the moments the clock ran or
 * stopped. marks = [[wall clock ms, elapsed ms, 1 = running / 0 = stopped], ...].
 */
export function stepLogFromRun(state: Pick<RunState, 'steps' | 'marks'> | null): StepLog | null {
  if (!state || !Array.isArray(state.steps)) return null
  const lead = state.steps[0]?.kind === 'ready' ? state.steps[0].duration : 0
  const steps = state.steps
    .filter((step) => step.kind !== 'ready')
    .slice(0, 300)
    .map((step) => {
      const out: StepLog['steps'][number] = { kind: step.kind, duration: step.duration }
      if (step.label) out.label = step.label.slice(0, 60)
      if (step.distance) out.distance = step.distance
      if (step.target) out.target = step.target
      if (step.rep) {
        out.rep = step.rep
        out.reps = step.reps
      }
      return out
    })
  const marks = state.marks.slice(0, 400).map(([wall, elapsed, running]): [number, number, number] => [Math.round(wall), Math.round(elapsed - lead * 1000), running ? 1 : 0])
  return { steps, marks }
}

// ---------- analysis of one run with per-second data ----------

/** Per-second samples: time (s since start), cumulative distance (m) and optional heart rate, altitude and cadence. */
export interface Streams {
  t: number[]
  d: number[]
  hr?: (number | null)[] | null
  alt?: (number | null)[] | null
  cad?: (number | null)[] | null
  /** Power in watts. */
  pw?: (number | null)[] | null
  ll?: [number, number][] | null
}

/** Step as played or planned; `rep`/`reps` mark intervals. */
export type PlanStep = Pick<Step, 'duration'> & { kind: string; label?: string; distance?: number; target?: string; rep?: number; reps?: number }

export interface Lap {
  start: number
  end: number
  distance: number
  name?: string | null
}

export interface PaceTarget {
  slow: number
  fast: number
  fromDistance?: boolean
}

export type Verdict = 'ok' | 'slow' | 'fast'

export interface SegmentStats {
  start: number | null
  end: number | null
  duration: number | null
  distance: number | null
  pace: number | null
  avgHr: number | null
  maxHr: number | null
  hrStart: number | null
  hrEnd: number | null
}

export interface PlanSegment {
  step: PlanStep
  start: number
  end: number
  /** Seconds in between that the clock of the app stood still. */
  paused?: number
}

export interface AnalysedSegment extends SegmentStats {
  step: PlanStep
  target: PaceTarget | null
  verdict: Verdict | null
  hrDrop?: number
}

export interface Insight {
  level: 'warn' | 'info' | 'good'
  code: string
  text: string
  value?: number | null
}

export type SegmentSource = 'laps' | 'app' | 'plan'

const EFFORT_DISTANCES = [400, 1000, 3000, 5000, 10000, 21098, 42195]
// Kinds where the pace counts; walking/rest is recovery.
const EFFORT_KINDS = new Set(['run', 'fast'])
const RECOVERY_KINDS = new Set(['walk', 'rest', 'easy'])
// Margin around the target pace before a step is "too fast/slow".
const PACE_MARGIN = 0.03

const isNum = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const round = (value: number | null | undefined, digits = 0): number | null => (isNum(value) ? Math.round(value * 10 ** digits) / 10 ** digits : null)

/** Linear interpolation of the distance at time `sec`. */
export function distanceAt(s: Streams, sec: number): number {
  const { t, d } = s
  const first = t[0] ?? 0
  const last = t.length - 1
  if (sec <= first) return d[0] ?? 0
  if (sec >= (t[last] ?? 0)) return d[last] ?? 0
  let lo = 0
  let hi = last
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if ((t[mid] ?? 0) <= sec) lo = mid
    else hi = mid
  }
  const span = (t[hi] ?? 0) - (t[lo] ?? 0) || 1
  return (d[lo] ?? 0) + (((d[hi] ?? 0) - (d[lo] ?? 0)) * (sec - (t[lo] ?? 0))) / span
}

/** First time (s) at which `meters` is reached, interpolated. */
export function timeAtDistance(s: Streams, meters: number, fromIndex = 0): number | null {
  const { t, d } = s
  for (let i = Math.max(1, fromIndex); i < d.length; i++) {
    if ((d[i] ?? 0) >= meters) {
      const span = (d[i] ?? 0) - (d[i - 1] ?? 0)
      return span > 0 ? (t[i - 1] ?? 0) + (((t[i] ?? 0) - (t[i - 1] ?? 0)) * (meters - (d[i - 1] ?? 0))) / span : (t[i] ?? 0)
    }
  }
  return null
}

/** Fastest time (s) per distance within the run (two-pointer window, interpolated at the exact distance). */
export function bestEfforts(s: Streams | null, distances: number[] = EFFORT_DISTANCES): Record<number, number> {
  const out: Record<number, number> = {}
  if (!s || s.t.length < 2) return out
  const { t, d } = s
  const total = (d[d.length - 1] ?? 0) - (d[0] ?? 0)
  for (const target of distances) {
    if (total < target) continue
    let best = Infinity
    let j = 0
    for (let i = 0; i < d.length; i++) {
      // Smallest j > i with d[j] - d[i] >= target.
      if (j <= i) j = i + 1
      while (j < d.length && (d[j] ?? 0) - (d[i] ?? 0) < target) j++
      if (j >= d.length) break
      const span = (d[j] ?? 0) - (d[j - 1] ?? 0)
      const tj = span > 0 ? (t[j - 1] ?? 0) + (((t[j] ?? 0) - (t[j - 1] ?? 0)) * ((d[i] ?? 0) + target - (d[j - 1] ?? 0))) / span : (t[j] ?? 0)
      const dur = tj - (t[i] ?? 0)
      if (dur > 0 && dur < best) best = dur
    }
    // Nonsense fast (GPS jump): faster than 2:00 /km does not count.
    if (best < Infinity && (best / target) * 1000 >= 120) out[target] = Math.round(best)
  }
  return out
}

/** Statistics of the part between `start` and `end` (s since start); `paused` seconds of it do not count as time. */
export function segmentStats(s: Streams | null, start: number, end: number, paused = 0): SegmentStats {
  const duration = Math.max(0, end - start - paused)
  const distance = s ? Math.max(0, distanceAt(s, end) - distanceAt(s, start)) : null
  const out: SegmentStats = { start: round(start), end: round(end), duration: round(duration), distance: round(distance), pace: null, avgHr: null, maxHr: null, hrStart: null, hrEnd: null }
  if (distance !== null && distance > 20 && duration > 0) out.pace = round((duration / distance) * 1000)
  if (s?.hr) {
    let sum = 0
    let n = 0
    let max = 0
    let first: number | null = null
    let last: number | null = null
    for (let i = 0; i < s.t.length; i++) {
      const at = s.t[i] ?? 0
      if (at < start || at > end) continue
      const h = s.hr[i]
      if (!isNum(h)) continue
      sum += h
      n++
      if (h > max) max = h
      first ??= h
      last = h
    }
    if (n) {
      out.avgHr = Math.round(sum / n)
      out.maxHr = max
      out.hrStart = first
      out.hrEnd = last
    }
  }
  return out
}

/** Heart rate at time `sec` (nearest sample), or null. */
function hrAt(s: Streams | null, sec: number): number | null {
  if (!s?.hr) return null
  let best: number | null = null
  let bestDiff = Infinity
  for (let i = 0; i < s.t.length; i++) {
    const at = s.t[i] ?? 0
    const diff = Math.abs(at - sec)
    const h = s.hr[i]
    if (diff < bestDiff && isNum(h)) {
      best = h
      bestDiff = diff
    }
    if (at > sec + 5) break
  }
  return bestDiff <= 5 ? best : null
}

/**
 * Wall-clock interval (ms) in which step `i` was run, from the marks. After rewinding or pausing: from the
 * first to the last moment.
 */
export function wallRangeForStep(log: { marks?: StepLog['marks']; steps?: { duration: number }[] } | null, i: number): [number, number] | null {
  const step = log?.steps?.[i]
  if (!log || !Array.isArray(log.marks) || !log.steps || !step) return null
  let from = 0
  for (let k = 0; k < i; k++) from += (log.steps[k]?.duration ?? 0) * 1000
  const to = from + step.duration * 1000
  let first: number | null = null
  let last: number | null = null
  const marks = log.marks
  for (let k = 0; k < marks.length; k++) {
    const [wall, el, running] = marks[k] ?? [0, 0, 0]
    if (!running) continue
    // This piece runs until the next mark (or ends at the end of the training).
    const next = marks[k + 1]
    const elEnd = next ? el + (next[0] - wall) : Infinity
    const lo = Math.max(el, from)
    const hi = Math.min(elEnd, to)
    if (hi <= lo) continue
    const wLo = wall + (lo - el)
    const wHi = wall + (hi - el)
    if (first === null || wLo < first) first = wLo
    if (last === null || wHi > last) last = wHi
  }
  return first === null || last === null ? null : [first, last]
}

/** Milliseconds between two moments of the wall clock in which the app was paused. */
function pausedBetween(marks: StepLog['marks'], from: number, to: number): number {
  return marks.reduce((sum, [wall, , running], k) => {
    const next = marks[k + 1]
    return running || !next ? sum : sum + Math.max(0, Math.min(next[0], to) - Math.max(wall, from))
  }, 0)
}

/** Laps of exactly a kilometre (the last one shorter) are the automatic ones of the watch, not the steps of a training. */
export const isAutoLaps = (laps: Pick<Lap, 'distance'>[]): boolean => laps.slice(0, -1).every((lap) => Math.abs(lap.distance - 1000) <= 20)

const SNAP_WINDOW = 20
const SNAP_SPAN = 8
/**
 * Looks within ±SNAP_WINDOW s around `t` for the biggest speed change in the expected direction (+1 = speeding
 * up, -1 = slowing down). No clear change: `t` stays.
 */
function snapToChange(s: Streams, t: number, dir: number): number {
  const t0 = s.t[0] ?? 0
  const t1 = s.t[s.t.length - 1] ?? 0
  let best = t
  let bestScore = 0.5 // m/s difference before we shift
  for (let c = Math.max(t0 + SNAP_SPAN, t - SNAP_WINDOW); c <= Math.min(t1 - SNAP_SPAN, t + SNAP_WINDOW); c++) {
    const before = (distanceAt(s, c) - distanceAt(s, c - SNAP_SPAN)) / SNAP_SPAN
    const after = (distanceAt(s, c + SNAP_SPAN) - distanceAt(s, c)) / SNAP_SPAN
    const score = dir * (after - before)
    if (score > bestScore) {
      bestScore = score
      best = c
    }
  }
  return best
}

interface PlanInput {
  steps?: PlanStep[]
  streams?: Streams | null
  laps?: Lap[] | null
  stepLog?: Pick<StepLog, 'marks'> | null
  activityStart?: number | null
}

/**
 * Puts the plan over the streams. Sources, best first: laps of the watch (when the count equals the number of
 * steps), the real step boundaries from the app (stepLog, via the wall clock), or the plan itself from the start.
 */
export function planSegments({ steps = [], streams = null, laps = null, stepLog = null, activityStart = null }: PlanInput = {}): { source: SegmentSource | null; segments: PlanSegment[] } {
  const plan = steps.filter((step) => step.kind !== 'ready')
  if (!plan.length) return { source: null, segments: [] }
  const endT = streams ? (streams.t[streams.t.length - 1] ?? 0) : Infinity

  const kilometreSteps = plan.slice(0, -1).every((step) => Math.abs((step.distance ?? 0) - 1000) <= 20)
  const watchLaps = Array.isArray(laps) && (laps.length < 2 || kilometreSteps || !isAutoLaps(laps))
  if (watchLaps && laps.length === plan.length && laps.every((lap) => isNum(lap.start) && isNum(lap.end))) {
    return { source: 'laps', segments: plan.map((step, i) => ({ step, start: laps[i]?.start ?? 0, end: laps[i]?.end ?? 0 })) }
  }

  if (stepLog && activityStart && Array.isArray(stepLog.marks) && stepLog.marks.length) {
    const segments: PlanSegment[] = []
    plan.forEach((step, i) => {
      const range = wallRangeForStep({ ...stepLog, steps: plan }, i)
      if (!range) return
      const start = (range[0] - activityStart) / 1000
      const end = (range[1] - activityStart) / 1000
      if (end <= 0 || start >= endT) return
      const segment: PlanSegment = { step, start: Math.max(0, start), end: Math.min(endT, end) }
      const paused = pausedBetween(stepLog.marks, activityStart + segment.start * 1000, activityStart + segment.end * 1000) / 1000
      segments.push(paused > 0 ? { ...segment, paused } : segment)
    })
    if (segments.length) return { source: 'app', segments }
  }

  const segments: PlanSegment[] = []
  let cursor = streams ? (streams.t[0] ?? 0) : 0
  for (const step of plan) {
    if (cursor >= endT) break
    // Transition between effort and recovery: shift the boundary to the real pace change, otherwise a small
    // deviation adds up per step.
    const prev = segments[segments.length - 1]
    if (streams && prev && EFFORT_KINDS.has(prev.step.kind) !== EFFORT_KINDS.has(step.kind)) {
      cursor = snapToChange(streams, cursor, EFFORT_KINDS.has(step.kind) ? 1 : -1)
      prev.end = cursor
    }
    let end = cursor + step.duration
    if (step.distance && streams) {
      const at = timeAtDistance(streams, distanceAt(streams, cursor) + step.distance)
      end = at === null ? endT : at
    }
    end = Math.min(end, endT)
    segments.push({ step, start: cursor, end })
    cursor = end
  }
  return { source: 'plan', segments }
}

/** Verdict on the pace of a step against a target { slow, fast } in s/km. */
export function verdict(pace: number | null, target: PaceTarget | null): Verdict | null {
  if (!isNum(pace) || !target) return null
  if (pace > target.slow * (1 + PACE_MARGIN)) return 'slow'
  if (pace < target.fast * (1 - PACE_MARGIN)) return 'fast'
  return 'ok'
}

const median = (values: number[]): number | null => {
  const sorted = values.slice().sort((a, b) => a - b)
  if (!sorted.length) return null
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? (sorted[mid] ?? null) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
}

/**
 * Ratio of speed/heart rate in the first against the second half (without the first 10 minutes of warming
 * up). > 0 = heart rate drifted up. Only for runs of at least 30 minutes with heart rate.
 */
export function aerobicDecoupling(s: Streams | null): number | null {
  if (!s?.hr) return null
  const endT = s.t[s.t.length - 1] ?? 0
  const from = Math.min(600, endT * 0.15)
  if (endT - from < 1200) return null
  const mid = from + (endT - from) / 2
  const a = segmentStats(s, from, mid)
  const b = segmentStats(s, mid, endT)
  if (!a.avgHr || !b.avgHr || !a.distance || !b.distance || !a.duration || !b.duration) return null
  const ef1 = a.distance / a.duration / a.avgHr
  const ef2 = b.distance / b.duration / b.avgHr
  return round(ef1 / ef2 - 1, 4)
}

export interface AnalyseInput extends PlanInput {
  targetFor?: (step: PlanStep) => PaceTarget | null
}

export interface Analysis {
  source: SegmentSource | null
  segments: AnalysedSegment[]
  insights: Insight[]
  hrRecovery: number | null
  decoupling: number | null
}

/** Full analysis of a run. `targetFor(step)` gives the target pace { slow, fast } of a step, or null. */
export function analyse({ steps = [], streams = null, laps = null, stepLog = null, activityStart = null, targetFor = () => null }: AnalyseInput = {}): Analysis {
  const { source, segments: raw } = planSegments({ steps, streams, laps, stepLog, activityStart })
  const segments: AnalysedSegment[] = raw.map(({ step, start, end, paused }) => {
    const stats = segmentStats(streams, start, end, paused)
    let target: PaceTarget | null = null
    if (EFFORT_KINDS.has(step.kind)) {
      target = targetFor(step)
      // Step with a distance but no zone: target = the planned time over that distance.
      if (!target && step.distance && step.duration) {
        const p = (step.duration / step.distance) * 1000
        target = { slow: p, fast: p, fromDistance: true }
      }
    }
    return { step, ...stats, target, verdict: verdict(stats.pace, target) }
  })

  // Groups of repetitions with the same kind and length (e.g. 6 × 400 m).
  const efforts = segments.filter((seg) => EFFORT_KINDS.has(seg.step.kind) && seg.step.rep && isNum(seg.pace))
  const groups = new Map<string, AnalysedSegment[]>()
  for (const seg of efforts) {
    const key = `${seg.step.kind}|${String(seg.step.distance ?? seg.step.duration)}`
    const list = groups.get(key) ?? []
    list.push(seg)
    groups.set(key, list)
  }

  const insights: Insight[] = []
  for (const list of groups.values()) {
    if (list.length < 3) continue
    const paces = list.map((seg) => seg.pace ?? 0)
    const mean = paces.reduce((a, b) => a + b, 0) / paces.length
    const sd = Math.sqrt(paces.reduce((a, b) => a + (b - mean) ** 2, 0) / paces.length)
    const cv = sd / mean
    const head = ((paces[0] ?? 0) + (paces[1] ?? 0)) / 2
    const tail = ((paces[paces.length - 1] ?? 0) + (paces[paces.length - 2] ?? 0)) / 2
    const fade = tail / head - 1
    const first = list[0]?.step
    const label = first?.distance ? `${String(list.length)} × ${String(first.distance)} m` : `${String(list.length)} herhalingen`
    if (fade > 0.03) insights.push({ level: 'warn', code: 'fade', text: `${label}: de laatste twee waren ${String(Math.round(fade * 100))}% trager dan de eerste twee. Begin de volgende keer iets rustiger.`, value: round(fade, 3) })
    else if (fade < -0.03) insights.push({ level: 'info', code: 'negative', text: `${label}: je liep de laatste herhalingen ${String(Math.round(-fade * 100))}% sneller dan de eerste. Mooi opgebouwd.`, value: round(fade, 3) })
    if (cv <= 0.025) insights.push({ level: 'good', code: 'even', text: `${label}: heel gelijkmatig (spreiding ${(cv * 100).toFixed(1).replace('.', ',')}%).`, value: round(cv, 3) })
  }

  const fastTooFast = segments.filter((seg) => seg.verdict === 'fast').length
  const slowCount = segments.filter((seg) => seg.verdict === 'slow').length
  const judged = segments.filter((seg) => seg.verdict).length
  if (judged && fastTooFast >= Math.max(2, judged / 2)) insights.push({ level: 'warn', code: 'too_fast', text: `${String(fastTooFast)} van de ${String(judged)} stappen sneller dan het doel. Snel maar ontspannen is genoeg; harder levert hier weinig extra op.` })
  if (judged && slowCount >= Math.max(2, judged / 2)) insights.push({ level: 'warn', code: 'too_slow', text: `${String(slowCount)} van de ${String(judged)} stappen trager dan het doel. Klopt je wedstrijdtijd in de Coach nog?` })

  // Heart-rate recovery: drop in the first 60 s of a recovery step after an effort.
  const drops: number[] = []
  segments.forEach((seg, i) => {
    const before = segments[i - 1]
    if (!RECOVERY_KINDS.has(seg.step.kind) || !before || !EFFORT_KINDS.has(before.step.kind)) return
    if ((seg.duration ?? 0) < 45) return
    const h0 = hrAt(streams, seg.start ?? 0)
    const h1 = hrAt(streams, Math.min(seg.end ?? 0, (seg.start ?? 0) + 60))
    if (isNum(h0) && isNum(h1)) {
      const drop = h0 - h1
      seg.hrDrop = drop
      drops.push(drop)
    }
  })
  const medianDrop = median(drops)
  const hrRecovery = medianDrop === null ? null : Math.round(medianDrop)
  if (hrRecovery !== null && drops.length >= 2) {
    insights.push({ level: hrRecovery >= 20 ? 'good' : 'info', code: 'hrr', text: `Hartslagherstel: gemiddeld ${String(hrRecovery)} slagen omlaag in de eerste minuut herstel.${hrRecovery < 12 ? ' Dat is weinig; neem eventueel iets langer herstel.' : ''}`, value: hrRecovery })
  }

  // Aerobic decoupling on an easy run without intervals.
  const decoupling = efforts.length ? null : aerobicDecoupling(streams)
  if (decoupling !== null) {
    const pct = Math.round(decoupling * 1000) / 10
    insights.push({ level: pct > 5 ? 'warn' : 'good', code: 'decoupling', text: `Ontkoppeling tempo/hartslag: ${String(pct).replace('.', ',')}%. ${pct > 5 ? 'Je hartslag liep op bij gelijk tempo: deze afstand is nog net te lang of te snel voor rustig.' : 'Onder 5%: je basis voor deze duur is goed.'}`, value: pct })
  }

  return { source, segments, insights, hrRecovery, decoupling }
}

/** Chart points: pace (s/km, smoothed over ~20 s) and heart rate, at most `max` points. */
/** Power jumps from step to step: the mean of the samples within ten seconds. */
function powerAround(s: Streams, index: number): number | null {
  const at = s.t[index] ?? 0
  let sum = 0
  let count = 0
  const add = (i: number): boolean => {
    if (i < 0 || i >= s.t.length || Math.abs((s.t[i] ?? 0) - at) > 10) return false
    const value = s.pw?.[i]
    if (typeof value === 'number') {
      sum += value
      count += 1
    }
    return true
  }
  for (let i = index; add(i); i += 1);
  for (let i = index - 1; add(i); i -= 1);
  return count === 0 ? null : Math.round(sum / count)
}

export function chartSeries(s: Streams | null, max = 400): { t: number; pace: number | null; hr: number | null; power?: number | null }[] {
  if (!s) return []
  const n = s.t.length
  const step = Math.max(1, Math.ceil(n / max))
  const out: { t: number; pace: number | null; hr: number | null; power?: number | null }[] = []
  for (let i = 0; i < n; i += step) {
    const t0 = s.t[i] ?? 0
    const a = Math.max(0, t0 - 10)
    const b = Math.min(s.t[n - 1] ?? 0, t0 + 10)
    const dd = distanceAt(s, b) - distanceAt(s, a)
    const pace = dd > 5 ? ((b - a) / dd) * 1000 : null
    out.push({ t: t0, pace: pace && pace < 1500 ? Math.round(pace) : null, hr: s.hr?.[i] ?? null, ...(s.pw ? { power: powerAround(s, i) } : {}) })
  }
  return out
}

export interface StreamPoint {
  /** Position in the streams, for the place on the map. */
  index: number
  t: number
  d: number
  pace: number | null
  hr: number | null
  power: number | null
  /** As stored: one leg per minute on foot. */
  cadence: number | null
}
/** Everything known at `seconds` from the start: the nearest sample, with the pace smoothed as in the chart. */
export function pointAt(s: Streams, seconds: number): StreamPoint | null {
  const last = s.t.length - 1
  if (last < 0) return null
  let low = 0
  let high = last
  while (low < high) {
    const mid = (low + high) >> 1
    if ((s.t[mid] ?? 0) < seconds) low = mid + 1
    else high = mid
  }
  const index = low > 0 && seconds - (s.t[low - 1] ?? 0) <= (s.t[low] ?? 0) - seconds ? low - 1 : low
  const t = s.t[index] ?? 0
  const a = Math.max(0, t - 10)
  const b = Math.min(s.t[last] ?? 0, t + 10)
  const dd = distanceAt(s, b) - distanceAt(s, a)
  const pace = dd > 5 ? Math.round(((b - a) / dd) * 1000) : null
  // A watch now and then misses a beat: look a few seconds around it.
  let hr: number | null = null
  for (let away = 0; away <= 5 && !hr; away++) hr = s.hr?.[index - away] ?? s.hr?.[index + away] ?? null
  return { index, t, d: s.d[index] ?? 0, pace: pace && pace < 1500 ? pace : null, hr, power: s.pw ? powerAround(s, index) : null, cadence: s.cad?.[index] ?? null }
}

export { EFFORT_DISTANCES }
