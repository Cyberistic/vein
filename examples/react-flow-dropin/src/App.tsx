import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  VeinFlow,
  VeinProvider,
  setEdgeDirection,
  useVeinViewport,
  type VeinArrowheadKind,
  type VeinBackgroundVariant,
  type VeinConnection,
  type VeinEdge,
  type VeinEdgeChange,
  type VeinEdgeDirection,
  type VeinFlowRendererStats,
  type VeinFlowTheme,
  type VeinNode,
  type VeinNodeChange,
  type VeinPortalBreadcrumbItem,
  type VeinWireTie,
} from '../../../js/react/src/index.ts'
import {
  generateScene,
  type DropinNodeData,
  type ScalePreset,
  type ShapeMode,
} from './generateGraph.ts'
import { MigrationDiffDrawer } from './MigrationDiffDrawer.tsx'

type WireDriverId = 'bezier' | 'round-taxi' | 'physics-rope' | 'organic-vine' | 'art-draw'

const SCALE_PRESETS: readonly ScalePreset[] = [25, 1000, 25000, 100000]
const WIRE_DRIVERS: readonly { readonly id: WireDriverId; readonly label: string }[] = [
  { id: 'bezier', label: 'Bezier' },
  { id: 'round-taxi', label: 'Round-Taxi' },
  { id: 'physics-rope', label: 'Rope' },
  { id: 'organic-vine', label: 'Vine' },
  { id: 'art-draw', label: 'Art Ink' },
]

function formatScale(n: ScalePreset): string {
  return n === 100000 ? '100K' : n === 25000 ? '25K' : n === 1000 ? '1K' : 'Portal'
}

function readInitialQuery(): {
  readonly scale: ScalePreset
  readonly cinematic: boolean
  readonly portalZoom: boolean
  readonly wire: WireDriverId
} {
  if (typeof window === 'undefined') {
    return { scale: 25, cinematic: false, portalZoom: false, wire: 'bezier' }
  }
  const params = new URLSearchParams(window.location.search)
  const rawScale = Number(params.get('scale'))
  const scale: ScalePreset =
    rawScale === 100000 ? 100000 : rawScale === 25000 ? 25000 : rawScale === 1000 ? 1000 : 25
  const rawWire = params.get('wire')
  const wire: WireDriverId =
    rawWire === 'round-taxi' ||
    rawWire === 'physics-rope' ||
    rawWire === 'organic-vine' ||
    rawWire === 'art-draw'
      ? rawWire
      : 'bezier'
  return {
    scale,
    cinematic: params.get('cinematic') === '1',
    portalZoom: params.get('portal') === 'zoom',
    wire,
  }
}

interface WorkspaceProps {
  readonly scale: ScalePreset
  readonly shapeMode: ShapeMode
  readonly theme: VeinFlowTheme
  readonly background: VeinBackgroundVariant
  readonly wireDriver: WireDriverId
  readonly mode3d: boolean
  readonly diffOpen: boolean
  readonly cinematic: boolean
  readonly initialPortalZoom: boolean
  readonly onSelectScale: (s: ScalePreset) => void
  readonly onSelectTheme: (t: VeinFlowTheme) => void
  readonly onSelectWire: (w: WireDriverId) => void
  readonly onToggle3d: () => void
  readonly onToggleDiff: () => void
}

function DropinWorkspace({
  scale,
  shapeMode,
  theme,
  background,
  wireDriver,
  mode3d,
  diffOpen,
  cinematic,
  initialPortalZoom,
  onSelectScale,
  onSelectTheme,
  onSelectWire,
  onToggle3d,
  onToggleDiff,
}: WorkspaceProps) {
  const { viewport, setViewport } = useVeinViewport()
  const [gain, setGain] = useState<number>(1.45)
  const [threshold, setThreshold] = useState<number>(0.65)
  const [portalZoomed, setPortalZoomed] = useState<boolean>(initialPortalZoom)
  const [portalCrumbs, setPortalCrumbs] = useState<readonly VeinPortalBreadcrumbItem[]>([])
  const [selectionMode, setSelectionMode] = useState<'marquee' | 'pan'>('marquee')
  const [defaultArrowhead, setDefaultArrowhead] = useState<VeinArrowheadKind>('arrow')
  const [showTagLinks, setShowTagLinks] = useState<boolean>(false)
  const [activeTag, setActiveTag] = useState<string | null>(null)
  const [ties, setTies] = useState<readonly VeinWireTie[]>([
    { id: 'tie-bus', x: 785, y: 292, radius: 13, edgeIds: ['e-4', 'e-5'] },
  ])

  const generated = useMemo(
    () => generateScene(scale, shapeMode, theme, { gain, threshold }),
    [scale, shapeMode, theme, gain, threshold],
  )

  const [nodes, setNodes] = useState<readonly VeinNode<DropinNodeData>[]>(generated.nodes)
  const [edges, setEdges] = useState<readonly VeinEdge[]>(generated.edges)
  const [stats, setStats] = useState<VeinFlowRendererStats>({
    activeRenderer: scale >= 250 ? 'webgl2' : 'svg',
    totalNodes: generated.nodes.length,
    visibleNodes: generated.nodes.length,
    edgeCount: generated.edges.length,
    leasedDomNodes: 0,
    drawMs: 0,
    gpuUploadMs: 0,
  })
  const [fps, setFps] = useState<number>(60)
  const [totalDomCount, setTotalDomCount] = useState<number>(0)

  const prevScaleRef = useRef<ScalePreset | null>(null)
  useEffect(() => {
    setNodes(generated.nodes)
    setEdges(generated.edges)
    if (prevScaleRef.current !== scale) {
      const isInitial = prevScaleRef.current === null
      prevScaleRef.current = scale
      const wantPortal = isInitial && initialPortalZoom && scale === 25
      setPortalZoomed(wantPortal)
      const targetVp = wantPortal ? generated.portalZoomViewport : generated.fitViewport
      setViewport((prev) => ({
        ...prev,
        x: targetVp.x ?? prev.x,
        y: targetVp.y ?? prev.y,
        zoom: targetVp.zoom ?? prev.zoom,
      }))
    }
  }, [generated, scale, initialPortalZoom, setViewport])

  useEffect(() => {
    let rafId = 0
    let frames = 0
    let lastSample = performance.now()
    const tick = (now: number): void => {
      frames += 1
      const elapsed = now - lastSample
      if (elapsed >= 250) {
        setFps(Math.min(240, Math.round((frames * 1000) / elapsed)))
        setTotalDomCount(document.getElementsByTagName('*').length)
        frames = 0
        lastSample = now
      }
      rafId = requestAnimationFrame(tick)
    }
    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [])

  const handleNodesChange = useCallback((changes: readonly VeinNodeChange[]) => {
    setNodes((prev) => {
      let next: VeinNode<DropinNodeData>[] | null = null
      for (const ch of changes) {
        if (ch.type === 'position') {
          const idx = prev.findIndex((n) => n.id === ch.id)
          if (idx >= 0) {
            if (next === null) next = prev.slice()
            const target = next[idx]!
            next[idx] = { ...target, position: ch.position, dragging: ch.dragging }
          }
        } else if (ch.type === 'select') {
          const idx = prev.findIndex((n) => n.id === ch.id)
          if (idx >= 0) {
            if (next === null) next = prev.slice()
            const target = next[idx]!
            next[idx] = { ...target, selected: ch.selected }
          }
        } else if (ch.type === 'remove') {
          next = (next ?? prev).filter((n) => n.id !== ch.id)
        }
      }
      return next ?? prev
    })
  }, [])

  const handleEdgesChange = useCallback((changes: readonly VeinEdgeChange[]) => {
    setEdges((prev) => {
      let next: VeinEdge[] | null = null
      for (const ch of changes) {
        if (ch.type === 'select') {
          const idx = prev.findIndex((e) => e.id === ch.id)
          if (idx >= 0) {
            if (next === null) next = prev.slice()
            next[idx] = { ...next[idx]!, selected: ch.selected }
          }
        } else if (ch.type === 'remove') {
          next = (next ?? prev).filter((e) => e.id !== ch.id)
        }
      }
      return next ?? prev
    })
  }, [])

  const handleGraphChange = useCallback(
    (next: { readonly nodes: readonly VeinNode<DropinNodeData>[]; readonly edges: readonly VeinEdge[] }) => {
      setNodes(next.nodes)
      setEdges(next.edges)
    },
    [],
  )

  const handleConnect = useCallback(
    (conn: VeinConnection) => {
      setEdges((prev) => [
        ...prev,
        {
          id: `e-user-${conn.source}-${conn.target}-${prev.length}`,
          source: conn.source,
          target: conn.target,
          sourceHandle: conn.sourceHandle,
          targetHandle: conn.targetHandle,
          direction: 'directed',
          arrowheadStart: 'none',
          arrowheadEnd: defaultArrowhead === 'none' ? 'arrow' : defaultArrowhead,
          animated: true,
          selected: true,
        },
      ])
    },
    [defaultArrowhead],
  )

  const selectedEdges = useMemo(() => edges.filter((e) => e.selected), [edges])
  const selectedNodeCount = useMemo(() => nodes.filter((n) => n.selected).length, [nodes])

  const applyDirectionToSelectedEdges = useCallback(
    (dir: VeinEdgeDirection) => {
      setEdges((prev) =>
        prev.map((e) =>
          e.selected ? setEdgeDirection(e, dir, defaultArrowhead === 'none' ? 'arrow' : defaultArrowhead) : e,
        ),
      )
    },
    [defaultArrowhead],
  )

  const applyGlyphToSelectedEdges = useCallback((glyph: VeinArrowheadKind) => {
    setDefaultArrowhead(glyph)
    setEdges((prev) =>
      prev.map((e) => {
        if (!e.selected) return e
        if (glyph === 'none') return setEdgeDirection(e, 'undirected', 'none')
        return setEdgeDirection(e, e.direction ?? 'directed', glyph)
      }),
    )
  }, [])

  const handleTogglePortalZoom = useCallback(() => {
    setPortalZoomed((prev) => {
      const next = !prev
      const target = next ? generated.portalZoomViewport : generated.fitViewport
      setViewport((vp) => ({
        ...vp,
        x: target.x ?? vp.x,
        y: target.y ?? vp.y,
        zoom: target.zoom ?? vp.zoom,
      }))
      return next
    })
  }, [generated, setViewport])

  const defaultShape = shapeMode === 'mixed' ? 'rounded' : shapeMode
  const isWebgl2 = stats.activeRenderer === 'webgl2'
  const isPaper = theme === 'manim-paper'
  const activeTies = wireDriver === 'physics-rope' && scale === 25 ? ties : []

  return (
    <div
      className={`dropin-shell ${isPaper ? 'is-paper' : 'is-blackboard'} ${cinematic ? 'is-cinematic' : ''}`}
      data-scale={scale}
      data-theme={theme}
      data-wire={wireDriver}
      data-portal-depth={portalCrumbs.length}
      data-zoom={viewport.zoom.toFixed(2)}
    >
      <VeinFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={handleNodesChange}
        onEdgesChange={handleEdgesChange}
        onGraphChange={handleGraphChange}
        onConnect={handleConnect}
        selectionMode={scale === 25 ? selectionMode : 'pan'}
        defaultArrowhead={defaultArrowhead}
        showVirtualTagLinks={showTagLinks}
        activeTag={activeTag}
        onTagSelect={setActiveTag}
        theme={theme}
        background={background}
        defaultConnectionDriver={wireDriver}
        ties={activeTies}
        onTiesChange={setTies}
        portalZoomThreshold={1.35}
        onPortalChange={setPortalCrumbs}
        mode={mode3d ? '3d' : '2d'}
        renderer="auto"
        defaultShape={defaultShape}
        maxDomLeases={32}
        onRendererStats={setStats}
      />

      {!cinematic && (
        <>
          {/* Whisper-quiet Manim editorial title & live telemetry top-left */}
          <header className="editorial-title">
            <div className="editorial-brand">
              <span className="brand-word">Vein</span>
              <span className="brand-dot">·</span>
              <span className="brand-sub">React Drop-In &amp; Portal Zoom</span>
            </div>
            <div className="editorial-stats">
              <span className={`renderer-pill ${isWebgl2 ? 'is-gpu' : 'is-svg'}`} data-testid="renderer-badge">
                {isWebgl2 ? 'WebGL2 SDF' : 'SVG Vector'}
              </span>
              <span data-testid="hud-nodes">
                {stats.visibleNodes.toLocaleString()}/{stats.totalNodes.toLocaleString()} nodes
              </span>
              <span data-testid="hud-zoom">zoom {viewport.zoom.toFixed(2)}×</span>
              <span data-testid="hud-dom">
                DOM {totalDomCount} ({stats.leasedDomNodes}/32)
              </span>
              <span data-testid="hud-fps">{fps} fps</span>
            </div>
          </header>

          {/* Live Cascading Portal Signal Panel (top-right when on Portal scene) */}
          {scale === 25 && (
            <aside className="signal-pill" aria-label="Live Portal Signal Parameters">
              <div className="signal-head">
                <span className="signal-kicker">LIVE SIGNAL CASCADE</span>
                <span className={`signal-status ${generated.passed ? 'is-pass' : 'is-hold'}`} data-testid="signal-status">
                  y = {generated.energy.toFixed(2)} · {generated.passed ? 'DISPATCH' : 'HOLD'}
                </span>
              </div>
              <label className="signal-slider">
                <span>Gain α</span>
                <input
                  type="range"
                  min={0.4}
                  max={2.2}
                  step={0.05}
                  value={gain}
                  data-testid="gain-slider"
                  onChange={(e) => setGain(Number(e.target.value))}
                />
                <strong>{gain.toFixed(2)}×</strong>
              </label>
              <label className="signal-slider">
                <span>Threshold τ</span>
                <input
                  type="range"
                  min={0.3}
                  max={0.92}
                  step={0.02}
                  value={threshold}
                  data-testid="threshold-slider"
                  onChange={(e) => setThreshold(Number(e.target.value))}
                />
                <strong>{threshold.toFixed(2)}</strong>
              </label>
            </aside>
          )}

          {/* Compact floating Manim bottom glass dock */}
          <nav className="floating-dock" aria-label="Scale, Wire Driver, and Surface Controls">
            {SCALE_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                data-testid={`scale-${preset}`}
                className={`dock-btn ${scale === preset ? 'is-active' : ''}`}
                onClick={() => onSelectScale(preset)}
              >
                {formatScale(preset)}
              </button>
            ))}

            <span className="dock-sep" />

            {WIRE_DRIVERS.map((drv) => (
              <button
                key={drv.id}
                type="button"
                data-testid={`wire-${drv.id}`}
                className={`dock-btn ${wireDriver === drv.id ? 'is-active' : ''}`}
                onClick={() => onSelectWire(drv.id)}
              >
                {drv.label}
              </button>
            ))}

            <span className="dock-sep" />

            {scale === 25 && (
              <>
                <button
                  type="button"
                  data-testid="toggle-select-mode"
                  className={`dock-btn ${selectionMode === 'marquee' ? 'is-active' : ''}`}
                  onClick={() => setSelectionMode((m) => (m === 'marquee' ? 'pan' : 'marquee'))}
                  title="Drag empty canvas to draw blue marquee box (Space+Drag pans) · Shift/Ctrl+Click multi-selects · Ctrl+C/V copies nodes+edges · Ctrl+Z undoes"
                >
                  {selectionMode === 'marquee'
                    ? selectedNodeCount > 0
                      ? `Box (${selectedNodeCount})`
                      : 'Box Select'
                    : 'Pan'}
                </button>
                <button
                  type="button"
                  data-testid="toggle-tag-links"
                  className={`dock-btn ${showTagLinks || activeTag ? 'is-active is-gold' : ''}`}
                  onClick={() => setShowTagLinks((v) => !v)}
                  title="Show virtual sightlines between KiCad-style output & input Tag Portals"
                >
                  {activeTag ? `Tag: ${activeTag}` : 'Tag Links'}
                </button>
              </>
            )}

            {selectedEdges.length > 0 && (
              <>
                <span className="dock-sep" />
                <button
                  type="button"
                  data-testid="edge-dir-directed"
                  className={`dock-btn ${selectedEdges[0]?.direction !== 'undirected' && selectedEdges[0]?.direction !== 'bidirectional' ? 'is-active' : ''}`}
                  onClick={() => applyDirectionToSelectedEdges('directed')}
                  title="Directed edge (V-arrow at target)"
                >
                  →
                </button>
                <button
                  type="button"
                  data-testid="edge-dir-undirected"
                  className={`dock-btn ${selectedEdges[0]?.direction === 'undirected' ? 'is-active' : ''}`}
                  onClick={() => applyDirectionToSelectedEdges('undirected')}
                  title="Undirected edge (no arrowheads)"
                >
                  —
                </button>
                <button
                  type="button"
                  data-testid="edge-dir-bidirectional"
                  className={`dock-btn ${selectedEdges[0]?.direction === 'bidirectional' ? 'is-active' : ''}`}
                  onClick={() => applyDirectionToSelectedEdges('bidirectional')}
                  title="Bidirectional edge (V-arrows both ends)"
                >
                  ↔
                </button>
                <button
                  type="button"
                  data-testid="edge-glyph-cycle"
                  className="dock-btn"
                  onClick={() => {
                    const order: readonly VeinArrowheadKind[] = ['arrow', 'triangle', 'diamond', 'dot']
                    const next = order[(order.indexOf(defaultArrowhead) + 1) % order.length]!
                    applyGlyphToSelectedEdges(next)
                  }}
                  title="Cycle arrowhead glyph (V-Chevron / Triangle / Diamond / Dot)"
                >
                  Head: {defaultArrowhead}
                </button>
              </>
            )}

            <span className="dock-sep" />

            {scale === 25 && (
              <button
                type="button"
                data-testid="toggle-portal-zoom"
                className={`dock-btn ${portalZoomed || viewport.zoom >= 1.35 ? 'is-active is-gold' : 'is-gold'}`}
                onClick={handleTogglePortalZoom}
              >
                {portalZoomed ? 'Fit Root' : 'Zoom Portal'}
              </button>
            )}

            <button
              type="button"
              data-testid="toggle-3d"
              className={`dock-btn ${mode3d ? 'is-active' : ''}`}
              onClick={onToggle3d}
            >
              {mode3d ? '3D' : '2D'}
            </button>

            <button
              type="button"
              data-testid="toggle-theme"
              className="dock-btn"
              onClick={() => onSelectTheme(isPaper ? 'manim' : 'manim-paper')}
            >
              {isPaper ? 'Blackboard' : 'Paper'}
            </button>

            <button
              type="button"
              data-testid="toggle-diff"
              className={`dock-btn ${diffOpen ? 'is-active is-gold' : ''}`}
              onClick={onToggleDiff}
            >
              10-Line API
            </button>
          </nav>

          {diffOpen && <MigrationDiffDrawer onClose={onToggleDiff} />}
        </>
      )}
    </div>
  )
}

export function App() {
  const initial = useMemo(() => readInitialQuery(), [])
  const [scale, setScale] = useState<ScalePreset>(initial.scale)
  const [shapeMode] = useState<ShapeMode>('mixed')
  const [theme, setTheme] = useState<VeinFlowTheme>('manim')
  const [background] = useState<VeinBackgroundVariant>('dots')
  const [wireDriver, setWireDriver] = useState<WireDriverId>(initial.wire)
  const [mode3d, setMode3d] = useState<boolean>(false)
  const [diffOpen, setDiffOpen] = useState<boolean>(false)

  return (
    <VeinProvider initialViewport={{ x: 40, y: 80, zoom: 0.96 }}>
      <DropinWorkspace
        scale={scale}
        shapeMode={shapeMode}
        theme={theme}
        background={background}
        wireDriver={wireDriver}
        mode3d={mode3d}
        diffOpen={diffOpen}
        cinematic={initial.cinematic}
        initialPortalZoom={initial.portalZoom}
        onSelectScale={setScale}
        onSelectTheme={setTheme}
        onSelectWire={setWireDriver}
        onToggle3d={() => setMode3d((v) => !v)}
        onToggleDiff={() => setDiffOpen((v) => !v)}
      />
    </VeinProvider>
  )
}
