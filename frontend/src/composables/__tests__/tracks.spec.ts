import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { stubFetch } from '@/__tests__/fake-api'
import { Store } from '@/domain/storage'
import { encodeLine } from '@/domain/tracks'
import type { Activity } from '@/domain/types'

import { createSegment, deleteSegment, effortsOn, home, loadTracks, onFoot, segments, tracked, tracksOnline } from '../useTracks'

const line = (from: number): string => encodeLine(Array.from({ length: 60 }, (_, i): [number, number] => [52.4 + (from + i) * 0.00015, 5.8]))
const segment = { id: 's1', name: 'Recht stuk', sport: 'run', distance: 330, points: encodeLine(Array.from({ length: 20 }, (_, i): [number, number] => [52.4 + (20 + i) * 0.00015, 5.8])) }
const activity = (id: string, sport = 'Run'): Activity => ({ id, updatedAt: 1, name: 'Loop', sport, source: 'garmin', startedAt: Date.now() - 86_400_000, distance: 1000, movingTime: 300, elapsedTime: 300, detail: null }) as unknown as Activity

beforeEach(() => {
  localStorage.clear()
  Store.activities.applyServer([activity('garmin-1'), activity('strava-2', 'Ride')])
})
afterEach(() => { vi.unstubAllGlobals() })

describe('tracks and segments', () => {
  it('asks for the next page until the server is done, and joins lines with trainings', async () => {
    const calls = stubFetch({
      'GET /api/segments': [200, { segments: [segment] }],
      'GET /api/tracks?after=0': [200, { tracks: [{ id: 'garmin-1', points: line(0) }], next: 1, more: true }],
      'GET /api/tracks?after=1': [200, { tracks: [{ id: 'strava-2', points: line(0) }, { id: 'gone-3', points: line(0) }], next: 3, more: false }],
    })
    await Promise.all([loadTracks(), loadTracks()])
    expect(calls.filter((call) => call.includes('tracks'))).toHaveLength(2)
    expect(tracksOnline.value).toBe(true)
    expect(tracked.value.map(({ session }) => session.activityId).sort()).toEqual(['garmin-1', 'strava-2'])
    expect(tracked.value[0]?.shape).toBe(tracked.value[0]?.shape)
    // A ride does not tell which paths you know on foot.
    expect(onFoot.value.map(({ session }) => session.activityId)).toEqual(['garmin-1'])
    expect(home.value).toEqual({ lat: 52.4, lon: 5.8 })
    // The times in this line are all zero, so there is nothing to time; the ride is another sport.
    expect(effortsOn(segment)).toEqual([])
  })
  it('stops when the server makes no progress, and keeps what it has when it is away', async () => {
    const calls = stubFetch({ 'GET /api/segments': [200, { segments: [] }], 'GET /api/tracks?after=0': [200, { tracks: [], next: 0, more: true }] })
    await loadTracks()
    expect(calls).toHaveLength(2)
    stubFetch({})
    await loadTracks()
    expect(tracksOnline.value).toBe(false)
    expect(tracked.value).toHaveLength(2)
  })
  it('adds and removes a segment', async () => {
    stubFetch({ 'POST /api/segments': [201, { segments: [segment] }], 'DELETE /api/segments/s1': [200, { segments: [] }] })
    await createSegment(segment)
    expect(segments.value).toEqual([segment])
    await deleteSegment('s1')
    await flushPromises()
    expect(segments.value).toEqual([])
  })
})
