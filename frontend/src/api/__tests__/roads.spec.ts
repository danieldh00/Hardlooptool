import { describe, expect, it, vi } from 'vitest'

import { fetchRoads, fetchRoadsComplete, warmArea } from '../roads'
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

  it('preloads an area round after round until nothing is missing', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce({ total: 100, missing: 60, fetched: 40 })
      .mockResolvedValueOnce({ total: 100, missing: 0, fetched: 60 })
    const seen: string[] = []
    const answer = await warmArea(52.4, 5.89, 20000, (d, t) => seen.push(`${String(d)}/${String(t)}`), () => false, { request } as unknown as ApiClient)
    expect(seen).toEqual(['40/100', '100/100'])
    expect(answer.missing).toBe(0)
    expect(request.mock.calls[0]?.[1]).toMatchObject({ method: 'POST', body: { lat: 52.4, lon: 5.89, radius: 20000 } })
  })

  it('stops when asked and when no round makes progress', async () => {
    const some = vi.fn().mockResolvedValue({ total: 100, missing: 50, fetched: 5 })
    const stopped = await warmArea(52.4, 5.89, 20000, () => undefined, () => true, { request: some } as unknown as ApiClient)
    expect(stopped.missing).toBe(50)
    expect(some).toHaveBeenCalledTimes(1)

    const none = vi.fn().mockResolvedValue({ total: 100, missing: 50, fetched: 0 })
    await expect(warmArea(52.4, 5.89, 20000, () => undefined, () => false, { request: none } as unknown as ApiClient)).rejects.toThrow()
    expect(none).toHaveBeenCalledTimes(3)
  })
})
