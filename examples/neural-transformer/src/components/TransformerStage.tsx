import { Fragment, useEffect, useState } from 'react'
import {
  HEAD_METAS,
  lerp,
  type HeadId,
  type SurfaceTheme,
  type TransformerTrace,
} from '../model/transformerMath.ts'

interface TransformerStageProps {
  readonly trace: TransformerTrace
  readonly activeHead: HeadId
  readonly focusIdx: number
  readonly hoveredTokenIdx: number | null
  readonly expandT: number
  readonly theme: SurfaceTheme
  readonly cinematic: boolean
  readonly onSelectToken: (idx: number) => void
  readonly onHoverToken: (idx: number | null) => void
  readonly onSelectHead: (head: HeadId) => void
  readonly onToggleExpand: () => void
}

interface Palette {
  readonly bg: string
  readonly dotMinor: string
  readonly dotMajor: string
  readonly ink: string
  readonly inkMuted: string
  readonly inkSubtle: string
  readonly cardTop: string
  readonly cardBot: string
  readonly cardBorder: string
  readonly wellFill: string
  readonly wellStroke: string
  readonly bevelTop: string
  readonly pillBg: string
  readonly cyan: string
  readonly gold: string
  readonly yellow: string
  readonly emerald: string
  readonly coral: string
  readonly violet: string
  readonly barTrack: string
  readonly maskBg: string
  readonly portFill: string
}

function getPalette(theme: SurfaceTheme): Palette {
  if (theme === 'paper') {
    return {
      bg: '#F8F5EE',
      dotMinor: 'rgba(24, 30, 42, 0.12)',
      dotMajor: 'rgba(22, 119, 148, 0.26)',
      ink: '#171C24',
      inkMuted: '#4C586B',
      inkSubtle: '#7D8898',
      cardTop: 'rgba(255, 255, 255, 0.96)',
      cardBot: 'rgba(246, 243, 236, 0.96)',
      cardBorder: 'rgba(24, 30, 42, 0.16)',
      wellFill: 'rgba(20, 28, 40, 0.045)',
      wellStroke: 'rgba(24, 30, 42, 0.09)',
      bevelTop: 'rgba(255, 255, 255, 0.92)',
      pillBg: '#FAF8F3',
      cyan: '#147A96',
      gold: '#B66A12',
      yellow: '#9F6D08',
      emerald: '#1E8255',
      coral: '#C43B32',
      violet: '#6D44B8',
      barTrack: 'rgba(24, 30, 42, 0.08)',
      maskBg: 'rgba(196, 59, 50, 0.08)',
      portFill: '#FAF8F3',
    }
  }
  return {
    bg: '#080B11',
    dotMinor: 'rgba(138, 168, 206, 0.15)',
    dotMajor: 'rgba(88, 196, 221, 0.34)',
    ink: '#EFF3F8',
    inkMuted: '#99A8BC',
    inkSubtle: '#64748B',
    cardTop: 'rgba(18, 25, 38, 0.9)',
    cardBot: 'rgba(10, 14, 22, 0.95)',
    cardBorder: 'rgba(156, 188, 224, 0.2)',
    wellFill: 'rgba(5, 8, 13, 0.72)',
    wellStroke: 'rgba(148, 178, 214, 0.13)',
    bevelTop: 'rgba(218, 240, 255, 0.24)',
    pillBg: '#0B1019',
    cyan: '#58C4DD',
    gold: '#F0AC5F',
    yellow: '#F8D064',
    emerald: '#34D399',
    coral: '#FC6255',
    violet: '#A78BFA',
    barTrack: 'rgba(226, 236, 248, 0.08)',
    maskBg: 'rgba(252, 98, 85, 0.11)',
    portFill: '#080B11',
  }
}

function cubicPath(x1: number, y1: number, x2: number, y2: number, bend = 0.48): string {
  const dx = (x2 - x1) * bend
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + dx).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - dx).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`
}

function evalCubic2D(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
  t: number,
): readonly [number, number] {
  const u = 1 - t
  const tt = t * t
  const uu = u * u
  const uuu = uu * u
  const ttt = tt * t
  const x = uuu * x0 + 3 * uu * t * x1 + 3 * u * tt * x2 + ttt * x3
  const y = uuu * y0 + 3 * uu * t * y1 + 3 * u * tt * y2 + ttt * y3
  return [x, y]
}

function probHeatColor(prob: number, headId: HeadId, theme: SurfaceTheme): string {
  const p = Math.max(0, Math.min(1, prob))
  const alpha = theme === 'paper' ? 0.06 + Math.pow(p, 0.72) * 0.78 : 0.06 + Math.pow(p, 0.68) * 0.86
  if (headId === 0) {
    return theme === 'paper'
      ? `rgba(20, 122, 150, ${alpha.toFixed(3)})`
      : `rgba(88, 196, 221, ${alpha.toFixed(3)})`
  }
  if (headId === 1) {
    return theme === 'paper'
      ? `rgba(182, 106, 18, ${alpha.toFixed(3)})`
      : `rgba(240, 172, 95, ${alpha.toFixed(3)})`
  }
  return theme === 'paper'
    ? `rgba(109, 68, 184, ${alpha.toFixed(3)})`
    : `rgba(167, 139, 250, ${alpha.toFixed(3)})`
}

function scoreHeatColor(score: number, headId: HeadId, theme: SurfaceTheme): string {
  const norm = Math.max(0, Math.min(1, (score + 0.5) / 2.6))
  return probHeatColor(norm, headId, theme)
}

/** Machined beveled smoked-glass tensor card shell. */
function GlassCard({
  x,
  y,
  w,
  h,
  r = 14,
  accent,
  theme,
  highlight = false,
}: {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly r?: number
  readonly accent: string
  readonly theme: SurfaceTheme
  readonly highlight?: boolean
}) {
  return (
    <g>
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={r}
        fill="url(#smoked-glass-fill)"
        stroke={accent}
        strokeWidth={highlight ? 1.55 : 1.15}
        strokeOpacity={theme === 'paper' ? 0.62 : highlight ? 0.78 : 0.48}
        filter="url(#card-shadow)"
      />
      {/* Diagonal smoked-glass sheen */}
      <rect
        x={x + 1}
        y={y + 1}
        width={w - 2}
        height={h - 2}
        rx={Math.max(2, r - 1)}
        fill="url(#glass-sheen)"
        pointerEvents="none"
      />
      {/* Crisp bevel inner top specular hairline */}
      <rect
        x={x + 1.2}
        y={y + 1.2}
        width={w - 2.4}
        height={h - 2.4}
        rx={Math.max(2, r - 1.2)}
        fill="none"
        stroke="url(#glass-bevel-rim)"
        strokeWidth={1}
        pointerEvents="none"
      />
      {/* Subtle accent top edge catchlight */}
      <line
        x1={x + r + 8}
        y1={y + 0.6}
        x2={x + w - r - 8}
        y2={y + 0.6}
        stroke={accent}
        strokeWidth={1.6}
        strokeLinecap="round"
        opacity={theme === 'paper' ? 0.42 : 0.75}
      />
    </g>
  )
}

/** Machined dual-ring port ferrule socket on tensor card edge. */
function PortSocket({
  cx,
  cy,
  accent,
  pal,
}: {
  readonly cx: number
  readonly cy: number
  readonly accent: string
  readonly pal: Palette
}) {
  return (
    <g>
      <circle cx={cx} cy={cy} r={4.2} fill={pal.portFill} stroke={accent} strokeWidth={1.35} />
      <circle cx={cx} cy={cy} r={1.6} fill={accent} opacity={0.95} />
    </g>
  )
}

/** Luminous filament wire with optional soft bloom aura and traveling light packet. */
function SignalWire({
  d,
  color,
  sparkColor,
  width = 1.85,
  opacity = 0.65,
  flashOffset,
  dashGap = 180,
}: {
  readonly d: string
  readonly color: string
  readonly sparkColor: string
  readonly width?: number
  readonly opacity?: number
  readonly flashOffset: number
  readonly dashGap?: number
}) {
  return (
    <g>
      <path d={d} fill="none" stroke={color} strokeWidth={width * 2.4} opacity={opacity * 0.22} filter="url(#soft-glow)" />
      <path d={d} fill="none" stroke={color} strokeWidth={width} opacity={opacity} strokeLinecap="round" />
      <path
        d={d}
        fill="none"
        stroke={sparkColor}
        strokeWidth={Math.max(1.8, width * 1.15)}
        strokeLinecap="round"
        strokeDasharray={`16 ${dashGap}`}
        strokeDashoffset={flashOffset}
        opacity={0.94}
      />
    </g>
  )
}

/** Signed 4D vector bars inside a recessed dark optical well. */
function VectorBars({
  x,
  y,
  w,
  values,
  color,
  pal,
  rowH = 12,
}: {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly values: readonly number[]
  readonly color: string
  readonly pal: Palette
  readonly rowH?: number
}) {
  const midX = x + w * 0.36
  const halfW = w * 0.28
  return (
    <g>
      {values.map((v, idx) => {
        const clamped = Math.max(-2.1, Math.min(2.1, v)) / 2.1
        const barW = Math.abs(clamped) * halfW
        const bx = clamped >= 0 ? midX : midX - barW
        const ry = y + idx * rowH
        return (
          <g key={idx}>
            <rect x={midX - halfW} y={ry + 1.5} width={halfW * 2} height={4.5} rx={2.25} fill={pal.barTrack} />
            <line x1={midX} y1={ry} x2={midX} y2={ry + 7.5} stroke={pal.wellStroke} strokeWidth={1} />
            <rect
              x={bx}
              y={ry + 1.5}
              width={Math.max(1.8, barW)}
              height={4.5}
              rx={2.25}
              fill={clamped >= 0 ? color : pal.coral}
              opacity={0.94}
            />
            <text
              x={x + w}
              y={ry + 6.5}
              textAnchor="end"
              fill={pal.inkMuted}
              fontSize={9.2}
              fontFamily="IBM Plex Mono, monospace"
            >
              {v >= 0 ? `+${v.toFixed(2)}` : v.toFixed(2)}
            </text>
          </g>
        )
      })}
    </g>
  )
}

export function TransformerStage({
  trace,
  activeHead,
  focusIdx,
  hoveredTokenIdx,
  expandT,
  theme,
  cinematic,
  onSelectToken,
  onHoverToken,
  onSelectHead,
  onToggleExpand,
}: TransformerStageProps) {
  const [pulsePhase, setPulsePhase] = useState<number>(0)

  useEffect(() => {
    let rafId = 0
    const start = performance.now()
    const tick = (now: number): void => {
      setPulsePhase(((now - start) * 0.00044) % 1)
      rafId = requestAnimationFrame(tick)
    }
    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [])

  const pal = getPalette(theme)
  const headMeta = HEAD_METAS[activeHead]!
  const headColor = theme === 'paper' ? headMeta.paperColor : headMeta.darkColor
  const headTrace = trace.heads[activeHead]
  const n = trace.tokens.length
  const effectiveFocus = hoveredTokenIdx !== null ? Math.min(n - 1, hoveredTokenIdx) : Math.max(0, Math.min(n - 1, focusIdx))
  const focusWeights = headTrace.weights[effectiveFocus]!
  const focusEntropy = headTrace.entropies[effectiveFocus] ?? 0
  const focusToken = trace.tokens[effectiveFocus] ?? ''

  // Vertical shift: in frameless ?cinematic=1 mode, gently expand spacing so the 1440x900 canvas breathes edge-to-edge
  const yShift = cinematic ? 18 : 0

  // Token row geometry
  const tokenY = lerp(cinematic ? 718 : 668, cinematic ? 726 : 676, expandT)
  const tokenW = n <= 5 ? 144 : n === 6 ? 136 : 124
  const tokenGap = n <= 5 ? 36 : n === 6 ? 26 : 18
  const totalRowW = n * tokenW + (n - 1) * tokenGap
  const rowStartX = (1440 - totalRowW) / 2
  const tokenCenters = trace.tokens.map((_, i) => rowStartX + i * (tokenW + tokenGap) + tokenW / 2)
  const focusCx = tokenCenters[effectiveFocus] ?? 720

  const compactAlpha = Math.max(0, 1 - expandT * 1.55)
  const expandedAlpha = Math.max(0, Math.min(1, (expandT - 0.25) / 0.75))
  const flashOffset = -(pulsePhase * 220)

  // Compute RMS scalar of focused token embedding for authentic telemetry
  const focusEmb = trace.embeddings[effectiveFocus]!
  const rmsVal = Math.sqrt(focusEmb.reduce((acc, v) => acc + v * v, 0) / Math.max(1, focusEmb.length))

  // Compact 5-column architecture card coordinates
  const topY = 148 + yShift
  const c1X = 46
  const c1W = 172
  const c2X = 262
  const c2W = 174
  const c3X = 486
  const c3W = 386
  const c4X = 922
  const c4W = 196
  const c5X = 1168
  const c5W = 226

  // Attention matrix geometry inside Multi-Head Attention hero card (Col 3)
  const mhaMatLeft = c3X + 70
  const mhaMatTop = topY + 72
  const mhaMatSize = 188
  const mhaCell = mhaMatSize / Math.max(1, n)

  // Expanded Q/K/V DAG matrix layout
  const expTop = 166 + yShift
  const expMatLeft = 528
  const expMatTop = expTop + 102
  const expMatSize = 182
  const expCell = expMatSize / Math.max(1, n)

  return (
    <svg
      className="stage-svg"
      viewBox="0 0 1440 900"
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label="Smoked-Glass Multi-Head Transformer Attention Architecture"
    >
      <defs>
        {/* Precision dual-scale obsidian micro-dot blackboard */}
        <pattern id="obsidian-dots" width="120" height="120" patternUnits="userSpaceOnUse">
          {[0, 24, 48, 72, 96].map((gx) =>
            [0, 24, 48, 72, 96].map((gy) => (
              <circle
                key={`${gx}-${gy}`}
                cx={gx + 12}
                cy={gy + 12}
                r={gx === 0 && gy === 0 ? 1.55 : 0.88}
                fill={gx === 0 && gy === 0 ? pal.dotMajor : pal.dotMinor}
              />
            )),
          )}
        </pattern>

        {/* Atmospheric studio backdrop pools */}
        <radialGradient id="studio-aura-center" cx="48%" cy="42%" r="48%">
          <stop offset="0%" stopColor={headColor} stopOpacity={theme === 'paper' ? 0.09 : 0.14} />
          <stop offset="52%" stopColor={pal.violet} stopOpacity={theme === 'paper' ? 0.03 : 0.05} />
          <stop offset="100%" stopColor={pal.bg} stopOpacity="0" />
        </radialGradient>

        <radialGradient id="studio-aura-right" cx="86%" cy="34%" r="34%">
          <stop offset="0%" stopColor={pal.gold} stopOpacity={theme === 'paper' ? 0.08 : 0.1} />
          <stop offset="100%" stopColor={pal.bg} stopOpacity="0" />
        </radialGradient>

        <radialGradient id="studio-vignette" cx="50%" cy="48%" r="70%">
          <stop offset="55%" stopColor="#000000" stopOpacity="0" />
          <stop offset="100%" stopColor="#020409" stopOpacity={theme === 'paper' ? 0.05 : 0.62} />
        </radialGradient>

        {/* Smoked-glass card gradients */}
        <linearGradient id="smoked-glass-fill" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={pal.cardTop} />
          <stop offset="100%" stopColor={pal.cardBot} />
        </linearGradient>

        <linearGradient id="glass-sheen" x1="0%" y1="0%" x2="80%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity={theme === 'paper' ? 0.25 : 0.075} />
          <stop offset="32%" stopColor="#B8E4FF" stopOpacity={theme === 'paper' ? 0.04 : 0.018} />
          <stop offset="100%" stopColor="#000000" stopOpacity="0" />
        </linearGradient>

        <linearGradient id="glass-bevel-rim" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor={pal.bevelTop} />
          <stop offset="35%" stopColor={pal.bevelTop} stopOpacity="0.06" />
          <stop offset="100%" stopColor="#000000" stopOpacity={theme === 'paper' ? 0.04 : 0.22} />
        </linearGradient>

        <linearGradient id="prob-bar-gold" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor={pal.gold} />
          <stop offset="100%" stopColor={pal.yellow} />
        </linearGradient>

        <linearGradient id="prob-bar-cyan" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor={pal.cyan} stopOpacity="0.82" />
          <stop offset="100%" stopColor={pal.violet} stopOpacity="0.85" />
        </linearGradient>

        <linearGradient id="residual-arc-grad" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor={pal.cyan} />
          <stop offset="50%" stopColor={pal.yellow} />
          <stop offset="100%" stopColor={pal.gold} />
        </linearGradient>

        <pattern
          id="causal-hatch"
          width="7"
          height="7"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <line x1="0" y1="0" x2="0" y2="7" stroke={pal.coral} strokeWidth="1.2" opacity="0.38" />
        </pattern>

        <filter id="card-shadow" x="-12%" y="-12%" width="124%" height="132%">
          <feDropShadow
            dx="0"
            dy="10"
            stdDeviation="12"
            floodColor={theme === 'paper' ? '#101828' : '#000000'}
            floodOpacity={theme === 'paper' ? 0.1 : 0.56}
          />
        </filter>

        <filter id="soft-glow" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="3.4" />
        </filter>

        <filter id="arc-glow" x="-25%" y="-25%" width="150%" height="150%">
          <feGaussianBlur stdDeviation="3.8" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* Atmospheric obsidian studio canvas + precision micro-dot grid */}
      <rect x="0" y="0" width="1440" height="900" fill={pal.bg} />
      <rect x="0" y="0" width="1440" height="900" fill="url(#studio-aura-center)" />
      <rect x="0" y="0" width="1440" height="900" fill="url(#studio-aura-right)" />
      <rect x="0" y="0" width="1440" height="900" fill="url(#obsidian-dots)" />
      <rect x="0" y="0" width="1440" height="900" fill="url(#studio-vignette)" />

      {/* Whisper-quiet pure SVG editorial equation in ?cinematic=1 frameless film mode */}
      {cinematic && (
        <g opacity={0.9}>
          <text
            x={720}
            y={50}
            textAnchor="middle"
            fill={pal.ink}
            fontSize={21}
            fontWeight={500}
            fontStyle="italic"
            letterSpacing="0.015em"
          >
            α<tspan baselineShift="sub" fontSize={13}>ij</tspan>
            <tspan baselineShift="super" fontSize={12}>({activeHead + 1})</tspan> = softmax
            <tspan baselineShift="sub" fontSize={13}>j</tspan>( q
            <tspan baselineShift="sub" fontSize={13}>i</tspan>·k
            <tspan baselineShift="sub" fontSize={13}>j</tspan> / τ√d
            <tspan baselineShift="sub" fontSize={13}>k</tspan> + M
            <tspan baselineShift="sub" fontSize={13}>ij</tspan> )
          </text>
          <text
            x={720}
            y={74}
            textAnchor="middle"
            fill={pal.inkMuted}
            fontSize={12}
            fontFamily="IBM Plex Mono, monospace"
          >
            {headMeta.name.toUpperCase()} · {headMeta.role.toUpperCase()} · QUERY t{effectiveFocus} (“{focusToken}”) · H ={' '}
            {focusEntropy.toFixed(2)} bits · τ = {trace.temperature.toFixed(2)}
          </text>
        </g>
      )}

      {/* =================================================================== */}
      {/* STATE A: FULL 7-CARD SMOKED-GLASS TRANSFORMER ARCHITECTURE          */}
      {/* =================================================================== */}
      {compactAlpha > 0.01 && (
        <g opacity={compactAlpha} data-testid="compact-stage">
          {/* 1. Residual Skip-Connection Highway arching cleanly over Q/K/V & Attention */}
          {(() => {
            const skipY = topY - 46
            const skipPath = `M ${c1X + c1W / 2} ${topY} C ${c1X + c1W / 2} ${skipY}, ${c1X + c1W / 2 + 44} ${skipY}, ${c1X + c1W / 2 + 96} ${skipY} L ${c4X + c4W / 2 - 96} ${skipY} C ${c4X + c4W / 2 - 44} ${skipY}, ${c4X + c4W / 2} ${skipY}, ${c4X + c4W / 2} ${topY}`
            return (
              <g>
                <path
                  d={skipPath}
                  fill="none"
                  stroke="url(#residual-arc-grad)"
                  strokeWidth={5.2}
                  opacity={0.18}
                  filter="url(#soft-glow)"
                />
                <path
                  d={skipPath}
                  fill="none"
                  stroke="url(#residual-arc-grad)"
                  strokeWidth={1.85}
                  opacity={0.78}
                  strokeDasharray="6 4"
                />
                <path
                  d={skipPath}
                  fill="none"
                  stroke={pal.yellow}
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeDasharray="24 280"
                  strokeDashoffset={flashOffset * 1.2}
                  opacity={0.95}
                />
                <g transform={`translate(${((c1X + c1W / 2 + c4X + c4W / 2) / 2).toFixed(1)}, ${skipY.toFixed(1)})`}>
                  <rect
                    x={-84}
                    y={-12}
                    width={168}
                    height={24}
                    rx={12}
                    fill={pal.pillBg}
                    stroke={pal.gold}
                    strokeWidth={1}
                    strokeOpacity={0.55}
                  />
                  <text
                    x={0}
                    y={4}
                    textAnchor="middle"
                    fill={pal.gold}
                    fontSize={11.5}
                    fontStyle="italic"
                  >
                    residual skip stream · x<tspan baselineShift="sub" fontSize={8.5}>{effectiveFocus}</tspan>
                  </text>
                </g>
              </g>
            )
          })()}

          {/* 2. Inter-Stage Tensor Wires with Luminous ShowPassingFlash Packets */}
          {(() => {
            const rmsOutX = c1X + c1W
            const rmsOutY = topY + 230
            const qInY = topY + 46
            const kInY = topY + 152
            const vInY = topY + 258
            const qkvOutX = c2X + c2W
            const mhaInX = c3X
            const mhaOutX = c3X + c3W
            const resInX = c4X
            const ffnOutX = c4X + c4W
            const lmInX = c5X

            return (
              <g>
                {/* Token focus tether rising gently from active token to Token Embed & Attention */}
                <SignalWire
                  d={`M ${focusCx.toFixed(1)} ${(tokenY - 6).toFixed(1)} C ${focusCx.toFixed(1)} ${(topY + 382).toFixed(1)}, ${c3X + c3W / 2} ${(topY + 382).toFixed(1)}, ${c3X + c3W / 2} ${(topY + 314).toFixed(1)}`}
                  color={headColor}
                  sparkColor={pal.yellow}
                  width={1.7}
                  opacity={0.44}
                  flashOffset={flashOffset * 0.9}
                  dashGap={170}
                />
                {/* Token Embed -> RMSNorm vertical drop */}
                <SignalWire
                  d={`M ${c1X + c1W / 2} ${topY + 136} L ${c1X + c1W / 2} ${topY + 166}`}
                  color={pal.cyan}
                  sparkColor={pal.yellow}
                  width={2}
                  opacity={0.8}
                  flashOffset={flashOffset}
                  dashGap={64}
                />
                {/* RMSNorm -> W_Q / W_K / W_V fanout */}
                <SignalWire
                  d={cubicPath(rmsOutX, rmsOutY, c2X, qInY, 0.52)}
                  color={pal.cyan}
                  sparkColor={pal.yellow}
                  width={1.85}
                  opacity={0.72}
                  flashOffset={flashOffset - 18}
                />
                <SignalWire
                  d={cubicPath(rmsOutX, rmsOutY, c2X, kInY, 0.52)}
                  color={pal.gold}
                  sparkColor={pal.yellow}
                  width={1.85}
                  opacity={0.72}
                  flashOffset={flashOffset - 42}
                />
                <SignalWire
                  d={cubicPath(rmsOutX, rmsOutY, c2X, vInY, 0.52)}
                  color={pal.emerald}
                  sparkColor={pal.yellow}
                  width={1.85}
                  opacity={0.72}
                  flashOffset={flashOffset - 66}
                />
                {/* W_Q / W_K / W_V -> Multi-Head Attention */}
                <SignalWire
                  d={cubicPath(qkvOutX, qInY, mhaInX, topY + 66, 0.48)}
                  color={pal.cyan}
                  sparkColor={pal.yellow}
                  width={2}
                  opacity={0.8}
                  flashOffset={flashOffset - 92}
                />
                <SignalWire
                  d={cubicPath(qkvOutX, kInY, mhaInX, topY + 152, 0.48)}
                  color={pal.gold}
                  sparkColor={pal.yellow}
                  width={2}
                  opacity={0.8}
                  flashOffset={flashOffset - 114}
                />
                <SignalWire
                  d={cubicPath(qkvOutX, vInY, mhaInX, topY + 238, 0.48)}
                  color={pal.emerald}
                  sparkColor={pal.yellow}
                  width={2}
                  opacity={0.8}
                  flashOffset={flashOffset - 136}
                />
                {/* Multi-Head Attention -> Residual Add */}
                <SignalWire
                  d={cubicPath(mhaOutX, topY + 70, resInX, topY + 70, 0.46)}
                  color={headColor}
                  sparkColor={pal.yellow}
                  width={2.15}
                  opacity={0.85}
                  flashOffset={flashOffset - 154}
                />
                {/* Residual Add -> SwiGLU FFN vertical drop */}
                <SignalWire
                  d={`M ${c4X + c4W / 2} ${topY + 134} L ${c4X + c4W / 2} ${topY + 166}`}
                  color={pal.violet}
                  sparkColor={pal.yellow}
                  width={2}
                  opacity={0.8}
                  flashOffset={flashOffset - 172}
                  dashGap={64}
                />
                {/* SwiGLU FFN -> LM Head / Softmax */}
                <SignalWire
                  d={cubicPath(ffnOutX, topY + 234, lmInX, topY + 152, 0.5)}
                  color={pal.gold}
                  sparkColor={pal.yellow}
                  width={2.15}
                  opacity={0.86}
                  flashOffset={flashOffset - 194}
                />
              </g>
            )
          })()}

          {/* 3. COL 1 TOP: Token Embed */}
          <g data-testid="card-token-embed">
            <GlassCard x={c1X} y={topY} w={c1W} h={136} accent={pal.cyan} theme={theme} />
            <PortSocket cx={c1X + c1W / 2} cy={topY} accent={pal.gold} pal={pal} />
            <PortSocket cx={c1X + c1W / 2} cy={topY + 136} accent={pal.cyan} pal={pal} />
            <text x={c1X + 14} y={topY + 24} fill={pal.ink} fontSize={14.5} fontWeight={600}>
              Token Embed
            </text>
            <text x={c1X + 14} y={topY + 41} fill={headColor} fontSize={12.5} fontStyle="italic">
              x<tspan baselineShift="sub" fontSize={9}>{effectiveFocus}</tspan> (“{focusToken}”) · ℝ¹²
            </text>
            <rect
              x={c1X + 12}
              y={topY + 52}
              width={c1W - 24}
              height={58}
              rx={8}
              fill={pal.wellFill}
              stroke={pal.wellStroke}
            />
            <g transform={`translate(${c1X + 20}, ${topY + 60})`}>
              {focusEmb.map((val, d) => {
                const bh = Math.max(4, Math.min(40, Math.abs(val) * 24))
                const col = d < 4 ? pal.cyan : d < 8 ? pal.gold : pal.violet
                return (
                  <rect
                    key={d}
                    x={d * 11}
                    y={42 - bh}
                    width={7.4}
                    height={bh}
                    rx={2.2}
                    fill={col}
                    opacity={0.9}
                  />
                )
              })}
            </g>
            <text
              x={c1X + 14}
              y={topY + 125}
              fill={pal.inkSubtle}
              fontSize={9.6}
              fontFamily="IBM Plex Mono, monospace"
            >
              W_E[tok] + PE(pos={effectiveFocus})
            </text>
          </g>

          {/* 4. COL 1 BOTTOM: RMSNorm */}
          <g data-testid="card-rmsnorm">
            <GlassCard x={c1X} y={topY + 166} w={c1W} h={134} accent={pal.cyan} theme={theme} />
            <PortSocket cx={c1X + c1W / 2} cy={topY + 166} accent={pal.cyan} pal={pal} />
            <PortSocket cx={c1X + c1W} cy={topY + 230} accent={pal.cyan} pal={pal} />
            <text x={c1X + 14} y={topY + 190} fill={pal.ink} fontSize={14.5} fontWeight={600}>
              RMSNorm
            </text>
            <text
              x={c1X + c1W - 14}
              y={topY + 190}
              textAnchor="end"
              fill={pal.cyan}
              fontSize={10}
              fontFamily="IBM Plex Mono, monospace"
            >
              σ={rmsVal.toFixed(2)}
            </text>
            <text x={c1X + 14} y={topY + 207} fill={pal.inkMuted} fontSize={12} fontStyle="italic">
              x̂ = x / √(mean(x²) + ε)
            </text>
            <rect
              x={c1X + 12}
              y={topY + 218}
              width={c1W - 24}
              height={54}
              rx={8}
              fill={pal.wellFill}
              stroke={pal.wellStroke}
            />
            <line
              x1={c1X + 18}
              y1={topY + 245}
              x2={c1X + c1W - 18}
              y2={topY + 245}
              stroke={pal.wellStroke}
              strokeWidth={1}
            />
            <g transform={`translate(${c1X + 20}, ${topY + 245})`}>
              {trace.rmsNormOut[effectiveFocus]!.map((val, d) => {
                const bh = Math.max(2.5, Math.min(20, Math.abs(val) * 11))
                return (
                  <rect
                    key={d}
                    x={d * 11}
                    y={val >= 0 ? -bh : 0}
                    width={7.4}
                    height={bh}
                    rx={2}
                    fill={val >= 0 ? pal.cyan : pal.coral}
                    opacity={0.9}
                  />
                )
              })}
            </g>
            <text
              x={c1X + 14}
              y={topY + 288}
              fill={pal.inkSubtle}
              fontSize={9.6}
              fontFamily="IBM Plex Mono, monospace"
            >
              pre-norm unit gain γ
            </text>
          </g>

          {/* 5. COL 2: Q / K / V Proj (3 crisp beveled smoked-glass cards) */}
          {[
            {
              key: 'q',
              y: topY,
              label: 'Q Proj',
              sym: 'q',
              sub: 'W_Q · x̂',
              color: pal.cyan,
              vals: headTrace.Q[effectiveFocus]!,
            },
            {
              key: 'k',
              y: topY + 106,
              label: 'K Proj',
              sym: 'k',
              sub: 'W_K · x̂',
              color: pal.gold,
              vals: headTrace.K[effectiveFocus]!,
            },
            {
              key: 'v',
              y: topY + 212,
              label: 'V Proj',
              sym: 'v',
              sub: 'W_V · x̂',
              color: pal.emerald,
              vals: headTrace.V[effectiveFocus]!,
            },
          ].map((proj) => (
            <g key={proj.key} data-testid={`card-proj-${proj.key}`}>
              <GlassCard x={c2X} y={proj.y} w={c2W} h={90} accent={proj.color} theme={theme} />
              <PortSocket cx={c2X} cy={proj.y + 46} accent={proj.color} pal={pal} />
              <PortSocket cx={c2X + c2W} cy={proj.y + 46} accent={proj.color} pal={pal} />
              <text x={c2X + 14} y={proj.y + 21} fill={proj.color} fontSize={13.5} fontWeight={600}>
                {proj.label}{' '}
                <tspan fill={pal.inkMuted} fontSize={11.5} fontStyle="italic" fontWeight={400}>
                  ({proj.sym}
                  <tspan baselineShift="sub" fontSize={8.5}>
                    {effectiveFocus}
                  </tspan>
                  )
                </tspan>
              </text>
              <text
                x={c2X + c2W - 14}
                y={proj.y + 21}
                textAnchor="end"
                fill={pal.inkSubtle}
                fontSize={9.5}
                fontFamily="IBM Plex Mono, monospace"
              >
                ℝ⁴
              </text>
              <rect
                x={c2X + 10}
                y={proj.y + 28}
                width={c2W - 20}
                height={54}
                rx={7}
                fill={pal.wellFill}
                stroke={pal.wellStroke}
              />
              <VectorBars
                x={c2X + 16}
                y={proj.y + 33}
                w={c2W - 32}
                values={proj.vals}
                color={proj.color}
                pal={pal}
                rowH={11.5}
              />
            </g>
          ))}

          {/* 6. COL 3: MULTI-HEAD ATTENTION HERO MONOLITH (Live Heatmap + Softmax + Head Switcher) */}
          <g data-testid="macro-attention-block">
            <GlassCard
              x={c3X}
              y={topY - 6}
              w={c3W}
              h={320}
              r={16}
              accent={headColor}
              theme={theme}
              highlight
            />
            <PortSocket cx={c3X} cy={topY + 66} accent={pal.cyan} pal={pal} />
            <PortSocket cx={c3X} cy={topY + 152} accent={pal.gold} pal={pal} />
            <PortSocket cx={c3X} cy={topY + 238} accent={pal.emerald} pal={pal} />
            <PortSocket cx={c3X + c3W} cy={topY + 70} accent={headColor} pal={pal} />
            <PortSocket cx={c3X + c3W / 2} cy={topY + 314} accent={headColor} pal={pal} />

            {/* Header + Expand button */}
            <text x={c3X + 16} y={topY + 19} fill={pal.ink} fontSize={15.5} fontWeight={600}>
              Multi-Head Attention
            </text>
            <text
              x={c3X + 16}
              y={topY + 36}
              fill={pal.inkMuted}
              fontSize={11.5}
              fontStyle="italic"
            >
              α<tspan baselineShift="sub" fontSize={8.5}>ij</tspan> = softmax(q·k / τ√d
              <tspan baselineShift="sub" fontSize={8.5}>k</tspan>) · H = {focusEntropy.toFixed(2)} bits
            </text>

            {/* Interactive head switcher capsules right inside the monolith */}
            {HEAD_METAS.map((hm, idx) => {
              const col = theme === 'paper' ? hm.paperColor : hm.darkColor
              const isAct = hm.id === activeHead
              const hx = c3X + c3W - 196 + idx * 61
              return (
                <g
                  key={hm.id}
                  className="svg-head-pill"
                  transform={`translate(${hx}, ${topY + 7})`}
                  onClick={() => onSelectHead(hm.id)}
                >
                  <rect
                    width={56}
                    height={21}
                    rx={10.5}
                    fill={isAct ? col : pal.wellFill}
                    fillOpacity={isAct ? 0.22 : 0.7}
                    stroke={col}
                    strokeWidth={isAct ? 1.35 : 0.7}
                    opacity={isAct ? 1 : 0.65}
                  />
                  <text
                    x={28}
                    y={14}
                    textAnchor="middle"
                    fill={isAct ? col : pal.inkMuted}
                    fontSize={9.6}
                    fontWeight={isAct ? 600 : 400}
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    H{idx + 1}·{hm.role.slice(0, 3)}
                  </text>
                </g>
              )
            })}

            {/* Recessed dark optical bay for N×N Attention Matrix Heatmap */}
            <rect
              x={c3X + 14}
              y={topY + 48}
              width={254}
              height={226}
              rx={10}
              fill={pal.wellFill}
              stroke={pal.wellStroke}
            />

            {/* Column Key headers */}
            {trace.tokens.map((tok, j) => (
              <text
                key={`mh-col-${j}`}
                x={mhaMatLeft + j * mhaCell + mhaCell / 2}
                y={mhaMatTop - 7}
                textAnchor="middle"
                fill={j === effectiveFocus ? headColor : pal.inkSubtle}
                fontSize={n <= 6 ? 8.8 : 8}
                fontStyle="italic"
              >
                {tok.slice(0, 7)}
              </text>
            ))}

            {/* Matrix Rows & Luminous Jewel Cells */}
            {headTrace.weights.map((row, i) => (
              <g key={`mh-row-${i}`}>
                <text
                  x={mhaMatLeft - 7}
                  y={mhaMatTop + i * mhaCell + mhaCell / 2 + 3.5}
                  textAnchor="end"
                  fill={i === effectiveFocus ? pal.yellow : pal.inkMuted}
                  fontSize={n <= 6 ? 9.6 : 8.8}
                  fontWeight={i === effectiveFocus ? 600 : 400}
                  fontStyle="italic"
                >
                  {trace.tokens[i]!.slice(0, 7)}
                </text>
                {row.map((w, j) => {
                  const isMasked = trace.causal && j > i
                  const cx = mhaMatLeft + j * mhaCell
                  const cy = mhaMatTop + i * mhaCell
                  const hot = !isMasked && w >= 0.24
                  return (
                    <g
                      key={`mh-c-${i}-${j}`}
                      className="svg-matrix-cell"
                      onClick={() => onSelectToken(i)}
                      onMouseEnter={() => onHoverToken(i)}
                      onMouseLeave={() => onHoverToken(null)}
                    >
                      <rect
                        x={cx + 1.4}
                        y={cy + 1.4}
                        width={mhaCell - 2.8}
                        height={mhaCell - 2.8}
                        rx={4}
                        fill={isMasked ? pal.maskBg : probHeatColor(w, activeHead, theme)}
                        stroke={i === effectiveFocus ? headColor : pal.wellStroke}
                        strokeWidth={i === effectiveFocus ? 0.95 : 0.45}
                      />
                      {isMasked && (
                        <rect
                          x={cx + 1.4}
                          y={cy + 1.4}
                          width={mhaCell - 2.8}
                          height={mhaCell - 2.8}
                          rx={4}
                          fill="url(#causal-hatch)"
                        />
                      )}
                      <text
                        x={cx + mhaCell / 2}
                        y={cy + mhaCell / 2 + 3.2}
                        textAnchor="middle"
                        fill={
                          isMasked
                            ? pal.coral
                            : hot && theme === 'blackboard'
                              ? '#060A10'
                              : hot && theme === 'paper'
                                ? '#FFFFFF'
                                : pal.ink
                        }
                        fontSize={n <= 6 ? 9 : 8}
                        fontWeight={hot ? 600 : 400}
                        fontFamily="IBM Plex Mono, monospace"
                      >
                        {isMasked ? '·' : w.toFixed(2).replace(/^0/, '')}
                      </text>
                    </g>
                  )
                })}
              </g>
            ))}

            {/* Glowing gold border around focused query row */}
            <rect
              x={mhaMatLeft - 1}
              y={mhaMatTop + effectiveFocus * mhaCell - 1}
              width={mhaMatSize + 2}
              height={mhaCell + 2}
              rx={5}
              fill="none"
              stroke={pal.yellow}
              strokeWidth={1.6}
            />

            {/* Right sub-column inside Multi-Head Attention: Focused Query Softmax + Expand CTA */}
            <rect
              x={c3X + 276}
              y={topY + 48}
              width={96}
              height={226}
              rx={10}
              fill={pal.wellFill}
              stroke={pal.wellStroke}
            />
            <text
              x={c3X + 286}
              y={topY + 67}
              fill={pal.yellow}
              fontSize={11}
              fontWeight={600}
              fontStyle="italic"
            >
              row t<tspan baselineShift="sub" fontSize={8}>{effectiveFocus}</tspan> weights
            </text>
            {trace.tokens.map((tok, j) => {
              const w = focusWeights[j] ?? 0
              const isMasked = trace.causal && j > effectiveFocus
              const ry = topY + 80 + j * (148 / Math.max(5, n))
              return (
                <g key={`rowbar-${j}`}>
                  <text
                    x={c3X + 286}
                    y={ry + 7}
                    fill={isMasked ? pal.inkSubtle : j === effectiveFocus ? headColor : pal.inkMuted}
                    fontSize={9.2}
                    fontStyle="italic"
                  >
                    {tok.slice(0, 7)}
                  </text>
                  <text
                    x={c3X + 364}
                    y={ry + 7}
                    textAnchor="end"
                    fill={isMasked ? pal.coral : w >= 0.22 ? pal.yellow : pal.ink}
                    fontSize={8.8}
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {isMasked ? '−∞' : `${(w * 100).toFixed(0)}%`}
                  </text>
                  <rect x={c3X + 286} y={ry + 10.5} width={78} height={4.5} rx={2.25} fill={pal.barTrack} />
                  {!isMasked && (
                    <rect
                      x={c3X + 286}
                      y={ry + 10.5}
                      width={Math.max(2, w * 78)}
                      height={4.5}
                      rx={2.25}
                      fill={w >= 0.25 ? pal.yellow : headColor}
                    />
                  )}
                </g>
              )
            })}

            {/* Mask status pill inside right bay */}
            <text
              x={c3X + 324}
              y={topY + 264}
              textAnchor="middle"
              fill={trace.causal ? pal.coral : pal.cyan}
              fontSize={9}
              fontFamily="IBM Plex Mono, monospace"
            >
              {trace.causal ? 'CAUSAL MASK' : 'BI-DIR MASK'}
            </text>

            {/* Footer bar inside Multi-Head Attention */}
            <text
              x={c3X + 16}
              y={topY + 298}
              fill={pal.inkSubtle}
              fontSize={10}
              fontFamily="IBM Plex Mono, monospace"
            >
              3 heads · d_k=4 · concat → W_O
            </text>
            {!cinematic && (
              <g className="svg-macro-btn" onClick={onToggleExpand}>
                <rect
                  x={c3X + c3W - 134}
                  y={topY + 282}
                  width={120}
                  height={22}
                  rx={11}
                  fill={headColor}
                  fillOpacity={0.14}
                  stroke={headColor}
                  strokeWidth={0.9}
                />
                <text
                  x={c3X + c3W - 74}
                  y={topY + 296.5}
                  textAnchor="middle"
                  fill={headColor}
                  fontSize={10.5}
                  fontStyle="italic"
                >
                  Inspect Q/K/V DAG ↗
                </text>
              </g>
            )}
          </g>

          {/* 7. COL 4 TOP: Residual Add */}
          <g data-testid="card-residual-add">
            <GlassCard x={c4X} y={topY} w={c4W} h={134} accent={pal.gold} theme={theme} />
            <PortSocket cx={c4X} cy={topY + 70} accent={headColor} pal={pal} />
            <PortSocket cx={c4X + c4W / 2} cy={topY} accent={pal.gold} pal={pal} />
            <PortSocket cx={c4X + c4W / 2} cy={topY + 134} accent={pal.violet} pal={pal} />

            {/* Glowing Residual Sum badge */}
            <circle cx={c4X + c4W - 22} cy={topY + 22} r={10} fill={pal.gold} fillOpacity={0.18} stroke={pal.gold} strokeWidth={1.2} />
            <text x={c4X + c4W - 22} y={topY + 26.5} textAnchor="middle" fill={pal.yellow} fontSize={14} fontWeight={600}>
              +
            </text>

            <text x={c4X + 14} y={topY + 24} fill={pal.ink} fontSize={14.5} fontWeight={600}>
              Residual Add
            </text>
            <text x={c4X + 14} y={topY + 41} fill={pal.inkMuted} fontSize={12} fontStyle="italic">
              r<tspan baselineShift="sub" fontSize={8.5}>{effectiveFocus}</tspan> = x
              <tspan baselineShift="sub" fontSize={8.5}>{effectiveFocus}</tspan> + W
              <tspan baselineShift="sub" fontSize={8.5}>O</tspan>·z
              <tspan baselineShift="sub" fontSize={8.5}>{effectiveFocus}</tspan>
            </text>
            <rect
              x={c4X + 12}
              y={topY + 52}
              width={c4W - 24}
              height={54}
              rx={8}
              fill={pal.wellFill}
              stroke={pal.wellStroke}
            />
            <line
              x1={c4X + 18}
              y1={topY + 79}
              x2={c4X + c4W - 18}
              y2={topY + 79}
              stroke={pal.wellStroke}
              strokeWidth={1}
            />
            <g transform={`translate(${c4X + 20}, ${topY + 79})`}>
              {trace.residual[effectiveFocus]!.map((val, d) => {
                const bh = Math.max(2.5, Math.min(21, Math.abs(val) * 9.5))
                return (
                  <rect
                    key={d}
                    x={d * 13}
                    y={val >= 0 ? -bh : 0}
                    width={8.5}
                    height={bh}
                    rx={2.2}
                    fill={val >= 0 ? pal.gold : pal.cyan}
                    opacity={0.9}
                  />
                )
              })}
            </g>
            <text
              x={c4X + 14}
              y={topY + 122}
              fill={pal.inkSubtle}
              fontSize={9.6}
              fontFamily="IBM Plex Mono, monospace"
            >
              skip + multi-head stream
            </text>
          </g>

          {/* 8. COL 4 BOTTOM: SwiGLU FFN */}
          <g data-testid="card-swiglu-ffn">
            <GlassCard x={c4X} y={topY + 166} w={c4W} h={134} accent={pal.violet} theme={theme} />
            <PortSocket cx={c4X + c4W / 2} cy={topY + 166} accent={pal.violet} pal={pal} />
            <PortSocket cx={c4X + c4W} cy={topY + 234} accent={pal.gold} pal={pal} />

            <text x={c4X + 14} y={topY + 190} fill={pal.ink} fontSize={14.5} fontWeight={600}>
              SwiGLU FFN
            </text>
            <text x={c4X + 14} y={topY + 207} fill={pal.inkMuted} fontSize={11.8} fontStyle="italic">
              (SiLU(rW₁) ⊙ rW<tspan baselineShift="sub" fontSize={8.5}>g</tspan>) W₂
            </text>
            <rect
              x={c4X + 12}
              y={topY + 218}
              width={c4W - 24}
              height={54}
              rx={8}
              fill={pal.wellFill}
              stroke={pal.wellStroke}
            />
            <line
              x1={c4X + 18}
              y1={topY + 245}
              x2={c4X + c4W - 18}
              y2={topY + 245}
              stroke={pal.wellStroke}
              strokeWidth={1}
            />
            <g transform={`translate(${c4X + 20}, ${topY + 245})`}>
              {trace.swigluGate[effectiveFocus]!.map((val, d) => {
                const bh = Math.max(2.5, Math.min(21, Math.abs(val) * 10.5))
                return (
                  <rect
                    key={d}
                    x={d * 13}
                    y={val >= 0 ? -bh : 0}
                    width={8.5}
                    height={bh}
                    rx={2.2}
                    fill={val >= 0 ? pal.violet : pal.coral}
                    opacity={0.92}
                  />
                )
              })}
            </g>
            <text
              x={c4X + 14}
              y={topY + 288}
              fill={pal.inkSubtle}
              fontSize={9.6}
              fontFamily="IBM Plex Mono, monospace"
            >
              gated hidden h{effectiveFocus} ∈ ℝ¹²
            </text>
          </g>

          {/* 9. COL 5: LM Head / Softmax (Live Token Probability Sparkbars!) */}
          <g data-testid="card-lm-head">
            <GlassCard x={c5X} y={topY} w={c5W} h={300} r={16} accent={pal.gold} theme={theme} highlight />
            <PortSocket cx={c5X} cy={topY + 152} accent={pal.gold} pal={pal} />

            <text x={c5X + 16} y={topY + 25} fill={pal.ink} fontSize={15} fontWeight={600}>
              LM Head / Softmax
            </text>
            <text x={c5X + 16} y={topY + 43} fill={pal.inkMuted} fontSize={12} fontStyle="italic">
              p(next | context) · τ = {trace.temperature.toFixed(2)}
            </text>

            {/* Recessed dark optical bay for top-5 next-token probability sparkbars */}
            <rect
              x={c5X + 12}
              y={topY + 56}
              width={c5W - 24}
              height={186}
              rx={10}
              fill={pal.wellFill}
              stroke={pal.wellStroke}
            />

            {trace.nextTokens.map((item, idx) => {
              const ry = topY + 72 + idx * 34
              const isTop = idx === 0
              const barW = Math.max(4, item.prob * (c5W - 56))
              return (
                <g key={item.token} data-testid={`next-prob-${idx}`}>
                  <text
                    x={c5X + 22}
                    y={ry + 6}
                    fill={isTop ? pal.yellow : pal.ink}
                    fontSize={isTop ? 14 : 13}
                    fontWeight={isTop ? 600 : 400}
                    fontStyle="italic"
                  >
                    {item.token}
                  </text>
                  <text
                    x={c5X + c5W - 22}
                    y={ry + 6}
                    textAnchor="end"
                    fill={isTop ? pal.yellow : pal.inkMuted}
                    fontSize={11}
                    fontWeight={isTop ? 600 : 400}
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {(item.prob * 100).toFixed(1)}%
                  </text>
                  <rect
                    x={c5X + 22}
                    y={ry + 12}
                    width={c5W - 44}
                    height={7.5}
                    rx={3.75}
                    fill={pal.barTrack}
                  />
                  <rect
                    x={c5X + 22}
                    y={ry + 12}
                    width={barW}
                    height={7.5}
                    rx={3.75}
                    fill={isTop ? 'url(#prob-bar-gold)' : 'url(#prob-bar-cyan)'}
                    opacity={isTop ? 1 : 0.78}
                  />
                </g>
              )
            })}

            {/* Glowing top-1 argmax prediction callout */}
            <rect
              x={c5X + 14}
              y={topY + 254}
              width={c5W - 28}
              height={32}
              rx={9}
              fill={pal.gold}
              fillOpacity={theme === 'paper' ? 0.14 : 0.12}
              stroke={pal.gold}
              strokeWidth={1}
              strokeOpacity={0.62}
            />
            <text
              x={c5X + 24}
              y={topY + 274}
              fill={pal.inkMuted}
              fontSize={10}
              fontFamily="IBM Plex Mono, monospace"
            >
              argmax →
            </text>
            <text
              x={c5X + c5W - 24}
              y={topY + 274.5}
              textAnchor="end"
              fill={pal.yellow}
              fontSize={14}
              fontWeight={600}
              fontStyle="italic"
            >
              “{trace.nextTokens[0]?.token ?? '—'}” ({((trace.nextTokens[0]?.prob ?? 0) * 100).toFixed(1)}%)
            </text>
          </g>

          {/* 10. LOWER ATTENTION ARC CATHEDRAL (Multi-Head Weighted Light Beams) */}
          {/* Delicate companion-head silk threads so all 3 heads shimmer simultaneously */}
          <g opacity={theme === 'paper' ? 0.28 : 0.34}>
            {HEAD_METAS.map((hm) => {
              if (hm.id === activeHead) return null
              const otherCol = theme === 'paper' ? hm.paperColor : hm.darkColor
              const otherRow = trace.heads[hm.id].weights[effectiveFocus]!
              return otherRow.map((w, j) => {
                if (w < 0.14 || j === effectiveFocus) return null
                const x1 = tokenCenters[j]!
                const x2 = focusCx
                const span = Math.abs(effectiveFocus - j)
                const ctrlY = Math.max(topY + 328, tokenY - 58 - span * 32 + (hm.id === 1 ? -14 : 12))
                const d = `M ${x1.toFixed(1)} ${(tokenY - 4).toFixed(1)} C ${x1.toFixed(1)} ${ctrlY.toFixed(1)}, ${x2.toFixed(1)} ${ctrlY.toFixed(1)}, ${x2.toFixed(1)} ${(tokenY - 4).toFixed(1)}`
                return (
                  <path
                    key={`whisper-${hm.id}-${j}`}
                    d={d}
                    fill="none"
                    stroke={otherCol}
                    strokeWidth={1.0 + w * 2.8}
                    strokeDasharray="5 5"
                  />
                )
              })
            })}
          </g>

          {/* Primary Active Head Luminous Weighted Attention Arcs + ShowPassingFlash Pulses */}
          <g data-testid="attention-arcs">
            {focusWeights.map((w, j) => {
              if (w < 0.015) return null
              const x1 = tokenCenters[j]!
              const x2 = focusCx
              const isSelf = j === effectiveFocus
              const span = Math.abs(effectiveFocus - j)
              const startY = tokenY - 4
              const ctrlY = isSelf ? tokenY - 94 : Math.max(topY + 318, tokenY - 58 - span * 34)
              const d = isSelf
                ? `M ${(x1 - 24).toFixed(1)} ${startY.toFixed(1)} C ${(x1 - 54).toFixed(1)} ${ctrlY.toFixed(1)}, ${(x1 + 54).toFixed(1)} ${ctrlY.toFixed(1)}, ${(x1 + 24).toFixed(1)} ${startY.toFixed(1)}`
                : `M ${x1.toFixed(1)} ${startY.toFixed(1)} C ${x1.toFixed(1)} ${ctrlY.toFixed(1)}, ${x2.toFixed(1)} ${ctrlY.toFixed(1)}, ${x2.toFixed(1)} ${startY.toFixed(1)}`
              const pillT = isSelf ? 0.5 : span <= 1 ? 0.5 : j % 2 === 0 ? 0.44 : 0.56
              const [labelX, labelY] = isSelf
                ? evalCubic2D(x1 - 24, startY, x1 - 54, ctrlY, x1 + 54, ctrlY, x1 + 24, startY, 0.5)
                : evalCubic2D(x1, startY, x1, ctrlY, x2, ctrlY, x2, startY, pillT)
              const strokeW = 1.45 + w * 7.4
              return (
                <g key={`arc-${j}`}>
                  {/* Wide bloom halo */}
                  <path
                    d={d}
                    fill="none"
                    stroke={headColor}
                    strokeWidth={strokeW * 2.25}
                    strokeLinecap="round"
                    opacity={w * 0.28}
                    filter="url(#soft-glow)"
                  />
                  {/* Luminous weighted attention filament */}
                  <path
                    d={d}
                    fill="none"
                    stroke={headColor}
                    strokeWidth={strokeW}
                    strokeLinecap="round"
                    opacity={0.32 + w * 0.68}
                    filter={w > 0.2 ? 'url(#arc-glow)' : undefined}
                  />
                  {/* Traveling directional ShowPassingFlash pulse */}
                  {w >= 0.07 && (
                    <path
                      d={d}
                      fill="none"
                      stroke={pal.yellow}
                      strokeWidth={Math.max(1.85, strokeW * 0.5)}
                      strokeLinecap="round"
                      strokeDasharray="18 180"
                      strokeDashoffset={flashOffset - j * 33}
                      opacity={0.96}
                    />
                  )}
                  {/* Smoked-glass weight knockout badge locked exactly onto the Bezier centerline */}
                  {w >= 0.06 && (
                    <g transform={`translate(${labelX.toFixed(1)}, ${labelY.toFixed(1)})`}>
                      <rect
                        x={-23}
                        y={-10.5}
                        width={46}
                        height={21}
                        rx={10.5}
                        fill={pal.pillBg}
                        stroke={w >= 0.24 ? pal.yellow : headColor}
                        strokeWidth={w >= 0.24 ? 1.4 : 0.95}
                        opacity={0.97}
                      />
                      <text
                        x={0}
                        y={3.5}
                        textAnchor="middle"
                        fill={w >= 0.24 ? pal.yellow : headColor}
                        fontSize={11}
                        fontWeight={w >= 0.24 ? 600 : 400}
                        fontFamily="IBM Plex Mono, monospace"
                      >
                        {w.toFixed(2)}
                      </text>
                    </g>
                  )}
                </g>
              )
            })}
          </g>
        </g>
      )}

      {/* =================================================================== */}
      {/* STATE B: EXPANDED DEEP Q/K/V COMPUTATION DAG (expandT -> 1)         */}
      {/* =================================================================== */}
      {expandedAlpha > 0.01 && (
        <g opacity={expandedAlpha} data-testid="expanded-qkv-dag">
          <GlassCard
            x={42}
            y={expTop}
            w={1356}
            h={452}
            r={18}
            accent={headColor}
            theme={theme}
          />
          <text x={66} y={expTop + 28} fill={pal.ink} fontSize={15.5} fontWeight={600}>
            Deep Head Inspection — {headMeta.name} ·{' '}
            <tspan fill={headColor} fontStyle="italic">
              {headMeta.role}
            </tspan>
          </text>
          <text
            x={1374}
            y={expTop + 28}
            textAnchor="end"
            fill={pal.inkMuted}
            fontSize={12}
            fontFamily="IBM Plex Mono, monospace"
          >
            query t{effectiveFocus} (“{focusToken}”) · τ = {trace.temperature.toFixed(2)} ·{' '}
            {trace.causal ? 'causal mask' : 'bidirectional'}
          </text>

          {/* Focus tether */}
          <path
            d={`M ${focusCx.toFixed(1)} ${(tokenY - 8).toFixed(1)} C ${focusCx.toFixed(1)} ${(expTop + 478).toFixed(1)}, 137 ${(expTop + 478).toFixed(1)}, 137 ${(expTop + 272).toFixed(1)}`}
            fill="none"
            stroke={headColor}
            strokeWidth={1.6}
            strokeDasharray="4 4"
            opacity={0.55}
          />

          {/* Internal Q/K/V DAG Wires */}
          {[
            { d: cubicPath(204, expTop + 210, 250, expTop + 98), c: pal.cyan, off: 0 },
            { d: cubicPath(204, expTop + 210, 250, expTop + 210), c: pal.gold, off: 24 },
            { d: cubicPath(204, expTop + 210, 250, expTop + 322), c: pal.emerald, off: 48 },
            { d: cubicPath(402, expTop + 98, 456, expTop + 126), c: pal.cyan, off: 72 },
            { d: cubicPath(402, expTop + 210, 456, expTop + 210), c: pal.gold, off: 96 },
            { d: cubicPath(724, expTop + 114, 776, expTop + 99), c: headColor, off: 120 },
            { d: `M 854 ${expTop + 146} L 854 ${expTop + 170}`, c: trace.causal ? pal.coral : pal.cyan, off: 138 },
            { d: cubicPath(932, expTop + 240, 984, expTop + 222), c: pal.yellow, off: 158 },
            {
              d: `M 402 ${expTop + 322} C 446 ${expTop + 322}, 442 ${expTop + 408}, 520 ${expTop + 408} L 892 ${expTop + 408} C 950 ${expTop + 408}, 944 ${expTop + 270}, 984 ${expTop + 270}`,
              c: pal.emerald,
              off: 112,
            },
            { d: cubicPath(1146, expTop + 222, 1196, expTop + 130), c: pal.violet, off: 182 },
            { d: `M 1284 ${expTop + 186} L 1284 ${expTop + 218}`, c: pal.gold, off: 204 },
          ].map((edge, idx) => (
            <Fragment key={idx}>
              <SignalWire
                d={edge.d}
                color={edge.c}
                sparkColor={pal.yellow}
                width={1.75}
                opacity={0.72}
                flashOffset={flashOffset - edge.off}
              />
            </Fragment>
          ))}

          {/* COL 1: Embed + RMSNorm */}
          <g>
            <GlassCard x={70} y={expTop + 148} w={134} h={124} accent={pal.cyan} theme={theme} />
            <text x={82} y={expTop + 170} fill={pal.ink} fontSize={14} fontWeight={600}>
              RMSNorm(<tspan fontStyle="italic">X</tspan>)
            </text>
            <text x={82} y={expTop + 187} fill={headColor} fontSize={12} fontStyle="italic">
              x̂<tspan baselineShift="sub" fontSize={9}>{effectiveFocus}</tspan> (“{focusToken}”)
            </text>
            <g transform={`translate(82, ${expTop + 200})`}>
              {trace.rmsNormOut[effectiveFocus]!.map((val, d) => {
                const bh = Math.max(4, Math.min(42, Math.abs(val) * 22))
                return (
                  <rect
                    key={d}
                    x={d * 9.2}
                    y={44 - bh}
                    width={6.6}
                    height={bh}
                    rx={2}
                    fill={d < 4 ? pal.cyan : d < 8 ? pal.gold : pal.violet}
                    opacity={0.9}
                  />
                )
              })}
            </g>
            <text x={82} y={expTop + 260} fill={pal.inkSubtle} fontSize={9.6} fontFamily="IBM Plex Mono, monospace">
              ℝ¹² · σ={rmsVal.toFixed(2)}
            </text>
          </g>

          {/* COL 2: W_Q, W_K, W_V */}
          {[
            { y: expTop + 52, title: 'W_Q → q', c: pal.cyan, vals: headTrace.Q[effectiveFocus]! },
            { y: expTop + 164, title: 'W_K → k', c: pal.gold, vals: headTrace.K[effectiveFocus]! },
            { y: expTop + 276, title: 'W_V → v', c: pal.emerald, vals: headTrace.V[effectiveFocus]! },
          ].map((p) => (
            <g key={p.title}>
              <GlassCard x={250} y={p.y} w={152} h={92} accent={p.c} theme={theme} />
              <text x={262} y={p.y + 20} fill={p.c} fontSize={13} fontWeight={600} fontStyle="italic">
                {p.title}
                <tspan baselineShift="sub" fontSize={9}>{effectiveFocus}</tspan>
              </text>
              <VectorBars x={262} y={p.y + 30} w={128} values={p.vals} color={p.c} pal={pal} rowH={13.5} />
            </g>
          ))}

          {/* COL 3: Live Scaled Dot-Product Scores Q K^T / (tau sqrt(d_k)) */}
          <g data-testid="qkt-heatmap-node">
            <GlassCard x={456} y={expTop + 52} w={268} h={270} accent={headColor} theme={theme} highlight />
            <text x={470} y={expTop + 74} fill={pal.ink} fontSize={14} fontWeight={600} fontStyle="italic">
              Q Kᵀ / (τ√d<tspan baselineShift="sub" fontSize={10}>k</tspan>)
            </text>
            <text x={712} y={expTop + 74} textAnchor="end" fill={pal.inkSubtle} fontSize={10} fontFamily="IBM Plex Mono, monospace">
              {n}×{n} raw logits
            </text>
            {trace.tokens.map((tok, j) => (
              <text
                key={`ech-${j}`}
                x={expMatLeft + j * expCell + expCell / 2}
                y={expMatTop - 6}
                textAnchor="middle"
                fill={j === effectiveFocus ? headColor : pal.inkMuted}
                fontSize={8.8}
                fontStyle="italic"
              >
                {tok.slice(0, 7)}
              </text>
            ))}
            {headTrace.maskedScores.map((row, i) => (
              <g key={`emr-${i}`}>
                <text
                  x={expMatLeft - 6}
                  y={expMatTop + i * expCell + expCell / 2 + 3.5}
                  textAnchor="end"
                  fill={i === effectiveFocus ? pal.yellow : pal.inkMuted}
                  fontSize={9.4}
                  fontWeight={i === effectiveFocus ? 600 : 400}
                  fontStyle="italic"
                >
                  {trace.tokens[i]!.slice(0, 7)}
                </text>
                {row.map((score, j) => {
                  const isMasked = !Number.isFinite(score)
                  const cx = expMatLeft + j * expCell
                  const cy = expMatTop + i * expCell
                  const scoreNorm = Math.max(0, Math.min(1, (score + 0.5) / 2.6))
                  const hot = !isMasked && scoreNorm > 0.62
                  return (
                    <g key={`emc-${i}-${j}`} className="svg-matrix-cell" onClick={() => onSelectToken(i)}>
                      <rect
                        x={cx + 1.4}
                        y={cy + 1.4}
                        width={expCell - 2.8}
                        height={expCell - 2.8}
                        rx={4}
                        fill={isMasked ? pal.maskBg : scoreHeatColor(score, activeHead, theme)}
                        stroke={i === effectiveFocus ? headColor : pal.wellStroke}
                        strokeWidth={i === effectiveFocus ? 0.95 : 0.45}
                      />
                      {isMasked && (
                        <rect
                          x={cx + 1.4}
                          y={cy + 1.4}
                          width={expCell - 2.8}
                          height={expCell - 2.8}
                          rx={4}
                          fill="url(#causal-hatch)"
                        />
                      )}
                      <text
                        x={cx + expCell / 2}
                        y={cy + expCell / 2 + 3.2}
                        textAnchor="middle"
                        fill={
                          isMasked
                            ? pal.coral
                            : hot && theme === 'blackboard'
                              ? '#060A10'
                              : hot && theme === 'paper'
                                ? '#FFFFFF'
                                : pal.ink
                        }
                        fontSize={8.8}
                        fontWeight={hot ? 600 : 400}
                        fontFamily="IBM Plex Mono, monospace"
                      >
                        {isMasked ? '−∞' : score.toFixed(1)}
                      </text>
                    </g>
                  )
                })}
              </g>
            ))}
            <rect
              x={expMatLeft - 1}
              y={expMatTop + effectiveFocus * expCell - 1}
              width={expMatSize + 2}
              height={expCell + 2}
              rx={5}
              fill="none"
              stroke={pal.yellow}
              strokeWidth={1.5}
            />
          </g>

          {/* COL 4 TOP: Causal Mask */}
          <g>
            <GlassCard x={776} y={expTop + 52} w={156} h={94} accent={trace.causal ? pal.coral : pal.cyan} theme={theme} />
            <text x={788} y={expTop + 74} fill={pal.ink} fontSize={13.5} fontWeight={600}>
              Causal Mask
            </text>
            <text
              x={788}
              y={expTop + 92}
              fill={trace.causal ? pal.coral : pal.cyan}
              fontSize={10.5}
              fontFamily="IBM Plex Mono, monospace"
            >
              {trace.causal ? 'Mᵢⱼ = −∞ (j > i)' : 'Mᵢⱼ = 0 (Bi-Dir)'}
            </text>
            <g transform={`translate(788, ${expTop + 102})`}>
              {[0, 1, 2, 3, 4].map((r) =>
                [0, 1, 2, 3, 4].map((c) => {
                  const blocked = trace.causal && c > r
                  return (
                    <rect
                      key={`${r}-${c}`}
                      x={c * 8}
                      y={r * 6.5}
                      width={6}
                      height={4.8}
                      rx={1.2}
                      fill={blocked ? pal.coral : pal.cyan}
                      opacity={blocked ? 0.58 : 0.78}
                    />
                  )
                }),
              )}
              <text x={52} y={22} fill={pal.inkMuted} fontSize={11} fontStyle="italic">
                {trace.causal ? 'Autoregressive' : 'Full context'}
              </text>
            </g>
          </g>

          {/* COL 4 BOTTOM: softmax(.) */}
          <g>
            <GlassCard x={776} y={expTop + 170} w={156} h={152} accent={pal.yellow} theme={theme} />
            <text x={788} y={expTop + 192} fill={pal.yellow} fontSize={13.5} fontWeight={600} fontStyle="italic">
              softmax(·)
            </text>
            <text x={920} y={expTop + 192} textAnchor="end" fill={pal.inkSubtle} fontSize={10} fontFamily="IBM Plex Mono, monospace">
              H={focusEntropy.toFixed(2)}
            </text>
            {trace.tokens.map((tok, j) => {
              const w = focusWeights[j]!
              const ry = expTop + 204 + j * (108 / Math.max(4, n))
              return (
                <g key={`esm-${j}`}>
                  <text x={788} y={ry + 7} fill={pal.inkMuted} fontSize={10} fontStyle="italic">
                    {tok.slice(0, 5)}
                  </text>
                  <rect x={830} y={ry + 1} width={60} height={6} rx={3} fill={pal.barTrack} />
                  <rect x={830} y={ry + 1} width={Math.max(1, w * 60)} height={6} rx={3} fill={headColor} />
                  <text x={922} y={ry + 7.5} textAnchor="end" fill={pal.ink} fontSize={9.5} fontFamily="IBM Plex Mono, monospace">
                    {w.toFixed(2)}
                  </text>
                </g>
              )
            })}
          </g>

          {/* COL 5: Context Vector Sum */}
          <g>
            <GlassCard x={984} y={expTop + 164} w={162} h={146} accent={pal.emerald} theme={theme} />
            <text x={996} y={expTop + 187} fill={pal.ink} fontSize={14} fontWeight={600} fontStyle="italic">
              Σ α<tspan baselineShift="sub" fontSize={9.5}>ij</tspan> v
              <tspan baselineShift="sub" fontSize={9.5}>j</tspan>
            </text>
            <text x={996} y={expTop + 204} fill={pal.inkMuted} fontSize={11.5} fontStyle="italic">
              Head output z<tspan baselineShift="sub" fontSize={9}>{effectiveFocus}</tspan> ∈ ℝ⁴
            </text>
            <VectorBars x={996} y={expTop + 218} w={138} values={headTrace.context[effectiveFocus]!} color={pal.emerald} pal={pal} rowH={14} />
          </g>

          {/* COL 6 TOP: SwiGLU FFN */}
          <g>
            <GlassCard x={1196} y={expTop + 74} w={176} h={112} accent={pal.violet} theme={theme} />
            <text x={1208} y={expTop + 96} fill={pal.ink} fontSize={13.5} fontWeight={600}>
              Residual + SwiGLU
            </text>
            <text x={1208} y={expTop + 113} fill={pal.inkMuted} fontSize={11.5} fontStyle="italic">
              SiLU(rW₁) ⊙ rW<tspan baselineShift="sub" fontSize={8.5}>g</tspan>
            </text>
            <g transform={`translate(1208, ${expTop + 126})`}>
              {trace.swigluGate[effectiveFocus]!.map((val, d) => {
                const bh = Math.max(3, Math.min(34, Math.abs(val) * 18))
                return (
                  <rect
                    key={d}
                    x={d * 12.6}
                    y={36 - bh}
                    width={9}
                    height={bh}
                    rx={2}
                    fill={val >= 0 ? pal.violet : pal.coral}
                    opacity={0.9}
                  />
                )
              })}
            </g>
          </g>

          {/* COL 6 BOTTOM: LM Head */}
          <g>
            <GlassCard x={1196} y={expTop + 218} w={176} h={112} accent={pal.gold} theme={theme} />
            <text x={1208} y={expTop + 240} fill={pal.ink} fontSize={13.5} fontWeight={600}>
              LM Head / Softmax
            </text>
            {trace.nextTokens.slice(0, 3).map((nt, idx) => (
              <g key={nt.token} transform={`translate(1208, ${expTop + 254 + idx * 23})`}>
                <text x={0} y={11} fill={pal.ink} fontSize={12} fontStyle="italic">
                  {nt.token}
                </text>
                <rect x={58} y={3} width={56} height={6} rx={3} fill={pal.barTrack} />
                <rect x={58} y={3} width={Math.max(2, nt.prob * 56)} height={6} rx={3} fill={idx === 0 ? pal.gold : pal.cyan} />
                <text x={152} y={11} textAnchor="end" fill={pal.inkMuted} fontSize={10.5} fontFamily="IBM Plex Mono, monospace">
                  {(nt.prob * 100).toFixed(0)}%
                </text>
              </g>
            ))}
          </g>
        </g>
      )}

      {/* =================================================================== */}
      {/* SHARED INTERACTIVE SMOKED-GLASS TOKEN ROW (HOVER + CLICK LIVE)      */}
      {/* =================================================================== */}
      <g data-testid="token-row">
        {trace.tokens.map((tok, i) => {
          const cx = tokenCenters[i]!
          const x = cx - tokenW / 2
          const isFocused = i === effectiveFocus
          const attendedWeight = focusWeights[i] ?? 0
          const isFutureMasked = trace.causal && i > effectiveFocus
          const cardAccent = isFocused
            ? pal.yellow
            : isFutureMasked
              ? pal.coral
              : attendedWeight >= 0.18
                ? headColor
                : pal.cardBorder

          return (
            <g
              key={`${tok}-${i}`}
              className="svg-token-group"
              data-testid={`token-${i}`}
              onClick={() => onSelectToken(i)}
              onMouseEnter={() => onHoverToken(i)}
              onMouseLeave={() => onHoverToken(null)}
            >
              {/* Soft optical underglow beneath attended/focused token plinths */}
              {(isFocused || attendedWeight >= 0.2) && (
                <ellipse
                  cx={cx}
                  cy={tokenY + 62}
                  rx={tokenW * 0.42}
                  ry={7}
                  fill={isFocused ? pal.yellow : headColor}
                  opacity={isFocused ? 0.26 : attendedWeight * 0.28}
                  filter="url(#soft-glow)"
                />
              )}

              {/* Focused outer precision halo */}
              {isFocused && (
                <rect
                  x={x - 4.5}
                  y={tokenY - 4.5}
                  width={tokenW + 9}
                  height={69}
                  rx={16}
                  fill="none"
                  stroke={pal.yellow}
                  strokeWidth={1.5}
                  opacity={0.55}
                />
              )}

              <g opacity={isFutureMasked ? 0.58 : 1}>
                <GlassCard
                  x={x}
                  y={tokenY}
                  w={tokenW}
                  h={60}
                  r={13}
                  accent={cardAccent}
                  theme={theme}
                  highlight={isFocused || attendedWeight >= 0.22}
                />
              </g>

              {/* Top attention port socket */}
              <PortSocket
                cx={cx}
                cy={tokenY}
                accent={isFocused ? pal.yellow : isFutureMasked ? pal.coral : headColor}
                pal={pal}
              />

              {/* Serif token label */}
              <text
                x={cx}
                y={tokenY + 30}
                textAnchor="middle"
                fill={isFocused ? pal.yellow : isFutureMasked ? pal.inkMuted : pal.ink}
                fontSize={17.5}
                fontWeight={isFocused ? 600 : 500}
                fontStyle="italic"
              >
                {tok}
              </text>

              {/* Micro 8-channel embedding barcode */}
              <g transform={`translate(${x + 18}, ${tokenY + 42})`}>
                {trace.embeddings[i]!.slice(0, 8).map((ev, d) => {
                  const bw = (tokenW - 36) / 8 - 2
                  const norm = Math.max(0.18, Math.min(1, Math.abs(ev) / 1.45))
                  return (
                    <rect
                      key={d}
                      x={d * (bw + 2)}
                      y={0}
                      width={bw}
                      height={5}
                      rx={1.5}
                      fill={ev >= 0 ? (isFocused ? pal.yellow : headColor) : pal.coral}
                      opacity={0.28 + norm * 0.68}
                    />
                  )
                })}
              </g>

              {/* Live index + exact incoming attention weight beneath plinth */}
              <text
                x={cx}
                y={tokenY + 76}
                textAnchor="middle"
                fill={
                  isFocused
                    ? pal.yellow
                    : isFutureMasked
                      ? pal.coral
                      : attendedWeight >= 0.2
                        ? headColor
                        : pal.inkSubtle
                }
                fontSize={11}
                fontWeight={isFocused || attendedWeight >= 0.25 ? 500 : 400}
                fontFamily="IBM Plex Mono, monospace"
              >
                {isFocused
                  ? `t${i} · query`
                  : isFutureMasked
                    ? `t${i} · masked`
                    : `t${i} · α=${attendedWeight.toFixed(2)}`}
              </text>
            </g>
          )
        })}
      </g>
    </svg>
  )
}
