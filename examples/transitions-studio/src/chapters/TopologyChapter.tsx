// Chapter I: Staggered Topology Morph — Smoked-Glass Manim Edition
// 16 smoked-glass serif nodes ripple by topological depth (`staggeredSmooth`) across 6 layouts:
//   Layered DAG -> Radial Tree -> Force Cluster -> Harmonic Ring -> 4x4 Matrix -> Blood WASM Auto-DAG
// with subtle van Wijk breathing framing, motion-wake rings mid-transition, and multi-pass luminous edges.

import { useMemo } from 'react'
import type { VeinWasmEngine } from '../../../../js/wasm/src/index.ts'
import { PassingFlash, SmokedGlassCircleNode } from '../components/StudioPrimitives.tsx'
import {
  accentColor,
  clamp01,
  lerp,
  manimSmooth,
  manimSmoothVelocity,
  staggeredSmooth,
  type AccentKey,
  type Pt2,
  type StudioTokens,
} from '../math/motion.ts'
import { runWasmLayeredLayout } from '../wasm/studioWasm.ts'

interface TopoNode {
  readonly id: number
  readonly sym: string
  readonly sub: string
  readonly depth: number
  readonly colorKey: AccentKey
}

const TOPO_NODES: readonly TopoNode[] = [
  { id: 0, sym: 'v', sub: '0', depth: 0, colorKey: 'gold' },
  { id: 1, sym: 'v', sub: '1', depth: 1, colorKey: 'blue' },
  { id: 2, sym: 'v', sub: '2', depth: 1, colorKey: 'blue' },
  { id: 3, sym: 'v', sub: '3', depth: 1, colorKey: 'teal' },
  { id: 4, sym: 'v', sub: '4', depth: 2, colorKey: 'green' },
  { id: 5, sym: 'v', sub: '5', depth: 2, colorKey: 'green' },
  { id: 6, sym: 'v', sub: '6', depth: 2, colorKey: 'purple' },
  { id: 7, sym: 'v', sub: '7', depth: 2, colorKey: 'purple' },
  { id: 8, sym: 'v', sub: '8', depth: 2, colorKey: 'teal' },
  { id: 9, sym: 'v', sub: '9', depth: 2, colorKey: 'blue' },
  { id: 10, sym: 'v', sub: '10', depth: 3, colorKey: 'gold' },
  { id: 11, sym: 'v', sub: '11', depth: 3, colorKey: 'coral' },
  { id: 12, sym: 'v', sub: '12', depth: 3, colorKey: 'green' },
  { id: 13, sym: 'v', sub: '13', depth: 3, colorKey: 'purple' },
  { id: 14, sym: 'v', sub: '14', depth: 3, colorKey: 'blue' },
  { id: 15, sym: 'v', sub: '15', depth: 3, colorKey: 'teal' },
]

const TOPO_EDGES: readonly (readonly [number, number])[] = [
  [0, 1],
  [0, 2],
  [0, 3],
  [1, 4],
  [1, 5],
  [2, 5],
  [2, 6],
  [2, 7],
  [3, 8],
  [3, 9],
  [4, 10],
  [4, 11],
  [5, 11],
  [5, 12],
  [6, 12],
  [6, 13],
  [7, 13],
  [8, 14],
  [9, 14],
  [9, 15],
]

const STAGE_NAMES = [
  'Sugiyama DAG',
  'Radial Tree',
  'Force Cluster',
  'Harmonic Ring',
  '4×4 Matrix',
  'Blood WASM Auto-DAG',
] as const

function buildLayeredPositions(): Pt2[] {
  const rankGroups: number[][] = [[], [], [], []]
  for (const n of TOPO_NODES) rankGroups[n.depth]!.push(n.id)
  const out: Pt2[] = Array.from({ length: TOPO_NODES.length }, () => [640, 368])
  const rankXs = [205, 485, 765, 1060]
  for (let d = 0; d < 4; d++) {
    const grp = rankGroups[d]!
    const spanY = Math.min(448, (grp.length - 1) * 88)
    const startY = 368 - spanY * 0.5
    grp.forEach((id, idx) => {
      const y = grp.length === 1 ? 368 : startY + (idx / (grp.length - 1)) * spanY
      out[id] = [rankXs[d]!, y]
    })
  }
  return out
}

function buildRadialPositions(): Pt2[] {
  const rankGroups: number[][] = [[], [], [], []]
  for (const n of TOPO_NODES) rankGroups[n.depth]!.push(n.id)
  const out: Pt2[] = Array.from({ length: TOPO_NODES.length }, () => [640, 368])
  const radii = [0, 108, 206, 294]
  for (let d = 0; d < 4; d++) {
    const grp = rankGroups[d]!
    const r = radii[d]!
    grp.forEach((id, idx) => {
      const angle = -Math.PI * 0.5 + (idx / grp.length) * Math.PI * 2 + d * 0.24
      out[id] = [640 + Math.cos(angle) * r, 368 + Math.sin(angle) * r * 0.85]
    })
  }
  return out
}

function buildForceClusterPositions(): Pt2[] {
  // Seed from Radial Tree angular sectors so Radial -> Force Cluster breathes smoothly with zero cross-center overlap!
  const pts: [number, number][] = buildRadialPositions().map(([x, y], i) => {
    if (i === 0) return [640, 368]
    const dx = x - 640
    const dy = y - 368
    return [640 + dx * 1.24, 368 + dy * 1.08]
  })
  for (let iter = 0; iter < 48; iter++) {
    const fx = new Float64Array(pts.length)
    const fy = new Float64Array(pts.length)
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const dx = pts[i]![0] - pts[j]![0]
        const dy = pts[i]![1] - pts[j]![1]
        const d2 = Math.max(2400, dx * dx + dy * dy)
        const d = Math.sqrt(d2)
        const f = 32000 / d2
        fx[i] = (fx[i] ?? 0) + (dx / d) * f
        fy[i] = (fy[i] ?? 0) + (dy / d) * f
        fx[j] = (fx[j] ?? 0) - (dx / d) * f
        fy[j] = (fy[j] ?? 0) - (dy / d) * f
      }
    }
    for (const [u, v] of TOPO_EDGES) {
      const dx = pts[v]![0] - pts[u]![0]
      const dy = pts[v]![1] - pts[u]![1]
      const d = Math.max(1, Math.hypot(dx, dy))
      const pull = (d - 160) * 0.045
      fx[u] = (fx[u] ?? 0) + (dx / d) * pull
      fy[u] = (fy[u] ?? 0) + (dy / d) * pull
      fx[v] = (fx[v] ?? 0) - (dx / d) * pull
      fy[v] = (fy[v] ?? 0) - (dy / d) * pull
    }
    for (let i = 1; i < pts.length; i++) {
      fx[i] = (fx[i] ?? 0) + (640 - pts[i]![0]) * 0.008
      fy[i] = (fy[i] ?? 0) + (368 - pts[i]![1]) * 0.014
      pts[i]![0] = Math.max(145, Math.min(1135, pts[i]![0] + (fx[i] ?? 0) * 0.4))
      pts[i]![1] = Math.max(120, Math.min(618, pts[i]![1] + (fy[i] ?? 0) * 0.4))
    }
  }
  return pts
}

function buildRingPositions(): Pt2[] {
  return TOPO_NODES.map((_, i) => {
    const a = -Math.PI * 0.5 + (i / TOPO_NODES.length) * Math.PI * 2
    return [640 + Math.cos(a) * 284, 368 + Math.sin(a) * 238] as Pt2
  })
}

function buildMatrixPositions(): Pt2[] {
  return TOPO_NODES.map((_, i) => {
    const col = i % 4
    const row = Math.floor(i / 4)
    return [344 + col * 198, 174 + row * 128] as Pt2
  })
}

interface TopologyChapterProps {
  readonly t: number
  readonly nowS: number
  readonly engine: VeinWasmEngine | null
  readonly tokens: StudioTokens
  readonly isPaper: boolean
  readonly cinematic?: boolean
  readonly onReportWasmMs: (ms: number) => void
}

export function TopologyChapter({
  t,
  nowS,
  engine,
  tokens,
  isPaper,
  cinematic = false,
  onReportWasmMs,
}: TopologyChapterProps) {
  const layouts = useMemo(() => {
    const layered = buildLayeredPositions()
    const radial = buildRadialPositions()
    const force = buildForceClusterPositions()
    const ring = buildRingPositions()
    const matrix = buildMatrixPositions()

    let wasmLayout: Pt2[] = layered
    if (engine !== null) {
      const res = runWasmLayeredLayout(
        engine,
        TOPO_NODES.map(() => 56),
        TOPO_NODES.map(() => 56),
        TOPO_EDGES,
      )
      queueMicrotask(() => onReportWasmMs(res.ms))
      let minX = Infinity
      let maxX = -Infinity
      let minY = Infinity
      let maxY = -Infinity
      for (let i = 0; i < TOPO_NODES.length; i++) {
        const x = res.xs[i] ?? 0
        const y = res.ys[i] ?? 0
        minX = Math.min(minX, x)
        maxX = Math.max(maxX, x)
        minY = Math.min(minY, y)
        maxY = Math.max(maxY, y)
      }
      const spanX = Math.max(1, maxX - minX)
      const spanY = Math.max(1, maxY - minY)
      wasmLayout = TOPO_NODES.map((_, i) => [
        210 + (((res.xs[i] ?? 0) - minX) / spanX) * 860,
        152 + (((res.ys[i] ?? 0) - minY) / spanY) * 432,
      ])
    }
    return [layered, radial, force, ring, matrix, wasmLayout] as const
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine])

  const segCount = layouts.length - 1
  const scaled = clamp01(t) * segCount
  const segIdx = Math.min(segCount - 1, Math.floor(scaled))
  const localT = scaled - segIdx
  const fromL = layouts[segIdx]!
  const toL = layouts[segIdx + 1]!

  const positions: Pt2[] = TOPO_NODES.map((node, i) => {
    const delay = node.depth * 0.08
    const p = staggeredSmooth(localT, delay, 1 - 0.24)
    const a = fromL[i]!
    const b = toL[i]!
    return [lerp(a[0], b[0], p), lerp(a[1], b[1], p)]
  })

  // Previous-step ghost positions for subtle velocity light-wake streaks during active morph!
  const prevPositions: Pt2[] = TOPO_NODES.map((node, i) => {
    const delay = node.depth * 0.08
    const pPrev = staggeredSmooth(Math.max(0, localT - 0.075), delay, 1 - 0.24)
    const a = fromL[i]!
    const b = toL[i]!
    return [lerp(a[0], b[0], pPrev), lerp(a[1], b[1], pPrev)]
  })

  const motionVel = manimSmoothVelocity(localT)
  const radialAura = Math.max(0, 1 - Math.abs(scaled - 1) * 1.6)
  const ringAura = Math.max(0, 1 - Math.abs(scaled - 3) * 1.6)
  const activeStageName =
    localT < 0.08
      ? STAGE_NAMES[segIdx]
      : localT > 0.92
        ? STAGE_NAMES[segIdx + 1]
        : `${STAGE_NAMES[segIdx]}  →  ${STAGE_NAMES[segIdx + 1]}`

  return (
    <g>
      {/* Mathematical Header Equation (hidden in frameless ?cinematic=1 for pure visual poetry) */}
      {!cinematic && (
        <text
          x={640}
          y={54}
          textAnchor="middle"
          fill={tokens.inkMuted}
          fontFamily='"STIX Two Text", Georgia, serif'
          fontStyle="italic"
          fontSize={18}
          style={{ userSelect: 'none' }}
        >
          p
          <tspan baselineShift="sub" fontSize="0.65em" fontStyle="normal">
            i
          </tspan>
          (t) = (1 − σ
          <tspan baselineShift="sub" fontSize="0.65em" fontStyle="normal">
            d
          </tspan>
          ) p
          <tspan baselineShift="sub" fontSize="0.65em" fontStyle="normal">
            0
          </tspan>
          {' + σ'}
          <tspan baselineShift="sub" fontSize="0.65em" fontStyle="normal">
            d
          </tspan>
          {' p'}
          <tspan baselineShift="sub" fontSize="0.65em" fontStyle="normal">
            1
          </tspan>
          <tspan
            dx="18"
            fontFamily='"IBM Plex Mono", ui-monospace, monospace'
            fontStyle="normal"
            fontSize={12.5}
            fill={tokens.blue}
          >
            {activeStageName}
          </tspan>
        </text>
      )}

      {/* Whisper-faint geometric orbital rings during Radial / Ring stages */}
      {radialAura > 0.02 && (
        <g opacity={radialAura * (isPaper ? 0.24 : 0.22)} style={{ pointerEvents: 'none' }}>
          {[108, 206, 294].map((r) => (
            <ellipse
              key={r}
              cx={640}
              cy={368}
              rx={r}
              ry={r * 0.85}
              fill="none"
              stroke={tokens.blue}
              strokeWidth={1.15}
              strokeDasharray="5 6"
            />
          ))}
        </g>
      )}
      {ringAura > 0.02 && (
        <ellipse
          cx={640}
          cy={368}
          rx={284}
          ry={238}
          fill="none"
          stroke={tokens.gold}
          strokeOpacity={ringAura * 0.28}
          strokeWidth={1.25}
          strokeDasharray="6 6"
          style={{ pointerEvents: 'none' }}
        />
      )}

      {/* Multi-Pass Luminous Morphing Edges + PassingFlash Energy Waves */}
      <g>
        {TOPO_EDGES.map(([u, v], idx) => {
          const p0 = positions[u]!
          const p1 = positions[v]!
          const mx = (p0[0] + p1[0]) * 0.5
          const my = (p0[1] + p1[1]) * 0.5
          const curvePull = ringAura * 0.34 + 0.08
          const cx = lerp(mx, 640, curvePull)
          const cy = lerp(my, 368, curvePull)
          const d = `M ${p0[0].toFixed(1)} ${p0[1].toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${p1[0].toFixed(1)} ${p1[1].toFixed(1)}`
          const col = accentColor(tokens, TOPO_NODES[u]!.colorKey)
          const phase = ((nowS * 0.56 + idx * 0.21) % 1.45) / 0.85
          const flashP = phase >= 0 && phase <= 1 ? manimSmooth(phase) : 0

          return (
            <g key={`${u}-${v}`}>
              {!isPaper && (
                <path
                  d={d}
                  fill="none"
                  stroke={col}
                  strokeWidth={6.5}
                  strokeOpacity={0.14}
                  strokeLinecap="round"
                  filter="url(#studio-soft-bloom)"
                />
              )}
              <path
                d={d}
                fill="none"
                stroke={col}
                strokeWidth={2.25}
                strokeOpacity={isPaper ? 0.62 : 0.72}
                strokeLinecap="round"
              />
              {!isPaper && (
                <path
                  d={d}
                  fill="none"
                  stroke="#FFFFFF"
                  strokeWidth={0.8}
                  strokeOpacity={0.28}
                  strokeLinecap="round"
                />
              )}
              {flashP > 0 && (
                <PassingFlash
                  d={d}
                  progress={flashP}
                  color={isPaper ? tokens.gold : tokens.yellow}
                  width={3.4}
                  lengthFraction={0.24}
                />
              )}
            </g>
          )
        })}
      </g>

      {/* Luminous Motion-Wake Velocity Trails During Active Staggered Morph */}
      {motionVel > 0.06 && (
        <g style={{ pointerEvents: 'none' }}>
          {TOPO_NODES.map((node, i) => {
            const [x, y] = positions[i]!
            const [px, py] = prevPositions[i]!
            if (Math.hypot(x - px, y - py) < 2.5) return null
            const col = accentColor(tokens, node.colorKey)
            return (
              <g key={`wake-${node.id}`} opacity={motionVel * (isPaper ? 0.35 : 0.55)}>
                <line
                  x1={px.toFixed(1)}
                  y1={py.toFixed(1)}
                  x2={x.toFixed(1)}
                  y2={y.toFixed(1)}
                  stroke={col}
                  strokeWidth={2.4}
                  strokeLinecap="round"
                  strokeDasharray="3 5"
                />
                <circle cx={px} cy={py} r={5} fill={col} fillOpacity={0.32} />
              </g>
            )
          })}
        </g>
      )}

      {/* 16 Tactile Smoked-Glass Manim Serif Nodes */}
      <g>
        {TOPO_NODES.map((node, i) => {
          const [x, y] = positions[i]!
          const col = accentColor(tokens, node.colorKey)
          const r = node.depth === 0 ? 29 : 24.5
          return (
            <SmokedGlassCircleNode
              key={node.id}
              x={x}
              y={y}
              r={r}
              color={col}
              isPaper={isPaper}
              sym={node.sym}
              sub={node.sub}
              fontSize={node.depth === 0 ? 20.5 : 17.5}
            />
          )
        })}
      </g>
    </g>
  )
}
