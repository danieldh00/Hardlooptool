import { ref } from 'vue'

import type { RunState } from './runner'
import type { Activity, HistoryRecord, ProfileRecord, SyncMeta } from './types'
import type { TrainingRecord } from './workout'

/**
 * Local storage: everything lives in localStorage (prefix `hl:`, same keys as the legacy app) so the app
 * keeps working offline, even in the woods without reception. Records with `dirty: true` are changed
 * locally and not yet sent to the server (see `api/sync.ts`).
 *
 * `storeVersion` changes on every write: reading it inside a computed or render function makes the
 * view update when the data changes.
 */
const PREFIX = 'hl:'

export const storeVersion = ref(0)

/** Call in a computed or render function to re-run it when the stored data changes. */
export function track(): number {
  return storeVersion.value
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null || value === undefined) localStorage.removeItem(PREFIX + key)
    else localStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch (error) {
    console.warn('Opslaan in localStorage mislukt', error)
  }
  storeVersion.value += 1
}

/** Random 20-character id, like the legacy app (base36 pairs of 12 random bytes). */
export function newId(): string {
  const bytes = new Uint8Array(12)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (byte) => byte.toString(36).padStart(2, '0'))
    .join('')
    .slice(0, 20)
}

// Strictly increasing, even when two changes fall in the same millisecond.
let lastStamp = 0
function stamp(): number {
  lastStamp = Math.max(Date.now(), lastStamp + 1)
  return lastStamp
}

export interface Collection<T extends SyncMeta> {
  all: () => T[]
  get: (id: string) => T | null
  /** Saves a record locally (new `updatedAt`, `dirty`); gives it an id when it has none. */
  put: (record: Omit<T, 'id' | 'updatedAt' | 'dirty'> & { id?: string }) => T
  remove: (id: string) => void
  dirty: () => T[]
  /** Applies the server state. A record changed locally after sending (newer `updatedAt`) stays. */
  applyServer: (records: T[]) => void
}

function collection<T extends SyncMeta>(key: string): Collection<T> {
  const map = (): Record<string, T> => {
    track()
    return read<Record<string, T>>(key, {})
  }
  return {
    all: () => Object.values(map()).filter((record) => record.deleted !== true),
    get(id) {
      const record = map()[id]
      return record && record.deleted !== true ? record : null
    },
    put(record) {
      const all = read<Record<string, T>>(key, {})
      const saved = { ...record, id: record.id ?? newId(), updatedAt: stamp(), dirty: true } as unknown as T
      all[saved.id] = saved
      write(key, all)
      return saved
    },
    remove(id) {
      const all = read<Record<string, T>>(key, {})
      all[id] = { id, deleted: true, updatedAt: stamp(), dirty: true } as unknown as T
      write(key, all)
    },
    dirty: () => Object.values(map()).filter((record) => record.dirty === true),
    applyServer(records) {
      const all = read<Record<string, T>>(key, {})
      for (const record of records) {
        const local = all[record.id]
        if (local?.dirty === true && local.updatedAt > record.updatedAt) continue
        all[record.id] = { ...record, dirty: false }
      }
      write(key, all)
    },
  }
}

export interface Settings {
  speech: boolean
  beeps: boolean
  countdown: boolean
  vibrate: boolean
  halfway: boolean
  voiceURI: string
  audioMode: 'background' | 'mix'
  leadIn: number
  volume: number
  weatherPlace: { name: string; lat: number; lon: number } | null
  routeStart: { name: string; lat: number; lon: number } | null
  routeWarmKm?: number
  routePrefs: Record<string, unknown> | null
  runTime?: string
  theme: 'A' | 'B' | 'C'
  /** Moving picture during a training; off saves battery. */
  liveScene: boolean
  /** The question for the height was closed on this device; it can still be filled in under Meer. */
  heightAsked: boolean
  /** Off = gone from every screen; the data and the progress stay. */
  showSchemas: boolean
  showTrainings: boolean
  showWatch: boolean
}

const DEFAULT_SETTINGS: Settings = {
  speech: true,
  beeps: true,
  countdown: true,
  vibrate: true,
  halfway: false,
  voiceURI: '',
  audioMode: 'background',
  leadIn: 5,
  volume: 0.8,
  weatherPlace: null,
  routeStart: null,
  routePrefs: null,
  theme: 'A',
  liveScene: true,
  heightAsked: false,
  showSchemas: true,
  showTrainings: true,
  showWatch: true,
}

/** The run in progress (position is derived from the wall clock, see CLAUDE.md "Hoe het lopen werkt"). */
export type ActiveRun = RunState

export const Store = {
  trainings: collection<TrainingRecord>('trainings'),
  history: collection<HistoryRecord>('history'),
  profile: collection<ProfileRecord>('profile'),
  /** Read-only, from the server (Strava / Apple Health). */
  activities: collection<Activity>('activities'),
  newId,
  settings(): Settings {
    track()
    return { ...DEFAULT_SETTINGS, ...read<Partial<Settings>>('settings', {}) }
  },
  saveSettings(patch: Partial<Settings>): Settings {
    const next = { ...Store.settings(), ...patch }
    write('settings', next)
    return next
  },
  activeRun(): ActiveRun | null {
    track()
    return read<ActiveRun | null>('activeRun', null)
  },
  saveActiveRun(run: ActiveRun | null): void {
    write('activeRun', run)
  },
  /**
   * Which version (`updatedAt`) of a training was downloaded as an Apple workout on this device.
   * Local only: it says something about this iPhone/Watch, not about the training.
   */
  watchSent(): Record<string, number> {
    track()
    return read<Record<string, number>>('watchSent', {})
  },
  markWatchSent(id: string, updatedAt: number): void {
    write('watchSent', { ...read<Record<string, number>>('watchSent', {}), [id]: updatedAt })
  },
  lastSync(): number {
    return read<number>('lastSync', 0)
  },
  setLastSync(time: number): void {
    write('lastSync', time)
  },
}
