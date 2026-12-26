// Mode I: Leica-meets-3Blue1Brown Smoked-Glass Agentic Automation Stage.
// Satin obsidian micro-dotted studio surface with studio key-light vignette,
// tactile beveled smoked-acrylic node tiles with machined corner pins & specular rim highlights,
// multi-pass luminous braided & electric-violet pulsing fiber cables, metallic socket collars,
// faceted violet diamond gems, and translucent frosted-glass Sub-Flow container.

import React, { useEffect, useRef, useState } from 'react'
import {
  AGENT_DIAMOND_SOCKETS,
  BLACKBOARD_PALETTE,
  nodeLatencyMs,
  paletteAccent,
  PAPER_PALETTE,
  type AgentFlowConfig,
  type BuiltInFlowNodeId,
  type CustomFlowEdge,
  type FlowNodeId,
  type FlowNodeSpec,
  type Palette,
  type PaletteNodeTemplate,
  type StudioTheme,
} from '../model/agentFlowModel.ts'

export interface DemoPointerOverlay {
  readonly x: number
  readonly y: number
  readonly pressed?: boolean
  readonly ghost?: { readonly title: string; readonly accent: FlowNodeSpec['accent']; readonly glyph: BuiltInFlowNodeId }
  readonly wireFrom?: { readonly x: number; readonly y: number; readonly accent: FlowNodeSpec['accent'] }
}

export interface AgentFlowStageProps {
  readonly nodes: readonly FlowNodeSpec[]
  readonly customEdges: readonly CustomFlowEdge[]
  readonly config: AgentFlowConfig
  readonly theme: StudioTheme
  readonly selectedNodeId: FlowNodeId | null
  readonly pulseVersion: number
  readonly fitTrigger: number
  readonly cinematic: boolean
  readonly demoPointer?: DemoPointerOverlay | null
  readonly onNodesChange: (next: readonly FlowNodeSpec[]) => void
  readonly onAddEdge: (from: FlowNodeId, to: FlowNodeId) => void
  readonly onDropTemplate: (tpl: PaletteNodeTemplate, wx: number, wy: number) => void
  readonly onSelectNode: (id: FlowNodeId | null) => void
}

function cubicPath(x0: number, y0: number, x1: number, y1: number): string {
  const dx = Math.max(46, Math.abs(x1 - x0) * 0.48)
  return `M ${x0.toFixed(1)} ${y0.toFixed(1)} C ${(x0 + dx).toFixed(1)} ${y0.toFixed(1)}, ${(x1 - dx).toFixed(1)} ${y1.toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`
}

function verticalCubicPath(x0: number, y0: number, x1: number, y1: number): string {
  const dy = Math.max(38, Math.abs(y1 - y0) * 0.56)
  return `M ${x0.toFixed(1)} ${y0.toFixed(1)} C ${x0.toFixed(1)} ${(y0 + dy).toFixed(1)}, ${x1.toFixed(1)} ${(y1 - dy).toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`
}

function NodeGlyph({ id, color, size = 24 }: { id: FlowNodeId; color: string; size?: number }): React.JSX.Element {
  const s = size * 0.5
  switch (id) {
    case 'event-listener':
      return (
        <g stroke={color} strokeWidth={1.9} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path
            d={`M ${-s * 0.72} ${-s * 0.52} L ${s * 0.72} ${-s * 0.52} L ${s * 0.72} ${s * 0.36} L ${-s * 0.12} ${s * 0.36} L ${-s * 0.52} ${s * 0.72} L ${-s * 0.52} ${s * 0.36} L ${-s * 0.72} ${s * 0.36} Z`}
            fill={color}
            fillOpacity={0.14}
          />
          <circle cx={-s * 0.25} cy={-s * 0.08} r={1.5} fill={color} />
          <circle cx={0} cy={-s * 0.08} r={1.5} fill={color} />
          <circle cx={s * 0.25} cy={-s * 0.08} r={1.5} fill={color} />
        </g>
      )
    case 'conv-agent':
      return (
        <g stroke={color} strokeWidth={1.85} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <rect x={-s * 0.75} y={-s * 0.65} width={s * 1.5} height={s * 1.3} rx={4.5} fill={color} fillOpacity={0.16} />
          <circle cx={-s * 0.28} cy={-s * 0.1} r={2} fill={color} />
          <circle cx={s * 0.28} cy={-s * 0.1} r={2} fill={color} />
          <path d={`M ${-s * 0.28} ${s * 0.3} Q 0 ${s * 0.54} ${s * 0.28} ${s * 0.3}`} />
          <path d={`M 0 ${-s * 0.65} L 0 ${-s * 0.96}`} />
          <circle cx={0} cy={-s * 1.04} r={1.8} fill={color} />
        </g>
      )
    case 'dispatch-msg':
      return (
        <g stroke={color} strokeWidth={1.9} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path
            d={`M ${-s * 0.75} 0 L ${s * 0.78} ${-s * 0.66} L ${s * 0.36} ${s * 0.72} L ${-s * 0.08} ${s * 0.16} Z`}
            fill={color}
            fillOpacity={0.16}
          />
          <path d={`M ${-s * 0.08} ${s * 0.16} L ${s * 0.78} ${-s * 0.66}`} />
        </g>
      )
    case 'error-handler':
      return (
        <g stroke={color} strokeWidth={1.9} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d={`M 0 ${-s * 0.76} L ${s * 0.8} ${s * 0.68} L ${-s * 0.8} ${s * 0.68} Z`} fill={color} fillOpacity={0.14} />
          <path d={`M 0 ${-s * 0.24} L 0 ${s * 0.2}`} />
          <circle cx={0} cy={s * 0.44} r={1.5} fill={color} />
        </g>
      )
    case 'lang-model':
      return (
        <g stroke={color} strokeWidth={1.8} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <circle cx={0} cy={0} r={s * 0.68} fill={color} fillOpacity={0.12} />
          <path d={`M ${-s * 0.44} 0 C ${-s * 0.2} ${-s * 0.48}, ${s * 0.2} ${s * 0.48}, ${s * 0.44} 0`} />
          <circle cx={-s * 0.44} cy={0} r={1.6} fill={color} />
          <circle cx={s * 0.44} cy={0} r={1.6} fill={color} />
        </g>
      )
    case 'window-memory':
      return (
        <g stroke={color} strokeWidth={1.8} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <ellipse cx={0} cy={-s * 0.44} rx={s * 0.64} ry={s * 0.24} fill={color} fillOpacity={0.18} />
          <path d={`M ${-s * 0.64} ${-s * 0.44} L ${-s * 0.64} ${s * 0.44} A ${s * 0.64} ${s * 0.24} 0 0 0 ${s * 0.64} ${s * 0.44} L ${s * 0.64} ${-s * 0.44}`} />
          <path d={`M ${-s * 0.64} 0 A ${s * 0.64} ${s * 0.24} 0 0 0 ${s * 0.64} 0`} />
        </g>
      )
    case 'image-tool':
      return (
        <g stroke={color} strokeWidth={1.8} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <rect x={-s * 0.72} y={-s * 0.56} width={s * 1.44} height={s * 1.12} rx={2.5} fill={color} fillOpacity={0.14} />
          <circle cx={-s * 0.28} cy={-s * 0.16} r={2.1} fill={color} />
          <path d={`M ${-s * 0.68} ${s * 0.44} L ${-s * 0.14} ${-s * 0.04} L ${s * 0.18} ${s * 0.24} L ${s * 0.46} ${0} L ${s * 0.7} ${s * 0.44}`} />
        </g>
      )
    case 'output-parser':
      return (
        <g stroke={color} strokeWidth={1.8} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d={`M ${-s * 0.34} ${-s * 0.64} C ${-s * 0.62} ${-s * 0.64}, ${-s * 0.5} ${-s * 0.1}, ${-s * 0.74} 0 C ${-s * 0.5} ${s * 0.1}, ${-s * 0.62} ${s * 0.64}, ${-s * 0.34} ${s * 0.64}`} />
          <path d={`M ${s * 0.34} ${-s * 0.64} C ${s * 0.62} ${-s * 0.64}, ${s * 0.5} ${-s * 0.1}, ${s * 0.74} 0 C ${s * 0.5} ${s * 0.1}, ${s * 0.62} ${s * 0.64}, ${s * 0.34} ${s * 0.64}`} />
          <circle cx={0} cy={0} r={1.8} fill={color} />
        </g>
      )
    case 'sub-trigger':
      return (
        <g stroke={color} strokeWidth={1.85} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <polygon points={`${-s * 0.34},${-s * 0.58} ${s * 0.64},0 ${-s * 0.34},${s * 0.58}`} fill={color} fillOpacity={0.2} />
        </g>
      )
    case 'sub-prompt':
      return (
        <g stroke={color} strokeWidth={1.8} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path
            d={`M 0 ${-s * 0.76} L ${s * 0.2} ${-s * 0.2} L ${s * 0.76} 0 L ${s * 0.2} ${s * 0.2} L 0 ${s * 0.76} L ${-s * 0.2} ${s * 0.2} L ${-s * 0.76} 0 L ${-s * 0.2} ${-s * 0.2} Z`}
            fill={color}
            fillOpacity={0.18}
          />
        </g>
      )
    case 'sub-render':
      return (
        <g stroke={color} strokeWidth={1.8} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <rect x={-s * 0.68} y={-s * 0.68} width={s * 1.36} height={s * 1.36} rx={3} fill={color} fillOpacity={0.12} />
          <path d={`M ${-s * 0.68} 0 L ${s * 0.68} 0 M 0 ${-s * 0.68} L 0 ${s * 0.68}`} opacity={0.5} />
          <circle cx={0} cy={0} r={s * 0.3} fill={color} fillOpacity={0.38} />
        </g>
      )
    case 'sub-deliver':
    default:
      return (
        <g stroke={color} strokeWidth={2.0} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <circle cx={0} cy={0} r={s * 0.64} fill={color} fillOpacity={0.14} strokeOpacity={0.45} />
          <path d={`M ${-s * 0.42} ${s * 0.04} L ${-s * 0.1} ${s * 0.36} L ${s * 0.46} ${-s * 0.32}`} />
        </g>
      )
  }
}

function MetallicPinSocket({ cx, cy, color, dark }: { cx: number; cy: number; color: string; dark: boolean }): React.JSX.Element {
  return (
    <g transform={`translate(${cx}, ${cy})`}>
      <circle r={6.2} fill={dark ? '#0A0D16' : '#E2E6EE'} stroke="url(#af-metal-ring)" strokeWidth={1.4} />
      <circle r={3.1} fill={color} />
      <circle cx={-1} cy={-1} r={1.0} fill="#FFFFFF" opacity={0.75} />
    </g>
  )
}

function FacetedDiamondSocket({ cx, cy, color, dark }: { cx: number; cy: number; color: string; dark: boolean }): React.JSX.Element {
  return (
    <g transform={`translate(${cx}, ${cy})`}>
      <polygon points="0,-7.5 7.5,0 0,7.5 -7.5,0" fill={dark ? '#111427' : '#F4F1FA'} stroke="url(#af-metal-ring)" strokeWidth={1.2} />
      <polygon points="0,-5.4 5.4,0 0,5.4 -5.4,0" fill={color} fillOpacity={0.85} />
      <polygon points="0,-5.4 5.4,0 0,0 -5.4,0" fill="#FFFFFF" fillOpacity={0.32} />
    </g>
  )
}

function CornerMicroPins({ w, h, inset = 8.5, dark }: { w: number; h: number; inset?: number; dark: boolean }): React.JSX.Element {
  const pts: readonly [number, number][] = [
    [inset, inset],
    [w - inset, inset],
    [inset, h - inset],
    [w - inset, h - inset],
  ]
  return (
    <g opacity={dark ? 0.72 : 0.45}>
      {pts.map(([px, py], i) => (
        <g key={i} transform={`translate(${px}, ${py})`}>
          <circle r={1.85} fill="url(#af-screw-metal)" stroke={dark ? '#05070D' : '#9AA3B2'} strokeWidth={0.55} />
          <circle cx={-0.55} cy={-0.55} r={0.55} fill="#FFFFFF" opacity={0.8} />
        </g>
      ))}
    </g>
  )
}

function LightningTriggerBadge({ x, y, pal, dark }: { x: number; y: number; pal: Palette; dark: boolean }): React.JSX.Element {
  return (
    <g transform={`translate(${x}, ${y})`}>
      <circle r={15} fill={pal.crimson} opacity={dark ? 0.18 : 0.12} filter="url(#af-soft-bloom)" />
      <circle r={11.5} fill={dark ? '#181018' : '#FFF4F4'} stroke={pal.crimson} strokeWidth={1.65} />
      <path
        d="M 1.4 -6.6 L -4.5 0.6 L -0.4 0.6 L -1.6 6.6 L 4.5 -0.8 L 0.4 -0.8 Z"
        fill={pal.crimson}
        filter="url(#af-glow)"
      />
    </g>
  )
}

interface BraidedCableProps {
  readonly d: string
  readonly color: string
  readonly active: boolean
  readonly dashed?: boolean
  readonly dark: boolean
  readonly markerEnd?: string
  readonly flashOpacity: number
  readonly flashOffset: number
  readonly flashColor: string
}

function LuminousBraidedCable({
  d,
  color,
  active,
  dashed = false,
  dark,
  markerEnd,
  flashOpacity,
  flashOffset,
  flashColor,
}: BraidedCableProps): React.JSX.Element {
  if (!active) {
    return (
      <g>
        {dark && (
          <path
            d={d}
            fill="none"
            stroke={color}
            strokeWidth={4.5}
            strokeLinecap="round"
            opacity={0.1}
            filter="url(#af-soft-bloom)"
          />
        )}
        <path
          d={d}
          fill="none"
          stroke={color}
          strokeWidth={1.75}
          strokeDasharray="6 6"
          strokeLinecap="round"
          opacity={dark ? 0.46 : 0.35}
          markerEnd={markerEnd}
        />
      </g>
    )
  }

  return (
    <g>
      {/* 1. Ground cast shadow on satin obsidian studio surface */}
      {dark && (
        <path
          d={d}
          transform="translate(0, 5)"
          fill="none"
          stroke="#000000"
          strokeWidth={5.5}
          strokeLinecap="round"
          opacity={0.42}
        />
      )}
      {/* 2. Soft floor ambient bloom */}
      <path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={dashed ? 7.5 : 8.5}
        strokeLinecap="round"
        opacity={dark ? 0.22 : 0.14}
        filter="url(#af-soft-bloom)"
      />
      {/* 3. Outer glowing braided / silk-dashed sheath */}
      <path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={dashed ? 2.8 : 3.4}
        strokeLinecap="round"
        strokeDasharray={dashed ? '7 6' : undefined}
        opacity={0.92}
        markerEnd={markerEnd}
      />
      {/* 4. Woven metallic fiber texture over-braid */}
      <path
        d={d}
        fill="none"
        stroke="#FFFFFF"
        strokeWidth={dashed ? 1.25 : 1.35}
        strokeLinecap="round"
        strokeDasharray={dashed ? '2.5 10.5' : '2.2 3.2'}
        opacity={dark ? 0.48 : 0.55}
      />
      {/* 5. Travelling ShowPassingFlash luminous energy packet */}
      {flashOpacity > 0.02 && (
        <>
          <path
            d={d}
            fill="none"
            stroke={flashColor}
            strokeWidth={6.5}
            strokeLinecap="round"
            pathLength={1}
            strokeDasharray="0.22 0.78"
            strokeDashoffset={flashOffset}
            opacity={flashOpacity * 0.72}
            filter="url(#af-glow)"
          />
          <path
            d={d}
            fill="none"
            stroke="#FFFFFF"
            strokeWidth={2.0}
            strokeLinecap="round"
            pathLength={1}
            strokeDasharray="0.14 0.86"
            strokeDashoffset={flashOffset}
            opacity={flashOpacity * 0.95}
          />
        </>
      )}
    </g>
  )
}

export function AgentFlowStage({
  nodes,
  customEdges,
  config,
  theme,
  selectedNodeId,
  pulseVersion,
  fitTrigger,
  cinematic,
  demoPointer = null,
  onNodesChange,
  onAddEdge,
  onDropTemplate,
  onSelectNode,
}: AgentFlowStageProps): React.JSX.Element {
  const dark = theme === 'blackboard'
  const pal = dark ? BLACKBOARD_PALETTE : PAPER_PALETTE
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const [vp, setVp] = useState<{ w: number; h: number }>({ w: 1440, h: 900 })
  const baseCam = cinematic ? { cx: 528, cy: 422, spanW: 1360 } : { cx: 536, cy: 420, spanW: 1380 }
  const [cam, setCam] = useState<{ cx: number; cy: number; spanW: number }>(baseCam)
  const camRef = useRef(cam)
  camRef.current = cam

  const [pulsePhase, setPulsePhase] = useState<number>(0.42)
  const [driftPhase, setDriftPhase] = useState<number>(0)
  const [liveWire, setLiveWire] = useState<{ fromId: FlowNodeId; x0: number; y0: number; x1: number; y1: number; color: string } | null>(null)
  const pulseStartRef = useRef<number>(performance.now() - 480)
  const nodesRef = useRef(nodes)
  nodesRef.current = nodes

  const dragRef = useRef<
    | { kind: 'pan'; sx: number; sy: number; ox: number; oy: number }
    | { kind: 'node'; id: FlowNodeId; sx: number; sy: number; ox: number; oy: number; moved: boolean }
    | { kind: 'wire'; fromId: FlowNodeId; x0: number; y0: number; color: string }
    | null
  >(null)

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

  useEffect(() => {
    if (fitTrigger === 0) return
    setCam(cinematic ? { cx: 562, cy: 414, spanW: 1100 } : { cx: 568, cy: 414, spanW: 1200 })
  }, [fitTrigger, cinematic])

  useEffect(() => {
    pulseStartRef.current = performance.now()
    setPulsePhase(0)
  }, [pulseVersion])

  // 60fps loop for ShowPassingFlash light packets + silky ?cinematic=1 macro breathing drift
  useEffect(() => {
    let rafId = 0
    const t0 = performance.now()
    const tick = (now: number) => {
      const dur = 1950
      const elapsed = now - pulseStartRef.current
      if (cinematic && elapsed > dur + 220) {
        pulseStartRef.current = now
      }
      const p = Math.min(1.05, Math.max(0, (now - pulseStartRef.current) / dur))
      setPulsePhase(p)
      if (cinematic) {
        setDriftPhase((now - t0) * 0.0005)
      }
      rafId = requestAnimationFrame(tick)
    }
    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [cinematic])

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault()
      const rect = el.getBoundingClientRect()
      const sx = ev.clientX - rect.left
      const sy = ev.clientY - rect.top
      const cur = camRef.current
      const curZ = rect.width / cur.spanW
      const wx = (sx - rect.width * 0.5) / curZ + cur.cx
      const wy = (sy - rect.height * 0.5) / curZ + cur.cy
      const nextSpanW = Math.max(420, Math.min(2400, cur.spanW * Math.exp(ev.deltaY * 0.0016)))
      const nextZ = rect.width / nextSpanW
      setCam({
        cx: wx - (sx - rect.width * 0.5) / nextZ,
        cy: wy - (sy - rect.height * 0.5) / nextZ,
        spanW: nextSpanW,
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const driftCx = cinematic ? Math.sin(driftPhase) * 10 : 0
  const driftCy = cinematic ? Math.cos(driftPhase * 0.8) * 6 : 0
  const driftSpan = cinematic ? cam.spanW * (1 + Math.sin(driftPhase * 0.6) * 0.015) : cam.spanW

  const zoom = vp.w / Math.max(1, driftSpan)
  const panX = vp.w * 0.5 - (cam.cx + driftCx) * zoom
  const panY = vp.h * 0.5 - (cam.cy + driftCy) * zoom

  const dotStep = Math.max(14, 24 * zoom)
  const dotOx = ((panX % dotStep) + dotStep) % dotStep
  const dotOy = ((panY % dotStep) + dotStep) % dotStep
  const dotR = Math.max(0.8, Math.min(1.35, 1.0 * Math.sqrt(zoom)))

  const byId = (id: FlowNodeId): FlowNodeSpec => nodes.find((n) => n.id === id)!
  const listener = byId('event-listener')
  const agent = byId('conv-agent')
  const dispatch = byId('dispatch-msg')
  const errNode = byId('error-handler')
  const imgTool = byId('image-tool')
  const subTrig = byId('sub-trigger')
  const subPrompt = byId('sub-prompt')
  const subRender = byId('sub-render')
  const subDeliver = byId('sub-deliver')

  const subNodes = [subTrig, subPrompt, subRender, subDeliver]
  const subMinX = Math.min(...subNodes.map((n) => n.x)) - 46
  const subMaxX = Math.max(...subNodes.map((n) => n.x + n.w)) + 46
  const subMinY = Math.min(...subNodes.map((n) => n.y)) - 48
  const subMaxY = Math.max(...subNodes.map((n) => n.y + n.h)) + 56

  const flash = (start: number, span: number): { opacity: number; offset: number } => {
    const local = (pulsePhase - start) / span
    if (local <= 0 || local >= 1) return { opacity: 0, offset: 0 }
    return { opacity: Math.sin(local * Math.PI), offset: 1 - local }
  }

  const pListenerAgent = cubicPath(
    listener.x + listener.w,
    listener.y + listener.h * 0.5,
    agent.x,
    agent.y + agent.h * 0.44,
  )
  const pAgentSuccess = cubicPath(
    agent.x + agent.w,
    agent.y + agent.h * 0.3,
    dispatch.x,
    dispatch.y + dispatch.h * 0.5,
  )
  const pAgentError = cubicPath(
    agent.x + agent.w,
    agent.y + agent.h * 0.58,
    errNode.x,
    errNode.y + errNode.h * 0.5,
  )

  const subEdges: readonly { readonly id: string; readonly d: string; readonly color: string; readonly stage: number }[] = [
    {
      id: 'sub-e1',
      d: cubicPath(subTrig.x + subTrig.w, subTrig.y + subTrig.h * 0.5, subPrompt.x, subPrompt.y + subPrompt.h * 0.5),
      color: pal.gold,
      stage: 0.32,
    },
    {
      id: 'sub-e2',
      d: cubicPath(subPrompt.x + subPrompt.w, subPrompt.y + subPrompt.h * 0.5, subRender.x, subRender.y + subRender.h * 0.5),
      color: pal.violet,
      stage: 0.44,
    },
    {
      id: 'sub-e3',
      d: cubicPath(subRender.x + subRender.w, subRender.y + subRender.h * 0.5, subDeliver.x, subDeliver.y + subDeliver.h * 0.5),
      color: pal.emerald,
      stage: 0.56,
    },
  ]

  // Clean brass-socket to brass-socket curve from Image Synthesis Tool's 3-o'clock rim -> Sub-Flow top-rim socket (wide empty gap between satellites — ZERO text overlap!)
  const imgSocketX = imgTool.x + imgTool.w
  const imgSocketY = imgTool.y + imgTool.h * 0.54
  const subRimSocketX = subMinX + (subMaxX - subMinX) * 0.66
  const subRimSocketY = subMinY
  const pToolToSubflow = `M ${imgSocketX.toFixed(1)} ${imgSocketY.toFixed(1)} C ${(imgSocketX + 54).toFixed(1)} ${(imgSocketY + 6).toFixed(1)}, ${(subRimSocketX + 4).toFixed(1)} ${(subRimSocketY - 70).toFixed(1)}, ${subRimSocketX.toFixed(1)} ${subRimSocketY.toFixed(1)}`

  const handleStagePointerDown = (ev: React.PointerEvent<HTMLDivElement>) => {
    if ((ev.target as HTMLElement).closest('[data-node="true"]')) return
    onSelectNode(null)
    dragRef.current = {
      kind: 'pan',
      sx: ev.clientX,
      sy: ev.clientY,
      ox: camRef.current.cx,
      oy: camRef.current.cy,
    }
    ev.currentTarget.setPointerCapture(ev.pointerId)
  }

  const handleStagePointerMove = (ev: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d) return
    const rect = wrapRef.current?.getBoundingClientRect()
    if (d.kind === 'wire') {
      if (rect) {
        const wx = (ev.clientX - rect.left - panX) / zoom
        const wy = (ev.clientY - rect.top - panY) / zoom
        setLiveWire({ fromId: d.fromId, x0: d.x0, y0: d.y0, x1: wx, y1: wy, color: d.color })
      }
      return
    }
    const dx = (ev.clientX - d.sx) / zoom
    const dy = (ev.clientY - d.sy) / zoom
    if (d.kind === 'pan') {
      setCam({ cx: d.ox - dx, cy: d.oy - dy, spanW: camRef.current.spanW })
    } else if (d.kind === 'node') {
      if (Math.hypot(ev.clientX - d.sx, ev.clientY - d.sy) > 3) d.moved = true
      onNodesChange(
        nodesRef.current.map((n) => (n.id === d.id ? { ...n, x: d.ox + dx, y: d.oy + dy } : n)),
      )
    }
  }

  const handleStagePointerUp = (ev: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    dragRef.current = null
    if (d && d.kind === 'wire') {
      setLiveWire(null)
      const rect = wrapRef.current?.getBoundingClientRect()
      if (rect) {
        const wx = (ev.clientX - rect.left - panX) / zoom
        const wy = (ev.clientY - rect.top - panY) / zoom
        const hit = nodesRef.current.find(
          (n) =>
            n.id !== d.fromId &&
            wx >= n.x - 24 &&
            wx <= n.x + n.w + 14 &&
            wy >= n.y - 18 &&
            wy <= n.y + n.h + 18,
        )
        if (hit) onAddEdge(d.fromId, hit.id)
      }
      return
    }
    if (d && d.kind === 'node' && !d.moved) {
      onSelectNode(selectedNodeId === d.id ? null : d.id)
    }
  }

  const startWireDrag = (ev: React.PointerEvent, node: FlowNodeSpec, color: string) => {
    ev.stopPropagation()
    const x0 = node.x + node.w
    const y0 = node.y + node.h * 0.5
    dragRef.current = { kind: 'wire', fromId: node.id, x0, y0, color }
    setLiveWire({ fromId: node.id, x0, y0, x1: x0 + 18, y1: y0, color })
    wrapRef.current?.setPointerCapture(ev.pointerId)
  }

  const handleDragOver = (ev: React.DragEvent<HTMLDivElement>) => {
    if (ev.dataTransfer.types.includes('application/vein-node')) {
      ev.preventDefault()
      ev.dataTransfer.dropEffect = 'copy'
    }
  }

  const handleDrop = (ev: React.DragEvent<HTMLDivElement>) => {
    const raw = ev.dataTransfer.getData('application/vein-node')
    if (!raw) return
    ev.preventDefault()
    const rect = wrapRef.current?.getBoundingClientRect()
    if (!rect) return
    try {
      const tpl = JSON.parse(raw) as PaletteNodeTemplate
      const wx = Math.round(((ev.clientX - rect.left - panX) / zoom - 42) / 12) * 12
      const wy = Math.round(((ev.clientY - rect.top - panY) / zoom - 42) / 12) * 12
      onDropTemplate(tpl, wx, wy)
    } catch {
      // Ignore invalid external drag payload
    }
  }

  const startNodeDrag = (ev: React.PointerEvent, node: FlowNodeSpec) => {
    ev.stopPropagation()
    dragRef.current = {
      kind: 'node',
      id: node.id,
      sx: ev.clientX,
      sy: ev.clientY,
      ox: node.x,
      oy: node.y,
      moved: false,
    }
    wrapRef.current?.setPointerCapture(ev.pointerId)
  }

  const fIn = flash(0.0, 0.34)
  const fSat = flash(0.16, 0.42)
  const fSubCall = flash(0.24, 0.34)
  const fOut = flash(0.46, 0.44)

  return (
    <div
      ref={wrapRef}
      className="stage-wrap"
      onPointerDown={handleStagePointerDown}
      onPointerMove={handleStagePointerMove}
      onPointerUp={handleStagePointerUp}
      onPointerCancel={handleStagePointerUp}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <svg className="stage-svg" width="100%" height="100%">
        <defs>
          {/* Satin Obsidian Studio Spotlight & Directional Diagonal Key-Light */}
          <radialGradient id="af-studio-vignette" cx="38%" cy="32%" r="76%">
            <stop offset="0%" stopColor={dark ? '#182138' : '#FFFFFF'} stopOpacity={dark ? 0.96 : 0.7} />
            <stop offset="52%" stopColor={dark ? '#0B0F1A' : '#FAF8F3'} stopOpacity={1} />
            <stop offset="100%" stopColor={dark ? '#04060C' : '#EAE4D7'} stopOpacity={1} />
          </radialGradient>

          <linearGradient id="af-keylight-sweep" x1="8%" y1="0%" x2="88%" y2="100%">
            <stop offset="0%" stopColor={dark ? '#B8D4FF' : '#FFFFFF'} stopOpacity={dark ? 0.085 : 0.35} />
            <stop offset="46%" stopColor={dark ? '#58C4DD' : '#FAF8F3'} stopOpacity={dark ? 0.025 : 0.0} />
            <stop offset="100%" stopColor="#000000" stopOpacity={dark ? 0.28 : 0.05} />
          </linearGradient>

          {/* Crisp Diagonal Optical-Glass Specular Sheen across Node Wells */}
          <linearGradient id="af-glass-sheen" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity={dark ? 0.16 : 0.52} />
            <stop offset="34%" stopColor="#FFFFFF" stopOpacity={dark ? 0.045 : 0.14} />
            <stop offset="48%" stopColor="#FFFFFF" stopOpacity={0} />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity={0} />
          </linearGradient>

          {/* Brighter Micro-Dots Mask under Key-Light Sweep */}
          <radialGradient id="af-dot-light-mask-grad" cx="42%" cy="38%" r="54%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity={1} />
            <stop offset="65%" stopColor="#FFFFFF" stopOpacity={0.42} />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity={0.14} />
          </radialGradient>
          <mask id="af-dot-keylight-mask">
            <rect width="100%" height="100%" fill="url(#af-dot-light-mask-grad)" />
          </mask>

          {/* Ambient Violet/Cyan Studio Floor Glow behind Hero Agent */}
          <radialGradient id="af-center-caustic" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={pal.violet} stopOpacity={dark ? 0.14 : 0.06} />
            <stop offset="52%" stopColor={pal.blue} stopOpacity={dark ? 0.06 : 0.03} />
            <stop offset="100%" stopColor={pal.bg} stopOpacity={0} />
          </radialGradient>

          {/* Tactile Smoked-Glass Node Interior Sheen */}
          <linearGradient id="af-glass-body" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={dark ? '#232B42' : '#FFFFFF'} stopOpacity={dark ? 0.94 : 0.98} />
            <stop offset="48%" stopColor={dark ? '#141929' : '#F8F6F0'} stopOpacity={dark ? 0.96 : 0.96} />
            <stop offset="100%" stopColor={dark ? '#0C101C' : '#EEEAE0'} stopOpacity={0.98} />
          </linearGradient>

          {/* Smoked-Glass Recessed Well */}
          <linearGradient id="af-glass-well" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={dark ? '#090C15' : '#EFECE4'} stopOpacity={0.9} />
            <stop offset="100%" stopColor={dark ? '#151B2C' : '#FFFFFF'} stopOpacity={0.85} />
          </linearGradient>

          {/* Circular Smoked-Glass Jewel Lens */}
          <radialGradient id="af-circle-glass" cx="35%" cy="28%" r="72%">
            <stop offset="0%" stopColor={dark ? '#2A3350' : '#FFFFFF'} />
            <stop offset="55%" stopColor={dark ? '#141A2C' : '#F4F1E9'} />
            <stop offset="100%" stopColor={dark ? '#0B0F1A' : '#E7E2D6'} />
          </radialGradient>

          {/* Bevel Edge Specular Gradient */}
          <linearGradient id="af-bevel-rim" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity={dark ? 0.42 : 0.85} />
            <stop offset="42%" stopColor="#94A3B8" stopOpacity={dark ? 0.16 : 0.28} />
            <stop offset="100%" stopColor="#0F172A" stopOpacity={dark ? 0.5 : 0.2} />
          </linearGradient>

          {/* Frosted Sub-Flow Glass Container */}
          <linearGradient id="af-subflow-glass" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={dark ? '#1B2238' : '#F7F4EC'} stopOpacity={dark ? 0.62 : 0.78} />
            <stop offset="100%" stopColor={dark ? '#0E1322' : '#ECE7DC'} stopOpacity={dark ? 0.76 : 0.84} />
          </linearGradient>

          {/* Machined Metallic Pin & Screw Gradients */}
          <linearGradient id="af-metal-ring" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#E2E8F0" />
            <stop offset="50%" stopColor="#64748B" />
            <stop offset="100%" stopColor="#CBD5E1" />
          </linearGradient>
          <radialGradient id="af-screw-metal" cx="35%" cy="35%" r="65%">
            <stop offset="0%" stopColor="#F1F5F9" />
            <stop offset="65%" stopColor="#64748B" />
            <stop offset="100%" stopColor="#1E293B" />
          </radialGradient>

          <pattern id="af-dots" width={dotStep} height={dotStep} patternUnits="userSpaceOnUse" x={dotOx} y={dotOy}>
            <circle cx={dotStep * 0.5} cy={dotStep * 0.5} r={dotR} fill={dark ? 'rgba(203, 219, 245, 0.36)' : pal.dot} />
          </pattern>

          <filter id="af-glow" filterUnits="userSpaceOnUse" x="-400" y="-400" width="2400" height="1600">
            <feGaussianBlur stdDeviation="3.4" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          <filter id="af-soft-bloom" filterUnits="userSpaceOnUse" x="-400" y="-400" width="2400" height="1600">
            <feGaussianBlur stdDeviation="6.5" />
          </filter>

          <filter id="af-node-shadow" filterUnits="userSpaceOnUse" x="-400" y="-400" width="2400" height="1600">
            <feDropShadow dx="4" dy="14" stdDeviation="11" floodColor="#000000" floodOpacity={dark ? 0.74 : 0.16} />
          </filter>

          <marker id="af-arr-blue" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.2" markerHeight="5.2" orient="auto">
            <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill={pal.blue} />
          </marker>
          <marker id="af-arr-emerald" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.2" markerHeight="5.2" orient="auto">
            <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill={pal.emerald} />
          </marker>
          <marker id="af-arr-crimson" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.2" markerHeight="5.2" orient="auto">
            <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill={pal.crimson} />
          </marker>
          <marker id="af-arr-gold" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.2" markerHeight="5.2" orient="auto">
            <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill={pal.gold} />
          </marker>
          <marker id="af-arr-violet" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.2" markerHeight="5.2" orient="auto">
            <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill={pal.violet} />
          </marker>
          <marker id="af-arr-muted" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4.8" markerHeight="4.8" orient="auto">
            <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill={pal.muted} />
          </marker>
        </defs>

        {/* Satin Matte Obsidian Studio Surface + Diagonal Key-Light + Key-Lit Precision Micro-Dots */}
        <rect width="100%" height="100%" fill="url(#af-studio-vignette)" />
        <rect width="100%" height="100%" fill="url(#af-keylight-sweep)" />
        <rect width="100%" height="100%" fill="url(#af-dots)" mask="url(#af-dot-keylight-mask)" />

        <g transform={`translate(${panX.toFixed(2)}, ${panY.toFixed(2)}) scale(${zoom.toFixed(4)})`}>
          {/* Soft Ambient Studio Floor Caustic Pool under Centerpiece Agent */}
          <ellipse
            cx={agent.x + agent.w * 0.5}
            cy={agent.y + 135}
            rx={380}
            ry={210}
            fill="url(#af-center-caustic)"
            pointerEvents="none"
          />

          {/* LAYER 1: Frosted Smoked-Glass Sub-Flow Container Frame */}
          <g filter="url(#af-node-shadow)">
            <rect
              x={subMinX}
              y={subMinY}
              width={subMaxX - subMinX}
              height={subMaxY - subMinY}
              rx={20}
              fill="url(#af-subflow-glass)"
              stroke="url(#af-bevel-rim)"
              strokeWidth={1.6}
            />
            <rect
              x={subMinX + 1.5}
              y={subMinY + 1.5}
              width={subMaxX - subMinX - 3}
              height={subMaxY - subMinY - 3}
              rx={18.5}
              fill="none"
              stroke={pal.violet}
              strokeOpacity={dark ? 0.28 : 0.22}
              strokeWidth={1}
              strokeDasharray="6 5"
            />
            {/* Top specular rim highlight on Sub-Flow glass slab */}
            <line
              x1={subMinX + 24}
              y1={subMinY + 1}
              x2={subMaxX - 24}
              y2={subMinY + 1}
              stroke="#FFFFFF"
              strokeOpacity={dark ? 0.22 : 0.7}
              strokeWidth={1}
            />
            <text
              x={subMinX + 20}
              y={subMinY + 25}
              fill={pal.ink}
              fontFamily="var(--font-serif)"
              fontWeight={600}
              fontSize={14}
              opacity={0.94}
            >
              Sub-Flow: Synthesize &amp; Send Image
            </text>
            <text
              x={subMaxX - 20}
              y={subMinY + 25}
              textAnchor="end"
              fill={pal.muted}
              fontFamily="var(--font-mono)"
              fontSize={10}
            >
              {config.imageResolution} · invoked by Image Synthesis Tool
            </text>
            {/* Glowing Machined Brass/Amber Input Socket on Top Rim of Sub-Flow Glass Frame */}
            <g transform={`translate(${subRimSocketX}, ${subRimSocketY})`}>
              {dark && <circle r={13} fill={pal.gold} opacity={0.22} filter="url(#af-soft-bloom)" />}
              <circle r={7.2} fill={dark ? '#141218' : '#F3EBDC'} stroke="url(#af-metal-ring)" strokeWidth={1.6} />
              <circle r={3.6} fill={pal.gold} />
              <circle cx={-1.1} cy={-1.1} r={1.1} fill="#FFFFFF" opacity={0.82} />
            </g>
          </g>

          {/* LAYER 2: Multi-Pass Luminous Braided & Silk-Dashed Cables */}
          <g>
            {/* Event Listener -> Conversational Agent (Cyan Braided Signal Cable) */}
            <LuminousBraidedCable
              d={pListenerAgent}
              color={pal.blue}
              active
              dark={dark}
              markerEnd="url(#af-arr-blue)"
              flashOpacity={fIn.opacity}
              flashOffset={fIn.offset}
              flashColor={pal.gold}
            />

            {/* Conversational Agent -> Dispatch Message (Emerald Braided RGB/Success Cable) */}
            <LuminousBraidedCable
              d={pAgentSuccess}
              color={pal.emerald}
              active={!config.simulateError}
              dark={dark}
              markerEnd={!config.simulateError ? 'url(#af-arr-emerald)' : 'url(#af-arr-muted)'}
              flashOpacity={fOut.opacity}
              flashOffset={fOut.offset}
              flashColor={pal.emerald}
            />

            {/* Conversational Agent -> Error Handler (Crimson Fault Cable) */}
            <LuminousBraidedCable
              d={pAgentError}
              color={pal.crimson}
              active={config.simulateError}
              dark={dark}
              markerEnd={config.simulateError ? 'url(#af-arr-crimson)' : 'url(#af-arr-muted)'}
              flashOpacity={fOut.opacity}
              flashOffset={fOut.offset}
              flashColor={pal.crimson}
            />

            {/* Electric-Violet Pulsing Dashed Fiber Cables -> 4 Circular Satellites */}
            {AGENT_DIAMOND_SOCKETS.map((sock) => {
              const target = byId(sock.targetId)
              const sx = agent.x + agent.w * sock.fracX
              const sy = agent.y + agent.h
              const tx = target.x + target.w * 0.5
              const ty = target.y
              return (
                <LuminousBraidedCable
                  key={sock.targetId}
                  d={verticalCubicPath(sx, sy, tx, ty)}
                  color={pal.violet}
                  active
                  dashed
                  dark={dark}
                  flashOpacity={fSat.opacity}
                  flashOffset={fSat.offset}
                  flashColor={pal.violet}
                />
              )
            })}

            {/* Tool Invocation Fiber -> Sub-Flow Container */}
            <LuminousBraidedCable
              d={pToolToSubflow}
              color={pal.gold}
              active
              dashed
              dark={dark}
              flashOpacity={fSubCall.opacity}
              flashOffset={fSubCall.offset}
              flashColor={pal.gold}
            />

            {/* Sub-Flow Internal Braided Cables */}
            {subEdges.map((se) => {
              const fl = flash(se.stage, 0.3)
              const marker =
                se.color === pal.gold
                  ? 'url(#af-arr-gold)'
                  : se.color === pal.violet
                    ? 'url(#af-arr-violet)'
                    : 'url(#af-arr-emerald)'
              return (
                <LuminousBraidedCable
                  key={se.id}
                  d={se.d}
                  color={se.color}
                  active
                  dark={dark}
                  markerEnd={marker}
                  flashOpacity={fl.opacity}
                  flashOffset={fl.offset}
                  flashColor={pal.gold}
                />
              )
            })}
          </g>

          {/* LAYER 3: Tactile Smoked-Glass Beveled Nodes */}
          {nodes.map((node) => {
            const acc = paletteAccent(pal, node.accent)
            const isSelected = selectedNodeId === node.id
            const isBranchInactive =
              (node.id === 'dispatch-msg' && config.simulateError) ||
              (node.id === 'error-handler' && !config.simulateError)

            if (node.shape === 'circle') {
              const r = node.w * 0.5
              return (
                <g
                  key={node.id}
                  data-node="true"
                  data-testid={`node-${node.id}`}
                  transform={`translate(${node.x}, ${node.y})`}
                  style={{ cursor: 'pointer' }}
                  filter="url(#af-node-shadow)"
                  onPointerDown={(e) => startNodeDrag(e, node)}
                >
                  {/* Soft floor accent aura */}
                  {dark && <circle cx={r} cy={r + 3} r={r + 5} fill={acc} opacity={0.1} filter="url(#af-soft-bloom)" />}
                  {/* Outer beveled acrylic lens */}
                  <circle
                    cx={r}
                    cy={r}
                    r={r}
                    fill="url(#af-circle-glass)"
                    stroke={isSelected ? pal.gold : 'url(#af-bevel-rim)'}
                    strokeWidth={isSelected ? 2.4 : 2.1}
                  />
                  {/* Luminous hairline accent ring + diagonal glass sheen */}
                  <circle cx={r} cy={r} r={r - 3.5} fill="url(#af-glass-sheen)" stroke={acc} strokeWidth={1.25} opacity={0.84} />
                  {/* Curved top specular glass reflection arc */}
                  <path
                    d={`M ${r - r * 0.62} ${r - r * 0.52} A ${r * 0.8} ${r * 0.8} 0 0 1 ${r + r * 0.62} ${r - r * 0.52}`}
                    fill="none"
                    stroke="#FFFFFF"
                    strokeWidth={1.35}
                    strokeLinecap="round"
                    opacity={dark ? 0.44 : 0.88}
                  />
                  {/* Top faceted violet diamond connector */}
                  <FacetedDiamondSocket cx={r} cy={0} color={pal.violet} dark={dark} />
                  {/* Right-rim machined brass sub-flow invocation socket on Image Synthesis Tool */}
                  {node.id === 'image-tool' && (
                    <MetallicPinSocket cx={node.w} cy={node.h * 0.54} color={pal.gold} dark={dark} />
                  )}
                  {/* Crisp glowing icon */}
                  <g transform={`translate(${r}, ${r})`}>
                    <NodeGlyph id={node.id} color={acc} size={24} />
                  </g>
                  <text
                    x={r}
                    y={node.h + 19}
                    textAnchor="middle"
                    fill={pal.ink}
                    fontFamily="var(--font-sans)"
                    fontWeight={500}
                    fontSize={11.5}
                  >
                    {node.title}
                  </text>
                  <text
                    x={r}
                    y={node.h + 34}
                    textAnchor="middle"
                    fill={pal.muted}
                    fontFamily="var(--font-mono)"
                    fontSize={9.2}
                  >
                    {node.id === 'lang-model'
                      ? config.modelTier
                      : node.id === 'window-memory'
                        ? `k = ${config.memoryWindow} turns`
                        : node.caption}
                  </text>
                </g>
              )
            }

            if (node.shape === 'wide') {
              return (
                <g
                  key={node.id}
                  data-node="true"
                  data-testid={`node-${node.id}`}
                  transform={`translate(${node.x}, ${node.y})`}
                  style={{ cursor: 'pointer' }}
                  filter="url(#af-node-shadow)"
                  onPointerDown={(e) => startNodeDrag(e, node)}
                >
                  {/* Subtle violet floor halo */}
                  {dark && (
                    <rect
                      x={4}
                      y={6}
                      width={node.w - 8}
                      height={node.h - 4}
                      rx={18}
                      fill={pal.violet}
                      opacity={0.12}
                      filter="url(#af-soft-bloom)"
                    />
                  )}
                  {/* Outer beveled smoked-acrylic slab */}
                  <rect
                    width={node.w}
                    height={node.h}
                    rx={17}
                    fill="url(#af-glass-body)"
                    stroke={isSelected ? pal.gold : 'url(#af-bevel-rim)'}
                    strokeWidth={isSelected ? 2.4 : 2}
                  />
                  {/* Inner luminous violet hairline bevel + diagonal optical glass sheen */}
                  <rect
                    x={3.5}
                    y={3.5}
                    width={node.w - 7}
                    height={node.h - 7}
                    rx={14}
                    fill="url(#af-glass-sheen)"
                    stroke={pal.violet}
                    strokeWidth={1.15}
                    opacity={dark ? 0.62 : 0.44}
                  />
                  {/* Subtle recessed hardware rail divider above the 4 diamond sockets */}
                  <line
                    x1={16}
                    y1={node.h - 24}
                    x2={node.w - 16}
                    y2={node.h - 24}
                    stroke={pal.border}
                    strokeOpacity={0.35}
                    strokeWidth={0.8}
                  />
                  {/* Razor-sharp top specular glass rim highlight */}
                  <line
                    x1={22}
                    y1={1.2}
                    x2={node.w - 22}
                    y2={1.2}
                    stroke="#FFFFFF"
                    strokeOpacity={dark ? 0.46 : 0.92}
                    strokeWidth={1.3}
                    strokeLinecap="round"
                  />
                  <CornerMicroPins w={node.w} h={node.h} inset={9.5} dark={dark} />

                  {/* Recessed Smoked-Glass Icon Well */}
                  <rect
                    x={18}
                    y={16}
                    width={52}
                    height={52}
                    rx={13}
                    fill="url(#af-glass-well)"
                    stroke={pal.violet}
                    strokeWidth={1.25}
                    strokeOpacity={0.76}
                  />
                  <rect x={18} y={16} width={52} height={52} rx={13} fill="url(#af-glass-sheen)" pointerEvents="none" />
                  <g transform="translate(44, 42)">
                    <NodeGlyph id={node.id} color={pal.violet} size={26} />
                  </g>

                  <text x={84} y={36} fill={pal.ink} fontFamily="var(--font-serif)" fontWeight={600} fontSize={17}>
                    {node.title}
                  </text>
                  <text x={84} y={54} fill={pal.muted} fontFamily="var(--font-mono)" fontSize={10}>
                    {config.modelTier} · T={config.temperature.toFixed(2)}
                  </text>
                  <text x={84} y={69} fill={config.simulateError ? pal.crimson : pal.emerald} fontFamily="var(--font-mono)" fontSize={9.6}>
                    {config.simulateError ? '● fault injected → error branch' : `● ${nodeLatencyMs(node.id, config)} ms · tools armed`}
                  </text>

                  {/* Machined Metallic Pin Sockets */}
                  <MetallicPinSocket cx={0} cy={node.h * 0.44} color={pal.blue} dark={dark} />
                  <MetallicPinSocket cx={node.w} cy={node.h * 0.3} color={pal.emerald} dark={dark} />
                  <MetallicPinSocket cx={node.w} cy={node.h * 0.58} color={pal.crimson} dark={dark} />

                  {/* 4 Bottom Faceted Violet Diamond Sockets — Labels Etched Cleanly ABOVE Gems so Cables Emerge 100% Uninterrupted! */}
                  {AGENT_DIAMOND_SOCKETS.map((sock) => {
                    const sx = node.w * sock.fracX
                    return (
                      <g key={sock.label} transform={`translate(${sx}, ${node.h})`}>
                        <text
                          y={-11.5}
                          textAnchor="middle"
                          fill={pal.muted}
                          fontFamily="var(--font-mono)"
                          fontSize={8.4}
                          letterSpacing="0.01em"
                        >
                          {sock.label}
                        </text>
                        <FacetedDiamondSocket cx={0} cy={0} color={pal.violet} dark={dark} />
                      </g>
                    )
                  })}
                </g>
              )
            }

            // Rounded-square tactile smoked-glass icon tile with title & sub-caption underneath
            return (
              <g
                key={node.id}
                data-node="true"
                data-testid={`node-${node.id}`}
                transform={`translate(${node.x}, ${node.y})`}
                style={{ cursor: 'pointer' }}
                opacity={isBranchInactive ? 0.78 : 1}
                filter="url(#af-node-shadow)"
                onPointerDown={(e) => startNodeDrag(e, node)}
              >
                {/* Floor ambient glow under tile (crisp subtle glow even on standby dark-glass Error Handler!) */}
                {dark && (
                  <rect
                    x={3}
                    y={5}
                    width={node.w - 6}
                    height={node.h - 4}
                    rx={17}
                    fill={acc}
                    opacity={isBranchInactive ? 0.08 : 0.16}
                    filter="url(#af-soft-bloom)"
                  />
                )}
                {/* Completion halo on active leaf */}
                {!isBranchInactive && (node.id === 'dispatch-msg' || node.id === 'error-handler') && fOut.opacity > 0.05 && (
                  <rect
                    x={-6}
                    y={-6}
                    width={node.w + 12}
                    height={node.h + 12}
                    rx={21}
                    fill="none"
                    stroke={acc}
                    strokeWidth={2.2}
                    opacity={fOut.opacity * 0.85}
                    filter="url(#af-glow)"
                  />
                )}
                {/* Outer beveled smoked-acrylic body */}
                <rect
                  width={node.w}
                  height={node.h}
                  rx={17}
                  fill="url(#af-glass-body)"
                  stroke={isSelected ? pal.gold : 'url(#af-bevel-rim)'}
                  strokeWidth={isSelected ? 2.4 : 2}
                />
                {/* Recessed inner optical well with crisp accent hairline + diagonal specular glass sheen */}
                <rect
                  x={7}
                  y={7}
                  width={node.w - 14}
                  height={node.h - 14}
                  rx={11.5}
                  fill="url(#af-glass-well)"
                  stroke={acc}
                  strokeWidth={1.25}
                  strokeOpacity={isBranchInactive ? 0.54 : dark ? 0.78 : 0.65}
                />
                <rect x={7} y={7} width={node.w - 14} height={node.h - 14} rx={11.5} fill="url(#af-glass-sheen)" pointerEvents="none" />
                {/* Top specular glass bezel highlight */}
                <line
                  x1={18}
                  y1={1.2}
                  x2={node.w - 18}
                  y2={1.2}
                  stroke="#FFFFFF"
                  strokeOpacity={dark ? 0.44 : 0.92}
                  strokeWidth={1.25}
                  strokeLinecap="round"
                />
                <CornerMicroPins w={node.w} h={node.h} inset={5.2} dark={dark} />

                {/* Metallic Pin Sockets (click-drag right output socket to wire!) */}
                {!node.trigger && <MetallicPinSocket cx={0} cy={node.h * 0.5} color={acc} dark={dark} />}
                {node.id !== 'sub-deliver' && (
                  <g
                    data-port="out"
                    style={{ cursor: 'crosshair' }}
                    onPointerDown={(ev) => startWireDrag(ev, node, acc)}
                  >
                    <circle cx={node.w} cy={node.h * 0.5} r={13} fill="transparent" />
                    <MetallicPinSocket cx={node.w} cy={node.h * 0.5} color={acc} dark={dark} />
                  </g>
                )}
                {/* Glowing crimson lightning trigger bolt */}
                {node.trigger && <LightningTriggerBadge x={-3} y={node.h * 0.5} pal={pal} dark={dark} />}

                {/* Crisp Luminous Center Glyph */}
                <g transform={`translate(${node.w * 0.5}, ${node.h * 0.5})`}>
                  <NodeGlyph id={node.glyph ?? node.id} color={acc} size={node.subflow ? 24 : 28} />
                </g>

                {/* Crisp Title + Muted Sub-Caption Underneath */}
                <text
                  x={node.w * 0.5}
                  y={node.h + 19}
                  textAnchor="middle"
                  fill={pal.ink}
                  fontFamily="var(--font-sans)"
                  fontWeight={500}
                  fontSize={12}
                >
                  {node.title}
                </text>
                <text
                  x={node.w * 0.5}
                  y={node.h + 34}
                  textAnchor="middle"
                  fill={
                    node.id === 'dispatch-msg' && !config.simulateError
                      ? pal.emerald
                      : node.id === 'error-handler' && config.simulateError
                        ? pal.crimson
                        : pal.muted
                  }
                  fontFamily="var(--font-mono)"
                  fontSize={9.4}
                  data-testid={
                    node.id === 'dispatch-msg'
                      ? 'status-dispatch'
                      : node.id === 'error-handler'
                        ? 'status-error-handler'
                        : undefined
                  }
                >
                  {node.id === 'dispatch-msg'
                    ? !config.simulateError
                      ? '● delivered · 200 ok'
                      : '○ standby'
                    : node.id === 'error-handler'
                      ? config.simulateError
                        ? `● caught · retry ×${config.retryLimit}`
                        : '○ standby'
                      : node.caption}
                </text>
              </g>
            )
          })}

          {/* LAYER 3B: Dynamically Wired Custom Edges + Live Wire Preview + Studio Demo Cursor */}
          <g>
            {customEdges.map((edge) => {
              const src = nodes.find((n) => n.id === edge.from)
              const dst = nodes.find((n) => n.id === edge.to)
              if (!src || !dst) return null
              const col = paletteAccent(pal, edge.accent ?? src.accent)
              const d = cubicPath(src.x + src.w, src.y + src.h * 0.5, dst.x, dst.y + dst.h * 0.5)
              const active = !(src.id === 'dispatch-msg' && config.simulateError)
              return (
                <LuminousBraidedCable
                  key={edge.id}
                  d={d}
                  color={col}
                  active={active}
                  dark={dark}
                  markerEnd="url(#af-arrow-emerald)"
                  flashOpacity={active ? fOut.opacity : 0}
                  flashOffset={fOut.offset}
                  flashColor={col}
                />
              )
            })}
            {liveWire && (
              <path
                d={cubicPath(liveWire.x0, liveWire.y0, liveWire.x1, liveWire.y1)}
                fill="none"
                stroke={liveWire.color}
                strokeWidth={3.2}
                strokeDasharray="6 5"
                strokeLinecap="round"
                filter="url(#af-glow)"
              />
            )}
            {demoPointer?.wireFrom && (
              <path
                d={cubicPath(demoPointer.wireFrom.x, demoPointer.wireFrom.y, demoPointer.x, demoPointer.y)}
                fill="none"
                stroke={paletteAccent(pal, demoPointer.wireFrom.accent)}
                strokeWidth={3.6}
                strokeDasharray="7 5"
                strokeLinecap="round"
                filter="url(#af-glow)"
              />
            )}
            {demoPointer?.ghost && (
              <g transform={`translate(${demoPointer.x - 42}, ${demoPointer.y - 42})`} opacity={0.86}>
                <rect
                  width={84}
                  height={84}
                  rx={17}
                  fill="url(#af-glass-body)"
                  stroke={paletteAccent(pal, demoPointer.ghost.accent)}
                  strokeWidth={2.2}
                  strokeDasharray="5 4"
                  filter="url(#af-glow)"
                />
                <g transform="translate(42, 42)">
                  <NodeGlyph id={demoPointer.ghost.glyph} color={paletteAccent(pal, demoPointer.ghost.accent)} size={28} />
                </g>
                <text x={42} y={102} textAnchor="middle" fill={pal.ink} fontFamily="var(--font-sans)" fontWeight={600} fontSize={12}>
                  {demoPointer.ghost.title}
                </text>
              </g>
            )}
            {demoPointer && (
              <g transform={`translate(${demoPointer.x}, ${demoPointer.y})`} pointerEvents="none">
                {demoPointer.pressed && (
                  <circle r={16} fill={pal.emerald} fillOpacity={0.22} stroke={pal.emerald} strokeWidth={1.6} />
                )}
                <path
                  d="M 0 0 L 0 22 L 5.6 16.4 L 10.6 24.4 L 13.8 22.6 L 9.0 14.8 L 16.4 14.8 Z"
                  fill="#FFFFFF"
                  stroke="#090D16"
                  strokeWidth={1.5}
                  strokeLinejoin="round"
                />
              </g>
            )}
          </g>

          {/* LAYER 4: Matte Knockout Edge Pills on Top */}
          <g pointerEvents="none">
            {[
              {
                x: (listener.x + listener.w + agent.x) * 0.5,
                y: (listener.y + listener.h * 0.5 + agent.y + agent.h * 0.44) * 0.5,
                label: 'event.payload',
                color: pal.blue,
              },
              {
                x: (agent.x + agent.w + dispatch.x) * 0.5,
                y: (agent.y + agent.h * 0.3 + dispatch.y + dispatch.h * 0.5) * 0.5 - 6,
                label: 'Success',
                color: !config.simulateError ? pal.emerald : pal.muted,
              },
              {
                x: (agent.x + agent.w + errNode.x) * 0.5,
                y: (agent.y + agent.h * 0.58 + errNode.y + errNode.h * 0.5) * 0.5 + 8,
                label: 'Error',
                color: config.simulateError ? pal.crimson : pal.muted,
              },
            ].map((pill) => {
              const pw = Math.max(54, pill.label.length * 6.5 + 16)
              return (
                <g key={pill.label} transform={`translate(${pill.x}, ${pill.y})`}>
                  <rect
                    x={-pw * 0.5}
                    y={-10}
                    width={pw}
                    height={20}
                    rx={6.5}
                    fill={pal.bg}
                    fillOpacity={0.94}
                    stroke={pill.color}
                    strokeOpacity={0.28}
                    strokeWidth={0.9}
                  />
                  <text
                    y={3.6}
                    textAnchor="middle"
                    fill={pill.color}
                    fontFamily="var(--font-mono)"
                    fontSize={9.6}
                    fontWeight={500}
                  >
                    {pill.label}
                  </text>
                </g>
              )
            })}
          </g>
        </g>
      </svg>
    </div>
  )
}
