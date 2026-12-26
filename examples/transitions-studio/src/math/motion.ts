// First-class Motion Choreography Math for Vein // Transitions Studio:
//  - Official 3Blue1Brown Blackboard (#0A0D12) & Paper (#FAF8F3) tokens
//  - Manim rate functions (smooth, rushInto, rushFrom, thereAndBack, doubleSmooth, staggeredSmooth)
//  - van Wijk & Nuij (2003) hyperbolic smooth zooming & panning CameraFlight
//  - Uniform arc-length polyline resampling (N=36) & continuous wire/ribbon morphing
//  - True 3D isometric perspective extrusion for 2D <-> 52° 3D layered slab tilt

export type PaletteMode = 'blackboard' | 'paper'
export type BackgroundVariant = 'dots' | 'plane' | 'clean'

export interface StudioTokens {
  readonly bg: string
  readonly bgDepth: string
  readonly grid: string
  readonly gridMajor: string
  readonly dotMinor: string
  readonly dotMajor: string
  readonly ink: string
  readonly inkMuted: string
  readonly blue: string
  readonly teal: string
  readonly gold: string
  readonly yellow: string
  readonly green: string
  readonly red: string
  readonly purple: string
  readonly nodeFill: string
  readonly slabFill: string
  readonly slabStroke: string
  readonly knockoutFill: string
  readonly knockoutStroke: string
}

export const STUDIO_PALETTES: Record<PaletteMode, StudioTokens> = {
  blackboard: {
    bg: '#090C12',
    bgDepth: '#131A29',
    grid: 'rgba(88, 196, 221, 0.055)',
    gridMajor: 'rgba(88, 196, 221, 0.11)',
    dotMinor: 'rgba(182, 206, 238, 0.28)',
    dotMajor: 'rgba(88, 196, 221, 0.48)',
    ink: '#ECEFF4',
    inkMuted: '#8B97AD',
    blue: '#58C4DD',
    teal: '#29ABCA',
    gold: '#F0AC5F',
    yellow: '#F8C854',
    green: '#83C167',
    red: '#FC6255',
    purple: '#9A72AC',
    nodeFill: '#111623',
    slabFill: 'rgba(88, 196, 221, 0.045)',
    slabStroke: 'rgba(88, 196, 221, 0.26)',
    knockoutFill: '#090C12',
    knockoutStroke: 'rgba(236, 239, 244, 0.18)',
  },
  paper: {
    bg: '#FAF8F3',
    bgDepth: '#F2EDE2',
    grid: 'rgba(24, 28, 36, 0.05)',
    gridMajor: 'rgba(24, 28, 36, 0.10)',
    dotMinor: 'rgba(24, 28, 36, 0.18)',
    dotMajor: 'rgba(30, 126, 156, 0.34)',
    ink: '#181C24',
    inkMuted: '#5D6575',
    blue: '#1E7E9C',
    teal: '#17758C',
    gold: '#B86E18',
    yellow: '#A8760A',
    green: '#3C7F34',
    red: '#C83B32',
    purple: '#6B4888',
    nodeFill: '#FFFFFF',
    slabFill: 'rgba(30, 126, 156, 0.055)',
    slabStroke: 'rgba(30, 126, 156, 0.28)',
    knockoutFill: '#FAF8F3',
    knockoutStroke: 'rgba(24, 28, 36, 0.16)',
  },
}

export type AccentKey = 'blue' | 'teal' | 'gold' | 'green' | 'purple' | 'coral'

export function accentColor(tokens: StudioTokens, key: AccentKey): string {
  if (key === 'blue') return tokens.blue
  if (key === 'teal') return tokens.teal
  if (key === 'gold') return tokens.gold
  if (key === 'green') return tokens.green
  if (key === 'purple') return tokens.purple
  return tokens.red
}

// ============================================================================
// 1. Manim Rate Functions
// ============================================================================

const SIG_LO = 1 / (1 + Math.exp(5))
const SIG_HI = 1 / (1 + Math.exp(-5))

export function clamp01(t: number): number {
  return t <= 0 ? 0 : t >= 1 ? 1 : t
}

/** Official Manim normalized logistic sigmoid `smooth(t)` on [0, 1]. */
export function manimSmooth(t: number): number {
  if (t <= 0) return 0
  if (t >= 1) return 1
  const s = 1 / (1 + Math.exp(-10 * (t - 0.5)))
  return (s - SIG_LO) / (SIG_HI - SIG_LO)
}

export function rushInto(t: number): number {
  return 2 * manimSmooth(clamp01(t) * 0.5)
}

export function rushFrom(t: number): number {
  return 2 * manimSmooth(0.5 + clamp01(t) * 0.5) - 1
}

export function thereAndBack(t: number): number {
  const c = clamp01(t)
  return c < 0.5 ? manimSmooth(c * 2) : manimSmooth((1 - c) * 2)
}

export function doubleSmooth(t: number): number {
  const c = clamp01(t)
  return c < 0.5 ? 0.5 * manimSmooth(c * 2) : 0.5 + 0.5 * manimSmooth((c - 0.5) * 2)
}

export function staggeredSmooth(t: number, delay: number, duration: number): number {
  return manimSmooth(clamp01((t - delay) / Math.max(0.001, duration)))
}

/** Normalized analytical derivative of Manim smooth(t) for velocity phase plots (peaks at 1.0 at t=0.5). */
export function manimSmoothVelocity(t: number): number {
  const c = clamp01(t)
  const s = 1 / (1 + Math.exp(-10 * (c - 0.5)))
  return 4 * s * (1 - s)
}

/** Analytical critically-damped Spring1D step response on [0, 1] (zero overshoot). */
export function springResponse(t: number, omega = 8.4): number {
  const c = clamp01(t)
  if (c <= 0) return 0
  if (c >= 1) return 1
  const e = Math.exp(-omega * c)
  const raw = 1 - (1 + omega * c) * e
  const norm = 1 - (1 + omega) * Math.exp(-omega)
  return clamp01(raw / Math.max(1e-5, norm))
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

// ============================================================================
// 2. van Wijk & Nuij (2003) Smooth & Efficient Zooming and Panning
// ============================================================================

export interface CameraView {
  readonly cx: number
  readonly cy: number
  /** Visible world width (smaller w = deeper zoom). */
  readonly w: number
}

export interface CameraFlight {
  readonly from: CameraView
  readonly to: CameraView
  readonly u1: number
  readonly rho: number
  readonly r0: number
  readonly r1: number
  readonly S: number
  readonly pureZoom: boolean
}

export function planCameraFlight(from: CameraView, to: CameraView, rho = 1.42): CameraFlight {
  const w0 = Math.max(1e-3, from.w)
  const w1 = Math.max(1e-3, to.w)
  const u1 = Math.hypot(to.cx - from.cx, to.cy - from.cy)
  if (u1 < 1e-3) {
    const S = Math.abs(Math.log(w1 / w0)) / rho
    return { from: { ...from, w: w0 }, to: { ...to, w: w1 }, u1: 0, rho, r0: 0, r1: 0, S, pureZoom: true }
  }
  const rho2 = rho * rho
  const b0 = (w1 * w1 - w0 * w0 + rho2 * rho2 * u1 * u1) / (2 * w0 * rho2 * u1)
  const b1 = (w1 * w1 - w0 * w0 - rho2 * rho2 * u1 * u1) / (2 * w1 * rho2 * u1)
  const r0 = Math.log(-b0 + Math.sqrt(b0 * b0 + 1))
  const r1 = Math.log(-b1 + Math.sqrt(b1 * b1 + 1))
  const S = Math.max(1e-5, (r1 - r0) / rho)
  return { from: { ...from, w: w0 }, to: { ...to, w: w1 }, u1, rho, r0, r1, S, pureZoom: false }
}

export function evalCameraFlight(flight: CameraFlight, rawT: number): CameraView {
  const t = clamp01(rawT)
  if (t <= 0) return flight.from
  if (t >= 1) return flight.to
  const s = t * flight.S
  if (flight.pureZoom) {
    const sign = flight.to.w >= flight.from.w ? 1 : -1
    const w = flight.from.w * Math.exp(sign * flight.rho * s)
    return { cx: flight.from.cx, cy: flight.from.cy, w }
  }
  const coshR0 = Math.cosh(flight.r0)
  const sinhR0 = Math.sinh(flight.r0)
  const u = (flight.from.w / (flight.rho * flight.rho)) * (coshR0 * Math.tanh(flight.rho * s + flight.r0) - sinhR0)
  const frac = flight.u1 > 1e-6 ? clamp01(u / flight.u1) : 0
  const w = (flight.from.w * coshR0) / Math.cosh(flight.rho * s + flight.r0)
  return {
    cx: lerp(flight.from.cx, flight.to.cx, frac),
    cy: lerp(flight.from.cy, flight.to.cy, frac),
    w: Math.max(1e-3, w),
  }
}

// ============================================================================
// 3. Uniform Arc-Length Polyline Resampling & Continuous Wire Melt
// ============================================================================

export type Pt2 = readonly [number, number]

export function resamplePolyline(pts: readonly Pt2[], count = 36): Pt2[] {
  if (pts.length === 0) return []
  if (pts.length === 1) return Array.from({ length: count }, () => pts[0]!)
  const cum: number[] = [0]
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!
    const b = pts[i]!
    cum.push((cum[i - 1] ?? 0) + Math.hypot(b[0] - a[0], b[1] - a[1]))
  }
  const total = cum[cum.length - 1] ?? 0
  if (total < 1e-4) return Array.from({ length: count }, () => pts[0]!)

  const out: Pt2[] = []
  let seg = 0
  for (let k = 0; k < count; k++) {
    const d = (k / Math.max(1, count - 1)) * total
    while (seg < cum.length - 2 && (cum[seg + 1] ?? 0) < d) seg++
    const d0 = cum[seg] ?? 0
    const d1 = cum[seg + 1] ?? d0 + 1
    const f = d1 > d0 ? (d - d0) / (d1 - d0) : 0
    const a = pts[seg]!
    const b = pts[seg + 1] ?? a
    out.push([lerp(a[0], b[0], f), lerp(a[1], b[1], f)])
  }
  return out
}

export function morphPolylines(a: readonly Pt2[], b: readonly Pt2[], t: number): Pt2[] {
  const n = Math.min(a.length, b.length)
  const out: Pt2[] = []
  for (let i = 0; i < n; i++) {
    const pa = a[i]!
    const pb = b[i]!
    out.push([lerp(pa[0], pb[0], t), lerp(pa[1], pb[1], t)])
  }
  return out
}

/** Smooth C¹ Catmull-Rom SVG path through uniformly resampled points. */
export function polylineToSmoothPath(pts: readonly Pt2[]): string {
  if (pts.length === 0) return ''
  if (pts.length === 1) return `M ${pts[0]![0].toFixed(1)} ${pts[0]![1].toFixed(1)}`
  if (pts.length === 2) {
    return `M ${pts[0]![0].toFixed(1)} ${pts[0]![1].toFixed(1)} L ${pts[1]![0].toFixed(1)} ${pts[1]![1].toFixed(1)}`
  }
  let d = `M ${pts[0]![0].toFixed(1)} ${pts[0]![1].toFixed(1)}`
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]!
    const p1 = pts[i]!
    const p2 = pts[i + 1]!
    const p3 = pts[Math.min(pts.length - 1, i + 2)]!
    const c1x = p1[0] + (p2[0] - p0[0]) / 6
    const c1y = p1[1] + (p2[1] - p0[1]) / 6
    const c2x = p2[0] - (p3[0] - p1[0]) / 6
    const c2y = p2[1] - (p3[1] - p1[1]) / 6
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`
  }
  return d
}

/** Build a variable-width calligraphic ribbon SVG path along `pts` using per-vertex half-widths. */
export function buildRibbonPath(pts: readonly Pt2[], widths: readonly number[]): string {
  const n = pts.length
  if (n < 2) return ''
  const left: Pt2[] = []
  const right: Pt2[] = []
  for (let i = 0; i < n; i++) {
    const p = pts[i]!
    const prev = pts[Math.max(0, i - 1)]!
    const next = pts[Math.min(n - 1, i + 1)]!
    let tx = next[0] - prev[0]
    let ty = next[1] - prev[1]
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
    const hw = Math.max(0.55, (widths[i] ?? 2.2) * 0.5)
    left.push([p[0] + nx * hw, p[1] + ny * hw])
    right.push([p[0] - nx * hw, p[1] - ny * hw])
  }
  let d = `M ${left[0]![0].toFixed(1)} ${left[0]![1].toFixed(1)}`
  for (let i = 1; i < n; i++) d += ` L ${left[i]![0].toFixed(1)} ${left[i]![1].toFixed(1)}`
  for (let i = n - 1; i >= 0; i--) d += ` L ${right[i]![0].toFixed(1)} ${right[i]![1].toFixed(1)}`
  return `${d} Z`
}

/** Sample a rounded orthogonal `round-taxi` polyline into explicit vertices for uniform resampling. */
export function sampleRoundTaxiPolyline(pts: readonly Pt2[], maxRadius = 14): Pt2[] {
  if (pts.length <= 2) return [...pts]
  const out: Pt2[] = [pts[0]!]
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1]!
    const curr = pts[i]!
    const next = pts[i + 1]!
    const d1x = curr[0] - prev[0]
    const d1y = curr[1] - prev[1]
    const d2x = next[0] - curr[0]
    const d2y = next[1] - curr[1]
    const l1 = Math.hypot(d1x, d1y)
    const l2 = Math.hypot(d2x, d2y)
    if (l1 < 1e-3 || l2 < 1e-3) {
      out.push(curr)
      continue
    }
    const r = Math.min(maxRadius, l1 * 0.42, l2 * 0.42)
    const bx = curr[0] - (d1x / l1) * r
    const by = curr[1] - (d1y / l1) * r
    const ax = curr[0] + (d2x / l2) * r
    const ay = curr[1] + (d2y / l2) * r
    const steps = 4
    for (let s = 0; s <= steps; s++) {
      const t = s / steps
      const mt = 1 - t
      out.push([
        mt * mt * bx + 2 * mt * t * curr[0] + t * t * ax,
        mt * mt * by + 2 * mt * t * curr[1] + t * t * ay,
      ])
    }
  }
  out.push(pts[pts.length - 1]!)
  return out
}

// ============================================================================
// 4. Smooth 2D (0°) <-> 3D Isometric Perspective Extrusion (52°)
// ============================================================================

/**
 * Project a 3D world point `(x, y, z)` centered at `(640, 370)` smoothly from
 * flat 2D (`tilt = 0`) to a 52° isometric floating slab perspective (`tilt = 1`).
 */
export function projectTilt3D(
  x: number,
  y: number,
  z: number,
  tilt01: number,
  originX = 640,
  originY = 368,
): { readonly sx: number; readonly sy: number; readonly scale: number } {
  const t = clamp01(tilt01)
  const dx = x - originX
  const dy = y - originY

  // Yaw gently to -26° around Z, then pitch back 52° around X!
  const yaw = -0.45 * t
  const pitch = 0.91 * t // ~52.1 degrees
  const cy = Math.cos(yaw)
  const sy = Math.sin(yaw)
  const rx = dx * cy - dy * sy
  const ry = dx * sy + dy * cy

  const cp = Math.cos(pitch)
  const sp = Math.sin(pitch)
  const py = ry * cp - z * sp
  const pz = ry * sp + z * cp

  // Subtle perspective depth foreshortening (camera at z = +1650).
  const camDist = 1650
  const persp = lerp(1, camDist / Math.max(420, camDist - pz), t)
  return {
    sx: originX + rx * persp,
    sy: originY + py * persp - z * 0.08 * t,
    scale: persp,
  }
}
