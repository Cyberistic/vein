// Universal 48-Vertex Closed Contour Generators for Seamless Node Shape Morphing:
//   Circle -> Rounded -> Hexagon -> Diamond -> IC Chip -> Logic Gate -> Cylinder
// Every shape starts at angle 0 (right socket) and proceeds clockwise with uniform parameter u in [0, 1)
// so vertex-by-vertex interpolation never twists, flips, or drops sockets!

import { clamp01, lerp, type Pt2 } from './motion.ts'

export type MorphShapeKind = 'circle' | 'rounded' | 'hexagon' | 'diamond' | 'ic-chip' | 'logic-gate' | 'cylinder'

export const MORPH_SHAPE_ORDER: readonly { readonly kind: MorphShapeKind; readonly label: string }[] = [
  { kind: 'circle', label: 'Circle' },
  { kind: 'rounded', label: 'Rounded' },
  { kind: 'hexagon', label: 'Hexagon' },
  { kind: 'diamond', label: 'Diamond' },
  { kind: 'ic-chip', label: 'IC Chip' },
  { kind: 'logic-gate', label: 'Logic Gate' },
  { kind: 'cylinder', label: 'Cylinder' },
]

/** Sample a closed polyline at `count` uniform arc-length intervals starting from the rightmost point (angle ~ 0). */
function resampleClosedLoop(loop: readonly Pt2[], count: number): Pt2[] {
  const n = loop.length
  if (n === 0) return []
  const cum: number[] = [0]
  for (let i = 1; i <= n; i++) {
    const a = loop[i - 1]!
    const b = loop[i % n]!
    cum.push((cum[i - 1] ?? 0) + Math.hypot(b[0] - a[0], b[1] - a[1]))
  }
  const total = cum[n] ?? 1
  const out: Pt2[] = []
  let seg = 0
  for (let k = 0; k < count; k++) {
    const d = (k / count) * total
    while (seg < n - 1 && (cum[seg + 1] ?? 0) < d) seg++
    const d0 = cum[seg] ?? 0
    const d1 = cum[seg + 1] ?? d0 + 1
    const f = d1 > d0 ? (d - d0) / (d1 - d0) : 0
    const a = loop[seg]!
    const b = loop[(seg + 1) % n]!
    out.push([lerp(a[0], b[0], f), lerp(a[1], b[1], f)])
  }
  return out
}

/** Generate an N-vertex closed contour centered at (0, 0) for any of the 7 universal Vein node shapes. */
export function sampleShapeContour(kind: MorphShapeKind, rx: number, ry: number, count = 48): Pt2[] {
  if (kind === 'circle') {
    const r = Math.min(rx, ry) * 1.05
    return Array.from({ length: count }, (_, i) => {
      const a = (i / count) * Math.PI * 2
      return [Math.cos(a) * r, Math.sin(a) * r] as Pt2
    })
  }

  if (kind === 'rounded') {
    const cr = Math.min(rx, ry) * 0.36
    const bx = rx - cr
    const by = ry - cr
    const raw: Pt2[] = []
    // Start at right center (rx, 0), go clockwise: BR -> BL -> TL -> TR -> back to (rx, 0)
    raw.push([rx, 0])
    const corners: readonly [number, number, number, number][] = [
      [bx, by, 0, Math.PI * 0.5],
      [-bx, by, Math.PI * 0.5, Math.PI],
      [-bx, -by, Math.PI, Math.PI * 1.5],
      [bx, -by, Math.PI * 1.5, Math.PI * 2],
    ]
    for (const [cx, cy, a0, a1] of corners) {
      for (let s = 0; s <= 5; s++) {
        const a = lerp(a0, a1, s / 5)
        raw.push([cx + Math.cos(a) * cr, cy + Math.sin(a) * cr])
      }
    }
    return resampleClosedLoop(raw, count)
  }

  if (kind === 'hexagon') {
    const hex: Pt2[] = []
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2
      hex.push([Math.cos(a) * rx * 1.06, Math.sin(a) * ry * 1.08])
    }
    return resampleClosedLoop(hex, count)
  }

  if (kind === 'diamond') {
    const dia: Pt2[] = [
      [rx * 1.12, 0],
      [0, ry * 1.18],
      [-rx * 1.12, 0],
      [0, -ry * 1.18],
    ]
    return resampleClosedLoop(dia, count)
  }

  if (kind === 'ic-chip') {
    // Architectural DIP IC silhouette with chamfered corners & subtle top orientation notch!
    const ch = 10
    const hw = rx * 1.04
    const hh = ry * 0.96
    const raw: Pt2[] = [
      [hw, 0],
      [hw, hh - ch],
      [hw - ch, hh],
      [-hw + ch, hh],
      [-hw, hh - ch],
      [-hw, -hh + ch],
      [-hw + ch, -hh],
      [-10, -hh],
      [-6, -hh + 8],
      [6, -hh + 8],
      [10, -hh],
      [hw - ch, -hh],
      [hw, -hh + ch],
    ]
    return resampleClosedLoop(raw, count)
  }

  if (kind === 'logic-gate') {
    // Classic IEEE D-shaped AND/Buffer logic gate silhouette!
    const hw = rx * 1.02
    const hh = ry * 0.94
    const raw: Pt2[] = []
    // Right semicircle from angle 0 -> +pi/2
    for (let s = 0; s <= 8; s++) {
      const a = lerp(0, Math.PI * 0.5, s / 8)
      raw.push([Math.cos(a) * hw * 0.92 + hw * 0.08, Math.sin(a) * hh])
    }
    // Flat back spine (bottom-left -> top-left with slight concave bevel)
    raw.push([-hw, hh])
    raw.push([-hw * 0.9, 0])
    raw.push([-hw, -hh])
    // Upper semicircle from -pi/2 -> 0
    for (let s = 0; s <= 8; s++) {
      const a = lerp(-Math.PI * 0.5, 0, s / 8)
      raw.push([Math.cos(a) * hw * 0.92 + hw * 0.08, Math.sin(a) * hh])
    }
    return resampleClosedLoop(raw, count)
  }

  // 'cylinder' — database storage drum with gently curved elliptical bottom & top caps!
  const hw = rx * 0.92
  const hh = ry * 0.82
  const cap = ry * 0.3
  const raw: Pt2[] = []
  raw.push([hw, 0])
  raw.push([hw, hh])
  for (let s = 0; s <= 10; s++) {
    const a = lerp(0, Math.PI, s / 10)
    raw.push([Math.cos(a) * hw, hh + Math.sin(a) * cap])
  }
  raw.push([-hw, -hh])
  for (let s = 0; s <= 10; s++) {
    const a = lerp(Math.PI, Math.PI * 2, s / 10)
    raw.push([Math.cos(a) * hw, -hh + Math.sin(a) * cap])
  }
  return resampleClosedLoop(raw, count)
}

/** Morph smoothly between two equal-length closed contours and emit a crisp closed SVG `<path>`. */
export function morphClosedContours(a: readonly Pt2[], b: readonly Pt2[], t: number): {
  readonly d: string
  readonly leftX: number
  readonly rightX: number
} {
  const c = clamp01(t)
  const n = Math.min(a.length, b.length)
  if (n < 3) return { d: '', leftX: -40, rightX: 40 }
  let d = ''
  let leftX = 0
  let rightX = 0
  for (let i = 0; i < n; i++) {
    const pa = a[i]!
    const pb = b[i]!
    const x = lerp(pa[0], pb[0], c)
    const y = lerp(pa[1], pb[1], c)
    if (i === 0) {
      d = `M ${x.toFixed(1)} ${y.toFixed(1)}`
      rightX = x
    } else {
      d += ` L ${x.toFixed(1)} ${y.toFixed(1)}`
    }
    if (i === Math.floor(n / 2)) leftX = x
  }
  return { d: `${d} Z`, leftX, rightX }
}
