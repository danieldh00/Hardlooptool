import { describe, expect, it } from 'vitest'

import { fakeApi } from '@/__tests__/fake-api'
import { fetchGarminStatus, removeGarminKey, saveGarminKey } from '@/api/garmin'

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
