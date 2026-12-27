import { computed, ref, shallowRef } from 'vue'

import { addSegment, fetchSegments, fetchTracks, removeSegment, type SegmentRecord } from '@/api/tracks'
import { readCache, writeCache } from '@/domain/device-cache'
import type { LatLon } from '@/domain/routeplan'
import type { LoggedSession } from '@/domain/sessions'
import { decodeLine, segmentTimes, shapeOf, type Line, type SegmentTime, type Shape } from '@/domain/tracks'

import { allSessions } from './useSessions'

/** The GPS lines of all trainings and the own segments: first from the device, then what the server has more. */
interface Stored {
  next: number
  points: Record<string, string>
}
export interface TrackedSession {
  session: LoggedSession
  line: Line
  readonly shape: Shape
}

const points = shallowRef<Record<string, string>>({})
export const segments = shallowRef<SegmentRecord[]>([])
/** Busy with the first load, and whether the last one reached the server. */
export const loadingTracks = ref(false)
export const tracksOnline = ref(true)
let running: Promise<void> | null = null

async function load(): Promise<void> {
  loadingTracks.value = true
  const [stored, own] = await Promise.all([readCache<Stored>('tracks'), readCache<SegmentRecord[]>('segments')])
  let next = 0
  if (stored) {
    points.value = stored.points
    next = stored.next
  }
  if (own) segments.value = own
  try {
    keepSegments(await fetchSegments())
    for (let more = true; more; ) {
      const page = await fetchTracks(next)
      // Without progress there is nothing to wait for.
      more = page.more && page.next !== next
      if (page.tracks.length) points.value = { ...points.value, ...Object.fromEntries(page.tracks.map((track) => [track.id, track.points])) }
      if (page.next !== next) await writeCache('tracks', { next: page.next, points: points.value } satisfies Stored)
      next = page.next
    }
    tracksOnline.value = true
  } catch {
    tracksOnline.value = false
  } finally {
    loadingTracks.value = false
  }
}

/** Loads once at a time; call it when a screen opens. */
export function loadTracks(): Promise<void> {
  running ??= load().finally(() => (running = null))
  return running
}

function keepSegments(list: SegmentRecord[]): void {
  segments.value = list
  void writeCache('segments', list)
}
export const createSegment = async (segment: Omit<SegmentRecord, 'id'>): Promise<void> => { keepSegments(await addSegment(segment)) }
export const deleteSegment = async (id: string): Promise<void> => { keepSegments(await removeSegment(id)) }

/** Decoding and measuring once per line; both are kept as long as the line stays the same. */
const known = new Map<string, { text: string; line: Line; shape?: Shape }>()

/** Trainings that have a GPS line, oldest first. */
export const tracked = computed<TrackedSession[]>(() =>
  allSessions.value.flatMap((session) => {
    const text = session.activityId ? points.value[session.activityId] : undefined
    if (!text || !session.activityId) return []
    let entry = known.get(session.activityId)
    if (entry?.text !== text) {
      entry = { text, line: decodeLine(text) }
      known.set(session.activityId, entry)
    }
    const found = entry
    return [{ session, line: found.line, get shape() { return (found.shape ??= shapeOf(found.line)) } }]
  }),
)

/** Trainings on foot with a GPS line: only those tell which paths you know. */
export const onFoot = computed(() => tracked.value.filter(({ session }) => session.sport === 'run' || session.sport === 'walk' || session.sport === 'hike'))

/** The place where most trainings start; null without any GPS line. */
export const home = computed<LatLon | null>(() => {
  if (tracked.value.length === 0) return null
  const middle = (list: number[]): number => list.sort((a, b) => a - b)[list.length >> 1] ?? 0
  return { lat: middle(tracked.value.map(({ line }) => line.lat[0] ?? 0)), lon: middle(tracked.value.map(({ line }) => line.lon[0] ?? 0)) }
})

export interface Effort extends SegmentTime {
  session: LoggedSession
}
const timed = new Map<string, { line: Line; times: SegmentTime[] }>()

/** The best time per training on a segment, fastest first. Only trainings of the sport the segment is for. */
export function effortsOn(segment: SegmentRecord): Effort[] {
  const own = segmentLine(segment)
  return tracked.value
    .filter(({ session }) => session.sport === segment.sport)
    .flatMap(({ session, line }) => {
      const key = `${segment.id}|${session.activityId ?? ''}`
      let entry = timed.get(key)
      if (entry?.line !== line) {
        entry = { line, times: segmentTimes(own, line) }
        timed.set(key, entry)
      }
      const best = [...entry.times].sort((a, b) => a.seconds - b.seconds)[0]
      return best ? [{ ...best, session }] : []
    })
    .sort((a, b) => a.seconds - b.seconds)
}

const lines = new Map<string, Line>()
export function segmentLine(segment: SegmentRecord): Line {
  let line = lines.get(segment.id)
  if (!line) {
    line = decodeLine(segment.points)
    lines.set(segment.id, line)
  }
  return line
}

/** One time in a list on the same stretch: total seconds, or seconds per kilometre. */
export interface EffortRow {
  id: string
  day: string
  seconds: number
  detail: string
}
