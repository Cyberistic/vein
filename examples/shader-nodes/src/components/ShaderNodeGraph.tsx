import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  NODE_WIDTH,
  SOCKET_COLORS,
  getGraphForMode,
  type ShaderNodeDef,
  type ShaderParams,
  type ViewportMode,
} from '../model/shaderGraph.ts'
import { NodePreviewCanvas } from './NodePreviewCanvas.tsx'

interface ShaderNodeGraphProps {
  readonly mode: ViewportMode
  readonly params: ShaderParams
  readonly pulseGen: number
  readonly activeSlider?: keyof ShaderParams | null
  readonly onChangeParam: (key: keyof ShaderParams, value: number) => void
}

interface NodeOffset {
  readonly dx: number
  readonly dy: number
}

const PORT_TOP_BASE = 148
const PORT_ROW_STEP = 19

function getPortPoint(
  node: ShaderNodeDef,
  offset: NodeOffset | undefined,
  portId: string,
  side: 'in' | 'out',
): readonly [number, number] {
  const ox = offset?.dx ?? 0
  const oy = offset?.dy ?? 0
  const list = side === 'in' ? node.inputs : node.outputs
  const idx = Math.max(0, list.findIndex((p) => p.id === portId))
  const px = node.x + ox + (side === 'in' ? 0 : NODE_WIDTH)
  const py = node.y + oy + PORT_TOP_BASE + idx * PORT_ROW_STEP
  return [px, py]
}

export function ShaderNodeGraph({
  mode,
  params,
  pulseGen,
  activeSlider = null,
  onChangeParam,
}: ShaderNodeGraphProps) {
  const graph = useMemo(() => getGraphForMode(mode), [mode])
  const paneRef = useRef<HTMLDivElement | null>(null)
  const [offsets, setOffsets] = useState<Readonly<Record<string, NodeOffset>>>({})
  const [pan, setPan] = useState<readonly [number, number]>([0, 0])
  const [fitScale, setFitScale] = useState<number>(1)
  const [flashPhase, setFlashPhase] = useState<number>(1)
  const [cursorPt, setCursorPt] = useState<{ x: number; y: number } | null>(null)

  // Auto-fit all shader nodes cleanly inside the left pane so zero sliders ever clip!
  useEffect(() => {
    const el = paneRef.current
    if (!el) return
    const syncFit = () => {
      const r = el.getBoundingClientRect()
      if (r.width < 10 || r.height < 10) return
      const sx = (r.width - 28) / 790
      const sy = (r.height - 40) / 740
      setFitScale(Math.max(0.55, Math.min(1.0, Math.min(sx, sy))))
    }
    syncFit()
    window.addEventListener('resize', syncFit)
    return () => window.removeEventListener('resize', syncFit)
  }, [mode])

  // Track the exact screen position of the actively dragged slider thumb for studio cursor visualization
  useEffect(() => {
    if (!activeSlider) {
      setCursorPt(null)
      return
    }
    const pane = paneRef.current
    if (!pane) return
    const input = pane.querySelector(`input[data-testid="slider-${activeSlider}"]`) as HTMLInputElement | null
    if (!input) {
      setCursorPt(null)
      return
    }
    const pr = pane.getBoundingClientRect()
    const ir = input.getBoundingClientRect()
    const min = Number(input.min)
    const max = Number(input.max)
    const val = params[activeSlider]
    const frac = max > min ? Math.max(0, Math.min(1, (val - min) / (max - min))) : 0.5
    setCursorPt({
      x: ir.left - pr.left + 6 + frac * Math.max(4, ir.width - 12),
      y: ir.top - pr.top + ir.height * 0.5,
    })
  }, [activeSlider, params, fitScale, pan])

  const dragRef = useRef<
    | { readonly kind: 'node'; readonly id: string; readonly startX: number; readonly startY: number; readonly origDx: number; readonly origDy: number }
    | { readonly kind: 'pan'; readonly startX: number; readonly startY: number; readonly origPx: number; readonly origPy: number }
    | null
  >(null)

  useEffect(() => {
    setOffsets({})
    setPan([0, 0])
  }, [mode])

  // Trigger golden ShowPassingFlash recompile wave on every parameter change
  useEffect(() => {
    let rafId = 0
    const start = performance.now()
    const duration = 760
    const step = (now: number): void => {
      const t = Math.min(1, (now - start) / duration)
      setFlashPhase(t)
      if (t < 1) rafId = requestAnimationFrame(step)
    }
    setFlashPhase(0)
    rafId = requestAnimationFrame(step)
    return () => cancelAnimationFrame(rafId)
  }, [pulseGen, mode])

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag) return
    const dx = e.clientX - drag.startX
    const dy = e.clientY - drag.startY
    if (drag.kind === 'node') {
      setOffsets((prev) => ({
        ...prev,
        [drag.id]: { dx: drag.origDx + dx, dy: drag.origDy + dy },
      }))
    } else {
      setPan([drag.origPx + dx, drag.origPy + dy])
    }
  }, [])

  const handlePointerUp = useCallback(() => {
    dragRef.current = null
  }, [])

  const nodeMap = useMemo(() => {
    const m = new Map<string, ShaderNodeDef>()
    for (const n of graph.nodes) m.set(n.id, n)
    return m
  }, [graph.nodes])

  const flashVisible = flashPhase < 0.99

  return (
    <div
      ref={paneRef}
      className="graph-pane"
      data-testid="shader-node-graph"
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('.shader-node')) return
        e.currentTarget.setPointerCapture(e.pointerId)
        dragRef.current = {
          kind: 'pan',
          startX: e.clientX,
          startY: e.clientY,
          origPx: pan[0],
          origPy: pan[1],
        }
      }}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {/* Crisp Manim precision dotted backdrop */}
      <svg className="graph-dots-svg" aria-hidden="true">
        <defs>
          <pattern
            id="shader-dots"
            width="120"
            height="120"
            patternUnits="userSpaceOnUse"
            patternTransform={`translate(${pan[0].toFixed(1)}, ${pan[1].toFixed(1)})`}
          >
            {[0, 24, 48, 72, 96].map((gx) =>
              [0, 24, 48, 72, 96].map((gy) => (
                <circle
                  key={`${gx}-${gy}`}
                  cx={gx + 12}
                  cy={gy + 12}
                  r={gx === 0 && gy === 0 ? 1.45 : 0.9}
                  fill={
                    gx === 0 && gy === 0
                      ? 'rgba(244, 63, 94, 0.34)'
                      : 'rgba(196, 138, 152, 0.15)'
                  }
                />
              )),
            )}
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#shader-dots)" />
      </svg>

      {/* Transformable graph world */}
      <div
        className="graph-world"
        style={{
          transformOrigin: '0 0',
          transform: `translate(${(pan[0] + 10).toFixed(1)}px, ${(pan[1] + 8).toFixed(1)}px) scale(${fitScale.toFixed(4)})`,
        }}
      >
        {/* Smooth Cubic Bézier Wires + ShowPassingFlash Recompile Pulses */}
        <svg className="graph-wires-svg" width="1200" height="900" aria-hidden="true">
          {graph.edges.map((edge, idx) => {
            const fromNode = nodeMap.get(edge.fromNode)
            const toNode = nodeMap.get(edge.toNode)
            if (!fromNode || !toNode) return null
            const [x1, y1] = getPortPoint(fromNode, offsets[fromNode.id], edge.fromPort, 'out')
            const [x2, y2] = getPortPoint(toNode, offsets[toNode.id], edge.toPort, 'in')
            const span = Math.max(46, Math.abs(x2 - x1) * 0.48)
            const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + span).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - span).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`
            const col = SOCKET_COLORS[edge.type]
            const dashOffset = 220 - flashPhase * 420 + idx * 14
            return (
              <g key={edge.id}>
                <path d={d} fill="none" stroke={col} strokeWidth={2.0} opacity={0.58} />
                {flashVisible && (
                  <path
                    d={d}
                    fill="none"
                    stroke="#FF3355"
                    strokeWidth={3.0}
                    strokeLinecap="round"
                    strokeDasharray="24 380"
                    strokeDashoffset={dashOffset}
                    opacity={Math.sin(flashPhase * Math.PI) * 0.98}
                  />
                )}
              </g>
            )
          })}
        </svg>

        {/* Shader Nodes with Embedded Live Procedural Texture Previews */}
        {graph.nodes.map((node) => {
          const off = offsets[node.id]
          const nx = node.x + (off?.dx ?? 0)
          const ny = node.y + (off?.dy ?? 0)
          const accent =
            node.kind === 'output' || node.kind === 'bsdf'
              ? SOCKET_COLORS.bsdf
              : node.kind === 'colorizer' || node.kind === 'mix'
                ? SOCKET_COLORS.color
                : node.kind === 'texcoord' || node.kind === 'mapping' || node.kind === 'bump'
                  ? SOCKET_COLORS.vector
                  : '#58C4DD'
          const portRows = Math.max(node.inputs.length, node.outputs.length)
          return (
            <section
              key={node.id}
              className="shader-node"
              data-testid={`node-${node.id}`}
              style={{
                width: `${NODE_WIDTH}px`,
                transform: `translate(${nx.toFixed(1)}px, ${ny.toFixed(1)}px)`,
                borderColor: `${accent}55`,
              }}
            >
              {/* Draggable header + live 96x96 procedural preview canvas */}
              <div
                className="node-top-drag"
                onPointerDown={(e) => {
                  e.stopPropagation()
                  ;(e.currentTarget.closest('.graph-pane') as HTMLElement | null)?.setPointerCapture(e.pointerId)
                  dragRef.current = {
                    kind: 'node',
                    id: node.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    origDx: off?.dx ?? 0,
                    origDy: off?.dy ?? 0,
                  }
                }}
              >
                <div className="node-preview-frame" style={{ borderColor: `${accent}44` }}>
                  <NodePreviewCanvas kind={node.kind} params={params} mode={mode} />
                </div>
                <div className="node-header">
                  <span className="node-title">{node.title}</span>
                  <span className="node-sub" style={{ color: accent }}>
                    {node.subtitle}
                  </span>
                </div>
              </div>

              {/* Typed input & output sockets */}
              {portRows > 0 && (
                <div className="node-ports">
                  {Array.from({ length: portRows }).map((_, rowIdx) => {
                    const inp = node.inputs[rowIdx]
                    const out = node.outputs[rowIdx]
                    return (
                      <div className="port-row" key={rowIdx}>
                        <div className="port-side port-in">
                          {inp && (
                            <>
                              <span
                                className="socket-dot socket-left"
                                style={{ borderColor: SOCKET_COLORS[inp.type] }}
                              />
                              <span className="port-label">{inp.label}</span>
                            </>
                          )}
                        </div>
                        <div className="port-side port-out">
                          {out && (
                            <>
                              <span className="port-label">{out.label}</span>
                              <span
                                className="socket-dot socket-right"
                                style={{
                                  borderColor: SOCKET_COLORS[out.type],
                                  backgroundColor: SOCKET_COLORS[out.type],
                                }}
                              />
                            </>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              {/* Inline sleek Manim sliders */}
              {node.sliders.length > 0 && (
                <div className="node-sliders">
                  {node.sliders.map((sl) => {
                    const val = params[sl.key]
                    const isDragged = activeSlider === sl.key
                    return (
                      <label className={`node-slider-row ${isDragged ? 'is-active-drag' : ''}`} key={sl.key}>
                        <div className="slider-meta">
                          <span className="slider-name">{sl.label}</span>
                          <span className="slider-num" data-testid={`val-${sl.key}`}>
                            {val.toFixed(2)}
                          </span>
                        </div>
                        <input
                          type="range"
                          className="node-range"
                          data-testid={`slider-${sl.key}`}
                          min={sl.min}
                          max={sl.max}
                          step={sl.step}
                          value={val}
                          onPointerDown={(e) => e.stopPropagation()}
                          onChange={(e) => onChangeParam(sl.key, Number(e.target.value))}
                        />
                      </label>
                    )
                  })}
                </div>
              )}
            </section>
          )
        })}
      </div>

      {/* Animated Studio Cursor visibly grabbing and dragging the active shader slider */}
      {cursorPt !== null && (
        <svg className="demo-cursor-overlay" aria-hidden="true">
          <g transform={`translate(${cursorPt.x.toFixed(1)}, ${cursorPt.y.toFixed(1)})`}>
            <circle r={15} fill="rgba(244, 63, 94, 0.28)" stroke="#FB7185" strokeWidth={1.6} />
            <path
              d="M 0 0 L 0 21 L 5.4 15.8 L 10.2 23.6 L 13.4 21.8 L 8.6 14.2 L 15.8 14.2 Z"
              fill="#FFFFFF"
              stroke="#090D16"
              strokeWidth={1.5}
              strokeLinejoin="round"
            />
          </g>
        </svg>
      )}
    </div>
  )
}
