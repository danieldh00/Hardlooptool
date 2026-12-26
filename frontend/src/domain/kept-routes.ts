import { dropCache, readCache, writeCache } from './device-cache'
import { type LatLon, type Route, worldPx } from './routeplan'
import type { SessionRoute } from './session-route'

/**
 * Routes saved on this device together with the map around them, to follow without internet. The map is the BRT-A of the
 * Kadaster (PDOK, CC BY 4.0): OpenStreetMap does not allow its tiles to be kept for later. Like the start point, a saved
 * route stays on this device.
 */
export interface KeptRoute {
  id: string
  name: string
  savedAt: number
  route: Route | SessionRoute
  /** False when a part of the map could not be fetched. */
  whole: boolean
}
/** Pictures as data URLs, by `zoom/x/y`. */
export type KeptTiles = Record<string, string>

const LIST = 'routes'
const mapKey = (id: string): string => `map:${id}`
const tileUrl = (key: string): string => `https://service.pdok.nl/brt/achtergrondkaart/wmts/v2_0/standaard/EPSG:3857/${key}.png`

/** The `zoom/x/y` in the address of an OpenStreetMap tile. */
export const tileKey = (url: string): string => url.slice(0, -'.png'.length).split('/').slice(-3).join('/')

const FROM_ZOOM = 10
export const KEPT_ZOOM = 16
/** Up to here the whole surroundings are kept, from here only a strip along the route. */
const AREA_ZOOM = 14
const STRIP_PX = 260
/** About 10 MB. A longer route does without the closest zoom level. */
const MAX_TILES = 700
const PARALLEL = 6

export function tilesAround(points: LatLon[]): string[] {
  const out: string[] = []
  for (let zoom = FROM_ZOOM; zoom <= KEPT_ZOOM; zoom++) {
    const level = new Set<string>()
    const add = (left: number, top: number, right: number, bottom: number): void => {
      for (let x = Math.floor(left / 256); x <= Math.floor(right / 256); x++) for (let y = Math.floor(top / 256); y <= Math.floor(bottom / 256); y++) level.add(`${String(zoom)}/${String(x)}/${String(y)}`)
    }
    const spots = points.map((point) => worldPx(point.lat, point.lon, zoom))
    if (zoom <= AREA_ZOOM) {
      const xs = spots.map((spot) => spot.x)
      const ys = spots.map((spot) => spot.y)
      add(Math.min(...xs) - STRIP_PX, Math.min(...ys) - STRIP_PX, Math.max(...xs) + STRIP_PX, Math.max(...ys) + STRIP_PX)
    } else {
      spots.forEach((spot, i) => {
        const before = spots[i - 1] ?? spot
        const steps = Math.max(1, Math.ceil(Math.hypot(spot.x - before.x, spot.y - before.y) / 128))
        for (let k = 1; k <= steps; k++) {
          const x = before.x + ((spot.x - before.x) * k) / steps
          const y = before.y + ((spot.y - before.y) * k) / steps
          add(x - STRIP_PX, y - STRIP_PX, x + STRIP_PX, y + STRIP_PX)
        }
      })
    }
    if (out.length + level.size > MAX_TILES) break
    out.push(...level)
  }
  return out
}

const asDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => { resolve(reader.result as string) }
    reader.onerror = () => { reject(new Error('Tile unreadable')) }
    reader.readAsDataURL(blob)
  })

/** Fetches the tiles that are not in `known` yet. Missing ones are left out. */
async function fetchTiles(keys: string[], known: KeptTiles, onProgress: (done: number, total: number) => void): Promise<KeptTiles> {
  const tiles: KeptTiles = {}
  const queue = [...keys]
  let done = 0
  const work = async (): Promise<void> => {
    for (let key = queue.shift(); key !== undefined; key = queue.shift()) {
      try {
        const have = known[key]
        if (have) tiles[key] = have
        else {
          const response = await fetch(tileUrl(key))
          if (response.ok) tiles[key] = await asDataUrl(await response.blob())
        }
      } catch {
        /* counted as missing by the caller */
      }
      onProgress(++done, keys.length)
    }
  }
  await Promise.all(Array.from({ length: PARALLEL }, work))
  return tiles
}

export const keptRoutes = async (): Promise<KeptRoute[]> => (await readCache<KeptRoute[]>(LIST)) ?? []
export const keptTiles = (id: string): Promise<KeptTiles | null> => readCache<KeptTiles>(mapKey(id))

/**
 * Saves a route and its map; the same id replaces what was there. The route goes first, so it is safe when the map fails
 * halfway. Null when this device cannot store it.
 */
export async function keepRoute(id: string, name: string, route: Route | SessionRoute, onProgress: (done: number, total: number) => void = () => undefined): Promise<KeptRoute | null> {
  // Read again right before writing: fetching the map takes a while, and another route can be saved or removed meanwhile.
  const put = async (entry: KeptRoute): Promise<boolean> => writeCache(LIST, [entry, ...(await keptRoutes()).filter((item) => item.id !== id)])
  const entry: KeptRoute = { id, name, savedAt: Date.now(), route, whole: false }
  if (!(await put(entry))) return null
  const keys = tilesAround(route.points)
  const tiles = await fetchTiles(keys, (await keptTiles(id)) ?? {}, onProgress)
  if (!(await keptRoutes()).some((item) => item.id === id)) return entry
  const stored = await writeCache(mapKey(id), tiles)
  const whole = { ...entry, whole: stored && keys.every((key) => key in tiles) }
  await put(whole)
  return whole
}

export async function forgetRoute(id: string): Promise<void> {
  await writeCache(LIST, (await keptRoutes()).filter((item) => item.id !== id))
  await dropCache(mapKey(id))
}
