import { sportFromProvider } from './sport'
import type { Activity } from './types'

/** Names Garmin gives to what a training was good for. Its scale runs from recovery to speed. */
const EFFECTS: Record<string, string> = {
  RECOVERY: 'Een hersteltraining.',
  AEROBIC_BASE: 'Rustig: goed voor je basis.',
  TEMPO: 'Een vlotte training op tempo.',
  LACTATE_THRESHOLD: 'Rond je omslagpunt: zwaar maar vol te houden.',
  VO2MAX: 'Een zware training voor je VO2max.',
  ANAEROBIC_CAPACITY: 'Korte, zeer zware stukken.',
  SPEED: 'Een snelheidstraining.',
}

export interface MetricRow {
  label: string
  value: string
  hint?: string
}

const text = (value: number, unit = ''): string => `${String(value).replace('.', ',')}${unit}`

/** What the training did according to the watch; null when it did not say so. */
export function effectText(activity: Activity): string | null {
  return EFFECTS[activity.metrics?.effectLabel ?? ''] ?? null
}

/** How somebody ran: power and form. Only what was measured. */
export function formRows(activity: Activity): MetricRow[] {
  const m = activity.metrics ?? {}
  const rows: MetricRow[] = []
  if (m.power) rows.push({ label: 'Vermogen', value: text(m.power, ' W'), ...(m.maxPower ? { hint: `Hoogste ${text(m.maxPower)} W.` } : {}) })
  const onFoot = ['run', 'walk', 'hike'].includes(sportFromProvider(activity.sport ?? 'Run'))
  if (onFoot && activity.avgCadence) rows.push({ label: 'Stappen per minuut', value: text(activity.avgCadence * 2) })
  if (m.strideLength) rows.push({ label: 'Paslengte', value: `${(m.strideLength / 100).toFixed(2).replace('.', ',')} m` })
  if (m.groundContact) rows.push({ label: 'Voet op de grond', value: text(m.groundContact, ' ms'), hint: 'Per stap. Korter is meestal veerkrachtiger.' })
  if (m.verticalOscillation) rows.push({ label: 'Op en neer', value: text(m.verticalOscillation, ' cm'), hint: m.verticalRatio ? `${text(m.verticalRatio)}% van je paslengte. Minder is zuiniger.` : 'Per stap.' })
  return rows
}

/** What the training cost. Only what was measured. */
export function loadRows(activity: Activity): MetricRow[] {
  const m = activity.metrics ?? {}
  const rows: MetricRow[] = []
  if (m.trainingLoad) rows.push({ label: 'Belasting volgens Garmin', value: text(m.trainingLoad) })
  if (m.aerobicEffect) rows.push({ label: 'Effect op uithouding', value: text(m.aerobicEffect), hint: 'Van 0 tot 5.' })
  if (m.anaerobicEffect) rows.push({ label: 'Effect op snelheid', value: text(m.anaerobicEffect), hint: 'Van 0 tot 5.' })
  if (m.batteryChange) rows.push({ label: 'Body Battery', value: m.batteryChange > 0 ? `+${text(m.batteryChange)}` : text(m.batteryChange) })
  return rows
}
