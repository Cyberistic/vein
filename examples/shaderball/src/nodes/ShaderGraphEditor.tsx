import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react'
import {
  NODE_CATALOG,
  NODE_CATEGORIES,
  PORT_COLORS,
  type NodeKind,
  type ParamValue,
  type PortType,
  type ShaderGraph,
  type ShaderNode,
  type ShaderWire,
  defaultParamsFor,
  getColorParam,
  getNumParam,
} from '../graph/types'
import { NodePreviewCanvas } from './NodePreviewCanvas'

interface ShaderGraphEditorProps {
  readonly graph: ShaderGraph
  readonly onChange: (next: ShaderGraph) => void
  readonly activeNodeIds: ReadonlySet<string>
  readonly activeWireIds: ReadonlySet<string>
  readonly cycleNodeIds: ReadonlySet<string>
  readonly presetKey: string
}

interface ViewTransform {
  readonly x: number
  readonly y: number
  readonly scale: number
}

interface DragWireState {
  readonly direction: 'from-out' | 'from-in'
  readonly nodeId: string
  readonly portId: string
  readonly portType: PortType
  readonly startX: number
  readonly startY: number
  readonly curX: number
  readonly curY: number
}

const NODE_WIDTH = 190

function portAnchorKey(nodeId: string, dir: 'in' | 'out', portId: string): string {
  return `${nodeId}:${dir}:${portId}`
}

function bezierPath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.max(46, Math.abs(x2 - x1) * 0.48)
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`
}

export function ShaderGraphEditor({
  graph,
  onChange,
  activeNodeIds,
  activeWireIds,
  cycleNodeIds,
  presetKey,
}: ShaderGraphEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const worldRef = useRef<HTMLDivElement | null>(null)
  const portElMap = useRef<Map<string, HTMLElement>>(new Map())

  const [view, setView] = useState<ViewTransform>({ x: 24, y: 40, scale: 0.72 })
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [hoveredWireId, setHoveredWireId] = useState<string | null>(null)
  const [dragWire, setDragWire] = useState<DragWireState | null>(null)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [paletteQuery, setPaletteQuery] = useState('')
  const [portCoords, setPortCoords] = useState<Record<string, { readonly x: number; readonly y: number }>>({})

  const panRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  })

  const nodeDragRef = useRef<{
    nodeId: string
    startClientX: number
    startClientY: number
    origX: number
    origY: number
  } | null>(null)

  const graphRef = useRef(graph)
  graphRef.current = graph
  const viewRef = useRef(view)
  viewRef.current = view

  // Fit graph nicely into editor viewport
  const fitView = useCallback((nodes: readonly ShaderNode[]) => {
    const el = containerRef.current
    if (!el || nodes.length === 0) return
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const n of nodes) {
      minX = Math.min(minX, n.x)
      minY = Math.min(minY, n.y)
      maxX = Math.max(maxX, n.x + NODE_WIDTH)
      maxY = Math.max(maxY, n.y + 240)
    }
    const cw = Math.max(300, el.clientWidth)
    const ch = Math.max(300, el.clientHeight)
    const gw = Math.max(200, maxX - minX)
    const gh = Math.max(200, maxY - minY)
    const pad = 42
    const scale = Math.max(0.42, Math.min(0.95, Math.min((cw - pad * 2) / gw, (ch - pad * 2) / gh)))
    const x = (cw - gw * scale) * 0.5 - minX * scale
    const y = (ch - gh * scale) * 0.5 - minY * scale
    setView({ x, y, scale })
  }, [])

  // Auto-fit on preset change
  useEffect(() => {
    const id = requestAnimationFrame(() => fitView(graphRef.current.nodes))
    return () => cancelAnimationFrame(id)
  }, [presetKey, fitView])

  // Measure port DOM positions in world coordinates whenever nodes move/change
  const measurePorts = useCallback(() => {
    const world = worldRef.current
    if (!world) return
    const worldRect = world.getBoundingClientRect()
    const sc = viewRef.current.scale
    const next: Record<string, { readonly x: number; readonly y: number }> = {}
    for (const [key, el] of portElMap.current) {
      const r = el.getBoundingClientRect()
      next[key] = {
        x: (r.left + r.width * 0.5 - worldRect.left) / sc,
        y: (r.top + r.height * 0.5 - worldRect.top) / sc,
      }
    }
    setPortCoords(next)
  }, [])

  useEffect(() => {
    const id = requestAnimationFrame(measurePorts)
    return () => cancelAnimationFrame(id)
  }, [graph.nodes, view.scale, measurePorts])

  // Screen -> World coordinate conversion
  const clientToWorld = useCallback((clientX: number, clientY: number): { x: number; y: number } => {
    const world = worldRef.current
    if (!world) return { x: 0, y: 0 }
    const r = world.getBoundingClientRect()
    const sc = viewRef.current.scale
    return {
      x: (clientX - r.left) / sc,
      y: (clientY - r.top) / sc,
    }
  }, [])

  // Keyboard delete selected node
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if (!selectedNodeId) return
      const cur = graphRef.current
      const node = cur.nodes.find((n) => n.id === selectedNodeId)
      if (!node || node.kind === 'MaterialOutput') return
      onChange({
        nodes: cur.nodes.filter((n) => n.id !== selectedNodeId),
        wires: cur.wires.filter((w) => w.fromNode !== selectedNodeId && w.toNode !== selectedNodeId),
      })
      setSelectedNodeId(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedNodeId, onChange])

  // Canvas background pan
  const onCanvasPointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0 && e.button !== 1) return
    if ((e.target as HTMLElement).closest('.snode, .ge-toolbar, .ge-palette')) return
    setSelectedNodeId(null)
    setPaletteOpen(false)
    panRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: view.x,
      origY: view.y,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const onCanvasPointerMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (panRef.current.active) {
      const dx = e.clientX - panRef.current.startX
      const dy = e.clientY - panRef.current.startY
      setView((v) => ({ ...v, x: panRef.current.origX + dx, y: panRef.current.origY + dy }))
      return
    }
    if (nodeDragRef.current) {
      const d = nodeDragRef.current
      const sc = viewRef.current.scale
      const nx = Math.round(d.origX + (e.clientX - d.startClientX) / sc)
      const ny = Math.round(d.origY + (e.clientY - d.startClientY) / sc)
      onChange({
        ...graphRef.current,
        nodes: graphRef.current.nodes.map((n) => (n.id === d.nodeId ? { ...n, x: nx, y: ny } : n)),
      })
      return
    }
    if (dragWire) {
      const pt = clientToWorld(e.clientX, e.clientY)
      setDragWire((prev) => (prev ? { ...prev, curX: pt.x, curY: pt.y } : null))
    }
  }

  const onCanvasPointerUp = (e: ReactPointerEvent<HTMLDivElement>): void => {
    panRef.current.active = false
    nodeDragRef.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }

    if (dragWire) {
      // Hit-test target port under pointer
      const elUnder = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null
      const portEl = elUnder?.closest<HTMLElement>('[data-port-node]')
      if (portEl) {
        const targetNode = portEl.dataset['portNode']
        const targetPort = portEl.dataset['portId']
        const targetDir = portEl.dataset['portDir']
        if (targetNode && targetPort && targetDir) {
          connectPorts(dragWire, targetNode, targetPort, targetDir as 'in' | 'out')
        }
      }
      setDragWire(null)
    }
  }

  const connectPorts = (
    drag: DragWireState,
    targetNode: string,
    targetPort: string,
    targetDir: 'in' | 'out',
  ): void => {
    if (drag.nodeId === targetNode) return
    let fromNode: string
    let fromPort: string
    let toNode: string
    let toPort: string

    if (drag.direction === 'from-out' && targetDir === 'in') {
      fromNode = drag.nodeId
      fromPort = drag.portId
      toNode = targetNode
      toPort = targetPort
    } else if (drag.direction === 'from-in' && targetDir === 'out') {
      fromNode = targetNode
      fromPort = targetPort
      toNode = drag.nodeId
      toPort = drag.portId
    } else {
      return
    }

    const cur = graphRef.current
    // Single incoming wire per input port; replace if already occupied
    const filtered = cur.wires.filter((w) => !(w.toNode === toNode && w.toPort === toPort))
    const newWire: ShaderWire = {
      id: `w_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      fromNode,
      fromPort,
      toNode,
      toPort,
    }
    onChange({
      ...cur,
      wires: [...filtered, newWire],
    })
  }

  const onCanvasWheel = (e: ReactWheelEvent<HTMLDivElement>): void => {
    e.preventDefault()
    const el = containerRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const mx = e.clientX - rect.left
    const my = e.clientY - rect.top
    const factor = Math.exp(-e.deltaY * 0.0014)
    setView((prev) => {
      const nextScale = Math.max(0.32, Math.min(1.65, prev.scale * factor))
      const ratio = nextScale / prev.scale
      return {
        scale: nextScale,
        x: mx - (mx - prev.x) * ratio,
        y: my - (my - prev.y) * ratio,
      }
    })
  }

  const startNodeDrag = (e: ReactPointerEvent<HTMLElement>, node: ShaderNode): void => {
    if (e.button !== 0) return
    if ((e.target as HTMLElement).closest('button')) return
    e.stopPropagation()
    setSelectedNodeId(node.id)
    nodeDragRef.current = {
      nodeId: node.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: node.x,
      origY: node.y,
    }
    containerRef.current?.setPointerCapture(e.pointerId)
  }

  const dragStartClientRef = useRef<{ x: number; y: number } | null>(null)

  const startPortDrag = (
    e: ReactPointerEvent<HTMLButtonElement>,
    nodeId: string,
    portId: string,
    dir: 'in' | 'out',
    portType: PortType,
  ): void => {
    e.stopPropagation()
    dragStartClientRef.current = { x: e.clientX, y: e.clientY }
    const anchor = portCoords[portAnchorKey(nodeId, dir, portId)]
    const pt = anchor ?? clientToWorld(e.clientX, e.clientY)
    setDragWire({
      direction: dir === 'out' ? 'from-out' : 'from-in',
      nodeId,
      portId,
      portType,
      startX: pt.x,
      startY: pt.y,
      curX: pt.x,
      curY: pt.y,
    })
    containerRef.current?.setPointerCapture(e.pointerId)
  }

  const handleInputPortClick = (e: ReactMouseEvent<HTMLButtonElement>, nodeId: string, portId: string): void => {
    e.stopPropagation()
    const start = dragStartClientRef.current
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) return
    const existing = graph.wires.find((w) => w.toNode === nodeId && w.toPort === portId)
    if (!existing) return
    onChange({
      ...graph,
      wires: graph.wires.filter((w) => w.id !== existing.id),
    })
  }

  const removeWire = (wireId: string): void => {
    onChange({
      ...graph,
      wires: graph.wires.filter((w) => w.id !== wireId),
    })
  }

  const updateParam = (nodeId: string, paramId: string, value: ParamValue): void => {
    onChange({
      ...graph,
      nodes: graph.nodes.map((n) =>
        n.id === nodeId ? { ...n, params: { ...n.params, [paramId]: value } } : n,
      ),
    })
  }

  const deleteNode = (nodeId: string): void => {
    const node = graph.nodes.find((n) => n.id === nodeId)
    if (!node || node.kind === 'MaterialOutput') return
    onChange({
      nodes: graph.nodes.filter((n) => n.id !== nodeId),
      wires: graph.wires.filter((w) => w.fromNode !== nodeId && w.toNode !== nodeId),
    })
    if (selectedNodeId === nodeId) setSelectedNodeId(null)
  }

  const addNode = (kind: NodeKind): void => {
    const el = containerRef.current
    const cw = el ? el.clientWidth : 640
    const ch = el ? el.clientHeight : 540
    const jitterX = (Math.random() - 0.5) * 90
    const jitterY = (Math.random() - 0.5) * 70
    const wx = Math.round((cw * 0.45 - view.x) / view.scale + jitterX)
    const wy = Math.round((ch * 0.45 - view.y) / view.scale + jitterY)
    const id = `n_${kind.toLowerCase().slice(0, 4)}_${Date.now().toString(36).slice(-4)}`
    const newNode: ShaderNode = {
      id,
      kind,
      x: wx,
      y: wy,
      params: defaultParamsFor(kind),
    }
    onChange({
      ...graph,
      nodes: [...graph.nodes, newNode],
    })
    setSelectedNodeId(id)
    setPaletteOpen(false)
    setPaletteQuery('')
  }

  const connectedInputs = useMemo(() => {
    const set = new Set<string>()
    for (const w of graph.wires) set.add(`${w.toNode}:${w.toPort}`)
    return set
  }, [graph.wires])

  const portTypeLookup = useMemo(() => {
    const map = new Map<string, PortType>()
    for (const n of graph.nodes) {
      const def = NODE_CATALOG[n.kind]
      for (const p of def.inputs) map.set(`${n.id}:in:${p.id}`, p.type)
      for (const p of def.outputs) map.set(`${n.id}:out:${p.id}`, p.type)
    }
    return map
  }, [graph.nodes])

  const filteredPalette = useMemo(() => {
    const q = paletteQuery.trim().toLowerCase()
    const byCat: { readonly category: string; readonly kinds: readonly NodeKind[] }[] = []
    for (const cat of NODE_CATEGORIES) {
      const kinds = (Object.keys(NODE_CATALOG) as NodeKind[]).filter((k) => {
        const def = NODE_CATALOG[k]
        if (def.category !== cat) return false
        if (!q) return true
        return def.label.toLowerCase().includes(q) || k.toLowerCase().includes(q)
      })
      if (kinds.length > 0) byCat.push({ category: cat, kinds })
    }
    return byCat
  }, [paletteQuery])

  const registerPortRef = (key: string) => (el: HTMLButtonElement | null): void => {
    if (el) portElMap.current.set(key, el)
    else portElMap.current.delete(key)
  }

  return (
    <section
      className="graph-pane"
      ref={containerRef}
      onPointerDown={onCanvasPointerDown}
      onPointerMove={onCanvasPointerMove}
      onPointerUp={onCanvasPointerUp}
      onWheel={onCanvasWheel}
      aria-label="Live Shader Node Graph Editor"
    >
      {/* Dot grid parallax background */}
      <div
        className="ge-grid-bg"
        style={{
          backgroundPosition: `${view.x}px ${view.y}px`,
          backgroundSize: `${24 * view.scale}px ${24 * view.scale}px`,
        }}
      />

      {/* Graph Editor top-left controls */}
      <div className="ge-toolbar">
        <div className="ge-toolbar-left">
          <button
            type="button"
            className={`ge-add-btn ${paletteOpen ? 'is-open' : ''}`}
            onClick={() => setPaletteOpen((v) => !v)}
            data-testid="add-node-btn"
          >
            + ADD NODE
          </button>
          <button type="button" className="vp-pill" onClick={() => fitView(graph.nodes)}>
            FIT GRAPH
          </button>
          <span className="ge-zoom-badge">{Math.round(view.scale * 100)}%</span>
        </div>

        <div className="ge-hint">
          Drag ports to wire · Click wire or input socket to sever · Scroll to zoom
        </div>
      </div>

      {/* Quick Add Node Palette */}
      {paletteOpen && (
        <div className="ge-palette" role="dialog" aria-label="Add Shader Node">
          <input
            type="text"
            className="ge-palette-search"
            placeholder="Filter nodes (Noise, Voronoi, Blood, Mix...)"
            value={paletteQuery}
            onChange={(e) => setPaletteQuery(e.target.value)}
            autoFocus
          />
          <div className="ge-palette-list">
            {filteredPalette.map((group) => (
              <div key={group.category} className="ge-palette-group">
                <div className="ge-palette-cat">{group.category}</div>
                <div className="ge-palette-items">
                  {group.kinds.map((k) => {
                    const def = NODE_CATALOG[k]
                    return (
                      <button
                        key={k}
                        type="button"
                        className="ge-palette-item"
                        onClick={() => addNode(k)}
                      >
                        <span className="ge-cat-swatch" style={{ background: def.accent }} />
                        <span>{def.label}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Transformed infinite world layer */}
      <div
        className="ge-world"
        ref={worldRef}
        style={{
          transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
        }}
      >
        {/* SVG Wire Layer */}
        <svg className="ge-wires-svg" width="1" height="1">
          <defs>
            {graph.wires.map((w) => {
              const fromType = portTypeLookup.get(`${w.fromNode}:out:${w.fromPort}`) ?? 'float'
              const toType = portTypeLookup.get(`${w.toNode}:in:${w.toPort}`) ?? 'float'
              return (
                <linearGradient key={`g_${w.id}`} id={`grad_${w.id}`} x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor={PORT_COLORS[fromType]} />
                  <stop offset="100%" stopColor={PORT_COLORS[toType]} />
                </linearGradient>
              )
            })}
          </defs>

          {graph.wires.map((w) => {
            const p1 = portCoords[portAnchorKey(w.fromNode, 'out', w.fromPort)]
            const p2 = portCoords[portAnchorKey(w.toNode, 'in', w.toPort)]
            if (!p1 || !p2) return null
            const d = bezierPath(p1.x, p1.y, p2.x, p2.y)
            const isActive = activeWireIds.has(w.id)
            const isHovered = hoveredWireId === w.id

            return (
              <g
                key={w.id}
                className={`ge-wire-group ${isActive ? 'is-active' : 'is-idle'} ${isHovered ? 'is-hover' : ''}`}
                onMouseEnter={() => setHoveredWireId(w.id)}
                onMouseLeave={() => setHoveredWireId(null)}
                onClick={(e) => {
                  e.stopPropagation()
                  removeWire(w.id)
                }}
                data-testid={`wire-${w.id}`}
              >
                {/* Invisible wide hit-stroke for easy clicking */}
                <path d={d} className="ge-wire-hit" />
                {/* Soft crimson/bone outer glow on active wires */}
                {isActive && <path d={d} className="ge-wire-glow" stroke={`url(#grad_${w.id})`} />}
                {/* Main crisp wire */}
                <path
                  d={d}
                  className="ge-wire-stroke"
                  stroke={isHovered ? '#f7091d' : `url(#grad_${w.id})`}
                />
              </g>
            )
          })}

          {/* Live in-progress drag wire */}
          {dragWire && (
            <path
              d={
                dragWire.direction === 'from-out'
                  ? bezierPath(dragWire.startX, dragWire.startY, dragWire.curX, dragWire.curY)
                  : bezierPath(dragWire.curX, dragWire.curY, dragWire.startX, dragWire.startY)
              }
              className="ge-wire-draft"
              stroke={PORT_COLORS[dragWire.portType]}
            />
          )}
        </svg>

        {/* Nodes Layer */}
        {graph.nodes.map((node) => {
          const def = NODE_CATALOG[node.kind]
          const isOutput = node.kind === 'MaterialOutput'
          const isSelected = selectedNodeId === node.id
          const isActive = activeNodeIds.has(node.id)
          const isCycle = cycleNodeIds.has(node.id)

          return (
            <article
              key={node.id}
              className={`snode ${isOutput ? 'is-output' : ''} ${isSelected ? 'is-selected' : ''} ${
                isActive ? 'is-active' : 'is-dormant'
              } ${isCycle ? 'is-cycle' : ''}`}
              style={{
                left: node.x,
                top: node.y,
                width: NODE_WIDTH,
                borderTopColor: def.accent,
              }}
              onPointerDown={(e) => {
                e.stopPropagation()
                setSelectedNodeId(node.id)
              }}
              data-testid={`node-${node.id}`}
            >
              <header className="snode-head" onPointerDown={(e) => startNodeDrag(e, node)}>
                <div className="snode-title-wrap">
                  <span className="snode-dot" style={{ background: def.accent }} />
                  <span className="snode-title">{def.label}</span>
                </div>
                {!isOutput && (
                  <button
                    type="button"
                    className="snode-del"
                    title="Delete node"
                    onClick={() => deleteNode(node.id)}
                  >
                    ×
                  </button>
                )}
              </header>

              {def.hasPreview && <NodePreviewCanvas node={node} />}

              <div className="snode-ports">
                <div className="snode-col-in">
                  {def.inputs.map((p) => {
                    const wired = connectedInputs.has(`${node.id}:${p.id}`)
                    const key = portAnchorKey(node.id, 'in', p.id)
                    return (
                      <div key={p.id} className="sport-row is-in">
                        <button
                          type="button"
                          ref={registerPortRef(key)}
                          className={`sport-socket ${wired ? 'is-wired' : ''}`}
                          style={{
                            borderColor: PORT_COLORS[p.type],
                            background: wired ? PORT_COLORS[p.type] : '#0a0a0a',
                          }}
                          data-port-node={node.id}
                          data-port-id={p.id}
                          data-port-dir="in"
                          title={wired ? `Click to disconnect ${p.label} (${p.type})` : `Connect ${p.label} (${p.type})`}
                          onPointerDown={(e) => startPortDrag(e, node.id, p.id, 'in', p.type)}
                          onClick={(e) => handleInputPortClick(e, node.id, p.id)}
                        />
                        <span className="sport-label">{p.label}</span>
                      </div>
                    )
                  })}
                </div>

                <div className="snode-col-out">
                  {def.outputs.map((p) => {
                    const key = portAnchorKey(node.id, 'out', p.id)
                    return (
                      <div key={p.id} className="sport-row is-out">
                        <span className="sport-label">{p.label}</span>
                        <button
                          type="button"
                          ref={registerPortRef(key)}
                          className="sport-socket is-wired"
                          style={{
                            borderColor: PORT_COLORS[p.type],
                            background: PORT_COLORS[p.type],
                          }}
                          data-port-node={node.id}
                          data-port-id={p.id}
                          data-port-dir="out"
                          title={`Drag from ${p.label} (${p.type})`}
                          onPointerDown={(e) => startPortDrag(e, node.id, p.id, 'out', p.type)}
                        />
                      </div>
                    )
                  })}
                </div>
              </div>

              {def.params.length > 0 && (
                <div className="snode-params">
                  {def.params.map((param) => {
                    if (param.kind === 'color') {
                      const hex = getColorParam(node, param.id, param.defaultValue)
                      return (
                        <label key={param.id} className="sparam-color">
                          <span className="sparam-lbl">{param.label}</span>
                          <span className="sparam-color-right">
                            <span className="sparam-hex">{hex.toUpperCase()}</span>
                            <input
                              type="color"
                              value={hex}
                              onChange={(e) => updateParam(node.id, param.id, e.target.value)}
                              className="sparam-swatch"
                            />
                          </span>
                        </label>
                      )
                    }
                    const val = getNumParam(node, param.id, param.defaultValue)
                    return (
                      <label key={param.id} className="sparam-slider">
                        <span className="sparam-slider-top">
                          <span className="sparam-lbl">{param.label}</span>
                          <span className="sparam-val">{val.toFixed(param.step >= 1 ? 0 : 2)}</span>
                        </span>
                        <input
                          type="range"
                          min={param.min}
                          max={param.max}
                          step={param.step}
                          value={val}
                          onChange={(e) => updateParam(node.id, param.id, parseFloat(e.target.value))}
                          className="sparam-range"
                        />
                      </label>
                    )
                  })}
                </div>
              )}
            </article>
          )
        })}
      </div>
    </section>
  )
}
