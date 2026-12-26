// VEIN // Agentic Flow & Ecosystem Simulation Zone
// Two clean-room minimalist interactive node graphs with Blackboard/Paper themes & ?cinematic=1 frameless mode.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AgentFlowStage, type DemoPointerOverlay } from './components/AgentFlowStage.tsx'
import { EcosystemSimStage } from './components/EcosystemSimStage.tsx'
import {
  DEFAULT_FLOW_NODES,
  PALETTE_TEMPLATES,
  nodeLatencyMs,
  type AgentFlowConfig,
  type CustomFlowEdge,
  type FlowNodeId,
  type FlowNodeSpec,
  type PaletteNodeTemplate,
  type StudioMode,
  type StudioTheme,
} from './model/agentFlowModel.ts'
import type { EcosystemParams } from './sim/ecosystemSim.ts'

export function App(): React.JSX.Element {
  const cinematic = useMemo(() => {
    const q = new URLSearchParams(window.location.search)
    return q.get('cinematic') === '1'
  }, [])

  const initialMode = useMemo<StudioMode>(() => {
    const q = new URLSearchParams(window.location.search)
    return q.get('mode') === 'ecosystem' ? 'ecosystem' : 'agentic'
  }, [])

  const [mode, setMode] = useState<StudioMode>(initialMode)
  const [theme, setTheme] = useState<StudioTheme>('blackboard')

  // Mode I: Agentic Flow state (live drag-and-drop palette + dynamic port wiring)
  const [nodes, setNodes] = useState<readonly FlowNodeSpec[]>(DEFAULT_FLOW_NODES)
  const [customEdges, setCustomEdges] = useState<readonly CustomFlowEdge[]>([])
  const [selectedNodeId, setSelectedNodeId] = useState<FlowNodeId | null>(null)
  const [pulseVersion, setPulseVersion] = useState<number>(1)
  const [fitTrigger, setFitTrigger] = useState<number>(0)
  const [demoPointer, setDemoPointer] = useState<DemoPointerOverlay | null>(null)
  const [activePaletteKind, setActivePaletteKind] = useState<string | null>(null)
  const customSeqRef = useRef<number>(1)
  const [flowConfig, setFlowConfig] = useState<AgentFlowConfig>({
    simulateError: false,
    modelTier: 'Vein-70B',
    temperature: 0.35,
    memoryWindow: 12,
    imageResolution: '1536×1024',
    retryLimit: 2,
  })

  const handleDropTemplate = useCallback((tpl: PaletteNodeTemplate, wx: number, wy: number) => {
    const id = `custom-${tpl.kind}-${customSeqRef.current++}`
    const created: FlowNodeSpec = {
      id,
      glyph: tpl.glyph,
      title: tpl.title,
      caption: tpl.caption,
      shape: 'square',
      x: wx,
      y: wy,
      w: 84,
      h: 84,
      accent: tpl.accent,
      custom: true,
    }
    setNodes((prev) => [...prev, created])
    setSelectedNodeId(id)
    setPulseVersion((v) => v + 1)
  }, [])

  const handleAddEdge = useCallback((from: FlowNodeId, to: FlowNodeId) => {
    if (from === to) return
    setCustomEdges((prev) => {
      if (prev.some((e) => e.from === from && e.to === to)) return prev
      return [...prev, { id: `ce-${from}-${to}-${Date.now()}`, from, to, accent: 'emerald' }]
    })
    setPulseVersion((v) => v + 1)
  }, [])

  // ?cinematic=1 Live Agentic Drag-and-Drop Choreography:
  // 0.0-1.4s Hero Flow Pulse -> 1.4-3.3s Drag Slack Notify from Palette & Drop
  // -> 3.3-5.1s Drag Wire Dispatch -> Slack Notify -> 5.1-6.8s Drag Agent Node live
  // -> 6.8-9.2s Flip Error Branch ON then back to emerald Success cascading into new node!
  useEffect(() => {
    if (!cinematic || mode !== 'agentic') return
    let rafId = 0
    let startMs = performance.now()
    let dropped = false
    let wired = false
    let errPhase = 0
    const slackTpl = PALETTE_TEMPLATES[0]!
    const smooth = (u: number) => {
      const c = Math.max(0, Math.min(1, u))
      return c * c * (3 - 2 * c)
    }

    const resetShowcase = () => {
      startMs = performance.now()
      dropped = false
      wired = false
      errPhase = 0
      setNodes(DEFAULT_FLOW_NODES)
      setCustomEdges([])
      setSelectedNodeId(null)
      setDemoPointer(null)
      setActivePaletteKind(null)
      setFlowConfig((c) => ({ ...c, simulateError: false }))
      setPulseVersion((v) => v + 1)
    }

    resetShowcase()
    const win = window as unknown as { __VEIN_AF_READY?: boolean; __VEIN_AF_RESET?: () => void }
    win.__VEIN_AF_RESET = resetShowcase
    win.__VEIN_AF_READY = true

    const step = (now: number) => {
      const t = ((now - startMs) * 0.001) % 9.8
      if (t < 0.15 && (dropped || wired)) {
        resetShowcase()
      }

      if (t < 1.35) {
        setDemoPointer(null)
        setActivePaletteKind(null)
      } else if (t < 3.25) {
        // Drag Slack Notify from left palette edge (85, 220) -> drop at (1076, 122)
        const u = smooth((t - 1.35) / 1.85)
        const px = 42 + (1118 - 42) * u
        const py = 210 + (164 - 210) * u - Math.sin(u * Math.PI) * 34
        setActivePaletteKind(slackTpl.kind)
        setDemoPointer({
          x: px,
          y: py,
          pressed: true,
          ghost: { title: slackTpl.title, accent: slackTpl.accent, glyph: slackTpl.glyph },
        })
      } else if (t < 5.10) {
        if (!dropped) {
          dropped = true
          setActivePaletteKind(null)
          setNodes([
            ...DEFAULT_FLOW_NODES,
            {
              id: 'demo-slack',
              glyph: slackTpl.glyph,
              title: slackTpl.title,
              caption: '● ready · #ops-alerts',
              shape: 'square',
              x: 1076,
              y: 122,
              w: 84,
              h: 84,
              accent: slackTpl.accent,
              custom: true,
            },
          ])
          setPulseVersion((v) => v + 1)
        }
        // Move cursor to Dispatch output socket (966, 164) and drag glowing wire to Slack input (1076, 164)
        const u = smooth((t - 3.45) / 1.45)
        if (t < 3.45) {
          setDemoPointer({ x: 966, y: 164, pressed: false })
        } else {
          const wx = 966 + (1076 - 966) * u
          const wy = 164 - Math.sin(u * Math.PI) * 18
          setDemoPointer({
            x: wx,
            y: wy,
            pressed: true,
            wireFrom: { x: 966, y: 164, accent: 'emerald' },
          })
        }
      } else if (t < 6.85) {
        if (!wired) {
          wired = true
          setCustomEdges([{ id: 'ce-demo-slack', from: 'dispatch-msg', to: 'demo-slack', accent: 'emerald' }])
          setPulseVersion((v) => v + 1)
        }
        // Live drag Conversational Agent node smoothly up-right and back while all cables stretch!
        const u = (t - 5.20) / 1.55
        if (u >= 0 && u <= 1) {
          const dx = Math.sin(u * Math.PI) * 44
          const dy = -Math.sin(u * Math.PI) * 32
          setNodes((prev) =>
            prev.map((n) => (n.id === 'conv-agent' ? { ...n, x: 410 + dx, y: 184 + dy } : n)),
          )
          setDemoPointer({ x: 552 + dx, y: 238 + dy, pressed: true })
        } else {
          setDemoPointer({ x: 552, y: 238, pressed: false })
        }
      } else {
        setDemoPointer(null)
        if (t < 8.15 && errPhase < 1) {
          errPhase = 1
          setFlowConfig((c) => ({ ...c, simulateError: true }))
          setPulseVersion((v) => v + 1)
        } else if (t >= 8.15 && errPhase < 2) {
          errPhase = 2
          setFlowConfig((c) => ({ ...c, simulateError: false }))
          setPulseVersion((v) => v + 1)
        }
      }

      rafId = requestAnimationFrame(step)
    }

    rafId = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(rafId)
      delete win.__VEIN_AF_RESET
      win.__VEIN_AF_READY = false
    }
  }, [cinematic, mode])

  // Mode II: Ecosystem Simulation Zone state
  const [ecoRunning, setEcoRunning] = useState<boolean>(true)
  const [ecoResetNonce, setEcoResetNonce] = useState<number>(0)
  const [ecoReseedNonce, setEcoReseedNonce] = useState<number>(0)
  const [ecoParams, setEcoParams] = useState<EcosystemParams>({
    terrainScale: 1.0,
    seedRadius: 68,
    growthRate: 1.2,
    creatureSpeed: 60,
    metabolism: 0.72,
  })

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.target instanceof HTMLInputElement || ev.target instanceof HTMLSelectElement) return
      if (ev.key === '1') setMode('agentic')
      else if (ev.key === '2') setMode('ecosystem')
      else if (ev.key === 'b' || ev.key === 'B') setTheme((t) => (t === 'blackboard' ? 'paper' : 'blackboard'))
      else if (ev.key === 'r' || ev.key === 'R') setPulseVersion((v) => v + 1)
      else if ((ev.key === 'Backspace' || ev.key === 'Delete') && selectedNodeId) {
        setNodes((prev) => {
          const target = prev.find((n) => n.id === selectedNodeId)
          if (!target?.custom) return prev
          setCustomEdges((edges) => edges.filter((e) => e.from !== selectedNodeId && e.to !== selectedNodeId))
          setSelectedNodeId(null)
          return prev.filter((n) => n.id !== selectedNodeId)
        })
      } else if (ev.key === 'Escape') setSelectedNodeId(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedNodeId])

  const selectedNode = useMemo(
    () => (selectedNodeId ? nodes.find((n) => n.id === selectedNodeId) ?? null : null),
    [nodes, selectedNodeId],
  )

  return (
    <div className={`studio-shell theme-${theme}`}>
      {mode === 'agentic' ? (
        <>
          <AgentFlowStage
            nodes={nodes}
            customEdges={customEdges}
            config={flowConfig}
            theme={theme}
            selectedNodeId={selectedNodeId}
            pulseVersion={pulseVersion}
            fitTrigger={fitTrigger}
            cinematic={cinematic}
            demoPointer={demoPointer}
            onNodesChange={setNodes}
            onAddEdge={handleAddEdge}
            onDropTemplate={handleDropTemplate}
            onSelectNode={setSelectedNodeId}
          />
          <aside className={`node-palette ${cinematic ? 'palette-compact' : ''}`} aria-label="Draggable node palette">
            <div className="palette-head">NODES · DRAG TO ADD</div>
            {PALETTE_TEMPLATES.map((tpl) => (
              <div
                key={tpl.kind}
                draggable
                onDragStart={(ev) => {
                  ev.dataTransfer.setData('application/vein-node', JSON.stringify(tpl))
                  ev.dataTransfer.effectAllowed = 'copy'
                }}
                onClick={() => handleDropTemplate(tpl, 1060, 120 + (customSeqRef.current % 3) * 116)}
                className={`palette-item accent-${tpl.accent} ${activePaletteKind === tpl.kind ? 'is-grabbed' : ''}`}
                title="Drag onto canvas or click to add"
              >
                <span className={`palette-dot dot-${tpl.accent}`} />
                <span className="palette-copy">
                  <span className="palette-title">{tpl.title}</span>
                  <span className="palette-sub">{tpl.caption}</span>
                </span>
              </div>
            ))}
          </aside>
        </>
      ) : (
        <EcosystemSimStage
          params={ecoParams}
          theme={theme}
          running={ecoRunning}
          resetNonce={ecoResetNonce}
          reseedNonce={ecoReseedNonce}
          cinematic={cinematic}
          onParamsChange={(patch) => setEcoParams((prev) => ({ ...prev, ...patch }))}
        />
      )}

      {/* Whisper-Quiet Top-Left Editorial Header (hidden in ?cinematic=1) */}
      {!cinematic && (
        <header className="float-top-left">
          <div className="title-row">
            <h1>
              <em>Vein</em> · {mode === 'agentic' ? 'Agentic Flow' : 'Ecosystem Sim Zone'}
            </h1>
            <span className="mode-badge">
              {mode === 'agentic' ? '12 nodes · 4 satellite sockets' : '60 fps · S(t) ↦ S(t+1)'}
            </span>
          </div>
          <p className="subtitle">
            {mode === 'agentic' ? (
              <>
                Click any node to configure — toggle <em>Simulate Error</em> to watch the execution path flip live.
              </>
            ) : (
              <>
                Scrub <em>Seed Radius</em>, <em>Growth Rate</em>, <em>Creature Speed</em>, or <em>Metabolism</em> inside the Simulation Zone.
              </>
            )}
          </p>
        </header>
      )}

      {/* Whisper-Quiet Top-Right Mode & Theme Switcher (hidden in ?cinematic=1) */}
      {!cinematic && (
        <div className="float-top-right">
          <div className="glass-pill">
            <button
              type="button"
              data-mode="agentic"
              className={`pill-btn ${mode === 'agentic' ? 'active-violet' : ''}`}
              onClick={() => setMode('agentic')}
            >
              I · Agentic Flow
            </button>
            <button
              type="button"
              data-mode="ecosystem"
              className={`pill-btn ${mode === 'ecosystem' ? 'active-violet' : ''}`}
              onClick={() => {
                setSelectedNodeId(null)
                setMode('ecosystem')
              }}
            >
              II · Ecosystem Sim Zone
            </button>
            <span className="pill-div" />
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
          </div>
        </div>
      )}

      {/* Clickable Inline Node Config Popover (Mode I) */}
      {!cinematic && mode === 'agentic' && selectedNode !== null && (
        <aside className="node-popover" data-testid="node-popover">
          <div className="popover-head">
            <div>
              <div className="popover-title">{selectedNode.title}</div>
              <div className="popover-sub">{selectedNode.caption}</div>
            </div>
            <button
              type="button"
              className="popover-close"
              aria-label="Close node inspector"
              onClick={() => setSelectedNodeId(null)}
            >
              ×
            </button>
          </div>

          {(selectedNode.id === 'conv-agent' || selectedNode.id === 'lang-model') && (
            <>
              <label className="popover-row">
                <span className="popover-label">
                  <span>Model Tier</span>
                  <span className="popover-val">{flowConfig.modelTier}</span>
                </span>
                <select
                  className="popover-select"
                  value={flowConfig.modelTier}
                  onChange={(e) => {
                    const val = e.target.value as AgentFlowConfig['modelTier']
                    setFlowConfig((c) => ({ ...c, modelTier: val }))
                    setPulseVersion((v) => v + 1)
                  }}
                >
                  <option value="Vein-70B">Vein-70B</option>
                  <option value="Vein-8B-Fast">Vein-8B-Fast</option>
                  <option value="Reasoning-Pro">Reasoning-Pro</option>
                </select>
              </label>

              <label className="popover-row">
                <span className="popover-label">
                  <span>Temperature T</span>
                  <span className="popover-val">{flowConfig.temperature.toFixed(2)}</span>
                </span>
                <input
                  className="popover-range"
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={flowConfig.temperature}
                  onChange={(e) => {
                    setFlowConfig((c) => ({ ...c, temperature: Number(e.target.value) }))
                    setPulseVersion((v) => v + 1)
                  }}
                />
              </label>
            </>
          )}

          {selectedNode.id === 'window-memory' && (
            <label className="popover-row">
              <span className="popover-label">
                <span>Buffer Window (k)</span>
                <span className="popover-val">{flowConfig.memoryWindow} turns</span>
              </span>
              <input
                className="popover-range"
                type="range"
                min={4}
                max={32}
                step={2}
                value={flowConfig.memoryWindow}
                onChange={(e) => {
                  setFlowConfig((c) => ({ ...c, memoryWindow: Number(e.target.value) }))
                  setPulseVersion((v) => v + 1)
                }}
              />
            </label>
          )}

          {(selectedNode.id === 'image-tool' || selectedNode.subflow) && (
            <label className="popover-row">
              <span className="popover-label">
                <span>Synthesis Resolution</span>
                <span className="popover-val">{flowConfig.imageResolution}</span>
              </span>
              <select
                className="popover-select"
                value={flowConfig.imageResolution}
                onChange={(e) => {
                  const val = e.target.value as AgentFlowConfig['imageResolution']
                  setFlowConfig((c) => ({ ...c, imageResolution: val }))
                  setPulseVersion((v) => v + 1)
                }}
              >
                <option value="1024×1024">1024×1024</option>
                <option value="1536×1024">1536×1024</option>
                <option value="2048×2048">2048×2048</option>
              </select>
            </label>
          )}

          {selectedNode.id === 'error-handler' && (
            <label className="popover-row">
              <span className="popover-label">
                <span>Retry Policy</span>
                <span className="popover-val">×{flowConfig.retryLimit}</span>
              </span>
              <input
                className="popover-range"
                type="range"
                min={1}
                max={5}
                step={1}
                value={flowConfig.retryLimit}
                onChange={(e) => {
                  setFlowConfig((c) => ({ ...c, retryLimit: Number(e.target.value) }))
                  setPulseVersion((v) => v + 1)
                }}
              />
            </label>
          )}

          <div className="popover-metrics">
            <span>Latency {nodeLatencyMs(selectedNode.id, flowConfig)} ms</span>
            <span>{flowConfig.simulateError ? 'Error Branch' : 'Success Branch'}</span>
          </div>
        </aside>
      )}

      {/* Whisper-Quiet Bottom-Center Floating Glass Dock (hidden in ?cinematic=1) */}
      {!cinematic && (
        <footer className="float-bottom-dock">
          {mode === 'agentic' ? (
            <div className="glass-dock">
              <div className="dock-group">
                <button
                  type="button"
                  data-testid="btn-run-flow"
                  className="dock-btn active-gold"
                  onClick={() => setPulseVersion((v) => v + 1)}
                >
                  Run Flow
                </button>
                <button
                  type="button"
                  data-testid="btn-simulate-error"
                  className={`dock-btn ${flowConfig.simulateError ? 'active-crimson' : 'active-emerald'}`}
                  onClick={() => {
                    setFlowConfig((c) => ({ ...c, simulateError: !c.simulateError }))
                    setPulseVersion((v) => v + 1)
                  }}
                >
                  {flowConfig.simulateError ? 'Simulate Error: ON' : 'Simulate Error'}
                </button>
              </div>
              <span className="dock-div" />
              <div className="dock-group">
                <button
                  type="button"
                  className="dock-btn"
                  onClick={() => {
                    setNodes(DEFAULT_FLOW_NODES)
                    setCustomEdges([])
                    setFitTrigger((v) => v + 1)
                  }}
                >
                  Reset Layout
                </button>
              </div>
            </div>
          ) : (
            <div className="glass-dock">
              <div className="dock-group">
                <button
                  type="button"
                  data-testid="btn-eco-play"
                  className={`dock-btn ${ecoRunning ? 'active-emerald' : 'active-gold'}`}
                  onClick={() => setEcoRunning((r) => !r)}
                >
                  {ecoRunning ? 'Pause Sim' : 'Resume Sim'}
                </button>
                <button
                  type="button"
                  data-testid="btn-eco-reseed"
                  className="dock-btn active-blue"
                  onClick={() => setEcoReseedNonce((v) => v + 1)}
                >
                  Reseed Terrain
                </button>
                <button
                  type="button"
                  data-testid="btn-eco-reset"
                  className="dock-btn"
                  onClick={() => setEcoResetNonce((v) => v + 1)}
                >
                  Reset World
                </button>
              </div>
            </div>
          )}
        </footer>
      )}
    </div>
  )
}
