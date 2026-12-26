// Scene V: Expressive Decoupled Wires Lab
// Demonstrates architectural decoupling between nodes and pluggable connection drivers:
//   1. `physics` — 60fps multi-link Verlet gravity ropes + movable/snippable golden cinch tie collars
//   2. `art`     — Freehand velocity-tapered calligraphic draw-to-connect in chord-relative (u, v) space
//   3. `organic` — Staggered procedural botanical tendrils with tapered stems, curls & glowing pollen tips
//   4. `taxi`    — Exact same decoupled graph routed through real Blood WASM `vein_route_strict` round-taxi

import { useEffect, useMemo, useRef, useState } from 'react'
import type { VeinWasmEngine } from '../../../../js/wasm/src/index.ts'
import { IndicateRing, KnockoutPill, MathSymbol, PassingFlash } from '../components/ManimPrimitives.tsx'
import { labelZoomOpacity, manimSmooth, staggeredSmooth, toRoundTaxiPath, type ManimTokens } from '../math/manim.ts'
import {
  buildCalligraphicRibbonPath,
  buildCatmullRomPath,
  buildTieCollarAt,
  createVerletWire,
  encodeArtStroke,
  evalArtStroke,
  evalOrganicVine,
  stepVerletWires,
  type ArtStrokeWire,
  type ArtStrokeWorldPoint,
  type Vec2,
  type VerletWireState,
  type WireDriverMode,
  type WireTieCollar,
} from '../math/wires.ts'
import { RoutePortSide, routeSchematicWireWasm } from '../wasm/manimWasm.ts'

export interface WireNodeState {
  readonly id: string
  readonly name: string
  readonly symbol: string
  readonly sub?: string
  readonly colorKey: 'blue' | 'purple' | 'gold' | 'green' | 'teal'
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly hasIn: boolean
  readonly hasOut: boolean
}

export const INITIAL_WIRE_NODES: readonly WireNodeState[] = [
  { id: 'srcA', name: 'Source A', symbol: 'α', colorKey: 'blue', x: 112, y: 192, w: 152, h: 86, hasIn: false, hasOut: true },
  { id: 'srcB', name: 'Source B', symbol: 'β', colorKey: 'purple', x: 112, y: 454, w: 152, h: 86, hasIn: false, hasOut: true },
  { id: 'xfm', name: 'Transform', symbol: 'f(x)', colorKey: 'gold', x: 540, y: 184, w: 164, h: 86, hasIn: true, hasOut: true },
  { id: 'synth', name: 'Synthesizer', symbol: 'g(t)', colorKey: 'green', x: 564, y: 462, w: 164, h: 86, hasIn: true, hasOut: true },
  { id: 'out', name: 'Output', symbol: 'Ω', colorKey: 'teal', x: 988, y: 320, w: 156, h: 86, hasIn: true, hasOut: false },
]

export interface WireTopologyEdge {
  readonly id: string
  readonly src: string
  readonly dst: string
  readonly colorKey: 'blue' | 'teal' | 'purple' | 'coral' | 'gold' | 'green'
  readonly label: string
  readonly slack: number
}

export const WIRE_TOPOLOGY: readonly WireTopologyEdge[] = [
  { id: 'w1', src: 'srcA', dst: 'xfm', colorKey: 'blue', label: 'x₁', slack: 1.24 },
  { id: 'w2', src: 'srcA', dst: 'synth', colorKey: 'teal', label: 'x₂', slack: 1.20 },
  { id: 'w3', src: 'srcB', dst: 'xfm', colorKey: 'purple', label: 'y₁', slack: 1.22 },
  { id: 'w4', src: 'srcB', dst: 'synth', colorKey: 'coral', label: 'y₂', slack: 1.24 },
  { id: 'w5', src: 'xfm', dst: 'out', colorKey: 'gold', label: 'z₁', slack: 1.24 },
  { id: 'w6', src: 'synth', dst: 'out', colorKey: 'green', label: 'z₂', slack: 1.22 },
]

interface ExpressiveWiresSceneProps {
  readonly nodes: readonly WireNodeState[]
  readonly mode: WireDriverMode
  readonly ties: readonly WireTieCollar[]
  readonly artStrokes: readonly ArtStrokeWire[]
  readonly tieBundleNonce: number
  readonly customTieReq: { readonly id: string; readonly x: number; readonly y: number; readonly radius: number } | null
  readonly lassoPreview: { readonly x: number; readonly y: number; readonly r: number } | null
  readonly organicStartS: number
  readonly engine: VeinWasmEngine | null
  readonly tokens: ManimTokens
  readonly isPaper: boolean
  readonly zoom: number
  readonly revealT: number
  readonly nowS: number
  readonly indicate: { readonly id: string; readonly startS: number } | null
  readonly screenToWorld: (clientX: number, clientY: number) => Vec2
  readonly onNodePointerDown: (e: React.PointerEvent<SVGGElement>, id: string) => void
  readonly onSetTies: (updater: (prev: readonly WireTieCollar[]) => readonly WireTieCollar[]) => void
  readonly onAddArtStroke: (stroke: ArtStrokeWire) => void
  readonly onTriggerIndicate: (id: string) => void
  readonly onReportWasmMs: (ms: number) => void
}

function resolveColor(tokens: ManimTokens, key: 'blue' | 'teal' | 'purple' | 'coral' | 'gold' | 'green'): string {
  if (key === 'blue') return tokens.blue
  if (key === 'teal') return tokens.teal
  if (key === 'purple') return tokens.purple
  if (key === 'coral') return tokens.red
  if (key === 'gold') return tokens.gold
  return tokens.green
}

function getPortPos(node: WireNodeState, side: 'in' | 'out'): Vec2 {
  return {
    x: side === 'in' ? node.x : node.x + node.w,
    y: node.y + node.h * 0.5,
  }
}

export function ExpressiveWiresScene(props: ExpressiveWiresSceneProps) {
  const {
    nodes,
    mode,
    ties,
    artStrokes,
    tieBundleNonce,
    customTieReq,
    lassoPreview,
    organicStartS,
    engine,
    tokens,
    isPaper,
    zoom,
    revealT,
    nowS,
    indicate,
    screenToWorld,
    onNodePointerDown,
    onSetTies,
    onAddArtStroke,
    onTriggerIndicate,
    onReportWasmMs,
  } = props

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes])
  const pillOp = labelZoomOpacity(zoom)

  // Compute live endpoint coordinates for the 6 canonical decoupled connections.
  const endpoints = useMemo(() => {
    const map = new Map<string, { readonly start: Vec2; readonly end: Vec2 }>()
    for (const edge of WIRE_TOPOLOGY) {
      const s = nodeMap.get(edge.src)
      const d = nodeMap.get(edge.dst)
      if (s === undefined || d === undefined) continue
      map.set(edge.id, { start: getPortPos(s, 'out'), end: getPortPos(d, 'in') })
    }
    return map
  }, [nodeMap])

  // --- Mode 1: Verlet Gravity Rope State ---
  const ropesRef = useRef<VerletWireState[] | null>(null)
  if (ropesRef.current === null) {
    const initial: VerletWireState[] = []
    for (const edge of WIRE_TOPOLOGY) {
      const ep = endpoints.get(edge.id)
      if (ep === undefined) continue
      initial.push(createVerletWire(edge.id, ep.start, ep.end, 18, edge.slack))
    }
    // Warm-start relaxation so ropes hang in a serene equilibrium on frame 0.
    for (let k = 0; k < 28; k++) {
      stepVerletWires(initial, endpoints, [], 0.016, 920, 10)
    }
    ropesRef.current = initial
  }

  const lastPhysicsSRef = useRef<number>(nowS)
  const [snipRing, setSnipRing] = useState<{ readonly x: number; readonly y: number; readonly startS: number } | null>(null)

  // Advance Verlet physics cleanly on every 60fps tick while in Physics Rope mode.
  useEffect(() => {
    if (mode !== 'physics' || ropesRef.current === null) return
    const dt = nowS - lastPhysicsSRef.current
    lastPhysicsSRef.current = nowS
    if (dt > 0 && dt < 0.2) {
      stepVerletWires(ropesRef.current, endpoints, ties, dt, 940, 10)
    }
  }, [mode, nowS, endpoints, ties])

  // Respond to external "Tie Bundle" dock action by gathering the crossing drooping ropes into a golden cinch collar.
  const handledTieNonceRef = useRef<number>(tieBundleNonce)
  useEffect(() => {
    if (tieBundleNonce === handledTieNonceRef.current) return
    handledTieNonceRef.current = tieBundleNonce
    const wires = ropesRef.current
    if (wires === null) return

    const hasLeft = ties.some((t) => t.id === 'tie-left')
    if (!hasLeft) {
      const leftWires = wires.filter((w) => w.id === 'w1' || w.id === 'w2' || w.id === 'w3' || w.id === 'w4')
      const collar = buildTieCollarAt('tie-left', 404, 392, 290, leftWires, nowS)
      if (collar !== null) {
        onSetTies((prev) => [...prev, collar])
        return
      }
    }
    const hasRight = ties.some((t) => t.id === 'tie-right')
    if (!hasRight) {
      const rightWires = wires.filter((w) => w.id === 'w5' || w.id === 'w6')
      const collar = buildTieCollarAt('tie-right', 846, 366, 260, rightWires, nowS)
      if (collar !== null) {
        onSetTies((prev) => [...prev, collar])
      }
    }
  }, [tieBundleNonce, ties, nowS, onSetTies])

  // Respond to Shift-drag lasso cinch anywhere on canvas!
  const lastCustomTieIdRef = useRef<string | null>(null)
  useEffect(() => {
    if (customTieReq === null || customTieReq.id === lastCustomTieIdRef.current) return
    lastCustomTieIdRef.current = customTieReq.id
    const wires = ropesRef.current
    if (wires === null) return
    const collar = buildTieCollarAt(customTieReq.id, customTieReq.x, customTieReq.y, customTieReq.radius, wires, nowS)
    if (collar !== null) {
      onSetTies((prev) => [...prev, collar])
    }
  }, [customTieReq, nowS, onSetTies])

  // Dragging a cinch tie collar moves the gathered bundle; clicking without dragging snips it!
  const handleTiePointerDown = (e: React.PointerEvent<SVGGElement>, tie: WireTieCollar) => {
    e.stopPropagation()
    const startW = screenToWorld(e.clientX, e.clientY)
    const origX = tie.x
    const origY = tie.y
    let moved = false

    const onMove = (ev: PointerEvent) => {
      const curW = screenToWorld(ev.clientX, ev.clientY)
      const dx = curW.x - startW.x
      const dy = curW.y - startW.y
      if (Math.hypot(dx, dy) > 4) moved = true
      onSetTies((prev) => prev.map((t) => (t.id === tie.id ? { ...t, x: origX + dx, y: origY + dy } : t)))
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      if (!moved) {
        // Snip the tie open so bundled ropes fall gracefully back down under gravity!
        setSnipRing({ x: tie.x, y: tie.y, startS: performance.now() * 0.001 })
        onSetTies((prev) => prev.filter((t) => t.id !== tie.id))
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  // --- Mode 2: Freehand Calligraphic Art Draw-to-Connect ---
  const [liveBrush, setLiveBrush] = useState<{
    readonly srcNodeId: string
    readonly points: readonly ArtStrokeWorldPoint[]
    readonly hoverDstId: string | null
  } | null>(null)
  const brushColorIdxRef = useRef<number>(0)

  const handlePortBrushDown = (e: React.PointerEvent<SVGGElement>, srcNode: WireNodeState, side: 'in' | 'out') => {
    if (mode !== 'art') return
    e.stopPropagation()
    const anchor = getPortPos(srcNode, side)
    const pts: ArtStrokeWorldPoint[] = [{ x: anchor.x, y: anchor.y, width: 2.2 }]
    let lastPt = anchor
    let lastT = performance.now()
    setLiveBrush({ srcNodeId: srcNode.id, points: pts, hoverDstId: null })

    const findTargetNode = (wPt: Vec2): WireNodeState | null => {
      let best: WireNodeState | null = null
      let bestDist = 86
      for (const cand of nodes) {
        if (cand.id === srcNode.id) continue
        const cx = cand.x + cand.w * 0.5
        const cy = cand.y + cand.h * 0.5
        const dIn = Math.hypot(wPt.x - cand.x, wPt.y - cy)
        const dOut = Math.hypot(wPt.x - (cand.x + cand.w), wPt.y - cy)
        const dCenter = Math.hypot(wPt.x - cx, wPt.y - cy) * 0.85
        const d = Math.min(dIn, dOut, dCenter)
        if (d < bestDist) {
          bestDist = d
          best = cand
        }
      }
      return best
    }

    const onMove = (ev: PointerEvent) => {
      const wPt = screenToWorld(ev.clientX, ev.clientY)
      const dist = Math.hypot(wPt.x - lastPt.x, wPt.y - lastPt.y)
      if (dist < 3.5) return
      const nowMs = performance.now()
      const dt = Math.max(4, nowMs - lastT)
      const speed = dist / dt // px per ms
      // Authentic fountain-pen velocity taper: slow = lush broad ink, fast = crisp hairline!
      const width = Math.max(1.3, Math.min(5.6, 5.4 - speed * 2.4))
      pts.push({ x: wPt.x, y: wPt.y, width })
      lastPt = wPt
      lastT = nowMs
      const target = findTargetNode(wPt)
      setLiveBrush({ srcNodeId: srcNode.id, points: [...pts], hoverDstId: target?.id ?? null })
    }

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      const endW = screenToWorld(ev.clientX, ev.clientY)
      const target = findTargetNode(endW)
      setLiveBrush(null)
      if (target === null || pts.length < 3) return

      const dstPort = getPortPos(target, target.x >= srcNode.x ? 'in' : 'out')
      const srcPort = getPortPos(srcNode, target.x >= srcNode.x ? 'out' : 'in')
      pts.push({ x: dstPort.x, y: dstPort.y, width: 1.5 })
      const uvPoints = encodeArtStroke(srcPort, dstPort, pts)
      const palette: ('blue' | 'gold' | 'green' | 'purple' | 'coral')[] = ['blue', 'gold', 'green', 'purple', 'coral']
      const colorKey = palette[brushColorIdxRef.current % palette.length] ?? 'blue'
      brushColorIdxRef.current += 1

      onAddArtStroke({
        id: `art_user_${Date.now()}`,
        src: srcNode.id,
        dst: target.id,
        colorKey,
        label: 'hand-drawn',
        uvPoints,
        createdAtS: performance.now() * 0.001,
      })
      onTriggerIndicate(target.id)
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  // --- Mode 4: Real Blood WASM Round-Taxi Routing on Exact Same Decoupled Nodes ---
  const routedTaxiWires = useMemo(() => {
    if (mode !== 'taxi') return []
    let totalMs = 0
    const results = WIRE_TOPOLOGY.map((edge) => {
      const s = nodeMap.get(edge.src)
      const d = nodeMap.get(edge.dst)
      if (s === undefined || d === undefined) {
        return { edge, d: '', lx: 0, ly: 0 }
      }
      const p0 = getPortPos(s, 'out')
      const p1 = getPortPos(d, 'in')
      const obs: number[] = []
      for (const n of nodes) {
        if (n.id === edge.src || n.id === edge.dst) continue
        obs.push(n.x - 10, n.y - 10, n.x + n.w + 10, n.y + n.h + 10)
      }
      let pts: readonly (readonly [number, number])[]
      if (engine !== null) {
        const res = routeSchematicWireWasm(engine, {
          srcX: p0.x,
          srcY: p0.y,
          srcSide: RoutePortSide.EAST,
          dstX: p1.x,
          dstY: p1.y,
          dstSide: RoutePortSide.WEST,
          obstaclesXyxy: obs,
        })
        pts = res.points
        totalMs += res.ms
      } else {
        const mx = (p0.x + p1.x) * 0.5
        pts = [
          [p0.x, p0.y],
          [mx, p0.y],
          [mx, p1.y],
          [p1.x, p1.y],
        ]
      }
      let bestLen = -1
      let lx = (p0.x + p1.x) * 0.5
      let ly = (p0.y + p1.y) * 0.5
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i]!
        const b = pts[i + 1]!
        const segLen = Math.hypot(b[0] - a[0], b[1] - a[1])
        const bonus = Math.abs(b[1] - a[1]) < 1 ? 1.3 : 1.0
        if (segLen * bonus > bestLen) {
          bestLen = segLen * bonus
          lx = (a[0] + b[0]) * 0.5
          ly = (a[1] + b[1]) * 0.5
        }
      }
      return { edge, d: toRoundTaxiPath(pts, 13), lx, ly }
    })
    if (engine !== null && totalMs > 0) {
      queueMicrotask(() => onReportWasmMs(totalMs))
    }
    return results
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, nodes, nodeMap, engine])

  // Dynamic header equation explaining the active decoupled wire driver.
  const headerEquation =
    mode === 'physics'
      ? 'xᵢ(t + Δt) = 2xᵢ(t) − xᵢ(t − Δt) + g Δt²  ·  Verlet gravity ropes & cinch collars'
      : mode === 'art'
        ? 'p(u, v) = A + L · (u t̂ + v n̂)  ·  chord-relative calligraphic draw-to-connect'
        : mode === 'organic'
          ? 'γ(s) = A + s L t̂ + κ sin(πs) n̂  ·  staggered organic vine growth'
          : 'L₁ obstacle-free orthogonal paths  ·  Blood WASM round-taxi driver'

  const organicElapsed = Math.max(0, nowS - organicStartS)
  const snipProgress = snipRing !== null ? (nowS - snipRing.startS) / 0.55 : 2

  return (
    <g>
      {/* Subtle mathematical header equation */}
      <text
        x={640}
        y={58}
        textAnchor="middle"
        fill={tokens.inkMuted}
        opacity={staggeredSmooth(revealT, 0, 0.35)}
        fontFamily='"STIX Two Text", "CMU Serif", Georgia, serif'
        fontStyle="italic"
        fontSize={17.5}
        style={{ userSelect: 'none' }}
      >
        {headerEquation}
      </text>

      {/* ================================================================= */}
      {/* DRIVER 1: Verlet Physics Gravity Ropes + Movable Cinch Collars    */}
      {/* ================================================================= */}
      {mode === 'physics' && ropesRef.current !== null && (
        <>
          <g>
            {WIRE_TOPOLOGY.map((edge, idx) => {
              const wire = ropesRef.current?.find((w) => w.id === edge.id)
              if (wire === undefined) return null
              const d = buildCatmullRomPath(wire.vertices)
              const color = resolveColor(tokens, edge.colorKey)
              const drawP = staggeredSmooth(revealT, 0.1 + idx * 0.04, 0.42)
              const phase = ((nowS * 0.5 + idx * 0.29) % 2.5) / 0.9
              const flashP = phase >= 0 && phase <= 1 ? manimSmooth(phase) : 0
              return (
                <g key={edge.id}>
                  {/* Soft ambient cable shadow for subtle physical depth */}
                  <path
                    d={d}
                    fill="none"
                    stroke={isPaper ? 'rgba(24,28,36,0.08)' : 'rgba(0,0,0,0.45)'}
                    strokeWidth={6}
                    strokeLinecap="round"
                    transform="translate(0, 4)"
                    opacity={drawP * 0.65}
                  />
                  {/* Main physical cable sheath */}
                  <path
                    d={d}
                    fill="none"
                    stroke={color}
                    strokeWidth={2.5}
                    strokeOpacity={0.86}
                    strokeLinecap="round"
                    pathLength={1}
                    strokeDasharray="1"
                    strokeDashoffset={1 - drawP}
                  />
                  {drawP >= 0.98 && flashP > 0 && (
                    <PassingFlash d={d} progress={flashP} color={tokens.yellow} width={3.2} lengthFraction={0.18} />
                  )}
                </g>
              )
            })}
          </g>

          {/* Live golden dashed lasso ring during Shift-drag cinch */}
          {lassoPreview !== null && (
            <circle
              cx={lassoPreview.x}
              cy={lassoPreview.y}
              r={lassoPreview.r}
              fill={tokens.gold}
              fillOpacity={0.07}
              stroke={tokens.gold}
              strokeWidth={1.6}
              strokeDasharray="6 5"
              style={{ pointerEvents: 'none' }}
            />
          )}

          {/* Snip feedback ring when a collar is clicked/snipped */}
          {snipRing !== null && snipProgress > 0 && snipProgress < 1 && (
            <IndicateRing
              cx={snipRing.x}
              cy={snipRing.y}
              baseR={14}
              progress={manimSmooth(snipProgress)}
              color={tokens.red}
            />
          )}

          {/* Movable / Snippable Golden Zip-Tie Cinch Collars */}
          <g>
            {ties.map((tie) => {
              const popP = manimSmooth(Math.min(1, Math.max(0, (nowS - tie.createdAtS) / 0.35)))
              const collarH = Math.max(28, tie.pins.length * 5.2 + 16)
              return (
                <g
                  key={tie.id}
                  transform={`translate(${tie.x.toFixed(1)}, ${tie.y.toFixed(1)})`}
                  style={{ cursor: 'grab' }}
                  onPointerDown={(e) => handleTiePointerDown(e, tie)}
                >
                  {/* Warm golden cinch aura */}
                  <circle
                    cx={0}
                    cy={0}
                    r={collarH * 0.72 * (0.85 + 0.15 * popP)}
                    fill={tokens.gold}
                    fillOpacity={isPaper ? 0.1 : 0.14}
                    filter={!isPaper ? 'url(#manim-soft-glow)' : undefined}
                  />
                  {/* Sculpted zip-tie collar clasp */}
                  <rect
                    x={-8}
                    y={-collarH * 0.5}
                    width={16}
                    height={collarH}
                    rx={7.5}
                    fill={tokens.nodeFill}
                    stroke={tokens.gold}
                    strokeWidth={2.2}
                    filter={!isPaper ? 'url(#manim-glow)' : undefined}
                  />
                  {/* Metallic cinch grip ribs */}
                  {[-6, 0, 6].map((ry) => (
                    <line
                      key={ry}
                      x1={-4}
                      y1={ry}
                      x2={4}
                      y2={ry}
                      stroke={tokens.gold}
                      strokeOpacity={0.78}
                      strokeWidth={1.3}
                      strokeLinecap="round"
                    />
                  ))}
                  {/* Subtle knockout readout below collar */}
                  <KnockoutPill
                    x={0}
                    y={collarH * 0.5 + 18}
                    text={`tie · ${tie.pins.length} wires`}
                    color={tokens.gold}
                    tokens={tokens}
                    opacity={pillOp}
                    minWidth={78}
                  />
                </g>
              )
            })}
          </g>
        </>
      )}

      {/* ================================================================= */}
      {/* DRIVER 2: Art-Based Freehand Calligraphic Draw-to-Connect         */}
      {/* ================================================================= */}
      {mode === 'art' && (
        <>
          <g>
            {artStrokes.map((stroke, idx) => {
              const s = nodeMap.get(stroke.src)
              const d = nodeMap.get(stroke.dst)
              if (s === undefined || d === undefined) return null
              const start = getPortPos(s, d.x >= s.x ? 'out' : 'in')
              const end = getPortPos(d, d.x >= s.x ? 'in' : 'out')
              const worldPts = evalArtStroke(start, end, stroke.uvPoints)
              const ribbonD = buildCalligraphicRibbonPath(worldPts)
              const centerD = buildCatmullRomPath(worldPts)
              const color = resolveColor(tokens, stroke.colorKey)
              const drawP = staggeredSmooth(revealT, 0.08 + idx * 0.06, 0.45)
              const phase = ((nowS * 0.42 + idx * 0.31) % 2.8) / 1.0
              const flashP = phase >= 0 && phase <= 1 ? manimSmooth(phase) : 0

              return (
                <g key={stroke.id} opacity={drawP}>
                  {/* Variable-width calligraphic ink body */}
                  <path
                    d={ribbonD}
                    fill={color}
                    fillOpacity={isPaper ? 0.86 : 0.88}
                    filter={!isPaper ? 'url(#manim-soft-glow)' : undefined}
                  />
                  {/* Crisp fine nib core highlight */}
                  <path
                    d={centerD}
                    fill="none"
                    stroke={isPaper ? tokens.ink : tokens.ink}
                    strokeOpacity={isPaper ? 0.14 : 0.24}
                    strokeWidth={0.9}
                  />
                  {drawP >= 0.96 && flashP > 0 && (
                    <PassingFlash
                      d={centerD}
                      progress={flashP}
                      color={isPaper ? tokens.gold : tokens.yellow}
                      width={2.8}
                      lengthFraction={0.2}
                    />
                  )}
                </g>
              )
            })}
          </g>

          {/* Live in-progress freehand calligraphic brushstroke while pointer dragging */}
          {liveBrush !== null && liveBrush.points.length >= 2 && (
            <g>
              <path
                d={buildCalligraphicRibbonPath(liveBrush.points)}
                fill={tokens.gold}
                fillOpacity={0.9}
                filter={!isPaper ? 'url(#manim-glow)' : undefined}
              />
              {(() => {
                const tip = liveBrush.points[liveBrush.points.length - 1]!
                return <circle cx={tip.x} cy={tip.y} r={4.5} fill={tokens.yellow} filter="url(#manim-glow)" />
              })()}
            </g>
          )}
        </>
      )}

      {/* ================================================================= */}
      {/* DRIVER 3: Procedural Organic Growing Botanical Vines              */}
      {/* ================================================================= */}
      {mode === 'organic' && (
        <g>
          {WIRE_TOPOLOGY.map((edge, idx) => {
            const ep = endpoints.get(edge.id)
            if (ep === undefined) return null
            // Staggered organic wave: left-to-middle sprouts first, middle-to-output follows!
            const stageDelay = idx < 4 ? idx * 0.14 : 0.58 + (idx - 4) * 0.22
            const rawG = Math.max(0, Math.min(1, (organicElapsed - stageDelay) / 1.18))
            if (rawG <= 0.005) return null

            const vine = evalOrganicVine(ep.start, ep.end, idx + 1, rawG, 1.0)
            const color = resolveColor(tokens, edge.colorKey)
            const locked = vine.tipProgress >= 0.985
            const phase = locked ? ((nowS * 0.45 + idx * 0.26) % 2.4) / 0.9 : -1
            const flashP = phase >= 0 && phase <= 1 ? manimSmooth(phase) : 0

            return (
              <g key={edge.id}>
                {/* Delicate unfurling botanical side-tendrils */}
                {vine.tendrils.map((tend, tIdx) => (
                  <path
                    key={tIdx}
                    d={tend.d}
                    fill="none"
                    stroke={color}
                    strokeWidth={1.35}
                    strokeLinecap="round"
                    strokeOpacity={tend.opacity}
                  />
                ))}
                {/* Tapered variable-width living vine stem */}
                <path
                  d={vine.ribbonPath}
                  fill={color}
                  fillOpacity={isPaper ? 0.85 : 0.88}
                  filter={!isPaper ? 'url(#manim-soft-glow)' : undefined}
                />
                {/* Glowing pollen bud tip while actively growing toward target node */}
                {!locked && (
                  <g>
                    <circle
                      cx={vine.tip.x}
                      cy={vine.tip.y}
                      r={10.5}
                      fill={tokens.yellow}
                      fillOpacity={0.22}
                      filter="url(#manim-glow)"
                    />
                    <circle
                      cx={vine.tip.x}
                      cy={vine.tip.y}
                      r={4.2}
                      fill={tokens.yellow}
                      stroke={tokens.ink}
                      strokeWidth={0.9}
                      filter="url(#manim-glow)"
                    />
                  </g>
                )}
                {/* Luminous ShowPassingFlash once the vine locks onto the target socket */}
                {locked && flashP > 0 && (
                  <PassingFlash d={vine.centerPath} progress={flashP} color={tokens.yellow} width={3.0} lengthFraction={0.22} />
                )}
              </g>
            )
          })}
        </g>
      )}

      {/* ================================================================= */}
      {/* DRIVER 4: Blood WASM Zero-Collision Round-Taxi Orthogonal Wires   */}
      {/* ================================================================= */}
      {mode === 'taxi' && (
        <>
          <g>
            {routedTaxiWires.map(({ edge, d }, idx) => {
              const color = resolveColor(tokens, edge.colorKey)
              const drawP = staggeredSmooth(revealT, 0.12 + idx * 0.06, 0.44)
              const phase = ((nowS * 0.5 + idx * 0.25) % 2.4) / 0.85
              const flashP = phase >= 0 && phase <= 1 ? manimSmooth(phase) : 0
              return (
                <g key={edge.id}>
                  <path
                    d={d}
                    fill="none"
                    stroke={color}
                    strokeWidth={2.2}
                    strokeOpacity={0.82}
                    strokeLinejoin="round"
                    pathLength={1}
                    strokeDasharray="1"
                    strokeDashoffset={1 - drawP}
                  />
                  {drawP >= 0.98 && flashP > 0 && (
                    <PassingFlash d={d} progress={flashP} color={tokens.yellow} width={3.4} lengthFraction={0.22} />
                  )}
                </g>
              )
            })}
          </g>
          {/* Dedicated Top Layer for Knockout Edge Pills (always above PassingFlash!) */}
          <g>
            {routedTaxiWires.map(({ edge, lx, ly }, idx) => {
              const drawP = staggeredSmooth(revealT, 0.12 + idx * 0.06, 0.44)
              if (drawP <= 0.85) return null
              return (
                <KnockoutPill
                  key={`pill-${edge.id}`}
                  x={lx}
                  y={ly}
                  text={edge.label}
                  color={resolveColor(tokens, edge.colorKey)}
                  tokens={tokens}
                  opacity={pillOp}
                  minWidth={34}
                />
              )
            })}
          </g>
        </>
      )}

      {/* ================================================================= */}
      {/* DECOUPLED MANIM NODES (Identical across all 4 connection drivers) */}
      {/* ================================================================= */}
      {nodes.map((node, idx) => {
        const drawP = staggeredSmooth(revealT, 0.04 + idx * 0.05, 0.38)
        const color = resolveColor(tokens, node.colorKey)
        const isSnapTarget = liveBrush?.hoverDstId === node.id
        const indP =
          indicate !== null && indicate.id === node.id
            ? Math.min(1, Math.max(0, (nowS - indicate.startS) / 0.65))
            : 0
        const inPort = getPortPos(node, 'in')
        const outPort = getPortPos(node, 'out')

        return (
          <g key={node.id} opacity={drawP}>
            {indP > 0 && indP < 1 && (
              <IndicateRing
                cx={node.x + node.w * 0.5}
                cy={node.y + node.h * 0.5}
                baseR={Math.max(node.w, node.h) * 0.52}
                progress={manimSmooth(indP)}
                color={color}
              />
            )}

            <g style={{ cursor: 'grab' }} onPointerDown={(e) => onNodePointerDown(e, node.id)}>
              {/* Snap halo when a freehand Art Draw brush hovers near this node */}
              {isSnapTarget && (
                <rect
                  x={node.x - 6}
                  y={node.y - 6}
                  width={node.w + 12}
                  height={node.h + 12}
                  rx={18}
                  fill="none"
                  stroke={tokens.gold}
                  strokeWidth={2.4}
                  strokeDasharray="6 4"
                  filter={!isPaper ? 'url(#manim-glow)' : undefined}
                />
              )}

              {/* Calm matte card body */}
              <rect
                x={node.x}
                y={node.y}
                width={node.w}
                height={node.h}
                rx={14}
                fill={tokens.nodeFill}
                stroke={isSnapTarget ? tokens.gold : color}
                strokeOpacity={isSnapTarget ? 0.98 : isPaper ? 0.72 : 0.82}
                strokeWidth={isSnapTarget ? 2.4 : 1.8}
                filter={!isPaper ? 'url(#manim-soft-glow)' : undefined}
              />

              {/* Crisp italic STIX Two Text math symbol */}
              <MathSymbol
                x={node.x + node.w * 0.5}
                y={node.y + 33}
                base={node.symbol}
                size={23}
                fill={tokens.ink}
              />

              {/* Serene editorial subtitle */}
              <text
                x={node.x + node.w * 0.5}
                y={node.y + 62}
                textAnchor="middle"
                dominantBaseline="central"
                fill={tokens.inkMuted}
                fontFamily='"STIX Two Text", Georgia, serif'
                fontStyle="italic"
                fontSize={13}
                style={{ userSelect: 'none', pointerEvents: 'none' }}
              >
                {node.name}
              </text>
            </g>

            {/* Left Input Ring Socket (interactive brush port in Art Draw mode!) */}
            {node.hasIn && (
              <g
                style={{ cursor: mode === 'art' ? 'crosshair' : 'default' }}
                onPointerDown={(e) => handlePortBrushDown(e, node, 'in')}
              >
                <circle cx={inPort.x} cy={inPort.y} r={mode === 'art' ? 14 : 8} fill="transparent" />
                {mode === 'art' && (
                  <circle
                    cx={inPort.x}
                    cy={inPort.y}
                    r={9.5}
                    fill={color}
                    fillOpacity={0.14}
                    stroke={color}
                    strokeOpacity={0.35}
                    strokeWidth={1}
                  />
                )}
                <circle cx={inPort.x} cy={inPort.y} r={4.6} fill={tokens.bg} stroke={color} strokeWidth={2.1} />
              </g>
            )}

            {/* Right Output Ring Socket (interactive brush port in Art Draw mode!) */}
            {node.hasOut && (
              <g
                style={{ cursor: mode === 'art' ? 'crosshair' : 'default' }}
                onPointerDown={(e) => handlePortBrushDown(e, node, 'out')}
              >
                <circle cx={outPort.x} cy={outPort.y} r={mode === 'art' ? 14 : 8} fill="transparent" />
                {mode === 'art' && (
                  <circle
                    cx={outPort.x}
                    cy={outPort.y}
                    r={9.5}
                    fill={color}
                    fillOpacity={0.14}
                    stroke={color}
                    strokeOpacity={0.35}
                    strokeWidth={1}
                  />
                )}
                <circle cx={outPort.x} cy={outPort.y} r={4.6} fill={tokens.bg} stroke={color} strokeWidth={2.1} />
              </g>
            )}
          </g>
        )
      })}
    </g>
  )
}
