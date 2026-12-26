// VEIN // Reactive Portal Workflow — Live Subgraphs-Within-Borders, van Wijk Portal Dive & Reactive Execution.
// Leica Smoked-Obsidian / Manim craft backed by freestanding Blood `vein.wasm`.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { WorkflowCanvas } from './components/WorkflowCanvas.tsx'
import {
  DEFAULT_MACRO_NODES,
  evaluateWorkflow,
  MACRO_EDGES,
  QUERY_PRESETS,
  type MacroNodeRect,
  type QueryPresetId,
  type SubgraphId,
  type WireDriverMode,
  type WorkflowParams,
  type WorkflowTheme,
} from './model/workflowEngine.ts'
import {
  layoutWorkflowWasm,
  loadWorkflowWasm,
  type WorkflowWasmHandle,
} from './wasm/workflowWasm.ts'

function readQueryFlags(): { readonly cinematic: boolean; readonly initialDive: SubgraphId | null } {
  if (typeof window === 'undefined') return { cinematic: false, initialDive: null }
  const q = new URLSearchParams(window.location.search)
  const cinematic = q.get('cinematic') === '1'
  const dive = q.get('dive')
  const initialDive: SubgraphId | null =
    dive === 'rag' || dive === 'rag-retrieval'
      ? 'rag-retrieval'
      : dive === 'router' || dive === 'llm-router'
        ? 'llm-router'
        : null
  return { cinematic, initialDive }
}

export function App(): React.JSX.Element {
  const initialFlags = useMemo(() => readQueryFlags(), [])
  const [cinematic] = useState<boolean>(initialFlags.cinematic)
  const [theme, setTheme] = useState<WorkflowTheme>('blackboard')
  const [wireMode, setWireMode] = useState<WireDriverMode>('bezier')
  const [tieActive, setTieActive] = useState<boolean>(false)
  const [divedSubgraph, setDivedSubgraph] = useState<SubgraphId | null>(initialFlags.initialDive)
  const [nodes, setNodes] = useState<readonly MacroNodeRect[]>(DEFAULT_MACRO_NODES)
  const [params, setParams] = useState<WorkflowParams>({
    queryId: 'pcb',
    temperature: 0.25,
    topK: 6,
    threshold: 0.78,
  })
  const [pulseVersion, setPulseVersion] = useState<number>(1)
  const [fitTrigger, setFitTrigger] = useState<number>(0)

  const [wasmStatus, setWasmStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [wasmHandle, setWasmHandle] = useState<WorkflowWasmHandle | null>(null)
  const [wasmMs, setWasmMs] = useState<number>(0)
  const routeMsRef = useRef<number>(0)

  useEffect(() => {
    let cancelled = false
    let owned: WorkflowWasmHandle | null = null
    loadWorkflowWasm('./vein.wasm')
      .then((handle) => {
        if (cancelled) {
          handle.engine.dispose()
          return
        }
        owned = handle
        setWasmHandle(handle)
        setWasmStatus('ready')
      })
      .catch(() => {
        if (!cancelled) setWasmStatus('error')
      })
    return () => {
      cancelled = true
      owned?.engine.dispose()
    }
  }, [])

  // Frameless ?cinematic=1 3-Level Nested Portal Dive & Live Value-Cascade Choreography:
  // 0.0-1.6s Level 0 -> 1.6-3.5s Dive Level 1 (RAG Retrieval) -> 3.5-5.6s Dive Level 2 (HNSW Engine inside Vector Search)
  // + mutate topK=11 -> 5.6-7.5s Ascend to Level 0 & watch ripple -> 7.5-9.4s Tighten threshold & flip branch!
  useEffect(() => {
    if (!cinematic || initialFlags.initialDive !== null) return
    let timers: number[] = []
    const schedule = () => {
      timers.forEach((t) => window.clearTimeout(t))
      timers = []
      setDivedSubgraph(null)
      setParams({ queryId: 'pcb', temperature: 0.25, topK: 5, threshold: 0.78 })
      setPulseVersion((v) => v + 1)

      timers.push(window.setTimeout(() => {
        setDivedSubgraph('rag-retrieval')
        setPulseVersion((v) => v + 1)
      }, 1550))
      timers.push(window.setTimeout(() => {
        setDivedSubgraph('hnsw-engine')
        setPulseVersion((v) => v + 1)
      }, 3450))
      timers.push(window.setTimeout(() => {
        setParams((prev) => ({ ...prev, topK: 11, temperature: 0.10 }))
        setPulseVersion((v) => v + 1)
      }, 4750))
      timers.push(window.setTimeout(() => {
        setDivedSubgraph(null)
        setPulseVersion((v) => v + 1)
      }, 5900))
      timers.push(window.setTimeout(() => {
        setParams((prev) => ({ ...prev, threshold: 0.94 }))
        setPulseVersion((v) => v + 1)
      }, 7550))
    }

    schedule()
    const win = window as unknown as { __VEIN_PORTAL_READY?: boolean; __VEIN_PORTAL_RESET?: () => void }
    win.__VEIN_PORTAL_RESET = schedule
    win.__VEIN_PORTAL_READY = true
    const loop = window.setInterval(schedule, 10200)
    return () => {
      timers.forEach((t) => window.clearTimeout(t))
      window.clearInterval(loop)
      delete win.__VEIN_PORTAL_RESET
      win.__VEIN_PORTAL_READY = false
    }
  }, [cinematic, initialFlags.initialDive])

  // Keyboard shortcuts: Escape ascends from subgraph, R runs pulse, F fits view, B toggles Blackboard/Paper
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.target instanceof HTMLInputElement) return
      if (ev.key === 'Escape') setDivedSubgraph(null)
      else if (ev.key === 'r' || ev.key === 'R') setPulseVersion((v) => v + 1)
      else if (ev.key === 'f' || ev.key === 'F') {
        setDivedSubgraph(null)
        setFitTrigger((v) => v + 1)
      } else if (ev.key === 'b' || ev.key === 'B') {
        setTheme((t) => (t === 'blackboard' ? 'paper' : 'blackboard'))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const evalResult = useMemo(() => evaluateWorkflow(params), [params])

  const handleParamsChange = useCallback((patch: Partial<WorkflowParams>) => {
    setParams((prev) => ({ ...prev, ...patch }))
    setPulseVersion((v) => v + 1)
  }, [])

  const handleSelectQuery = useCallback((queryId: QueryPresetId) => {
    setParams((prev) => ({ ...prev, queryId }))
    setPulseVersion((v) => v + 1)
  }, [])

  const handleCycleQuery = useCallback(() => {
    setParams((prev) => {
      const idx = QUERY_PRESETS.findIndex((q) => q.id === prev.queryId)
      const next = QUERY_PRESETS[(idx + 1) % QUERY_PRESETS.length]!
      return { ...prev, queryId: next.id }
    })
    setPulseVersion((v) => v + 1)
  }, [])

  const handleAutoLayout = useCallback(() => {
    if (wasmHandle === null) return
    const idToIdx = new Map(nodes.map((n, i) => [n.id, i]))
    const edges = MACRO_EDGES.map((e) => [idToIdx.get(e.from) ?? 0, idToIdx.get(e.to) ?? 0] as const)
    const out = layoutWorkflowWasm(
      wasmHandle.engine,
      nodes.map((n) => n.w),
      nodes.map((n) => n.h),
      edges,
    )
    setWasmMs(out.ms)
    // Blood WASM layered layout is top-to-bottom; transpose into left-to-right reactive flow
    const nextNodes = nodes.map((n, i) => ({
      ...n,
      x: Math.round((out.ys[i] ?? n.y) * 1.15 + 64),
      y: Math.round((out.xs[i] ?? n.x) * 0.72 + 120),
    }))
    setNodes(nextNodes)
    setDivedSubgraph(null)
    setFitTrigger((v) => v + 1)
    setPulseVersion((v) => v + 1)
  }, [nodes, wasmHandle])

  const handleRouteTiming = useCallback((ms: number) => {
    if (Math.abs(ms - routeMsRef.current) > 0.05) {
      routeMsRef.current = ms
      setWasmMs(ms)
    }
  }, [])

  return (
    <div
      className={`studio-shell theme-${theme} ${cinematic ? 'is-cinematic' : ''}`}
      data-cinematic={cinematic ? 'true' : 'false'}
      data-dived={divedSubgraph ?? 'root'}
    >
      {/* Full-bleed Smoked-Obsidian Vector Portal Workflow Canvas */}
      <WorkflowCanvas
        nodes={nodes}
        evalResult={evalResult}
        params={params}
        theme={theme}
        wireMode={wireMode}
        tieActive={tieActive}
        divedSubgraph={divedSubgraph}
        pulseVersion={pulseVersion}
        fitTrigger={fitTrigger}
        wasmHandle={wasmHandle}
        onNodesChange={setNodes}
        onParamsChange={handleParamsChange}
        onCycleQuery={handleCycleQuery}
        onDiveSubgraph={setDivedSubgraph}
        onSnipTie={() => setTieActive(false)}
        onRouteTiming={handleRouteTiming}
      />

      {/* Whisper-Quiet Top-Left Editorial Title & Portal Breadcrumb */}
      {!cinematic && (
        <header className="float-top-left">
          <div className="title-row">
            <h1>
              <em>Vein</em> · Reactive Portal Workflow
            </h1>
            <nav className="breadcrumb" aria-label="Subgraph portal breadcrumb" data-testid="portal-breadcrumb">
              <button
                type="button"
                className={`crumb ${divedSubgraph === null ? 'active' : ''}`}
                onClick={() => setDivedSubgraph(null)}
              >
                Root
              </button>
              {divedSubgraph !== null && (
                <>
                  <span className="crumb-sep">›</span>
                  <span className="crumb active">
                    {divedSubgraph === 'llm-router' ? 'LLM Router' : 'RAG Retrieval'}
                  </span>
                </>
              )}
            </nav>
          </div>
          <p className="subtitle">
            Zoom directly into any smoked-glass subgraph portal or click <em>Dive In</em> — scrub <em>T</em>, <em>top_k</em>, or <em>τ</em> to ripple live changes downstream.
          </p>
        </header>
      )}

      {/* Whisper-Quiet Top-Right Theme & Blood WASM Pill */}
      {!cinematic && (
        <div className="float-top-right">
          <div className="glass-pill">
            <button
              type="button"
              data-theme="blackboard"
              className={`pill-btn ${theme === 'blackboard' ? 'active' : ''}`}
              onClick={() => setTheme('blackboard')}
            >
              Blackboard
            </button>
            <button
              type="button"
              data-theme="paper"
              className={`pill-btn ${theme === 'paper' ? 'active' : ''}`}
              onClick={() => setTheme('paper')}
            >
              Paper
            </button>
            <span className="pill-div" />
            <span className={`wasm-status state-${wasmStatus}`} data-wasm-status={wasmStatus}>
              <i className="wasm-dot" />
              {wasmStatus === 'ready'
                ? `Blood WASM${wasmMs > 0 ? ` · ${wasmMs.toFixed(2)} ms` : ''}`
                : wasmStatus === 'error'
                  ? 'WASM Error'
                  : 'Loading…'}
            </span>
          </div>
        </div>
      )}

      {/* Whisper-Quiet Bottom-Center Floating Glass Dock */}
      {!cinematic && (
        <footer className="float-bottom-dock">
          <div className="glass-dock">
            <div className="dock-group" role="group" aria-label="Query Payload">
              {QUERY_PRESETS.map((q) => (
                <button
                  key={q.id}
                  type="button"
                  data-query={q.id}
                  className={`dock-btn ${params.queryId === q.id ? 'active' : ''}`}
                  onClick={() => handleSelectQuery(q.id)}
                >
                  {q.label}
                </button>
              ))}
            </div>

            <span className="dock-div" />

            <div className="dock-group" role="group" aria-label="Wire driver">
              {(
                [
                  ['bezier', 'Bezier'],
                  ['round-taxi', 'Round-Taxi'],
                  ['physics-rope', 'Physics Rope'],
                ] as readonly [WireDriverMode, string][]
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  data-wire-mode={m}
                  className={`dock-btn ${wireMode === m ? 'active-blue' : ''}`}
                  onClick={() => {
                    setWireMode(m)
                    if (m !== 'physics-rope') setTieActive(false)
                  }}
                >
                  {label}
                </button>
              ))}
              {wireMode === 'physics-rope' && (
                <button
                  type="button"
                  data-testid="btn-tie-bundle"
                  className={`dock-btn ${tieActive ? 'active-gold' : ''}`}
                  onClick={() => setTieActive((t) => !t)}
                >
                  {tieActive ? 'Snip Ties' : 'Tie Bundle'}
                </button>
              )}
            </div>

            <span className="dock-div" />

            <div className="dock-group">
              <button
                type="button"
                data-testid="btn-run-pulse"
                className="dock-btn active-gold"
                onClick={() => setPulseVersion((v) => v + 1)}
              >
                Run Pulse
              </button>
              <button
                type="button"
                data-testid="btn-auto-layout"
                className="dock-btn"
                disabled={wasmStatus !== 'ready'}
                onClick={handleAutoLayout}
              >
                Auto-Layout
              </button>
              <button
                type="button"
                className="dock-btn"
                onClick={() => {
                  setDivedSubgraph(null)
                  setFitTrigger((v) => v + 1)
                }}
              >
                Fit
              </button>
            </div>
          </div>
        </footer>
      )}
    </div>
  )
}
