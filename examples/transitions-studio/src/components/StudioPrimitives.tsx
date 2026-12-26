// Reusable Leica-meets-3Blue1Brown smoked-glass & Manim vector SVG primitives for Vein // Transitions Studio:
// MathSymbol, KnockoutPill, PassingFlash, IndicateRing, SmokedGlassCircleNode, SmokedGlassCardNode,
// MetallicPinSocket, LuminousMorphWire, and EasingPhasePlot.

import { manimSmooth, manimSmoothVelocity, springResponse, type StudioTokens } from '../math/motion.ts'

interface MathSymbolProps {
  readonly x: number
  readonly y: number
  readonly base: string
  readonly sub?: string
  readonly sup?: string
  readonly size?: number
  readonly fill: string
  readonly italic?: boolean
  readonly anchor?: 'start' | 'middle' | 'end'
  readonly opacity?: number
}

export function MathSymbol({
  x,
  y,
  base,
  sub,
  sup,
  size = 20,
  fill,
  italic = true,
  anchor = 'middle',
  opacity = 1,
}: MathSymbolProps) {
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      dominantBaseline="central"
      fill={fill}
      opacity={opacity}
      fontFamily='"STIX Two Text", "CMU Serif", Georgia, serif'
      fontStyle={italic ? 'italic' : 'normal'}
      fontWeight={500}
      fontSize={size}
      style={{ userSelect: 'none', pointerEvents: 'none' }}
    >
      {base}
      {sub !== undefined && (
        <tspan baselineShift="sub" fontSize="0.65em" fontStyle="normal" dx="0.5">
          {sub}
        </tspan>
      )}
      {sup !== undefined && (
        <tspan baselineShift="super" fontSize="0.62em" fontStyle="normal" dx="0.5">
          {sup}
        </tspan>
      )}
    </text>
  )
}

interface KnockoutPillProps {
  readonly x: number
  readonly y: number
  readonly text: string
  readonly color: string
  readonly tokens: StudioTokens
  readonly opacity?: number
  readonly minWidth?: number
  readonly borderless?: boolean
}

export function KnockoutPill({
  x,
  y,
  text,
  color,
  tokens,
  opacity = 1,
  minWidth = 38,
  borderless = false,
}: KnockoutPillProps) {
  if (opacity <= 0.01) return null
  const w = Math.max(minWidth, text.length * 6.6 + 16)
  const h = 20
  return (
    <g opacity={opacity} style={{ pointerEvents: 'none' }}>
      <rect
        x={x - w * 0.5}
        y={y - h * 0.5}
        width={w}
        height={h}
        rx={10}
        fill={tokens.knockoutFill}
        fillOpacity={0.94}
        stroke={borderless ? 'none' : color}
        strokeOpacity={borderless ? 0 : 0.34}
        strokeWidth={0.9}
      />
      <text
        x={x}
        y={y + 0.5}
        textAnchor="middle"
        dominantBaseline="central"
        fill={color}
        fontFamily='"IBM Plex Mono", ui-monospace, monospace'
        fontWeight={500}
        fontSize={10.5}
        style={{ userSelect: 'none' }}
      >
        {text}
      </text>
    </g>
  )
}

interface PassingFlashProps {
  readonly d: string
  readonly progress: number
  readonly color: string
  readonly width?: number
  readonly lengthFraction?: number
  readonly reverse?: boolean
}

export function PassingFlash({
  d,
  progress,
  color,
  width = 3.8,
  lengthFraction = 0.22,
  reverse = false,
}: PassingFlashProps) {
  if (progress <= 0.005 || progress >= 0.995) return null
  const fade = Math.sin(progress * Math.PI)
  const p = reverse ? 1 - progress : progress
  const dashOffset = lengthFraction - p * (1 + lengthFraction)
  return (
    <g style={{ pointerEvents: 'none' }}>
      <path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={width * 1.45}
        strokeLinecap="round"
        pathLength={1}
        strokeDasharray={`${lengthFraction} 2`}
        strokeDashoffset={dashOffset}
        opacity={Math.min(0.95, fade * 1.05)}
        filter="url(#studio-glow)"
      />
      <path
        d={d}
        fill="none"
        stroke="#FFFFFF"
        strokeWidth={Math.max(1.2, width * 0.45)}
        strokeLinecap="round"
        pathLength={1}
        strokeDasharray={`${lengthFraction * 0.58} 2`}
        strokeDashoffset={dashOffset}
        opacity={Math.min(0.92, fade * 0.96)}
      />
    </g>
  )
}

interface IndicateRingProps {
  readonly cx: number
  readonly cy: number
  readonly baseR: number
  readonly progress: number
  readonly color: string
}

export function IndicateRing({ cx, cy, baseR, progress, color }: IndicateRingProps) {
  if (progress <= 0 || progress >= 1) return null
  const r = baseR + progress * 24
  return (
    <circle
      cx={cx}
      cy={cy}
      r={r}
      fill="none"
      stroke={color}
      strokeWidth={2.2 * (1 - progress * 0.5)}
      opacity={(1 - progress) * 0.85}
      filter="url(#studio-glow)"
      style={{ pointerEvents: 'none' }}
    />
  )
}

export function MetallicPinSocket({
  cx,
  cy,
  color,
  isPaper,
}: {
  readonly cx: number
  readonly cy: number
  readonly color: string
  readonly isPaper: boolean
}) {
  return (
    <g transform={`translate(${cx.toFixed(1)}, ${cy.toFixed(1)})`}>
      <circle r={5.8} fill={isPaper ? '#ECE8DF' : '#080B12'} stroke="url(#studio-metal-ring)" strokeWidth={1.35} />
      <circle r={2.9} fill={color} />
      <circle cx={-0.95} cy={-0.95} r={0.95} fill="#FFFFFF" opacity={0.8} />
    </g>
  )
}

interface SmokedGlassCircleNodeProps {
  readonly x: number
  readonly y: number
  readonly r: number
  readonly color: string
  readonly isPaper: boolean
  readonly sym: string
  readonly sub?: string
  readonly fontSize?: number
}

export function SmokedGlassCircleNode({
  x,
  y,
  r,
  color,
  isPaper,
  sym,
  sub,
  fontSize = 18,
}: SmokedGlassCircleNodeProps) {
  return (
    <g transform={`translate(${x.toFixed(1)}, ${y.toFixed(1)})`} filter="url(#studio-node-shadow)">
      {!isPaper && <circle cx={0} cy={3} r={r + 5} fill={color} opacity={0.14} filter="url(#studio-soft-bloom)" />}
      <circle
        cx={0}
        cy={0}
        r={r}
        fill={isPaper ? '#FFFFFF' : 'url(#studio-glass-circle)'}
        stroke={isPaper ? color : 'url(#studio-bevel-rim)'}
        strokeWidth={isPaper ? 1.85 : 2.0}
      />
      <circle
        cx={0}
        cy={0}
        r={r - 3.2}
        fill={isPaper ? color : 'url(#studio-glass-sheen)'}
        fillOpacity={isPaper ? 0.08 : 1}
        stroke={color}
        strokeWidth={1.35}
        strokeOpacity={isPaper ? 0.72 : 0.88}
      />
      {/* Top optical specular glass reflection arc */}
      <path
        d={`M ${(-r * 0.6).toFixed(1)} ${(-r * 0.5).toFixed(1)} A ${(r * 0.78).toFixed(1)} ${(r * 0.78).toFixed(1)} 0 0 1 ${(r * 0.6).toFixed(1)} ${(-r * 0.5).toFixed(1)}`}
        fill="none"
        stroke="#FFFFFF"
        strokeWidth={1.35}
        strokeLinecap="round"
        opacity={isPaper ? 0.8 : 0.42}
      />
      <MathSymbol x={0} y={0.5} base={sym} sub={sub} size={fontSize} fill={isPaper ? '#181C24' : '#ECEFF4'} />
    </g>
  )
}

interface SmokedGlassCardNodeProps {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly color: string
  readonly isPaper: boolean
  readonly sym: string
  readonly label: string
  readonly showLeftPort?: boolean
  readonly showRightPort?: boolean
}

export function SmokedGlassCardNode({
  x,
  y,
  w,
  h,
  color,
  isPaper,
  sym,
  label,
  showLeftPort = true,
  showRightPort = true,
}: SmokedGlassCardNodeProps) {
  const pins: readonly [number, number][] = [
    [8, 8],
    [w - 8, 8],
    [8, h - 8],
    [w - 8, h - 8],
  ]
  return (
    <g transform={`translate(${x.toFixed(1)}, ${y.toFixed(1)})`} filter="url(#studio-node-shadow)">
      {!isPaper && (
        <rect x={4} y={6} width={w - 8} height={h - 4} rx={17} fill={color} opacity={0.14} filter="url(#studio-soft-bloom)" />
      )}
      {/* Outer beveled smoked-acrylic body */}
      <rect
        width={w}
        height={h}
        rx={16}
        fill={isPaper ? '#FFFFFF' : 'url(#studio-glass-body)'}
        stroke={isPaper ? color : 'url(#studio-bevel-rim)'}
        strokeWidth={isPaper ? 1.85 : 2.0}
      />
      {/* Recessed inner optical well with diagonal glass sheen & hairline accent rim */}
      <rect
        x={5}
        y={5}
        width={w - 10}
        height={h - 10}
        rx={12}
        fill={isPaper ? 'none' : 'url(#studio-glass-well)'}
        stroke={color}
        strokeWidth={1.25}
        strokeOpacity={isPaper ? 0.65 : 0.8}
      />
      {!isPaper && <rect x={5} y={5} width={w - 10} height={h - 10} rx={12} fill="url(#studio-glass-sheen)" />}
      {/* Top specular glass bezel catchlight */}
      <line
        x1={18}
        y1={1.2}
        x2={w - 18}
        y2={1.2}
        stroke="#FFFFFF"
        strokeOpacity={isPaper ? 0.88 : 0.44}
        strokeWidth={1.25}
        strokeLinecap="round"
      />
      {/* Machined corner micro-pins */}
      {!isPaper &&
        pins.map(([px, py], i) => (
          <g key={i} transform={`translate(${px}, ${py})`} opacity={0.68}>
            <circle r={1.65} fill="url(#studio-metal-ring)" />
            <circle cx={-0.45} cy={-0.45} r={0.5} fill="#FFFFFF" opacity={0.85} />
          </g>
        ))}

      <MathSymbol x={w * 0.5} y={31} base={sym} size={22.5} fill={isPaper ? '#181C24' : '#ECEFF4'} />
      <text
        x={w * 0.5}
        y={59}
        textAnchor="middle"
        dominantBaseline="central"
        fill={isPaper ? '#5D6575' : '#94A3B8'}
        fontFamily='"STIX Two Text", Georgia, serif'
        fontStyle="italic"
        fontSize={13.2}
        style={{ userSelect: 'none' }}
      >
        {label}
      </text>

      {showLeftPort && <MetallicPinSocket cx={0} cy={h * 0.5} color={color} isPaper={isPaper} />}
      {showRightPort && <MetallicPinSocket cx={w} cy={h * 0.5} color={color} isPaper={isPaper} />}
    </g>
  )
}

interface EasingPhasePlotProps {
  readonly t: number
  readonly tokens: StudioTokens
  readonly isPaper: boolean
}

export function EasingPhasePlot({ t, tokens, isPaper }: EasingPhasePlotProps) {
  // Build smooth sigmoid σ(t), critically-damped Spring1D, and velocity derivative σ′(t) curves!
  const w = 164
  const h = 56
  const N = 32
  let sigD = ''
  let sprD = ''
  let velD = ''
  for (let i = 0; i <= N; i++) {
    const u = i / N
    const px = u * w
    const pySig = h - manimSmooth(u) * h
    const pySpr = h - springResponse(u) * h
    const pyVel = h - manimSmoothVelocity(u) * h
    sigD += `${i === 0 ? 'M' : 'L'} ${px.toFixed(1)} ${pySig.toFixed(1)} `
    sprD += `${i === 0 ? 'M' : 'L'} ${px.toFixed(1)} ${pySpr.toFixed(1)} `
    velD += `${i === 0 ? 'M' : 'L'} ${px.toFixed(1)} ${pyVel.toFixed(1)} `
  }
  const curX = t * w
  const curY = h - manimSmooth(t) * h
  const velY = h - manimSmoothVelocity(t) * h

  return (
    <aside className="phase-plot-card" aria-label="Easing and velocity phase plot">
      <div className="phase-plot-head">
        <span>σ(t) · Spring1D</span>
        <span className="phase-plot-val">v = {manimSmoothVelocity(t).toFixed(2)}</span>
      </div>
      <svg width={w + 16} height={h + 14} viewBox={`-8 -6 ${w + 16} ${h + 14}`}>
        {/* Subtle axes */}
        <line x1={0} y1={h} x2={w} y2={h} stroke={tokens.inkMuted} strokeOpacity={0.28} strokeWidth={0.8} />
        <line x1={0} y1={0} x2={0} y2={h} stroke={tokens.inkMuted} strokeOpacity={0.28} strokeWidth={0.8} />
        {/* Velocity bell curve σ′(t) */}
        <path d={velD} fill="none" stroke={tokens.gold} strokeWidth={1.25} strokeOpacity={0.62} strokeDasharray="3 3" />
        {/* Critically-damped Spring1D */}
        <path d={sprD} fill="none" stroke={tokens.purple} strokeWidth={1.35} strokeOpacity={0.68} />
        {/* Official Manim smooth(t) sigmoid */}
        <path d={sigD} fill="none" stroke={tokens.blue} strokeWidth={2.0} />
        {/* Live vertical playhead + glowing markers */}
        <line x1={curX} y1={0} x2={curX} y2={h} stroke={tokens.inkMuted} strokeOpacity={0.35} strokeWidth={0.9} />
        <circle cx={curX} cy={velY} r={2.8} fill={tokens.gold} />
        <circle cx={curX} cy={curY} r={3.8} fill={isPaper ? '#FFFFFF' : '#090C12'} stroke={tokens.blue} strokeWidth={2} />
      </svg>
    </aside>
  )
}
