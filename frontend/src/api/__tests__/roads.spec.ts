import { describe, expect, it, vi } from 'vitest'

import { fetchRoads, fetchRoadsComplete } from '../roads'
import type { ApiClient } from '../http'

describe('fetchRoads', () => {
  it('asks the server cache for the roads around a point', async () => {
    const request = vi.fn().mockResolvedValue({ ways: [], cachedAt: 1 })
    const answer = await fetchRoads(52.37, 5.78, 3600.4, { request } as unknown as ApiClient)
    expect(answer.ways).toEqual([])
    expect(request.mock.calls[0]?.[0]).toBe('/api/roads?lat=52.37000&lon=5.78000&radius=3600')
  })

  it('asks again while tiles are pending and stops when done', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce({ ways: [], cachedAt: null, pending: 6 })
      .mockResolvedValueOnce({ ways: [], cachedAt: null, pending: 2 })
      .mockResolvedValueOnce({ ways: [{ tags: {}, geometry: [] }], cachedAt: 1 })
    const seen: number[] = []
    const answer = await fetchRoadsComplete(52.37, 5.78, 3600, (n) => seen.push(n), { request } as unknown as ApiClient)
    expect(seen).toEqual([6, 2])
    expect(answer.ways).toHaveLength(1)
  })

  it('gives up when no progress is made', async () => {
    const request = vi.fn().mockResolvedValue({ ways: [], cachedAt: null, pending: 4 })
    await expect(fetchRoadsComplete(52.37, 5.78, 3600, undefined, { request } as unknown as ApiClient)).rejects.toThrow()
    expect(request.mock.calls.length).toBeLessThan(5)
  })
})
