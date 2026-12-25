/* Scene engine: one jointed athlete, six sports, six landscapes. Everything is drawn, nothing is an image. */
const TAU = Math.PI * 2,
  D = Math.PI / 180
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v)
const lerp = (a, b, t) => a + (b - a) * t
const smooth = (t) => {
  t = clamp(t)
  return t * t * (3 - 2 * t)
}
const back = (t) => {
  t = clamp(t)
  const c = 1.5
  return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2
}
const hash = (n) => {
  const s = Math.sin(n * 127.1 + 11.7) * 43758.5453
  return s - Math.floor(s)
}
const noise = (x) => {
  const i = Math.floor(x),
    f = x - i
  return lerp(hash(i), hash(i + 1), f * f * (3 - 2 * f))
}

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
const css = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`
const mix = (a, b, t) => [0, 1, 2].map((i) => lerp(a[i], b[i], t))
const BLACK = [8, 14, 28],
  WHITE = [255, 250, 238]

const SPORTS = [
  {
    id: 'run',
    name: 'Hardlopen',
    zoom: 1,
    rate: [1.3, 1.5],
    stride: 3,
    speed: (I) => gait(I).v,
    pal: {
      s0: '#ec6a32',
      s1: '#ffa65c',
      s2: '#ffe3a8',
      sun: '#ffe08a',
      h0: '#c6b46c',
      h1: '#6f9c5a',
      h2: '#346a4b',
      g: '#1b4236',
      d: '#0b1a2e',
      path: '#d9a86c',
      acc: '#3ddc84',
      on: '#04240f',
      ink: '#3a1a08',
      title: '#fff1d6',
      kit: '#fff4dc',
      kit2: '#e4412f',
    },
  },
  {
    id: 'ride',
    name: 'Fietsen',
    zoom: 0.92,
    rate: [1.1, 1.55],
    stride: 5.4,
    pal: {
      s0: '#0fa3c4',
      s1: '#5fd0d3',
      s2: '#e2f7d9',
      sun: '#fffbe0',
      h0: '#94d6b2',
      h1: '#3fa67c',
      h2: '#17745f',
      g: '#123f4a',
      d: '#08252f',
      path: '#46606b',
      acc: '#ffdc2e',
      on: '#10262c',
      ink: '#06303c',
      title: '#ffffff',
      kit: '#ffdc2e',
      kit2: '#122f3a',
    },
  },
  {
    id: 'swim',
    name: 'Zwemmen',
    zoom: 0.92,
    rate: [0.55, 0.8],
    stride: 2.3,
    pal: {
      s0: '#1546a8',
      s1: '#3f8fe0',
      s2: '#c6ecf5',
      sun: '#ffffff',
      h0: '#7fb8e6',
      h1: '#3f7fc4',
      h2: '#205a9f',
      g: '#0a4f96',
      d: '#052455',
      path: '#3fb2e6',
      acc: '#ff7a3d',
      on: '#2b0d02',
      ink: '#ffffff',
      title: '#eafaff',
      kit: '#ff7a3d',
      kit2: '#ff7a3d',
    },
  },
  {
    id: 'walk',
    name: 'Wandelen',
    zoom: 1,
    rate: [0.82, 1],
    stride: 1.28,
    pal: {
      s0: '#f2b632',
      s1: '#f9d469',
      s2: '#fdf1c2',
      sun: '#fffdf0',
      h0: '#edb044',
      h1: '#d1742a',
      h2: '#8f3f1c',
      g: '#4a2415',
      d: '#101b28',
      path: '#c98a4c',
      acc: '#c9e265',
      on: '#1d2606',
      ink: '#48200c',
      title: '#5b2410',
      kit: '#2f7f6d',
      kit2: '#33302c',
    },
  },
  {
    id: 'strength',
    name: 'Kracht',
    zoom: 1,
    rate: [0.42, 0.56],
    stride: 0,
    pal: {
      s0: '#7d2a1c',
      s1: '#c44a2c',
      s2: '#ff9d63',
      sun: '#ffe3b8',
      h0: '#ad3f27',
      h1: '#74291d',
      h2: '#4f1f19',
      g: '#271a1c',
      d: '#0d1626',
      path: '#46251f',
      acc: '#5ff0d0',
      on: '#04261f',
      ink: '#ffffff',
      title: '#ffecd8',
      kit: '#1a1c22',
      kit2: '#1a1c22',
    },
  },
  {
    id: 'mobility',
    name: 'Mobiliteit',
    zoom: 0.95,
    rate: [0.085, 0.1],
    stride: 0,
    pal: {
      s0: '#0b1638',
      s1: '#1b3a66',
      s2: '#5f9a9c',
      sun: '#f6f1d3',
      h0: '#326b7c',
      h1: '#1c4a60',
      h2: '#103247',
      g: '#0b2233',
      d: '#06121f',
      path: '#1f5561',
      acc: '#f7b2c4',
      on: '#33101c',
      ink: '#ffffff',
      title: '#dff3e6',
      kit: '#f7b2c4',
      kit2: '#2b4a5e',
    },
  },
]
SPORTS.forEach((s) => {
  s.c = {}
  for (const k in s.pal) s.c[k] = hex(s.pal[k])
})
const palette = (w) => {
  const o = {}
  for (const k in SPORTS[0].c) {
    o[k] = [0, 0, 0]
    w.forEach((v, i) => {
      if (v) for (let j = 0; j < 3; j++) o[k][j] += SPORTS[i].c[k][j] * v
    })
  }
  return o
}

/* ---------- poses: world angles in radians, 0 = down, + = forward ---------- */
const TH = 0.44,
  SH = 0.43,
  UA = 0.285,
  FA = 0.255,
  TO = 0.53
const ik = (ax, ay, bx, by, l1, l2, dir) => {
  let dx = bx - ax,
    dy = by - ay
  const d = clamp(Math.hypot(dx, dy), 0.05, l1 + l2 - 0.002),
    base = Math.atan2(dx, dy)
  const a1 = base + dir * Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1))
  const kx = ax + Math.sin(a1) * l1,
    ky = ay + Math.cos(a1) * l1
  return [a1, Math.atan2(ax + Math.sin(base) * d - kx, ay + Math.cos(base) * d - ky)]
}
const BALL = 0.135,
  SOLE = 0.078,
  HEEL = 0.05
const gait = (I, o = {}) => {
  const T = o.T ?? lerp(0.3, 0.225, I),
    reach = o.reach ?? 0.27,
    span = o.span ?? lerp(0.64, 0.72, I),
    v = span / T,
    A = o.A ?? lerp(0.8, 1.08, I),
    osc = o.osc ?? 0.026,
    pk = o.pk ?? (T + 0.5) / 2,
    base = o.base ?? 0.909
  const hip = (q) => base + osc * Math.cos(TAU * 2 * (q - pk))
  const foot = (q) => {
    const s = q / T
    if (o.foot) return o.foot(s) * D
    return lerp(lerp(97, 90, smooth(s / 0.22)), 36, smooth((s - 0.42) / 0.62)) * D
  }
  const plant = (q) => {
    const f = foot(q),
      bx = reach + 0.04 - v * q,
      lift = Math.max(0, Math.PI / 2 - f),
      up = Math.max(0, f - Math.PI / 2)
    if (o.heel) {
      // the sole tips over the heel first and over the ball later
      const x = up ? bx - BALL - HEEL + HEEL * Math.cos(up) - SOLE * Math.sin(up) : bx - BALL * Math.cos(lift) + SOLE * Math.sin(lift),
        y = up ? HEEL * Math.sin(up) + SOLE * Math.cos(up) : BALL * Math.sin(lift) + SOLE * Math.cos(lift)
      return [...ik(0, 0, x, hip(q) - y, TH, SH, 1), f]
    }
    const ax = bx - BALL * Math.sin(f) - SOLE * Math.sin(lift) * -0.35,
      ay = SOLE + BALL * Math.cos(f) * 1.02 - up * 0.02
    const [a, b] = ik(0, 0, ax, hip(q) - ay, TH, SH, 1)
    return [a, b, f]
  }
  const e = 0.004,
    off = plant(T),
    off0 = plant(T - e),
    on = plant(0),
    on1 = plant(e),
    w = 1 - T,
    K = (o.swing ?? [
      [0.17, -19, -80, -6],
      [0.36, 12 * A, -92 * lerp(0.86, 1.04, I), -6],
      [0.55, 40 * A, -56, 32],
      [0.72, 49 * A, -10, 78],
      [0.87, 39 * A, 17, 104],
    ]).map((k) => [k[0], k[1] * D, k[2] * D, k[3] * D])
  const swing = (s) =>
    [1, 2, 3].map((c) => {
      const pts = [[0, off[c - 1]], ...K.map((k) => [k[0], k[c]]), [1, on[c - 1]]],
        m = pts.map((q, i) =>
          i === 0
            ? ((off[c - 1] - off0[c - 1]) / e) * w
            : i === pts.length - 1
              ? ((on1[c - 1] - on[c - 1]) / e) * w
              : (pts[i + 1][1] - pts[i - 1][1]) / (pts[i + 1][0] - pts[i - 1][0]),
        )
      let i = 0
      while (i < pts.length - 2 && s > pts[i + 1][0]) i++
      const h = pts[i + 1][0] - pts[i][0],
        t = (s - pts[i][0]) / h,
        t2 = t * t,
        t3 = t2 * t
      return (2 * t3 - 3 * t2 + 1) * pts[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * pts[i + 1][1] + (t3 - t2) * h * m[i + 1]
    })
  return {
    T,
    v,
    A,
    hip,
    leg: (q) => {
      q -= Math.floor(q)
      return q < T ? plant(q) : swing((q - T) / w)
    },
  }
}
// Metres the ground moves per walking cycle (two steps) at the pace of a calm walk.
const WALK_STRIDE = 1.28
// How far in front of the hips the foot is planted for that stride.
const walkReach = (stride) => 0.385 + (stride - WALK_STRIDE) * 0.3
// Heel first, foot flat, then rolling off over the ball; swing as [share of the swing, thigh, shank, foot].
const walking = (stride) => gait(0, {
  heel: true,
  T: 0.61,
  reach: walkReach(stride),
  span: stride * 0.61,
  base: 0.93 - (stride - WALK_STRIDE) * 0.07,
  osc: 0.012,
  pk: 0.265,
  foot: (s) => lerp(lerp(109, 90, smooth(s / 0.16)), 15, smooth((s - 0.6) / 0.55)),
  swing: [
    [0.22, 6, -53, 30],
    [0.45, 23, -36, 66],
    [0.7, 29, 0, 92],
    [0.88, 27, 19, 106],
  ],
})
const WALK = walking(WALK_STRIDE)
// pose = [hx, hy, torso, head, nearLeg(3), farLeg(3), nearArm(2), farArm(2)]
const POSES = {
  // running: the planted foot travels exactly as fast as the ground, the swing leg is a smooth spline from toe-off to landing
  run(p, I, o) {
    const G = gait(I, o),
      n = G.leg(p),
      f = G.leg(p + 0.5),
      y = G.hip(p)
    const arm = (q) => {
      const c = Math.cos(TAU * (q - 0.3)),
        a = (-16 + 44 * G.A * c) * D
      return [a, a + (96 + 14 * c - 10 * Math.max(0, -c)) * D]
    }
    return [0, -y, (4.5 + 2 * I + 1 * Math.cos(TAU * 2 * (p - 0.1))) * D, (1 + 1.5 * I) * D, ...n, ...f, ...arm(p), ...arm(p + 0.5)]
  },
  ride(p, I) {
    const hx = -0.27 + Math.sin(TAU * p * 2) * 0.006,
      hy = -1.0,
      to = lerp(43, 53, I) * D
    const leg = (q) => {
      const a = TAU * q,
        px = -0.06 + 0.17 * Math.sin(a),
        py = -0.29 - 0.17 * Math.cos(a),
        f = (74 - 14 * Math.cos(a - 0.9)) * D
      const r = ik(hx, hy, px - 0.12 * Math.sin(f), py - 0.05 - 0.12 * Math.cos(f), TH, SH, 1)
      return [...r, f]
    }
    const sx = hx + Math.sin(to) * TO * 0.93,
      sy = hy - Math.cos(to) * TO * 0.93,
      a = ik(sx, sy, 0.4, -0.985, UA, FA, -1)
    return [hx, hy, to, 24 * D, ...leg(p), ...leg(p + 0.5), ...a, a[0] + 0.1, a[1] - 0.05]
  },
  swim(p) {
    const kick = (q) => {
      const s = Math.sin(TAU * q)
      return [(-88 + 11 * s) * D, (-92 + 15 * Math.sin(TAU * q - 0.9)) * D, (-84 + 16 * Math.sin(TAU * q - 1.6)) * D]
    }
    const arm = (q) => {
      q -= Math.floor(q)
      const a = 96 - 360 * (q + 0.06 * Math.sin(TAU * q)),
        rec = Math.sin(Math.PI * clamp((-a - 80) / 175))
      const pull = Math.sin(Math.PI * clamp((90 - a) / 170))
      return [a * D, (a - 0 + (rec > 0 ? -100 * rec * -1 * -1 : 0) + pull * -26 * -1) * D]
    }
    return [
      -0.2,
      0.075 + 0.025 * Math.sin(TAU * p * 2),
      (85 + 3 * Math.sin(TAU * p)) * D,
      (66 + 7 * Math.sin(TAU * p)) * D,
      ...kick(p * 3),
      ...kick(p * 3 + 0.5),
      ...arm(p),
      ...arm(p + 0.5),
    ]
  },
  // walking: the same planted foot as in running, but always one foot on the ground and the hips highest over the standing leg
  walk(p, I, o) {
    const G = o?.stride ? walking(o.stride) : WALK,
      n = G.leg(p),
      f = G.leg(p + 0.5)
    // Arms hang and swing from the shoulder, opposite to the leg on the same side; the elbow opens at the back.
    const arm = (q) => {
      const c = Math.cos(TAU * (q - 0.03)),
        a = (-3 - 19 * c) * D
      return [a, a + (17 - 9 * c) * D]
    }
    return [0, -G.hip(p), 2.5 * D, 1 * D, ...n, ...f, ...arm(p), ...arm(p + 0.5)]
  },
  strength(p) {
    const e = (q) => {
      const s = 0.5 - 0.5 * Math.cos(TAU * q)
      return smooth(s)
    }
    const s = e(p),
      v = e(p - 0.05),
      hx = lerp(-0.3, 0, s),
      hy = -lerp(0.69, 0.93, s),
      to = lerp(64, -4, s) * D,
      a = lerp(-34, 92, v) * D
    return [
      hx,
      hy,
      to,
      lerp(26, -2, s) * D,
      ...ik(hx, hy, 0.06, -0.075, TH, SH, 1),
      90 * D,
      ...ik(hx, hy, -0.05, -0.085, TH, SH, 1),
      90 * D,
      a,
      a + 3 * D,
      a + 5 * D,
      a + 5 * D,
    ]
  },
  mobility(p) {
    const k = smooth(smooth(0.5 - 0.5 * Math.cos(TAU * p))),
      br = Math.sin(TAU * p * 6) * 0.8
    const t = lerp(74, 5, k) * D,
      s = lerp(-2, -1, k) * D,
      hx = 0.3 - TH * Math.sin(t) - SH * Math.sin(s)
    const y = TH * Math.cos(t) + SH * Math.cos(s) + 0.075,
      ar = lerp(183, 97, k) + br
    return [
      hx,
      -y,
      lerp(-5, 80, k) * D,
      lerp(-10, 64, k) * D,
      t,
      s,
      90 * D,
      lerp(-48, -86, k) * D,
      lerp(-56, -89, k) * D,
      lerp(22, -70, k) * D,
      ar * D,
      (ar + 2) * D,
      (ar - 7) * D,
      (ar - 5) * D,
    ]
  },
  cheer(p) {
    const h = Math.abs(Math.sin(TAU * p)),
      b = 1 - h,
      k = 26 * b * b,
      w = Math.sin(TAU * p * 2) * 7
    const l = [
      [(8 + k) * D, (8 - k * 0.9) * D, (90 - 34 * h) * D],
      [(-9 + k) * D, (-12 - k * 0.9) * D, (90 - 34 * h) * D],
    ]
    return [
      0,
      -(TH * Math.cos(l[0][0]) + SH * Math.cos(l[0][1]) + 0.075) - 0.2 * h,
      0,
      -8 * D,
      ...l[0],
      ...l[1],
      (148 + w) * D,
      (164 + w) * D,
      (-150 - w) * D,
      (-166 - w) * D,
    ]
  },
}
const ORDER = ['run', 'ride', 'swim', 'walk', 'strength', 'mobility', 'cheer']
const blend = (w, p, I) => {
  // weighted circular mean, so limbs always travel along arcs
  let act = []
  w.forEach((v, i) => {
    if (v > 0.001) act.push([v, POSES[ORDER[i]](p, I)])
  })
  if (act.length === 1) return act[0][1]
  const tot = act.reduce((s, a) => s + a[0], 0)
  return act[0][1].map((_, j) => {
    if (j < 2) return act.reduce((s, a) => s + a[0] * a[1][j], 0) / tot
    let x = 0,
      y = 0
    for (const a of act) {
      x += a[0] * Math.cos(a[1][j])
      y += a[0] * Math.sin(a[1][j])
    }
    return Math.atan2(y, x)
  })
}

/* ---------- athlete ---------- */
const LX = 0.55,
  LY = -0.83 // light comes from the front, above
function limb(c, a, b, r0, rm, r1, lit, dark, hem) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    l = Math.hypot(dx, dy) || 1,
    nx = -dy / l,
    ny = dx / l,
    an = Math.atan2(dy, dx),
    mx = a[0] + dx * 0.38,
    my = a[1] + dy * 0.38,
    q = rm * 2 - (r0 + r1) / 2
  const path = (ox, oy) => {
    c.beginPath()
    c.arc(a[0] + ox, a[1] + oy, r0, an + Math.PI / 2, an - Math.PI / 2)
    c.quadraticCurveTo(mx - nx * q + ox, my - ny * q + oy, b[0] - nx * r1 + ox, b[1] - ny * r1 + oy)
    if (hem) c.lineTo(b[0] + nx * r1 + ox, b[1] + ny * r1 + oy)
    else c.arc(b[0] + ox, b[1] + oy, r1, an - Math.PI / 2, an + Math.PI / 2)
    c.quadraticCurveTo(mx + nx * q + ox, my + ny * q + oy, a[0] + nx * r0 + ox, a[1] + ny * r0 + oy)
    c.closePath()
  }
  path(0, 0)
  c.fillStyle = dark
  c.fill()
  if (lit !== dark) {
    c.save()
    c.clip()
    path(LX * rm * 0.62, LY * rm * 0.62)
    c.fillStyle = lit
    c.fill()
    c.restore()
  }
}
const at = (p, a, l) => [p[0] + Math.sin(a) * l, p[1] + Math.cos(a) * l]
const SKIN = hex('#d99467'),
  SKIN2 = hex('#a65f45'),
  HAIR = hex('#3a1a1c')

// body build: radii per sex, in metres; the skeleton and the movement are shared
const BUILD = {
  m: { size: 1, hip: 0.102, waist: 0.11, chest: 0.136, neck: 0.056, arm: 1.12, leg: 1.03, jaw: 1.06, short: 0.58 },
  f: { size: 0.95, hip: 0.118, waist: 0.084, chest: 0.108, neck: 0.043, arm: 0.84, leg: 1, jaw: 0.9, short: 0.4 },
}
const Fig = {
  max: 1100, // largest size of the figure in pixels
  roomy: 0, // frames in a row that the canvas was too large
  on: false,
  cv: null,
  body: null,
  B: { sex: 0, rot: 0, tilt: 0.035, t: 0, form: 1, asp: 1, dpr: 1, sel: -1, beat: 1, H: 1, off: [0, 0], sc: 1, bare: true, cd: 13, ph: 0 },
}
const FO = {
  run: { twist: 0.15, spread: 0.2, cross: 0.34, hip: 0.5 },
  ride: { twist: 0, hip: 0.62, spread: 0.1, cross: 0.08 },
  swim: { twist: 0.02, hip: 1, spread: 0.1 },
  walk: { twist: 0.12, spread: 0.16, cross: 0.12 },
  strength: { twist: 0, hip: 0.8, spread: 0.02, cross: 0.1 },
  mobility: { twist: 0.02, hip: 0.85, spread: 0.1 },
}
// plain clothes, man and woman: [top, bottom, shoes or cap, shoe accent]
const KITS = {
  run: [['#e9ebee', '#17191d', '#30353d', '#d9dce0'], ['#54606c', '#17191d', '#30353d', '#d9dce0']],
  ride: [['#27405f', '#14161a', '#e4e6e9', '#23272d'], ['#27405f', '#14161a', '#e4e6e9', '#23272d']],
  swim: [['#15191f', '#15191f', '#e6e8eb', '#e6e8eb'], ['#15191f', '#15191f', '#e6e8eb', '#e6e8eb']],
  walk: [['#34495a', '#4b4841', '#5a4a3c', '#2c2a28'], ['#34495a', '#3a3d42', '#5a4a3c', '#2c2a28']],
  strength: [['#8d959e', '#1a1c21', '#d9dce0', '#2b2f36'], ['#22262c', '#33383f', '#d9dce0', '#2b2f36']],
  mobility: [['#7d8894', '#23272d', '#23272d', '#23272d'], ['#5b6772', '#23272d', '#23272d', '#23272d']],
}
// The whole canvas is cleared and copied every frame, so it is no larger than the figure needs.
function figureSize(n) {
  const size = Math.min(Fig.max, Math.ceil(n / 128) * 128),
    now = Fig.cv.width
  Fig.roomy = now > size * 1.3 ? Fig.roomy + 1 : 0
  if (now < size || Fig.roomy > 20) {
    Fig.cv.width = Fig.cv.height = size
    Fig.roomy = 0
  }
  return n
}
function athlete3(c, ox, oy, u, P, w, pal, S) {
  const F = Fig.body,
    B = Fig.B,
    i = w.indexOf(Math.max(...w)),
    id = SPORTS[i].id,
    mixn = (k, d) => w.reduce((a, v, j) => a + v * (FO[SPORTS[j].id][k] ?? d), 0) / (w.reduce((a, v) => a + v, 0) || 1),
    o = { leg: S.leg, twist: mixn('twist', 0.1), spread: mixn('spread', 0.17), cross: mixn('cross', 0), hip: mixn('hip', 0.3) }
  if (w[1] > 0.6) o.grip = [0.42 - P[0], -0.965 - P[1]]
  u *= S.size ?? 1
  B.sex = S.sex === 'f' ? 1 : 0
  B.wear = i
  B.fist = i !== 2 && i !== 5
  B.t = S.t
  B.ph = S.phase
  B.rot = Math.PI / 2 - (S.yaw ?? w[0] * 0.3 + w[1] * 0.06 + w[2] * 0.12 + w[3] * 0.32 + w[4] * 0.34 + w[5] * 0.22)
  const k = c.getTransform(),
    sf = Math.hypot(k.a, k.b),
    span = 2.7 * u,
    n = figureSize(Math.min(Fig.max, Math.ceil(span * sf)))
  B.vp = n
  B.H = n / 860
  B.sc = 1 / 1.35
  const nz = (v) => v.map((q) => (q / 255) ** 1.6),
    s1 = nz(pal.s1),
    s2 = nz(pal.s2),
    sn = nz(pal.sun)
  B.light = {
    k: [0, 1, 2].map((j) => lerp(1.08, sn[j] * 1.2, 0.35)),
    r: sn.map((v, j) => lerp(v, s1[j], 0.35) * 1.25),
    a: [0, 1, 2].map((j) => lerp(0.34, lerp(s1[j], s2[j], 0.5), 0.55) * 0.78),
  }
  // [shirt, shorts or trousers, shoes, sole accent]
  const kit = KITS[id][B.sex]
  B.kit = kit
  F.figure(B, P, o)
  const hx = ox + P[0] * u,
    hy = oy + P[1] * u,
    pr = (p) => {
      const q = F.project(B, [p[0], p[1] + 0.92, p[2]], 1, 1)
      return [hx + (q[0] - 0.5) * span, hy + (q[1] - 0.5) * span]
    },
    J = {
      hip: [hx, hy],
      sh: pr(F.J3(7)),
      el: pr(F.J3(8)),
      wr: pr(F.end(9, [-0.25, -0.62, 0.55])),
      fwr: pr(F.end(6, [0.25, -0.62, 0.55])),
      an: pr(F.J3(15)),
      fan: pr(F.J3(12)),
      kn: pr(F.J3(14)),
      head: pr(F.end(3, [0, 1.1, 0.2])),
    }
  const put = (m) => {
      B.msk = m
      F.draw(Fig.cv, B, FIGC, FIGL)
      c.drawImage(Fig.cv, 0, Fig.cv.height - n, n, n, hx - span / 2, hy - span / 2, span, span)
    },
    a2 = P[11],
    to = P[2]
  if (w[4] > 0.3) kettle(c, u, J.wr, a2, w[4], pal, true)
  if (w[3] > 0.05 && !S.nopack) pole(c, u, J.fwr, oy, w[3], pal, S)
  if (w[3] > 0.05 && !S.nopack) {
    c.save()
    c.translate(...J.sh)
    c.rotate(to)
    c.scale(w[3], w[3])
    const g = css(hex('#46554f')),
      g2 = css(hex('#2b3632'))
    rr(c, -0.33 * u, -0.05 * u, 0.24 * u, 0.47 * u, 0.08 * u, g2)
    rr(c, -0.3 * u, -0.07 * u, 0.22 * u, 0.43 * u, 0.07 * u, g)
    rr(c, -0.35 * u, 0.16 * u, 0.12 * u, 0.18 * u, 0.04 * u, g2)
    limb(c, [-0.27 * u, -0.11 * u], [-0.12 * u, -0.11 * u], 0.055 * u, 0.055 * u, 0.055 * u, css(pal.acc), css(mix(pal.acc, BLACK, 0.3)))
    c.restore()
  }
  if (w[1] > 0.01) {
    bike(c, ox, oy, u, w[1], pal, S, 0)
    put(1)
    bike(c, ox, oy, u, w[1], pal, S, 1)
    put(2)
    bike(c, ox, oy, u, w[1], pal, S, 2)
  } else put(0)
  if (w[4] > 0.3) kettle(c, u, J.wr, a2, w[4], pal, false)
  return J
}
const FIGC = Array.from({ length: 6 }, () => [255, 80, 60]),
  FIGL = [0, 0, 0, 0, 0, 0]
function athlete(c, ox, oy, u, P, w, pal, S) {
  if (Fig.on) return athlete3(c, ox, oy, u, P, w, pal, S)
  const V = BUILD[S.sex] || BUILD.m,
    fem = S.sex === 'f'
  u *= V.size
  const lg = V.leg,
    am = V.arm
  const [hx, hy, to, he, n1, n2, nf, f1, f2, ff, a1, a2, b1, b2] = P
  const J = {}
  J.hip = [ox + hx * u, oy + hy * u]
  J.neck = [J.hip[0] + Math.sin(to) * TO * u, J.hip[1] - Math.cos(to) * TO * u]
  J.sh = [J.hip[0] + Math.sin(to) * TO * 0.9 * u, J.hip[1] - Math.cos(to) * TO * 0.9 * u]
  const off = 0.035 * u,
    fs = [J.sh[0] + Math.cos(to) * off, J.sh[1] + Math.sin(to) * off],
    fh = [J.hip[0] + off * 0.5, J.hip[1]]
  J.el = at(J.sh, a1, UA * u)
  J.wr = at(J.el, a2, FA * u)
  J.fel = at(fs, b1, UA * u)
  J.fwr = at(J.fel, b2, FA * u)
  J.kn = at(J.hip, n1, TH * u)
  J.an = at(J.kn, n2, SH * u)
  J.fkn = at(fh, f1, TH * u)
  J.fan = at(J.fkn, f2, SH * u)
  const sk = css(SKIN),
    sd = css(SKIN2),
    fk = css(mix(SKIN2, pal.d, 0.25)),
    k1 = css(pal.kit),
    k1d = css(mix(pal.kit, pal.h2, 0.38)),
    k2 = css(pal.kit2),
    k2d = css(mix(pal.kit2, BLACK, 0.4)),
    far = css(mix(pal.kit2, BLACK, 0.5))
  const swim = w[2],
    long = clamp(w[3] + w[5]) // long trousers when walking or doing mobility
  const leg = (h, k, a, f, near) => {
    const L = near ? sk : fk,
      L2 = near ? sd : fk,
      C = near ? k2 : far,
      C2 = near ? k2d : far
    limb(c, h, k, 0.1 * lg * u, 0.09 * lg * u, 0.058 * lg * u, L, L2)
    limb(c, k, a, 0.056 * lg * u, 0.066 * lg * u, 0.033 * lg * u, L, L2)
    const sl = swim > 0.5 ? (fem ? 0.1 : 0.34) : V.short
    limb(c, h, [lerp(h[0], k[0], sl), lerp(h[1], k[1], sl)], 0.104 * lg * u, 0.102 * lg * u, (swim > 0.5 ? 0.092 : 0.1) * lg * u, C, C2, true)
    if (long > 0.02) {
      c.globalAlpha *= long
      limb(c, h, k, 0.102 * u, 0.093 * u, 0.068 * u, C, C2)
      limb(c, k, a, 0.067 * u, 0.068 * u, 0.048 * u, C, C2)
      c.globalAlpha /= long
    }
    // shoe (bare feet in the water and on the mat)
    const bare = w[2] + w[5] > 0.5,
      heel = [a[0] - Math.sin(f) * 0.055 * u + Math.cos(f) * 0.028 * u, a[1] - Math.cos(f) * 0.055 * u + Math.sin(f) * 0.028 * u],
      toe = at(heel, f, 0.235 * u)
    if (bare) limb(c, a, at(a, f, 0.17 * u), 0.034 * u, 0.036 * u, 0.02 * u, L, L2)
    else {
      const sc = near ? css(pal.acc) : css(mix(pal.acc, pal.d, 0.55))
      limb(c, heel, toe, 0.05 * u, 0.056 * u, 0.03 * u, sc, css(mix(pal.acc, pal.d, near ? 0.3 : 0.6)))
      c.strokeStyle = near ? '#fff' : css(mix(WHITE, pal.d, 0.5))
      c.lineWidth = 0.02 * u
      c.lineCap = 'round'
      c.beginPath()
      c.moveTo(heel[0] - Math.sin(f) * 0.03 * u + dirX(f) * 0.048 * u, heel[1] - Math.cos(f) * 0.03 * u + dirY(f) * 0.048 * u)
      c.lineTo(toe[0] + dirX(f) * 0.03 * u, toe[1] + dirY(f) * 0.03 * u)
      c.stroke()
    }
  }
  const arm = (s, e, h, near) => {
    const L = near ? sk : fk,
      L2 = near ? sd : fk
    limb(c, s, e, 0.064 * am * u, 0.06 * am * u, 0.044 * am * u, L, L2)
    limb(c, e, h, 0.043 * am * u, 0.048 * am * u, 0.029 * am * u, L, L2)
    const a = Math.atan2(h[0] - e[0], h[1] - e[1])
    limb(c, h, at(h, a, 0.07 * u), 0.034 * u, 0.038 * u, 0.026 * u, L, L2)
    if (long > 0.02) {
      c.globalAlpha *= long
      const C = near ? k1 : css(mix(pal.kit, pal.d, 0.5)),
        C2 = near ? k1d : C
      limb(c, s, e, 0.066 * u, 0.062 * u, 0.05 * u, C, C2)
      limb(c, e, h, 0.05 * u, 0.05 * u, 0.037 * u, C, C2)
      c.globalAlpha /= long
    }
  }

  if (w[4] > 0.3) kettle(c, u, J.wr, a2, w[4], pal, true)
  if (w[3] > 0.05) pole(c, u, J.fwr, oy, w[3], pal, S)
  arm(fs, J.fel, J.fwr, false)
  if (w[1] > 0.01) bike(c, ox, oy, u, w[1], pal, S, 0)
  leg(fh, J.fkn, J.fan, ff, false)
  if (w[1] > 0.01) bike(c, ox, oy, u, w[1], pal, S, 1)
  // torso
  if (w[3] > 0.05) {
    c.save()
    c.translate(...J.sh)
    c.rotate(to)
    c.scale(w[3], w[3])
    const g = css(hex('#46554f')),
      g2 = css(hex('#2b3632'))
    rr(c, -0.3 * u, -0.06 * u, 0.24 * u, 0.47 * u, 0.08 * u, g2)
    rr(c, -0.27 * u, -0.08 * u, 0.21 * u, 0.43 * u, 0.07 * u, g)
    rr(c, -0.31 * u, 0.16 * u, 0.12 * u, 0.18 * u, 0.04 * u, g2)
    limb(c, [-0.25 * u, -0.12 * u], [-0.09 * u, -0.12 * u], 0.055 * u, 0.055 * u, 0.055 * u, css(pal.acc), css(mix(pal.acc, BLACK, 0.3)))
    c.restore()
  }
  const top = [J.sh[0], J.sh[1]],
    bare = swim > 0.5
  const suit = bare && fem,
    tl = bare && !fem ? sk : suit ? css(pal.acc) : k1,
    td = bare && !fem ? sd : suit ? css(mix(pal.acc, pal.d, 0.4)) : k1d
  limb(
    c,
    [lerp(J.neck[0], top[0], 1.6), lerp(J.neck[1], top[1], 1.6)],
    [lerp(J.neck[0], top[0], -0.8), lerp(J.neck[1], top[1], -0.8)],
    V.neck * 1.25 * u,
    V.neck * u,
    V.neck * u,
    sk,
    sd,
  )
  const ch = [lerp(J.hip[0], J.sh[0], 0.86), lerp(J.hip[1], J.sh[1], 0.86)]
  if (fem) {
    const bx = lerp(J.hip[0], J.sh[0], 0.7) + Math.cos(to) * 0.068 * u,
      by = lerp(J.hip[1], J.sh[1], 0.7) + Math.sin(to) * 0.068 * u
    limb(
      c,
      [bx - Math.sin(to) * 0.02 * u, by + Math.cos(to) * 0.02 * u],
      [bx + Math.sin(to) * 0.035 * u - Math.cos(to) * 0.03 * u, by - Math.cos(to) * 0.035 * u - Math.sin(to) * 0.03 * u],
      0.066 * u,
      0.066 * u,
      0.05 * u,
      tl,
      td,
    )
  }
  limb(c, J.hip, ch, V.hip * u, V.waist * u, V.chest * u, tl, td)
  if (!bare) {
    // race stripe on the shirt
    c.save()
    c.strokeStyle = css(pal.acc)
    c.lineWidth = 0.03 * u
    c.beginPath()
    const px = Math.cos(to),
      py = Math.sin(to)
    c.moveTo(J.hip[0] - px * 0.02 * u, J.hip[1] - py * 0.02 * u)
    c.lineTo(J.sh[0] - px * 0.02 * u, J.sh[1] - py * 0.02 * u)
    c.globalAlpha *= 0.9 * (1 - long)
    c.stroke()
    c.restore()
  }
  leg(J.hip, J.kn, J.an, nf, true)
  // head
  const hc = [J.neck[0] + Math.sin(lerp(to, he, 0.6)) * 0.19 * u, J.neck[1] - Math.cos(lerp(to, he, 0.6)) * 0.19 * u]
  J.head = hc
  c.save()
  c.translate(...hc)
  c.rotate(he)
  const r = 0.118 * u
  c.fillStyle = sd
  c.beginPath()
  c.ellipse(0, 0, r * 0.92, r * 1.12, 0, 0, TAU)
  c.fill()
  c.fillStyle = sk
  c.beginPath()
  c.save()
  c.scale(1, V.jaw)
  c.moveTo(-r * 0.1, -r * 1.08)
  c.bezierCurveTo(r * 0.8, -r * 1.05, r * 0.92, -r * 0.5, r * 0.9, -r * 0.12)
  c.lineTo(r * 1.1, r * 0.2)
  c.quadraticCurveTo(r * 1.06, r * 0.33, r * 0.88, r * 0.34)
  c.quadraticCurveTo(r * 0.9, r * 0.95, r * 0.5, r * 1.1)
  c.quadraticCurveTo(r * 0.1, r * 1.1, -r * 0.1, r * 0.55)
  c.closePath()
  c.restore()
  c.fill()
  c.fillStyle = css(HAIR)
  c.beginPath()
  if (fem) {
    c.moveTo(r * 0.74, -r * 0.7)
    c.bezierCurveTo(r * 0.3, -r * 1.42, -r * 1.12, -r * 1.36, -r * 1.12, -r * 0.1)
    c.quadraticCurveTo(-r * 1.05, r * 0.55, -r * 0.5, r * 0.5)
    c.quadraticCurveTo(-r * 0.3, r * 0.1, -r * 0.2, -r * 0.2)
    c.quadraticCurveTo(r * 0.3, -r * 0.35, r * 0.74, -r * 0.7)
  } else {
    c.moveTo(r * 0.82, -r * 0.72)
    c.bezierCurveTo(r * 0.75, -r * 1.5, -r * 0.9, -r * 1.55, -r * 1.05, -r * 0.3)
    c.quadraticCurveTo(-r * 1, r * 0.1, -r * 0.74, r * 0.3)
    c.quadraticCurveTo(-r * 0.4, r * 0.1, -r * 0.3, -r * 0.2)
    c.quadraticCurveTo(-r * 0.05, -r * 0.5, r * 0.3, -r * 0.62)
  }
  c.closePath()
  c.fill()
  if (!fem) {
    c.fillStyle = css(mix(HAIR, SKIN, 0.28))
    c.beginPath()
    c.moveTo(-r * 0.2, r * 0.12)
    c.quadraticCurveTo(-r * 0.05, r * 0.5, r * 0.5, r * 0.42)
    c.lineTo(r * 0.9, r * 0.36)
    c.quadraticCurveTo(r * 0.98, r * 0.95, r * 0.55, r * 1.16)
    c.quadraticCurveTo(r * 0.05, r * 1.12, -r * 0.28, r * 0.45)
    c.closePath()
    c.fill()
    c.strokeStyle = sd
    c.lineWidth = r * 0.07
    c.lineCap = 'round'
    c.beginPath()
    c.moveTo(r * 0.6, r * 0.6)
    c.lineTo(r * 0.86, r * 0.58)
    c.stroke()
  } else {
    c.strokeStyle = css(hex('#a83f3a'))
    c.lineWidth = r * 0.1
    c.lineCap = 'round'
    c.beginPath()
    c.moveTo(r * 0.66, r * 0.6)
    c.quadraticCurveTo(r * 0.8, r * 0.64, r * 0.9, r * 0.55)
    c.stroke()
    if (w[2] + w[5] < 0.5) {
      // ponytail swings half a beat behind the body
      const b = Math.sin(TAU * S.phase * 2 - 1.2) * (0.35 + S.I * 0.5),
        g = lerp(0.9, 0.25, clamp(S.I + w[1]))
      c.fillStyle = css(HAIR)
      c.beginPath()
      c.moveTo(-r * 0.8, -r * 0.62)
      c.bezierCurveTo(-r * 1.9, -r * (0.9 + b * 0.5), -r * 2.3, r * (g * 0.9 - b), -r * 2.55, r * (g * 1.9 - b * 0.9))
      c.bezierCurveTo(-r * 1.9, r * (g * 1.5 - b * 0.5), -r * 1.45, r * 0.3, -r * 0.86, -r * 0.1)
      c.fill()
    }
  }
  c.fillStyle = css(HAIR)
  c.lineWidth = r * 0.09
  c.strokeStyle = css(HAIR)
  c.beginPath()
  c.moveTo(r * 0.38, -r * 0.34)
  c.quadraticCurveTo(r * 0.6, -r * 0.44, r * 0.82, -r * 0.34)
  c.stroke()
  c.fillStyle = sk
  c.beginPath()
  c.ellipse(-r * 0.14, r * 0.08, r * 0.16, r * 0.23, 0.2, 0, TAU)
  c.fill()
  c.fillStyle = css(HAIR)
  c.beginPath()
  c.ellipse(r * 0.58, -r * 0.08, r * 0.07, r * 0.12, 0, 0, TAU)
  c.fill()
  const pop = (i, fn) => {
    if (w[i] > 0.5) {
      c.save()
      const s = back((w[i] - 0.5) * 2)
      c.translate(0, -r * 0.5)
      c.scale(s, s)
      c.translate(0, r * 0.5)
      fn()
      c.restore()
    }
  }
  const ac = css(pal.acc),
    acd = css(mix(pal.acc, pal.d, 0.3))
  pop(0, () => {
    c.strokeStyle = ac
    c.lineWidth = r * 0.3
    c.beginPath()
    c.arc(0, 0, r * 1.0, -2.75, -0.72)
    c.stroke()
    c.fillStyle = ac
    for (const s of [0, 1]) {
      const v = Math.sin(S.t * 11 + s) * 0.2
      c.beginPath()
      c.moveTo(-r * 0.92, -r * 0.42)
      c.quadraticCurveTo(-r * 1.6, -r * (0.7 - s * 0.4 + v), -r * (2.35 - s * 0.3), -r * (0.3 - s * 0.5 - v))
      c.quadraticCurveTo(-r * 1.6, -r * (0.35 - s * 0.4 + v), -r * 0.92, -r * 0.22)
      c.fill()
    }
  })
  pop(1, () => {
    c.fillStyle = css(WHITE)
    c.beginPath()
    c.moveTo(r * 1.05, -r * 0.5)
    c.bezierCurveTo(r * 0.9, -r * 1.55, -r * 0.9, -r * 1.75, -r * 1.55, -r * 0.55)
    c.quadraticCurveTo(-r * 1.1, -r * 0.3, -r * 0.8, -r * 0.28)
    c.quadraticCurveTo(r * 0.2, -r * 0.62, r * 1.05, -r * 0.5)
    c.fill()
    c.strokeStyle = acd
    c.lineWidth = r * 0.16
    for (const k of [0, 0.42]) {
      c.beginPath()
      c.moveTo(r * (0.6 - k), -r * (0.95 + k * 0.3))
      c.quadraticCurveTo(-r * 0.3, -r * (1.35 - k), -r * 1.15, -r * (0.75 - k * 0.4))
      c.stroke()
    }
    c.fillStyle = css(pal.d)
    c.beginPath()
    c.ellipse(r * 0.66, -r * 0.1, r * 0.34, r * 0.2, 0.1, 0, TAU)
    c.fill()
  })
  pop(2, () => {
    c.fillStyle = ac
    c.beginPath()
    c.ellipse(-r * 0.1, -r * 0.3, r * 1.05, r * 1.02, 0, 2.7, 0.1)
    c.fill()
    c.strokeStyle = css(pal.d)
    c.lineWidth = r * 0.1
    c.beginPath()
    c.moveTo(-r, -r * 0.2)
    c.lineTo(r * 0.5, -r * 0.08)
    c.stroke()
    c.fillStyle = css(pal.d)
    c.beginPath()
    c.ellipse(r * 0.64, -r * 0.06, r * 0.26, r * 0.2, 0, 0, TAU)
    c.fill()
  })
  pop(3, () => {
    c.fillStyle = css(hex('#46554f'))
    c.beginPath()
    c.moveTo(r * 0.98, -r * 0.42)
    c.bezierCurveTo(r * 0.9, -r * 1.65, -r * 1.15, -r * 1.65, -r * 1.1, -r * 0.25)
    c.quadraticCurveTo(0, -r * 0.62, r * 0.98, -r * 0.42)
    c.fill()
    c.strokeStyle = css(hex('#2b3632'))
    c.lineWidth = r * 0.32
    c.lineCap = 'round'
    c.beginPath()
    c.moveTo(r * 0.86, -r * 0.46)
    c.quadraticCurveTo(0, -r * 0.68, -r * 0.98, -r * 0.28)
    c.stroke()
    c.fillStyle = ac
    c.beginPath()
    c.arc(-r * 0.15, -r * 1.4, r * 0.3, 0, TAU)
    c.fill()
  })
  pop(4, () => {
    c.strokeStyle = ac
    c.lineWidth = r * 0.3
    c.beginPath()
    c.arc(0, 0, r * 1.0, -2.75, -0.72)
    c.stroke()
  })
  if (fem)
    pop(5, () => {
      c.fillStyle = css(HAIR)
      c.beginPath()
      c.arc(-r * 0.75, -r * 1.12, r * 0.46, 0, TAU)
      c.fill()
      c.strokeStyle = ac
      c.lineWidth = r * 0.14
      c.beginPath()
      c.arc(-r * 0.56, -r * 0.86, r * 0.28, -2.2, 0.4)
      c.stroke()
    })
  c.restore()
  if (w[1] > 0.01) bike(c, ox, oy, u, w[1], pal, S, 2)
  if (w[4] > 0.3) kettle(c, u, J.wr, a2, w[4], pal, false)
  arm(J.sh, J.el, J.wr, true)
  return J
}
const dirX = (f) => -Math.cos(f),
  dirY = (f) => Math.sin(f)
function rr(c, x, y, w, h, r, f) {
  c.fillStyle = f
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  c.fill()
}

function kettle(c, u, h, a, w, pal, behind) {
  const g = back((w - 0.3) / 0.7) * u
  c.save()
  c.translate(...at(h, a, 0.05 * u))
  c.rotate(-a)
  if (behind) {
    c.fillStyle = css(pal.d)
    c.beginPath()
    c.arc(0, 0.2 * g, 0.135 * g, 0, TAU)
    c.fill()
    c.save()
    c.clip()
    c.fillStyle = css(mix(pal.acc, pal.d, 0.25))
    c.fillRect(-0.2 * g, 0.19 * g, 0.4 * g, 0.05 * g)
    c.fillStyle = '#ffffff22'
    c.beginPath()
    c.arc(0.05 * g, 0.15 * g, 0.09 * g, 0, TAU)
    c.fill()
    c.restore()
  } else {
    c.strokeStyle = css(mix(pal.d, WHITE, 0.22))
    c.lineWidth = 0.035 * g
    c.beginPath()
    c.moveTo(-0.075 * g, 0.12 * g)
    c.quadraticCurveTo(-0.1 * g, 0, 0, 0)
    c.quadraticCurveTo(0.1 * g, 0, 0.075 * g, 0.12 * g)
    c.stroke()
  }
  c.restore()
}
function pole(c, u, h, gy, w, pal, S) {
  const fx = h[0] - 0.28 * u + (h[0] - S.fx) * 0.45
  c.strokeStyle = css(mix(pal.d, WHITE, 0.15), w)
  c.lineWidth = 0.022 * u
  c.lineCap = 'round'
  c.beginPath()
  c.moveTo(h[0] + 0.02 * u, h[1] - 0.06 * u)
  c.lineTo(fx, gy)
  c.stroke()
}

function bike(c, ox, oy, u, w, pal, S, part) {
  const g = smooth(w),
    P = (x, y) => [ox + x * u, oy + y * u],
    R = 0.345 * u,
    rot = S.scroll / 0.345,
    a = TAU * S.phase
  const line = (pts, col, lw) => {
    c.strokeStyle = col
    c.lineWidth = lw * u
    c.lineCap = c.lineJoin = 'round'
    c.beginPath()
    pts.forEach((p, i) => (i ? c.lineTo(...P(...p)) : c.moveTo(...P(...p))))
    c.stroke()
  }
  const bb = [-0.06, -0.29],
    ped = (q) => [bb[0] + 0.17 * Math.sin(q), bb[1] - 0.17 * Math.cos(q)],
    dk = css(pal.d),
    fr = css(WHITE),
    acc = css(pal.acc)
  c.save()
  c.globalAlpha *= g
  if (part === 0) {
    // wheels and far crank
    for (const x of [-0.53, 0.53]) {
      const [wx, wy] = P(x, -0.345)
      c.save()
      c.translate(wx, wy)
      c.scale(g, g)
      c.strokeStyle = css(WHITE, 0.5)
      c.lineWidth = 0.007 * u
      c.beginPath()
      for (let i = 0; i < 14; i++) {
        const q = rot + (i * TAU) / 14
        c.moveTo(0, 0)
        c.lineTo(Math.cos(q) * R * 0.92, Math.sin(q) * R * 0.92)
      }
      c.stroke()
      c.strokeStyle = dk
      c.lineWidth = 0.036 * u
      c.beginPath()
      c.arc(0, 0, R - 0.018 * u, 0, TAU)
      c.stroke()
      c.strokeStyle = acc
      c.lineWidth = 0.016 * u
      c.beginPath()
      c.arc(0, 0, R - 0.045 * u, 0, TAU)
      c.stroke()
      c.fillStyle = dk
      c.beginPath()
      c.arc(0, 0, 0.035 * u, 0, TAU)
      c.fill()
      c.restore()
    }
    line([bb, ped(a + Math.PI)], css(mix(pal.d, WHITE, 0.3)), 0.03)
  } else if (part === 1) {
    line([[-0.53, -0.345], bb, [-0.2, -0.78], [-0.53, -0.345]], css(mix(WHITE, pal.h1, 0.35)), 0.026)
    line([bb, [0.36, -0.72]], fr, 0.05)
    line(
      [
        [-0.2, -0.78],
        [0.34, -0.83],
      ],
      fr,
      0.036,
    )
    line([bb, [-0.235, -0.9]], fr, 0.036)
    line(
      [
        [0.33, -0.86],
        [0.37, -0.7],
        [0.53, -0.345],
      ],
      fr,
      0.036,
    )
    line(
      [
        [-0.36, -0.915],
        [-0.14, -0.925],
      ],
      dk,
      0.045,
    )
    line(
      [
        [0.33, -0.86],
        [0.32, -0.93],
        [0.42, -0.95],
      ],
      dk,
      0.032,
    )
    const [bx, by] = P(...bb)
    c.strokeStyle = dk
    c.lineWidth = 0.02 * u
    c.beginPath()
    c.arc(bx, by, 0.085 * u, 0, TAU)
    c.stroke()
    line(
      [
        [-0.53, -0.38],
        [-0.06, -0.375],
      ],
      dk,
      0.009,
    )
    line(
      [
        [-0.53, -0.31],
        [-0.06, -0.205],
      ],
      dk,
      0.009,
    )
    line([bb, ped(a)], css(mix(pal.d, WHITE, 0.5)), 0.032)
    const p = ped(a)
    line(
      [
        [p[0] - 0.05, p[1] + 0.01],
        [p[0] + 0.05, p[1] + 0.01],
      ],
      dk,
      0.03,
    )
  } else {
    c.strokeStyle = dk
    c.lineWidth = 0.036 * u
    c.lineCap = 'round'
    c.beginPath()
    c.moveTo(...P(0.42, -0.95))
    c.bezierCurveTo(...P(0.54, -0.97), ...P(0.52, -0.78), ...P(0.38, -0.8))
    c.stroke()
  }
  c.restore()
}

/* ---------- landscape ---------- */
function hills(c, W, H, gy, u, S, par, base, amp, freq, col, seed, flat) {
  c.fillStyle = col
  c.beginPath()
  c.moveTo(0, H)
  const y0 = gy - base * u * (1 - flat)
  for (let x = 0; x <= W + 10; x += 10) {
    const q = ((x - W / 2) / u) * freq + S.scroll * par * freq + seed
    c.lineTo(x, y0 - (noise(q) + 0.4 * noise(q * 2.7 + 9)) * amp * u * (1 - flat))
  }
  c.lineTo(W, H)
  c.fill()
}
function row(W, u, S, sp, par, seed, fn, pad = 2) {
  const o = S.scroll * par,
    h = W / 2 / u + pad
  for (let i = Math.floor((o - h) / sp); i <= Math.ceil((o + h) / sp); i++) {
    const r = hash(i * 3.3 + seed)
    fn(W / 2 + ((i + (r - 0.5) * 0.6) * sp - o) * u, r, hash(i + seed * 7), i)
  }
}
const blob = (c, x, y, a, b) => {
  c.moveTo(x + a, y)
  c.ellipse(x, y, a, b, 0, 0, TAU)
}
function pine(c, x, y, h, col, col2) {
  // Scots pine: bare leaning trunk with flat clouds of needles
  c.strokeStyle = col
  c.lineWidth = h * 0.035
  c.lineCap = 'round'
  c.beginPath()
  c.moveTo(x, y)
  c.quadraticCurveTo(x + h * 0.05, y - h * 0.5, x - h * 0.02, y - h * 0.9)
  c.lineWidth = h * 0.02
  c.moveTo(x + h * 0.015, y - h * 0.66)
  c.lineTo(x + h * 0.12, y - h * 0.74)
  c.moveTo(x + h * 0.01, y - h * 0.6)
  c.lineTo(x - h * 0.1, y - h * 0.7)
  c.stroke()
  c.fillStyle = col
  c.beginPath()
  for (const [a, b, q] of [
    [-0.12, 0.71, 0.062],
    [0.14, 0.76, 0.07],
    [-0.1, 0.8, 0.08],
    [0.05, 0.8, 0.075],
    [0.1, 0.87, 0.075],
    [-0.05, 0.89, 0.085],
    [0.02, 0.97, 0.07],
  ])
    blob(c, x + h * a, y - h * b, h * q * 1.15, h * q * 0.82)
  c.fill()
  c.fillStyle = col2
  c.beginPath()
  for (const [a, b, q] of [
    [0.16, 0.785, 0.036],
    [-0.08, 0.83, 0.042],
    [0.12, 0.9, 0.036],
    [-0.03, 0.925, 0.042],
    [0.035, 1.0, 0.036],
  ])
    blob(c, x + h * a, y - h * b, h * q * 1.2, h * q * 0.55)
  c.fill()
}
function fir(c, x, y, h, col) {
  c.fillStyle = col
  c.beginPath()
  for (let i = 0; i < 4; i++) {
    const t = y - h * (0.12 + i * 0.2),
      w = h * (0.21 - i * 0.043)
    c.moveTo(x - w, t)
    c.quadraticCurveTo(x - w * 0.25, t - h * 0.1, x, t - h * 0.33)
    c.quadraticCurveTo(x + w * 0.25, t - h * 0.1, x + w, t)
    c.quadraticCurveTo(x, t + h * 0.035, x - w, t)
  }
  c.rect(x - h * 0.014, y - h * 0.14, h * 0.028, h * 0.14)
  c.fill()
}
function mill(c, x, y, h, t, pal) {
  const d = css(mix(pal.h2, pal.d, 0.35)),
    l = css(mix(pal.h2, WHITE, 0.1))
  c.fillStyle = d
  c.beginPath()
  c.moveTo(x - h * 0.15, y)
  c.quadraticCurveTo(x - h * 0.09, y - h * 0.3, x - h * 0.075, y - h * 0.6)
  c.lineTo(x + h * 0.075, y - h * 0.6)
  c.quadraticCurveTo(x + h * 0.09, y - h * 0.3, x + h * 0.15, y)
  c.fill()
  c.fillStyle = l
  c.beginPath()
  c.moveTo(x + h * 0.02, y)
  c.lineTo(x + h * 0.01, y - h * 0.6)
  c.lineTo(x + h * 0.075, y - h * 0.6)
  c.quadraticCurveTo(x + h * 0.09, y - h * 0.3, x + h * 0.15, y)
  c.fill()
  c.fillStyle = d
  c.beginPath()
  c.ellipse(x, y - h * 0.6, h * 0.092, h * 0.075, 0, Math.PI, 0)
  c.fill()
  c.fillRect(x - h * 0.19, y - h * 0.25, h * 0.38, h * 0.018)
  c.save()
  c.translate(x, y - h * 0.63)
  c.rotate(t)
  for (let i = 0; i < 4; i++) {
    c.rotate(TAU / 4)
    c.fillStyle = css(WHITE, 0.92)
    c.fillRect(h * 0.012, h * 0.07, h * 0.07, h * 0.36)
    c.strokeStyle = d
    c.lineWidth = h * 0.012
    c.beginPath()
    c.moveTo(0, 0)
    c.lineTo(0, h * 0.45)
    for (let k = 0; k < 6; k++) {
      c.moveTo(0, h * (0.09 + k * 0.065))
      c.lineTo(h * 0.08, h * (0.09 + k * 0.065))
    }
    c.stroke()
  }
  c.fillStyle = d
  c.beginPath()
  c.arc(0, 0, h * 0.022, 0, TAU)
  c.fill()
  c.restore()
}
const LEAF = ['#e8902c', '#c9481f', '#f6c445'].map(hex)

function drawBack(c, W, H, S, L) {
  const { gy, u } = L,
    w = S.w,
    p = S.pal,
    g = c.createLinearGradient(0, 0, 0, gy)
  g.addColorStop(0, css(p.s0))
  g.addColorStop(0.5, css(p.s1))
  g.addColorStop(1, css(p.s2))
  c.fillStyle = g
  c.fillRect(0, 0, W, H)
  if (w[5] > 0.01) {
    c.fillStyle = '#fff'
    for (let i = 0; i < 90; i++) {
      c.globalAlpha = w[5] * (0.35 + 0.65 * Math.abs(Math.sin(S.t * (0.4 + hash(i)) + i))) * (1 - hash(i + 50) * 0.5)
      const r = 0.7 + hash(i + 9) * 1.5
      c.beginPath()
      c.arc(hash(i * 1.7) * W, hash(i * 2.9 + 4) * gy * 0.85, r, 0, TAU)
      c.fill()
    }
    c.globalAlpha = 1
    const q = (S.t % 7) / 0.9
    if (q < 1) {
      c.strokeStyle = css(WHITE, w[5] * Math.sin(q * Math.PI))
      c.lineWidth = 2
      c.beginPath()
      const sx = W * (0.75 - q * 0.3),
        sy = gy * (0.08 + q * 0.2)
      c.moveTo(sx, sy)
      c.lineTo(sx + u * 0.5, sy - u * 0.22)
      c.stroke()
    }
  }
  // sun or moon: low at sunrise, high at noon
  const sy = gy - u * (w[0] * 0.72 + w[1] * 2.6 + w[2] * 1.0 + w[3] * 1.7 + w[4] * 1.6 + w[5] * 2.35) - (S.lift || 0) * u,
    sx = W / 2 + Math.min(W * 0.3, u * 1.5) * (w[0] * 0.55 + w[1] * 1 + w[2] * 0.9 + w[3] * 0.75 + w[4] * 0 + w[5] * 0.95),
    sr = u * (w[0] * 0.78 + w[1] * 0.34 + w[2] * 0.5 + w[3] * 0.62 + w[4] * 1.35 + w[5] * 0.4)
  for (let i = 3; i > 0; i--) {
    c.fillStyle = css(p.sun, 0.13)
    c.beginPath()
    c.arc(sx, sy, sr * (1 + i * 0.34 + 0.03 * Math.sin(S.t * 1.4 + i)), 0, TAU)
    c.fill()
  }
  c.fillStyle = css(p.sun, 1 - w[4] * 0.72)
  c.beginPath()
  c.arc(sx, sy, sr, 0, TAU)
  c.fill()
  if (w[5] > 0.01) {
    c.fillStyle = css(mix(p.sun, p.s1, 0.22), w[5])
    c.beginPath()
    blob(c, sx - sr * 0.3, sy - sr * 0.2, sr * 0.22, sr * 0.2)
    blob(c, sx + sr * 0.25, sy + sr * 0.3, sr * 0.3, sr * 0.25)
    blob(c, sx + sr * 0.3, sy - sr * 0.45, sr * 0.13, sr * 0.12)
    c.fill()
  }
  const gym = smooth(w[4])
  if (gym > 0.01) {
    const wh = 3.1 * u * gym,
      n = Math.ceil(W / (1.75 * u)) + 1
    c.fillStyle = css(p.h1)
    for (let i = -n; i <= n; i++) {
      const x = W / 2 + (i + 0.5) * 1.75 * u
      c.fillRect(x - 0.09 * u, gy - wh * 1.6, 0.18 * u, wh * 1.6)
    }
    c.strokeStyle = css(p.h1, 0.55 * gym)
    c.lineWidth = 0.03 * u
    c.beginPath()
    for (let k = 1; k < 7; k++) {
      c.moveTo(0, gy - (0.62 + k * 0.62) * u * gym)
      c.lineTo(W, gy - (0.62 + k * 0.62) * u * gym)
    }
    for (let i = -n; i <= n; i++)
      for (const o of [0.58, 1.16]) {
        const x = W / 2 + (i + 0.5) * 1.75 * u + o * u
        c.moveTo(x, gy - 0.6 * u)
        c.lineTo(x, gy - wh * 1.6)
      }
    c.stroke()
  }
  const cl = w[1] + w[2] * 0.8 + w[0] * 0.35
  if (cl > 0.01)
    row(W, u, { scroll: S.scroll * 0.02 + S.t * 0.02 }, 1.9, 1, 4, (x, r, q) => {
      const y = gy - u * (1.5 + q * 1.6),
        s = u * (0.2 + r * 0.22)
      c.fillStyle = css(mix(p.s2, WHITE, 0.55), cl * 0.75)
      c.beginPath()
      blob(c, x, y, s * 1.5, s * 0.28)
      blob(c, x - s * 0.4, y - s * 0.22, s * 0.55, s * 0.38)
      blob(c, x + s * 0.35, y - s * 0.3, s * 0.7, s * 0.5)
      c.fill()
    })
}

function drawFront(c, W, H, S, L) {
  const { gy, u, cx } = L,
    w = S.w,
    p = S.pal,
    t = S.t
  S.fx = cx
  const gym = smooth(w[4]),
    G = (i) => back(w[i])
  // gym windows rise while the hills sink
  if (gym > 0.01) {
    c.fillStyle = css(p.h1)
    c.fillRect(0, gy - 0.62 * u * gym, W, 0.62 * u)
    c.fillStyle = css(p.h2)
    c.fillRect(0, gy - 0.62 * u * gym, W, 0.05 * u)
  }
  hills(c, W, H, gy, u, S, 0.05, 0.36, 0.62, 0.42, css(p.h0), 3, gym)
  if (w[5] > 0.01) row(W, u, S, 0.42, 0.09, 21, (x, r) => fir(c, x, gy - 0.1 * u, u * (0.75 + r * 0.55) * G(5), css(mix(p.h1, p.h0, 0.55))))
  if (w[3] > 0.01)
    row(W, u, S, 0.3, 0.1, 31, (x, r, q) => {
      const h = u * (1.05 + r * 0.4) * G(3)
      c.fillStyle = css(mix(p.h0, p.s2, 0.28))
      c.fillRect(x, gy - h, 0.055 * u, h)
      c.beginPath()
      blob(c, x, gy - h, u * (0.26 + q * 0.16), u * 0.3 * G(3))
      c.fill()
    })
  hills(c, W, H, gy, u, S, 0.13, 0.2, 0.4, 0.6, css(p.h1), 17, gym)
  if (w[1] > 0.01) row(W, u, S, 4.6, 0.13, 5, (x, r) => mill(c, x, gy - 0.22 * u, u * (1.5 + r * 0.5) * G(1), t * 0.7 + r * 6, p))
  if (w[0] > 0.01)
    row(W, u, S, 0.95, 0.16, 9, (x, r) => pine(c, x, gy - 0.15 * u, u * (0.75 + r * 0.5) * G(0), css(mix(p.h2, p.h1, 0.35)), css(mix(p.h1, p.h0, 0.4))))
  if (w[2] > 0.01) row(W, u, S, 0.55, 0.14, 12, (x, r) => fir(c, x, gy - 0.12 * u, u * (0.4 + r * 0.4) * G(2), css(mix(p.h1, p.h2, 0.4))))
  hills(c, W, H, gy, u, S, 0.3, 0.06, 0.2, 0.9, css(p.h2), 41, gym)
  if (w[1] > 0.01)
    row(W, u, S, 0.95, 0.32, 15, (x, r) => {
      const h = u * (0.95 + r * 0.4) * G(1)
      c.fillStyle = css(mix(p.h2, p.d, 0.3))
      c.beginPath()
      blob(c, x, gy - h * 0.52, h * 0.13, h * 0.5)
      c.fill()
      c.fillStyle = css(mix(p.h2, p.h1, 0.5))
      c.beginPath()
      blob(c, x + h * 0.04, gy - h * 0.58, h * 0.055, h * 0.38)
      c.fill()
    })
  if (w[3] > 0.01)
    row(W, u, S, 1.9, 0.42, 52, (x, r) => {
      const g = G(3),
        h = 4.6 * u * g,
        b = u * (0.075 + r * 0.05)
      c.fillStyle = css(mix(p.h2, p.d, 0.2))
      c.beginPath()
      c.moveTo(x - b * 1.7, gy + 4)
      c.quadraticCurveTo(x - b * 0.9, gy - u * 0.3, x - b * 0.8, gy - h)
      c.lineTo(x + b * 0.8, gy - h)
      c.quadraticCurveTo(x + b * 0.9, gy - u * 0.3, x + b * 1.7, gy + 4)
      c.fill()
      c.fillStyle = css(mix(p.h1, p.h2, 0.35))
      c.fillRect(x + b * 0.15, gy - h, b * 0.55, h - u * 0.2)
    })
  if (gym > 0.01) {
    // dumbbell rack
    const y = gy - 0.5 * u * gym
    c.fillStyle = css(p.d)
    for (const sd of [-1, 1]) {
      const X = cx + sd * 1.85 * u
      for (const k of [0, 1]) {
        c.fillRect(X - 0.75 * u, y + k * 0.27 * u, 1.5 * u, 0.035 * u)
        for (let i = 0; i < 4; i++) {
          const x = X - 0.56 * u + i * 0.37 * u,
            q = 0.075 + 0.012 * i
          c.fillStyle = css(mix(p.d, p.acc, i === (k ? 2 : 1) ? 0.75 : 0.13))
          c.beginPath()
          c.roundRect(x - 0.1 * u, y + k * 0.27 * u - q * 2 * u, 0.2 * u, q * 2 * u, 0.04 * u)
          c.fill()
          c.fillStyle = css(p.d)
        }
      }
      c.fillRect(X - 0.72 * u, y, 0.045 * u, gy - y)
      c.fillRect(X + 0.68 * u, y, 0.045 * u, gy - y)
    }
  }
  // ground, which becomes water for swimming
  const wat = smooth(w[2]),
    wave = (x, k) =>
      (Math.sin((x / u) * 3.1 + t * 1.9 + S.scroll * 2.4 + k) * 0.028 + Math.sin((x / u) * 7.3 - t * 2.3 + S.scroll * 4 + k * 2) * 0.012) * u * wat
  const gr = c.createLinearGradient(0, gy, 0, H)
  gr.addColorStop(0, css(p.g))
  gr.addColorStop(0.55, css(p.d))
  gr.addColorStop(1, css(p.d))
  const surf = (dy, k) => {
    c.beginPath()
    c.moveTo(0, H)
    for (let x = 0; x <= W + 8; x += 8) c.lineTo(x, gy + dy + wave(x, k))
    c.lineTo(W, H)
    c.closePath()
  }
  if (wat > 0.01) {
    surf(-0.1 * u * wat, 2)
    c.fillStyle = css(mix(p.path, WHITE, 0.15), wat)
    c.fill()
  }
  surf(-0.03 * u * wat, 0)
  c.fillStyle = gr
  c.fill()
  if (wat < 0.99) {
    c.globalAlpha = 1 - wat
    c.fillStyle = css(p.path)
    c.beginPath()
    c.moveTo(0, gy)
    c.lineTo(W, gy)
    c.lineTo(W, gy + 0.17 * u)
    for (let x = W; x >= -14; x -= 14) c.lineTo(x, gy + (0.13 + 0.05 * noise((x / u) * 2 + S.scroll * 2) * (1 - w[1] - gym)) * u)
    c.fill()
    if (w[1] > 0.01) {
      c.fillStyle = css(WHITE, w[1])
      row(W, u, S, 0.9, 1, 0, () => 0)
      const o = S.scroll % 1.1
      for (let x = -o - Math.ceil(W / u); x < W / u + 1; x += 1.1) c.fillRect(cx + x * u, gy + 0.085 * u, 0.5 * u, 0.022 * u)
    }
    c.globalAlpha = 1
  }
  if (w[0] > 0.01)
    row(W, u, S, 0.2, 1, 61, (x, r, q) => {
      const h = u * (0.07 + r * 0.09) * G(0)
      c.fillStyle = css(mix(p.h2, p.h1, q))
      c.beginPath()
      blob(c, x, gy + 0.19 * u - h * 0.3, u * 0.13, h)
      c.fill()
      c.fillStyle = css(mix(p.h1, p.s2, 0.45))
      for (let k = 0; k < 4; k++) c.fillRect(x + (hash(k + r * 9) - 0.5) * 0.2 * u, gy + 0.19 * u - h * (0.4 + hash(k + q * 7) * 0.8), 0.018 * u, 0.018 * u)
    })
  if (w[3] > 0.01)
    row(W, u, S, 0.13, 1, 71, (x, r, q) => {
      c.fillStyle = css(LEAF[(q * 3) | 0], w[3])
      c.save()
      c.translate(x, gy + (0.03 + r * 0.22) * u)
      c.rotate(q * 6)
      c.beginPath()
      c.ellipse(0, 0, 0.032 * u, 0.015 * u, 0, 0, TAU)
      c.fill()
      c.restore()
    })
  if (w[5] > 0.01) {
    c.fillStyle = css(p.acc, w[5])
    c.beginPath()
    c.moveTo(cx - 1.02 * u * G(5), gy - 0.01 * u)
    c.lineTo(cx + 0.82 * u * G(5), gy - 0.01 * u)
    c.lineTo(cx + 0.92 * u * G(5), gy + 0.07 * u)
    c.lineTo(cx - 1.1 * u * G(5), gy + 0.07 * u)
    c.fill()
    c.fillStyle = css(mix(p.acc, p.d, 0.4), w[5])
    c.fillRect(cx - 1.1 * u * G(5), gy + 0.07 * u, 2.02 * u * G(5), 0.022 * u)
  }
  if (S.nofig) {
    tent(c, cx, gy, u, p, t)
    return
  }
  // shadow and ribbons behind the athlete
  const P = S.pose || blend(S.all || w, S.phase, S.I)
  if (wat < 0.95) {
    const air = clamp(1 - (-P[1] - 0.8) * 1.2, 0.5, 1)
    c.fillStyle = css(p.d, 0.32 * (1 - wat))
    c.beginPath()
    c.ellipse(cx - 0.06 * u, gy + 0.055 * u, u * lerp(0.4, 0.72, w[1]) * air, 0.032 * u, 0, 0, TAU)
    c.fill()
  }
  if (S.trails) ribbons(c, S, L)
  const J = athlete(c, cx, gy, u, P, w, p, S)
  S.J = J
  if (wat > 0.01) {
    // water over the body, foam and light underneath
    surf(0.05 * u, 1)
    c.fillStyle = css(p.g, 0.55 * wat)
    c.fill()
    c.strokeStyle = css(WHITE, 0.85 * wat)
    c.lineWidth = 0.022 * u
    c.lineCap = 'round'
    for (let i = 0; i < 9; i++) {
      const x = cx + ((((i * 0.53 - S.scroll * 1 - i * i * 0.07) % 4.6) + 4.6) % 4.6) * u - 2.3 * u
      c.globalAlpha = 0.7
      c.beginPath()
      c.moveTo(x, gy + 0.05 * u + wave(x, 1))
      c.quadraticCurveTo(x + 0.1 * u, gy + 0.035 * u + wave(x, 1), x + 0.24 * u, gy + 0.05 * u + wave(x + 0.24 * u, 1))
      c.stroke()
    }
    c.globalAlpha = 1
    c.fillStyle = css(p.path, 0.13 * wat)
    for (let i = 0; i < 6; i++) {
      const x = W / 2 + ((i - 2.5) * W) / 5 + Math.sin(t * 0.4 + i) * 30,
        b = u * (0.12 + 0.1 * hash(i))
      c.beginPath()
      c.moveTo(x, gy + 0.1 * u)
      c.lineTo(x + b, gy + 0.1 * u)
      c.lineTo(x - u * 0.7 + b * 3, H)
      c.lineTo(x - u * 0.7 - b, H)
      c.fill()
    }
  }
  if (S.parts) particles(c, S, L)
}
function tent(c, x, y, u, p, t) {
  const f = 1 + Math.sin(t * 5) * 0.04 + Math.sin(t * 13) * 0.02
  c.fillStyle = css(p.sun, 0.1)
  c.beginPath()
  c.arc(x, y - 0.3 * u, u * 0.95 * f, 0, TAU)
  c.fill()
  c.fillStyle = css(mix(p.acc, p.d, 0.45))
  c.beginPath()
  c.moveTo(x - 0.75 * u, y)
  c.lineTo(x + 0.1 * u, y - 0.85 * u)
  c.lineTo(x + 0.85 * u, y)
  c.fill()
  c.fillStyle = css(p.acc)
  c.beginPath()
  c.moveTo(x - 0.75 * u, y)
  c.lineTo(x + 0.1 * u, y - 0.85 * u)
  c.lineTo(x + 0.3 * u, y)
  c.fill()
  c.fillStyle = css(p.sun)
  c.beginPath()
  c.moveTo(x - 0.38 * u, y)
  c.lineTo(x + 0.02 * u, y - 0.6 * u)
  c.quadraticCurveTo(x + 0.02 * u, y - 0.2 * u, x + 0.1 * u, y)
  c.fill()
}

/* light ribbons drawn by hand and foot */
function ribbons(c, S, L) {
  const a = clamp(0.25 + S.I * 0.9) * (1 - S.w[5] * 0.3)
  ;[
    ['wr', 0.034],
    ['an', 0.046],
  ].forEach(([k, r]) => {
    const h = S.trails[k]
    if (h.length < 4) return
    for (let i = 1; i < h.length; i++) {
      const q = i / h.length,
        A = h[i - 1],
        B = h[i]
      c.strokeStyle = css(S.pal.acc, q * q * a)
      c.lineWidth = r * L.u * q
      c.lineCap = 'butt'
      c.beginPath()
      c.moveTo(L.cx + (A[0] - S.scroll) * L.u, L.gy + A[1] * L.u)
      c.lineTo(L.cx + (B[0] - S.scroll) * L.u, L.gy + B[1] * L.u)
      c.stroke()
    }
  })
}
function keepTrail(S, L) {
  for (const k of ['wr', 'an']) {
    const j = S.J && S.J[k]
    if (!j) continue
    const h = S.trails[k]
    h.push([(j[0] - L.cx) / L.u + S.scroll, (j[1] - L.gy) / L.u])
    if (h.length > 30) h.shift()
  }
}

/* particles: pollen, spray, leaves, chalk, fireflies, confetti */
function spawn(S, L, dt, W) {
  const P = S.parts,
    w = S.w,
    n = () => Math.random(),
    add = (o) => {
      if (P.length < 260) P.push(Object.assign({ a: 0, vx: 0, vy: 0, g: 0, r: 0, vr: 0 }, o))
    },
    vw = W / L.u
  const every = (r) => n() < r * dt
  if (every(9 * w[0] * (1 + S.I)))
    add({ k: 0, x: S.scroll + (n() - 0.1) * vw * 0.7, y: -n() * 1.6, vx: -0.2, vy: -0.06, life: 3, s: 0.012 + n() * 0.015, c: S.pal.sun })
  if (S.J && w[0] + w[3] * 0.4 > 0.5 && every(16 * (0.3 + S.I))) {
    const j = S.J.an,
      y = (j[1] - L.gy) / L.u
    if (y > -0.13)
      add({
        k: 0,
        x: S.scroll + (j[0] - L.cx) / L.u - 0.08,
        y: -0.01,
        vx: -0.5 - n(),
        vy: -0.4 - n() * 0.6,
        g: 2,
        life: 0.6,
        s: 0.02 + n() * 0.025,
        c: S.pal.path,
      })
  }
  if (S.J && w[2] > 0.5)
    for (const k of ['wr', 'fwr', 'an']) {
      const j = S.J[k],
        y = (j[1] - L.gy) / L.u
      if (y > -0.1 && y < 0.14 && every(k === 'an' ? 22 : 95))
        add({
          k: 0,
          x: S.scroll + (j[0] - L.cx) / L.u,
          y: -0.02,
          vx: (n() - 0.25) * 1.2 + 1,
          vy: -0.7 - n() * 1.5,
          g: 5.5,
          life: 0.8,
          s: 0.006 + n() * 0.017,
          c: WHITE,
        })
      else if (y > 0.14 && every(16)) add({ k: 2, x: S.scroll + (j[0] - L.cx) / L.u, y, vx: 0.2, vy: -0.45, life: 0.7, s: 0.006 + n() * 0.014, c: S.pal.path })
    }
  if (every(7 * w[3]))
    add({
      k: 1,
      x: S.scroll + (n() - 0.3) * vw,
      y: -3.4,
      vx: -0.35,
      vy: 0.55 + n() * 0.3,
      life: 6,
      s: 0.05 + n() * 0.03,
      r: n() * 6,
      vr: 1 + n() * 2,
      c: LEAF[(n() * 3) | 0],
    })
  if (every(5 * w[4])) add({ k: 0, x: S.scroll + (n() - 0.5) * vw, y: -n() * 2.6, vx: 0.05, vy: -0.05, life: 4, s: 0.01 + n() * 0.012, c: S.pal.sun })
  if (every(5 * w[5])) add({ k: 3, x: S.scroll + (n() - 0.5) * vw, y: -n() * 1.2, vx: (n() - 0.5) * 0.25, vy: -0.05, life: 5, s: 0.022, c: hex('#f3f59a') })
  for (let i = P.length; i--;) {
    const o = P[i]
    o.a += dt
    if (o.a > o.life) {
      P.splice(i, 1)
      continue
    }
    o.vy += o.g * dt
    o.x += o.vx * dt + (o.k === 1 ? Math.sin(o.a * 2 + o.r) * 0.3 * dt : 0)
    o.y += o.vy * dt
    o.r += o.vr * dt
    if (o.k === 4) {
      o.vx *= 1 - dt * 1.6
      o.vy = Math.min(o.vy, 0.9)
    }
  }
}
function burst(S) {
  for (let i = 0; i < 170; i++) {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.1,
      v = 2.4 + Math.random() * 4.6
    S.parts.push({
      k: 4,
      a: 0,
      x: S.scroll + (Math.random() - 0.5) * 0.5,
      y: -0.6,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v,
      g: 4.6,
      r: Math.random() * 6,
      vr: 4 + Math.random() * 8,
      life: 3.4,
      s: 0.05 + Math.random() * 0.05,
      c: SPORTS[i % 6].c.acc,
    })
  }
}
function particles(c, S, L) {
  for (const o of S.parts) {
    const x = L.cx + (o.x - S.scroll) * L.u,
      y = L.gy + o.y * L.u,
      q = o.a / o.life,
      al = Math.min(1, q * 8) * Math.min(1, (1 - q) * 3) * (o.k === 1 ? S.w[3] : o.k === 3 ? S.w[5] : 1),
      s = o.s * L.u
    if (o.k === 1 || o.k === 4) {
      c.save()
      c.translate(x, y)
      c.rotate(o.r)
      c.scale(1, Math.cos(o.r * 1.7))
      c.fillStyle = css(o.c, al)
      if (o.k === 1) {
        c.beginPath()
        c.ellipse(0, 0, s, s * 0.45, 0, 0, TAU)
        c.fill()
      } else c.fillRect(-s, -s * 0.45, s * 2, s * 0.9)
      c.restore()
    } else if (o.k === 3) {
      const f = al * (0.4 + 0.6 * Math.sin(o.a * 4) ** 2)
      c.fillStyle = css(o.c, f * 0.22)
      c.beginPath()
      c.arc(x, y, s * 3, 0, TAU)
      c.fill()
      c.fillStyle = css(o.c, f)
      c.beginPath()
      c.arc(x, y, s, 0, TAU)
      c.fill()
    } else {
      c.fillStyle = css(o.c, al * 0.85)
      c.beginPath()
      c.arc(x, y, s, 0, TAU)
      c.fill()
    }
  }
  const I = clamp((S.I - 0.55) / 0.45) * (S.w[0] + S.w[1])
  if (I > 0.02) {
    c.strokeStyle = css(WHITE, 0.5 * I)
    c.lineWidth = 2
    c.lineCap = 'round'
    c.beginPath()
    for (let i = 0; i < 12; i++) {
      const q = (hash(i) + S.scroll * 0.16 * (1 + hash(i + 3))) % 1,
        x = L.cx + (1 - q) * 5 * L.u - 2.5 * L.u,
        y = L.gy - (0.15 + hash(i + 8) * 2) * L.u
      c.moveTo(x, y)
      c.lineTo(x + (0.2 + hash(i + 5) * 0.4) * L.u, y)
    }
    c.stroke()
  }
}
const one = (i) => SPORTS.map((_, k) => (k === i ? 1 : 0))
// S.gait (optional): the movement differs from the scenery, such as walking breaks in a run
function advance(S, dt) {
  let r = 0,
    st = 0
  ;(S.gait || S.w).forEach((v, i) => {
    const q = lerp(...SPORTS[i].rate, S.I)
    r += v * q
    st += v * q * (SPORTS[i].speed ? SPORTS[i].speed(S.I) : SPORTS[i].stride)
  })
  if (S.cheer) {
    r = lerp(r, 0.8, S.cheer)
    st *= 1 - S.cheer
  }
  S.phase += r * dt
  S.scroll += st * dt
  S.t += dt
}

export {
  WALK_STRIDE,
  walkReach,
  TAU,
  D,
  clamp,
  lerp,
  smooth,
  back,
  hash,
  hex,
  css,
  mix,
  BLACK,
  WHITE,
  SPORTS,
  palette,
  TH,
  SH,
  ik,
  POSES,
  blend,
  FO,
  Fig,
  athlete,
  rr,
  drawBack,
  drawFront,
  ribbons,
  keepTrail,
  spawn,
  burst,
  particles,
  one,
  advance,
}
