/** Small WebGL toolkit for the year map: programs, buffers, matrices. */
export type Vec3 = [number, number, number]
export type Mat4 = Float32Array

export interface Program {
  use: () => void
  attribute: (name: string) => number
  uniform: (name: string) => WebGLUniformLocation | null
}

export function makeProgram(gl: WebGLRenderingContext, vertex: string, fragment: string): Program {
  const program = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)
    if (!shader) throw new Error('WebGL shader unavailable')
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader error')
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'Program error')
  const uniforms = new Map<string, WebGLUniformLocation | null>()
  const attributes = new Map<string, number>()
  return {
    use: () => {
      gl.useProgram(program)
    },
    attribute: (name) => {
      const known = attributes.get(name) ?? gl.getAttribLocation(program, name)
      attributes.set(name, known)
      return known
    },
    uniform: (name) => {
      if (!uniforms.has(name)) uniforms.set(name, gl.getUniformLocation(program, name))
      return uniforms.get(name) ?? null
    },
  }
}

export function makeBuffer(gl: WebGLRenderingContext, data: Float32Array | Uint16Array, target: number = gl.ARRAY_BUFFER): WebGLBuffer {
  const buffer = gl.createBuffer()
  gl.bindBuffer(target, buffer)
  gl.bufferData(target, data, gl.STATIC_DRAW)
  return buffer
}

/** Binds float attributes; every attribute that is not listed is switched off, so passes cannot disturb each other. */
export function bindAttributes(gl: WebGLRenderingContext, program: Program, list: [name: string, buffer: WebGLBuffer, size: number][]): void {
  for (let i = 0; i < 6; i++) gl.disableVertexAttribArray(i)
  for (const [name, buffer, size] of list) {
    const location = program.attribute(name)
    if (location < 0) continue
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.enableVertexAttribArray(location)
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0)
  }
}

export const subtract = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const normalize = (a: Vec3): Vec3 => {
  const length = Math.hypot(...a) || 1
  return [a[0] / length, a[1] / length, a[2] / length]
}
export const clamp = (value: number, low = 0, high = 1): number => Math.min(high, Math.max(low, value))
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
export const ease = (t: number): number => {
  const x = clamp(t)
  return x * x * x * (x * (x * 6 - 15) + 10)
}

export interface Camera {
  eye: Vec3
  matrix: Mat4
  /** Camera axes, for the sky behind the land. */
  right: Vec3
  up: Vec3
  forward: Vec3
  tan: number
  aspect: number
  shift: number
}

/** `shift` moves the picture up (in half screen heights), so the subject stays clear of the panel at the bottom. */
export function makeCamera(eye: Vec3, target: Vec3, fov: number, aspect: number, shift: number, near: number, far: number): Camera {
  const back = normalize(subtract(eye, target))
  const right = normalize(cross([0, 1, 0], back))
  const up = cross(back, right)
  const tan = Math.tan(fov / 2)
  const f = 1 / tan
  const rows = [right, up, back].map((axis) => [...axis, -dot(axis, eye)])
  const matrix = new Float32Array(16)
  const a = (far + near) / (near - far)
  const b = (2 * far * near) / (near - far)
  for (let column = 0; column < 4; column++) {
    const x = rows[0]?.[column] ?? 0
    const y = rows[1]?.[column] ?? 0
    const z = rows[2]?.[column] ?? 0
    matrix[column * 4] = (x * f) / aspect
    matrix[column * 4 + 1] = y * f - z * shift
    matrix[column * 4 + 2] = z * a + (column === 3 ? b : 0)
    matrix[column * 4 + 3] = -z
  }
  return { eye, matrix, right, up, forward: [-back[0], -back[1], -back[2]], tan, aspect, shift }
}

/** Screen position (0..1 from the top left) and depth; depth is 0 or less behind the camera. */
export function project(m: Mat4, p: Vec3): { x: number; y: number; depth: number } {
  const row = (i: number): number => (m[i] ?? 0) * p[0] + (m[i + 4] ?? 0) * p[1] + (m[i + 8] ?? 0) * p[2] + (m[i + 12] ?? 0)
  const w = row(3)
  return { x: (row(0) / w + 1) / 2, y: (1 - row(1) / w) / 2, depth: w }
}

/** Ribbon with a constant width on screen; every point is stored twice with a second point that gives the direction. */
export interface Ribbon {
  p: WebGLBuffer
  q: WebGLBuffer
  s: WebGLBuffer
  count: number
}

export function makeRibbon(gl: WebGLRenderingContext, points: Vec3[]): Ribbon {
  const p: number[] = []
  const q: number[] = []
  const s: number[] = []
  points.forEach((point, i) => {
    const before = points[i - 1] ?? point
    const after = points[i + 1] ?? point
    // Along the line on both sides of the point, so a bend keeps its width.
    const next = [point[0] + (after[0] - before[0]) / 2, point[1] + (after[1] - before[1]) / 2, point[2] + (after[2] - before[2]) / 2]
    for (const side of [-1, 1]) {
      p.push(...point)
      q.push(...next)
      s.push(i / Math.max(1, points.length - 1), side)
    }
  })
  return { p: makeBuffer(gl, new Float32Array(p)), q: makeBuffer(gl, new Float32Array(q)), s: makeBuffer(gl, new Float32Array(s)), count: p.length / 3 }
}

export function dropRibbon(gl: WebGLRenderingContext, ribbon: Ribbon): void {
  for (const buffer of [ribbon.p, ribbon.q, ribbon.s]) gl.deleteBuffer(buffer)
}
