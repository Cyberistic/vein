import { useMemo } from 'react'
import {
  IndicateRing,
  KnockoutPill,
  PassingFlash,
} from '../components/ManimPrimitives.tsx'
import {
  cubicPoint,
  labelZoomOpacity,
  manimSmooth,
  staggeredSmooth,
  type ManimTokens,
} from '../math/manim.ts'

export type SocketType = 'tensor' | 'weights' | 'residual' | 'logits'

export interface CompoundNodeState {
  readonly id: string
  readonly group: 'encoder' | 'attention' | 'decoder'
  readonly title: string
  readonly formula: string
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly inType: SocketType
  readonly outType: SocketType
}

export const INITIAL_COMPOUND_NODES: readonly CompoundNodeState[] = [
  // Group 1: Encoder
  { id: 'embed', group: 'encoder', title: 'Token Embed', formula: 'E · x', x: 96, y: 248, w: 194, h: 82, inType: 'tensor', outType: 'tensor' },
  { id: 'pos', group: 'encoder', title: 'Positional', formula: 'x + PE(t)', x: 96, y: 410, w: 194, h: 82, inType: 'tensor', outType: 'tensor' },

  // Group 2: Multi-Head Attention
  { id: 'qkv', group: 'attention', title: 'Projections', formula: 'Q, K, V = XW', x: 408, y: 222, w: 180, h: 84, inType: 'tensor', outType: 'weights' },
  { id: 'scores', group: 'attention', title: 'Scaled Dot', formula: 'QKᵀ / √dₖ', x: 642, y: 222, w: 180, h: 84, inType: 'weights', outType: 'weights' },
  { id: 'attn_out', group: 'attention', title: 'Weighted Sum', formula: 'softmax(·) V', x: 525, y: 396, w: 186, h: 84, inType: 'weights', outType: 'residual' },

  // Group 3: Decoder
  { id: 'norm', group: 'decoder', title: 'Add & Norm', formula: 'LN(x + z)', x: 944, y: 222, w: 168, h: 82, inType: 'residual', outType: 'residual' },
  { id: 'ffn', group: 'decoder', title: 'Feed-Forward', formula: 'GELU(zW₁)W₂', x: 944, y: 356, w: 168, h: 82, inType: 'residual', outType: 'logits' },
  { id: 'head', group: 'decoder', title: 'Output Head', formula: 'p(y | x)', x: 944, y: 490, w: 168, h: 82, inType: 'logits', outType: 'logits' },
]

export const COMPOUND_EDGES: readonly {
  readonly id: string
  readonly src: string
  readonly dst: string
  readonly type: SocketType
  readonly label?: string
}[] = [
  { id: 'ce0', src: 'embed', dst: 'pos', type: 'tensor' },
  { id: 'ce1', src: 'pos', dst: 'qkv', type: 'tensor', label: 'X ∈ ℝⁿˣᵈ' },
  { id: 'ce2', src: 'qkv', dst: 'scores', type: 'weights', label: 'Q, K' },
  { id: 'ce3', src: 'qkv', dst: 'attn_out', type: 'weights', label: 'V' },
  { id: 'ce4', src: 'scores', dst: 'attn_out', type: 'weights', label: 'αᵢⱼ' },
  { id: 'ce5', src: 'attn_out', dst: 'norm', type: 'residual', label: 'Z' },
  { id: 'ce6', src: 'norm', dst: 'ffn', type: 'residual' },
  { id: 'ce7', src: 'ffn', dst: 'head', type: 'logits' },
]

const GROUP_META: readonly {
  readonly id: 'encoder' | 'attention' | 'decoder'
  readonly label: string
  readonly subtitle: string
}[] = [
  { id: 'encoder', label: 'Encoder', subtitle: 'Embedding & Position' },
  { id: 'attention', label: 'Multi-Head Attention', subtitle: 'Attention(Q, K, V)' },
  { id: 'decoder', label: 'Decoder', subtitle: 'Residual & Logits' },
]

export function computeGroupBounds(
  nodes: readonly CompoundNodeState[],
  groupId: 'encoder' | 'attention' | 'decoder',
): { readonly x: number; readonly y: number; readonly w: number; readonly h: number } {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const n of nodes) {
    if (n.group !== groupId) continue
    minX = Math.min(minX, n.x)
    minY = Math.min(minY, n.y)
    maxX = Math.max(maxX, n.x + n.w)
    maxY = Math.max(maxY, n.y + n.h)
  }
  const padX = 28
  const padTop = 52
  const padBot = 26
  return {
    x: minX - padX,
    y: minY - padTop,
    w: maxX - minX + padX * 2,
    h: maxY - minY + padTop + padBot,
  }
}

interface CompoundSceneProps {
  readonly nodes: readonly CompoundNodeState[]
  readonly tokens: ManimTokens
  readonly isPaper: boolean
  readonly zoom: number
  readonly revealT: number
  readonly nowS: number
  readonly focusedGroup: 'attention' | null
  readonly indicate: { readonly id: string; readonly startS: number } | null
  readonly onNodePointerDown: (e: React.PointerEvent<SVGGElement>, id: string) => void
}

export function CompoundScene(props: CompoundSceneProps) {
  const {
    nodes,
    tokens,
    isPaper,
    zoom,
    revealT,
    nowS,
    focusedGroup,
    indicate,
    onNodePointerDown,
  } = props

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes])
  const pillOp = labelZoomOpacity(zoom)

  const socketColor = (t: SocketType): string => {
    switch (t) {
      case 'tensor':
        return tokens.blue
      case 'weights':
        return tokens.gold
      case 'residual':
        return tokens.green
      case 'logits':
        return tokens.purple
    }
  }

  return (
    <g>
      {/* Subtle equation header */}
      <text
        x={640}
        y={56}
        textAnchor="middle"
        fill={tokens.inkMuted}
        opacity={staggeredSmooth(revealT, 0, 0.35)}
        fontFamily='"STIX Two Text", Georgia, serif'
        fontStyle="italic"
        fontSize={18.5}
        style={{ userSelect: 'none' }}
      >
        Attention(Q, K, V) = softmax(QKᵀ / √d
        <tspan baselineShift="sub" fontSize="0.65em" fontStyle="normal">
          k
        </tspan>
        ) V
      </text>

      {/* Cytoscape-style :parent Translucent Dashed Compound Groups (auto-fitted bounds!) */}
      {GROUP_META.map((grp, gIdx) => {
        const b = computeGroupBounds(nodes, grp.id)
        const drawP = staggeredSmooth(revealT, gIdx * 0.1, 0.45)
        const isFocus = focusedGroup === grp.id
        const accent =
          grp.id === 'encoder' ? tokens.blue : grp.id === 'attention' ? tokens.gold : tokens.purple

        return (
          <g key={grp.id} opacity={drawP}>
            <rect
              x={b.x}
              y={b.y}
              width={b.w}
              height={b.h}
              rx={16}
              fill={tokens.groupFill}
              stroke={accent}
              strokeOpacity={isFocus ? 0.85 : 0.42}
              strokeWidth={isFocus ? 2.1 : 1.35}
              strokeDasharray="7 5"
            />
            <text
              x={b.x + 18}
              y={b.y + 24}
              fill={accent}
              fontFamily='"STIX Two Text", Georgia, serif'
              fontStyle="italic"
              fontWeight={600}
              fontSize={17}
              style={{ userSelect: 'none' }}
            >
              {grp.label}
            </text>
            <text
              x={b.x + b.w - 16}
              y={b.y + 24}
              textAnchor="end"
              fill={tokens.inkMuted}
              opacity={0.75 * pillOp}
              fontFamily='"IBM Plex Mono", monospace'
              fontSize={10}
              style={{ userSelect: 'none' }}
            >
              {grp.subtitle}
            </text>
          </g>
        )
      })}

      {/* Smooth Cubic Bézier Edges Connecting Typed Sockets (pills rendered in top layer!) */}
      {COMPOUND_EDGES.map((edge, idx) => {
        const src = nodeMap.get(edge.src)
        const dst = nodeMap.get(edge.dst)
        if (src === undefined || dst === undefined) return null

        const vertical = Math.abs(dst.y - src.y) > Math.abs(dst.x - src.x) * 0.85
        let x0 = 0
        let y0 = 0
        let x1 = 0
        let y1 = 0
        let c1x = 0
        let c1y = 0
        let c2x = 0
        let c2y = 0

        if (vertical && dst.y > src.y) {
          x0 = src.x + src.w * 0.5
          y0 = src.y + src.h
          x1 = dst.x + dst.w * 0.5
          y1 = dst.y
          const dy = Math.max(36, (y1 - y0) * 0.5)
          c1x = x0
          c1y = y0 + dy
          c2x = x1
          c2y = y1 - dy
        } else {
          x0 = src.x + src.w
          y0 = src.y + src.h * 0.5
          x1 = dst.x
          y1 = dst.y + dst.h * 0.5
          const dx = Math.max(46, Math.abs(x1 - x0) * 0.45)
          c1x = x0 + dx
          c1y = y0
          c2x = x1 - dx
          c2y = y1
        }

        const d = `M ${x0} ${y0} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x1} ${y1}`
        const drawP = staggeredSmooth(revealT, 0.22 + idx * 0.05, 0.45)
        const color = socketColor(edge.type)
        const phase = ((nowS * 0.48 + idx * 0.24) % 2.2) / 0.85
        const flashP = phase >= 0 && phase <= 1 ? manimSmooth(phase) : 0

        return (
          <g key={edge.id}>
            <path
              d={d}
              fill="none"
              stroke={color}
              strokeWidth={1.9}
              strokeOpacity={0.62}
              markerEnd="url(#manim-arrow)"
              pathLength={1}
              strokeDasharray="1"
              strokeDashoffset={1 - drawP}
            />
            {drawP >= 0.98 && flashP > 0 && (
              <PassingFlash d={d} progress={flashP} color={color} width={3.2} lengthFraction={0.25} />
            )}
          </g>
        )
      })}

      {/* Dedicated Top Layer for Edge Tensor Pills (always above PassingFlash slivers!) */}
      <g>
        {COMPOUND_EDGES.map((edge, idx) => {
          if (edge.label === undefined) return null
          const src = nodeMap.get(edge.src)
          const dst = nodeMap.get(edge.dst)
          if (src === undefined || dst === undefined) return null
          const drawP = staggeredSmooth(revealT, 0.22 + idx * 0.05, 0.45)
          if (drawP <= 0.85) return null

          const vertical = Math.abs(dst.y - src.y) > Math.abs(dst.x - src.x) * 0.85
          let x0 = 0
          let y0 = 0
          let x1 = 0
          let y1 = 0
          let c1x = 0
          let c1y = 0
          let c2x = 0
          let c2y = 0
          if (vertical && dst.y > src.y) {
            x0 = src.x + src.w * 0.5
            y0 = src.y + src.h
            x1 = dst.x + dst.w * 0.5
            y1 = dst.y
            const dy = Math.max(36, (y1 - y0) * 0.5)
            c1x = x0
            c1y = y0 + dy
            c2x = x1
            c2y = y1 - dy
          } else {
            x0 = src.x + src.w
            y0 = src.y + src.h * 0.5
            x1 = dst.x
            y1 = dst.y + dst.h * 0.5
            const dx = Math.max(46, Math.abs(x1 - x0) * 0.45)
            c1x = x0 + dx
            c1y = y0
            c2x = x1 - dx
            c2y = y1
          }
          const [lx, ly] = cubicPoint(0.5, x0, y0, c1x, c1y, c2x, c2y, x1, y1)
          return (
            <KnockoutPill
              key={`pill-${edge.id}`}
              x={lx}
              y={ly}
              text={edge.label}
              color={socketColor(edge.type)}
              tokens={tokens}
              opacity={pillOp}
              minWidth={34}
            />
          )
        })}
      </g>

      {/* Editorial Math Nodes with LiteGraph-Inspired Colored Typed Ring Sockets */}
      {nodes.map((node, idx) => {
        const drawP = staggeredSmooth(revealT, 0.14 + idx * 0.05, 0.42)
        const inCol = socketColor(node.inType)
        const outCol = socketColor(node.outType)
        const indP =
          indicate !== null && indicate.id === node.id
            ? Math.min(1, Math.max(0, (nowS - indicate.startS) / 0.6))
            : 0

        return (
          <g
            key={node.id}
            style={{ cursor: 'grab' }}
            onPointerDown={(e) => onNodePointerDown(e, node.id)}
          >
            {indP > 0 && indP < 1 && (
              <IndicateRing
                cx={node.x + node.w * 0.5}
                cy={node.y + node.h * 0.5}
                baseR={Math.max(node.w, node.h) * 0.44}
                progress={manimSmooth(indP)}
                color={outCol}
              />
            )}

            <rect
              x={node.x}
              y={node.y}
              width={node.w}
              height={node.h}
              rx={12}
              fill={tokens.nodeFill}
              fillOpacity={0.97 * drawP}
              stroke={outCol}
              strokeOpacity={isPaper ? 0.85 : 0.72}
              strokeWidth={1.65}
              pathLength={1}
              strokeDasharray="1"
              strokeDashoffset={1 - drawP}
            />

            {/* LiteGraph-style hairline ring typed sockets */}
            <circle
              cx={node.x}
              cy={node.y + node.h * 0.5}
              r={4.5}
              fill={tokens.nodeFill}
              stroke={inCol}
              strokeWidth={2}
              opacity={drawP}
            />
            <circle
              cx={node.x + node.w}
              cy={node.y + node.h * 0.5}
              r={4.5}
              fill={tokens.nodeFill}
              stroke={outCol}
              strokeWidth={2}
              opacity={drawP}
            />

            {/* Editorial node title + mathematical expression */}
            <text
              x={node.x + node.w * 0.5}
              y={node.y + 29}
              textAnchor="middle"
              dominantBaseline="central"
              fill={tokens.inkMuted}
              opacity={drawP * 0.9}
              fontFamily='"STIX Two Text", Georgia, serif'
              fontSize={13.5}
              style={{ userSelect: 'none', pointerEvents: 'none' }}
            >
              {node.title}
            </text>
            <text
              x={node.x + node.w * 0.5}
              y={node.y + 55}
              textAnchor="middle"
              dominantBaseline="central"
              fill={tokens.ink}
              opacity={drawP}
              fontFamily='"STIX Two Text", "CMU Serif", Georgia, serif'
              fontStyle="italic"
              fontWeight={500}
              fontSize={18}
              style={{ userSelect: 'none', pointerEvents: 'none' }}
            >
              {node.formula}
            </text>
          </g>
        )
      })}
    </g>
  )
}
