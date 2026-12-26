import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  JEWEL_PALETTE,
  JEWEL_PALETTE_PAPER,
  MarkovCanvas,
  mathStateSymbol,
  type NodePos,
  type VisualStyle,
} from './components/MarkovCanvas.tsx'
import { ScxmlCanvas } from './components/ScxmlCanvas.tsx'
import {
  MARKOV_PRESETS,
  cloneMatrix,
  perturbMatrix,
  updateRowStochastic,
} from './model/markovPresets.ts'
import {
  ROVER_SCXML_CHART,
  ScxmlRuntime,
  type ScxmlStepTrace,
} from './model/scxmlEngine.ts'
import {
  loadMarkovWasm,
  solveMarkovWasm,
  type MarkovSolution,
  type WasmRuntimeHandle,
} from './wasm/markovWasm.ts'

type AppMode = 'markov' | 'scxml'

const MC_STEPS = 20_000
const PARTICLE_COUNT = 2_200

function parseInitialParams(): { readonly cinematic: boolean; readonly initialMode: AppMode } {
  if (typeof window === 'undefined') {
    return { cinematic: false, initialMode: 'markov' }
  }
  const params = new URLSearchParams(window.location.search)
  const cinematic = params.get('cinematic') === '1'
  const initialMode: AppMode = params.get('mode') === 'scxml' ? 'scxml' : 'markov'
  return { cinematic, initialMode }
}

function toTitleCase(raw: string): string {
  return raw
    .toLowerCase()
    .split(' ')
    .map((w) => (w === 'ai' ? 'AI' : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ')
}

export function App() {
  const initial = useMemo(() => parseInitialParams(), [])
  const [mode, setMode] = useState<AppMode>(initial.initialMode)
  const [visualStyle, setVisualStyle] = useState<VisualStyle>('blackboard')
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(!initial.cinematic)

  // --- Blood WASM runtime state ---
  const [wasmStatus, setWasmStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [wasmError, setWasmError] = useState<string | null>(null)
  const [wasmHandle, setWasmHandle] = useState<WasmRuntimeHandle | null>(null)

  // --- Mode 1: Markov Probability Flow state ---
  const [presetIdx, setPresetIdx] = useState<number>(0)
  const preset = MARKOV_PRESETS[presetIdx] ?? MARKOV_PRESETS[0]!
  const [matrix, setMatrix] = useState<Float64Array>(() => cloneMatrix(preset.matrix))
  const [positions, setPositions] = useState<NodePos[]>(() =>
    preset.states.map((s) => ({ x: s.nx, y: s.ny })),
  )
  const [selectedState, setSelectedState] = useState<number>(0)
  const [selectedEdge, setSelectedEdge] = useState<readonly [number, number] | null>(null)
  const [mcSeed, setMcSeed] = useState<bigint>(42n)
  const [solution, setSolution] = useState<MarkovSolution | null>(null)

  // --- Mode 2: SCXML Parallel Statechart state ---
  const scxmlRef = useRef<ScxmlRuntime | null>(null)
  if (scxmlRef.current === null) {
    const rt = new ScxmlRuntime(ROVER_SCXML_CHART)
    if (initial.cinematic && initial.initialMode === 'scxml') {
      rt.sendEvent('START', 80)
      rt.sendEvent('NET_DROP', 80)
    }
    scxmlRef.current = rt
  }
  const [batteryPct, setBatteryPct] = useState<number>(80)
  const [activeStates, setActiveStates] = useState<ReadonlySet<string>>(() =>
    scxmlRef.current!.activeStates(),
  )
  const [scxmlHistory, setScxmlHistory] = useState<readonly ScxmlStepTrace[]>(() =>
    scxmlRef.current!.history(),
  )

  useEffect(() => {
    let cancelled = false
    let ownedHandle: WasmRuntimeHandle | null = null
    loadMarkovWasm('./vein.wasm')
      .then((handle) => {
        if (cancelled) {
          handle.engine.dispose()
          return
        }
        ownedHandle = handle
        setWasmHandle(handle)
        setWasmStatus('ready')
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setWasmStatus('error')
        setWasmError(err instanceof Error ? err.message : String(err))
      })
    return () => {
      cancelled = true
      ownedHandle?.engine.dispose()
    }
  }, [])

  useEffect(() => {
    if (wasmHandle === null) return
    try {
      const sol = solveMarkovWasm(wasmHandle.engine, matrix, preset.states.length, MC_STEPS, mcSeed)
      setSolution(sol)
      setWasmError(null)
    } catch (err: unknown) {
      setWasmError(err instanceof Error ? err.message : String(err))
    }
  }, [wasmHandle, matrix, preset.states.length, mcSeed])

  // Gentle live SCXML choreography when running ?cinematic=1&mode=scxml
  useEffect(() => {
    if (!initial.cinematic || mode !== 'scxml') return
    const script = ['BOOST', 'NET_HEAL', 'SYNC_DONE', 'BRAKE', 'FAULT', 'RESET', 'START', 'NET_DROP'] as const
    let idx = 0
    const timer = window.setInterval(() => {
      const rt = scxmlRef.current
      if (rt === null) return
      const ev = script[idx % script.length]!
      idx += 1
      const tr = rt.sendEvent(ev, 80)
      if (tr !== null) {
        setActiveStates(rt.activeStates())
        setScxmlHistory([...rt.history()])
      }
    }, 2400)
    return () => window.clearInterval(timer)
  }, [initial.cinematic, mode])

  const handleSelectPreset = useCallback((idx: number) => {
    const next = MARKOV_PRESETS[idx]
    if (next === undefined) return
    setPresetIdx(idx)
    setMatrix(cloneMatrix(next.matrix))
    setPositions(next.states.map((s) => ({ x: s.nx, y: s.ny })))
    setSelectedState(0)
    setSelectedEdge(null)
  }, [])

  const handleEdgeSlider = useCallback(
    (row: number, col: number, val: number) => {
      setSelectedState(row)
      setSelectedEdge([row, col])
      setMatrix((prev) => updateRowStochastic(prev, preset.states.length, row, col, val))
    },
    [preset.states.length],
  )

  const handleMoveNode = useCallback((idx: number, nx: number, ny: number) => {
    setPositions((prev) => prev.map((pos, i) => (i === idx ? { x: nx, y: ny } : pos)))
  }, [])

  const handlePerturb = useCallback(() => {
    const nextSeed = Number(mcSeed & 0xffffn) + 17
    setMatrix((prev) => perturbMatrix(prev, preset.states.length, nextSeed))
    setMcSeed((s) => s + 1n)
  }, [mcSeed, preset.states.length])

  const handleResetPreset = useCallback(() => {
    setMatrix(cloneMatrix(preset.matrix))
    setPositions(preset.states.map((s) => ({ x: s.nx, y: s.ny })))
    setSelectedEdge(null)
  }, [preset])

  const handleSendScxmlEvent = useCallback(
    (eventId: string) => {
      const rt = scxmlRef.current
      if (rt === null) return
      const trace = rt.sendEvent(eventId, batteryPct)
      if (trace !== null) {
        setActiveStates(rt.activeStates())
        setScxmlHistory([...rt.history()])
      }
    },
    [batteryPct],
  )

  const handleResetScxml = useCallback(() => {
    const rt = scxmlRef.current
    if (rt === null) return
    rt.reset()
    setActiveStates(rt.activeStates())
    setScxmlHistory([...rt.history()])
  }, [])

  const selectedRowSum = useMemo(() => {
    const n = preset.states.length
    let sum = 0
    for (let c = 0; c < n; c++) {
      sum += matrix[selectedState * n + c] ?? 0
    }
    return sum
  }, [matrix, preset.states.length, selectedState])

  const activeLeafLabels = useMemo(() => {
    return ROVER_SCXML_CHART.states
      .filter((s) => activeStates.has(s.id) && (s.kind === 'atomic' || s.kind === 'final'))
      .map((s) => s.label)
  }, [activeStates])

  const wasmKb = wasmHandle !== null ? `${(wasmHandle.wasmBytes / 1024).toFixed(0)} KB` : '—'
  const jewels = visualStyle === 'paper' ? JEWEL_PALETTE_PAPER : JEWEL_PALETTE

  return (
    <div
      className={`app-shell theme-${visualStyle} ${initial.cinematic ? 'is-cinematic' : ''}`}
      data-cinematic={initial.cinematic ? 'true' : 'false'}
      data-mode={mode}
      data-wasm={wasmStatus}
    >
      {!initial.cinematic && (
        <header className="top-bar">
          <div className="brand">
            <span className="brand-word">Vein</span>
            <span className="brand-sep">·</span>
            <span className="brand-sub">Stochastic Equilibrium</span>
            <span
              className={`wasm-badge status-${wasmStatus}`}
              data-testid="wasm-badge"
              title={
                wasmHandle !== null
                  ? `Blood WASM ABI ${wasmHandle.abiVersionHex} · ${wasmKb} raw`
                  : wasmError ?? 'Loading Blood WebAssembly kernel'
              }
            >
              <span className="wasm-led" />
              {wasmStatus === 'ready' && solution !== null
                ? `Blood Wasm · ${solution.solveMs.toFixed(2)} ms · πP = π`
                : wasmStatus === 'error'
                  ? 'Wasm Error'
                  : 'Booting Wasm…'}
            </span>
          </div>

          <nav className="mode-tabs" aria-label="Explorer Mode">
            <button
              type="button"
              className={`tab-btn ${mode === 'markov' ? 'active' : ''}`}
              onClick={() => setMode('markov')}
              data-testid="mode-markov"
            >
              Markov Flow
            </button>
            <button
              type="button"
              className={`tab-btn ${mode === 'scxml' ? 'active' : ''}`}
              onClick={() => setMode('scxml')}
              data-testid="mode-scxml"
            >
              Parallel Statechart
            </button>
          </nav>

          <div className="top-controls">
            {mode === 'markov' && (
              <div className="preset-pills">
                {MARKOV_PRESETS.map((p, idx) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`pill-btn ${idx === presetIdx ? 'active' : ''}`}
                    onClick={() => handleSelectPreset(idx)}
                  >
                    {toTitleCase(p.name)}
                  </button>
                ))}
              </div>
            )}

            <div className="style-toggle" role="group" aria-label="Surface Theme">
              <button
                type="button"
                className={`mini-btn ${visualStyle === 'blackboard' ? 'active' : ''}`}
                onClick={() => setVisualStyle('blackboard')}
                data-testid="theme-blackboard"
              >
                Obsidian
              </button>
              <button
                type="button"
                className={`mini-btn ${visualStyle === 'paper' ? 'active' : ''}`}
                onClick={() => setVisualStyle('paper')}
                data-testid="theme-paper"
              >
                Paper
              </button>
            </div>

            <button
              type="button"
              className={`pill-btn ${inspectorOpen ? 'active' : ''}`}
              onClick={() => setInspectorOpen((v) => !v)}
              data-testid="toggle-inspector"
            >
              {inspectorOpen ? 'Hide Panel' : 'Inspector'}
            </button>
          </div>
        </header>
      )}

      <main className={`workspace ${inspectorOpen && !initial.cinematic ? '' : 'panel-collapsed'}`}>
        <section className="canvas-pane">
          {mode === 'markov' ? (
            <MarkovCanvas
              states={preset.states}
              positions={positions}
              matrix={matrix}
              solution={solution}
              visualStyle={visualStyle}
              selectedState={selectedState}
              selectedEdge={selectedEdge}
              particleCount={PARTICLE_COUNT}
              cinematic={initial.cinematic}
              presetTitle={preset.name}
              onSelectState={(idx) => {
                setSelectedState(idx)
                setSelectedEdge(null)
              }}
              onSelectEdge={(r, c) => setSelectedEdge([r, c])}
              onMoveNode={handleMoveNode}
            />
          ) : (
            <ScxmlCanvas
              chart={ROVER_SCXML_CHART}
              activeStates={activeStates}
              lastTrace={scxmlHistory[0] ?? null}
              visualStyle={visualStyle}
              batteryPct={batteryPct}
              cinematic={initial.cinematic}
              onSendEvent={handleSendScxmlEvent}
            />
          )}
        </section>

        {inspectorOpen && !initial.cinematic && (
          <aside className="inspector-rail">
            {mode === 'markov' ? (
              <>
                <div className="panel-section">
                  <div className="panel-head">
                    <h2>Equilibrium Solution</h2>
                    <span className="mono-chip">vein_markov_step</span>
                  </div>
                  <p className="panel-caption">{preset.subtitle}</p>
                  {wasmError !== null && <div className="err-banner">{wasmError}</div>}

                  <div className="kpi-grid">
                    <div className="kpi-box">
                      <span className="kpi-label">Solve latency</span>
                      <span className="kpi-val accent">
                        {solution !== null ? `${solution.solveMs.toFixed(3)} ms` : '—'}
                      </span>
                    </div>
                    <div className="kpi-box">
                      <span className="kpi-label">Monte Carlo</span>
                      <span className="kpi-val">{MC_STEPS.toLocaleString()}</span>
                    </div>
                    <div className="kpi-box">
                      <span className="kpi-label">‖πP − π‖₁</span>
                      <span className="kpi-val good">
                        {solution !== null ? solution.l1Residual.toExponential(1) : '—'}
                      </span>
                    </div>
                    <div className="kpi-box">
                      <span className="kpi-label">max |π − π̂|</span>
                      <span className="kpi-val">
                        {solution !== null ? `${(solution.maxMcError * 100).toFixed(2)}%` : '—'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="panel-section">
                  <div className="panel-head">
                    <h2>Stationary πᵢ vs Empirical π̂ᵢ</h2>
                    <button
                      type="button"
                      className="action-link"
                      onClick={() => setMcSeed((s) => s + 137n)}
                    >
                      Re-seed #{mcSeed.toString()}
                    </button>
                  </div>

                  <div className="conv-list">
                    {preset.states.map((st, idx) => {
                      const pi = solution?.stationary[idx] ?? 0
                      const emp = solution?.empirical[idx] ?? 0
                      const accent = jewels[idx % jewels.length] ?? '#58C4DD'
                      const active = idx === selectedState
                      return (
                        <button
                          key={st.id}
                          type="button"
                          className={`conv-row ${active ? 'active' : ''}`}
                          onClick={() => {
                            setSelectedState(idx)
                            setSelectedEdge(null)
                          }}
                        >
                          <div className="conv-meta">
                            <span className="conv-name">
                              <span className="swatch" style={{ background: accent }} />
                              <em className="math-sym">{mathStateSymbol(idx)}</em>
                              <span>{st.label}</span>
                            </span>
                            <span className="conv-nums">
                              {(pi * 100).toFixed(1)}% · π̂ {(emp * 100).toFixed(1)}%
                            </span>
                          </div>
                          <div className="bar-track">
                            <div
                              className="bar-pi"
                              style={{ width: `${Math.min(100, pi * 100 * 1.65)}%`, background: accent }}
                            />
                            <div
                              className="bar-mc-tick"
                              style={{ left: `${Math.min(99, emp * 100 * 1.65)}%` }}
                              title={`Monte Carlo empirical: ${(emp * 100).toFixed(2)}%`}
                            />
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className="panel-section grow-section">
                  <div className="panel-head">
                    <h2>
                      Row <em className="math-sym">P</em>[{mathStateSymbol(selectedState)} → ·]
                    </h2>
                    <span className="mono-chip good">Σ = {selectedRowSum.toFixed(4)}</span>
                  </div>

                  <div className="slider-list">
                    {preset.states.map((dst, col) => {
                      const n = preset.states.length
                      const prob = matrix[selectedState * n + col] ?? 0
                      const piSrc = solution?.stationary[selectedState] ?? 0
                      const flux = piSrc * prob
                      const isFocused =
                        selectedEdge !== null && selectedEdge[0] === selectedState && selectedEdge[1] === col
                      return (
                        <label key={dst.id} className={`edge-slider ${isFocused ? 'focused' : ''}`}>
                          <div className="slider-top">
                            <span>
                              → <em className="math-sym">{mathStateSymbol(col)}</em> {dst.label}
                              {col === selectedState ? ' (self)' : ''}
                            </span>
                            <span className="slider-val">
                              {prob.toFixed(2)} · Φ {(flux * 100).toFixed(1)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={0.96}
                            step={0.01}
                            value={prob}
                            onChange={(e) => handleEdgeSlider(selectedState, col, Number(e.target.value))}
                          />
                        </label>
                      )
                    })}
                  </div>

                  <div className="btn-row">
                    <button type="button" className="ghost-btn" onClick={handlePerturb}>
                      Perturb Row
                    </button>
                    <button type="button" className="ghost-btn" onClick={handleResetPreset}>
                      Reset Preset
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="panel-section">
                  <div className="panel-head">
                    <h2>Active Configuration</h2>
                    <button type="button" className="action-link" onClick={handleResetScxml}>
                      Reset Chart
                    </button>
                  </div>
                  <div className="active-cloud">
                    {activeLeafLabels.map((lbl) => (
                      <span key={lbl} className="active-pill">
                        ● {lbl}
                      </span>
                    ))}
                  </div>

                  <label className="guard-slider">
                    <div className="slider-top">
                      <span>Battery guard</span>
                      <span className={`slider-val ${batteryPct >= 25 ? 'good-text' : 'warn-text'}`}>
                        {batteryPct}% {batteryPct >= 25 ? '(boost ready)' : '(boost locked)'}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={batteryPct}
                      onChange={(e) => setBatteryPct(Number(e.target.value))}
                    />
                  </label>
                </div>

                <div className="panel-section">
                  <div className="panel-head">
                    <h2>Event Triggers</h2>
                    <span className="mono-chip">SCXML LCA</span>
                  </div>
                  <div className="event-grid">
                    {ROVER_SCXML_CHART.events.map((ev) => {
                      const enabled = scxmlRef.current?.canFireEvent(ev.id, batteryPct) ?? false
                      return (
                        <button
                          key={ev.id}
                          type="button"
                          disabled={!enabled}
                          className={`ev-btn group-${ev.group} ${enabled ? 'enabled' : ''}`}
                          onClick={() => handleSendScxmlEvent(ev.id)}
                        >
                          {ev.label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className="panel-section grow-section">
                  <div className="panel-head">
                    <h2>LCA Exit → Entry Trace</h2>
                    <span className="mono-chip">{scxmlHistory.length} steps</span>
                  </div>
                  <div className="trace-log">
                    {scxmlHistory.map((step) => (
                      <div key={`${step.step}-${step.event}`} className="trace-item">
                        <div className="trace-header">
                          <span className="trace-step">#{step.step}</span>
                          <span className="trace-ev">{step.event}</span>
                          <span className="trace-lca">LCA: {step.lcaId}</span>
                        </div>
                        <div className="trace-actions">
                          {step.actions.map((act, ai) => (
                            <div key={ai} className={`act-line act-${act.kind}`}>
                              <span className="act-tag">{act.kind}</span>
                              <span className="act-detail">{act.detail}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </aside>
        )}
      </main>
    </div>
  )
}
