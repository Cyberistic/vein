// Reusable museum-grade Manim vector SVG typography, active-low overbars,
// Cytoscape knockout pills, ShowPassingFlash slivers, and Indicate rings.

import type { ManimTokens } from '../math/manim.ts'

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

/** Crisp italic STIX Two Text mathematical symbol with true SVG sub/superscript tspans. */
export function MathSymbol({
  x,
  y,
  base,
  sub,
  sup,
  size = 22,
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
      fontFamily='"STIX Two Text", "CMU Serif", "Latin Modern Roman", Georgia, serif'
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

interface OverbarLabelProps {
  readonly x: number
  readonly y: number
  readonly text: string
  readonly fill: string
  readonly size?: number
  readonly anchor?: 'start' | 'middle' | 'end'
  readonly opacity?: number
}

/** `tscircuit`-inspired active-low schematic pin label with true SVG overline bar (e.g. RST̅, WE̅, CS̅). */
export function OverbarLabel({
  x,
  y,
  text,
  fill,
  size = 11.5,
  anchor = 'middle',
  opacity = 1,
}: OverbarLabelProps) {
  const approxW = text.length * size * 0.62
  const x0 = anchor === 'start' ? x : anchor === 'end' ? x - approxW : x - approxW * 0.5
  const x1 = x0 + approxW
  const barY = y - size * 0.62

  return (
    <g opacity={opacity} style={{ userSelect: 'none', pointerEvents: 'none' }}>
      <line x1={x0} y1={barY} x2={x1} y2={barY} stroke={fill} strokeWidth={1.15} strokeLinecap="round" />
      <text
        x={x}
        y={y}
        textAnchor={anchor}
        dominantBaseline="central"
        fill={fill}
        fontFamily='"IBM Plex Mono", ui-monospace, monospace'
        fontWeight={500}
        fontSize={size}
      >
        {text}
      </text>
    </g>
  )
}

interface KnockoutPillProps {
  readonly x: number
  readonly y: number
  readonly text: string
  readonly color: string
  readonly tokens: ManimTokens
  readonly opacity?: number
  readonly clickable?: boolean
  readonly onClick?: () => void
  readonly minWidth?: number
  readonly activeLow?: boolean
  readonly borderless?: boolean
}

/** Cytoscape-style knockout pill behind edge labels so strokes never collide with numbers. */
export function KnockoutPill({
  x,
  y,
  text,
  color,
  tokens,
  opacity = 1,
  clickable = false,
  onClick,
  minWidth = 38,
  activeLow = false,
  borderless = false,
}: KnockoutPillProps) {
  if (opacity <= 0.01) return null
  const w = Math.max(minWidth, text.length * 6.8 + 14)
  const h = 19
  return (
    <g
      opacity={opacity}
      style={{ cursor: clickable ? 'pointer' : 'default' }}
      onClick={(e) => {
        if (!clickable || onClick === undefined) return
        e.stopPropagation()
        onClick()
      }}
    >
      <rect
        x={x - w * 0.5}
        y={y - h * 0.5}
        width={w}
        height={h}
        rx={9.5}
        fill={tokens.knockoutFill}
        fillOpacity={0.95}
        stroke={borderless ? 'none' : clickable ? color : tokens.knockoutStroke}
        strokeOpacity={clickable ? 0.45 : 0.7}
        strokeWidth={clickable ? 1.1 : 0.85}
      />
      {activeLow ? (
        <OverbarLabel x={x} y={y + 1.2} text={text} fill={color} size={10.5} />
      ) : (
        <text
          x={x}
          y={y + 0.5}
          textAnchor="middle"
          dominantBaseline="central"
          fill={color}
          fontFamily='"IBM Plex Mono", ui-monospace, monospace'
          fontWeight={500}
          fontSize={10.5}
          style={{ userSelect: 'none', pointerEvents: 'none' }}
        >
          {text}
        </text>
      )}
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

/** Authentic Manim `ShowPassingFlash`: luminous travelling sliver gliding cleanly along an SVG path. */
export function PassingFlash({
  d,
  progress,
  color,
  width = 3.2,
  lengthFraction = 0.22,
  reverse = false,
}: PassingFlashProps) {
  if (progress <= 0.005 || progress >= 0.995) return null
  const fade = Math.sin(progress * Math.PI)
  const p = reverse ? 1 - progress : progress
  // Maps p in [0, 1] so the dash enters cleanly at 0 and exits cleanly at 1.
  const dashOffset = lengthFraction - p * (1 + lengthFraction)
  return (
    <path
      d={d}
      fill="none"
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
      pathLength={1}
      strokeDasharray={`${lengthFraction} 2`}
      strokeDashoffset={dashOffset}
      opacity={Math.min(1, fade * 1.15)}
      filter="url(#manim-glow)"
      style={{ pointerEvents: 'none' }}
    />
  )
}

interface IndicateRingProps {
  readonly cx: number
  readonly cy: number
  readonly baseR: number
  readonly progress: number
  readonly color: string
}

/** Authentic Manim `Indicate`: gentle expanding breathing halo ring on click/focus. */
export function IndicateRing({ cx, cy, baseR, progress, color }: IndicateRingProps) {
  if (progress <= 0 || progress >= 1) return null
  const r = baseR + progress * 24
  const opacity = (1 - progress) * 0.85
  return (
    <circle
      cx={cx}
      cy={cy}
      r={r}
      fill="none"
      stroke={color}
      strokeWidth={2.2 * (1 - progress * 0.5)}
      opacity={opacity}
      filter="url(#manim-glow)"
      style={{ pointerEvents: 'none' }}
    />
  )
}
