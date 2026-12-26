// Manim rate functions, van Wijk & Nuij (2003) optimal zoom/pan camera flight,
// Cytoscape round-taxi corner arcs, and Verlet gravity rope solver.

export interface CameraView {
  readonly cx: number
  readonly cy: number
  readonly spanW: number
}

export interface CameraFlight {
  readonly from: CameraView
  readonly to: CameraView
  readonly mode: 'zoom' | 'pan' | 'general'
  readonly rho: number
  readonly dist: number
  readonly r0: number
  readonly r1: number
  readonly sTotal: number
}

/** Normalized Manim cubic-sigmoid smooth(t) with exact endpoints 0 -> 0 and 1 -> 1. */
export function manimSmooth(t: number, inflection = 10): number {
  const x = Math.max(0, Math.min(1, t))
  const sig = (v: number): number => 1 / (1 + Math.exp(-inflection * (v - 0.5)))
  const s0 = sig(0)
  const s1 = sig(1)
  return (sig(x) - s0) / (s1 - s0)
}

/** Plan an optimal van Wijk & Nuij (2003) smooth zooming & panning geodesic. */
export function planCameraFlight(from: CameraView, to: CameraView, rho = 1.42): CameraFlight {
  const w0 = Math.max(1e-3, from.spanW)
  const w1 = Math.max(1e-3, to.spanW)
  const dx = to.cx - from.cx
  const dy = to.cy - from.cy
  const dist = Math.hypot(dx, dy)

  if (dist < 1e-4) {
    return { from: { ...from, spanW: w0 }, to: { ...to, spanW: w1 }, mode: 'zoom', rho, dist: 0, r0: 0, r1: 0, sTotal: Math.abs(Math.log(w1 / w0)) / rho }
  }

  const rho2 = rho * rho
  const b0 = (w1 * w1 - w0 * w0 + rho2 * rho2 * dist * dist) / (2 * w0 * rho2 * dist)
  const b1 = (w1 * w1 - w0 * w0 - rho2 * rho2 * dist * dist) / (2 * w1 * rho2 * dist)
  const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0)
  const r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1)
  const sTotal = (r1 - r0) / rho

  if (!Number.isFinite(sTotal) || Math.abs(sTotal) < 1e-6) {
    return { from: { ...from, spanW: w0 }, to: { ...to, spanW: w1 }, mode: 'pan', rho, dist, r0: 0, r1: 0, sTotal: 1 }
  }

  return {
    from: { ...from, spanW: w0 },
    to: { ...to, spanW: w1 },
    mode: 'general',
    rho,
    dist,
    r0,
    r1,
    sTotal,
  }
}

/** Evaluate a planned van Wijk camera flight at normalized time t in [0, 1]. */
export function evalCameraFlight(f: CameraFlight, rawT: number): CameraView {
  const t = Math.max(0, Math.min(1, rawT))
  if (t <= 0) return f.from
  if (t >= 1) return f.to
  const u = manimSmooth(t)

  if (f.mode === 'zoom') {
    const spanW = f.from.spanW * Math.pow(f.to.spanW / f.from.spanW, u)
    return { cx: f.from.cx, cy: f.from.cy, spanW }
  }
  if (f.mode === 'pan') {
    return {
      cx: f.from.cx + (f.to.cx - f.from.cx) * u,
      cy: f.from.cy + (f.to.cy - f.from.cy) * u,
      spanW: f.from.spanW + (f.to.spanW - f.from.spanW) * u,
    }
  }

  const s = u * f.sTotal
  const coshR0 = Math.cosh(f.r0)
  const sinhR0 = Math.sinh(f.r0)
  const angle = f.rho * s + f.r0
  const spanW = f.from.spanW * (coshR0 / Math.cosh(angle))
  const along = (f.from.spanW / (f.rho * f.rho)) * (coshR0 * Math.tanh(angle) - sinhR0)
  const frac = Math.max(0, Math.min(1, along / f.dist))
  return {
    cx: f.from.cx + (f.to.cx - f.from.cx) * frac,
    cy: f.from.cy + (f.to.cy - f.from.cy) * frac,
    spanW: Math.max(1e-3, spanW),
  }
}

/** Cytoscape `round-taxi` path builder converting orthogonal polylines into rounded-corner SVG paths. */
export function toRoundTaxiPath(pts: readonly (readonly [number, number])[], radius = 10): string {
  if (pts.length === 0) return ''
  if (pts.length === 1) return `M ${pts[0]![0].toFixed(1)} ${pts[0]![1].toFixed(1)}`
  let d = `M ${pts[0]![0].toFixed(1)} ${pts[0]![1].toFixed(1)}`
  for (let i = 1; i < pts.length - 1; i += 1) {
    const prev = pts[i - 1]!
    const curr = pts[i]!
    const next = pts[i + 1]!
    const dx1 = curr[0] - prev[0]
    const dy1 = curr[1] - prev[1]
    const dx2 = next[0] - curr[0]
    const dy2 = next[1] - curr[1]
    const l1 = Math.hypot(dx1, dy1)
    const l2 = Math.hypot(dx2, dy2)
    if (l1 < 1 || l2 < 1) {
      d += ` L ${curr[0].toFixed(1)} ${curr[1].toFixed(1)}`
      continue
    }
    const r = Math.min(radius, l1 * 0.42, l2 * 0.42)
    const ax = curr[0] - (dx1 / l1) * r
    const ay = curr[1] - (dy1 / l1) * r
    const bx = curr[0] + (dx2 / l2) * r
    const by = curr[1] + (dy2 / l2) * r
    d += ` L ${ax.toFixed(1)} ${ay.toFixed(1)} Q ${curr[0].toFixed(1)} ${curr[1].toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`
  }
  const last = pts[pts.length - 1]!
  d += ` L ${last[0].toFixed(1)} ${last[1].toFixed(1)}`
  return d
}

export function buildBezierPath(x0: number, y0: number, x1: number, y1: number): string {
  const dx = Math.max(46, Math.abs(x1 - x0) * 0.48)
  return `M ${x0.toFixed(1)} ${y0.toFixed(1)} C ${(x0 + dx).toFixed(1)} ${y0.toFixed(1)}, ${(x1 - dx).toFixed(1)} ${y1.toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`
}

export function polylineMidpoint(pts: readonly (readonly [number, number])[]): readonly [number, number] {
  if (pts.length === 0) return [0, 0]
  if (pts.length === 1) return pts[0]!
  let total = 0
  const lens: number[] = []
  for (let i = 0; i < pts.length - 1; i += 1) {
    const l = Math.hypot(pts[i + 1]![0] - pts[i]![0], pts[i + 1]![1] - pts[i]![1])
    lens.push(l)
    total += l
  }
  let target = total * 0.5
  for (let i = 0; i < lens.length; i += 1) {
    const l = lens[i]!
    if (target <= l || i === lens.length - 1) {
      const f = l > 1e-4 ? target / l : 0.5
      return [
        pts[i]![0] + (pts[i + 1]![0] - pts[i]![0]) * f,
        pts[i]![1] + (pts[i + 1]![1] - pts[i]![1]) * f,
      ]
    }
    target -= l
  }
  return pts[pts.length - 1]!
}

// ============================================================================
// Multi-Link Verlet Gravity Rope Solver with Movable Zip-Tie Cinch Collar
// ============================================================================

export interface VerletRope {
  readonly id: string
  readonly n: number
  readonly xs: Float32Array
  readonly ys: Float32Array
  readonly prevXs: Float32Array
  readonly prevYs: Float32Array
  segLen: number
}

export function createVerletRope(id: string, x0: number, y0: number, x1: number, y1: number, segments = 12): VerletRope {
  const n = segments + 1
  const xs = new Float32Array(n)
  const ys = new Float32Array(n)
  const prevXs = new Float32Array(n)
  const prevYs = new Float32Array(n)
  const dist = Math.hypot(x1 - x0, y1 - y0)
  const slack = Math.max(18, dist * 0.14)
  for (let i = 0; i < n; i += 1) {
    const t = i / segments
    const sag = Math.sin(t * Math.PI) * slack
    const x = x0 + (x1 - x0) * t
    const y = y0 + (y1 - y0) * t + sag
    xs[i] = x
    ys[i] = y
    prevXs[i] = x
    prevYs[i] = y
  }
  return { id, n, xs, ys, prevXs, prevYs, segLen: Math.max(6, (dist * 1.14) / segments) }
}

export function stepVerletRope(
  rope: VerletRope,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  dt: number,
  tie: { readonly x: number; readonly y: number; readonly active: boolean } | null,
): void {
  const n = rope.n
  const dist = Math.hypot(x1 - x0, y1 - y0)
  rope.segLen = Math.max(6, (dist * 1.15) / (n - 1))
  const grav = 680 * dt * dt
  const damping = 0.96

  for (let i = 1; i < n - 1; i += 1) {
    const x = rope.xs[i]!
    const y = rope.ys[i]!
    const vx = (x - rope.prevXs[i]!) * damping
    const vy = (y - rope.prevYs[i]!) * damping
    rope.prevXs[i] = x
    rope.prevYs[i] = y
    rope.xs[i] = x + vx
    rope.ys[i] = y + vy + grav
  }

  const midIdx = Math.floor(n / 2)
  for (let iter = 0; iter < 8; iter += 1) {
    rope.xs[0] = x0
    rope.ys[0] = y0
    rope.xs[n - 1] = x1
    rope.ys[n - 1] = y1

    if (tie && tie.active) {
      rope.xs[midIdx] = tie.x
      rope.ys[midIdx] = tie.y
    }

    for (let i = 0; i < n - 1; i += 1) {
      const dx = rope.xs[i + 1]! - rope.xs[i]!
      const dy = rope.ys[i + 1]! - rope.ys[i]!
      const d = Math.hypot(dx, dy)
      if (d < 1e-4) continue
      const diff = (d - rope.segLen) / d
      const pinA = i === 0 || (tie !== null && tie.active && i === midIdx)
      const pinB = i + 1 === n - 1 || (tie !== null && tie.active && i + 1 === midIdx)
      if (!pinA && !pinB) {
        rope.xs[i] = rope.xs[i]! + dx * 0.5 * diff
        rope.ys[i] = rope.ys[i]! + dy * 0.5 * diff
        rope.xs[i + 1] = rope.xs[i + 1]! - dx * 0.5 * diff
        rope.ys[i + 1] = rope.ys[i + 1]! - dy * 0.5 * diff
      } else if (!pinA) {
        rope.xs[i] = rope.xs[i]! + dx * diff
        rope.ys[i] = rope.ys[i]! + dy * diff
      } else if (!pinB) {
        rope.xs[i + 1] = rope.xs[i + 1]! - dx * diff
        rope.ys[i + 1] = rope.ys[i + 1]! - dy * diff
      }
    }
  }
}

export function ropeToSmoothSvgPath(rope: VerletRope): string {
  let d = `M ${rope.xs[0]!.toFixed(1)} ${rope.ys[0]!.toFixed(1)}`
  for (let i = 1; i < rope.n - 1; i += 1) {
    const mx = (rope.xs[i]! + rope.xs[i + 1]!) * 0.5
    const my = (rope.ys[i]! + rope.ys[i + 1]!) * 0.5
    d += ` Q ${rope.xs[i]!.toFixed(1)} ${rope.ys[i]!.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`
  }
  d += ` L ${rope.xs[rope.n - 1]!.toFixed(1)} ${rope.ys[rope.n - 1]!.toFixed(1)}`
  return d
}
