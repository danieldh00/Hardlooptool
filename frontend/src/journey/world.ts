import { bindAttributes, clamp, dropRibbon, ease, lerp, makeBuffer, makeCamera, makeProgram, makeRibbon, normalize, project, type Camera, type Ribbon, type Vec3 } from './gl'
import globeImage from './globe.jpg'
import { along, type JourneyLine, type JourneyRoute } from './routes'
import * as shaders from './shaders'
import { makeGrid, makeTileStore, SATELLITE_MAX, type Tile } from './tiles'

/**
 * The year map: flies over the real landscape of a route, and shows the earth to choose one.
 * Units are kilometres around the point the camera looks at, so numbers stay small anywhere on earth.
 */
const EARTH_KM = 40075.016
const PHOTO_MAX = 18
const FOV = 0.82

export interface WorldLabel {
  x: number
  y: number
  visible: boolean
}

export interface World {
  setRoute: (route: Pick<JourneyRoute, 'km' | 'high' | 'low'>, line: JourneyLine) => void
  setGlobeRoutes: (routes: JourneyRoute[]) => void
  resize: (width: number, height: number, scale: number) => void
  drawLand: (view: LandView, dt: number) => void
  drawGlobe: (view: GlobeView, dt: number) => void
  /** Screen position (CSS pixels) of a point on the route, after drawLand. */
  label: (f: number) => WorldLabel
  loading: () => number
  drop: () => void
}

export interface LandView {
  /** Where the camera looks (0..1 along the route) and how far the user got. */
  at: number
  /** Looks here instead of at the route: mercator position (0..1). */
  look?: { u: number; v: number }
  now: number
  yaw: number
  pitch: number
  /** Distance from the camera to the route in kilometres. */
  distance: number
  /** Part of the screen height at the bottom that is covered by the panel. */
  covered: number
}

export interface GlobeView {
  longitude: number
  latitude: number
  distance: number
  picked: string
  covered: number
}

function makePrograms(gl: WebGLRenderingContext) {
  try {
    return {
      sky: makeProgram(gl, shaders.SKY_VERTEX, shaders.SKY_FRAGMENT),
      land: makeProgram(gl, shaders.LAND_VERTEX, shaders.LAND_FRAGMENT),
      line: makeProgram(gl, shaders.LINE_VERTEX, shaders.LINE_FRAGMENT),
      beam: makeProgram(gl, shaders.BEAM_VERTEX, shaders.BEAM_FRAGMENT),
      space: makeProgram(gl, shaders.SKY_VERTEX, shaders.SPACE_FRAGMENT),
      globe: makeProgram(gl, shaders.GLOBE_VERTEX, shaders.GLOBE_FRAGMENT),
      arc: makeProgram(gl, shaders.ARC_VERTEX, shaders.ARC_FRAGMENT),
    }
  } catch {
    return null
  }
}

/** With `photos` the camera can go low: aerial photos where they exist, and hills in their real proportion. */
export function createWorld(canvas: HTMLCanvasElement, small: boolean, photos = false): World | null {
  const maxZoom = photos ? PHOTO_MAX : SATELLITE_MAX
  const context = canvas.getContext('webgl', { alpha: false, antialias: true, powerPreference: 'high-performance' })
  if (!context) return null
  const gl = context
  const made = makePrograms(gl)
  // Too old or too busy for these shaders: the screen then says so, instead of stopping halfway.
  if (!made) return null
  const programs = made
  const quad = makeBuffer(gl, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]))
  const mesh = makeGrid(gl)
  const onHeights = (): void => {
    settle = photos
  }
  let store = makeTileStore(gl, onHeights, photos)
  let width = 1
  let height = 1
  let scale = 1
  let time = 0
  let settle = false
  let route: Pick<JourneyRoute, 'km' | 'high' | 'low'> | null = null
  let line: JourneyLine | null = null
  let ribbon: Ribbon | null = null
  let rise = 1.4
  let middle: [number, number] = [0, 0]
  let camera: Camera | null = null
  let ground = 0
  let focus = { u: 0, v: 0, km: 1, haze: 100 }
  const sphere = makeSphere()
  const arcs = new Map<string, Ribbon>()
  const earth = gl.createTexture()
  let earthReady = false

  function makeSphere(): { a: WebGLBuffer; index: WebGLBuffer; count: number } {
    const a: number[] = []
    const index: number[] = []
    const across = 96
    const down = 64
    for (let j = 0; j <= down; j++) for (let i = 0; i <= across; i++) a.push(i / across, j / down)
    for (let j = 0; j < down; j++) {
      for (let i = 0; i < across; i++) {
        const k = j * (across + 1) + i
        index.push(k, k + 1, k + across + 1, k + 1, k + across + 2, k + across + 1)
      }
    }
    return { a: makeBuffer(gl, new Float32Array(a)), index: makeBuffer(gl, new Uint16Array(index), gl.ELEMENT_ARRAY_BUFFER), count: index.length }
  }

  function loadEarth(): void {
    const image = new Image()
    image.onload = () => {
      gl.bindTexture(gl.TEXTURE_2D, earth)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      earthReady = true
    }
    image.src = globeImage
  }

  /** From mercator position and metres to kilometres around the camera target. */
  const local = (u: number, v: number, metres: number): Vec3 => {
    const x = (u - focus.u) * EARTH_KM * focus.km
    const z = (v - focus.v) * EARTH_KM * focus.km
    return [x, (metres * rise) / 1000 - (x * x + z * z) / 12742, z]
  }

  function drawSky(cam: Camera, program = programs.sky): void {
    program.use()
    bindAttributes(gl, program, [['a', quad, 2]])
    gl.uniform3fv(program.uniform('right'), cam.right)
    gl.uniform3fv(program.uniform('up'), cam.up)
    gl.uniform3fv(program.uniform('forward'), cam.forward)
    gl.uniform3f(program.uniform('lens'), cam.tan, cam.aspect, cam.shift)
    gl.uniform3fv(program.uniform('eye'), cam.eye)
    gl.uniform3fv(program.uniform('sun'), sunlight())
    gl.uniform1f(program.uniform('t'), time)
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.BLEND)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  /** The satellite pictures are taken in the morning, so the light comes from the same side: south-east, or north-east down under. */
  const sunlight = (): Vec3 => normalize([0.72, 0.42, focus.v > 0.5 ? -0.55 : 0.55])

  function selectTiles(cam: Camera, haze: number): Tile[] {
    const picked: Tile[] = []
    const sharp = (small ? 2.6 : 3) * (photos ? 1.5 : 1) * clamp(height / 1500, 0.7, 1.2)
    const box = (tile: Tile, low: number, high: number): { distance: number; size: number; seen: boolean } => {
      const size = (EARTH_KM * focus.km) / 2 ** tile.z
      const x = (tile.x / 2 ** tile.z - focus.u) * EARTH_KM * focus.km
      const z = (tile.y / 2 ** tile.z - focus.v) * EARTH_KM * focus.km
      const dx = Math.max(x - cam.eye[0], 0, cam.eye[0] - x - size)
      const dz = Math.max(z - cam.eye[2], 0, cam.eye[2] - z - size)
      const top = (high * rise) / 1000
      const distance = Math.hypot(dx, dz, Math.max(0, cam.eye[1] - top))
      let left = 0
      let right = 0
      let above = 0
      let below = 0
      let behind = 0
      const m = cam.matrix
      const sunk = (dx * dx + dz * dz) / 12742 + (size * size) / 6000
      for (let i = 0; i < 8; i++) {
        const px = x + (i & 1) * size
        const pz = z + ((i >> 1) & 1) * size
        const py = i & 4 ? top : (low * rise) / 1000 - sunk - 0.2
        const cx = (m[0] ?? 0) * px + (m[4] ?? 0) * py + (m[8] ?? 0) * pz + (m[12] ?? 0)
        const cy = (m[1] ?? 0) * px + (m[5] ?? 0) * py + (m[9] ?? 0) * pz + (m[13] ?? 0)
        const cw = (m[3] ?? 0) * px + (m[7] ?? 0) * py + (m[11] ?? 0) * pz + (m[15] ?? 0)
        if (cx < -cw) left++
        if (cx > cw) right++
        if (cy < -cw) below++
        if (cy > cw) above++
        if (cw < 0) behind++
      }
      return { distance, size, seen: ![left, right, above, below, behind].includes(8) }
    }
    const visit = (tile: Tile, low: number, high: number, draw: boolean): void => {
      const ready = tile.state === 'ready'
      const own = ready ? ([tile.low, tile.high] as const) : ([low, high] as const)
      const { distance, size, seen } = box(tile, own[0], own[1])
      if (!seen || distance > haze * 3.2) return
      if (!ready) store.want(tile, tile.z * 2 + distance / size)
      if (tile.z >= maxZoom || distance > size * sharp) {
        if (draw && ready) picked.push(tile)
        return
      }
      const children = [0, 1, 2, 3].map((i) => store.get(tile.z + 1, tile.x * 2 + (i & 1), tile.y * 2 + (i >> 1)))
      const whole = children.every((child) => {
        if (child.state === 'ready') return true
        const there = box(child, own[0], own[1])
        return !there.seen || there.distance > haze * 3.2
      })
      if (draw && ready && !whole) picked.push(tile)
      for (const child of children) visit(child, own[0], own[1], draw && (whole || !ready))
    }
    const z = 5
    const cx = Math.floor(focus.u * 2 ** z)
    const cy = Math.floor(focus.v * 2 ** z)
    for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) visit(store.get(z, x, y), 0, 4500, true)
    return picked
  }

  function drawTiles(cam: Camera, tiles: Tile[], here: Vec3, ring: number): void {
    const p = programs.land
    p.use()
    gl.enable(gl.DEPTH_TEST)
    gl.depthMask(true)
    gl.disable(gl.BLEND)
    gl.uniformMatrix4fv(p.uniform('m'), false, cam.matrix)
    gl.uniform3fv(p.uniform('sun'), sunlight())
    gl.uniform3fv(p.uniform('eye'), cam.eye)
    gl.uniform3fv(p.uniform('here'), here)
    gl.uniform1f(p.uniform('ring'), ring)
    gl.uniform1f(p.uniform('t'), time)
    gl.uniform1f(p.uniform('haze'), focus.haze)
    gl.uniform1f(p.uniform('rise'), rise)
    gl.uniform1f(p.uniform('photo'), photos ? 1 : 0)
    gl.uniform1i(p.uniform('map'), 0)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.index)
    bindAttributes(gl, p, [['g', mesh.grid, 3]])
    const heights = p.attribute('h')
    gl.enableVertexAttribArray(heights)
    for (const tile of tiles) {
      const size = (EARTH_KM * focus.km) / 2 ** tile.z
      gl.uniform3f(p.uniform('box'), (tile.x / 2 ** tile.z - focus.u) * EARTH_KM * focus.km, (tile.y / 2 ** tile.z - focus.v) * EARTH_KM * focus.km, size)
      gl.bindTexture(gl.TEXTURE_2D, tile.texture)
      gl.bindBuffer(gl.ARRAY_BUFFER, tile.mesh)
      gl.vertexAttribPointer(heights, 3, gl.FLOAT, false, 0, 0)
      gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0)
    }
  }

  function drawRoute(cam: Camera, now: number, distance: number): void {
    if (!ribbon || !route) return
    const p = programs.line
    p.use()
    bindAttributes(gl, p, [['p', ribbon.p, 3], ['q', ribbon.q, 3], ['s', ribbon.s, 2]])
    gl.uniformMatrix4fv(p.uniform('m'), false, cam.matrix)
    gl.uniform3f(p.uniform('offset'), (middle[0] - focus.u) * EARTH_KM, 0, (middle[1] - focus.v) * EARTH_KM)
    gl.uniform3f(p.uniform('size'), focus.km, rise, distance * 0.004)
    gl.uniform3fv(p.uniform('eye'), cam.eye)
    gl.uniform2f(p.uniform('screen'), width, height)
    gl.uniform1f(p.uniform('wide'), (small ? 11 : 13) * scale)
    gl.uniform1f(p.uniform('near_'), distance)
    gl.uniform1f(p.uniform('at'), now)
    gl.uniform1f(p.uniform('t'), time)
    gl.uniform1f(p.uniform('total'), route.km)
    gl.uniform1f(p.uniform('haze'), focus.haze)
    gl.uniform1f(p.uniform('edge'), Math.max(photos ? 0.02 : 0.3, distance * 0.07))
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.depthMask(false)
    // First faintly through the mountains, then in full where it is in sight.
    gl.disable(gl.DEPTH_TEST)
    gl.uniform1f(p.uniform('alpha'), 0.22)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, ribbon.count)
    gl.enable(gl.DEPTH_TEST)
    gl.uniform1f(p.uniform('alpha'), 1)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, ribbon.count)
  }

  function drawBeam(cam: Camera, here: Vec3, distance: number): void {
    const p = programs.beam
    p.use()
    bindAttributes(gl, p, [['a', quad, 2]])
    gl.uniformMatrix4fv(p.uniform('m'), false, cam.matrix)
    gl.uniform3fv(p.uniform('base'), here)
    gl.uniform3fv(p.uniform('right'), cam.right)
    gl.uniform2f(p.uniform('beam'), distance * 0.04, distance * 0.27)
    gl.uniform1f(p.uniform('t'), time)
    gl.uniform1f(p.uniform('show'), 1)
    gl.blendFunc(gl.ONE, gl.ONE)
    gl.disable(gl.DEPTH_TEST)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  const onLine = (f: number): Vec3 | null => {
    if (!line) return null
    const u = along(line.u, f)
    const v = along(line.v, f)
    return local(u, v, store.height(u, v) ?? along(line.h, f))
  }

  function lay(points: JourneyLine): void {
    if (ribbon) dropRibbon(gl, ribbon)
    // From low above the ground a watch that measures some metres off would put the line in the air or under the grass.
    const metres = (u: number, v: number, i: number): number => (photos ? store.height(u, v) : null) ?? points.h[i] ?? 0
    ribbon = makeRibbon(gl, Array.from(points.u, (u, i): Vec3 => [(u - middle[0]) * EARTH_KM, metres(u, points.v[i] ?? 0, i), ((points.v[i] ?? 0) - middle[1]) * EARTH_KM]))
  }

  if (!photos) loadEarth()
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)

  return {
    setRoute(next, points) {
      route = next
      line = points
      const relief = next.high - next.low
      rise = photos ? 1.2 : clamp(1.1 + 520 / (relief + 260), 1.2, 2.6)
      const half = points.count >> 1
      middle = [points.u[half] ?? 0, points.v[half] ?? 0]
      lay(points)
      ground = Number.NaN
    },
    setGlobeRoutes(routes) {
      for (const item of routes) {
        if (arcs.has(item.id)) continue
        arcs.set(item.id, makeRibbon(gl, item.globe.map(([lon, lat]) => onGlobe(lon, lat, 1.004))))
      }
    },
    resize(w, h, s) {
      const nextWidth = Math.max(1, Math.round(w * s))
      const nextHeight = Math.max(1, Math.round(h * s))
      if (canvas.width !== nextWidth) canvas.width = nextWidth
      if (canvas.height !== nextHeight) canvas.height = nextHeight
      width = nextWidth
      height = nextHeight
      scale = s
    },
    drawLand(view, dt) {
      time += dt
      gl.viewport(0, 0, width, height)
      gl.clear(gl.DEPTH_BUFFER_BIT)
      if (!line || !route) return
      if (settle) {
        settle = false
        lay(line)
      }
      const u = view.look?.u ?? along(line.u, view.at)
      const v = view.look?.v ?? along(line.v, view.at)
      const latitude = Math.atan(Math.sinh(Math.PI * (1 - 2 * v)))
      focus = { u, v, km: Math.cos(latitude), haze: Math.max(photos ? 14 : 60, view.distance * 6) }
      const metres = store.height(u, v) ?? along(line.h, view.at)
      ground = Number.isNaN(ground) ? metres : lerp(ground, metres, 1 - Math.exp(-dt * 4))
      const target: Vec3 = [0, (ground * rise) / 1000, 0]
      const flat = Math.cos(view.pitch) * view.distance
      const eye: Vec3 = [Math.sin(view.yaw) * flat, target[1] + Math.sin(view.pitch) * view.distance, Math.cos(view.yaw) * flat]
      const below = store.height(u + eye[0] / EARTH_KM / focus.km, v + eye[2] / EARTH_KM / focus.km)
      if (below !== null) eye[1] = Math.max(eye[1], (below * rise) / 1000 + view.distance * 0.08)
      const fov = width > height ? FOV * 0.8 : FOV
      camera = makeCamera(eye, target, fov, width / height, view.covered * 0.85, view.distance * 0.02, focus.haze * 4)
      const here = onLine(view.now) ?? target
      drawSky(camera)
      const tiles = selectTiles(camera, focus.haze)
      drawTiles(camera, tiles, here, view.distance * 0.16)
      drawRoute(camera, view.now, view.distance)
      drawBeam(camera, here, view.distance)
      gl.depthMask(true)
      store.flush(time, small ? 150 : 260)
    },
    drawGlobe(view, dt) {
      time += dt
      gl.viewport(0, 0, width, height)
      gl.clear(gl.DEPTH_BUFFER_BIT)
      const eye = onGlobe(view.longitude, view.latitude, view.distance)
      const cam = makeCamera(eye, [0, 0, 0], 0.62, width / height, view.covered * 0.85, 0.05, 20)
      drawSky(cam, programs.space)
      if (!earthReady) return
      const p = programs.globe
      p.use()
      gl.enable(gl.DEPTH_TEST)
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, sphere.index)
      bindAttributes(gl, p, [['a', sphere.a, 2]])
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, earth)
      gl.uniform1i(p.uniform('map'), 0)
      gl.uniformMatrix4fv(p.uniform('m'), false, cam.matrix)
      gl.uniform3fv(p.uniform('eye'), eye)
      gl.uniform1f(p.uniform('t'), time)
      gl.drawElements(gl.TRIANGLES, sphere.count, gl.UNSIGNED_SHORT, 0)
      const a = programs.arc
      a.use()
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      gl.uniformMatrix4fv(a.uniform('m'), false, cam.matrix)
      gl.uniform2f(a.uniform('screen'), width, height)
      gl.uniform1f(a.uniform('t'), time)
      for (const [id, arc] of arcs) {
        const on = id === view.picked
        gl.uniform1f(a.uniform('on'), on ? 1 : 0)
        gl.uniform1f(a.uniform('wide'), (on ? 11 : 3) * scale)
        bindAttributes(gl, a, [['p', arc.p, 3], ['q', arc.q, 3], ['s', arc.s, 2]])
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, arc.count)
      }
    },
    label(f) {
      const p = onLine(f)
      if (!p || !camera) return { x: 0, y: 0, visible: false }
      const at = project(camera.matrix, p)
      return { x: (at.x * width) / scale, y: (at.y * height) / scale, visible: at.depth > 0 && at.depth < focus.haze * 0.9 }
    },
    loading: () => store.busy(),
    drop() {
      store.drop()
      store = makeTileStore(gl, onHeights, photos)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}

function onGlobe(longitude: number, latitude: number, radius: number): Vec3 {
  const a = (longitude * Math.PI) / 180
  const b = (latitude * Math.PI) / 180
  return [Math.cos(b) * Math.sin(a) * radius, Math.sin(b) * radius, Math.cos(b) * Math.cos(a) * radius]
}

/** Camera heading (yaw) that looks along the route at f, over a stretch of `span` kilometres. */
export function headingAt(line: JourneyLine, f: number, span: number, km: number): number {
  const reach = clamp(span / km / 2, 0.002, 0.2)
  const a = clamp(f - reach, 0, 1 - 2 * reach)
  const b = a + 2 * reach
  return Math.atan2(along(line.u, a) - along(line.u, b), along(line.v, a) - along(line.v, b))
}

export { clamp, ease, lerp }
