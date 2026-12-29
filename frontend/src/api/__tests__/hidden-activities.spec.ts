import { describe, expect, it } from 'vitest'

import { fakeApi } from '@/__tests__/fake-api'

import { fetchHiddenActivities, hideActivity, restoreActivity } from '../activities'

describe('hidden activities', () => {
  it('hides, lists and restores a training', async () => {
    const item = { id: 'garmin-1', name: 'Mislukte opname', sport: 'run', startedAt: 1, elapsed: 60 }
    const client = fakeApi({
      'POST /api/activities/garmin-1/hide': [200, { ok: true }],
      'GET /api/activities/hidden': [200, { activities: [item] }],
      'POST /api/activities/garmin-1/restore': [200, { ok: true }],
    })
    await hideActivity('garmin-1', client)
    expect(await fetchHiddenActivities(client)).toEqual([item])
    await restoreActivity('garmin-1', client)
    await expect(hideActivity('garmin-2', client)).rejects.toThrow()
  })
})
