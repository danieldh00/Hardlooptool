import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fetchRoadsComplete } from '@/api/roads'
import { readCache, writeCache } from '@/domain/device-cache'
import { fetchAreaDirect, type Way } from '@/domain/routeplan'

import { homeWays, loadWays } from '../useWays'

vi.mock('@/api/roads', () => ({ fetchRoadsComplete: vi.fn() }))
vi.mock('@/domain/device-cache', () => ({ readCache: vi.fn(), writeCache: vi.fn(() => Promise.resolve(true)) }))
vi.mock('@/domain/routeplan', async (original) => ({ ...(await original<object>()), fetchAreaDirect: vi.fn() }))

const HOME = { lat: 52, lon: 6 }
const way = (id: number): Way => ({ id, tags: { highway: 'path' }, geometry: [HOME, { lat: 52.01, lon: 6 }] })
const server = [way(1)]
const direct = [way(2)]
const never = new Promise<never>(() => undefined)
const tell = vi.fn()

beforeEach(() => {
  vi.useFakeTimers()
  vi.mocked(fetchRoadsComplete).mockReset().mockResolvedValue({ ways: server })
  vi.mocked(fetchAreaDirect).mockReset().mockResolvedValue(direct)
  vi.mocked(readCache).mockReset().mockResolvedValue(null)
  vi.mocked(writeCache).mockClear()
  tell.mockClear()
})
afterEach(() => { vi.useRealTimers() })

describe('loadWays', () => {
  it('uses the server alone when it answers in time', async () => {
    expect(await loadWays(HOME, 2000, tell)).toBe(server)
    expect(fetchAreaDirect).not.toHaveBeenCalled()
  })

  it('also asks OpenStreetMap when the server is silent', async () => {
    vi.mocked(fetchRoadsComplete).mockReturnValue(never)
    const ways = loadWays(HOME, 2000, tell)
    await vi.advanceTimersByTimeAsync(4000)
    expect(await ways).toBe(direct)
  })

  it.each([[1, 'nog 1 gebied…'], [3, 'nog 3 gebieden…']])('asks OpenStreetMap once while the server still misses %i', async (pending, text) => {
    vi.mocked(fetchRoadsComplete).mockImplementation((_lat, _lon, _radius, onProgress) => {
      onProgress?.(pending)
      onProgress?.(pending)
      return never
    })
    expect(await loadWays(HOME, 2000, tell)).toBe(direct)
    expect(fetchAreaDirect).toHaveBeenCalledTimes(1)
    expect(tell).toHaveBeenCalledWith(expect.stringContaining(text))
  })

  it('fails with the last error when neither answers', async () => {
    vi.mocked(fetchRoadsComplete).mockRejectedValue(new Error('server'))
    vi.mocked(fetchAreaDirect).mockRejectedValue(new Error('overpass'))
    await expect(loadWays(HOME, 2000, tell)).rejects.toThrow('overpass')
  })
})

describe('homeWays', () => {
  const kept = (days: number, change: object = {}) => ({ center: HOME, radius: 6000, at: Date.now() - days * 86_400_000, ways: [way(3)], ...change })

  it('keeps the roads on the device, but not an empty answer', async () => {
    expect((await homeWays(HOME, 6000, tell)).ways).toBe(server)
    expect(writeCache).toHaveBeenCalledWith('home-ways', expect.objectContaining({ radius: 6000, ways: server }))
    vi.mocked(writeCache).mockClear()
    vi.mocked(fetchRoadsComplete).mockResolvedValue({ ways: [] })
    await homeWays(HOME, 6000, tell)
    expect(writeCache).not.toHaveBeenCalled()
  })

  it('opens with the kept roads for a month', async () => {
    vi.mocked(readCache).mockResolvedValue(kept(29))
    expect((await homeWays({ lat: 52.001, lon: 6 }, 6000, tell)).ways[0]?.id).toBe(3)
    expect(fetchRoadsComplete).not.toHaveBeenCalled()
  })

  it('fetches again for another place or after a month', async () => {
    vi.mocked(readCache).mockResolvedValue(kept(1, { center: { lat: 53, lon: 6 } }))
    expect((await homeWays(HOME, 6000, tell)).ways).toBe(server)
    vi.mocked(readCache).mockResolvedValue(kept(31))
    expect((await homeWays(HOME, 6000, tell)).ways).toBe(server)
  })

  it('falls back on old roads without a connection, and fails without any', async () => {
    vi.mocked(fetchRoadsComplete).mockRejectedValue(new Error('server'))
    vi.mocked(fetchAreaDirect).mockRejectedValue(new Error('overpass'))
    vi.mocked(readCache).mockResolvedValue(kept(31))
    expect((await homeWays(HOME, 6000, tell)).ways[0]?.id).toBe(3)
    vi.mocked(readCache).mockResolvedValue(null)
    await expect(homeWays(HOME, 6000, tell)).rejects.toThrow('overpass')
  })
})
