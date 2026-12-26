// Chapter II: Continuous Decoupled Wire Melt — Smoked-Glass Manim Edition
// Uniform 36-point arc-length resampling melts luminous braided/ribbon cables smoothly across:
//   0.00 Bezier <-> 0.25 Blood WASM Round-Taxi <-> 0.50 Physics Rope + Zip-Tie <-> 0.75 Organic Vine <-> 1.00 Art Ink

import { useMemo } from 'react'
import type { VeinWasmEngine } from '../../../../js/wasm/src/index.ts'
import { KnockoutPill, PassingFlash, SmokedGlassCardNode } from '../components/StudioPrimitives.tsx'
import {
  accentColor,
  buildRibbonPath,
  clamp01,
  lerp,
  manimSmooth,
  morphPolylines,
  polylineToSmoothPath,
  resamplePolyline,
  sampleRoundTaxiPolyline,
  type AccentKey,
  type Pt2,
  type StudioTokens,
} from '../math/motion.ts'
import { RoutePortSide, runWasmRouteStrict } from '../wasm/studioWasm.ts'

interface MeltNode {
  readonly id: string
  readonly name: string
  readonly sym: string
  readonly colorKey: AccentKey
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

const MELT_NODES: readonly MeltNode[] = [
  { id: 'a', name: 'Source A', sym: 'α', colorKey: 'blue', x: 108, y: 186, w: 150, h: 86 },
  { id: 'b', name: 'Source B', sym: 'β', colorKey: 'purple', x: 108, y: 454, w: 150, h: 86 },
  { id: 'f', name: 'Transform', sym: 'f(x)', colorKey: 'gold', x: 540, y: 178, w: 162, h: 86 },
  { id: 'g', name: 'Synthesizer', sym: 'g(t)', colorKey: 'green', x: 558, y: 460, w: 162, h: 86 },
  { id: 'o', name: 'Output', sym: 'Ω', colorKey: 'teal', x: 996, y: 318, w: 152, h: 86 },
]

interface MeltEdge {
  readonly id: string
  readonly src: string
  readonly dst: string
  readonly colorKey: AccentKey
  readonly tied: boolean
  readonly slotOffset: number
}

const MELT_EDGES: readonly MeltEdge[] = [
  { id: 'm0', src: 'a', dst: 'f', colorKey: 'blue', tied: true, slotOffset: -8 },
  { id: 'm1', src: 'a', dst: 'g', colorKey: 'teal', tied: true, slotOffset: -2.6 },
  { id: 'm2', src: 'b', dst: 'f', colorKey: 'purple', tied: true, slotOffset: 2.6 },
  { id: 'm3', src: 'b', dst: 'g', colorKey: 'coral', tied: true, slotOffset: 8 },
  { id: 'm4', src: 'f', dst: 'o', colorKey: 'gold', tied: false, slotOffset: 0 },
  { id: 'm5', src: 'g', dst: 'o', colorKey: 'green', tied: false, slotOffset: 0 },
]

const WIRE_STAGES = [
  'Manim Bézier',
  'Blood WASM Round-Taxi',
  'Verlet Rope + Zip-Tie',
  'Organic Vine',
  'Art Calligraphic Ink',
] as const
const TIE_X = 404
const TIE_Y = 374
const SAMPLES = 36

function sampleBezier(p0: Pt2, p1: Pt2): Pt2[] {
  const dx = Math.max(70, Math.abs(p1[0] - p0[0]) * 0.45)
  const c1x = p0[0] + dx
  const c1y = p0[1]
  const c2x = p1[0] - dx
  const c2y = p1[1]
  const pts: Pt2[] = []
  for (let i = 0; i < SAMPLES; i++) {
    const t = i / (SAMPLES - 1)
    const mt = 1 - t
    pts.push([
      mt * mt * mt * p0[0] + 3 * mt * mt * t * c1x + 3 * mt * t * t * c2x + t * t * t * p1[0],
      mt * mt * mt * p0[1] + 3 * mt * mt * t * c1y + 3 * mt * t * t * c2y + t * t * t * p1[1],
    ])
  }
  return resamplePolyline(pts, SAMPLES)
}

function samplePhysicsRope(p0: Pt2, p1: Pt2, tied: boolean, slotOffset: number): Pt2[] {
  const pts: Pt2[] = []
  if (tied) {
    const ty = TIE_Y + slotOffset
    const half = Math.floor(SAMPLES / 2)
    for (let i = 0; i < SAMPLES; i++) {
      if (i <= half) {
        const u = i / half
        const sag = Math.sin(u * Math.PI) * 32
        pts.push([lerp(p0[0], TIE_X, u), lerp(p0[1], ty, u) + sag])
      } else {
        const u = (i - half) / (SAMPLES - 1 - half)
        const sag = Math.sin(u * Math.PI) * 36
        pts.push([lerp(TIE_X, p1[0], u), lerp(ty, p1[1], u) + sag])
      }
    }
  } else {
    for (let i = 0; i < SAMPLES; i++) {
      const u = i / (SAMPLES - 1)
      const sag = Math.sin(u * Math.PI) * 96
      pts.push([lerp(p0[0], p1[0], u), lerp(p0[1], p1[1], u) + sag])
    }
  }
  return resamplePolyline(pts, SAMPLES)
}

function sampleOrganicVine(p0: Pt2, p1: Pt2, seed: number): Pt2[] {
  const dx = p1[0] - p0[0]
  const dy = p1[1] - p0[1]
  const len = Math.max(1, Math.hypot(dx, dy))
  const tx = dx / len
  const ty = dy / len
  const nx = -ty
  const ny = tx
  const sign = seed % 2 === 0 ? 1 : -1
  const pts: Pt2[] = []
  for (let i = 0; i < SAMPLES; i++) {
    const u = i / (SAMPLES - 1)
    const env = Math.sin(u * Math.PI)
    const lat = (sign * 0.14 * env + 0.065 * Math.sin(u * Math.PI * 2.5 + seed * 1.4) * env) * len
    pts.push([p0[0] + tx * u * len + nx * lat, p0[1] + ty * u * len + ny * lat])
  }
  return resamplePolyline(pts, SAMPLES)
}

function sampleArtInk(p0: Pt2, p1: Pt2, seed: number): Pt2[] {
  const dx = p1[0] - p0[0]
  const dy = p1[1] - p0[1]
  const len = Math.max(1, Math.hypot(dx, dy))
  const tx = dx / len
  const ty = dy / len
  const nx = -ty
  const ny = tx
  const sign = seed % 2 === 0 ? -1 : 1
  const pts: Pt2[] = []
  for (let i = 0; i < SAMPLES; i++) {
    const u = i / (SAMPLES - 1)
    const env = Math.sin(u * Math.PI)
    const lat = (sign * 0.21 * Math.sin(u * Math.PI * 2) - 0.08 * sign * env) * env * len
    pts.push([p0[0] + tx * u * len + nx * lat, p0[1] + ty * u * len + ny * lat])
  }
  return resamplePolyline(pts, SAMPLES)
}

function widthProfileForStage(stageIdx: number, count: number): number[] {
  return Array.from({ length: count }, (_, i) => {
    const u = i / Math.max(1, count - 1)
    if (stageIdx <= 2) return 2.8
    if (stageIdx === 3) {
      return Math.max(1.2, 4.5 * (1 - u * 0.65) + 0.65 * Math.sin(u * Math.PI * 3))
    }
    const env = Math.sin(u * Math.PI)
    return 1.3 + 4.6 * Math.pow(env, 0.75) + 1.15 * Math.abs(Math.sin(u * Math.PI * 2.2)) * env
  })
}

interface WireMeltChapterProps {
  readonly t: number
  readonly nowS: number
  readonly engine: VeinWasmEngine | null
  readonly tokens: StudioTokens
  readonly isPaper: boolean
  readonly cinematic?: boolean
  readonly onReportWasmMs: (ms: number) => void
}

export function WireMeltChapter({
  t,
  nowS,
  engine,
  tokens,
  isPaper,
  cinematic = false,
  onReportWasmMs,
}: WireMeltChapterProps) {
  const nodeMap = useMemo(() => new Map(MELT_NODES.map((n) => [n.id, n])), [])

  const wireStages = useMemo(() => {
    let wasmMs = 0
    const all = MELT_EDGES.map((edge, idx) => {
      const s = nodeMap.get(edge.src)!
      const d = nodeMap.get(edge.dst)!
      const p0: Pt2 = [s.x + s.w, s.y + s.h * 0.5]
      const p1: Pt2 = [d.x, d.y + d.h * 0.5]

      const bezierPts = sampleBezier(p0, p1)

      let rawTaxi: readonly Pt2[]
      if (engine !== null) {
        const obs: number[] = []
        for (const n of MELT_NODES) {
          if (n.id === edge.src || n.id === edge.dst) continue
          obs.push(n.x - 10, n.y - 10, n.x + n.w + 10, n.y + n.h + 10)
        }
        const res = runWasmRouteStrict(engine, {
          srcX: p0[0],
          srcY: p0[1],
          srcSide: RoutePortSide.EAST,
          dstX: p1[0],
          dstY: p1[1],
          dstSide: RoutePortSide.WEST,
          obstaclesXyxy: obs,
        })
        rawTaxi = res.points
        wasmMs += res.ms
      } else {
        const mx = (p0[0] + p1[0]) * 0.5 + (idx - 2.5) * 14
        rawTaxi = [p0, [mx, p0[1]], [mx, p1[1]], p1]
      }
      const taxiPts = resamplePolyline(sampleRoundTaxiPolyline(rawTaxi, 15), SAMPLES)
      const ropePts = samplePhysicsRope(p0, p1, edge.tied, edge.slotOffset)
      const vinePts = sampleOrganicVine(p0, p1, idx + 1)
      const inkPts = sampleArtInk(p0, p1, idx + 1)

      return {
        edge,
        stages: [bezierPts, taxiPts, ropePts, vinePts, inkPts] as const,
      }
    })
    if (wasmMs > 0) queueMicrotask(() => onReportWasmMs(wasmMs))
    return all
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, nodeMap])

  const segCount = WIRE_STAGES.length - 1
  const scaled = clamp01(t) * segCount
  const segIdx = Math.min(segCount - 1, Math.floor(scaled))
  const localEase = manimSmooth(scaled - segIdx)

  const widthsA = useMemo(() => widthProfileForStage(segIdx, SAMPLES), [segIdx])
  const widthsB = useMemo(() => widthProfileForStage(segIdx + 1, SAMPLES), [segIdx + 1])

  const tieVis = manimSmooth(clamp01(1 - Math.abs(scaled - 2) * 1.35))
  const vineVis = manimSmooth(clamp01(1 - Math.abs(scaled - 3) * 1.45))

  const stageLabel =
    localEase < 0.06
      ? WIRE_STAGES[segIdx]
      : localEase > 0.94
        ? WIRE_STAGES[segIdx + 1]
        : `${WIRE_STAGES[segIdx]}  ↔  ${WIRE_STAGES[segIdx + 1]}`

  return (
    <g>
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
          γ
          <tspan baselineShift="sub" fontSize="0.65em" fontStyle="normal">
            k
          </tspan>
          (s, t) = (1 − α) P
          <tspan baselineShift="sub" fontSize="0.65em" fontStyle="normal">
            A
          </tspan>
          (s) + α P
          <tspan baselineShift="sub" fontSize="0.65em" fontStyle="normal">
            B
          </tspan>
          (s)
          <tspan
            dx="18"
            fontFamily='"IBM Plex Mono", ui-monospace, monospace'
            fontStyle="normal"
            fontSize={12.5}
            fill={tokens.gold}
          >
            {`N = 36 arc-length · ${stageLabel}`}
          </tspan>
        </text>
      )}

      {/* Multi-Pass Luminous Morphing Decoupled Wires */}
      <g>
        {wireStages.map(({ edge, stages }, idx) => {
          const ptsA = stages[segIdx]!
          const ptsB = stages[segIdx + 1]!
          const curPts = morphPolylines(ptsA, ptsB, localEase)
          const curWidths = curPts.map((_, k) => lerp(widthsA[k] ?? 2.8, widthsB[k] ?? 2.8, localEase))
          const centerD = polylineToSmoothPath(curPts)
          const ribbonD = buildRibbonPath(curPts, curWidths)
          const ghostD = polylineToSmoothPath(ptsB)
          const col = accentColor(tokens, edge.colorKey)
          const useRibbon = segIdx >= 2 || (segIdx === 2 && localEase > 0.1)
          const phase = ((nowS * 0.58 + idx * 0.34) % 1.32) / 0.85
          const flashP = phase >= 0 && phase <= 1 ? manimSmooth(phase) : 0

          const midPt = curPts[Math.floor(SAMPLES * 0.56)]!
          const nextPt = curPts[Math.floor(SAMPLES * 0.56) + 1] ?? midPt
          const btx = nextPt[0] - midPt[0]
          const bty = nextPt[1] - midPt[1]
          const bl = Math.max(1e-3, Math.hypot(btx, bty))
          const ux = btx / bl
          const uy = bty / bl
          const nx = -uy
          const ny = ux
          const side = idx % 2 === 0 ? 1 : -1
          const reach = 26 * vineVis
          const c1x = midPt[0] + (ux * 0.65 + nx * side * 0.2) * reach
          const c1y = midPt[1] + (uy * 0.65 + ny * side * 0.2) * reach
          const c2x = midPt[0] + (ux * 1.1 + nx * side * 0.85) * reach
          const c2y = midPt[1] + (uy * 1.1 + ny * side * 0.85) * reach
          const p1x = midPt[0] + (ux * 0.68 + nx * side * 1.0) * reach
          const p1y = midPt[1] + (uy * 0.68 + ny * side * 1.0) * reach
          const tipX = p1x + (-ux * 0.22 - nx * side * 0.26) * reach
          const tipY = p1y + (-uy * 0.22 - ny * side * 0.26) * reach
          const curlD = `M ${midPt[0].toFixed(1)} ${midPt[1].toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p1x.toFixed(1)} ${p1y.toFixed(1)} Q ${(p1x - ux * 0.4 * reach).toFixed(1)} ${(p1y - uy * 0.4 * reach).toFixed(1)} ${tipX.toFixed(1)} ${tipY.toFixed(1)}`

          return (
            <g key={edge.id}>
              {/* Whisper-faint dashed ghost of next target driver mid-melt */}
              {localEase > 0.08 && localEase < 0.92 && (
                <path
                  d={ghostD}
                  fill="none"
                  stroke={col}
                  strokeWidth={1.15}
                  strokeOpacity={0.24 * Math.sin(localEase * Math.PI)}
                  strokeDasharray="4 6"
                />
              )}

              {/* Ground cast shadow + soft colored studio floor bloom */}
              {!isPaper && (
                <>
                  <path
                    d={centerD}
                    transform="translate(0, 6)"
                    fill="none"
                    stroke="#000000"
                    strokeWidth={5.5}
                    strokeLinecap="round"
                    opacity={0.4}
                  />
                  <path
                    d={centerD}
                    fill="none"
                    stroke={col}
                    strokeWidth={8.5}
                    strokeLinecap="round"
                    opacity={0.18}
                    filter="url(#studio-soft-bloom)"
                  />
                </>
              )}

              {/* Delicate organic spiral tendril blooming near Organic Vine */}
              {vineVis > 0.04 && (
                <path
                  d={curlD}
                  fill="none"
                  stroke={col}
                  strokeWidth={1.45}
                  strokeLinecap="round"
                  strokeOpacity={vineVis * 0.85}
                />
              )}

              {useRibbon ? (
                <path
                  d={ribbonD}
                  fill={col}
                  fillOpacity={0.9}
                  filter={!isPaper ? 'url(#studio-soft-glow)' : undefined}
                />
              ) : (
                <>
                  <path
                    d={centerD}
                    fill="none"
                    stroke={col}
                    strokeWidth={3.1}
                    strokeOpacity={0.92}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d={centerD}
                    fill="none"
                    stroke="#FFFFFF"
                    strokeWidth={1.15}
                    strokeDasharray="2.2 3.4"
                    strokeLinecap="round"
                    strokeOpacity={isPaper ? 0.45 : 0.44}
                  />
                </>
              )}

              {flashP > 0 && (
                <PassingFlash
                  d={centerD}
                  progress={flashP}
                  color={isPaper ? tokens.gold : tokens.yellow}
                  width={3.6}
                  lengthFraction={0.22}
                />
              )}
            </g>
          )
        })}
      </g>

      {/* Machined-Brass Zip-Tie Cinch Collar smoothly emerging around Physics Rope stage */}
      {tieVis > 0.02 && (
        <g
          transform={`translate(${TIE_X}, ${TIE_Y}) scale(${(0.74 + 0.26 * tieVis).toFixed(3)})`}
          opacity={tieVis}
          style={{ pointerEvents: 'none' }}
          filter="url(#studio-node-shadow)"
        >
          <circle
            cx={0}
            cy={0}
            r={30}
            fill={tokens.gold}
            fillOpacity={isPaper ? 0.12 : 0.2}
            filter={!isPaper ? 'url(#studio-soft-bloom)' : undefined}
          />
          <rect
            x={-9}
            y={-21}
            width={18}
            height={42}
            rx={8.5}
            fill={isPaper ? '#FFFFFF' : 'url(#studio-glass-body)'}
            stroke={tokens.gold}
            strokeWidth={2.2}
          />
          {[-8, 0, 8].map((ry) => (
            <line
              key={ry}
              x1={-4.5}
              y1={ry}
              x2={4.5}
              y2={ry}
              stroke={tokens.gold}
              strokeOpacity={0.88}
              strokeWidth={1.45}
              strokeLinecap="round"
            />
          ))}
          <KnockoutPill x={0} y={39} text="cinch · 4 wires" color={tokens.gold} tokens={tokens} minWidth={92} />
        </g>
      )}

      {/* 5 Tactile Smoked-Glass Beveled Nodes */}
      <g>
        {MELT_NODES.map((node) => (
          <SmokedGlassCardNode
            key={node.id}
            x={node.x}
            y={node.y}
            w={node.w}
            h={node.h}
            color={accentColor(tokens, node.colorKey)}
            isPaper={isPaper}
            sym={node.sym}
            label={node.name}
            showLeftPort={node.id !== 'a' && node.id !== 'b'}
            showRightPort={node.id !== 'o'}
          />
        ))}
      </g>
    </g>
  )
}
