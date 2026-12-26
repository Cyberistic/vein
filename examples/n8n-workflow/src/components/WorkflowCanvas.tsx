// Full-Bleed Smoked-Obsidian Reactive Portal Workflow Stage:
// - Dual-cadence zoom-synchronized obsidian micro-dot tabletop (Blackboard & Paper)
// - Beveled smoked-glass workflow cards + live Compound Subgraph Portals (LLM Router & RAG Retrieval)
// - Smooth van Wijk & Nuij (2003) hyperbolic camera flights into/out of nested subgraphs
// - Decoupled Bezier / Blood WASM Round-Taxi / Verlet Physics Rope (+ movable Zip-Tie collar)
// - Inline interactive SVG parameter scrubbers (T, top_k, τ) + continuous emerald/amber ShowPassingFlash waves

import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  buildBezierPath,
  createVerletRope,
  evalCameraFlight,
  planCameraFlight,
  polylineMidpoint,
  ropeToSmoothSvgPath,
  stepVerletRope,
  toRoundTaxiPath,
  type CameraFlight,
  type CameraView,
  type VerletRope,
} from '../math/transition.ts'
import {
  MACRO_EDGES,
  type MacroNodeRect,
  type SubgraphId,
  type WireDriverMode,
  type WorkflowEval,
  type WorkflowParams,
  type WorkflowTheme,
} from '../model/workflowEngine.ts'
import { routeWorkflowWireWasm, type WorkflowWasmHandle } from '../wasm/workflowWasm.ts'

interface WorkflowCanvasProps {
  readonly nodes: readonly MacroNodeRect[]
  readonly evalResult: WorkflowEval
  readonly params: WorkflowParams
  readonly theme: WorkflowTheme
  readonly wireMode: WireDriverMode
  readonly tieActive: boolean
  readonly divedSubgraph: SubgraphId | null
  readonly pulseVersion: number
  readonly fitTrigger: number
  readonly wasmHandle: WorkflowWasmHandle | null
  readonly onNodesChange: (next: readonly MacroNodeRect[]) => void
  readonly onParamsChange: (patch: Partial<WorkflowParams>) => void
  readonly onCycleQuery: () => void
  readonly onDiveSubgraph: (id: SubgraphId | null) => void
  readonly onSnipTie: () => void
  readonly onRouteTiming: (ms: number) => void
}

interface Palette {
  readonly isDark: boolean
  readonly bg: string
  readonly surface: string
  readonly subSurface: string
  readonly recess: string
  readonly border: string
  readonly hairline: string
  readonly ink: string
  readonly muted: string
  readonly blue: string
  readonly teal: string
  readonly gold: string
  readonly green: string
  readonly coral: string
  readonly purple: string
  readonly dotMinor: string
  readonly dotMajor: string
}

const BLACKBOARD: Palette = {
  isDark: true,
  bg: '#090C12',
  surface: '#111622',
  subSurface: '#0C111B',
  recess: '#070A11',
  border: 'rgba(226, 232, 240, 0.16)',
  hairline: 'rgba(255, 255, 255, 0.19)',
  ink: '#F1F5F9',
  muted: '#8B96AA',
  blue: '#38BDF8',
  teal: '#2DD4BF',
  gold: '#F59E0B',
  green: '#34D399',
  coral: '#FB7185',
  purple: '#A78BFA',
  dotMinor: 'rgba(148, 163, 184, 0.14)',
  dotMajor: 'rgba(226, 232, 240, 0.24)',
}

const PAPER: Palette = {
  isDark: false,
  bg: '#FAF8F3',
  surface: '#FFFFFF',
  subSurface: '#F5F2EA',
  recess: '#ECE7DC',
  border: 'rgba(24, 28, 36, 0.18)',
  hairline: 'rgba(255, 255, 255, 0.85)',
  ink: '#181C24',
  muted: '#5E6674',
  blue: '#0284C7',
  teal: '#0F766E',
  gold: '#B45309',
  green: '#059669',
  coral: '#DC2626',
  purple: '#7C3AED',
  dotMinor: 'rgba(24, 28, 36, 0.12)',
  dotMajor: 'rgba(24, 28, 36, 0.24)',
}

interface InlineSliderProps {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly value: number
  readonly min: number
  readonly max: number
  readonly step: number
  readonly accent: string
  readonly label: string
  readonly formatted: string
  readonly pal: Palette
  readonly testId: string
  readonly onChange: (v: number) => void
}

function InlineSvgSlider(p: InlineSliderProps): React.JSX.Element {
  const trackRef = useRef<SVGRectElement | null>(null)
  const draggingRef = useRef(false)
  const frac = Math.max(0, Math.min(1, (p.value - p.min) / (p.max - p.min)))
  const knobX = p.w * frac

  const updateFromClient = (clientX: number) => {
    const el = trackRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    if (rect.width <= 1) return
    const t = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    const raw = p.min + t * (p.max - p.min)
    const snapped = Math.round(raw / p.step) * p.step
    p.onChange(Number(Math.max(p.min, Math.min(p.max, snapped)).toFixed(4)))
  }

  return (
    <g data-interactive="true" transform={`translate(${p.x}, ${p.y})`}>
      <text x={0} y={0} fill={p.pal.muted} fontFamily="var(--font-serif)" fontStyle="italic" fontSize={10.5}>
        {p.label}
      </text>
      <text
        x={p.w}
        y={0}
        textAnchor="end"
        fill={p.accent}
        fontFamily="var(--font-mono)"
        fontSize={10}
        fontWeight={600}
        data-testid={`${p.testId}-val`}
      >
        {p.formatted}
      </text>
      <rect
        ref={trackRef}
        data-testid={p.testId}
        x={0}
        y={4}
        width={p.w}
        height={18}
        fill="transparent"
        style={{ cursor: 'ew-resize' }}
        onPointerDown={(e) => {
          e.stopPropagation()
          e.currentTarget.setPointerCapture(e.pointerId)
          draggingRef.current = true
          updateFromClient(e.clientX)
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return
          e.stopPropagation()
          updateFromClient(e.clientX)
        }}
        onPointerUp={(e) => {
          draggingRef.current = false
          e.stopPropagation()
        }}
      />
      {/* Recessed optical track */}
      <rect
        x={0}
        y={10.5}
        width={p.w}
        height={4}
        rx={2}
        fill={p.pal.recess}
        stroke={p.pal.border}
        strokeWidth={0.75}
        pointerEvents="none"
      />
      {/* Active luminous fill */}
      <rect
        x={0}
        y={10.5}
        width={Math.max(4, knobX)}
        height={4}
        rx={2}
        fill={p.accent}
        opacity={0.92}
        pointerEvents="none"
      />
      {/* Machined knob */}
      <circle cx={knobX} cy={12.5} r={6.5} fill={p.accent} opacity={0.18} pointerEvents="none" />
      <circle
        cx={knobX}
        cy={12.5}
        r={4.8}
        fill={p.pal.isDark ? '#151C2B' : '#FFFFFF'}
        stroke={p.accent}
        strokeWidth={1.8}
        pointerEvents="none"
      />
      <circle cx={knobX} cy={12.5} r={1.6} fill={p.accent} pointerEvents="none" />
    </g>
  )
}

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
}): React.JSX.Element {
  return (
    <g pointerEvents="none">
      <circle cx={cx} cy={cy} r={7.2} fill={accent} opacity={0.16} />
      <circle
        cx={cx}
        cy={cy}
        r={5.2}
        fill={pal.isDark ? '#0B0F18' : '#FFFFFF'}
        stroke={pal.isDark ? 'rgba(226,232,240,0.34)' : 'rgba(24,28,36,0.28)'}
        strokeWidth={1.1}
      />
      <circle cx={cx} cy={cy} r={2.6} fill={accent} />
    </g>
  )
}

function PortalCorners({
  x,
  y,
  w,
  h,
  color,
  size = 9,
}: {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly color: string
  readonly size?: number
}): React.JSX.Element {
  const x2 = x + w
  const y2 = y + h
  const d = [
    `M ${x} ${y + size} L ${x} ${y} L ${x + size} ${y}`,
    `M ${x2 - size} ${y} L ${x2} ${y} L ${x2} ${y + size}`,
    `M ${x} ${y2 - size} L ${x} ${y2} L ${x + size} ${y2}`,
    `M ${x2 - size} ${y2} L ${x2} ${y2} L ${x2} ${y2 - size}`,
  ].join(' ')
  return <path d={d} fill="none" stroke={color} strokeWidth={1.45} strokeLinecap="round" opacity={0.86} pointerEvents="none" />
}

export function WorkflowCanvas({
  nodes,
  evalResult,
  params,
  theme,
  wireMode,
  tieActive,
  divedSubgraph,
  pulseVersion,
  fitTrigger,
  wasmHandle,
  onNodesChange,
  onParamsChange,
  onCycleQuery,
  onDiveSubgraph,
  onSnipTie,
  onRouteTiming,
}: WorkflowCanvasProps): React.JSX.Element {
  const pal = theme === 'blackboard' ? BLACKBOARD : PAPER
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const [vp, setVp] = useState<{ w: number; h: number }>({ w: 1440, h: 900 })

  // Camera state stored as world center + visible width (`spanW`) for exact van Wijk flights
  const [cam, setCam] = useState<CameraView>({ cx: 892, cy: 311, spanW: 1820 })
  const camRef = useRef<CameraView>(cam)
  camRef.current = cam

  const flightRef = useRef<{ flight: CameraFlight; startMs: number; durationMs: number } | null>(null)
  const [pulsePhase, setPulsePhase] = useState<number>(1)
  const [ambientPhase, setAmbientPhase] = useState<number>(0.24)
  const pulseStartRef = useRef<number>(performance.now())

  // Verlet ropes & movable zip-tie collar state for Physics Rope driver
  const ropesRef = useRef<Map<string, VerletRope>>(new Map())
  const [tiePos, setTiePos] = useState<{ x: number; y: number }>({ x: 820, y: 475 })
  const tiePosRef = useRef(tiePos)
  tiePosRef.current = tiePos
  const [ropeTick, setRopeTick] = useState(0)

  const dragRef = useRef<
    | { kind: 'pan'; startX: number; startY: number; origCx: number; origCy: number }
    | { kind: 'node'; id: MacroNodeRect['id']; startX: number; startY: number; origX: number; origY: number }
    | { kind: 'tie'; startX: number; startY: number; origX: number; origY: number }
    | null
  >(null)

  const nodesRef = useRef(nodes)
  nodesRef.current = nodes
  const wireModeRef = useRef(wireMode)
  wireModeRef.current = wireMode
  const tieActiveRef = useRef(tieActive)
  tieActiveRef.current = tieActive

  // Track viewport resize
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const sync = () => {
      const r = el.getBoundingClientRect()
      if (r.width > 10 && r.height > 10) setVp({ w: r.width, h: r.height })
    }
    sync()
    window.addEventListener('resize', sync)
    return () => window.removeEventListener('resize', sync)
  }, [])

  const computeRootView = (): CameraView => {
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const n of nodesRef.current) {
      minX = Math.min(minX, n.x)
      minY = Math.min(minY, n.y)
      maxX = Math.max(maxX, n.x + n.w)
      maxY = Math.max(maxY, n.y + n.h)
    }
    const gw = Math.max(600, maxX - minX)
    const gh = Math.max(300, maxY - minY)
    const aspect = vp.w / Math.max(1, vp.h)
    const spanW = Math.max(gw + 124, (gh + 210) * aspect)
    return { cx: (minX + maxX) * 0.5, cy: (minY + maxY) * 0.5 + 4, spanW }
  }

  const flyTo = (target: CameraView, durationMs = 740) => {
    const flight = planCameraFlight(camRef.current, target, 1.38)
    flightRef.current = { flight, startMs: performance.now(), durationMs }
  }

  // Trigger smooth van Wijk Portal Dive whenever `divedSubgraph` changes (Level 0 -> Level 1 -> Level 2!)
  useEffect(() => {
    if (divedSubgraph === null) {
      flyTo(computeRootView(), 720)
      return
    }
    if (divedSubgraph === 'hnsw-engine') {
      const ragNode = nodesRef.current.find((n) => n.id === 'rag-retrieval')
      if (!ragNode) return
      const aspect = vp.w / Math.max(1, vp.h)
      const subX = ragNode.x + 174
      const subY = ragNode.y + 46
      const subW = 134
      const subH = 74
      const desiredW = Math.max(subW * 1.38, subH * 1.48 * aspect)
      flyTo(
        {
          cx: subX + subW * 0.5,
          cy: subY + subH * 0.5,
          spanW: desiredW,
        },
        780,
      )
      return
    }
    const targetNode = nodesRef.current.find((n) => n.id === divedSubgraph)
    if (!targetNode) return
    const aspect = vp.w / Math.max(1, vp.h)
    const desiredW = Math.max(targetNode.w * 1.42, targetNode.h * 1.38 * aspect)
    flyTo(
      {
        cx: targetNode.x + targetNode.w * 0.5,
        cy: targetNode.y + targetNode.h * 0.5 + 2,
        spanW: desiredW,
      },
      760,
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [divedSubgraph])

  // Trigger Fit on button press
  useEffect(() => {
    if (fitTrigger === 0) return
    flyTo(computeRootView(), 620)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitTrigger])

  // Re-trigger ShowPassingFlash execution wave on any reactive parameter change or Run Pulse
  useEffect(() => {
    pulseStartRef.current = performance.now()
    setPulsePhase(0)
  }, [pulseVersion])

  // Unified 60fps animation loop: van Wijk camera flight + ShowPassingFlash waves + Verlet Physics Rope
  useEffect(() => {
    let rafId = 0
    let lastMs = performance.now()

    const tick = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.004, (now - lastMs) / 1000))
      lastMs = now

      // 1. van Wijk camera flight
      const fl = flightRef.current
      if (fl !== null) {
        const rawT = (now - fl.startMs) / fl.durationMs
        if (rawT >= 1) {
          setCam(fl.flight.to)
          flightRef.current = null
        } else {
          setCam(evalCameraFlight(fl.flight, rawT))
        }
      }

      // 2. Reactive ShowPassingFlash burst (0 -> 1 over 1.35s) + continuous ambient stream (2.8s cycle)
      const pElapsed = (now - pulseStartRef.current) / 1350
      if (pElapsed <= 1.08) {
        setPulsePhase(Math.min(1, pElapsed))
      }
      setAmbientPhase((now % 2800) / 2800)

      // 3. Verlet Physics Rope stepping when active
      if (wireModeRef.current === 'physics-rope') {
        const map = ropesRef.current
        const nList = nodesRef.current
        for (const e of MACRO_EDGES) {
          const src = nList.find((n) => n.id === e.from)
          const dst = nList.find((n) => n.id === e.to)
          if (!src || !dst) continue
          const x0 = src.x + src.w
          const y0 =
            e.id === 'e-gate-auto'
              ? src.y + src.h * 0.35
              : e.id === 'e-gate-esc'
                ? src.y + src.h * 0.65
                : src.y + src.h * 0.5
          const x1 = dst.x
          const y1 = dst.y + dst.h * 0.5
          let rope = map.get(e.id)
          if (!rope) {
            rope = createVerletRope(e.id, x0, y0, x1, y1, 12)
            map.set(e.id, rope)
          }
          stepVerletRope(rope, x0, y0, x1, y1, dt, {
            x: tiePosRef.current.x,
            y: tiePosRef.current.y,
            active: tieActiveRef.current,
          })
        }
        setRopeTick((v) => (v + 1) & 0xffff)
      }

      rafId = requestAnimationFrame(tick)
    }

    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [])

  // Non-passive wheel zoom-to-cursor (zooming into a subgraph reveals its internals smoothly)
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault()
      flightRef.current = null
      const rect = el.getBoundingClientRect()
      const sx = ev.clientX - rect.left
      const sy = ev.clientY - rect.top
      const cur = camRef.current
      const curZoom = rect.width / cur.spanW
      const wx = (sx - rect.width * 0.5) / curZoom + cur.cx
      const wy = (sy - rect.height * 0.5) / curZoom + cur.cy
      const factor = Math.exp(ev.deltaY * 0.0018)
      const nextSpanW = Math.max(260, Math.min(3200, cur.spanW * factor))
      const nextZoom = rect.width / nextSpanW
      setCam({
        cx: wx - (sx - rect.width * 0.5) / nextZoom,
        cy: wy - (sy - rect.height * 0.5) / nextZoom,
        spanW: nextSpanW,
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const zoom = vp.w / Math.max(1, cam.spanW)
  const panX = vp.w * 0.5 - cam.cx * zoom
  const panY = vp.h * 0.5 - cam.cy * zoom

  // Dual-cadence zoom-synced precision micro-dot tabletop
  const dotStep = Math.max(12, 24 * zoom)
  const dotOx = ((panX % dotStep) + dotStep) % dotStep
  const dotOy = ((panY % dotStep) + dotStep) % dotStep
  const dotR = Math.max(0.7, Math.min(1.3, 0.9 * Math.sqrt(zoom)))

  const majorStep = dotStep * 5
  const majorOx = ((panX % majorStep) + majorStep) % majorStep
  const majorOy = ((panY % majorStep) + majorStep) % majorStep

  // Compute macro wire paths using selected decoupled WireDriverMode
  const activeRopeTick = wireMode === 'physics-rope' ? ropeTick : 0
  const routedMacroBundle = useMemo(() => {
    let totalMs = 0
    const edges = MACRO_EDGES.map((e, idx) => {
      const src = nodes.find((n) => n.id === e.from)!
      const dst = nodes.find((n) => n.id === e.to)!
      const x0 = src.x + src.w
      const y0 =
        e.id === 'e-gate-auto'
          ? src.y + src.h * 0.35
          : e.id === 'e-gate-esc'
            ? src.y + src.h * 0.65
            : src.y + src.h * 0.5
      const x1 = dst.x
      const y1 = dst.y + dst.h * 0.5

      const active =
        e.id === 'e-in-router' ||
        e.id === 'e-router-rag' ||
        e.id === 'e-rag-gate' ||
        (e.id === 'e-gate-auto' && evalResult.branch === 'auto') ||
        (e.id === 'e-gate-esc' && evalResult.branch === 'escalate')

      const strokeColor =
        e.id === 'e-gate-auto'
          ? pal.green
          : e.id === 'e-gate-esc'
            ? pal.coral
            : e.id === 'e-router-rag'
              ? pal.teal
              : e.id === 'e-rag-gate'
                ? pal.purple
                : pal.blue

      const flashColor =
        e.id === 'e-gate-esc'
          ? pal.coral
          : e.id === 'e-gate-auto' || e.id === 'e-in-router'
            ? pal.green
            : pal.gold

      const label =
        e.id === 'e-in-router'
          ? `${evalResult.preset.inputTokens} tok`
          : e.id === 'e-router-rag'
            ? `${evalResult.preset.intentLabel}`
            : e.id === 'e-rag-gate'
              ? `c = ${evalResult.confidence.toFixed(2)}`
              : e.id === 'e-gate-auto'
                ? `c ≥ τ · true`
                : `c < τ · escalate`

      let d = buildBezierPath(x0, y0, x1, y1)
      let labelPos: readonly [number, number] =
        e.id === 'e-gate-auto'
          ? [(x0 + x1) * 0.5 - 4, (y0 + y1) * 0.5 - 16]
          : e.id === 'e-gate-esc'
            ? [(x0 + x1) * 0.5 - 4, (y0 + y1) * 0.5 + 17]
            : [(x0 + x1) * 0.5, (y0 + y1) * 0.5 - 19]

      if (wireMode === 'round-taxi' && wasmHandle !== null) {
        const filteredObs: number[] = []
        for (const n of nodes) {
          if (n.id === e.from || n.id === e.to) continue
          filteredObs.push(n.x, n.y, n.x + n.w, n.y + n.h)
        }
        const routed = routeWorkflowWireWasm(wasmHandle.engine, x0, y0, x1, y1, filteredObs)
        totalMs += routed.ms
        d = toRoundTaxiPath(routed.points, 10)
        labelPos = polylineMidpoint(routed.points)
      } else if (wireMode === 'round-taxi') {
        const mx = (x0 + x1) * 0.5
        const pts: [number, number][] = [
          [x0, y0],
          [mx, y0],
          [mx, y1],
          [x1, y1],
        ]
        d = toRoundTaxiPath(pts, 10)
        labelPos = polylineMidpoint(pts)
      } else if (wireMode === 'physics-rope') {
        const rope = ropesRef.current.get(e.id)
        if (rope) {
          d = ropeToSmoothSvgPath(rope)
          const mid = Math.floor(rope.n / 2)
          labelPos = [rope.xs[mid]!, rope.ys[mid]! - 12]
        }
      }

      return { id: e.id, idx, d, label, labelPos, active, strokeColor, flashColor }
    })

    return { edges, totalMs }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, evalResult, wireMode, wasmHandle, pal, tiePos, tieActive, activeRopeTick])

  const routedMacroEdges = routedMacroBundle.edges

  useEffect(() => {
    if (wireMode === 'round-taxi' && routedMacroBundle.totalMs > 0) {
      onRouteTiming(routedMacroBundle.totalMs)
    }
  }, [wireMode, routedMacroBundle.totalMs, onRouteTiming])

  const handleStagePointerDown = (ev: React.PointerEvent<HTMLDivElement>) => {
    if ((ev.target as HTMLElement).closest('[data-interactive="true"]')) return
    flightRef.current = null
    dragRef.current = {
      kind: 'pan',
      startX: ev.clientX,
      startY: ev.clientY,
      origCx: camRef.current.cx,
      origCy: camRef.current.cy,
    }
    ev.currentTarget.setPointerCapture(ev.pointerId)
  }

  const handleStagePointerMove = (ev: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d) return
    const dx = (ev.clientX - d.startX) / zoom
    const dy = (ev.clientY - d.startY) / zoom
    if (d.kind === 'pan') {
      setCam({ cx: d.origCx - dx, cy: d.origCy - dy, spanW: camRef.current.spanW })
    } else if (d.kind === 'node') {
      onNodesChange(
        nodesRef.current.map((n) => (n.id === d.id ? { ...n, x: d.origX + dx, y: d.origY + dy } : n)),
      )
    } else if (d.kind === 'tie') {
      setTiePos({ x: d.origX + dx, y: d.origY + dy })
    }
  }

  const handleStagePointerUp = () => {
    dragRef.current = null
  }

  const startNodeDrag = (ev: React.PointerEvent, node: MacroNodeRect) => {
    if ((ev.target as HTMLElement).closest('[data-interactive="true"]')) return
    ev.stopPropagation()
    flightRef.current = null
    dragRef.current = {
      kind: 'node',
      id: node.id,
      startX: ev.clientX,
      startY: ev.clientY,
      origX: node.x,
      origY: node.y,
    }
    wrapRef.current?.setPointerCapture(ev.pointerId)
  }

  const byId = (id: MacroNodeRect['id']): MacroNodeRect => nodes.find((n) => n.id === id)!
  const webhookN = byId('webhook')
  const routerN = byId('llm-router')
  const ragN = byId('rag-retrieval')
  const gateN = byId('gate')
  const autoN = byId('auto-respond')
  const escN = byId('escalate')

  const subDetailOpacity = Math.max(0.84, Math.min(1, (zoom - 0.45) / 0.75 + 0.84))
  const labelOpacity = Math.max(0, Math.min(1, (zoom - 0.32) / 0.25))

  // Reactive burst dashoffset helper
  const flashOffset = (stageIdx: number): { opacity: number; offset: number } => {
    const start = stageIdx * 0.14
    const local = (pulsePhase - start) / 0.44
    if (local <= 0 || local >= 1) return { opacity: 0, offset: 0 }
    return { opacity: Math.sin(local * Math.PI), offset: 1 - local }
  }

  // Continuous ambient optical packet along active wires (staggered per stage)
  const ambientPacket = (stagger: number): { opacity: number; offset: number } => {
    const t = (ambientPhase + stagger) % 1
    const env = Math.sin(t * Math.PI)
    return { opacity: 0.25 + 0.72 * env, offset: 1.06 - t * 1.18 }
  }

  // Live micro cosine bars for Reranker sub-node (5 crisp bars reacting to top_k + rerankScore)
  const rerankBars = useMemo(() => {
    const kFrac = (params.topK - 2) / 10
    return [0.98, 0.86, 0.74, 0.58, 0.42].map((w, i) =>
      Math.max(0.18, Math.min(1, evalResult.rerankScore * w + kFrac * (0.04 + i * 0.03))),
    )
  }, [params.topK, evalResult.rerankScore])

  // Confidence Gate live gauge geometry
  const gateBarW = gateN.w - 32
  const gateConfFrac = Math.max(0.05, Math.min(1, (evalResult.confidence - 0.3) / 0.7))
  const gateThrFrac = Math.max(0.05, Math.min(1, (params.threshold - 0.3) / 0.7))
  const gateAccent = evalResult.branch === 'auto' ? pal.green : pal.coral

  const cardFill = pal.isDark ? 'url(#vein-portal-card-grad)' : pal.surface
  const portalFill = pal.isDark ? 'url(#vein-portal-chamber-grad)' : pal.surface
  const subFill = pal.isDark ? 'url(#vein-portal-sub-grad)' : pal.subSurface
  const cardFilter = pal.isDark ? 'url(#vein-portal-card-shadow)' : undefined
  const subFilter = pal.isDark ? 'url(#vein-portal-sub-shadow)' : undefined

  return (
    <div
      ref={wrapRef}
      className="workflow-stage"
      onPointerDown={handleStagePointerDown}
      onPointerMove={handleStagePointerMove}
      onPointerUp={handleStagePointerUp}
      onPointerCancel={handleStagePointerUp}
    >
      <svg className="workflow-svg" width="100%" height="100%">
        <defs>
          {/* Dual-cadence obsidian micro-dot tabletop */}
          <pattern id="vein-portal-dots" width={dotStep} height={dotStep} patternUnits="userSpaceOnUse" x={dotOx} y={dotOy}>
            <circle cx={dotStep * 0.5} cy={dotStep * 0.5} r={dotR} fill={pal.dotMinor} />
          </pattern>
          <pattern id="vein-portal-dots-major" width={majorStep} height={majorStep} patternUnits="userSpaceOnUse" x={majorOx} y={majorOy}>
            <circle cx={majorStep * 0.5} cy={majorStep * 0.5} r={dotR * 1.45} fill={pal.dotMajor} />
          </pattern>

          {/* Studio darkroom key-light & rim-light washes */}
          <radialGradient id="vein-portal-keylight" cx="24%" cy="18%" r="68%">
            <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.085" />
            <stop offset="46%" stopColor="#34D399" stopOpacity="0.025" />
            <stop offset="100%" stopColor="#090C12" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="vein-portal-filllight" cx="80%" cy="76%" r="55%">
            <stop offset="0%" stopColor="#A78BFA" stopOpacity="0.075" />
            <stop offset="55%" stopColor="#F59E0B" stopOpacity="0.02" />
            <stop offset="100%" stopColor="#090C12" stopOpacity="0" />
          </radialGradient>

          {/* Smoked-obsidian beveled glass fills */}
          <linearGradient id="vein-portal-card-grad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#1B2334" stopOpacity="0.96" />
            <stop offset="42%" stopColor="#121825" stopOpacity="0.96" />
            <stop offset="100%" stopColor="#0C101A" stopOpacity="0.98" />
          </linearGradient>
          <linearGradient id="vein-portal-chamber-grad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#151D2C" stopOpacity="0.94" />
            <stop offset="55%" stopColor="#0D121D" stopOpacity="0.94" />
            <stop offset="100%" stopColor="#090D16" stopOpacity="0.97" />
          </linearGradient>
          <linearGradient id="vein-portal-sub-grad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#1B2436" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#101623" stopOpacity="0.97" />
          </linearGradient>
          <linearGradient id="vein-portal-sheen" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.06" />
            <stop offset="38%" stopColor="#FFFFFF" stopOpacity="0.012" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="vein-portal-top-rim" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
            <stop offset="22%" stopColor="#FFFFFF" stopOpacity="0.28" />
            <stop offset="78%" stopColor="#FFFFFF" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>

          {/* Directional Leica darkroom drop shadows & optical flash glow */}
          <filter id="vein-portal-card-shadow" x="-22%" y="-22%" width="144%" height="156%">
            <feDropShadow dx="0" dy="12" stdDeviation="14" floodColor="#020409" floodOpacity="0.62" />
          </filter>
          <filter id="vein-portal-sub-shadow" x="-18%" y="-18%" width="136%" height="148%">
            <feDropShadow dx="0" dy="5" stdDeviation="6" floodColor="#020409" floodOpacity="0.48" />
          </filter>
          <filter id="vein-portal-flash-glow" filterUnits="userSpaceOnUse" x="-400" y="-400" width="2800" height="1600">
            <feGaussianBlur stdDeviation="3.2" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          {/* Precision arrowheads */}
          <marker id="arr-blue" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.2" markerHeight="5.2" orient="auto">
            <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill={pal.blue} />
          </marker>
          <marker id="arr-teal" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.2" markerHeight="5.2" orient="auto">
            <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill={pal.teal} />
          </marker>
          <marker id="arr-purple" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.2" markerHeight="5.2" orient="auto">
            <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill={pal.purple} />
          </marker>
          <marker id="arr-green" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.2" markerHeight="5.2" orient="auto">
            <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill={pal.green} />
          </marker>
          <marker id="arr-coral" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.2" markerHeight="5.2" orient="auto">
            <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill={pal.coral} />
          </marker>
          <marker id="arr-muted" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
            <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill={pal.muted} />
          </marker>
        </defs>

        {/* Obsidian Studio Tabletop + Key/Fill Lighting + Dual-Cadence Micro-Dots */}
        <rect width="100%" height="100%" fill={pal.bg} />
        {pal.isDark && (
          <>
            <rect width="100%" height="100%" fill="url(#vein-portal-keylight)" />
            <rect width="100%" height="100%" fill="url(#vein-portal-filllight)" />
          </>
        )}
        <rect width="100%" height="100%" fill="url(#vein-portal-dots)" />
        <rect width="100%" height="100%" fill="url(#vein-portal-dots-major)" />

        <g transform={`translate(${panX.toFixed(2)}, ${panY.toFixed(2)}) scale(${zoom.toFixed(4)})`}>
          {/* LAYER 1: Multi-Pass Glowing Optical Wires + Continuous Emerald/Amber ShowPassingFlash */}
          <g>
            {routedMacroEdges.map((e) => {
              const marker = !e.active
                ? 'url(#arr-muted)'
                : e.id === 'e-gate-auto'
                  ? 'url(#arr-green)'
                  : e.id === 'e-gate-esc'
                    ? 'url(#arr-coral)'
                    : e.id === 'e-router-rag'
                      ? 'url(#arr-teal)'
                      : e.id === 'e-rag-gate'
                        ? 'url(#arr-purple)'
                        : 'url(#arr-blue)'
              const fl = flashOffset(Math.min(3, e.idx))
              const amb = ambientPacket(e.idx * 0.22)

              return (
                <g key={e.id}>
                  {/* Pass 1: Grounded tabletop shadow */}
                  {pal.isDark && (
                    <path
                      d={e.d}
                      transform="translate(0, 6)"
                      fill="none"
                      stroke="#020408"
                      strokeWidth={e.active ? 5 : 2.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity={e.active ? 0.55 : 0.22}
                    />
                  )}
                  {/* Pass 2: Soft optical cable halo */}
                  {e.active && pal.isDark && (
                    <path
                      d={e.d}
                      fill="none"
                      stroke={e.strokeColor}
                      strokeWidth={7.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity={0.14}
                    />
                  )}
                  {/* Pass 3: Precision luminous cable core */}
                  <path
                    d={e.d}
                    fill="none"
                    stroke={e.active ? e.strokeColor : pal.border}
                    strokeWidth={e.active ? 2.2 : 1.35}
                    strokeDasharray={!e.active ? '5 5' : undefined}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={e.active ? 0.92 : 0.42}
                    markerEnd={marker}
                  />
                  {/* Pass 4a: Continuous ambient emerald/amber ShowPassingFlash packet */}
                  {e.active && (
                    <>
                      <path
                        d={e.d}
                        fill="none"
                        stroke={e.flashColor}
                        strokeWidth={4.2}
                        strokeLinecap="round"
                        pathLength={1}
                        strokeDasharray="0.16 0.84"
                        strokeDashoffset={amb.offset}
                        opacity={amb.opacity * 0.88}
                        filter="url(#vein-portal-flash-glow)"
                      />
                      <path
                        d={e.d}
                        fill="none"
                        stroke="#FFFBEB"
                        strokeWidth={1.6}
                        strokeLinecap="round"
                        pathLength={1}
                        strokeDasharray="0.06 0.94"
                        strokeDashoffset={amb.offset - 0.04}
                        opacity={amb.opacity * 0.85}
                      />
                    </>
                  )}
                  {/* Pass 4b: High-energy reactive burst on parameter change / Run Pulse */}
                  {e.active && fl.opacity > 0.02 && (
                    <path
                      d={e.d}
                      fill="none"
                      stroke={e.id === 'e-gate-esc' ? pal.coral : pal.gold}
                      strokeWidth={5.2}
                      strokeLinecap="round"
                      pathLength={1}
                      strokeDasharray="0.28 0.72"
                      strokeDashoffset={fl.offset}
                      opacity={fl.opacity}
                      filter="url(#vein-portal-flash-glow)"
                    />
                  )}
                </g>
              )
            })}
          </g>

          {/* Movable Golden Zip-Tie Collar (Physics Rope + Tie Bundle) */}
          {wireMode === 'physics-rope' && tieActive && (
            <g
              data-interactive="true"
              transform={`translate(${tiePos.x}, ${tiePos.y})`}
              style={{ cursor: 'grab' }}
              onPointerDown={(ev) => {
                ev.stopPropagation()
                dragRef.current = {
                  kind: 'tie',
                  startX: ev.clientX,
                  startY: ev.clientY,
                  origX: tiePos.x,
                  origY: tiePos.y,
                }
                wrapRef.current?.setPointerCapture(ev.pointerId)
              }}
              onDoubleClick={(ev) => {
                ev.stopPropagation()
                onSnipTie()
              }}
            >
              <circle r={17} fill={pal.gold} opacity={0.14} />
              <circle r={13} fill={pal.surface} stroke={pal.gold} strokeWidth={2.2} />
              <circle r={4.5} fill={pal.gold} />
              <text y={26} textAnchor="middle" fill={pal.gold} fontFamily="var(--font-mono)" fontSize={9.5}>
                tie · dbl-click snip
              </text>
            </g>
          )}

          {/* LAYER 2: Smoked-Obsidian Beveled Macro Cards + LIVE SUBGRAPH PORTALS */}

          {/* 1. Webhook Input Node */}
          <g transform={`translate(${webhookN.x}, ${webhookN.y})`} style={{ cursor: 'grab' }} onPointerDown={(e) => startNodeDrag(e, webhookN)}>
            {pal.isDark && (
              <rect x={-4} y={-4} width={webhookN.w + 8} height={webhookN.h + 8} rx={16} fill={pal.blue} opacity={0.07} />
            )}
            <rect
              width={webhookN.w}
              height={webhookN.h}
              rx={13}
              fill={cardFill}
              stroke={pal.blue}
              strokeOpacity={0.62}
              strokeWidth={1.35}
              filter={cardFilter}
            />
            {pal.isDark && (
              <>
                <rect width={webhookN.w} height={webhookN.h} rx={13} fill="url(#vein-portal-sheen)" pointerEvents="none" />
                <line x1={14} y1={1} x2={webhookN.w - 14} y2={1} stroke="url(#vein-portal-top-rim)" strokeWidth={1.1} />
              </>
            )}
            <circle cx={16} cy={22} r={3.6} fill={pal.blue} />
            <circle cx={16} cy={22} r={6.8} fill={pal.blue} opacity={0.18} />
            <text x={28} y={26.5} fill={pal.ink} fontFamily="var(--font-serif)" fontWeight={600} fontSize={15.5}>
              Webhook Input
            </text>
            <text x={16} y={44} fill={pal.blue} fontFamily="var(--font-mono)" fontSize={9.8} letterSpacing="0.03em">
              POST /agent/run
            </text>
            <g
              data-interactive="true"
              data-testid="node-query-chip"
              transform="translate(14, 57)"
              style={{ cursor: 'pointer' }}
              onClick={(e) => {
                e.stopPropagation()
                onCycleQuery()
              }}
            >
              <rect
                width={webhookN.w - 28}
                height={30}
                rx={7}
                fill={pal.recess}
                stroke={pal.blue}
                strokeOpacity={0.32}
                strokeWidth={1}
              />
              <text x={10} y={19} fill={pal.ink} fontFamily="var(--font-serif)" fontStyle="italic" fontSize={12.5}>
                “{evalResult.preset.label}”
              </text>
              <text x={webhookN.w - 38} y={18.5} textAnchor="end" fill={pal.gold} fontFamily="var(--font-mono)" fontSize={10}>
                ↻
              </text>
            </g>
            <text x={16} y={109} fill={pal.muted} fontFamily="var(--font-mono)" fontSize={9.5}>
              {evalResult.preset.inputTokens} tok · {evalResult.preset.intentLabel}
            </text>
            <PortSocket cx={webhookN.w} cy={webhookN.h * 0.5} accent={pal.blue} pal={pal} />
          </g>

          {/* 2. LLM Router — COMPOUND SUBGRAPH PORTAL */}
          <g
            transform={`translate(${routerN.x}, ${routerN.y})`}
            style={{ cursor: 'grab' }}
            onPointerDown={(e) => startNodeDrag(e, routerN)}
            onDoubleClick={(e) => {
              e.stopPropagation()
              onDiveSubgraph(divedSubgraph === 'llm-router' ? null : 'llm-router')
            }}
          >
            {pal.isDark && (
              <rect
                x={-6}
                y={-6}
                width={routerN.w + 12}
                height={routerN.h + 12}
                rx={20}
                fill={divedSubgraph === 'llm-router' ? pal.blue : pal.teal}
                opacity={divedSubgraph === 'llm-router' ? 0.14 : 0.075}
              />
            )}
            <rect
              width={routerN.w}
              height={routerN.h}
              rx={15}
              fill={portalFill}
              stroke={divedSubgraph === 'llm-router' ? pal.blue : pal.teal}
              strokeOpacity={divedSubgraph === 'llm-router' ? 0.92 : 0.65}
              strokeWidth={divedSubgraph === 'llm-router' ? 1.85 : 1.35}
              filter={cardFilter}
            />
            {pal.isDark && (
              <>
                <rect width={routerN.w} height={routerN.h} rx={15} fill="url(#vein-portal-sheen)" pointerEvents="none" />
                <line x1={16} y1={1} x2={routerN.w - 16} y2={1} stroke="url(#vein-portal-top-rim)" strokeWidth={1.15} />
              </>
            )}

            {/* Recessed glowing portal aperture window */}
            <rect
              x={10}
              y={36}
              width={routerN.w - 20}
              height={routerN.h - 46}
              rx={10}
              fill={pal.recess}
              fillOpacity={pal.isDark ? 0.78 : 0.55}
              stroke={pal.teal}
              strokeOpacity={0.28}
              strokeWidth={1}
              strokeDasharray="5 4"
            />
            <PortalCorners x={10} y={36} w={routerN.w - 20} h={routerN.h - 46} color={divedSubgraph === 'llm-router' ? pal.blue : pal.teal} />

            {/* Portal Header + Dive In Pill */}
            <circle cx={18} cy={20} r={3.5} fill={pal.teal} />
            <circle cx={18} cy={20} r={6.5} fill={pal.teal} opacity={0.2} />
            <text x={30} y={24.5} fill={pal.ink} fontFamily="var(--font-serif)" fontWeight={600} fontSize={15}>
              LLM Router
            </text>
            <text x={118} y={24} fill={pal.muted} fontFamily="var(--font-mono)" fontSize={9.5}>
              portal · {evalResult.routerMs}ms
            </text>
            <g
              data-interactive="true"
              data-testid="dive-llm-router"
              transform={`translate(${routerN.w - 76}, 8)`}
              style={{ cursor: 'pointer' }}
              onClick={(e) => {
                e.stopPropagation()
                onDiveSubgraph(divedSubgraph === 'llm-router' ? null : 'llm-router')
              }}
            >
              <rect
                width={66}
                height={22}
                rx={11}
                fill={pal.isDark ? 'rgba(56, 189, 248, 0.12)' : pal.subSurface}
                stroke={pal.blue}
                strokeOpacity={0.72}
                strokeWidth={1}
              />
              <text x={33} y={14.5} textAnchor="middle" fill={pal.blue} fontFamily="var(--font-serif)" fontSize={11} fontWeight={500}>
                {divedSubgraph === 'llm-router' ? 'Ascend ↙' : 'Dive In ↗'}
              </text>
            </g>

            {/* LIVE INTERNAL 4-NODE SUB-DAG INSIDE PORTAL WINDOW */}
            <g opacity={subDetailOpacity}>
              {/* Internal sub-wires + continuous ShowPassingFlash slivers */}
              {[
                { d: 'M 134 74 C 150 74, 150 74, 166 74', color: pal.blue, flash: pal.green, st: 0.08 },
                { d: 'M 75 102 C 75 121, 75 121, 75 138', color: pal.teal, flash: pal.gold, st: 0.32 },
                { d: 'M 227 102 C 227 121, 227 121, 227 138', color: pal.gold, flash: pal.gold, st: 0.56 },
                { d: 'M 134 176 C 150 176, 150 176, 166 176', color: pal.green, flash: pal.green, st: 0.74 },
              ].map((w, wi) => {
                const pkt = ambientPacket(w.st)
                return (
                  <g key={`r-sub-${wi}`}>
                    <path d={w.d} fill="none" stroke={w.color} strokeWidth={1.5} opacity={0.68} />
                    <path
                      d={w.d}
                      fill="none"
                      stroke={w.flash}
                      strokeWidth={3.1}
                      strokeLinecap="round"
                      pathLength={1}
                      strokeDasharray="0.28 0.72"
                      strokeDashoffset={pkt.offset}
                      opacity={pkt.opacity * 0.9}
                    />
                  </g>
                )
              })}

              {/* Sub-node 1: Tokenizer */}
              <g transform="translate(18, 46)">
                <rect width={116} height={56} rx={8} fill={subFill} stroke={pal.blue} strokeOpacity={0.35} strokeWidth={1} filter={subFilter} />
                {pal.isDark && <line x1={8} y1={1} x2={108} y2={1} stroke="url(#vein-portal-top-rim)" strokeWidth={0.9} />}
                <text x={10} y={20} fill={pal.ink} fontFamily="var(--font-serif)" fontWeight={600} fontSize={12}>
                  Tokenizer
                </text>
                <text x={10} y={39} fill={pal.blue} fontFamily="var(--font-mono)" fontSize={9.5} fontWeight={500}>
                  {evalResult.routerTokens} tokens
                </text>
              </g>

              {/* Sub-node 2: Intent Head */}
              <g transform="translate(166, 46)">
                <rect width={120} height={56} rx={8} fill={subFill} stroke={pal.teal} strokeOpacity={0.35} strokeWidth={1} filter={subFilter} />
                {pal.isDark && <line x1={8} y1={1} x2={112} y2={1} stroke="url(#vein-portal-top-rim)" strokeWidth={0.9} />}
                <text x={10} y={20} fill={pal.ink} fontFamily="var(--font-serif)" fontWeight={600} fontSize={12}>
                  Intent Head
                </text>
                <text x={10} y={39} fill={pal.teal} fontFamily="var(--font-mono)" fontSize={9.5} fontWeight={500}>
                  {evalResult.preset.intentLabel}
                </text>
              </g>

              {/* Sub-node 3: Temp Sampler with LIVE INLINE SLIDER */}
              <g transform="translate(18, 138)">
                <rect width={116} height={76} rx={8} fill={subFill} stroke={pal.gold} strokeOpacity={0.58} strokeWidth={1.15} filter={subFilter} />
                {pal.isDark && <line x1={8} y1={1} x2={108} y2={1} stroke="url(#vein-portal-top-rim)" strokeWidth={0.9} />}
                <text x={10} y={19} fill={pal.ink} fontFamily="var(--font-serif)" fontWeight={600} fontSize={12}>
                  Temp Sampler
                </text>
                <InlineSvgSlider
                  x={10}
                  y={42}
                  w={96}
                  value={params.temperature}
                  min={0.0}
                  max={1.0}
                  step={0.05}
                  accent={pal.gold}
                  label="T"
                  formatted={params.temperature.toFixed(2)}
                  pal={pal}
                  testId="slider-temp"
                  onChange={(v) => onParamsChange({ temperature: v })}
                />
              </g>

              {/* Sub-node 4: Route Emit with live entropy meter */}
              <g transform="translate(166, 138)">
                <rect width={120} height={76} rx={8} fill={subFill} stroke={pal.green} strokeOpacity={0.36} strokeWidth={1} filter={subFilter} />
                {pal.isDark && <line x1={8} y1={1} x2={112} y2={1} stroke="url(#vein-portal-top-rim)" strokeWidth={0.9} />}
                <text x={10} y={19} fill={pal.ink} fontFamily="var(--font-serif)" fontWeight={600} fontSize={12}>
                  Route Emit
                </text>
                <text x={10} y={36} fill={pal.muted} fontFamily="var(--font-mono)" fontSize={9.2}>
                  H = {evalResult.routerEntropy.toFixed(2)} bits
                </text>
                <rect x={10} y={44} width={100} height={3.5} rx={1.75} fill={pal.recess} />
                <rect
                  x={10}
                  y={44}
                  width={Math.max(8, Math.min(100, evalResult.routerEntropy * 115))}
                  height={3.5}
                  rx={1.75}
                  fill={pal.gold}
                  opacity={0.9}
                />
                <text x={10} y={64} fill={pal.green} fontFamily="var(--font-mono)" fontSize={9.5}>
                  → rag.query
                </text>
              </g>

              <text x={18} y={248} fill={pal.muted} fontFamily="var(--font-serif)" fontStyle="italic" fontSize={11}>
                Live nested portal · zoom or scrub T inline
              </text>
            </g>

            <PortSocket cx={0} cy={routerN.h * 0.5} accent={pal.blue} pal={pal} />
            <PortSocket cx={routerN.w} cy={routerN.h * 0.5} accent={pal.teal} pal={pal} />
          </g>

          {/* 3. RAG Retrieval — COMPOUND SUBGRAPH PORTAL */}
          <g
            transform={`translate(${ragN.x}, ${ragN.y})`}
            style={{ cursor: 'grab' }}
            onPointerDown={(e) => startNodeDrag(e, ragN)}
            onDoubleClick={(e) => {
              e.stopPropagation()
              onDiveSubgraph(divedSubgraph === 'rag-retrieval' ? null : 'rag-retrieval')
            }}
          >
            {pal.isDark && (
              <rect
                x={-6}
                y={-6}
                width={ragN.w + 12}
                height={ragN.h + 12}
                rx={20}
                fill={divedSubgraph === 'rag-retrieval' ? pal.gold : pal.purple}
                opacity={divedSubgraph === 'rag-retrieval' ? 0.16 : 0.085}
              />
            )}
            <rect
              width={ragN.w}
              height={ragN.h}
              rx={15}
              fill={portalFill}
              stroke={divedSubgraph === 'rag-retrieval' ? pal.gold : pal.purple}
              strokeOpacity={divedSubgraph === 'rag-retrieval' ? 0.94 : 0.68}
              strokeWidth={divedSubgraph === 'rag-retrieval' ? 1.9 : 1.35}
              filter={cardFilter}
            />
            {pal.isDark && (
              <>
                <rect width={ragN.w} height={ragN.h} rx={15} fill="url(#vein-portal-sheen)" pointerEvents="none" />
                <line x1={16} y1={1} x2={ragN.w - 16} y2={1} stroke="url(#vein-portal-top-rim)" strokeWidth={1.15} />
              </>
            )}

            {/* Recessed glowing portal aperture window */}
            <rect
              x={10}
              y={36}
              width={ragN.w - 20}
              height={ragN.h - 46}
              rx={10}
              fill={pal.recess}
              fillOpacity={pal.isDark ? 0.78 : 0.55}
              stroke={divedSubgraph === 'rag-retrieval' ? pal.gold : pal.purple}
              strokeOpacity={0.32}
              strokeWidth={1}
              strokeDasharray="5 4"
            />
            <PortalCorners x={10} y={36} w={ragN.w - 20} h={ragN.h - 46} color={divedSubgraph === 'rag-retrieval' ? pal.gold : pal.purple} />

            {/* Portal Header + Dive In Pill */}
            <circle cx={18} cy={20} r={3.5} fill={pal.purple} />
            <circle cx={18} cy={20} r={6.5} fill={pal.purple} opacity={0.22} />
            <text x={30} y={24.5} fill={pal.ink} fontFamily="var(--font-serif)" fontWeight={600} fontSize={15}>
              RAG Retrieval
            </text>
            <text x={136} y={24} fill={pal.muted} fontFamily="var(--font-mono)" fontSize={9.5}>
              portal · {evalResult.ragMs}ms
            </text>
            <g
              data-interactive="true"
              data-testid="dive-rag-retrieval"
              transform={`translate(${ragN.w - 76}, 8)`}
              style={{ cursor: 'pointer' }}
              onClick={(e) => {
                e.stopPropagation()
                onDiveSubgraph(divedSubgraph === 'rag-retrieval' ? null : 'rag-retrieval')
              }}
            >
              <rect
                width={66}
                height={22}
                rx={11}
                fill={pal.isDark ? 'rgba(167, 139, 250, 0.14)' : pal.subSurface}
                stroke={divedSubgraph === 'rag-retrieval' ? pal.gold : pal.purple}
                strokeOpacity={0.78}
                strokeWidth={1}
              />
              <text
                x={33}
                y={14.5}
                textAnchor="middle"
                fill={divedSubgraph === 'rag-retrieval' ? pal.gold : pal.purple}
                fontFamily="var(--font-serif)"
                fontSize={11}
                fontWeight={500}
              >
                {divedSubgraph === 'rag-retrieval' ? 'Ascend ↙' : 'Dive In ↗'}
              </text>
            </g>

            {/* LIVE INTERNAL 4-NODE RAG SUB-DAG INSIDE PORTAL WINDOW */}
            <g opacity={subDetailOpacity}>
              {[
                { d: 'M 142 74 C 158 74, 158 74, 174 74', color: pal.blue, flash: pal.green, st: 0.14 },
                { d: 'M 242 120 C 242 132, 82 132, 82 142', color: pal.gold, flash: pal.gold, st: 0.44 },
                { d: 'M 142 178 C 158 178, 158 178, 174 178', color: pal.green, flash: pal.green, st: 0.72 },
              ].map((w, wi) => {
                const pkt = ambientPacket(w.st)
                return (
                  <g key={`rag-sub-${wi}`}>
                    <path d={w.d} fill="none" stroke={w.color} strokeWidth={1.55} opacity={0.74} />
                    <path
                      d={w.d}
                      fill="none"
                      stroke={w.flash}
                      strokeWidth={3.2}
                      strokeLinecap="round"
                      pathLength={1}
                      strokeDasharray="0.26 0.74"
                      strokeDashoffset={pkt.offset}
                      opacity={pkt.opacity * 0.92}
                    />
                  </g>
                )
              })}
              {flashOffset(1).opacity > 0.02 && (
                <path
                  d="M 242 120 C 242 132, 82 132, 82 142"
                  fill="none"
                  stroke={pal.gold}
                  strokeWidth={4.0}
                  strokeLinecap="round"
                  pathLength={1}
                  strokeDasharray="0.3 0.7"
                  strokeDashoffset={flashOffset(1).offset}
                  opacity={flashOffset(1).opacity}
                  filter="url(#vein-portal-flash-glow)"
                />
              )}

              {/* Sub-node 1: Embedder */}
              <g transform="translate(18, 46)">
                <rect width={124} height={60} rx={8} fill={subFill} stroke={pal.blue} strokeOpacity={0.38} strokeWidth={1} filter={subFilter} />
                {pal.isDark && <line x1={8} y1={1} x2={116} y2={1} stroke="url(#vein-portal-top-rim)" strokeWidth={0.9} />}
                <text x={10} y={20} fill={pal.ink} fontFamily="var(--font-serif)" fontWeight={600} fontSize={12}>
                  Embedder
                </text>
                <text x={10} y={40} fill={pal.blue} fontFamily="var(--font-mono)" fontSize={9.5}>
                  ℝ¹⁵³⁶ dense
                </text>
              </g>

              {/* Sub-node 2: Vector Search — LEVEL-2 NESTED SUBGRAPH PORTAL (HNSW Engine inside RAG Retrieval!) */}
              <g
                transform="translate(174, 46)"
                data-interactive="true"
                style={{ cursor: 'pointer' }}
                onDoubleClick={(e) => {
                  e.stopPropagation()
                  onDiveSubgraph(divedSubgraph === 'hnsw-engine' ? 'rag-retrieval' : 'hnsw-engine')
                }}
              >
                <rect
                  width={134}
                  height={74}
                  rx={8}
                  fill={subFill}
                  stroke={divedSubgraph === 'hnsw-engine' ? pal.gold : pal.blue}
                  strokeOpacity={divedSubgraph === 'hnsw-engine' ? 0.96 : 0.72}
                  strokeWidth={divedSubgraph === 'hnsw-engine' ? 1.4 : 1.15}
                  filter={subFilter}
                />
                {pal.isDark && <line x1={8} y1={1} x2={126} y2={1} stroke="url(#vein-portal-top-rim)" strokeWidth={0.9} />}
                <text x={8} y={14} fill={pal.ink} fontFamily="var(--font-serif)" fontWeight={600} fontSize={10.5}>
                  Vector Search
                </text>
                <g
                  transform="translate(94, 4)"
                  onClick={(e) => {
                    e.stopPropagation()
                    onDiveSubgraph(divedSubgraph === 'hnsw-engine' ? 'rag-retrieval' : 'hnsw-engine')
                  }}
                >
                  <rect
                    width={34}
                    height={12}
                    rx={6}
                    fill={pal.isDark ? 'rgba(56, 189, 248, 0.16)' : pal.recess}
                    stroke={divedSubgraph === 'hnsw-engine' ? pal.gold : pal.blue}
                    strokeWidth={0.7}
                  />
                  <text
                    x={17}
                    y={8.5}
                    textAnchor="middle"
                    fill={divedSubgraph === 'hnsw-engine' ? pal.gold : pal.blue}
                    fontFamily="var(--font-mono)"
                    fontSize={6.4}
                    fontWeight={600}
                  >
                    {divedSubgraph === 'hnsw-engine' ? 'L1 ↙' : 'L2 ↗'}
                  </text>
                </g>

                {/* Recessed Level-2 Nested HNSW Portal Window INSIDE Vector Search! */}
                <rect
                  x={6}
                  y={18}
                  width={122}
                  height={33}
                  rx={4.5}
                  fill={pal.recess}
                  fillOpacity={0.86}
                  stroke={divedSubgraph === 'hnsw-engine' ? pal.gold : pal.blue}
                  strokeOpacity={0.36}
                  strokeWidth={0.6}
                  strokeDasharray="2.5 2"
                />
                {/* Live Level-2 4-node micro-DAG: INT8 -> HNSW -> SIMD -> Top-K Heap */}
                <g>
                  {[
                    { d: 'M 33 34 L 39 34', col: pal.blue, st: 0.08 },
                    { d: 'M 63 34 L 69 34', col: pal.teal, st: 0.36 },
                    { d: 'M 93 34 L 99 34', col: pal.gold, st: 0.64 },
                  ].map((edge, ei) => {
                    const p2 = ambientPacket(edge.st)
                    return (
                      <g key={`l2-e-${ei}`}>
                        <path d={edge.d} fill="none" stroke={edge.col} strokeWidth={0.9} opacity={0.82} />
                        <path
                          d={edge.d}
                          fill="none"
                          stroke="#FFFFFF"
                          strokeWidth={1.6}
                          strokeLinecap="round"
                          pathLength={1}
                          strokeDasharray="0.35 0.65"
                          strokeDashoffset={p2.offset}
                          opacity={p2.opacity}
                        />
                      </g>
                    )
                  })}
                  {[
                    { x: 9, title: 'INT8', val: '1536d', col: pal.blue },
                    { x: 39, title: 'HNSW', val: 'ef=64', col: pal.teal },
                    { x: 69, title: 'SIMD', val: 'cos()', col: pal.purple },
                    { x: 99, title: 'Heap', val: `k=${params.topK}`, col: pal.gold },
                  ].map((l2) => (
                    <g key={l2.title} transform={`translate(${l2.x}, 22)`}>
                      <rect
                        width={24}
                        height={25}
                        rx={3}
                        fill={subFill}
                        stroke={l2.col}
                        strokeOpacity={0.72}
                        strokeWidth={0.65}
                      />
                      <text x={12} y={10.5} textAnchor="middle" fill={pal.ink} fontFamily="var(--font-mono)" fontSize={5.4} fontWeight={600}>
                        {l2.title}
                      </text>
                      <text x={12} y={19.5} textAnchor="middle" fill={l2.col} fontFamily="var(--font-mono)" fontSize={4.8}>
                        {l2.val}
                      </text>
                    </g>
                  ))}
                </g>

                <InlineSvgSlider
                  x={10}
                  y={61}
                  w={114}
                  value={params.topK}
                  min={2}
                  max={12}
                  step={1}
                  accent={pal.blue}
                  label="top_k"
                  formatted={String(params.topK)}
                  pal={pal}
                  testId="slider-topk"
                  onChange={(v) => onParamsChange({ topK: Math.round(v) })}
                />
              </g>

              {/* Sub-node 3: Cross-Encoder Reranker with live cosine micro-bars */}
              <g transform="translate(18, 142)">
                <rect width={124} height={72} rx={8} fill={subFill} stroke={pal.purple} strokeOpacity={0.55} strokeWidth={1.1} filter={subFilter} />
                {pal.isDark && <line x1={8} y1={1} x2={116} y2={1} stroke="url(#vein-portal-top-rim)" strokeWidth={0.9} />}
                <text x={10} y={19} fill={pal.ink} fontFamily="var(--font-serif)" fontWeight={600} fontSize={12}>
                  Reranker
                </text>
                <text x={10} y={37} fill={pal.muted} fontFamily="var(--font-mono)" fontSize={9.2}>
                  recall {evalResult.recallScore.toFixed(2)}
                </text>
                <text x={10} y={56} fill={pal.gold} fontFamily="var(--font-mono)" fontSize={10} fontWeight={600}>
                  score {evalResult.rerankScore.toFixed(2)}
                </text>
                {/* 5 live cosine rank micro-bars */}
                <g transform="translate(88, 30)">
                  {rerankBars.map((hFrac, bi) => {
                    const bh = Math.round(hFrac * 28)
                    return (
                      <rect
                        key={bi}
                        x={bi * 5.5}
                        y={28 - bh}
                        width={3.6}
                        height={bh}
                        rx={1.5}
                        fill={bi === 0 ? pal.gold : pal.purple}
                        opacity={bi === 0 ? 0.95 : 0.72 - bi * 0.08}
                      />
                    )
                  })}
                </g>
              </g>

              {/* Sub-node 4: Context Packer */}
              <g transform="translate(174, 142)">
                <rect width={134} height={72} rx={8} fill={subFill} stroke={pal.green} strokeOpacity={0.38} strokeWidth={1} filter={subFilter} />
                {pal.isDark && <line x1={8} y1={1} x2={126} y2={1} stroke="url(#vein-portal-top-rim)" strokeWidth={0.9} />}
                <text x={10} y={19} fill={pal.ink} fontFamily="var(--font-serif)" fontWeight={600} fontSize={12}>
                  Context Packer
                </text>
                <text x={10} y={39} fill={pal.green} fontFamily="var(--font-mono)" fontSize={9.5} fontWeight={500}>
                  {evalResult.packedTokens} tok packed
                </text>
                <text x={10} y={57} fill={pal.muted} fontFamily="var(--font-mono)" fontSize={9.2}>
                  {evalResult.vectorMatches} chunks · top-{params.topK}
                </text>
              </g>

              <text x={18} y={248} fill={pal.muted} fontFamily="var(--font-serif)" fontStyle="italic" fontSize={11}>
                Scrub top_k to ripple live scores downstream
              </text>
            </g>

            <PortSocket cx={0} cy={ragN.h * 0.5} accent={pal.teal} pal={pal} />
            <PortSocket cx={ragN.w} cy={ragN.h * 0.5} accent={pal.purple} pal={pal} />
          </g>

          {/* 4. Confidence Gate (c ≥ τ) with LIVE VISUAL GAUGE + INLINE THRESHOLD SLIDER */}
          <g transform={`translate(${gateN.x}, ${gateN.y})`} style={{ cursor: 'grab' }} onPointerDown={(e) => startNodeDrag(e, gateN)}>
            {pal.isDark && (
              <rect x={-5} y={-5} width={gateN.w + 10} height={gateN.h + 10} rx={17} fill={gateAccent} opacity={0.09} />
            )}
            <rect
              width={gateN.w}
              height={gateN.h}
              rx={13}
              fill={cardFill}
              stroke={gateAccent}
              strokeOpacity={0.78}
              strokeWidth={1.55}
              filter={cardFilter}
            />
            {pal.isDark && (
              <>
                <rect width={gateN.w} height={gateN.h} rx={13} fill="url(#vein-portal-sheen)" pointerEvents="none" />
                <line x1={14} y1={1} x2={gateN.w - 14} y2={1} stroke="url(#vein-portal-top-rim)" strokeWidth={1.1} />
              </>
            )}

            <circle cx={16} cy={22} r={3.5} fill={gateAccent} />
            <circle cx={16} cy={22} r={6.5} fill={gateAccent} opacity={0.2} />
            <text x={28} y={26.5} fill={pal.ink} fontFamily="var(--font-serif)" fontWeight={600} fontSize={15}>
              Confidence Gate
            </text>
            <text
              x={16}
              y={50}
              fill={gateAccent}
              fontFamily="var(--font-serif)"
              fontStyle="italic"
              fontSize={15.5}
              data-testid="gate-inequality"
            >
              c = {evalResult.confidence.toFixed(2)} {evalResult.branch === 'auto' ? '≥' : '<'} τ = {params.threshold.toFixed(2)}
            </text>

            {/* Live Confidence-vs-Threshold Calibration Gauge */}
            <g transform="translate(16, 61)">
              <rect width={gateBarW} height={5} rx={2.5} fill={pal.recess} stroke={pal.border} strokeWidth={0.6} />
              <rect width={gateBarW * gateConfFrac} height={5} rx={2.5} fill={gateAccent} opacity={0.92} />
              <line
                x1={gateBarW * gateThrFrac}
                y1={-3}
                x2={gateBarW * gateThrFrac}
                y2={8}
                stroke={pal.ink}
                strokeWidth={1.6}
                strokeLinecap="round"
              />
            </g>

            <InlineSvgSlider
              x={16}
              y={88}
              w={gateN.w - 32}
              value={params.threshold}
              min={0.5}
              max={0.95}
              step={0.01}
              accent={gateAccent}
              label="Threshold τ"
              formatted={params.threshold.toFixed(2)}
              pal={pal}
              testId="slider-threshold"
              onChange={(v) => onParamsChange({ threshold: v })}
            />

            <text x={16} y={135} fill={pal.muted} fontFamily="var(--font-mono)" fontSize={9.4}>
              route → {evalResult.branch === 'auto' ? 'auto_respond' : 'human_escalation'}
            </text>

            <PortSocket cx={0} cy={gateN.h * 0.5} accent={pal.purple} pal={pal} />
            <PortSocket cx={gateN.w} cy={gateN.h * 0.35} accent={pal.green} pal={pal} />
            <PortSocket cx={gateN.w} cy={gateN.h * 0.65} accent={pal.coral} pal={pal} />
          </g>

          {/* 5a. Auto-Respond Output Node */}
          <g
            transform={`translate(${autoN.x}, ${autoN.y})`}
            style={{ cursor: 'grab' }}
            opacity={evalResult.branch === 'auto' ? 1 : 0.42}
            onPointerDown={(e) => startNodeDrag(e, autoN)}
          >
            {evalResult.branch === 'auto' && pal.isDark && (
              <rect x={-5} y={-5} width={autoN.w + 10} height={autoN.h + 10} rx={17} fill={pal.green} opacity={0.12} />
            )}
            {evalResult.branch === 'auto' && pulsePhase < 1 && (
              <rect
                x={-7 * pulsePhase}
                y={-7 * pulsePhase}
                width={autoN.w + 14 * pulsePhase}
                height={autoN.h + 14 * pulsePhase}
                rx={16}
                fill="none"
                stroke={pal.green}
                strokeWidth={2}
                opacity={(1 - pulsePhase) * 0.72}
              />
            )}
            <rect
              width={autoN.w}
              height={autoN.h}
              rx={13}
              fill={cardFill}
              stroke={evalResult.branch === 'auto' ? pal.green : pal.border}
              strokeOpacity={evalResult.branch === 'auto' ? 0.85 : 0.45}
              strokeWidth={evalResult.branch === 'auto' ? 1.7 : 1.15}
              filter={cardFilter}
            />
            {pal.isDark && (
              <>
                <rect width={autoN.w} height={autoN.h} rx={13} fill="url(#vein-portal-sheen)" pointerEvents="none" />
                <line x1={14} y1={1} x2={autoN.w - 14} y2={1} stroke="url(#vein-portal-top-rim)" strokeWidth={1.1} />
              </>
            )}
            <circle cx={16} cy={23} r={3.4} fill={evalResult.branch === 'auto' ? pal.green : pal.muted} />
            {evalResult.branch === 'auto' && <circle cx={16} cy={23} r={6.4} fill={pal.green} opacity={0.22} />}
            <text x={28} y={28} fill={pal.ink} fontFamily="var(--font-serif)" fontWeight={600} fontSize={15}>
              Auto-Respond
            </text>
            <text
              x={16}
              y={50}
              fill={evalResult.branch === 'auto' ? pal.green : pal.muted}
              fontFamily="var(--font-mono)"
              fontSize={10}
              fontWeight={600}
              data-testid="status-auto"
            >
              {evalResult.branch === 'auto' ? '● ACTIVE DISPATCH' : '○ STANDBY'}
            </text>
            <text x={16} y={74} fill={pal.muted} fontFamily="var(--font-mono)" fontSize={9.4}>
              {evalResult.totalTokens} tok · {evalResult.totalMs} ms
            </text>
            <text x={16} y={95} fill={pal.muted} fontFamily="var(--font-serif)" fontStyle="italic" fontSize={11.5}>
              Autonomous verified reply
            </text>
            <PortSocket cx={0} cy={autoN.h * 0.5} accent={pal.green} pal={pal} />
          </g>

          {/* 5b. Human Escalation Output Node */}
          <g
            transform={`translate(${escN.x}, ${escN.y})`}
            style={{ cursor: 'grab' }}
            opacity={evalResult.branch === 'escalate' ? 1 : 0.44}
            onPointerDown={(e) => startNodeDrag(e, escN)}
          >
            {evalResult.branch === 'escalate' && pal.isDark && (
              <rect x={-5} y={-5} width={escN.w + 10} height={escN.h + 10} rx={17} fill={pal.coral} opacity={0.13} />
            )}
            {evalResult.branch === 'escalate' && pulsePhase < 1 && (
              <rect
                x={-7 * pulsePhase}
                y={-7 * pulsePhase}
                width={escN.w + 14 * pulsePhase}
                height={escN.h + 14 * pulsePhase}
                rx={16}
                fill="none"
                stroke={pal.coral}
                strokeWidth={2}
                opacity={(1 - pulsePhase) * 0.72}
              />
            )}
            <rect
              width={escN.w}
              height={escN.h}
              rx={13}
              fill={cardFill}
              stroke={evalResult.branch === 'escalate' ? pal.coral : pal.border}
              strokeOpacity={evalResult.branch === 'escalate' ? 0.85 : 0.45}
              strokeWidth={evalResult.branch === 'escalate' ? 1.7 : 1.15}
              filter={cardFilter}
            />
            {pal.isDark && (
              <>
                <rect width={escN.w} height={escN.h} rx={13} fill="url(#vein-portal-sheen)" pointerEvents="none" />
                <line x1={14} y1={1} x2={escN.w - 14} y2={1} stroke="url(#vein-portal-top-rim)" strokeWidth={1.1} />
              </>
            )}
            <circle cx={16} cy={23} r={3.4} fill={evalResult.branch === 'escalate' ? pal.coral : pal.muted} />
            {evalResult.branch === 'escalate' && <circle cx={16} cy={23} r={6.4} fill={pal.coral} opacity={0.22} />}
            <text x={28} y={28} fill={pal.ink} fontFamily="var(--font-serif)" fontWeight={600} fontSize={15}>
              Human Escalation
            </text>
            <text
              x={16}
              y={50}
              fill={evalResult.branch === 'escalate' ? pal.coral : pal.muted}
              fontFamily="var(--font-mono)"
              fontSize={10}
              fontWeight={600}
              data-testid="status-escalate"
            >
              {evalResult.branch === 'escalate' ? '● ESCALATED REVIEW' : '○ STANDBY'}
            </text>
            <text x={16} y={74} fill={pal.muted} fontFamily="var(--font-mono)" fontSize={9.4}>
              c = {evalResult.confidence.toFixed(2)} · {evalResult.totalMs} ms
            </text>
            <text x={16} y={95} fill={pal.muted} fontFamily="var(--font-serif)" fontStyle="italic" fontSize={11.5}>
              Routes ticket to specialist
            </text>
            <PortSocket cx={0} cy={escN.h * 0.5} accent={pal.coral} pal={pal} />
          </g>

          {/* LAYER 3: Sleek Smoked-Glass Edge Telemetry Capsules ABOVE wires & flashes */}
          {labelOpacity > 0.02 && (
            <g style={{ opacity: labelOpacity }} pointerEvents="none">
              {routedMacroEdges.map((e) => {
                const pw = Math.max(54, e.label.length * 6.3 + 22)
                return (
                  <g key={`pill-${e.id}`} transform={`translate(${e.labelPos[0]}, ${e.labelPos[1]})`}>
                    <rect
                      x={-pw * 0.5}
                      y={-10}
                      width={pw}
                      height={20}
                      rx={10}
                      fill={pal.isDark ? '#0B0F18' : pal.bg}
                      fillOpacity={0.92}
                      stroke={e.active ? e.strokeColor : pal.border}
                      strokeOpacity={e.active ? 0.52 : 0.28}
                      strokeWidth={1}
                    />
                    {e.active && <circle cx={-pw * 0.5 + 9.5} cy={0} r={2.3} fill={e.strokeColor} />}
                    <text
                      x={e.active ? 4 : 0}
                      y={3.3}
                      textAnchor="middle"
                      fill={e.active ? pal.ink : pal.muted}
                      fontFamily="var(--font-mono)"
                      fontSize={9.4}
                      fontWeight={500}
                    >
                      {e.label}
                    </text>
                  </g>
                )
              })}
            </g>
          )}
        </g>
      </svg>
    </div>
  )
}
