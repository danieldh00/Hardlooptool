import { ref } from 'vue'

import type { DuoRole } from './duo'
import type { RunState } from './runner'
import type { SessionRoute } from './session-route'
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

/** What the server, another service or the route planner can give again: these make room when the storage is full. */
const REFETCHABLE = ['activities', 'weather', 'sessionRoutes']

/** True when the last change could not be stored on this device: the app shell warns the user. */
export const storageFull = ref(false)

function store(key: string, value: unknown): boolean {
  try {
    if (value === null || value === undefined) localStorage.removeItem(PREFIX + key)
    else localStorage.setItem(PREFIX + key, JSON.stringify(value))
    return true
  } catch (error) {
    console.warn('Opslaan in localStorage mislukt', error)
    return false
  }
}

function write(key: string, value: unknown): void {
  let stored = store(key, value)
  // Own data goes before copies: a finished training must never be lost because the storage is full.
  if (!stored && !REFETCHABLE.includes(key)) {
    for (const copy of REFETCHABLE) localStorage.removeItem(PREFIX + copy)
    stored = store(key, value)
  }
  if (REFETCHABLE.includes(key)) {
    // Copies come back by themselves.
  } else if (!stored) storageFull.value = true
  // Clearing always works and the running training is small: neither tells that the data fits again.
  else if (value !== null && key !== 'activeRun') storageFull.value = false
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

// Strictly increasing, even when two changes fall in the same millisecond. Also newer than the version being replaced:
// with a clock that runs behind, the server would otherwise see the change as older and throw it away.
let lastStamp = 0
function stamp(replaced: SyncMeta | undefined): number {
  lastStamp = Math.max(Date.now(), lastStamp + 1)
  return Math.max(lastStamp, (replaced?.updatedAt ?? 0) + 1)
}

export interface Collection<T extends SyncMeta> {
  all: () => T[]
  get: (id: string) => T | null
  /** Saves a record locally (new `updatedAt`, `dirty`); gives it an id when it has none. */
  put: (record: Omit<T, 'id' | 'updatedAt' | 'dirty'> & { id?: string }) => T
  remove: (id: string) => void
  dirty: () => T[]
  /**
   * Applies the complete server state. A record that is newer here, or that the server does not have, stays and is sent
   * (again): changed while the request was on its way, or the server went back to a backup. The server never drops rows.
   */
  applyServer: (records: T[]) => void
}

/** `readOnly`: only the server writes these records, so its answer is always right. */
function collection<T extends SyncMeta>(key: string, readOnly = false): Collection<T> {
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
      const id = record.id ?? newId()
      const saved = { ...record, id, updatedAt: stamp(all[id]), dirty: true } as unknown as T
      all[saved.id] = saved
      write(key, all)
      return saved
    },
    remove(id) {
      const all = read<Record<string, T>>(key, {})
      all[id] = { id, deleted: true, updatedAt: stamp(all[id]), dirty: true } as unknown as T
      write(key, all)
    },
    dirty: () => Object.values(map()).filter((record) => record.dirty === true),
    applyServer(records) {
      const all = read<Record<string, T>>(key, {})
      const missing = new Set(readOnly ? [] : Object.keys(all))
      for (const record of records) {
        const local = all[record.id]
        if (!readOnly && local && local.updatedAt > record.updatedAt) continue
        all[record.id] = { ...record, dirty: false }
        missing.delete(record.id)
      }
      for (const id of missing) all[id] = { ...all[id], dirty: true } as T
      // The app syncs every minute, mostly without news: only a real change may have every open screen computed again.
      if (JSON.stringify(all) !== localStorage.getItem(PREFIX + key)) write(key, all)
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
  /** The preferences for a route along new paths. */
  routeNewPrefs?: Record<string, unknown>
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
  /** Duo training: who carries this phone, and (steady only) their own 5 km time in seconds. The profile holds the race of one runner. */
  duoRole: DuoRole | null
  duoRaceTime: number | null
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
  duoRole: null,
  duoRaceTime: null,
}

/** A route kept with a training. `key` tells whether the steps are still the same. */
export interface StoredRoute {
  key: string
  savedAt: number
  route: SessionRoute
}
const MAX_STORED_ROUTES = 12

/** The run in progress (position is derived from the wall clock, see CLAUDE.md "Hoe het lopen werkt"). */
export type ActiveRun = RunState

export const Store = {
  trainings: collection<TrainingRecord>('trainings'),
  history: collection<HistoryRecord>('history'),
  profile: collection<ProfileRecord>('profile'),
  /** Read-only, from the server (Strava / Apple Health). */
  activities: collection<Activity>('activities', true),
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
  /** Routes by training (id or `preset:<id>`). Local only, like the start point: where you live stays on this device. */
  sessionRoutes(): Record<string, StoredRoute> {
    track()
    return read<Record<string, StoredRoute>>('sessionRoutes', {})
  },
  saveSessionRoute(ref: string, stored: StoredRoute): void {
    const { [ref]: _replaced, ...others } = read<Record<string, StoredRoute>>('sessionRoutes', {})
    const kept = Object.entries(others).sort(([, a], [, b]) => b.savedAt - a.savedAt).slice(0, MAX_STORED_ROUTES - 1)
    write('sessionRoutes', { [ref]: stored, ...Object.fromEntries(kept) })
  },
  lastSync(): number {
    return read<number>('lastSync', 0)
  },
  setLastSync(time: number): void {
    // Not through `write`: no screen shows it, and it changes every minute.
    store('lastSync', time)
  },
}
