import { describe, expect, it } from 'vitest'

import { fakeApi } from '@/__tests__/fake-api'
import { fetchStravaStatus } from '@/api/strava'

describe('fetchStravaStatus', () => {
  it('parses a connected status with shoes', async () => {
    const client = fakeApi({ 'GET /api/strava/status': [200, { connected: true, shoes: [{ name: 'Nimbus', distance: 650000, primary: true }] }] })
    const status = await fetchStravaStatus(client)
    expect(status.connected).toBe(true)
    expect(status.shoes[0]?.name).toBe('Nimbus')
  })

  it('defaults shoes to an empty list', async () => {
    const client = fakeApi({ 'GET /api/strava/status': [200, { connected: false }] })
    expect((await fetchStravaStatus(client)).shoes).toEqual([])
  })
})
