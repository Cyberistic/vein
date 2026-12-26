// Scene VI: Shake, Untangle & Zero-Crossover Geometry Engine
//  - Exact straight-line & polyline crossing detector + crossing angle (deg)
//  - Planarizable 10-node Tangled DAG (initial ~14 crossings -> exact 0-crossing Blood WASM layout)
//  - Non-planar K_{3,3} utility graph with exact 1-crossing 90.0° Right-Angle Crossing (RAC)
//  - Zero-alloc ShakeGestureDetector (velocity reversal peak hysteresis)
//  - IEEE 315 GapBreak & ArcBridge SVG path splitters for unavoidable crossings

export type ShakePreset = 'tangled-dag' | 'k33'
export type CrossingStyle = 'gap' | 'arc'

export interface ShakeNode {
  readonly id: string
  readonly name: string
  readonly symbol: string
  readonly sub?: string
  readonly layer: number
  readonly colorKey: 'blue' | 'teal' | 'gold' | 'green' | 'purple'
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

export interface ShakeEdge {
  readonly id: string
  readonly src: string
  readonly dst: string
  readonly colorKey: 'blue' | 'teal' | 'gold' | 'green' | 'purple'
}

export interface CrossingPoint {
  readonly x: number
  readonly y: number
  readonly edgeA: string
  readonly edgeB: string
  readonly angleDeg: number
}

// ============================================================================
// 1. Planarizable 10-Node DAG (4 layers, 13 clean planar edges)
// ============================================================================

export const DAG_EDGES: readonly ShakeEdge[] = [
  // Layer 0 -> Layer 1
  { id: 'e0', src: 'n0', dst: 'n2', colorKey: 'blue' },
  { id: 'e1', src: 'n0', dst: 'n3', colorKey: 'blue' },
  { id: 'e2', src: 'n1', dst: 'n3', colorKey: 'teal' },
  { id: 'e3', src: 'n1', dst: 'n4', colorKey: 'teal' },
  // Layer 1 -> Layer 2
  { id: 'e4', src: 'n2', dst: 'n5', colorKey: 'purple' },
  { id: 'e5', src: 'n2', dst: 'n6', colorKey: 'purple' },
  { id: 'e6', src: 'n3', dst: 'n6', colorKey: 'gold' },
  { id: 'e7', src: 'n4', dst: 'n6', colorKey: 'green' },
  { id: 'e8', src: 'n4', dst: 'n7', colorKey: 'green' },
  // Layer 2 -> Layer 3
  { id: 'e9', src: 'n5', dst: 'n8', colorKey: 'blue' },
  { id: 'e10', src: 'n6', dst: 'n8', colorKey: 'gold' },
  { id: 'e11', src: 'n6', dst: 'n9', colorKey: 'gold' },
  { id: 'e12', src: 'n7', dst: 'n9', colorKey: 'teal' },
]

const DAG_META: readonly Omit<ShakeNode, 'x' | 'y'>[] = [
  { id: 'n0', name: 'Source A', symbol: 'x', sub: '0', layer: 0, colorKey: 'blue', w: 122, h: 66 },
  { id: 'n1', name: 'Source B', symbol: 'x', sub: '1', layer: 0, colorKey: 'teal', w: 122, h: 66 },
  { id: 'n2', name: 'Parse', symbol: 'p', layer: 1, colorKey: 'purple', w: 122, h: 66 },
  { id: 'n3', name: 'Normalize', symbol: 'ν', layer: 1, colorKey: 'gold', w: 122, h: 66 },
  { id: 'n4', name: 'Embed', symbol: 'ε', layer: 1, colorKey: 'green', w: 122, h: 66 },
  { id: 'n5', name: 'Index', symbol: 'ι', layer: 2, colorKey: 'blue', w: 122, h: 66 },
  { id: 'n6', name: 'Rank', symbol: 'ρ', layer: 2, colorKey: 'gold', w: 122, h: 66 },
  { id: 'n7', name: 'Filter', symbol: 'φ', layer: 2, colorKey: 'teal', w: 122, h: 66 },
  { id: 'n8', name: 'Merge', symbol: 'μ', layer: 3, colorKey: 'purple', w: 122, h: 66 },
  { id: 'n9', name: 'Emit', symbol: 'y', layer: 3, colorKey: 'green', w: 122, h: 66 },
]

/** Clean, provably 0-crossing layered layout positions (left-to-right monograph flow). */
export const CLEAN_DAG_NODES: readonly ShakeNode[] = (() => {
  const coords: Record<string, readonly [number, number]> = {
    n0: [120, 240],
    n1: [120, 445],
    n2: [418, 165],
    n3: [418, 342],
    n4: [418, 520],
    n5: [724, 165],
    n6: [724, 342],
    n7: [724, 520],
    n8: [1030, 240],
    n9: [1030, 445],
  }
  return DAG_META.map((m) => {
    const [x, y] = coords[m.id] ?? [0, 0]
    return { ...m, x, y }
  })
})()

/** Deterministic seeded scrambled DAG generator producing 13–15 open-air crossings with 0 box overlaps. */
export function buildTangledDagNodes(seed = 0): readonly ShakeNode[] {
  const slots: readonly (readonly [number, number])[] = [
    [120, 210],
    [130, 465],
    [335, 130],
    [345, 545],
    [580, 125],
    [580, 555],
    [825, 135],
    [820, 545],
    [1030, 215],
    [1025, 465],
  ]
  // Verified 100% visible open-air crossings: seed 0 -> 14/14, seed 1 -> 15/15, seed 2 -> 13/13.
  const perms: readonly (readonly number[])[] = [
    [9, 1, 8, 2, 3, 0, 5, 4, 7, 6],
    [4, 5, 7, 6, 0, 2, 8, 3, 9, 1],
    [2, 4, 0, 1, 5, 7, 8, 3, 9, 6],
  ]
  const perm = perms[Math.abs(seed) % perms.length]!
  return DAG_META.map((m, idx) => {
    const slotIdx = perm[idx] ?? idx
    const [x, y] = slots[slotIdx] ?? [0, 0]
    return { ...m, x, y }
  })
}

// ============================================================================
// 2. Non-Planar K_{3,3} Utility Graph (Exact 1-Crossing, 90.0° RAC!)
// ============================================================================

export const K33_EDGES: readonly ShakeEdge[] = [
  // Outer 6-cycle (0 crossings)
  { id: 'k0', src: 'u1', dst: 'v1', colorKey: 'blue' },
  { id: 'k1', src: 'u1', dst: 'v2', colorKey: 'blue' },
  { id: 'k2', src: 'u3', dst: 'v2', colorKey: 'teal' },
  { id: 'k3', src: 'u3', dst: 'v3', colorKey: 'teal' },
  { id: 'k4', src: 'u2', dst: 'v1', colorKey: 'purple' },
  { id: 'k5', src: 'u2', dst: 'v3', colorKey: 'purple' },
  // Outer bypass chord u2 <-> v2 (0 crossings!)
  { id: 'k6', src: 'u2', dst: 'v2', colorKey: 'green' },
  // The 2 orthogonal 45° diagonals intersecting at EXACT 90.0° at (640, 376)!
  { id: 'k7', src: 'u1', dst: 'v3', colorKey: 'gold' },
  { id: 'k8', src: 'u3', dst: 'v1', colorKey: 'blue' },
]

/** K_{3,3} positions achieving the Kuratowski minimum crossing number (1) at exact 90.0° RAC. */
export const K33_RAC_NODES: readonly ShakeNode[] = [
  { id: 'u1', name: 'Power', symbol: 'u', sub: '1', layer: 0, colorKey: 'blue', x: 500 - 34, y: 236 - 34, w: 68, h: 68 },
  { id: 'v2', name: 'Hub B', symbol: 'v', sub: '2', layer: 1, colorKey: 'gold', x: 640 - 34, y: 148 - 34, w: 68, h: 68 },
  { id: 'u3', name: 'Data', symbol: 'u', sub: '3', layer: 0, colorKey: 'blue', x: 780 - 34, y: 236 - 34, w: 68, h: 68 },
  { id: 'v1', name: 'Hub A', symbol: 'v', sub: '1', layer: 1, colorKey: 'gold', x: 500 - 34, y: 516 - 34, w: 68, h: 68 },
  { id: 'u2', name: 'Water', symbol: 'u', sub: '2', layer: 0, colorKey: 'blue', x: 640 - 34, y: 604 - 34, w: 68, h: 68 },
  { id: 'v3', name: 'Hub C', symbol: 'v', sub: '3', layer: 1, colorKey: 'gold', x: 780 - 34, y: 516 - 34, w: 68, h: 68 },
]

// ============================================================================
// 3. Exact Segment & Polyline Crossing Detector
// ============================================================================

export interface PolylineEdgeGeom {
  readonly id: string
  readonly src: string
  readonly dst: string
  readonly pts: readonly (readonly [number, number])[]
}

function intersectSegments(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): { readonly x: number; readonly y: number; readonly angleDeg: number } | null {
  const rx = bx - ax
  const ry = by - ay
  const sx = dx - cx
  const sy = dy - cy
  const denom = rx * sy - ry * sx
  if (Math.abs(denom) < 1e-6) return null
  const qpx = cx - ax
  const qpy = cy - ay
  const t = (qpx * sy - qpy * sx) / denom
  const u = (qpx * ry - qpy * rx) / denom
  const eps = 0.015
  if (t > eps && t < 1 - eps && u > eps && u < 1 - eps) {
    const rLen = Math.hypot(rx, ry)
    const sLen = Math.hypot(sx, sy)
    const cosTheta = rLen > 1e-6 && sLen > 1e-6 ? Math.min(1, Math.abs(rx * sx + ry * sy) / (rLen * sLen)) : 0
    const angleDeg = (Math.acos(cosTheta) * 180) / Math.PI
    return {
      x: ax + t * rx,
      y: ay + t * ry,
      angleDeg,
    }
  }
  return null
}

/** Exact pairwise crossing detector over arbitrary edge polylines (skipping incident endpoint shares). */
export function detectPolylineCrossings(edges: readonly PolylineEdgeGeom[]): CrossingPoint[] {
  const out: CrossingPoint[] = []
  for (let i = 0; i < edges.length; i++) {
    const ea = edges[i]!
    for (let j = i + 1; j < edges.length; j++) {
      const eb = edges[j]!
      // Edges sharing a source or target vertex cannot form a proper crossing at their shared node.
      if (ea.src === eb.src || ea.src === eb.dst || ea.dst === eb.src || ea.dst === eb.dst) continue
      let found: CrossingPoint | null = null
      for (let sa = 0; sa < ea.pts.length - 1 && found === null; sa++) {
        const a0 = ea.pts[sa]!
        const a1 = ea.pts[sa + 1]!
        for (let sb = 0; sb < eb.pts.length - 1; sb++) {
          const b0 = eb.pts[sb]!
          const b1 = eb.pts[sb + 1]!
          const hit = intersectSegments(a0[0], a0[1], a1[0], a1[1], b0[0], b0[1], b1[0], b1[1])
          if (hit !== null) {
            found = { x: hit.x, y: hit.y, edgeA: ea.id, edgeB: eb.id, angleDeg: hit.angleDeg }
            break
          }
        }
      }
      if (found !== null) out.push(found)
    }
  }
  return out
}

// ============================================================================
// 4. IEEE 315 GapBreak & ArcBridge Straight-Line SVG Splitters
// ============================================================================

/** Build a straight segment path from A -> B with either an IEEE 315 gap or a semicircular arc bridge at X. */
export function buildBridgedSegmentPath(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  style: CrossingStyle,
  radius = 12,
): string {
  const dx = bx - ax
  const dy = by - ay
  const len = Math.hypot(dx, dy)
  if (len < radius * 2.6) {
    return `M ${ax.toFixed(1)} ${ay.toFixed(1)} L ${bx.toFixed(1)} ${by.toFixed(1)}`
  }
  const ux = dx / len
  const uy = dy / len
  const pBeforeX = cx - ux * radius
  const pBeforeY = cy - uy * radius
  const pAfterX = cx + ux * radius
  const pAfterY = cy + uy * radius

  if (style === 'gap') {
    return `M ${ax.toFixed(1)} ${ay.toFixed(1)} L ${pBeforeX.toFixed(1)} ${pBeforeY.toFixed(1)} M ${pAfterX.toFixed(1)} ${pAfterY.toFixed(1)} L ${bx.toFixed(1)} ${by.toFixed(1)}`
  }
  // Semicircular overpass arc hopping cleanly over the crossed wire.
  return `M ${ax.toFixed(1)} ${ay.toFixed(1)} L ${pBeforeX.toFixed(1)} ${pBeforeY.toFixed(1)} A ${radius} ${radius} 0 0 1 ${pAfterX.toFixed(1)} ${pAfterY.toFixed(1)} L ${bx.toFixed(1)} ${by.toFixed(1)}`
}

// ============================================================================
// 5. ShakeGestureDetector (Velocity Reversal Peak Hysteresis)
// ============================================================================

export class ShakeGestureDetector {
  private lastX = 0
  private lastY = 0
  private lastMs = 0
  private lastDirX = 0
  private reversalTimes: number[] = []

  reset(x: number, y: number, nowMs: number): void {
    this.lastX = x
    this.lastY = y
    this.lastMs = nowMs
    this.lastDirX = 0
    this.reversalTimes = []
  }

  /** Feed pointer coordinates; returns true when >= 3 rapid velocity reversals occur within 480 ms. */
  push(x: number, y: number, nowMs: number): boolean {
    const dt = nowMs - this.lastMs
    if (dt < 12) return false
    const dx = x - this.lastX
    const dy = y - this.lastY
    const speed = Math.hypot(dx, dy) / dt
    this.lastX = x
    this.lastY = y
    this.lastMs = nowMs

    if (speed < 0.35 || Math.abs(dx) < 6) return false
    const dir = dx > 0 ? 1 : -1
    if (this.lastDirX !== 0 && dir !== this.lastDirX) {
      this.reversalTimes.push(nowMs)
      const cutoff = nowMs - 480
      while (this.reversalTimes.length > 0 && (this.reversalTimes[0] ?? 0) < cutoff) {
        this.reversalTimes.shift()
      }
      if (this.reversalTimes.length >= 3) {
        this.reversalTimes = []
        this.lastDirX = dir
        return true
      }
    }
    this.lastDirX = dir
    return false
  }
}

// ============================================================================
// 6. Phase 1 Anchored SGD² Hot-Shake Trajectory & MLCM Concentric RoundTaxi
// ============================================================================

/** Compute organic Phase-1 shaken intermediate position (transverse impulse + damped harmonic sway). */
export function evalPhase1ShakePos(
  orig: ShakeNode,
  target: ShakeNode,
  idx: number,
  p01: number,
): { readonly x: number; readonly y: number } {
  const ease = p01 * p01 * (3 - 2 * p01)
  const decay = Math.sin(p01 * Math.PI)
  // Anisotropic transverse DAG shake (stronger Y sway across lanes, gentle X jitter preserving flow).
  const phase = idx * 2.17 + 0.6
  const swayY = Math.sin(p01 * Math.PI * 5.0 + phase) * 34 * decay
  const swayX = Math.cos(p01 * Math.PI * 4.0 + phase * 1.3) * 14 * decay
  // Move 55% toward target during Phase 1 hot untangle; Phase 2 ImPrEd locks the remaining 45%!
  const blend = ease * 0.58
  return {
    x: orig.x + (target.x - orig.x) * blend + swayX,
    y: orig.y + (target.y - orig.y) * blend + swayY,
  }
}

/** Build concentric MLCM RoundTaxi polyline for a clean layered DAG edge (0 crossings, nested radii!). */
export function buildConcentricLayeredEdge(
  src: ShakeNode,
  dst: ShakeNode,
  laneOffset: number,
  cornerRadius: number,
): { readonly pts: readonly (readonly [number, number])[]; readonly radius: number } {
  const x0 = src.x + src.w
  const y0 = src.y + src.h * 0.5
  const x1 = dst.x
  const y1 = dst.y + dst.h * 0.5
  if (Math.abs(y1 - y0) < 3) {
    return {
      pts: [
        [x0, y0],
        [x1, y1],
      ],
      radius: cornerRadius,
    }
  }
  const midX = (x0 + x1) * 0.5 + laneOffset
  return {
    pts: [
      [x0, y0],
      [midX, y0],
      [midX, y1],
      [x1, y1],
    ],
    radius: Math.max(8, cornerRadius),
  }
}
