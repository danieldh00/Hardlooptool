import { describe, expect, it, vi } from 'vitest'

import { fetchRoads } from '../roads'
import type { ApiClient } from '../http'

describe('fetchRoads', () => {
  it('asks the server cache for the roads around a point', async () => {
    const request = vi.fn().mockResolvedValue({ ways: [], cachedAt: 1 })
    const answer = await fetchRoads(52.37, 5.78, 3600.4, { request } as unknown as ApiClient)
    expect(answer.ways).toEqual([])
    expect(request.mock.calls[0]?.[0]).toBe('/api/roads?lat=52.37000&lon=5.78000&radius=3600')
  })
})
