// Chapter IV: Universal 10-SDF-Style Geometry Morph
// Continuously morphs live connected nodes across 7 closed 48-vertex contours:
//   Circle -> Rounded -> Hexagon -> Diamond -> IC Chip -> Logic Gate -> Cylinder
// with synchronized socket tracking & smooth Bézier edges!

import { useMemo } from 'react'
import { MathSymbol, PassingFlash } from '../components/StudioPrimitives.tsx'
import { accentColor, clamp01, manimSmooth, type AccentKey, type StudioTokens } from '../math/motion.ts'
import { MORPH_SHAPE_ORDER, morphClosedContours, sampleShapeContour } from '../math/shapes.ts'

interface ShapeNode {
  readonly id: string
  readonly sym: string
  readonly name: string
  readonly colorKey: AccentKey
  readonly cx: number
  readonly cy: number
  readonly rx: number
  readonly ry: number
}

const SHAPE_NODES: readonly ShapeNode[] = [
  { id: 's0', sym: 'x', name: 'Signal', colorKey: 'blue', cx: 210, cy: 368, rx: 56, ry: 42 },
  { id: 's1', sym: 'H₁', name: 'Filter A', colorKey: 'purple', cx: 480, cy: 224, rx: 64, ry: 44 },
  { id: 's2', sym: 'H₂', name: 'Filter B', colorKey: 'teal', cx: 480, cy: 512, rx: 64, ry: 44 },
  { id: 's3', sym: 'Σ', name: 'Combine', colorKey: 'gold', cx: 775, cy: 368, rx: 68, ry: 48 },
  { id: 's4', sym: 'σ', name: 'Normalize', colorKey: 'green', cx: 1055, cy: 244, rx: 62, ry: 42 },
  { id: 's5', sym: 'y', name: 'Store', colorKey: 'coral', cx: 1055, cy: 492, rx: 62, ry: 42 },
]

const SHAPE_EDGES: readonly (readonly [string, string])[] = [
  ['s0', 's1'],
  ['s0', 's2'],
  ['s1', 's3'],
  ['s2', 's3'],
  ['s3', 's4'],
  ['s3', 's5'],
]

interface ShapeMorphChapterProps {
  readonly t: number
  readonly nowS: number
  readonly tokens: StudioTokens
  readonly isPaper: boolean
}

export function ShapeMorphChapter({ t, nowS, tokens, isPaper }: ShapeMorphChapterProps) {
  const segCount = MORPH_SHAPE_ORDER.length - 1
  const scaled = clamp01(t) * segCount
  const idx = Math.min(segCount - 1, Math.floor(scaled))
  const localEase = manimSmooth(scaled - idx)

  // Precompute all 7 contours for each node size cleanly once.
  const precomputed = useMemo(() => {
    return SHAPE_NODES.map((n) => ({
      node: n,
      contours: MORPH_SHAPE_ORDER.map((s) => sampleShapeContour(s.kind, n.rx, n.ry, 48)),
    }))
  }, [])

  const morphed = precomputed.map(({ node, contours }) => {
    const res = morphClosedContours(contours[idx]!, contours[idx + 1]!, localEase)
    return { node, ...res }
  })
  const morphMap = new Map(morphed.map((m) => [m.node.id, m]))

  const labelA = MORPH_SHAPE_ORDER[idx]!.label
  const labelB = MORPH_SHAPE_ORDER[idx + 1]!.label
  const stageText = localEase < 0.06 ? labelA : localEase > 0.94 ? labelB : `${labelA}  →  ${labelB}`

  // Show subtle elliptical top cap accent when near Cylinder (idx == 5 -> 6).
  const cylCapOp = clamp01(scaled - 5.15) / 0.85

  return (
    <g>
      <text
        x={640}
        y={56}
        textAnchor="middle"
        fill={tokens.inkMuted}
        fontFamily='"STIX Two Text", Georgia, serif'
        fontStyle="italic"
        fontSize={18}
        style={{ userSelect: 'none' }}
      >
        ∂Ω(u, t) = (1 − α) C
        <tspan baselineShift="sub" fontSize="0.65em" fontStyle="normal">
          A
        </tspan>
        (u) + α C
        <tspan baselineShift="sub" fontSize="0.65em" fontStyle="normal">
          B
        </tspan>
        (u)
        <tspan
          dx="18"
          fontFamily='"IBM Plex Mono", ui-monospace, monospace'
          fontStyle="normal"
          fontSize={12.5}
          fill={tokens.blue}
        >
          {`48-vertex contour morph · ${stageText}`}
        </tspan>
      </text>

      {/* Live Connected Edges Tracking Moving Boundary Sockets */}
      <g>
        {SHAPE_EDGES.map(([sId, dId], eIdx) => {
          const s = morphMap.get(sId)!
          const d = morphMap.get(dId)!
          const x0 = s.node.cx + s.rightX
          const y0 = s.node.cy
          const x1 = d.node.cx + d.leftX
          const y1 = d.node.cy
          const dx = Math.max(54, Math.abs(x1 - x0) * 0.44)
          const pathD = `M ${x0.toFixed(1)} ${y0.toFixed(1)} C ${(x0 + dx).toFixed(1)} ${y0.toFixed(1)}, ${(x1 - dx).toFixed(1)} ${y1.toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`
          const col = accentColor(tokens, s.node.colorKey)
          const phase = ((nowS * 0.48 + eIdx * 0.25) % 2.4) / 0.85
          const flashP = phase >= 0 && phase <= 1 ? manimSmooth(phase) : 0
          return (
            <g key={`${sId}-${dId}`}>
              <path d={pathD} fill="none" stroke={col} strokeWidth={2.1} strokeOpacity={0.74} />
              {flashP > 0 && (
                <PassingFlash d={pathD} progress={flashP} color={isPaper ? tokens.gold : tokens.yellow} width={3.2} />
              )}
            </g>
          )
        })}
      </g>

      {/* Morphing Nodes */}
      <g>
        {morphed.map(({ node, d, leftX, rightX }) => {
          const col = accentColor(tokens, node.colorKey)
          return (
            <g key={node.id} transform={`translate(${node.cx}, ${node.cy})`}>
              <path d={d} fill={tokens.nodeFill} />
              <path d={d} fill={col} fillOpacity={isPaper ? 0.08 : 0.12} />
              <path
                d={d}
                fill="none"
                stroke={col}
                strokeWidth={2.1}
                strokeLinejoin="round"
                filter={!isPaper ? 'url(#studio-soft-glow)' : undefined}
              />
              {cylCapOp > 0.05 && (
                <ellipse
                  cx={0}
                  cy={-node.ry * 0.82}
                  rx={node.rx * 0.91}
                  ry={node.ry * 0.26}
                  fill="none"
                  stroke={col}
                  strokeOpacity={cylCapOp * 0.65}
                  strokeWidth={1.4}
                />
              )}
              <MathSymbol x={0} y={-8} base={node.sym} size={20} fill={tokens.ink} />
              <text
                x={0}
                y={16}
                textAnchor="middle"
                dominantBaseline="central"
                fill={tokens.inkMuted}
                fontFamily='"STIX Two Text", Georgia, serif'
                fontStyle="italic"
                fontSize={12.5}
                style={{ userSelect: 'none' }}
              >
                {node.name}
              </text>
              {/* Synchronized boundary-tracking sockets */}
              {node.id !== 's0' && (
                <circle cx={leftX} cy={0} r={4.2} fill={tokens.bg} stroke={col} strokeWidth={1.9} />
              )}
              {node.id !== 's4' && node.id !== 's5' && (
                <circle cx={rightX} cy={0} r={4.2} fill={tokens.bg} stroke={col} strokeWidth={1.9} />
              )}
            </g>
          )
        })}
      </g>
    </g>
  )
}
