import { fetchRoadsComplete } from '@/api/roads'
import { readCache, writeCache } from '@/domain/device-cache'
import { distance, fetchAreaDirect, type LatLon, type Way } from '@/domain/routeplan'

/** How long the server may take before the browser also asks OpenStreetMap directly (a warm cache answers well within this). */
const DIRECT_AFTER_MS = 4000

/**
 * Roads from the shared server cache. When the cache is cold (the server answers "still filling"), slow or failing, the browser
 * asks Overpass directly at the same time and the first answer wins; the server keeps filling its cache in the background.
 */
export async function loadWays(start: LatLon, radius: number, tell: (status: string) => void): Promise<Way[]> {
  let direct: Promise<Way[]> | null = null
  let release: () => void = () => undefined
  const gate = new Promise<Way[]>((resolve, reject) => {
    release = () => {
      direct ??= fetchAreaDirect(start, radius)
      direct.then(resolve, reject)
    }
  })
  const timer = window.setTimeout(release, DIRECT_AFTER_MS)
  const server = fetchRoadsComplete(start.lat, start.lon, radius, (pending) => {
    tell(`Wegen ophalen, nog ${String(pending)} gebied${pending === 1 ? '' : 'en'}…`)
    release()
  }).then((answer) => answer.ways)
  server.catch(() => {
    tell('Wegen ophalen via de server lukte niet, direct proberen…')
    release()
  })
  try {
    return await Promise.any([server, gate])
  } catch (error) {
    throw error instanceof AggregateError ? error.errors[error.errors.length - 1] : error
  } finally {
    window.clearTimeout(timer)
  }
}

interface KeptWays {
  center: LatLon
  radius: number
  at: number
  ways: Way[]
}
const KEEP_DAYS = 30
/** The middle of all starts shifts a little with every training; within this many metres the kept roads still do. */
const SAME_AREA = 500

/** The roads around home, kept on this device for a month: the map of new paths then opens at once, also without internet. */
export async function homeWays(center: LatLon, radius: number, tell: (status: string) => void): Promise<{ center: LatLon; ways: Way[] }> {
  const kept = await readCache<KeptWays>('home-ways')
  const usable = kept?.radius === radius && distance(kept.center.lat, kept.center.lon, center.lat, center.lon) < SAME_AREA ? kept : null
  if (usable && Date.now() - usable.at < KEEP_DAYS * 86_400_000) return usable
  try {
    const ways = await loadWays(center, radius, tell)
    if (ways.length) await writeCache('home-ways', { center: { ...center }, radius, at: Date.now(), ways } satisfies KeptWays)
    return { center, ways }
  } catch (error) {
    if (usable) return usable
    throw error
  }
}
