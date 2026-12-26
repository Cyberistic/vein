import { useEffect, useRef, useState } from 'react'
import { COMPOUND_GROUP_ID, frameToRgbaBytes, matteToRgbaBytes } from '../engine/gradeGraph'
import type { FrameBuffer, GradeEdge, GradeNode } from '../engine/types'

interface NodeGraphCanvasProps {
  readonly nodes: readonly GradeNode[]
  readonly edges: readonly GradeEdge[]
  readonly thumbFrames: Map<string, FrameBuffer>
  readonly selectedNodeId: string
  readonly onSelectNode: (nodeId: string) => void
  readonly compoundCollapsed: boolean
  readonly onToggleCompound: () => void
  readonly cinematic: boolean
}

const NODE_W = 158
const NODE_H = 112

function badgeMeta(node: GradeNode): { readonly text: string; readonly cls: string } {
  switch (node.kind) {
    case 'source':
      return { text: 'HDR', cls: '' }
    case 'outside':
      return { text: '1−KEY', cls: 'key' }
    case 'key_mixer':
      return { text: node.params.keyOp.slice(0, 3).toUpperCase(), cls: 'key' }
    case 'parallel_mixer':
      return { text: 'PAR', cls: 'mix' }
    case 'layer_mixer':
      return { text: 'LAY', cls: 'mix' }
    case 'rgb_splitter':
      return { text: 'SPLIT', cls: 'rgb' }
    case 'rgb_combiner':
      return { text: 'COMB', cls: 'rgb' }
    case 'channel_grade':
      return { text: (node.channel ?? 'r').toUpperCase(), cls: 'rgb' }
    case 'output':
      return { text: 'OUT', cls: '' }
    default:
      return node.hasKeyOut ? { text: 'QUAL', cls: 'key' } : { text: 'SER', cls: '' }
  }
}

function nodeMicroTelemetry(node: GradeNode): {
  readonly label: string
  readonly wheelX: number
  readonly wheelY: number
  readonly dotColor: string
} {
  const p = node.params
  if (node.kind === 'source') {
    return { label: 'RAW 16:9', wheelX: 0, wheelY: 0, dotColor: '#94a3b8' }
  }
  if (node.kind === 'output') {
    return { label: 'REC.709', wheelX: 1.5, wheelY: -1.2, dotColor: '#f0b254' }
  }
  if (node.kind === 'rgb_splitter') {
    return { label: '3× CH', wheelX: 0, wheelY: 0, dotColor: '#34d399' }
  }
  if (node.kind === 'rgb_combiner') {
    return { label: 'SUM RGB', wheelX: 0, wheelY: 0, dotColor: '#34d399' }
  }
  if (node.kind === 'key_mixer') {
    return {
      label: `${p.keyOp.toUpperCase()} ${Math.round(p.mixWeight * 100)}%`,
      wheelX: 0,
      wheelY: -2.5,
      dotColor: '#c4b5fd',
    }
  }
  if (node.kind === 'parallel_mixer' || node.kind === 'layer_mixer') {
    return {
      label: `MIX ${Math.round(p.mixWeight * 100)}%`,
      wheelX: 0,
      wheelY: 0,
      dotColor: '#58c4dd',
    }
  }
  if (node.kind === 'channel_grade') {
    const ch = node.channel ?? 'r'
    const col = ch === 'r' ? '#f87171' : ch === 'g' ? '#34d399' : '#60a5fa'
    const dx = ch === 'r' ? 2.6 : ch === 'b' ? -2.4 : 0
    const dy = ch === 'g' ? -2.4 : 1.4
    return { label: `${ch.toUpperCase()} ${p.gain.toFixed(2)}×`, wheelX: dx, wheelY: dy, dotColor: col }
  }
  if (node.id === 'qualifier') {
    const rad = (p.hueKeyCenter * Math.PI) / 180
    return {
      label: `H ${Math.round(p.hueKeyCenter)}° ±${Math.round(p.hueKeyWidth)}°`,
      wheelX: Math.cos(rad) * 2.8,
      wheelY: -Math.sin(rad) * 2.8,
      dotColor: '#f0b254',
    }
  }
  const wx = Math.max(-3, Math.min(3, p.temp * 4.5))
  const wy = Math.max(-3, Math.min(3, -p.exposure * 2.4))
  const col = p.temp >= 0.05 ? '#f0b254' : p.temp <= -0.05 ? '#58c4dd' : '#34d399'
  const evText = p.exposure !== 0 ? `${p.exposure >= 0 ? '+' : ''}${p.exposure.toFixed(2)} EV` : `${p.gain.toFixed(2)}×`
  return { label: `${evText} · C${p.contrast.toFixed(2)}`, wheelX: wx, wheelY: wy, dotColor: col }
}

interface NodeThumbProps {
  readonly frame: FrameBuffer | undefined
  readonly showsMattePip: boolean
}

function NodeThumbCanvas({ frame, showsMattePip }: NodeThumbProps) {
  const rgbRef = useRef<HTMLCanvasElement | null>(null)
  const matteRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    if (!frame) return
    const rgbCanvas = rgbRef.current
    if (rgbCanvas) {
      const ctx = rgbCanvas.getContext('2d')
      if (ctx) {
        const bytes = frameToRgbaBytes(frame)
        ctx.putImageData(new ImageData(bytes, frame.width, frame.height), 0, 0)
      }
    }
    if (showsMattePip && matteRef.current) {
      const mCtx = matteRef.current.getContext('2d')
      if (mCtx) {
        const mBytes = matteToRgbaBytes(frame)
        mCtx.putImageData(new ImageData(mBytes, frame.width, frame.height), 0, 0)
      }
    }
  }, [frame, showsMattePip])

  return (
    <div className="node-thumb-wrap">
      <canvas ref={rgbRef} width={120} height={68} className="node-thumb-canvas" />
      <div className="node-thumb-sheen" />
      {showsMattePip && (
        <canvas ref={matteRef} width={120} height={68} className="node-matte-pip" />
      )}
    </div>
  )
}

export function NodeGraphCanvas({
  nodes,
  edges,
  thumbFrames,
  selectedNodeId,
  onSelectNode,
  compoundCollapsed,
  onToggleCompound,
  cinematic,
}: NodeGraphCanvasProps) {
  const stageRef = useRef<HTMLDivElement | null>(null)
  const [camera, setCamera] = useState({ x: 22, y: 26, scale: 0.72 })
  const [pulsePhase, setPulsePhase] = useState(0)
  const dragRef = useRef<{ startX: number; startY: number; camX: number; camY: number } | null>(null)

  // Fit graph cleanly into stage on mount, resize, or cinematic toggle
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const fitGraph = () => {
      const rect = stage.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      const graphW = 1978
      const graphH = 440
      const padX = cinematic ? 36 : 34
      const padY = cinematic ? 28 : 26
      const scale = Math.min((rect.width - padX) / graphW, (rect.height - padY) / graphH, 0.94)
      const x = (rect.width - graphW * scale) * 0.5
      const y = (rect.height - graphH * scale) * 0.5 + (cinematic ? 8 : 14)
      setCamera({ x, y, scale })
    }
    fitGraph()
    window.addEventListener('resize', fitGraph)
    return () => window.removeEventListener('resize', fitGraph)
  }, [cinematic])

  // Continuous 60fps ShowPassingFlash light pulse animation
  useEffect(() => {
    let raf = 0
    const start = performance.now()
    const tick = (now: number) => {
      const t = (now - start) * 0.001
      setPulsePhase((t * 0.42) % 1)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  const nodeMap = new Map<string, GradeNode>()
  for (const n of nodes) nodeMap.set(n.id, n)

  const effectivePos = (node: GradeNode): { readonly x: number; readonly y: number } => {
    if (compoundCollapsed && node.compoundGroup === COMPOUND_GROUP_ID) {
      return { x: 1184, y: 160 }
    }
    return { x: node.x, y: node.y }
  }

  const computeBezierPath = (edge: GradeEdge): string | null => {
    const src = nodeMap.get(edge.from)
    const dst = nodeMap.get(edge.to)
    if (!src || !dst) return null
    const sp = effectivePos(src)
    const dp = effectivePos(dst)

    if (edge.channel === 'rgb') {
      const x0 = sp.x + NODE_W
      const y0 = sp.y + NODE_H * 0.5
      const x3 = dp.x
      const y3 = dp.y + NODE_H * 0.5
      const dx = Math.max(46, Math.abs(x3 - x0) * 0.46)
      const isLongPassOver = edge.id === 'e-pmix-lmix'
      const c1x = isLongPassOver ? x0 + 200 : x0 + dx
      const c1y = isLongPassOver ? -96 : y0
      const c2x = isLongPassOver ? x3 - 200 : x3 - dx
      const c2y = isLongPassOver ? -96 : y3
      return `M ${x0} ${y0} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x3} ${y3}`
    }

    const x0 = sp.x + NODE_W * 0.5
    const y0 = sp.y + NODE_H
    const x3 = dp.x + NODE_W * 0.5
    const y3 = dp.y
    if (edge.id === 'k-kmix-lmix') {
      const mx = 1564
      const my = 248
      return `M ${x0} ${y0} C ${x0 + 40} 454, ${mx} 454, ${mx} ${my} C ${mx} 102, ${x3} 102, ${x3} ${y3}`
    }
    const c1y = y0 + Math.max(36, Math.abs(y3 - y0) * 0.55)
    const c2y = y3 - Math.max(36, Math.abs(y3 - y0) * 0.55)
    return `M ${x0} ${y0} C ${x0} ${c1y}, ${x3} ${c2y}, ${x3} ${y3}`
  }

  const visibleNodes = nodes.filter((n) => {
    if (!compoundCollapsed) return true
    return n.compoundGroup !== COMPOUND_GROUP_ID || n.id === 'ch-g'
  })

  return (
    <div
      ref={stageRef}
      className="graph-stage"
      data-testid="grade-graph-stage"
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('.grade-node, .compound-toggle, .pill-btn')) return
        dragRef.current = {
          startX: e.clientX,
          startY: e.clientY,
          camX: camera.x,
          camY: camera.y,
        }
      }}
      onPointerMove={(e) => {
        const drag = dragRef.current
        if (!drag || cinematic) return
        setCamera((c) => ({
          ...c,
          x: drag.camX + (e.clientX - drag.startX),
          y: drag.camY + (e.clientY - drag.startY),
        }))
      }}
      onPointerUp={() => { dragRef.current = null }}
      onPointerLeave={() => { dragRef.current = null }}
      onWheel={(e) => {
        if (cinematic) return
        const factor = e.deltaY < 0 ? 1.08 : 0.92
        setCamera((c) => ({
          ...c,
          scale: Math.min(1.8, Math.max(0.42, c.scale * factor)),
        }))
      }}
    >
      {/* Zoom- & Pan-Synchronized Precision Obsidian Micro-Dot Tabletop + Studio Key Vignette */}
      <svg className="graph-dots-bg" aria-hidden="true">
        <defs>
          <pattern
            id="grade-micro-dots"
            width="120"
            height="120"
            patternUnits="userSpaceOnUse"
            patternTransform={`translate(${camera.x.toFixed(1)}, ${camera.y.toFixed(1)}) scale(${camera.scale.toFixed(3)})`}
          >
            {[0, 24, 48, 72, 96].map((gx) =>
              [0, 24, 48, 72, 96].map((gy) => (
                <circle
                  key={`${gx}-${gy}`}
                  cx={gx + 12}
                  cy={gy + 12}
                  r={gx === 0 && gy === 0 ? 1.55 : 0.95}
                  fill={
                    gx === 0 && gy === 0
                      ? 'rgba(240, 178, 84, 0.28)'
                      : 'rgba(170, 186, 212, 0.16)'
                  }
                />
              )),
            )}
          </pattern>
          <radialGradient id="grade-key-wash" cx="46%" cy="42%" r="64%">
            <stop offset="0%" stopColor="rgba(34, 44, 58, 0.34)" />
            <stop offset="55%" stopColor="rgba(13, 17, 24, 0.10)" />
            <stop offset="100%" stopColor="rgba(5, 7, 11, 0.72)" />
          </radialGradient>
        </defs>
        <rect width="100%" height="100%" fill="#090c11" />
        <rect width="100%" height="100%" fill="url(#grade-micro-dots)" />
        <rect width="100%" height="100%" fill="url(#grade-key-wash)" />
      </svg>

      <div
        className="graph-world"
        style={{
          transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale})`,
        }}
      >
        {/* Frosted Smoked-Glass Compound Container: Film Print Split */}
        <div
          className="compound-frame"
          style={{
            left: 1164,
            top: compoundCollapsed ? 124 : 0,
            width: 198,
            height: compoundCollapsed ? 162 : 416,
          }}
        >
          <div className="compound-header">
            <span>Compound · RGB</span>
            {!cinematic && (
              <button
                type="button"
                className="compound-toggle"
                onClick={onToggleCompound}
              >
                {compoundCollapsed ? 'Expand' : 'Collapse'}
              </button>
            )}
          </div>
        </div>

        {/* Multi-Pass Luminous Emerald RGB & Feathered Electric-Violet Key/Matte Wires */}
        <svg className="graph-edges-svg" width={2050} height={520}>
          <defs>
            <linearGradient id="rgb-cable-grad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#10b981" />
              <stop offset="50%" stopColor="#34d399" />
              <stop offset="100%" stopColor="#10b981" />
            </linearGradient>
            <linearGradient id="key-cable-grad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#8b5cf6" />
              <stop offset="50%" stopColor="#c4b5fd" />
              <stop offset="100%" stopColor="#8b5cf6" />
            </linearGradient>
            <filter id="cable-bloom" filterUnits="userSpaceOnUse" x="-80" y="-120" width="2200" height="720">
              <feGaussianBlur stdDeviation="3.2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {edges.map((edge, idx) => {
            const path = computeBezierPath(edge)
            if (!path) return null
            const isKey = edge.channel === 'key'
            const isTouchingSelected = edge.from === selectedNodeId || edge.to === selectedNodeId
            const flashOffset = -(pulsePhase * 280 + idx * 37)

            return (
              <g key={edge.id}>
                {/* 1. Grounded tabletop cast shadow */}
                <path
                  d={path}
                  transform="translate(0, 6)"
                  fill="none"
                  stroke="rgba(0, 0, 0, 0.65)"
                  strokeWidth={isKey ? 4.2 : 4.6}
                  strokeLinecap="round"
                />
                {/* 2. Soft colored tabletop ambient glow */}
                <path
                  d={path}
                  fill="none"
                  stroke={isKey ? '#8b5cf6' : '#10b981'}
                  strokeWidth={isTouchingSelected ? 7.5 : 6.0}
                  strokeOpacity={isTouchingSelected ? 0.24 : 0.13}
                  strokeLinecap="round"
                />
                {/* 3. Crisp emerald RGB or feathered dashed electric-violet Key cable core */}
                <path
                  d={path}
                  fill="none"
                  stroke={isKey ? 'url(#key-cable-grad)' : 'url(#rgb-cable-grad)'}
                  strokeOpacity={isTouchingSelected ? 0.98 : isKey ? 0.86 : 0.78}
                  strokeWidth={isTouchingSelected ? 2.8 : isKey ? 2.2 : 2.3}
                  strokeDasharray={isKey ? '7 4.5' : undefined}
                  strokeLinecap="round"
                  className={isKey ? 'edge-key-animated' : undefined}
                  filter={isKey || isTouchingSelected ? 'url(#cable-bloom)' : undefined}
                />
                {/* 4. Luminous ShowPassingFlash energy light sliver */}
                <path
                  d={path}
                  fill="none"
                  stroke={isKey ? '#f5f3ff' : '#ecfdf5'}
                  strokeWidth={isKey ? 2.4 : 2.6}
                  strokeLinecap="round"
                  strokeDasharray="24 256"
                  strokeDashoffset={flashOffset}
                  strokeOpacity={isTouchingSelected ? 0.96 : 0.72}
                />
              </g>
            )
          })}
        </svg>

        {/* Tactile Smoked-Obsidian Beveled Glass Color-Grading Cards */}
        {visibleNodes.map((node) => {
          const isCollapsedProxy = compoundCollapsed && node.id === 'ch-g'
          const pos = effectivePos(node)
          const selected = node.id === selectedNodeId
          const badge = isCollapsedProxy ? { text: '3×CH', cls: 'rgb' } : badgeMeta(node)
          const frame = isCollapsedProxy ? thumbFrames.get('rgb-comb') : thumbFrames.get(node.id)
          const telem = nodeMicroTelemetry(node)

          return (
            <div
              key={node.id}
              data-testid={`grade-node-${node.id}`}
              className={`grade-node ${selected ? 'selected' : ''} ${node.bypassed ? 'bypassed' : ''} ${node.hasKeyIn || node.hasKeyOut ? 'has-key' : ''}`}
              style={{ left: pos.x, top: pos.y }}
              onClick={() => onSelectNode(node.id)}
            >
              {/* Dual-Channel Ports: Emerald Square/Round RGB + Faceted Violet Triangle Key/Matte */}
              {node.hasRgbIn && <div className="socket-rgb in" title="RGB Video Input" />}
              {node.hasRgbOut && <div className="socket-rgb out" title="RGB Video Output" />}
              {node.hasKeyIn && (
                <svg className="socket-key-svg in" width="14" height="10" viewBox="0 0 14 10" aria-hidden="true">
                  <polygon points="1,1 13,1 7,9" fill="#a78bfa" stroke="#090c11" strokeWidth="1.2" />
                </svg>
              )}
              {node.hasKeyOut && (
                <svg className="socket-key-svg out" width="14" height="10" viewBox="0 0 14 10" aria-hidden="true">
                  <polygon points="1,1 13,1 7,9" fill="#c4b5fd" stroke="#090c11" strokeWidth="1.2" />
                </svg>
              )}

              <div className="node-head">
                <span className="node-pin" />
                <span className="node-idx">{isCollapsedProxy ? '10–12' : node.indexLabel}</span>
                <span className="node-name">
                  {isCollapsedProxy ? 'Film Print Split' : node.name}
                </span>
                <span className={`node-badge ${badge.cls}`}>{badge.text}</span>
              </div>

              <NodeThumbCanvas frame={frame} showsMattePip={node.showsMattePip} />

              {/* Micro Color-Wheel & Gain Telemetry Footer */}
              <div className="node-foot">
                <svg className="micro-wheel" width="12" height="12" viewBox="-6 -6 12 12" aria-hidden="true">
                  <circle cx="0" cy="0" r="5" fill="#07090e" stroke="rgba(255,255,255,0.22)" strokeWidth="0.9" />
                  <line x1="-4" y1="0" x2="4" y2="0" stroke="rgba(255,255,255,0.10)" strokeWidth="0.6" />
                  <line x1="0" y1="-4" x2="0" y2="4" stroke="rgba(255,255,255,0.10)" strokeWidth="0.6" />
                  <circle cx={telem.wheelX} cy={telem.wheelY} r="1.7" fill={telem.dotColor} />
                </svg>
                <span className="node-telem">{telem.label}</span>
              </div>
            </div>
          )
        })}
      </div>

      {!cinematic && (
        <>
          <div className="graph-hud">
            <span className="legend-item">
              <span className="legend-swatch-rgb" />
              RGB Video Path (Emerald)
            </span>
            <span className="legend-item">
              <span className="legend-swatch-key" />
              Key / Alpha Matte (Violet ▾)
            </span>
          </div>

          <div className="graph-zoom-hud">
            <button
              type="button"
              className="pill-btn"
              onClick={() => setCamera((c) => ({ ...c, scale: Math.max(0.42, c.scale * 0.88) }))}
            >
              −
            </button>
            <button
              type="button"
              className="pill-btn"
              onClick={() => setCamera((c) => ({ ...c, scale: Math.min(1.8, c.scale * 1.12) }))}
            >
              +
            </button>
            <button
              type="button"
              className="pill-btn"
              onClick={() => {
                const stage = stageRef.current
                if (!stage) return
                const rect = stage.getBoundingClientRect()
                const scale = Math.min((rect.width - 34) / 1978, (rect.height - 26) / 440, 0.94)
                setCamera({
                  x: (rect.width - 1978 * scale) * 0.5,
                  y: (rect.height - 440 * scale) * 0.5 + 14,
                  scale,
                })
              }}
            >
              Fit
            </button>
          </div>
        </>
      )}
    </div>
  )
}
