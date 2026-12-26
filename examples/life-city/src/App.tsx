import { useCallback, useEffect, useMemo, useState } from 'react'
import { CityScene3D } from './components/CityScene3D.tsx'
import {
  BUILDING_ORDER,
  BUILDING_SPECS,
  EDGE_COLORS,
  createInitialCity,
  placeBuildingNode,
  setLightingTicks,
  stepCityTick,
  toggleNodeOffline,
  type BuildingKind,
  type CameraMode,
  type CityState,
  type EdgeKind,
  type LightingPreset,
} from './sim/cityGraphSim.ts'

function readCinematicFlag(): boolean {
  if (typeof window === 'undefined') return false
  return new URLSearchParams(window.location.search).get('cinematic') === '1'
}

export function App() {
  const cinematic = useMemo(() => readCinematicFlag(), [])
  const [city, setCity] = useState<CityState>(() => createInitialCity())
  const [cameraMode, setCameraMode] = useState<CameraMode>('city3d')
  const [activeTool, setActiveTool] = useState<BuildingKind | 'inspect'>('home')
  const [lighting, setLighting] = useState<LightingPreset>('night')
  const [hoverInfo, setHoverInfo] = useState<string | null>(null)
  const [wasmReady, setWasmReady] = useState<boolean>(false)
  const [visibleEdges, setVisibleEdges] = useState<Readonly<Record<EdgeKind, boolean>>>({
    power: true,
    water: true,
    goods: true,
    commute: true,
  })

  // Deterministic integer simulation heartbeat (10 Hz -> zero floating-point drift).
  useEffect(() => {
    const id = window.setInterval(() => {
      setCity((prev) => stepCityTick(prev, lighting === 'auto'))
    }, 100)
    return () => window.clearInterval(id)
  }, [lighting])

  // ?cinematic=1 Live City-Building Showcase Choreography:
  // 0.0-1.8s 3D Hero Orbit -> 1.8-4.5s Live Node Placement -> 4.5-6.8s 2D Graph Morph -> 6.8-9.2s Street Explorer + Blackout/Restore
  useEffect(() => {
    if (!cinematic) return
    let timers: number[] = []
    const scheduleShowcase = () => {
      timers.forEach((t) => window.clearTimeout(t))
      timers = []
      setCity(createInitialCity())
      setCameraMode('city3d')
      setLighting('night')

      timers.push(window.setTimeout(() => setCity((p) => placeBuildingNode(p, 'home', 2, 2)), 1800))
      timers.push(window.setTimeout(() => setCity((p) => placeBuildingNode(p, 'clinic', 3, 3)), 2450))
      timers.push(window.setTimeout(() => setCity((p) => placeBuildingNode(p, 'market', -2, 1)), 3100))
      timers.push(window.setTimeout(() => setCity((p) => placeBuildingNode(p, 'solar', 3, -2)), 3750))
      timers.push(window.setTimeout(() => setCity((p) => placeBuildingNode(p, 'factory', -3, -1)), 4250))
      timers.push(window.setTimeout(() => setCameraMode('blueprint'), 4800))
      timers.push(window.setTimeout(() => setCameraMode('street'), 7000))
      timers.push(window.setTimeout(() => setCity((p) => {
        const s = p.nodes.find((n) => n.kind === 'solar')
        return s ? toggleNodeOffline(p, s.id) : p
      }), 7450))
      timers.push(window.setTimeout(() => setCity((p) => {
        const s = p.nodes.find((n) => n.kind === 'solar')
        return s ? toggleNodeOffline(p, s.id) : p
      }), 8350))
    }

    scheduleShowcase()
    const win = window as unknown as { __VEIN_CITY_RESET?: () => void; __VEIN_CITY_READY?: boolean }
    win.__VEIN_CITY_RESET = scheduleShowcase
    win.__VEIN_CITY_READY = true
    const loop = window.setInterval(scheduleShowcase, 10200)
    return () => {
      timers.forEach((t) => window.clearTimeout(t))
      window.clearInterval(loop)
      delete win.__VEIN_CITY_RESET
      win.__VEIN_CITY_READY = false
    }
  }, [cinematic])

  const handlePlace = useCallback((kind: BuildingKind, gx: number, gz: number) => {
    setCity((prev) => placeBuildingNode(prev, kind, gx, gz))
  }, [])

  const handleToggleNode = useCallback((nodeId: number) => {
    setCity((prev) => toggleNodeOffline(prev, nodeId))
  }, [])

  const handleLightingChange = (preset: LightingPreset) => {
    setLighting(preset)
    if (preset !== 'auto') {
      setCity((prev) => setLightingTicks(prev, preset))
    }
  }

  const handleTogglePrimarySolar = () => {
    const solar = city.nodes.find((n) => n.kind === 'solar')
    if (solar) handleToggleNode(solar.id)
  }

  const handleReset = () => {
    setCity(createInitialCity())
    setLighting('night')
  }

  const m = city.metrics
  const timePhase =
    m.timeOfDayTicks < 96
      ? 'Day'
      : m.timeOfDayTicks < 136
        ? 'Sunset'
        : m.timeOfDayTicks < 211
          ? 'Night'
          : 'Dawn'

  return (
    <main className={`city-stage ${cinematic ? 'cinematic-mode' : ''}`}>
      <CityScene3D
        city={city}
        cameraMode={cameraMode}
        activeTool={activeTool}
        visibleEdgeKinds={visibleEdges}
        cinematic={cinematic}
        onPlaceBuilding={handlePlace}
        onToggleNode={handleToggleNode}
        onHoverInfo={setHoverInfo}
        onWasmReady={setWasmReady}
      />

      {!cinematic && (
        <>
          {/* Whisper-quiet editorial serif title + pure-Blood vein-3d.wasm micro badge */}
          <header className="city-title">
            <div className="city-title-row">
              <h1>Vein Living City</h1>
              <span
                className={`wasm3d-micro-badge ${wasmReady ? 'is-ready' : ''}`}
                data-testid="wasm3d-badge"
              >
                <span className="wasm3d-led" />
                vein-3d.wasm · 19.9 KB
              </span>
            </div>
            <p>
              Every building is a typed Vein node · {city.nodes.length} nodes · {city.edges.length} edges ·{' '}
              {city.citizens.length} citizens
            </p>
          </header>

          {/* Compact top-center integer city metrics bar */}
          <div className="metrics-pill" data-testid="city-metrics">
            <span className="metric-item">
              <span className="m-k">POP</span>
              <span className="m-v">{m.population}</span>
            </span>
            <span className="metric-sep" />
            <span className={`metric-item ${m.brownoutCount > 0 ? 'warn' : ''}`}>
              <span className="m-k">PWR</span>
              <span className="m-v">
                {m.powerMw}/{m.powerDemandMw} MW
              </span>
            </span>
            <span className="metric-sep" />
            <span className="metric-item">
              <span className="m-k">H₂O</span>
              <span className="m-v">
                {m.waterMl}/{m.waterDemandMl}
              </span>
            </span>
            <span className="metric-sep" />
            <span className="metric-item">
              <span className="m-k">FOOD</span>
              <span className="m-v">{m.food}</span>
            </span>
            <span className="metric-sep" />
            <span className="metric-item">
              <span className="m-k">CR</span>
              <span className="m-v">{m.credits}</span>
            </span>
            <span className="metric-sep" />
            <span className="metric-item">
              <span className="m-k">HAPPY</span>
              <span className="m-v">{m.happiness}%</span>
            </span>
            <span className="metric-sep" />
            <span className="metric-item">
              <span className="m-k">DAY {m.dayTick}</span>
              <span className="m-v">{timePhase}</span>
            </span>
          </div>

          {/* Top-right view mode + lighting pills */}
          <div className="city-top-right">
            <div className="glass-pill" role="group" aria-label="Camera perspective">
              <button
                type="button"
                className={cameraMode === 'blueprint' ? 'active' : undefined}
                onClick={() => setCameraMode('blueprint')}
              >
                2D Node Map
              </button>
              <button
                type="button"
                className={cameraMode === 'city3d' ? 'active' : undefined}
                onClick={() => setCameraMode('city3d')}
              >
                3D City
              </button>
              <button
                type="button"
                className={cameraMode === 'street' ? 'active' : undefined}
                onClick={() => setCameraMode('street')}
              >
                Street Explorer
              </button>
            </div>
            <div className="glass-pill" role="group" aria-label="Time of day">
              {(['day', 'sunset', 'night', 'auto'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  className={lighting === p ? 'active' : undefined}
                  onClick={() => handleLightingChange(p)}
                >
                  {p === 'day' ? 'Day' : p === 'sunset' ? 'Dusk' : p === 'night' ? 'Night' : 'Cycle'}
                </button>
              ))}
            </div>
          </div>

          {/* Floating live status / hover whisper bar */}
          <div className="status-whisper" data-testid="city-status">
            <span>{hoverInfo ?? city.lastEvent}</span>
            {m.brownoutCount > 0 && (
              <span className="brownout-badge">
                {m.brownoutCount} buildings in brownout
              </span>
            )}
          </div>

          {/* Edge layer legend & toggles floating above dock */}
          <div className="edge-legend-pill">
            {(['power', 'water', 'goods', 'commute'] as const).map((ek) => (
              <button
                key={ek}
                type="button"
                className={`edge-chip ${visibleEdges[ek] ? 'on' : 'off'}`}
                onClick={() => setVisibleEdges((prev) => ({ ...prev, [ek]: !prev[ek] }))}
              >
                <span className="edge-dot" style={{ background: EDGE_COLORS[ek] }} />
                <span>
                  {ek === 'power'
                    ? 'Power'
                    : ek === 'water'
                      ? 'Water'
                      : ek === 'goods'
                        ? 'Goods'
                        : 'Commute'}
                </span>
              </button>
            ))}
            <span className="dock-divider" />
            <button
              type="button"
              className={`edge-chip ${m.onlineSolars < m.totalSolars ? 'alert' : 'on'}`}
              onClick={handleTogglePrimarySolar}
            >
              {m.onlineSolars < m.totalSolars ? 'Restore Solar #1' : 'Blackout Solar #1'}
            </button>
          </div>

          {/* Bottom-center architectural node placement dock */}
          <nav className="city-dock" aria-label="Building node placement">
            <button
              type="button"
              className={`tool-btn ${activeTool === 'inspect' ? 'active' : ''}`}
              onClick={() => setActiveTool('inspect')}
            >
              Inspect
            </button>
            <span className="dock-divider" />
            {BUILDING_ORDER.map((kind) => {
              const sp = BUILDING_SPECS[kind]
              return (
                <button
                  key={kind}
                  type="button"
                  className={`tool-btn ${activeTool === kind ? 'active' : ''}`}
                  onClick={() => setActiveTool(kind)}
                >
                  <span className="tool-swatch" style={{ background: sp.colorHex }} />
                  <span>{sp.label}</span>
                </button>
              )
            })}
            <span className="dock-divider" />
            <button type="button" className="tool-btn reset-btn" onClick={handleReset}>
              Reset
            </button>
          </nav>
        </>
      )}
    </main>
  )
}
