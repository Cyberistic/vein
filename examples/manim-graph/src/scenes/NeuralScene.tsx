import { useMemo } from 'react'
import {
  IndicateRing,
  KnockoutPill,
  MathSymbol,
  PassingFlash,
} from '../components/ManimPrimitives.tsx'
import {
  cubicPoint,
  labelZoomOpacity,
  manimSmooth,
  staggeredSmooth,
  type ManimTokens,
} from '../math/manim.ts'

export interface NeuralNodeState {
  readonly id: string
  readonly layer: 0 | 1 | 2
  readonly base: string
  readonly sub: string
  readonly sup?: string
  readonly x: number
  readonly y: number
}

export interface NeuralEdgeDef {
  readonly id: string
  readonly src: string
  readonly dst: string
  readonly weight: number
  /** Show pill by default (curated non-overlapping salience set); all incident pills show on selection. */
  readonly defaultPill: boolean
  readonly pillT: number
}

export const INITIAL_NEURAL_NODES: readonly NeuralNodeState[] = [
  { id: 'x1', layer: 0, base: 'x', sub: '1', x: 255, y: 190 },
  { id: 'x2', layer: 0, base: 'x', sub: '2', x: 255, y: 370 },
  { id: 'x3', layer: 0, base: 'x', sub: '3', x: 255, y: 550 },

  { id: 'h1', layer: 1, base: 'h', sub: '1', sup: '(1)', x: 640, y: 140 },
  { id: 'h2', layer: 1, base: 'h', sub: '2', sup: '(1)', x: 640, y: 295 },
  { id: 'h3', layer: 1, base: 'h', sub: '3', sup: '(1)', x: 640, y: 450 },
  { id: 'h4', layer: 1, base: 'h', sub: '4', sup: '(1)', x: 640, y: 605 },

  { id: 'y1', layer: 2, base: 'ŷ', sub: '1', x: 1025, y: 270 },
  { id: 'y2', layer: 2, base: 'ŷ', sub: '2', x: 1025, y: 470 },
]

export const NEURAL_EDGES: readonly NeuralEdgeDef[] = [
  // Layer 0 -> Layer 1
  { id: 'e_x1_h1', src: 'x1', dst: 'h1', weight: 0.92, defaultPill: true, pillT: 0.42 },
  { id: 'e_x1_h2', src: 'x1', dst: 'h2', weight: -0.64, defaultPill: true, pillT: 0.30 },
  { id: 'e_x1_h3', src: 'x1', dst: 'h3', weight: 0.38, defaultPill: false, pillT: 0.50 },
  { id: 'e_x1_h4', src: 'x1', dst: 'h4', weight: -0.22, defaultPill: false, pillT: 0.62 },

  { id: 'e_x2_h1', src: 'x2', dst: 'h1', weight: 0.48, defaultPill: false, pillT: 0.66 },
  { id: 'e_x2_h2', src: 'x2', dst: 'h2', weight: 0.86, defaultPill: true, pillT: 0.50 },
  { id: 'e_x2_h3', src: 'x2', dst: 'h3', weight: -0.78, defaultPill: true, pillT: 0.46 },
  { id: 'e_x2_h4', src: 'x2', dst: 'h4', weight: 0.34, defaultPill: false, pillT: 0.36 },

  { id: 'e_x3_h1', src: 'x3', dst: 'h1', weight: -0.35, defaultPill: false, pillT: 0.34 },
  { id: 'e_x3_h2', src: 'x3', dst: 'h2', weight: 0.42, defaultPill: false, pillT: 0.68 },
  { id: 'e_x3_h3', src: 'x3', dst: 'h3', weight: 0.74, defaultPill: true, pillT: 0.66 },
  { id: 'e_x3_h4', src: 'x3', dst: 'h4', weight: 0.88, defaultPill: true, pillT: 0.48 },

  // Layer 1 -> Layer 2
  { id: 'e_h1_y1', src: 'h1', dst: 'y1', weight: 0.94, defaultPill: true, pillT: 0.48 },
  { id: 'e_h1_y2', src: 'h1', dst: 'y2', weight: -0.52, defaultPill: false, pillT: 0.30 },

  { id: 'e_h2_y1', src: 'h2', dst: 'y1', weight: 0.68, defaultPill: true, pillT: 0.36 },
  { id: 'e_h2_y2', src: 'h2', dst: 'y2', weight: -0.72, defaultPill: true, pillT: 0.62 },

  { id: 'e_h3_y1', src: 'h3', dst: 'y1', weight: -0.58, defaultPill: false, pillT: 0.68 },
  { id: 'e_h3_y2', src: 'h3', dst: 'y2', weight: 0.85, defaultPill: true, pillT: 0.42 },

  { id: 'e_h4_y1', src: 'h4', dst: 'y1', weight: -0.31, defaultPill: false, pillT: 0.34 },
  { id: 'e_h4_y2', src: 'h4', dst: 'y2', weight: 0.91, defaultPill: true, pillT: 0.52 },
]

function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-z))
}

interface NeuralSceneProps {
  readonly nodes: readonly NeuralNodeState[]
  readonly inputs: readonly [number, number, number]
  readonly tokens: ManimTokens
  readonly isPaper: boolean
  readonly zoom: number
  readonly revealT: number
  readonly nowS: number
  readonly backpropStartS: number | null
  readonly forwardStartS: number | null
  readonly selectedId: string | null
  readonly indicate: { readonly id: string; readonly startS: number } | null
  readonly onInputChange: (idx: 0 | 1 | 2, val: number) => void
  readonly onNodePointerDown: (e: React.PointerEvent<SVGGElement>, id: string) => void
  readonly onSelectNode: (id: string) => void
}

export function NeuralScene(props: NeuralSceneProps) {
  const {
    nodes,
    inputs,
    tokens,
    isPaper,
    zoom,
    revealT,
    nowS,
    backpropStartS,
    forwardStartS,
    selectedId,
    indicate,
    onInputChange,
    onNodePointerDown,
    onSelectNode,
  } = props

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes])

  // Real forward pass computing exact hidden & output sigmoid activations.
  const activations = useMemo(() => {
    const act = new Map<string, number>()
    act.set('x1', inputs[0])
    act.set('x2', inputs[1])
    act.set('x3', inputs[2])

    for (const hid of ['h1', 'h2', 'h3', 'h4']) {
      let z = -0.35
      for (const e of NEURAL_EDGES) {
        if (e.dst === hid) z += (act.get(e.src) ?? 0) * e.weight * 2.1
      }
      act.set(hid, sigmoid(z))
    }
    for (const out of ['y1', 'y2']) {
      let z = -0.25
      for (const e of NEURAL_EDGES) {
        if (e.dst === out) z += (act.get(e.src) ?? 0) * e.weight * 2.0
      }
      act.set(out, sigmoid(z))
    }
    return act
  }, [inputs])

  const pillOpacity = labelZoomOpacity(zoom)
  const nodeR = 31

  // Compute active wave progress for Backprop (2-stage reverse) and Forward (2-stage forward).
  const bpElapsed = backpropStartS !== null ? nowS - backpropStartS : -1
  const fwdElapsed = forwardStartS !== null ? nowS - forwardStartS : -1
  const bpActive = bpElapsed >= 0 && bpElapsed <= 1.75

  return (
    <g>
      {/* Subtle 3Blue1Brown editorial header formula above the network */}
      <g opacity={staggeredSmooth(revealT, 0.0, 0.35)}>
        <text
          x={640}
          y={58}
          textAnchor="middle"
          fill={tokens.inkMuted}
          fontFamily='"STIX Two Text", "CMU Serif", Georgia, serif'
          fontStyle="italic"
          fontSize={19}
          style={{ userSelect: 'none' }}
        >
          a
          <tspan baselineShift="super" fontSize="0.65em" fontStyle="normal">
            (l)
          </tspan>
          {' = σ(W'}
          <tspan baselineShift="super" fontSize="0.65em" fontStyle="normal">
            (l)
          </tspan>
          {' a'}
          <tspan baselineShift="super" fontSize="0.65em" fontStyle="normal">
            (l−1)
          </tspan>
          {' + b'}
          <tspan baselineShift="super" fontSize="0.65em" fontStyle="normal">
            (l)
          </tspan>
          {')'}
          {bpActive && (
            <tspan fill={tokens.red} dx="18" fontStyle="italic">
              ← ∇ℒ backpropagation
            </tspan>
          )}
        </text>
      </g>

      {/* Layer column annotations (subtle italic serif, generous whitespace) */}
      {[
        { x: 255, label: 'Input layer' },
        { x: 640, label: 'Hidden layer' },
        { x: 1025, label: 'Output layer' },
      ].map((col, idx) => (
        <text
          key={col.label}
          x={col.x}
          y={682}
          textAnchor="middle"
          fill={tokens.inkMuted}
          opacity={0.72 * staggeredSmooth(revealT, 0.25 + idx * 0.1, 0.35)}
          fontFamily='"STIX Two Text", Georgia, serif'
          fontStyle="italic"
          fontSize={14}
          style={{ userSelect: 'none' }}
        >
          {col.label}
        </text>
      ))}

      {/* Cubic Bézier Synapse Edges + ShowPassingFlash (pills rendered in dedicated top layer below!) */}
      {NEURAL_EDGES.map((edge, idx) => {
        const src = nodeMap.get(edge.src)
        const dst = nodeMap.get(edge.dst)
        if (src === undefined || dst === undefined) return null

        const dx = dst.x - src.x
        const x0 = src.x + nodeR + 2
        const y0 = src.y
        const x1 = dst.x - nodeR - 2
        const y1 = dst.y
        const c1x = x0 + Math.max(80, Math.abs(dx) * 0.42)
        const c1y = y0
        const c2x = x1 - Math.max(80, Math.abs(dx) * 0.42)
        const c2y = y1
        const d = `M ${x0} ${y0} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x1} ${y1}`

        const layerStage = src.layer === 0 ? 0 : 1
        const drawP = staggeredSmooth(revealT, 0.12 + layerStage * 0.2 + (idx % 4) * 0.025, 0.48)
        const isPos = edge.weight >= 0
        const baseColor = isPos ? tokens.blue : tokens.red
        const isHighlighted = selectedId === edge.src || selectedId === edge.dst
        const srcAct = activations.get(edge.src) ?? 0.5
        const mag = Math.abs(edge.weight)
        const strokeOp =
          selectedId !== null
            ? isHighlighted
              ? 0.92
              : 0.12
            : 0.18 + mag * 0.46 * (0.45 + srcAct * 0.7)
        const strokeW = (isHighlighted ? 2.6 : 1.15) + mag * 1.45

        const ambientPhase = ((nowS * 0.42 + idx * 0.19) % 2.4) / 0.85
        const ambientP = ambientPhase >= 0 && ambientPhase <= 1 && Math.abs(edge.weight) >= 0.62 ? manimSmooth(ambientPhase) : 0

        let flashP = ambientP
        let flashColor = isPos ? tokens.gold : tokens.blue
        let flashReverse = false

        if (bpElapsed >= 0) {
          const stageDelay = layerStage === 1 ? 0.0 : 0.48
          const local = (bpElapsed - stageDelay) / 0.78
          if (local >= 0 && local <= 1) {
            flashP = manimSmooth(local)
            flashColor = tokens.red
            flashReverse = true
          }
        } else if (fwdElapsed >= 0) {
          const stageDelay = layerStage === 0 ? 0.0 : 0.45
          const local = (fwdElapsed - stageDelay) / 0.75
          if (local >= 0 && local <= 1) {
            flashP = manimSmooth(local)
            flashColor = tokens.yellow
            flashReverse = false
          }
        }

        return (
          <g key={edge.id}>
            <path
              d={d}
              fill="none"
              stroke={baseColor}
              strokeWidth={strokeW}
              strokeOpacity={strokeOp}
              pathLength={1}
              strokeDasharray="1"
              strokeDashoffset={1 - drawP}
            />
            {drawP >= 0.98 && flashP > 0 && (
              <PassingFlash
                d={d}
                progress={flashP}
                color={flashColor}
                width={flashReverse ? 3.8 : 3.0}
                lengthFraction={flashReverse ? 0.28 : 0.22}
                reverse={flashReverse}
              />
            )}
          </g>
        )
      })}

      {/* Dedicated Top Layer for Knockout Weight Pills (flashes always glide cleanly underneath!) */}
      <g>
        {NEURAL_EDGES.map((edge, idx) => {
          const src = nodeMap.get(edge.src)
          const dst = nodeMap.get(edge.dst)
          if (src === undefined || dst === undefined) return null
          const layerStage = src.layer === 0 ? 0 : 1
          const drawP = staggeredSmooth(revealT, 0.12 + layerStage * 0.2 + (idx % 4) * 0.025, 0.48)
          const isHighlighted = selectedId === edge.src || selectedId === edge.dst
          const showPill = drawP > 0.85 && (selectedId !== null ? isHighlighted : edge.defaultPill)
          if (!showPill) return null

          const dx = dst.x - src.x
          const x0 = src.x + nodeR + 2
          const y0 = src.y
          const x1 = dst.x - nodeR - 2
          const y1 = dst.y
          const c1x = x0 + Math.max(80, Math.abs(dx) * 0.42)
          const c2x = x1 - Math.max(80, Math.abs(dx) * 0.42)
          const [px, py] = cubicPoint(edge.pillT, x0, y0, c1x, y0, c2x, y1, x1, y1)
          const baseColor = edge.weight >= 0 ? tokens.blue : tokens.red
          const weightLabel = `${edge.weight >= 0 ? '+' : '−'}${Math.abs(edge.weight).toFixed(2)}`
          return (
            <KnockoutPill
              key={`pill-${edge.id}`}
              x={px}
              y={py}
              text={weightLabel}
              color={baseColor}
              tokens={tokens}
              opacity={pillOpacity * (isHighlighted ? 1 : 0.92)}
              minWidth={44}
            />
          )
        })}
      </g>

      {/* Neuron Circles + LiteGraph-Inspired Minimalist Inline Input Scrubbers */}
      {nodes.map((node, idx) => {
        const act = activations.get(node.id) ?? 0
        const drawP = staggeredSmooth(revealT, node.layer * 0.16 + (idx % 4) * 0.03, 0.42)
        const isSel = selectedId === node.id
        const accent =
          node.layer === 0 ? tokens.teal : node.layer === 1 ? tokens.blue : tokens.gold

        // Classic 3Blue1Brown neuron luminosity fill proportional to live activation a in [0, 1].
        const fillAlpha = isPaper ? 0.12 + act * 0.32 : 0.08 + act * 0.56
        const fillRgb =
          node.layer === 2
            ? isPaper
              ? `rgba(184, 110, 24, ${fillAlpha.toFixed(3)})`
              : `rgba(240, 172, 95, ${fillAlpha.toFixed(3)})`
            : isPaper
              ? `rgba(30, 126, 156, ${fillAlpha.toFixed(3)})`
              : `rgba(88, 196, 221, ${fillAlpha.toFixed(3)})`

        const indP =
          indicate !== null && indicate.id === node.id
            ? Math.min(1, Math.max(0, (nowS - indicate.startS) / 0.65))
            : 0

        const inputIdx = node.id === 'x1' ? 0 : node.id === 'x2' ? 1 : node.id === 'x3' ? 2 : null
        const scrubW = 86
        const scrubX0 = node.x - nodeR - 22 - scrubW
        const scrubY = node.y

        return (
          <g key={node.id}>
            {/* LiteGraph-inspired minimalist inline value scrubber for input neurons */}
            {inputIdx !== null && drawP > 0.7 && (
              <g
                opacity={pillOpacity * drawP}
                style={{ cursor: 'ew-resize' }}
                onPointerDown={(e) => {
                  e.stopPropagation()
                  const svg = e.currentTarget.ownerSVGElement
                  if (svg === null) return
                  const trackEl = e.currentTarget
                  const updateFromClient = (clientX: number) => {
                    const rect = trackEl.getBoundingClientRect()
                    const v = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)))
                    onInputChange(inputIdx, Math.round(v * 20) / 20)
                  }
                  updateFromClient(e.clientX)
                  const onMove = (ev: PointerEvent) => updateFromClient(ev.clientX)
                  const onUp = () => {
                    window.removeEventListener('pointermove', onMove)
                    window.removeEventListener('pointerup', onUp)
                  }
                  window.addEventListener('pointermove', onMove)
                  window.addEventListener('pointerup', onUp)
                }}
              >
                <rect
                  x={scrubX0 - 4}
                  y={scrubY - 14}
                  width={scrubW + 8}
                  height={28}
                  fill="transparent"
                />
                <line
                  x1={scrubX0}
                  y1={scrubY}
                  x2={scrubX0 + scrubW}
                  y2={scrubY}
                  stroke={tokens.edgeMuted}
                  strokeWidth={2.5}
                  strokeLinecap="round"
                />
                <line
                  x1={scrubX0}
                  y1={scrubY}
                  x2={scrubX0 + scrubW * act}
                  y2={scrubY}
                  stroke={tokens.teal}
                  strokeWidth={2.8}
                  strokeLinecap="round"
                />
                <circle
                  cx={scrubX0 + scrubW * act}
                  cy={scrubY}
                  r={5.2}
                  fill={tokens.nodeFill}
                  stroke={tokens.teal}
                  strokeWidth={2}
                />
                <text
                  x={scrubX0 + scrubW * 0.5}
                  y={scrubY - 15}
                  textAnchor="middle"
                  fill={tokens.inkMuted}
                  fontFamily='"IBM Plex Mono", monospace'
                  fontSize={10}
                  style={{ userSelect: 'none', pointerEvents: 'none' }}
                >
                  {act.toFixed(2)}
                </text>
              </g>
            )}

            {/* Indicate breathing halo */}
            {indP > 0 && indP < 1 && (
              <IndicateRing cx={node.x} cy={node.y} baseR={nodeR} progress={manimSmooth(indP)} color={tokens.gold} />
            )}

            {/* Neuron circle */}
            <g
              style={{ cursor: 'grab' }}
              onPointerDown={(e) => onNodePointerDown(e, node.id)}
              onClick={(e) => {
                e.stopPropagation()
                onSelectNode(node.id)
              }}
            >
              {/* Subtle base backing + luminous activation tint */}
              <circle cx={node.x} cy={node.y} r={nodeR} fill={tokens.nodeFill} opacity={drawP} />
              <circle
                cx={node.x}
                cy={node.y}
                r={nodeR}
                fill={fillRgb}
                opacity={drawP}
                filter={!isPaper && act > 0.65 ? 'url(#manim-soft-glow)' : undefined}
              />
              <circle
                cx={node.x}
                cy={node.y}
                r={nodeR}
                fill="none"
                stroke={isSel ? tokens.yellow : accent}
                strokeWidth={isSel ? 2.8 : 2.1}
                pathLength={1}
                strokeDasharray="1"
                strokeDashoffset={1 - drawP}
              />

              <MathSymbol
                x={node.x}
                y={node.y - 1}
                base={node.base}
                sub={node.sub}
                sup={node.sup}
                size={21}
                fill={tokens.ink}
                opacity={drawP}
              />

              {/* Live tabular activation readout beneath hidden & output neurons */}
              {node.layer > 0 && (
                <text
                  x={node.x}
                  y={node.y + nodeR + 16}
                  textAnchor="middle"
                  fill={node.layer === 2 ? tokens.gold : tokens.inkMuted}
                  opacity={pillOpacity * drawP}
                  fontFamily='"IBM Plex Mono", monospace'
                  fontWeight={500}
                  fontSize={11}
                  style={{ userSelect: 'none', pointerEvents: 'none' }}
                >
                  {act.toFixed(2)}
                </text>
              )}
            </g>
          </g>
        )
      })}
    </g>
  )
}
