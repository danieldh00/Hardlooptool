import { describe, expect, it } from 'vitest'

import { fakeApi } from '@/__tests__/fake-api'
import { fetchGarminDays, fetchGarminStatus, removeGarminKey, saveGarminKey, syncGarmin } from '@/api/garmin'

describe('garmin api', () => {
  it('parses a configured status', async () => {
    const client = fakeApi({ 'GET /api/garmin/status': [200, { configured: true, expiresOn: '2027-03-01', daysLeft: 30 }] })
    expect(await fetchGarminStatus(client)).toEqual({ configured: true, expiresOn: '2027-03-01', daysLeft: 30 })
  })

  it('saves and removes the key', async () => {
    const client = fakeApi({
      'POST /api/garmin/key': [200, { configured: true, expiresOn: null, daysLeft: null }],
      'POST /api/garmin/key/remove': [200, { configured: false, expiresOn: null, daysLeft: null }],
    })
    expect((await saveGarminKey('x'.repeat(20), null, client)).configured).toBe(true)
    expect((await removeGarminKey(client)).configured).toBe(false)
  })
})

describe('garmin days api', () => {
  it('parses days and defaults missing kinds to empty', async () => {
    const client = fakeApi({ 'GET /api/garmin/days?from=2026-12-01&to=2026-12-02': [200, { from: '2026-12-01', to: '2026-12-02', kinds: { hrv: { '2026-12-01': { lastNightAvg: 60 } } } }] })
    const days = await fetchGarminDays('2026-12-01', '2026-12-02', client)
    expect(days.kinds.sleep).toEqual({})
    expect(days.kinds.hrv['2026-12-01']).toEqual({ lastNightAvg: 60 })
  })

  it('posts the number of days to sync', async () => {
    const client = fakeApi({ 'POST /api/garmin/sync': [200, { stored: 12, activities: 2 }] })
    expect(await syncGarmin(30, client)).toEqual({ stored: 12, activities: 2 })
  })
})
