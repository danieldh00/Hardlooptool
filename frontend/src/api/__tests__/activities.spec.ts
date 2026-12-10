import { describe, expect, it } from 'vitest'

import { fakeApi } from '@/__tests__/fake-api'
import { fetchActivityDetail } from '@/api/activities'

describe('fetchActivityDetail', () => {
  it('parses streams, laps and best efforts and encodes the id', async () => {
    const client = fakeApi({
      'GET /api/activities/strava-1%2F2/detail': [200, { activity: { laps: [{ start: 0, end: 60, distance: 200 }], bestEfforts: { '1000': 300 } }, streams: { t: [0, 1], d: [0, 3], hr: [null, 140] } }],
    })
    const detail = await fetchActivityDetail('strava-1/2', client)
    expect(detail.streams?.hr).toEqual([null, 140])
    expect(detail.activity?.bestEfforts?.['1000']).toBe(300)
  })

  it('accepts an activity without streams', async () => {
    const client = fakeApi({ 'GET /api/activities/a/detail': [200, { activity: {}, streams: null }] })
    expect((await fetchActivityDetail('a', client)).streams).toBeNull()
  })
})
