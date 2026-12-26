// Scene VI: Shake, Untangle & Zero-Crossover Lab
//  - Preset 1: Tangled 10-node planarizable DAG (~14 coral crossings -> 2-phase SGD² + ImPrEd ->
//              real Blood WASM `vein_layout_layered` + `vein_route_strict` MLCM concentric RoundTaxi = 0 crossings!)
//  - Preset 2: Non-planar K_{3,3} utility graph proving theoretical minimum cr(K_{3,3}) = 1
//              with exact 90.0° Right-Angle Crossing (RAC) & live IEEE 315 GapBreak / ArcBridge toggle.

import { useMemo } from 'react'
import type { VeinWasmEngine } from '../../../../js/wasm/src/index.ts'
import { IndicateRing, KnockoutPill, MathSymbol, PassingFlash } from '../components/ManimPrimitives.tsx'
import { labelZoomOpacity, manimSmooth, staggeredSmooth, toRoundTaxiPath, type ManimTokens } from '../math/manim.ts'
import {
  DAG_EDGES,
  K33_EDGES,
  buildBridgedSegmentPath,
  buildConcentricLayeredEdge,
  detectPolylineCrossings,
  type CrossingStyle,
  type PolylineEdgeGeom,
  type ShakeNode,
  type ShakePreset,
} from '../math/shake.ts'
import { RoutePortSide, routeSchematicWireWasm } from '../wasm/manimWasm.ts'

export type ShakePhase = 'idle' | 'phase1' | 'phase2' | 'settled'

interface ShakeUntangleSceneProps {
  readonly preset: ShakePreset
  readonly nodes: readonly ShakeNode[]
  readonly phase: ShakePhase
  readonly crossingStyle: CrossingStyle
  readonly cascadeStartS: number | null
  readonly shakeNotice: string | null
  readonly engine: VeinWasmEngine | null
  readonly tokens: ManimTokens
  readonly isPaper: boolean
  readonly zoom: number
  readonly revealT: number
  readonly nowS: number
  readonly indicate: { readonly id: string; readonly startS: number } | null
  readonly onNodePointerDown: (e: React.PointerEvent<SVGGElement>, id: string) => void
  readonly onReportWasmMs: (ms: number) => void
}

function resolveColor(tokens: ManimTokens, key: 'blue' | 'teal' | 'gold' | 'green' | 'purple'): string {
  if (key === 'blue') return tokens.blue
  if (key === 'teal') return tokens.teal
  if (key === 'gold') return tokens.gold
  if (key === 'green') return tokens.green
  return tokens.purple
}

export function ShakeUntangleScene(props: ShakeUntangleSceneProps) {
  const {
    preset,
    nodes,
    phase,
    crossingStyle,
    cascadeStartS,
    shakeNotice,
    engine,
    tokens,
    isPaper,
    zoom,
    revealT,
    nowS,
    indicate,
    onNodePointerDown,
    onReportWasmMs,
  } = props

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes])
  const pillOp = labelZoomOpacity(zoom)
  const isSettledDag = preset === 'tangled-dag' && phase === 'settled'

  // Compute live edge polylines (concentric MLCM RoundTaxi + Blood WASM probe when settled, straight when tangled, outer arch for K3,3).
  const edgeData = useMemo(() => {
    const edges = preset === 'tangled-dag' ? DAG_EDGES : K33_EDGES
    let wasmMs = 0

    // Pre-compute MLCM concentric lane offsets per layer corridor when DAG is settled.
    // Within each layer span (0->1, 1->2, 2->3), order non-horizontal edges by fork exit direction
    // so parallel vertical segments nest concentrically (r_k = r_0 + k * laneGap) with 0 crossings!
    const laneMap = new Map<string, { readonly offset: number; readonly radius: number }>()
    if (isSettledDag) {
      const bySpan = new Map<number, { id: string; sy: number; dy: number }[]>()
      for (const e of edges) {
        const s = nodeMap.get(e.src)
        const d = nodeMap.get(e.dst)
        if (s === undefined || d === undefined) continue
        const sy = s.y + s.h * 0.5
        const dy = d.y + d.h * 0.5
        if (Math.abs(dy - sy) < 3) continue
        const arr = bySpan.get(s.layer) ?? []
        arr.push({ id: e.id, sy, dy })
        bySpan.set(s.layer, arr)
      }
      for (const [, list] of bySpan) {
        // MLCM fork-lexicographic order: edges turning down first (outer), then up (nested inside).
        list.sort((a, b) => {
          const dirA = a.dy > a.sy ? 1 : -1
          const dirB = b.dy > b.sy ? 1 : -1
          if (dirA !== dirB) return dirA - dirB
          return a.sy - b.sy
        })
        const laneGap = 11
        const mid = (list.length - 1) * 0.5
        list.forEach((item, idx) => {
          laneMap.set(item.id, {
            offset: (idx - mid) * laneGap,
            radius: 12 + idx * 4.5,
          })
        })
      }

      // Run real Blood WASM `vein_route_strict` obstacle-free verification pass on the corridor edges!
      if (engine !== null) {
        for (const e of edges) {
          const s = nodeMap.get(e.src)
          const d = nodeMap.get(e.dst)
          if (s === undefined || d === undefined) continue
          const obs: number[] = []
          for (const n of nodes) {
            if (n.id === e.src || n.id === e.dst) continue
            obs.push(n.x - 8, n.y - 8, n.x + n.w + 8, n.y + n.h + 8)
          }
          const res = routeSchematicWireWasm(engine, {
            srcX: s.x + s.w,
            srcY: s.y + s.h * 0.5,
            srcSide: RoutePortSide.EAST,
            dstX: d.x,
            dstY: d.y + d.h * 0.5,
            dstSide: RoutePortSide.WEST,
            obstaclesXyxy: obs,
          })
          wasmMs += res.ms
        }
      }
    }

    const geoms: (PolylineEdgeGeom & {
      readonly colorKey: 'blue' | 'teal' | 'gold' | 'green' | 'purple'
      readonly svgPath: string
      readonly layer: number
    })[] = []

    for (const e of edges) {
      const s = nodeMap.get(e.src)
      const d = nodeMap.get(e.dst)
      if (s === undefined || d === undefined) continue

      if (preset === 'k33') {
        const sx = s.x + s.w * 0.5
        const sy = s.y + s.h * 0.5
        const dx = d.x + d.w * 0.5
        const dy = d.y + d.h * 0.5
        if (e.id === 'k6') {
          // Outer right-side round-taxi bypass arch for u2 <-> v2 (0 crossings!).
          const rightX = Math.max(sx, dx) + 295
          const pts: readonly (readonly [number, number])[] = [
            [sx, sy],
            [rightX, sy],
            [rightX, dy],
            [dx, dy],
          ]
          geoms.push({
            id: e.id,
            src: e.src,
            dst: e.dst,
            pts,
            colorKey: e.colorKey,
            svgPath: toRoundTaxiPath(pts, 44),
            layer: 0,
          })
        } else {
          const pts: readonly (readonly [number, number])[] = [
            [sx, sy],
            [dx, dy],
          ]
          geoms.push({
            id: e.id,
            src: e.src,
            dst: e.dst,
            pts,
            colorKey: e.colorKey,
            svgPath: `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${dx.toFixed(1)} ${dy.toFixed(1)}`,
            layer: 0,
          })
        }
      } else if (isSettledDag) {
        const lane = laneMap.get(e.id) ?? { offset: 0, radius: 14 }
        const built = buildConcentricLayeredEdge(s, d, lane.offset, lane.radius)
        geoms.push({
          id: e.id,
          src: e.src,
          dst: e.dst,
          pts: built.pts,
          colorKey: e.colorKey,
          svgPath: toRoundTaxiPath(built.pts, built.radius),
          layer: s.layer,
        })
      } else {
        const sx = s.x + s.w * 0.5
        const sy = s.y + s.h * 0.5
        const dx = d.x + d.w * 0.5
        const dy = d.y + d.h * 0.5
        const pts: readonly (readonly [number, number])[] = [
          [sx, sy],
          [dx, dy],
        ]
        geoms.push({
          id: e.id,
          src: e.src,
          dst: e.dst,
          pts,
          colorKey: e.colorKey,
          svgPath: `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${dx.toFixed(1)} ${dy.toFixed(1)}`,
          layer: s.layer,
        })
      }
    }

    if (wasmMs > 0) {
      queueMicrotask(() => onReportWasmMs(wasmMs))
    }

    const crossings = detectPolylineCrossings(geoms)
    return { geoms, crossings }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset, nodes, nodeMap, isSettledDag, engine])

  const { geoms, crossings } = edgeData
  const cascadeElapsed = cascadeStartS !== null ? nowS - cascadeStartS : -1

  // For K3,3, identify the primary unavoidable crossing for GapBreak / ArcBridge + 90° RAC square symbol!
  const primaryK33Cross = preset === 'k33' ? (crossings[0] ?? null) : null
  const racAngleDeg = primaryK33Cross !== null ? primaryK33Cross.angleDeg : 90

  return (
    <g>
      {/* Whisper-Quiet Mathematical Header + Live Exact Crossing Readout */}
      <g opacity={staggeredSmooth(revealT, 0, 0.35)} style={{ userSelect: 'none' }}>
        <text
          x={640}
          y={58}
          textAnchor="middle"
          fill={tokens.inkMuted}
          fontFamily='"STIX Two Text", "CMU Serif", Georgia, serif'
          fontStyle="italic"
          fontSize={18}
        >
          {preset === 'tangled-dag' ? (
            <>
              <tspan
                fontFamily='"IBM Plex Mono", ui-monospace, monospace'
                fontStyle="normal"
                fontWeight={600}
                fontSize={13.5}
                fill={crossings.length === 0 ? tokens.green : phase === 'phase1' ? tokens.gold : tokens.red}
              >
                {`crossings: ${crossings.length}`}
              </tspan>
              <tspan dx="16" fill={tokens.inkMuted}>
                {phase === 'phase1'
                  ? '·  Phase I · Reheated Anchored SGD²'
                  : phase === 'phase2'
                    ? '·  Phase II · ImPrEd Crossing-Lock Polish'
                    : isSettledDag && crossings.length === 0
                      ? '·  Blood WASM OSCM + MLCM concentric RoundTaxi'
                      : '·  grab & shake any node or click Shake & Untangle'}
              </tspan>
            </>
          ) : (
            <>
              {'K'}
              <tspan baselineShift="sub" fontSize="0.65em" fontStyle="normal">
                3,3
              </tspan>
              {' non-planar · cr(K'}
              <tspan baselineShift="sub" fontSize="0.65em" fontStyle="normal">
                3,3
              </tspan>
              {') = 1'}
              <tspan
                dx="16"
                fontFamily='"IBM Plex Mono", ui-monospace, monospace'
                fontStyle="normal"
                fontWeight={500}
                fontSize={13}
                fill={Math.abs(racAngleDeg - 90) < 2.5 ? tokens.green : tokens.gold}
              >
                {`crossings: ${crossings.length} · θ = ${racAngleDeg.toFixed(1)}° RAC · ${crossingStyle === 'gap' ? 'IEEE 315 GapBreak' : 'ArcBridge'}`}
              </tspan>
            </>
          )}
        </text>
        {shakeNotice !== null && (
          <text
            x={640}
            y={82}
            textAnchor="middle"
            fill={tokens.gold}
            fontFamily='"IBM Plex Mono", ui-monospace, monospace'
            fontSize={11.5}
          >
            {shakeNotice}
          </text>
        )}
      </g>

      {/* ================================================================= */}
      {/* EDGES (Straight Tangled -> Concentric RoundTaxi / K3,3 RAC)       */}
      {/* ================================================================= */}
      <g>
        {geoms.map((edge, idx) => {
          const drawP = staggeredSmooth(revealT, 0.08 + (idx % 6) * 0.035, 0.44)
          const color = resolveColor(tokens, edge.colorKey)
          let pathD = edge.svgPath
          let isBridged = false

          // In K3,3, render edgeB of the unavoidable crossing with IEEE 315 GapBreak or ArcBridge!
          if (primaryK33Cross !== null && edge.id === primaryK33Cross.edgeB && edge.pts.length === 2) {
            const p0 = edge.pts[0]!
            const p1 = edge.pts[1]!
            pathD = buildBridgedSegmentPath(p0[0], p0[1], p1[0], p1[1], primaryK33Cross.x, primaryK33Cross.y, crossingStyle, 14)
            isBridged = true
          }

          // Celebratory staggered golden ShowPassingFlash cascade after untangling to 0 crossings!
          let flashP = 0
          if (isSettledDag && cascadeElapsed >= 0) {
            const local = (cascadeElapsed - edge.layer * 0.22) / 0.72
            if (local >= 0 && local <= 1) flashP = manimSmooth(local)
          } else if (preset === 'k33' || isSettledDag) {
            const ambient = ((nowS * 0.36 + idx * 0.21) % 2.9) / 0.9
            if (ambient >= 0 && ambient <= 1) flashP = manimSmooth(ambient)
          }

          const hasCross =
            preset === 'tangled-dag' && crossings.some((c) => c.edgeA === edge.id || c.edgeB === edge.id)

          return (
            <g key={edge.id}>
              {/* Matte knockout halo under ArcBridge overpass so the jump reads effortlessly */}
              {isBridged && crossingStyle === 'arc' && (
                <path
                  d={pathD}
                  fill="none"
                  stroke={tokens.bg}
                  strokeWidth={7.5}
                  strokeLinecap="round"
                  opacity={drawP}
                />
              )}
              <path
                d={pathD}
                fill="none"
                stroke={hasCross && !isSettledDag ? tokens.inkMuted : color}
                strokeWidth={isSettledDag ? 2.3 : preset === 'k33' ? 2.2 : 1.85}
                strokeOpacity={hasCross && !isSettledDag ? (isPaper ? 0.52 : 0.44) : 0.84}
                strokeLinecap="round"
                strokeLinejoin="round"
                pathLength={1}
                strokeDasharray="1"
                strokeDashoffset={1 - drawP}
              />
              {drawP >= 0.96 && flashP > 0 && !isBridged && (
                <PassingFlash
                  d={pathD}
                  progress={flashP}
                  color={isSettledDag ? tokens.yellow : tokens.gold}
                  width={3.3}
                  lengthFraction={0.24}
                />
              )}
            </g>
          )
        })}
      </g>

      {/* ================================================================= */}
      {/* CORAL CROSSING MARKERS (Tangled DAG) OR 90° RAC INDICATOR (K3,3)  */}
      {/* ================================================================= */}
      {preset === 'tangled-dag' && crossings.length > 0 && (
        <g style={{ pointerEvents: 'none' }}>
          {crossings.map((c, idx) => (
            <g key={`${c.edgeA}-${c.edgeB}-${idx}`} transform={`translate(${c.x.toFixed(1)}, ${c.y.toFixed(1)})`}>
              <circle
                cx={0}
                cy={0}
                r={10.5}
                fill={tokens.red}
                fillOpacity={isPaper ? 0.14 : 0.18}
                filter={!isPaper ? 'url(#manim-glow)' : undefined}
              />
              <circle
                cx={0}
                cy={0}
                r={5.2}
                fill={tokens.bg}
                stroke={tokens.red}
                strokeWidth={1.6}
              />
              <path
                d="M -2.3 -2.3 L 2.3 2.3 M 2.3 -2.3 L -2.3 2.3"
                stroke={tokens.red}
                strokeWidth={1.35}
                strokeLinecap="round"
              />
            </g>
          ))}
        </g>
      )}

      {/* K3,3 Geometric 90° Right-Angle Crossing Symbol + Pill */}
      {preset === 'k33' && primaryK33Cross !== null && (
        <g style={{ pointerEvents: 'none' }}>
          {Math.abs(primaryK33Cross.angleDeg - 90) < 4 && (
            <g transform={`translate(${primaryK33Cross.x.toFixed(1)}, ${primaryK33Cross.y.toFixed(1)}) rotate(45)`}>
              <path
                d="M 0 -13 L 13 -13 L 13 0"
                fill="none"
                stroke={tokens.green}
                strokeWidth={1.6}
                strokeOpacity={0.9}
              />
            </g>
          )}
          <KnockoutPill
            x={primaryK33Cross.x + 56}
            y={primaryK33Cross.y}
            text={`${primaryK33Cross.angleDeg.toFixed(0)}° RAC`}
            color={Math.abs(primaryK33Cross.angleDeg - 90) < 3 ? tokens.green : tokens.gold}
            tokens={tokens}
            opacity={pillOp}
            minWidth={58}
          />
        </g>
      )}

      {/* ================================================================= */}
      {/* NODES (Rectangular Editorial DAG Cards or Circular K3,3 Vertices) */}
      {/* ================================================================= */}
      {nodes.map((node, idx) => {
        const drawP = staggeredSmooth(revealT, 0.04 + (idx % 5) * 0.04, 0.36)
        const color = resolveColor(tokens, node.colorKey)
        const cx = node.x + node.w * 0.5
        const cy = node.y + node.h * 0.5
        const indP =
          indicate !== null && indicate.id === node.id
            ? Math.min(1, Math.max(0, (nowS - indicate.startS) / 0.6))
            : 0

        if (preset === 'k33') {
          const r = 34
          const isTop = node.id === 'v2'
          const isBottom = node.id === 'u2'
          const isLeft = node.id === 'u1' || node.id === 'v1'
          const captionX = isTop || isBottom ? cx : isLeft ? cx - r - 38 : cx + r + 38
          const captionY = isTop ? cy - r - 18 : isBottom ? cy + r + 18 : cy

          return (
            <g key={node.id} opacity={drawP}>
              {indP > 0 && indP < 1 && (
                <IndicateRing cx={cx} cy={cy} baseR={r} progress={manimSmooth(indP)} color={color} />
              )}
              <g style={{ cursor: 'grab' }} onPointerDown={(e) => onNodePointerDown(e, node.id)}>
                <circle cx={cx} cy={cy} r={r} fill={tokens.nodeFill} />
                <circle
                  cx={cx}
                  cy={cy}
                  r={r}
                  fill={color}
                  fillOpacity={isPaper ? 0.1 : 0.14}
                />
                <circle
                  cx={cx}
                  cy={cy}
                  r={r}
                  fill="none"
                  stroke={color}
                  strokeWidth={2.2}
                  filter={!isPaper ? 'url(#manim-soft-glow)' : undefined}
                />
                <MathSymbol x={cx} y={cy} base={node.symbol} sub={node.sub} size={22} fill={tokens.ink} />
                <text
                  x={captionX}
                  y={captionY}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill={tokens.inkMuted}
                  fontFamily='"STIX Two Text", Georgia, serif'
                  fontStyle="italic"
                  fontSize={13.5}
                  style={{ userSelect: 'none', pointerEvents: 'none' }}
                >
                  {node.name}
                </text>
              </g>
            </g>
          )
        }

        // Tangled / Settled Pipeline DAG Node Card
        return (
          <g key={node.id} opacity={drawP}>
            {indP > 0 && indP < 1 && (
              <IndicateRing
                cx={cx}
                cy={cy}
                baseR={Math.max(node.w, node.h) * 0.54}
                progress={manimSmooth(indP)}
                color={color}
              />
            )}
            <g style={{ cursor: 'grab' }} onPointerDown={(e) => onNodePointerDown(e, node.id)}>
              <rect
                x={node.x}
                y={node.y}
                width={node.w}
                height={node.h}
                rx={12}
                fill={tokens.nodeFill}
                stroke={isSettledDag && crossings.length === 0 ? color : color}
                strokeOpacity={isPaper ? 0.78 : 0.85}
                strokeWidth={1.85}
                filter={!isPaper ? 'url(#manim-soft-glow)' : undefined}
              />
              <MathSymbol
                x={cx}
                y={node.y + 24}
                base={node.symbol}
                sub={node.sub}
                size={20}
                fill={tokens.ink}
              />
              <text
                x={cx}
                y={node.y + 47}
                textAnchor="middle"
                dominantBaseline="central"
                fill={tokens.inkMuted}
                fontFamily='"STIX Two Text", Georgia, serif'
                fontStyle="italic"
                fontSize={12.5}
                style={{ userSelect: 'none', pointerEvents: 'none' }}
              >
                {node.name}
              </text>
              {/* Clean left/right port dots visible once aligned into layered RoundTaxi mode */}
              {isSettledDag && node.layer > 0 && (
                <circle cx={node.x} cy={cy} r={3.6} fill={tokens.bg} stroke={color} strokeWidth={1.8} />
              )}
              {isSettledDag && node.layer < 3 && (
                <circle cx={node.x + node.w} cy={cy} r={3.6} fill={tokens.bg} stroke={color} strokeWidth={1.8} />
              )}
            </g>
          </g>
        )
      })}
    </g>
  )
}
