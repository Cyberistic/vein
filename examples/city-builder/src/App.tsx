// VEIN METROPOLIS — Graph-Native 3D City Builder Game UI & Orchestrator.

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  BUILDING_SPECS,
  type BuildingKind,
  type CityState,
  type HarborTheme,
  type InfraKind,
  type ViewMode,
  connectInfra,
  createVeinMetropolis,
  cutInfra,
  demolishBuilding,
  placeBuilding,
  solveCityUtilities,
  upgradeBuilding,
} from './citySim'
import { CityViewport, type ToolMode } from './CityViewport'

const BUILD_PALETTE: { kind: BuildingKind; title: string; badge: string }[] = [
  { kind: 'House', title: 'HOUSE', badge: '$120' },
  { kind: 'PowerPlant', title: 'POWER', badge: '$400' },
  { kind: 'WaterTower', title: 'WATER', badge: '$280' },
  { kind: 'Factory', title: 'FACTORY', badge: '$320' },
  { kind: 'Park', title: 'PARK', badge: '$150' },
  { kind: 'RoadHub', title: 'ROAD HUB', badge: '$80' },
]

export function App() {
  const [city, setCity] = useState<CityState>(() => createVeinMetropolis())
  const [viewMode, setViewMode] = useState<ViewMode>('3d')
  const [harborTheme, setHarborTheme] = useState<HarborTheme>('blood')
  const [tool, setTool] = useState<ToolMode>({ kind: 'select' })
  const [selectedNodeId, setSelectedNodeId] = useState<number | null>(null)
  const [selectedEdgeId, setSelectedEdgeId] = useState<number | null>(null)
  const [wireSourceId, setWireSourceId] = useState<number | null>(null)
  const [wireInfra, setWireInfra] = useState<InfraKind>('PowerLine')
  const [toast, setToast] = useState<string>('Every building is a Vein node. Every road, power line & pipe is a Vein edge.')

  // Live city simulation heartbeat (economy & population growth every 1.8s)
  useEffect(() => {
    const id = window.setInterval(() => {
      setCity((prev) => solveCityUtilities(prev, true))
    }, 1800)
    return () => window.clearInterval(id)
  }, [])

  const handlePlaceAt = useCallback((kind: BuildingKind, x: number, z: number) => {
    setCity((prev) => {
      const res = placeBuilding(prev, kind, x, z)
      if ('error' in res) {
        setToast(res.error)
        return prev
      }
      setSelectedNodeId(res.nodeId)
      setSelectedEdgeId(null)
      setToast(`Placed ${BUILDING_SPECS[kind].shortLabel} (Node #${res.nodeId}) & auto-wired to nearby grid.`)
      return res.state
    })
  }, [])

  const handleWireClick = useCallback(
    (nodeId: number) => {
      if (wireSourceId === null) {
        setWireSourceId(nodeId)
        setToast(`Wiring ${wireInfra} from Node #${nodeId} — click destination building.`)
        return
      }
      setCity((prev) => {
        const res = connectInfra(prev, wireSourceId, nodeId, wireInfra)
        if ('error' in res) {
          setToast(res.error)
          return prev
        }
        setSelectedEdgeId(res.edgeId)
        setToast(`Connected ${wireInfra} Edge #${res.edgeId} (N${wireSourceId} ↔ N${nodeId}).`)
        return res.state
      })
      setWireSourceId(null)
    },
    [wireSourceId, wireInfra],
  )

  const handleCutEdge = useCallback((edgeId: number) => {
    setCity((prev) => {
      const target = prev.edges.find((e) => e.id === edgeId)
      if (!target) return prev
      const next = cutInfra(prev, edgeId)
      setSelectedEdgeId(null)
      const blackoutMsg =
        next.stats.blackoutCount > prev.stats.blackoutCount
          ? ` — BLACKOUT! ${next.stats.blackoutCount} buildings lost power!`
          : ''
      setToast(`Severed ${target.kind} Edge #${edgeId}${blackoutMsg}`)
      return next
    })
  }, [])

  const handleUpgradeNode = useCallback((nodeId: number) => {
    setCity((prev) => {
      const res = upgradeBuilding(prev, nodeId)
      if ('error' in res) {
        setToast(res.error)
        return prev
      }
      const updated = res.state.nodes.find((n) => n.id === nodeId)
      setToast(`Upgraded Node #${nodeId} → ${updated?.kind ?? 'Next Tier'}!`)
      return res.state
    })
  }, [])

  const handleDemolish = useCallback((nodeId: number) => {
    setCity((prev) => demolishBuilding(prev, nodeId))
    setSelectedNodeId(null)
    setToast(`Demolished Node #${nodeId} and pruned incident edges.`)
  }, [])

  const handleToggleBridgePower = useCallback(() => {
    setCity((prev) => {
      if (prev.bridgeEdgeId !== null) {
        const next = cutInfra(prev, prev.bridgeEdgeId)
        setToast(`Severed East Grid Bridge PowerLine — ${next.stats.blackoutCount} buildings plunged into blackout!`)
        return next
      }
      // Reconnect West Substation (#2) -> East Substation (#11)
      const subW = prev.nodes.find((n) => n.label === 'WEST SUBSTATION')
      const subE = prev.nodes.find((n) => n.label === 'EAST GRID SUBSTATION')
      if (!subW || !subE) return prev
      const res = connectInfra(prev, subW.id, subE.id, 'PowerLine')
      if ('error' in res) return prev
      setToast('Restored East Grid Bridge PowerLine — power surging back across East Terraces!')
      return { ...res.state, bridgeEdgeId: res.edgeId }
    })
  }, [])

  const handleReset = useCallback(() => {
    setCity(createVeinMetropolis())
    setSelectedNodeId(null)
    setSelectedEdgeId(null)
    setWireSourceId(null)
    setTool({ kind: 'select' })
    setToast('Reset VEIN METROPOLIS starter city.')
  }, [])

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent): void => {
      if (ev.target instanceof HTMLInputElement || ev.target instanceof HTMLTextAreaElement) return
      if (ev.key === '1') setViewMode('3d')
      else if (ev.key === '2') setViewMode('xray')
      else if (ev.key === '3') setViewMode('blueprint')
      else if (ev.key.toLowerCase() === 'h') setHarborTheme((t) => (t === 'blood' ? 'ocean' : 'blood'))
      else if (ev.key.toLowerCase() === 'x') {
        if (selectedEdgeId !== null) {
          handleCutEdge(selectedEdgeId)
        } else {
          setTool({ kind: 'cut' })
          setWireSourceId(null)
        }
      } else if (ev.key.toLowerCase() === 'u') {
        if (selectedNodeId !== null) {
          handleUpgradeNode(selectedNodeId)
        } else {
          setTool({ kind: 'upgrade' })
          setWireSourceId(null)
        }
      } else if (ev.key === 'Escape') {
        setTool({ kind: 'select' })
        setWireSourceId(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedEdgeId, selectedNodeId, handleCutEdge, handleUpgradeNode])

  const selectedNode = useMemo(
    () => city.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [city.nodes, selectedNodeId],
  )

  const selectedNodeEdges = useMemo(
    () =>
      selectedNodeId === null
        ? []
        : city.edges.filter((e) => e.src === selectedNodeId || e.dst === selectedNodeId),
    [city.edges, selectedNodeId],
  )

  const selectedEdge = useMemo(
    () => city.edges.find((e) => e.id === selectedEdgeId) ?? null,
    [city.edges, selectedEdgeId],
  )

  const { stats } = city

  return (
    <div className="app-shell" data-blackouts={stats.blackoutCount} data-nodes={stats.nodeCount}>
      {/* Top Telemetry & View Switcher Bar */}
      <header className="top-bar">
        <div className="brand-cluster">
          <span className="brand-dot" />
          <div>
            <div className="brand-title">VEIN METROPOLIS</div>
            <div className="brand-sub">GRAPH-NATIVE 3D CITY ENGINE</div>
          </div>
        </div>

        <nav className="view-switcher" aria-label="View Modes">
          <button
            type="button"
            className={`view-btn ${viewMode === '3d' ? 'active' : ''}`}
            onClick={() => setViewMode('3d')}
            data-testid="view-3d"
          >
            <span className="keycap">1</span> 3D CITY
          </button>
          <button
            type="button"
            className={`view-btn ${viewMode === 'xray' ? 'active' : ''}`}
            onClick={() => setViewMode('xray')}
            data-testid="view-xray"
          >
            <span className="keycap">2</span> UTILITY X-RAY
          </button>
          <button
            type="button"
            className={`view-btn ${viewMode === 'blueprint' ? 'active' : ''}`}
            onClick={() => setViewMode('blueprint')}
            data-testid="view-blueprint"
          >
            <span className="keycap">3</span> 2D BLUEPRINT
          </button>
        </nav>

        <div className="telemetry-strip">
          <div className="metric">
            <span className="metric-label">POPULATION</span>
            <span className="metric-val">{stats.population.toLocaleString()}</span>
          </div>
          <div className="metric">
            <span className="metric-label">TREASURY</span>
            <span className="metric-val">
              ${stats.treasury.toLocaleString()}
              <em className={stats.netIncome >= 0 ? 'pos' : 'neg'}>
                {stats.netIncome >= 0 ? ` +$${stats.netIncome}` : ` -$${Math.abs(stats.netIncome)}`}
              </em>
            </span>
          </div>
          <div className="metric">
            <span className="metric-label">POWER</span>
            <span className={`metric-val ${stats.powerDemandMw > stats.powerSupplyMw ? 'warn' : ''}`}>
              {stats.powerDemandMw}/{stats.powerSupplyMw} MW
            </span>
          </div>
          <div className="metric">
            <span className="metric-label">WATER</span>
            <span className={`metric-val ${stats.waterDemand > stats.waterSupply ? 'warn' : ''}`}>
              {stats.waterDemand}/{stats.waterSupply}
            </span>
          </div>
          <div className="metric">
            <span className="metric-label">HAPPY</span>
            <span className="metric-val">{stats.happinessPct}%</span>
          </div>
          <div className="metric">
            <span className="metric-label">VEIN GRAPH</span>
            <span className="metric-val mono">
              {stats.nodeCount}N · {stats.edgeCount}E
            </span>
          </div>
          {stats.blackoutCount > 0 ? (
            <div className="blackout-pill" data-testid="blackout-badge">
              BLACKOUT: {stats.blackoutCount}
            </div>
          ) : (
            <div className="grid-ok-pill">GRID NOMINAL</div>
          )}
        </div>
      </header>

      {/* Main 3D / X-Ray / Blueprint Canvas */}
      <main className="stage">
        <CityViewport
          state={city}
          viewMode={viewMode}
          harborTheme={harborTheme}
          tool={tool}
          selectedNodeId={selectedNodeId}
          selectedEdgeId={selectedEdgeId}
          wireSourceId={wireSourceId}
          onSelectNode={setSelectedNodeId}
          onSelectEdge={setSelectedEdgeId}
          onPlaceAt={handlePlaceAt}
          onWireClick={handleWireClick}
          onCutEdge={handleCutEdge}
          onUpgradeNode={handleUpgradeNode}
        />

        {/* Right Vein Node / Edge Inspector & Quick Actions */}
        <aside className="inspector-panel">
          <div className="panel-section">
            <div className="section-title">SIMULATION CONTROLS</div>
            <div className="quick-row">
              <button
                type="button"
                className={`action-btn ${city.bridgeEdgeId !== null ? 'danger' : 'restore'}`}
                onClick={handleToggleBridgePower}
                data-testid="toggle-bridge-power"
              >
                {city.bridgeEdgeId !== null ? '⚡ CUT EAST BRIDGE' : '⚡ RESTORE BRIDGE'}
              </button>
              <button
                type="button"
                className="action-btn"
                onClick={() => setHarborTheme((t) => (t === 'blood' ? 'ocean' : 'blood'))}
                data-testid="toggle-harbor"
              >
                {harborTheme === 'blood' ? 'BLOOD HARBOR' : 'NIGHT OCEAN'}
              </button>
            </div>
            <button type="button" className="action-btn subtle" onClick={handleReset}>
              RESET VEIN METROPOLIS
            </button>
          </div>

          {selectedNode !== null ? (
            <div className="panel-section" data-testid="node-inspector">
              <div className="section-title">VEIN NODE #{selectedNode.id}</div>
              <div className="node-name">{selectedNode.label}</div>
              <div className="node-meta">
                <span>{selectedNode.kind}</span>
                <span>TIER {selectedNode.level}</span>
                <span>
                  ({selectedNode.x.toFixed(1)}, {selectedNode.z.toFixed(1)})
                </span>
              </div>
              <div className="status-grid">
                <div className={`status-chip ${selectedNode.powered ? 'ok' : 'bad'}`}>
                  POWER: {selectedNode.powered ? 'ONLINE' : 'DARK'}
                </div>
                <div className={`status-chip ${selectedNode.watered ? 'ok' : 'bad'}`}>
                  WATER: {selectedNode.watered ? 'FLOW' : 'DRY'}
                </div>
                <div className={`status-chip ${selectedNode.roadConnected ? 'ok' : 'bad'}`}>
                  ROAD: {selectedNode.roadConnected ? 'LINKED' : 'ISOLATED'}
                </div>
                <div className="status-chip">HAPPY: {selectedNode.happiness}%</div>
              </div>
              {BUILDING_SPECS[selectedNode.kind].basePop > 0 && (
                <div className="pop-line">
                  Residents: <strong>{selectedNode.population}</strong> / {BUILDING_SPECS[selectedNode.kind].maxPop}
                </div>
              )}
              <div className="ports-box">
                <div className="ports-head">CONNECTED VEIN EDGES ({selectedNodeEdges.length})</div>
                <div className="ports-list">
                  {selectedNodeEdges.slice(0, 6).map((e) => (
                    <button
                      key={e.id}
                      type="button"
                      className={`edge-chip ${e.kind.toLowerCase()} ${e.active ? '' : 'dead'}`}
                      onClick={() => handleCutEdge(e.id)}
                      title="Click to sever edge"
                    >
                      E#{e.id} {e.kind} → N{e.src === selectedNode.id ? e.dst : e.src} ✕
                    </button>
                  ))}
                </div>
              </div>
              <div className="quick-row">
                {(selectedNode.kind === 'House' || selectedNode.kind === 'Apartment') && (
                  <button
                    type="button"
                    className="action-btn primary"
                    onClick={() => handleUpgradeNode(selectedNode.id)}
                    data-testid="inspector-upgrade"
                  >
                    ↑ UPGRADE (${BUILDING_SPECS[selectedNode.kind].upgradeCost})
                  </button>
                )}
                <button
                  type="button"
                  className="action-btn danger"
                  onClick={() => handleDemolish(selectedNode.id)}
                >
                  DEMOLISH
                </button>
              </div>
            </div>
          ) : selectedEdge !== null ? (
            <div className="panel-section">
              <div className="section-title">VEIN EDGE #{selectedEdge.id}</div>
              <div className="node-name">{selectedEdge.kind.toUpperCase()}</div>
              <div className="node-meta">
                <span>
                  N{selectedEdge.src} ↔ N{selectedEdge.dst}
                </span>
                <span>{selectedEdge.active ? 'ENERGIZED' : 'INACTIVE'}</span>
              </div>
              <button
                type="button"
                className="action-btn danger"
                onClick={() => handleCutEdge(selectedEdge.id)}
              >
                ✂ SEVER EDGE (X)
              </button>
            </div>
          ) : (
            <div className="panel-section legend-section">
              <div className="section-title">UTILITY HYPERGRAPH LEGEND</div>
              <div className="legend-row">
                <span className="swatch power" /> PowerLine (MW BFS capacity flow)
              </div>
              <div className="legend-row">
                <span className="swatch water" /> WaterPipe (hydraulic pressure BFS)
              </div>
              <div className="legend-row">
                <span className="swatch road" /> Road (commuter traffic vehicles)
              </div>
              <div className="legend-note">
                Right-drag to orbit · Wheel to zoom · Click any building to inspect its Vein Node &amp; ports.
              </div>
            </div>
          )}
        </aside>

        {/* Status Toast */}
        <div className="status-toast" data-testid="status-toast">
          {toast}
        </div>
      </main>

      {/* Bottom Architectural Build & Graph Tool Dock */}
      <footer className="tool-dock">
        <button
          type="button"
          className={`dock-btn ${tool.kind === 'select' ? 'active' : ''}`}
          onClick={() => {
            setTool({ kind: 'select' })
            setWireSourceId(null)
          }}
        >
          SELECT
        </button>

        <div className="dock-sep" />

        {BUILD_PALETTE.map((item) => (
          <button
            key={item.kind}
            type="button"
            className={`dock-btn ${tool.kind === 'build' && tool.building === item.kind ? 'active' : ''}`}
            onClick={() => {
              setTool({ kind: 'build', building: item.kind })
              setWireSourceId(null)
            }}
            data-testid={`build-${item.kind.toLowerCase()}`}
          >
            <span>{item.title}</span>
            <small>{item.badge}</small>
          </button>
        ))}

        <div className="dock-sep" />

        <div className="wire-group">
          {(['PowerLine', 'WaterPipe', 'Road'] as const).map((infra) => (
            <button
              key={infra}
              type="button"
              className={`dock-btn wire-${infra.toLowerCase()} ${
                tool.kind === 'wire' && wireInfra === infra ? 'active' : ''
              }`}
              onClick={() => {
                setWireInfra(infra)
                setTool({ kind: 'wire', infra })
                setWireSourceId(null)
              }}
            >
              +{infra === 'PowerLine' ? 'POWER' : infra === 'WaterPipe' ? 'PIPE' : 'ROAD'}
            </button>
          ))}
        </div>

        <div className="dock-sep" />

        <button
          type="button"
          className={`dock-btn danger-dock ${tool.kind === 'cut' ? 'active' : ''}`}
          onClick={() => {
            setTool({ kind: 'cut' })
            setWireSourceId(null)
          }}
          data-testid="tool-cut"
        >
          ✂ CUT <small>X</small>
        </button>
        <button
          type="button"
          className={`dock-btn ${tool.kind === 'upgrade' ? 'active' : ''}`}
          onClick={() => {
            setTool({ kind: 'upgrade' })
            setWireSourceId(null)
          }}
          data-testid="tool-upgrade"
        >
          ↑ UPGRADE <small>U</small>
        </button>
      </footer>
    </div>
  )
}
