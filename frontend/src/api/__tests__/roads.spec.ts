import { describe, expect, it, vi } from 'vitest'

import { fetchRoads, fetchRoadsComplete, startWarm, warmStatus, warmStep } from '../roads'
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

  it('starts the background preload and reads its progress', async () => {
    const running = { state: 'running', total: 100, missing: 100, radius: 20000 }
    const request = vi.fn().mockResolvedValueOnce(running).mockResolvedValueOnce({ ...running, missing: 40 })
    const client = { request } as unknown as ApiClient
    expect((await startWarm(52.4, 5.89, 20000, client)).state).toBe('running')
    expect(request.mock.calls[0]?.[1]).toMatchObject({ method: 'POST', body: { lat: 52.4, lon: 5.89, radius: 20000 } })
    expect((await warmStatus(client)).missing).toBe(40)
    expect(request.mock.calls[1]?.[0]).toBe('/api/roads/warm')
  })

  it('runs one preload round in the request and reads the centre and age of the run', async () => {
    const request = vi.fn().mockResolvedValue({ state: 'running', total: 100, missing: 80, radius: 20000, age: 3, lat: 52.4, lon: 5.89 })
    const client = { request } as unknown as ApiClient
    const answer = await warmStep(52.4, 5.89, 20000, client)
    expect(answer).toMatchObject({ missing: 80, age: 3, lat: 52.4 })
    expect(request.mock.calls[0]?.[0]).toBe('/api/roads/warm/step')
    expect(request.mock.calls[0]?.[1]).toMatchObject({ method: 'POST', body: { lat: 52.4, lon: 5.89, radius: 20000 } })
  })
})
