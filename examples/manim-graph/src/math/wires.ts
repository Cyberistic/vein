// Decoupled expressive connection math:
//  1. Multi-link Verlet gravity ropes + movable/snippable cinch tie collars
//  2. Chord-relative (u, v, width) freehand calligraphic art-stroke encoder/deformer + ribbon builder
//  3. Procedural organic growing vine tendrils with tapered stems & unfurling side curls

import { manimSmooth } from './manim.ts'

export type WireDriverMode = 'physics' | 'art' | 'organic' | 'taxi'

export interface Vec2 {
  readonly x: number
  readonly y: number
}

// ============================================================================
// 1. Verlet Gravity Rope + Zip-Tie / Cinch Collar Physics
// ============================================================================

export interface RopeVertex {
  x: number
  y: number
  px: number
  py: number
}

export interface VerletWireState {
  readonly id: string
  readonly segments: number
  readonly slack: number
  readonly vertices: RopeVertex[]
}

export interface TiePin {
  readonly wireId: string
  readonly vertexIdx: number
  readonly slotOffset: number
}

export interface WireTieCollar {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly pins: readonly TiePin[]
  readonly createdAtS: number
}

export function createVerletWire(
  id: string,
  start: Vec2,
  end: Vec2,
  segments = 16,
  slack = 1.24,
): VerletWireState {
  const vertices: RopeVertex[] = []
  const dist = Math.hypot(end.x - start.x, end.y - start.y)
  const sag = Math.min(135, dist * Math.sqrt(Math.max(0.02, slack * slack - 1)) * 0.48)
  for (let i = 0; i <= segments; i++) {
    const t = i / segments
    const x = start.x + (end.x - start.x) * t
    const y = start.y + (end.y - start.y) * t + Math.sin(t * Math.PI) * sag
    vertices.push({ x, y, px: x, py: y })
  }
  return { id, segments, slack, vertices }
}

export function stepVerletWires(
  wires: readonly VerletWireState[],
  endpoints: ReadonlyMap<string, { readonly start: Vec2; readonly end: Vec2 }>,
  ties: readonly WireTieCollar[],
  dtSeconds: number,
  gravity = 940,
  iterations = 10,
): void {
  const dt = Math.min(0.028, Math.max(0.004, dtSeconds))
  const gStep = gravity * dt * dt
  const damping = 0.986

  // Build quick lookup of active tie pins per wire.
  const pinsByWire = new Map<string, { vertexIdx: number; tx: number; ty: number }[]>()
  for (const tie of ties) {
    for (const pin of tie.pins) {
      let arr = pinsByWire.get(pin.wireId)
      if (arr === undefined) {
        arr = []
        pinsByWire.set(pin.wireId, arr)
      }
      arr.push({ vertexIdx: pin.vertexIdx, tx: tie.x, ty: tie.y + pin.slotOffset })
    }
  }

  for (const wire of wires) {
    const ep = endpoints.get(wire.id)
    if (ep === undefined) continue
    const verts = wire.vertices
    const n = verts.length
    if (n < 2) continue

    // 1. Verlet velocity integration + gravity on interior vertices.
    for (let i = 1; i < n - 1; i++) {
      const v = verts[i]!
      const vx = (v.x - v.px) * damping
      const vy = (v.y - v.py) * damping
      v.px = v.x
      v.py = v.y
      v.x += vx
      v.y += vy + gStep
    }

    // Desired rest length per segment (proportional to chord with graceful slack).
    const chord = Math.max(80, Math.hypot(ep.end.x - ep.start.x, ep.end.y - ep.start.y))
    const segLen = (chord * wire.slack) / (n - 1)
    const wirePins = pinsByWire.get(wire.id)

    // 2. Iterative distance & cinch collar constraint projection.
    for (let iter = 0; iter < iterations; iter++) {
      verts[0]!.x = ep.start.x
      verts[0]!.y = ep.start.y
      verts[n - 1]!.x = ep.end.x
      verts[n - 1]!.y = ep.end.y

      if (wirePins !== undefined) {
        for (const pin of wirePins) {
          const pv = verts[pin.vertexIdx]
          if (pv !== undefined) {
            // Exact cinch lock inside collar clasp + gentle tangent alignment on neighbors.
            pv.x = pin.tx
            pv.y = pin.ty
            const prevV = verts[pin.vertexIdx - 1]
            const nextV = verts[pin.vertexIdx + 1]
            if (prevV !== undefined && pin.vertexIdx - 1 > 0) {
              prevV.y += (pin.ty - prevV.y) * 0.14
            }
            if (nextV !== undefined && pin.vertexIdx + 1 < n - 1) {
              nextV.y += (pin.ty - nextV.y) * 0.14
            }
          }
        }
      }

      for (let i = 0; i < n - 1; i++) {
        const a = verts[i]!
        const b = verts[i + 1]!
        const dx = b.x - a.x
        const dy = b.y - a.y
        const dist = Math.hypot(dx, dy)
        if (dist < 1e-5) continue
        const diff = (dist - segLen) / dist
        const aPinned = i === 0 || (wirePins !== undefined && wirePins.some((p) => p.vertexIdx === i))
        const bPinned = i + 1 === n - 1 || (wirePins !== undefined && wirePins.some((p) => p.vertexIdx === i + 1))
        if (aPinned && !bPinned) {
          b.x -= dx * diff
          b.y -= dy * diff
        } else if (!aPinned && bPinned) {
          a.x += dx * diff
          a.y += dy * diff
        } else if (!aPinned && !bPinned) {
          const half = diff * 0.5
          a.x += dx * half
          a.y += dy * half
          b.x -= dx * half
          b.y -= dy * half
        }
      }
    }

    // Final exact pin lock (endpoints + cinch collars) + finite guard.
    verts[0]!.x = ep.start.x
    verts[0]!.y = ep.start.y
    verts[n - 1]!.x = ep.end.x
    verts[n - 1]!.y = ep.end.y
    if (wirePins !== undefined) {
      for (const pin of wirePins) {
        const pv = verts[pin.vertexIdx]
        if (pv !== undefined) {
          pv.x = pin.tx
          pv.y = pin.ty
        }
      }
    }
    for (const v of verts) {
      if (!Number.isFinite(v.x) || !Number.isFinite(v.y)) {
        v.x = ep.start.x
        v.y = ep.start.y
        v.px = ep.start.x
        v.py = ep.start.y
      }
    }
  }
}

/** Gather all rope vertices near `(cx, cy)` within `radius` into a single cinch collar. */
export function buildTieCollarAt(
  tieId: string,
  cx: number,
  cy: number,
  radius: number,
  wires: readonly VerletWireState[],
  nowS: number,
): WireTieCollar | null {
  const candidates: { wireId: string; vertexIdx: number; dist: number }[] = []
  for (const w of wires) {
    let bestIdx = -1
    let bestDist = radius
    const minI = Math.max(2, Math.floor(w.vertices.length * 0.28))
    const maxI = Math.min(w.vertices.length - 3, Math.ceil(w.vertices.length * 0.72))
    for (let i = minI; i <= maxI; i++) {
      const v = w.vertices[i]!
      const d = Math.hypot(v.x - cx, v.y - cy)
      if (d <= bestDist) {
        bestDist = d
        bestIdx = i
      }
    }
    if (bestIdx >= 0) {
      candidates.push({ wireId: w.id, vertexIdx: bestIdx, dist: bestDist })
    }
  }
  if (candidates.length === 0) return null
  const spacing = 4.2
  const half = ((candidates.length - 1) * spacing) * 0.5
  const pins: TiePin[] = candidates.map((c, idx) => ({
    wireId: c.wireId,
    vertexIdx: c.vertexIdx,
    slotOffset: idx * spacing - half,
  }))
  return { id: tieId, x: cx, y: cy, pins, createdAtS: nowS }
}

/** Convert a polyline into a sleek C¹ Catmull-Rom cubic Bézier SVG path. */
export function buildCatmullRomPath(pts: readonly Vec2[]): string {
  if (pts.length === 0) return ''
  if (pts.length === 1) return `M ${pts[0]!.x.toFixed(1)} ${pts[0]!.y.toFixed(1)}`
  if (pts.length === 2) {
    return `M ${pts[0]!.x.toFixed(1)} ${pts[0]!.y.toFixed(1)} L ${pts[1]!.x.toFixed(1)} ${pts[1]!.y.toFixed(1)}`
  }
  let d = `M ${pts[0]!.x.toFixed(1)} ${pts[0]!.y.toFixed(1)}`
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]!
    const p1 = pts[i]!
    const p2 = pts[i + 1]!
    const p3 = pts[Math.min(pts.length - 1, i + 2)]!
    const c1x = p1.x + (p2.x - p0.x) / 6
    const c1y = p1.y + (p2.y - p0.y) / 6
    const c2x = p2.x - (p3.x - p1.x) / 6
    const c2y = p2.y - (p3.y - p1.y) / 6
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`
  }
  return d
}

// ============================================================================
// 2. Chord-Relative Freehand Calligraphic Art Stroke (`art-draw`)
// ============================================================================

export interface ArtStrokeWorldPoint {
  readonly x: number
  readonly y: number
  readonly width: number
}

export interface ArtStrokeUvPoint {
  readonly u: number
  readonly v: number
  readonly width: number
}

export interface ArtStrokeWire {
  readonly id: string
  readonly src: string
  readonly dst: string
  readonly colorKey: 'blue' | 'gold' | 'green' | 'purple' | 'coral'
  readonly label?: string
  readonly uvPoints: readonly ArtStrokeUvPoint[]
  readonly createdAtS: number
}

/** Smooth & resample a raw freehand pointer trail into clean evenly-spaced calligraphic samples. */
export function resampleWorldStroke(raw: readonly ArtStrokeWorldPoint[], targetCount = 44): ArtStrokeWorldPoint[] {
  if (raw.length <= 2) return [...raw]
  const cumLen: number[] = [0]
  for (let i = 1; i < raw.length; i++) {
    const prev = raw[i - 1]!
    const curr = raw[i]!
    cumLen.push(cumLen[i - 1]! + Math.hypot(curr.x - prev.x, curr.y - prev.y))
  }
  const total = cumLen[cumLen.length - 1] ?? 0
  if (total < 1) return [raw[0]!, raw[raw.length - 1]!]

  const resampled: ArtStrokeWorldPoint[] = []
  let seg = 0
  for (let k = 0; k < targetCount; k++) {
    const dist = (k / (targetCount - 1)) * total
    while (seg < cumLen.length - 2 && (cumLen[seg + 1] ?? 0) < dist) seg++
    const d0 = cumLen[seg] ?? 0
    const d1 = cumLen[seg + 1] ?? d0 + 1
    const t = d1 > d0 ? (dist - d0) / (d1 - d0) : 0
    const a = raw[seg]!
    const b = raw[seg + 1] ?? a
    resampled.push({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      width: a.width + (b.width - a.width) * t,
    })
  }

  // 2-pass Chaikin-like smoothing on interior points to eliminate mouse jitter.
  let cur = resampled
  for (let pass = 0; pass < 2; pass++) {
    const next: ArtStrokeWorldPoint[] = [cur[0]!]
    for (let i = 1; i < cur.length - 1; i++) {
      const prev = cur[i - 1]!
      const mid = cur[i]!
      const nxt = cur[i + 1]!
      next.push({
        x: prev.x * 0.25 + mid.x * 0.5 + nxt.x * 0.25,
        y: prev.y * 0.25 + mid.y * 0.5 + nxt.y * 0.25,
        width: prev.width * 0.25 + mid.width * 0.5 + nxt.width * 0.25,
      })
    }
    next.push(cur[cur.length - 1]!)
    cur = next
  }
  return cur
}

/** Encode world calligraphic stroke into chord-relative `(u, v, width)` frame so node drags preserve shape. */
export function encodeArtStroke(
  start: Vec2,
  end: Vec2,
  worldPts: readonly ArtStrokeWorldPoint[],
): ArtStrokeUvPoint[] {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const len = Math.hypot(dx, dy)
  const safeLen = len > 1e-3 ? len : 1
  const tx = len > 1e-3 ? dx / len : 1
  const ty = len > 1e-3 ? dy / len : 0
  const nx = -ty
  const ny = tx

  const resampled = resampleWorldStroke(worldPts, 42)
  const out: ArtStrokeUvPoint[] = []
  for (let i = 0; i < resampled.length; i++) {
    const p = resampled[i]!
    const rx = p.x - start.x
    const ry = p.y - start.y
    const u = (rx * tx + ry * ty) / safeLen
    const v = (rx * nx + ry * ny) / safeLen
    // Taper gently at both ends for authentic brush entry/exit.
    const t = i / Math.max(1, resampled.length - 1)
    const endTaper = Math.sin(Math.min(1, t * 5) * (Math.PI * 0.5)) * Math.sin(Math.min(1, (1 - t) * 5) * (Math.PI * 0.5))
    out.push({ u, v, width: Math.max(0.85, p.width * (0.38 + 0.62 * endTaper)) })
  }
  if (out.length >= 2) {
    out[0] = { u: 0, v: 0, width: 1.1 }
    out[out.length - 1] = { u: 1, v: 0, width: 1.1 }
  }
  return out
}

/** Reconstruct deformed world stroke points from chord-relative `(u, v, width)` coordinates. */
export function evalArtStroke(
  start: Vec2,
  end: Vec2,
  uvPoints: readonly ArtStrokeUvPoint[],
): ArtStrokeWorldPoint[] {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const len = Math.hypot(dx, dy)
  if (len < 1e-3) {
    return uvPoints.map((p) => ({ x: start.x, y: start.y, width: p.width }))
  }
  const tx = dx / len
  const ty = dy / len
  const nx = -ty
  const ny = tx
  return uvPoints.map((p) => ({
    x: start.x + (p.u * tx + p.v * nx) * len,
    y: start.y + (p.u * ty + p.v * ny) * len,
    width: p.width,
  }))
}

/** Build a closed variable-width calligraphic ink ribbon SVG `<path>` from world stroke points. */
export function buildCalligraphicRibbonPath(pts: readonly ArtStrokeWorldPoint[]): string {
  const n = pts.length
  if (n < 2) return ''
  const left: Vec2[] = []
  const right: Vec2[] = []

  for (let i = 0; i < n; i++) {
    const p = pts[i]!
    const prev = pts[Math.max(0, i - 1)]!
    const next = pts[Math.min(n - 1, i + 1)]!
    let tx = next.x - prev.x
    let ty = next.y - prev.y
    const tl = Math.hypot(tx, ty)
    if (tl < 1e-4) {
      tx = 1
      ty = 0
    } else {
      tx /= tl
      ty /= tl
    }
    const nx = -ty
    const ny = tx
    const hw = Math.max(0.45, p.width * 0.5)
    left.push({ x: p.x + nx * hw, y: p.y + ny * hw })
    right.push({ x: p.x - nx * hw, y: p.y - ny * hw })
  }

  let d = `M ${left[0]!.x.toFixed(1)} ${left[0]!.y.toFixed(1)}`
  for (let i = 1; i < n; i++) {
    const p = left[i]!
    d += ` L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`
  }
  for (let i = n - 1; i >= 0; i--) {
    const p = right[i]!
    d += ` L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`
  }
  d += ' Z'
  return d
}

/** Sculptural calligraphic stroke presets in chord-relative `(u, v, width)` coordinates. */
export function createPresetArtStrokes(): readonly ArtStrokeWire[] {
  const makeFlourish = (
    samples: number,
    vFn: (t: number) => number,
    wFn: (t: number) => number,
    uFn: (t: number) => number = (t) => t,
  ): ArtStrokeUvPoint[] => {
    const pts: ArtStrokeUvPoint[] = []
    for (let i = 0; i < samples; i++) {
      const t = i / (samples - 1)
      const env = Math.sin(t * Math.PI)
      const endFade = Math.sin(Math.min(1, t * 5.5) * Math.PI * 0.5) * Math.sin(Math.min(1, (1 - t) * 5.5) * Math.PI * 0.5)
      pts.push({
        u: i === 0 ? 0 : i === samples - 1 ? 1 : uFn(t),
        v: i === 0 || i === samples - 1 ? 0 : vFn(t) * env,
        width: 1.0 + wFn(t) * endFade,
      })
    }
    return pts
  }

  return [
    {
      id: 'art_1',
      src: 'srcA',
      dst: 'xfm',
      colorKey: 'blue',
      label: 'calligraphy · 1',
      // Graceful arching brush sweep with broad ink belly
      uvPoints: makeFlourish(
        46,
        (t) => -0.22 * Math.sin(t * Math.PI) - 0.09 * Math.sin(t * Math.PI * 2.2),
        (t) => 3.9 * Math.pow(Math.sin(t * Math.PI), 0.75) + 1.2 * Math.cos(t * Math.PI * 3),
      ),
      createdAtS: 0,
    },
    {
      id: 'art_2',
      src: 'srcB',
      dst: 'synth',
      colorKey: 'purple',
      label: 'S-flourish',
      // Expressive cursive S-curve with fountain-pen diagonal pressure swell
      uvPoints: makeFlourish(
        48,
        (t) => 0.24 * Math.sin(t * Math.PI * 2) - 0.06 * Math.sin(t * Math.PI),
        (t) => 3.5 * Math.abs(Math.sin(t * Math.PI * 1.5)) + 1.1,
      ),
      createdAtS: 0,
    },
    {
      id: 'art_3',
      src: 'xfm',
      dst: 'out',
      colorKey: 'gold',
      label: 'ribbon',
      // Sweeping upper calligraphic arch with delicate loop accent
      uvPoints: makeFlourish(
        52,
        (t) => -0.21 * Math.sin(t * Math.PI * 1.15) + 0.11 * Math.sin(t * Math.PI * 3),
        (t) => 4.2 * Math.sin(t * Math.PI * 0.85) + 0.8,
        (t) => t + 0.03 * Math.sin(t * Math.PI * 2),
      ),
      createdAtS: 0,
    },
    {
      id: 'art_4',
      src: 'synth',
      dst: 'out',
      colorKey: 'green',
      // Serene lower sweeping brushstroke
      uvPoints: makeFlourish(
        44,
        (t) => 0.2 * Math.sin(t * Math.PI) + 0.07 * Math.sin(t * Math.PI * 2.5),
        (t) => 3.4 * Math.sin(t * Math.PI) + 0.9,
      ),
      createdAtS: 0,
    },
  ]
}

// ============================================================================
// 3. Procedural Organic Growing Vine (`organic-vine`)
// ============================================================================

export interface OrganicTendril {
  readonly d: string
  readonly opacity: number
}

export interface OrganicVineGeometry {
  readonly ribbonPath: string
  readonly centerPath: string
  readonly tip: Vec2
  readonly tipProgress: number
  readonly tendrils: readonly OrganicTendril[]
  readonly labelPos: Vec2
}

/** Evaluate a smoothly growing botanical/calligraphic tendril from `start` toward `end`. */
export function evalOrganicVine(
  start: Vec2,
  end: Vec2,
  seed: number,
  rawProgress: number,
  curl = 1.0,
): OrganicVineGeometry {
  const progress = manimSmooth(Math.max(0, Math.min(1, rawProgress)))
  const dx = end.x - start.x
  const dy = end.y - start.y
  const len = Math.max(1, Math.hypot(dx, dy))
  const tx = dx / len
  const ty = dy / len
  const nx = -ty
  const ny = tx

  const sign = seed % 2 === 0 ? 1 : -1
  const phase1 = (seed * 1.73) % (Math.PI * 2)
  const phase2 = (seed * 3.19) % (Math.PI * 2)

  const samplePoint = (t: number): Vec2 => {
    const env = Math.sin(t * Math.PI)
    const arch = sign * 0.13 * env * curl
    const wave = (0.055 * Math.sin(t * Math.PI * 2.4 + phase1) + 0.024 * Math.sin(t * Math.PI * 4.5 + phase2)) * env * curl
    // Subtle living tip unfurl curl before lock-in at t == progress < 1.
    const tipCurl =
      progress < 0.98 && t > progress * 0.72
        ? Math.sin(((t - progress * 0.72) / Math.max(0.05, progress * 0.28)) * Math.PI * 0.85) *
          0.032 *
          (1 - progress) *
          sign
        : 0
    const lateral = (arch + wave + tipCurl) * len
    return {
      x: start.x + tx * (t * len) + nx * lateral,
      y: start.y + ty * (t * len) + ny * lateral,
    }
  }

  const samples = Math.max(8, Math.round(44 * Math.max(0.15, progress)))
  const strokePts: ArtStrokeWorldPoint[] = []
  const centerPts: Vec2[] = []
  for (let i = 0; i < samples; i++) {
    const u = i / (samples - 1)
    const t = u * progress
    const pt = samplePoint(t)
    // Lush organic taper: rich calligraphic stem near root -> slender budding tip.
    const width = (4.1 * (1 - u * 0.68) + 0.75 * Math.sin(t * Math.PI * 3)) * (0.45 + 0.55 * Math.min(1, progress * 2.2))
    strokePts.push({ x: pt.x, y: pt.y, width: Math.max(0.75, width) })
    centerPts.push(pt)
  }

  // Delicate botanical offshoot tendrils: smooth tangent exit sweeping cleanly into a graceful spiral curl.
  const budTs = [0.28, 0.56, 0.78]
  const tendrils: OrganicTendril[] = []
  for (let bIdx = 0; bIdx < budTs.length; bIdx++) {
    const bt = budTs[bIdx]!
    const localG = manimSmooth(Math.max(0, Math.min(1, (progress - bt) / 0.24)))
    if (localG <= 0.02) continue
    const base = samplePoint(bt)
    const ahead = samplePoint(Math.min(1, bt + 0.025))
    const btx = ahead.x - base.x
    const bty = ahead.y - base.y
    const btl = Math.max(1e-3, Math.hypot(btx, bty))
    const ux = btx / btl
    const uy = bty / btl
    const bnx = -uy
    const bny = ux
    const side = (bIdx + seed) % 2 === 0 ? 1 : -1
    const reach = (20 + (bIdx % 2) * 7) * localG

    // Single smooth sweeping botanical curl (tangent leave -> gentle arch -> delicate inward curl tip).
    const c1x = base.x + (ux * 0.65 + bnx * side * 0.18) * reach
    const c1y = base.y + (uy * 0.65 + bny * side * 0.18) * reach
    const c2x = base.x + (ux * 1.15 + bnx * side * 0.82) * reach
    const c2y = base.y + (uy * 1.15 + bny * side * 0.82) * reach
    const p1x = base.x + (ux * 0.72 + bnx * side * 1.02) * reach
    const p1y = base.y + (uy * 0.72 + bny * side * 1.02) * reach

    const c3x = p1x + (-ux * 0.34 + bnx * side * 0.14) * reach
    const c3y = p1y + (-uy * 0.34 + bny * side * 0.14) * reach
    const c4x = p1x + (-ux * 0.42 - bnx * side * 0.28) * reach
    const c4y = p1y + (-uy * 0.42 - bny * side * 0.28) * reach
    const tipX = p1x + (-ux * 0.12 - bnx * side * 0.32) * reach
    const tipY = p1y + (-uy * 0.12 - bny * side * 0.32) * reach

    const td = `M ${base.x.toFixed(1)} ${base.y.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p1x.toFixed(1)} ${p1y.toFixed(1)} C ${c3x.toFixed(1)} ${c3y.toFixed(1)}, ${c4x.toFixed(1)} ${c4y.toFixed(1)}, ${tipX.toFixed(1)} ${tipY.toFixed(1)}`
    tendrils.push({ d: td, opacity: 0.72 * localG })
  }

  const tip = centerPts[centerPts.length - 1] ?? start
  const midPt = samplePoint(0.5)
  return {
    ribbonPath: progress > 0.01 ? buildCalligraphicRibbonPath(strokePts) : '',
    centerPath: progress > 0.01 ? buildCatmullRomPath(centerPts) : '',
    tip,
    tipProgress: progress,
    tendrils,
    labelPos: midPt,
  }
}
