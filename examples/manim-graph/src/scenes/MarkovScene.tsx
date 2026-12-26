import { useMemo } from 'react'
import {
  IndicateRing,
  KnockoutPill,
  MathSymbol,
  PassingFlash,
} from '../components/ManimPrimitives.tsx'
import {
  labelZoomOpacity,
  manimSmooth,
  quadPoint,
  staggeredSmooth,
  type ManimTokens,
} from '../math/manim.ts'

export interface MarkovNodeState {
  readonly id: string
  readonly idx: number
  readonly name: string
  readonly x: number
  readonly y: number
}

export const INITIAL_MARKOV_NODES: readonly MarkovNodeState[] = [
  { id: 's0', idx: 0, name: 'Explore', x: 265, y: 375 },
  { id: 's1', idx: 1, name: 'Verify', x: 525, y: 175 },
  { id: 's2', idx: 2, name: 'Commit', x: 925, y: 215 },
  { id: 's3', idx: 3, name: 'Idle', x: 955, y: 525 },
  { id: 's4', idx: 4, name: 'Retry', x: 530, y: 575 },
]

export const INITIAL_MARKOV_MATRIX: readonly number[] = [
  // S0 Explore -> S0, S1, S2, S3, S4
  0.14, 0.58, 0.00, 0.00, 0.28,
  // S1 Verify  -> S0, S1, S2, S3, S4
  0.16, 0.12, 0.52, 0.00, 0.20,
  // S2 Commit  -> S0, S1, S2, S3, S4
  0.00, 0.18, 0.24, 0.58, 0.00,
  // S3 Idle    -> S0, S1, S2, S3, S4
  0.46, 0.00, 0.18, 0.36, 0.00,
  // S4 Retry   -> S0, S1, S2, S3, S4
  0.42, 0.38, 0.00, 0.00, 0.20,
]

interface MarkovSceneProps {
  readonly nodes: readonly MarkovNodeState[]
  readonly matrix: Float64Array
  readonly stationary: Float64Array | null
  readonly empirical: Float64Array | null
  readonly l1Residual: number | null
  readonly tokens: ManimTokens
  readonly isPaper: boolean
  readonly zoom: number
  readonly revealT: number
  readonly nowS: number
  readonly indicate: { readonly id: string; readonly startS: number } | null
  readonly onNudgeEdge: (row: number, col: number) => void
  readonly onNodePointerDown: (e: React.PointerEvent<SVGGElement>, id: string) => void
}

export function MarkovScene(props: MarkovSceneProps) {
  const {
    nodes,
    matrix,
    stationary,
    empirical,
    l1Residual,
    tokens,
    isPaper,
    zoom,
    revealT,
    nowS,
    indicate,
    onNudgeEdge,
    onNodePointerDown,
  } = props

  const n = nodes.length
  const pillOp = labelZoomOpacity(zoom)
  const paletteCycle = [tokens.blue, tokens.teal, tokens.green, tokens.gold, tokens.purple]

  const center = useMemo(() => {
    let cx = 0
    let cy = 0
    for (const nd of nodes) {
      cx += nd.x
      cy += nd.y
    }
    return { x: cx / Math.max(1, n), y: cy / Math.max(1, n) }
  }, [n, nodes])

  const radii = useMemo(() => {
    return nodes.map((nd) => {
      const pi = stationary?.[nd.idx] ?? 1 / Math.max(1, n)
      return 34 + Math.sqrt(Math.max(0, pi)) * 52
    })
  }, [n, nodes, stationary])

  // Build curved bidirectional quadratic arcs & serene outer self-loops.
  const edges = useMemo(() => {
    const out: {
      readonly key: string
      readonly row: number
      readonly col: number
      readonly prob: number
      readonly flux: number
      readonly d: string
      readonly lx: number
      readonly ly: number
      readonly isSelf: boolean
    }[] = []

    for (let r = 0; r < n; r++) {
      const src = nodes[r]!
      const srcR = radii[r] ?? 44
      const pi = stationary?.[r] ?? 0.2
      for (let c = 0; c < n; c++) {
        const prob = matrix[r * n + c] ?? 0
        if (prob <= 0.008) continue
        const flux = pi * prob
        if (r === c) {
          const ox = src.x - center.x
          const oy = src.y - center.y
          const olen = Math.hypot(ox, oy) || 1
          const nx = ox / olen
          const ny = oy / olen
          const px = -ny
          const py = nx
          const a0x = src.x + (nx * 0.82 - px * 0.56) * (srcR + 2)
          const a0y = src.y + (ny * 0.82 - py * 0.56) * (srcR + 2)
          const a1x = src.x + (nx * 0.82 + px * 0.56) * (srcR + 4)
          const a1y = src.y + (ny * 0.82 + py * 0.56) * (srcR + 4)
          const bulge = srcR + 58
          const c1x = src.x + (nx * bulge - px * 42)
          const c1y = src.y + (ny * bulge - py * 42)
          const c2x = src.x + (nx * bulge + px * 42)
          const c2y = src.y + (ny * bulge + py * 42)
          const d = `M ${a0x.toFixed(1)} ${a0y.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${a1x.toFixed(1)} ${a1y.toFixed(1)}`
          const lx = src.x + nx * (srcR + 52)
          const ly = src.y + ny * (srcR + 52)
          out.push({ key: `${r}-${c}`, row: r, col: c, prob, flux, d, lx, ly, isSelf: true })
        } else {
          const dst = nodes[c]!
          const dstR = radii[c] ?? 44
          const dx = dst.x - src.x
          const dy = dst.y - src.y
          const dist = Math.hypot(dx, dy) || 1
          const ux = dx / dist
          const uy = dy / dist
          const px = -uy
          const py = ux
          const hasRev = (matrix[c * n + r] ?? 0) > 0.008
          const bend = hasRev ? Math.min(72, Math.max(42, dist * 0.19)) : Math.min(44, dist * 0.11)
          const mx = (src.x + dst.x) * 0.5 + px * bend
          const my = (src.y + dst.y) * 0.5 + py * bend

          const sdx = mx - src.x
          const sdy = my - src.y
          const sl = Math.hypot(sdx, sdy) || 1
          const x0 = src.x + (sdx / sl) * (srcR + 3)
          const y0 = src.y + (sdy / sl) * (srcR + 3)

          const edx = dst.x - mx
          const edy = dst.y - my
          const el = Math.hypot(edx, edy) || 1
          const x1 = dst.x - (edx / el) * (dstR + 9)
          const y1 = dst.y - (edy / el) * (dstR + 9)

          const d = `M ${x0.toFixed(1)} ${y0.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`
          const [lx, ly] = quadPoint(0.5, x0, y0, mx, my, x1, y1)
          out.push({ key: `${r}-${c}`, row: r, col: c, prob, flux, d, lx, ly, isSelf: false })
        }
      }
    }
    return out
  }, [center.x, center.y, matrix, n, nodes, radii, stationary])

  return (
    <g>
      {/* Clean mathematical header equation */}
      <text
        x={640}
        y={58}
        textAnchor="middle"
        fill={tokens.inkMuted}
        opacity={staggeredSmooth(revealT, 0, 0.35)}
        fontFamily='"STIX Two Text", "CMU Serif", Georgia, serif'
        fontStyle="italic"
        fontSize={19}
        style={{ userSelect: 'none' }}
      >
        π P = π ,{'  '}∑ π
        <tspan baselineShift="sub" fontSize="0.65em" fontStyle="normal">
          i
        </tspan>
        {' = 1'}
        {l1Residual !== null && (
          <tspan
            dx="18"
            fontFamily='"IBM Plex Mono", monospace'
            fontStyle="normal"
            fontSize={12.5}
            fill={tokens.green}
          >
            ‖πP − π‖₁ = {l1Residual.toExponential(1)}
          </tspan>
        )}
      </text>

      {/* Curved Stochastic Transitions + ShowPassingFlash (pills rendered in dedicated top layer!) */}
      {edges.map((e, idx) => {
        const drawP = staggeredSmooth(revealT, 0.16 + (idx % 6) * 0.04, 0.48)
        const srcColor = paletteCycle[e.row % paletteCycle.length] ?? tokens.blue
        const strokeW = 1.25 + Math.min(3.4, e.flux * 13)
        const period = Math.max(1.3, 2.7 - e.prob * 1.4)
        const phase = ((nowS + idx * 0.43) % period) / 0.92
        const flashP = phase >= 0 && phase <= 1 ? manimSmooth(phase) : 0

        return (
          <g key={e.key}>
            <path
              d={e.d}
              fill="none"
              stroke={srcColor}
              strokeWidth={strokeW}
              strokeOpacity={0.34 + Math.min(0.48, e.prob * 0.65)}
              markerEnd="url(#manim-arrow)"
              pathLength={1}
              strokeDasharray="1"
              strokeDashoffset={1 - drawP}
            />
            {drawP >= 0.98 && flashP > 0 && (
              <PassingFlash
                d={e.d}
                progress={flashP}
                color={e.flux > 0.09 ? tokens.gold : tokens.blue}
                width={3.1}
                lengthFraction={0.22}
              />
            )}
          </g>
        )
      })}

      {/* Dedicated Top Layer for Clickable Knockout Probability Pills (always above flashes!) */}
      <g>
        {edges.map((e, idx) => {
          const drawP = staggeredSmooth(revealT, 0.16 + (idx % 6) * 0.04, 0.48)
          if (drawP <= 0.85) return null
          const srcColor = paletteCycle[e.row % paletteCycle.length] ?? tokens.blue
          return (
            <KnockoutPill
              key={`pill-${e.key}`}
              x={e.lx}
              y={e.ly}
              text={e.prob.toFixed(2)}
              color={srcColor}
              tokens={tokens}
              opacity={pillOp}
              clickable
              onClick={() => onNudgeEdge(e.row, e.col)}
              minWidth={38}
            />
          )
        })}
      </g>

      {/* Serene Breathing Markov State Circles Scaled to Blood WASM pi_i */}
      {nodes.map((nd, idx) => {
        const drawP = staggeredSmooth(revealT, 0.06 + idx * 0.07, 0.42)
        const pi = stationary?.[nd.idx] ?? 0.2
        const emp = empirical?.[nd.idx] ?? pi
        const baseR = radii[idx] ?? 44
        const breathe = Math.sin(nowS * 2.1 + idx * 1.2) * (1.2 + pi * 3.8)
        const r = baseR + breathe
        const mcR = 34 + Math.sqrt(Math.max(0, emp)) * 52 + 6
        const color = paletteCycle[idx % paletteCycle.length] ?? tokens.blue
        const indP =
          indicate !== null && indicate.id === nd.id
            ? Math.min(1, Math.max(0, (nowS - indicate.startS) / 0.65))
            : 0

        return (
          <g key={nd.id}>
            {indP > 0 && indP < 1 && (
              <IndicateRing cx={nd.x} cy={nd.y} baseR={r} progress={manimSmooth(indP)} color={color} />
            )}

            <g style={{ cursor: 'grab' }} onPointerDown={(e) => onNodePointerDown(e, nd.id)}>
              {/* Whisper-thin dashed outer ring showing 20,000-step Blood Monte Carlo convergence */}
              <circle
                cx={nd.x}
                cy={nd.y}
                r={mcR}
                fill="none"
                stroke={tokens.inkMuted}
                strokeOpacity={0.34 * drawP}
                strokeWidth={1.15}
                strokeDasharray="4 4"
              />

              {/* Breathing state circle */}
              <circle cx={nd.x} cy={nd.y} r={r} fill={tokens.nodeFill} opacity={drawP} />
              <circle
                cx={nd.x}
                cy={nd.y}
                r={r}
                fill={color}
                fillOpacity={(isPaper ? 0.09 : 0.13) + pi * 0.16}
                opacity={drawP}
              />
              <circle
                cx={nd.x}
                cy={nd.y}
                r={r}
                fill="none"
                stroke={color}
                strokeWidth={2.2}
                pathLength={1}
                strokeDasharray="1"
                strokeDashoffset={1 - drawP}
                filter={!isPaper ? 'url(#manim-soft-glow)' : undefined}
              />

              {/* Mathematical state symbol S_i */}
              <MathSymbol x={nd.x} y={nd.y - 10} base="S" sub={String(nd.idx)} size={22} fill={tokens.ink} opacity={drawP} />

              {/* Editorial state name */}
              <text
                x={nd.x}
                y={nd.y + 11}
                textAnchor="middle"
                dominantBaseline="central"
                fill={tokens.inkMuted}
                opacity={drawP * 0.92}
                fontFamily='"STIX Two Text", Georgia, serif'
                fontStyle="italic"
                fontSize={13.5}
                style={{ userSelect: 'none', pointerEvents: 'none' }}
              >
                {nd.name}
              </text>

              {/* Exact Blood WASM stationary probability pi_i (S4 placed cleanly to the right of its bottom self-loop!) */}
              <KnockoutPill
                x={nd.idx === 4 ? nd.x + r + 48 : nd.x}
                y={nd.idx === 4 ? nd.y + 16 : nd.y + r + 18}
                text={`π${nd.idx} = ${(pi * 100).toFixed(1)}%`}
                color={color}
                tokens={tokens}
                opacity={drawP * pillOp}
                minWidth={72}
                borderless
              />
            </g>
          </g>
        )
      })}
    </g>
  )
}
