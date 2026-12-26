// Official 3Blue1Brown tokens, Manim smooth rate functions, round-taxi path builder,
// and smooth 0° -> 38° 3D perspective projection for the "Wait… how did you make that?" X-ray reveal.

import type { AccentKey } from '../data/pipeline.ts'

export type PaletteMode = 'blackboard' | 'paper'

export interface ExplainerTokens {
  readonly bg: string
  readonly bgDepth: string
  readonly dotMinor: string
  readonly dotMajor: string
  readonly ink: string
  readonly inkMuted: string
  readonly blue: string
  readonly teal: string
  readonly gold: string
  readonly yellow: string
  readonly green: string
  readonly coral: string
  readonly purple: string
  readonly nodeFill: string
  readonly knockoutFill: string
  readonly knockoutStroke: string
}

export const EXPLAINER_PALETTES: Record<PaletteMode, ExplainerTokens> = {
  blackboard: {
    bg: '#0A0D12',
    bgDepth: '#101622',
    dotMinor: 'rgba(154, 178, 208, 0.22)',
    dotMajor: 'rgba(88, 196, 221, 0.42)',
    ink: '#ECEFF4',
    inkMuted: '#8B97AD',
    blue: '#58C4DD',
    teal: '#29ABCA',
    gold: '#F0AC5F',
    yellow: '#F8C854',
    green: '#83C167',
    coral: '#FC6255',
    purple: '#9A72AC',
    nodeFill: '#0E131B',
    knockoutFill: '#0A0D12',
    knockoutStroke: 'rgba(236, 239, 244, 0.15)',
  },
  paper: {
    bg: '#FAF8F3',
    bgDepth: '#F2EDE2',
    dotMinor: 'rgba(24, 28, 36, 0.18)',
    dotMajor: 'rgba(30, 126, 156, 0.34)',
    ink: '#181C24',
    inkMuted: '#5D6575',
    blue: '#1E7E9C',
    teal: '#17758C',
    gold: '#B86E18',
    yellow: '#A8760A',
    green: '#3C7F34',
    coral: '#C83B32',
    purple: '#6B4888',
    nodeFill: '#FFFFFF',
    knockoutFill: '#FAF8F3',
    knockoutStroke: 'rgba(24, 28, 36, 0.16)',
  },
}

export function resolveAccent(tokens: ExplainerTokens, key: AccentKey): string {
  if (key === 'blue') return tokens.blue
  if (key === 'teal') return tokens.teal
  if (key === 'purple') return tokens.purple
  if (key === 'gold') return tokens.gold
  if (key === 'coral') return tokens.coral
  return tokens.green
}

const SIG_LO = 1 / (1 + Math.exp(5))
const SIG_HI = 1 / (1 + Math.exp(-5))

export function clamp01(t: number): number {
  return t <= 0 ? 0 : t >= 1 ? 1 : t
}

export function manimSmooth(t: number): number {
  if (t <= 0) return 0
  if (t >= 1) return 1
  const s = 1 / (1 + Math.exp(-10 * (t - 0.5)))
  return (s - SIG_LO) / (SIG_HI - SIG_LO)
}

export function staggeredSmooth(globalT: number, delay: number, duration: number): number {
  return manimSmooth(clamp01((globalT - delay) / Math.max(0.001, duration)))
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

export function toRoundTaxiPath(pts: readonly (readonly [number, number])[], maxRadius = 15): string {
  if (pts.length === 0) return ''
  if (pts.length === 1) return `M ${pts[0]![0]} ${pts[0]![1]}`
  if (pts.length === 2) return `M ${pts[0]![0]} ${pts[0]![1]} L ${pts[1]![0]} ${pts[1]![1]}`

  let d = `M ${pts[0]![0].toFixed(1)} ${pts[0]![1].toFixed(1)}`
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
      d += ` L ${curr[0].toFixed(1)} ${curr[1].toFixed(1)}`
      continue
    }
    const r = Math.min(maxRadius, l1 * 0.42, l2 * 0.42)
    const bx = curr[0] - (d1x / l1) * r
    const by = curr[1] - (d1y / l1) * r
    const ax = curr[0] + (d2x / l2) * r
    const ay = curr[1] + (d2y / l2) * r
    d += ` L ${bx.toFixed(1)} ${by.toFixed(1)} Q ${curr[0].toFixed(1)} ${curr[1].toFixed(1)} ${ax.toFixed(1)} ${ay.toFixed(1)}`
  }
  const last = pts[pts.length - 1]!
  return `${d} L ${last[0].toFixed(1)} ${last[1].toFixed(1)}`
}

/** Smooth 2D -> 3D cinematic pull-back & perspective tilt projection for the X-ray WASM reveal. */
export function projectReveal3D(
  x: number,
  y: number,
  z: number,
  tilt01: number,
  originX = 640,
  originY = 330,
): { readonly sx: number; readonly sy: number; readonly scale: number } {
  const t = clamp01(tilt01)
  const dx = (x - originX) * lerp(1, 0.84, t)
  const dy = (y - originY) * lerp(1, 0.84, t)

  const yaw = -0.18 * t
  const pitch = 0.68 * t // ~39° cinematic tilt
  const cy = Math.cos(yaw)
  const sy = Math.sin(yaw)
  const rx = dx * cy - dy * sy
  const ry = dx * sy + dy * cy

  const cp = Math.cos(pitch)
  const sp = Math.sin(pitch)
  const py = ry * cp - z * sp
  const pz = ry * sp + z * cp

  const camDist = 1750
  const persp = lerp(1, camDist / Math.max(480, camDist - pz), t)
  return {
    sx: originX + rx * persp,
    sy: originY - 52 * t + py * persp,
    scale: persp,
  }
}
