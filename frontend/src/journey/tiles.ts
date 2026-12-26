import { clamp, makeBuffer } from './gl'

/**
 * Streams the landscape: satellite pictures (Sentinel-2 cloudless 2016 by EOX, CC BY 4.0) on heights (Terrain Tiles by
 * Mapzen, hosted by AWS). Both are plain web mercator tiles; a satellite tile uses the height tile two zoom levels up.
 */
export const GRID = 64
const DEM_STEP = 2
const DEM_MAX = 12
const PARALLEL = 12
/** Low above the ground many small photos are needed; asking for fewer at a time keeps the servers of PDOK willing. */
const PARALLEL_PHOTOS = 8

export interface Tile {
  z: number
  x: number
  y: number
  key: string
  state: 'new' | 'loading' | 'ready' | 'failed'
  texture: WebGLTexture | null
  mesh: WebGLBuffer | null
  low: number
  high: number
  used: number
  born: number
  retryAt: number
}

export interface TileStore {
  get: (z: number, x: number, y: number) => Tile
  want: (tile: Tile, priority: number) => void
  /** Starts the most urgent downloads of this frame and drops what has not been seen for a while. */
  flush: (now: number, keep: number) => void
  /** Height in metres from the best loaded tile, or null. */
  height: (u: number, v: number) => number | null
  busy: () => number
  drop: () => void
}

/** The most recent aerial photo of the Netherlands: Beeldmateriaal Nederland via PDOK, CC BY 4.0. */
const aerialUrl = (z: number, x: number, y: number): string => `https://service.pdok.nl/hwh/luchtfotorgb/wmts/v1_0/Actueel_orthoHR/EPSG:3857/${z}/${x}/${y}.jpeg`
const AERIAL_FROM = 11
/** Outside the country a photo is plain white, which makes a very small file. */
const BLANK_BYTES = 2500
export const SATELLITE_MAX = 14
const satelliteUrl = (z: number, x: number, y: number): string => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${z}/${y}/${x}.jpg`
const heightUrl = (z: number, x: number, y: number): string => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`

async function picture(url: string, signal: AbortSignal): Promise<ImageBitmap> {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`Tile: ${response.status}`)
  return createImageBitmap(await response.blob())
}

/** An aerial photo where there is one, otherwise (abroad, far away) the satellite picture, enlarged when needed. */
async function aerial(z: number, x: number, y: number, signal: AbortSignal): Promise<ImageBitmap> {
  if (z >= AERIAL_FROM) {
    const response = await fetch(aerialUrl(z, x, y), { signal })
    // Too busy (429) or broken for a moment: that is a reason to try again later, not to settle for a coarse picture.
    if (response.status === 429 || response.status >= 500) throw new Error(`Tile: ${response.status}`)
    const blob = response.ok ? await response.blob() : null
    if (blob && blob.size > BLANK_BYTES) return createImageBitmap(blob)
  }
  const step = Math.max(0, z - SATELLITE_MAX)
  const whole = await picture(satelliteUrl(z - step, x >> step, y >> step), signal)
  if (step === 0) return whole
  const cells = 1 << step
  const size = 256 / cells
  const part = await createImageBitmap(whole, (x % cells) * size, (y % cells) * size, size, size, { resizeWidth: 256, resizeHeight: 256 })
  whole.close()
  return part
}

/** Bilinear height at a position in tile pixels. */
function sample(data: Float32Array, px: number, py: number): number {
  const x = clamp(px - 0.5, 0, 254.999)
  const y = clamp(py - 0.5, 0, 254.999)
  const i = Math.floor(x)
  const j = Math.floor(y)
  const at = (a: number, b: number): number => data[b * 256 + a] ?? 0
  const top = at(i, j) + (at(i + 1, j) - at(i, j)) * (x - i)
  const bottom = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * (x - i)
  return top + (bottom - top) * (y - j)
}

/** Grid positions and triangles shared by all tiles: the land itself plus a skirt that hides cracks between levels. */
export function makeGrid(gl: WebGLRenderingContext): { grid: WebGLBuffer; index: WebGLBuffer; count: number } {
  const position: number[] = []
  const index: number[] = []
  const n = GRID + 1
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) position.push(i / GRID, j / GRID, 0)
  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      const k = j * n + i
      index.push(k, k + n, k + 1, k + 1, k + n, k + n + 1)
    }
  }
  for (const edge of edges()) {
    const base = position.length / 3
    edge.forEach((k, i) => {
      position.push((k % n) / GRID, Math.floor(k / n) / GRID, 1)
      if (i > 0) index.push(edge[i - 1] ?? 0, base + i - 1, k, k, base + i - 1, base + i)
    })
  }
  return { grid: makeBuffer(gl, new Float32Array(position)), index: makeBuffer(gl, new Uint16Array(index), gl.ELEMENT_ARRAY_BUFFER), count: index.length }
}

function edges(): number[][] {
  const n = GRID + 1
  const row = (f: (i: number) => number): number[] => Array.from({ length: n }, (_, i) => f(i))
  return [row((i) => i), row((i) => (n - 1) * n + i), row((i) => i * n), row((i) => i * n + n - 1)]
}

export function makeTileStore(gl: WebGLRenderingContext, onHeights: () => void, photos = false): TileStore {
  const tiles = new Map<string, Tile>()
  const heights = new Map<string, { data: Float32Array | null; ready: Promise<Float32Array>; used: number }>()
  const abort = new AbortController()
  const anisotropy = gl.getExtension('EXT_texture_filter_anisotropic')
  const scratch = document.createElement('canvas')
  scratch.width = scratch.height = 256
  const pen = scratch.getContext('2d', { willReadFrequently: true })
  let queue: { tile: Tile; priority: number }[] = []
  let running = 0
  let clock = 0

  function loadHeights(z: number, x: number, y: number): Promise<Float32Array> {
    const key = `${z}/${x}/${y}`
    const known = heights.get(key)
    if (known) {
      known.used = clock
      return known.ready
    }
    const entry = {
      data: null as Float32Array | null,
      used: clock,
      ready: picture(heightUrl(z, x, y), abort.signal).then((image) => {
        const data = new Float32Array(256 * 256)
        if (pen) {
          pen.drawImage(image, 0, 0)
          const raw = pen.getImageData(0, 0, 256, 256).data
          for (let i = 0; i < data.length; i++) {
            const metres = (raw[i * 4] ?? 0) * 256 + (raw[i * 4 + 1] ?? 0) + (raw[i * 4 + 2] ?? 0) / 256 - 32768
            data[i] = Math.max(-6, metres)
          }
        }
        image.close()
        entry.data = data
        onHeights()
        return data
      }),
    }
    entry.ready.catch(() => heights.delete(key))
    heights.set(key, entry)
    return entry.ready
  }

  function buildMesh(tile: Tile, data: Float32Array, step: number): void {
    const cells = 1 << step
    const size = 256 / cells
    const left = (tile.x % cells) * size
    const top = (tile.y % cells) * size
    const n = GRID + 1
    const h = new Float32Array(n * n)
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] = sample(data, left + (i / GRID) * size, top + (j / GRID) * size)
    const latitude = Math.atan(Math.sinh(Math.PI * (1 - (2 * (tile.y + 0.5)) / 2 ** tile.z)))
    const cell = (40075016 * Math.cos(latitude)) / 2 ** tile.z / GRID
    const out: number[] = []
    const push = (k: number): void => {
      const i = k % n
      const j = (k - i) / n
      const at = (a: number, b: number): number => h[clamp(b, 0, n - 1) * n + clamp(a, 0, n - 1)] ?? 0
      const across = i === 0 || i === n - 1 ? cell : 2 * cell
      const down = j === 0 || j === n - 1 ? cell : 2 * cell
      out.push(at(i, j), (at(i + 1, j) - at(i - 1, j)) / across, (at(i, j + 1) - at(i, j - 1)) / down)
    }
    for (let k = 0; k < n * n; k++) push(k)
    for (const edge of edges()) edge.forEach(push)
    let low = Infinity
    let high = -Infinity
    for (const value of h) {
      low = Math.min(low, value)
      high = Math.max(high, value)
    }
    tile.low = low
    tile.high = high
    tile.mesh = makeBuffer(gl, new Float32Array(out))
  }

  async function load(tile: Tile): Promise<void> {
    tile.state = 'loading'
    running += 1
    try {
      const hz = clamp(tile.z - DEM_STEP, 0, DEM_MAX)
      const step = tile.z - hz
      const [image, data] = await Promise.all([photos ? aerial(tile.z, tile.x, tile.y, abort.signal) : picture(satelliteUrl(tile.z, tile.x, tile.y), abort.signal), loadHeights(hz, tile.x >> step, tile.y >> step)])
      if (abort.signal.aborted) return
      const texture = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image)
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      if (anisotropy) gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, 4)
      image.close()
      tile.texture = texture
      buildMesh(tile, data, step)
      tile.state = 'ready'
      tile.born = clock
    } catch {
      tile.state = 'failed'
      tile.retryAt = clock + 8
    } finally {
      running -= 1
    }
  }

  function release(tile: Tile): void {
    if (tile.texture) gl.deleteTexture(tile.texture)
    if (tile.mesh) gl.deleteBuffer(tile.mesh)
    tiles.delete(tile.key)
  }

  return {
    get(z, x, y) {
      const side = 2 ** z
      const column = ((x % side) + side) % side
      const key = `${z}/${column}/${y}`
      let tile = tiles.get(key)
      if (!tile) {
        tile = { z, x: column, y, key, state: 'new', texture: null, mesh: null, low: 0, high: 0, used: clock, born: 0, retryAt: 0 }
        tiles.set(key, tile)
      }
      tile.used = clock
      return tile
    },
    want(tile, priority) {
      if (tile.state === 'new' || (tile.state === 'failed' && clock > tile.retryAt)) queue.push({ tile, priority })
    },
    flush(now, keep) {
      clock = now
      queue.sort((a, b) => a.priority - b.priority)
      for (const { tile } of queue) {
        if (running >= (photos ? PARALLEL_PHOTOS : PARALLEL)) break
        if (tile.state === 'new' || tile.state === 'failed') void load(tile)
      }
      queue = []
      if (tiles.size > keep) {
        const old = [...tiles.values()].filter((tile) => tile.state !== 'loading' && tile.used < now - 1).sort((a, b) => a.used - b.used)
        for (const tile of old.slice(0, tiles.size - keep)) release(tile)
      }
      if (heights.size > 48) {
        for (const [key, entry] of heights) if (entry.data && entry.used < now - 20 && heights.size > 32) heights.delete(key)
      }
    },
    height(u, v) {
      for (let z = DEM_MAX; z >= 3; z--) {
        const x = u * 2 ** z
        const y = v * 2 ** z
        const entry = heights.get(`${z}/${Math.floor(x)}/${Math.floor(y)}`)
        if (!entry?.data) continue
        entry.used = clock
        return sample(entry.data, (x % 1) * 256, (y % 1) * 256)
      }
      return null
    },
    busy: () => running + queue.length,
    drop() {
      abort.abort()
      for (const tile of [...tiles.values()]) release(tile)
      heights.clear()
    },
  }
}
