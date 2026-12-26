// Manim rate functions (`smooth`), cubic Bézier helpers, Cytoscape `round-taxi` corner rounding,
// and official 3Blue1Brown Blackboard + Museum Paper color tokens.

export type ManimPaletteMode = 'blackboard' | 'paper'

export interface ManimTokens {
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
  readonly groupFill: string
  readonly edgeMuted: string
  readonly knockoutFill: string
  readonly knockoutStroke: string
}

export const MANIM_PALETTES: Record<ManimPaletteMode, ManimTokens> = {
  blackboard: {
    bg: '#0A0D12',
    bgDepth: '#101622',
    grid: 'rgba(88, 196, 221, 0.055)',
    gridMajor: 'rgba(88, 196, 221, 0.11)',
    dotMinor: 'rgba(154, 178, 208, 0.22)',
    dotMajor: 'rgba(88, 196, 221, 0.42)',
    ink: '#ECEFF4',
    inkMuted: '#8B97AD',
    blue: '#58C4DD',
    teal: '#29ABCA',
    gold: '#F0AC5F',
    yellow: '#F8C854',
    green: '#83C167',
    red: '#FC6255',
    purple: '#9A72AC',
    nodeFill: '#0E131B',
    groupFill: 'rgba(88, 196, 221, 0.035)',
    edgeMuted: 'rgba(236, 239, 244, 0.24)',
    knockoutFill: '#0A0D12',
    knockoutStroke: 'rgba(236, 239, 244, 0.14)',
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
    groupFill: 'rgba(30, 126, 156, 0.045)',
    edgeMuted: 'rgba(24, 28, 36, 0.24)',
    knockoutFill: '#FAF8F3',
    knockoutStroke: 'rgba(24, 28, 36, 0.16)',
  },
}

const SIG_LO = 1 / (1 + Math.exp(5))
const SIG_HI = 1 / (1 + Math.exp(-5))

/** Official Manim `rate_functions.smooth(t)` normalized logistic sigmoid on [0, 1]. */
export function manimSmooth(t: number): number {
  if (t <= 0) return 0
  if (t >= 1) return 1
  const s = 1 / (1 + Math.exp(-10 * (t - 0.5)))
  return (s - SIG_LO) / (SIG_HI - SIG_LO)
}

/** Staggered sub-progress in [0, 1] eased with Manim `smooth(t)`. */
export function staggeredSmooth(globalT: number, delay: number, duration: number): number {
  const local = (globalT - delay) / Math.max(0.001, duration)
  return manimSmooth(Math.max(0, Math.min(1, local)))
}

/** Cytoscape-inspired smooth `min-zoomed-font-size` opacity fade. */
export function labelZoomOpacity(zoom: number, minZoom = 0.48, fullZoom = 0.78): number {
  if (zoom >= fullZoom) return 1
  if (zoom <= minZoom) return 0
  return manimSmooth((zoom - minZoom) / (fullZoom - minZoom))
}

/** Convert an orthogonal polyline `[[x,y], ...]` into a Cytoscape `round-taxi` rounded SVG path. */
export function toRoundTaxiPath(pts: readonly (readonly [number, number])[], maxRadius = 11): string {
  if (pts.length === 0) return ''
  if (pts.length === 1) return `M ${pts[0]![0]} ${pts[0]![1]}`
  if (pts.length === 2) return `M ${pts[0]![0]} ${pts[0]![1]} L ${pts[1]![0]} ${pts[1]![1]}`

  let d = `M ${pts[0]![0]} ${pts[0]![1]}`
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1]!
    const curr = pts[i]!
    const next = pts[i + 1]!
    const d1x = curr[0] - prev[0]
    const d1y = curr[1] - prev[1]
    const d2x = next[0] - curr[0]
    const d2y = next[1] - curr[1]
    const len1 = Math.hypot(d1x, d1y)
    const len2 = Math.hypot(d2x, d2y)
    if (len1 < 1e-3 || len2 < 1e-3) {
      d += ` L ${curr[0]} ${curr[1]}`
      continue
    }
    const r = Math.min(maxRadius, len1 * 0.42, len2 * 0.42)
    const bx = curr[0] - (d1x / len1) * r
    const by = curr[1] - (d1y / len1) * r
    const ax = curr[0] + (d2x / len2) * r
    const ay = curr[1] + (d2y / len2) * r
    d += ` L ${bx.toFixed(2)} ${by.toFixed(2)} Q ${curr[0].toFixed(2)} ${curr[1].toFixed(2)} ${ax.toFixed(2)} ${ay.toFixed(2)}`
  }
  const last = pts[pts.length - 1]!
  d += ` L ${last[0].toFixed(2)} ${last[1].toFixed(2)}`
  return d
}

/** Evaluate point along cubic Bézier curve at t in [0, 1]. */
export function cubicPoint(
  t: number,
  x0: number,
  y0: number,
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
  x1: number,
  y1: number,
): [number, number] {
  const mt = 1 - t
  const mt2 = mt * mt
  const t2 = t * t
  return [
    mt2 * mt * x0 + 3 * mt2 * t * c1x + 3 * mt * t2 * c2x + t2 * t * x1,
    mt2 * mt * y0 + 3 * mt2 * t * c1y + 3 * mt * t2 * c2y + t2 * t * y1,
  ]
}

/** Evaluate point along quadratic Bézier curve at t in [0, 1]. */
export function quadPoint(
  t: number,
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
): [number, number] {
  const mt = 1 - t
  return [
    mt * mt * x0 + 2 * mt * t * cx + t * t * x1,
    mt * mt * y0 + 2 * mt * t * cy + t * t * y1,
  ]
}
