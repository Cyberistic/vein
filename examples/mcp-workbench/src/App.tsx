import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { GraphCanvas, type WorkbenchTheme } from './components/GraphCanvas.tsx'
import { McpConfigModal } from './components/McpConfigModal.tsx'
import { VnCodeEditor } from './components/VnCodeEditor.tsx'
import {
  executeMcpRequest,
  type McpToolCallSpec,
  type RpcLogEntry,
  type StagedPreview,
} from './model/mcpSim.ts'
import { AGENT_MISSIONS, HOSTILE_INJECTION_OP } from './model/missions.ts'
import { parseVnAst, printVnAst, type VnGraph } from './model/vnModel.ts'
import {
  layoutGraphWithWasm,
  loadWorkbenchWasm,
  parseVnWithWasm,
  routeGraphWithWasm,
  type RoutedWireGeom,
  type WorkbenchWasmHandle,
} from './wasm/workbenchWasm.ts'

function initialCinematicFromUrl(): boolean {
  if (typeof window === 'undefined') return false
  return new URLSearchParams(window.location.search).get('cinematic') === '1'
}

export function App() {
  const [cinematic, setCinematic] = useState<boolean>(initialCinematicFromUrl)
  const [theme, setTheme] = useState<WorkbenchTheme>('blackboard')
  const [configOpen, setConfigOpen] = useState(false)

  // --- Truthful Blood WASM Runtime State ---
  const [wasmStatus, setWasmStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [wasmError, setWasmError] = useState<string | null>(null)
  const [wasmHandle, setWasmHandle] = useState<WorkbenchWasmHandle | null>(null)

  // --- Mission & Graph Workspace State ---
  const [missionIdx, setMissionIdx] = useState(0)
  const mission = AGENT_MISSIONS[missionIdx] ?? AGENT_MISSIONS[0]!
  const [stepCursor, setStepCursor] = useState(0)

  const initialParsed = useMemo(() => {
    const p = parseVnAst(mission.initialVn)
    return p.ok ? p.graph : { nodes: [], wires: [] }
  }, [mission.initialVn])

  const [graph, setGraph] = useState<VnGraph>(initialParsed)
  const [vnText, setVnText] = useState<string>(mission.initialVn)
  const [rev, setRev] = useState<number>(1)
  const [staged, setStaged] = useState<StagedPreview | null>(null)
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)

  // --- Live Blood WASM Parse / Layout / Route Telemetry ---
  const [parseState, setParseState] = useState<{
    readonly ok: boolean
    readonly ms: number
    readonly error: string | null
    readonly line: number | null
  }>({ ok: true, ms: 0, error: null, line: null })
  const [lastLayoutMs, setLastLayoutMs] = useState<number | null>(null)
  const [lastCrossings, setLastCrossings] = useState<number | null>(null)
  const [routedWires, setRoutedWires] = useState<readonly RoutedWireGeom[]>([])
  const [strictCount, setStrictCount] = useState<number>(0)
  const [routeMs, setRouteMs] = useState<number>(0)

  // --- JSON-RPC 2.0 Stream ---
  const [rpcLog, setRpcLog] = useState<readonly RpcLogEntry[]>([])
  const [expandedSeq, setExpandedSeq] = useState<number | null>(null)
  const rpcIdRef = useRef<number>(100)
  const rpcSeqRef = useRef<number>(0)
  const prevValidVnRef = useRef<string>(mission.initialVn)

  // Boot real Blood WASM (`vein.wasm`) once on mount and immediately execute live startup choreography:
  // 1) Parse & Sugiyama 0-crossing layout in Blood WASM
  // 2) Demonstrate live -32602 newline injection guard refusal
  // 3) Stage real atomic dry_run: true patch (+added, ~modified, -removed) so frame 1 is immediately electric!
  useEffect(() => {
    let cancelled = false
    let owned: WorkbenchWasmHandle | null = null
    loadWorkbenchWasm('./vein.wasm')
      .then((handle) => {
        if (cancelled) {
          handle.engine.dispose()
          return
        }
        owned = handle
        setWasmHandle(handle)
        setWasmStatus('ready')

        const parsed = parseVnWithWasm(handle.engine, mission.initialVn)
        if (!parsed.ok) return

        const laid = layoutGraphWithWasm(handle.engine, parsed.graph)
        const canonical = parseVnWithWasm(handle.engine, printVnAst(laid.graph))
        const baseGraph = canonical.ok ? canonical.graph : laid.graph
        const baseVn = canonical.ok ? canonical.canonicalVn : printVnAst(laid.graph)

        setGraph(baseGraph)
        setVnText(baseVn)
        prevValidVnRef.current = baseVn
        setParseState({ ok: true, ms: parsed.parseMs, error: null, line: null })
        setLastLayoutMs(laid.layoutMs)
        setLastCrossings(laid.crossings)

        // Populate live JSON-RPC 2.0 stream with real handshake, Blood WASM layout, -32602 guard refusal & staged dry_run!
        const initRes = executeMcpRequest(
          { id: ++rpcIdRef.current, method: 'initialize' },
          ++rpcSeqRef.current,
          baseGraph,
          1,
          handle.engine,
        )
        const layoutRes = executeMcpRequest(
          { id: ++rpcIdRef.current, method: 'tools/call', toolName: 'graph_layout', args: { algorithm: 'layered' } },
          ++rpcSeqRef.current,
          baseGraph,
          1,
          handle.engine,
        )
        const laidGraph = layoutRes.nextGraph ?? baseGraph
        const guardRes = executeMcpRequest(
          {
            id: 901,
            method: 'tools/call',
            toolName: 'graph_patch',
            args: { dry_run: false, ops: [HOSTILE_INJECTION_OP] },
          },
          ++rpcSeqRef.current,
          laidGraph,
          2,
          handle.engine,
        )
        const dryRes = executeMcpRequest(
          {
            id: ++rpcIdRef.current,
            method: 'tools/call',
            toolName: 'graph_patch',
            args: { dry_run: true, ops: mission.quickDryRunOps },
            label: mission.quickDryRunLabel,
          },
          ++rpcSeqRef.current,
          laidGraph,
          2,
          handle.engine,
        )

        setGraph(laidGraph)
        if (layoutRes.nextVn) {
          setVnText(layoutRes.nextVn)
          prevValidVnRef.current = layoutRes.nextVn
        }
        setRev(2)
        if (dryRes.staged) setStaged(dryRes.staged)
        setStepCursor(5)
        setRpcLog([dryRes.log, guardRes.log, layoutRes.log, initRes.log])
        setExpandedSeq(dryRes.log.seq)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setWasmStatus('error')
        setWasmError(err instanceof Error ? err.message : String(err))
      })

    return () => {
      cancelled = true
      owned?.engine.dispose()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Route every wire in the displayed graph via REAL Blood WASM `routeStrict`
  // (including removed ghost cards as obstacles so live emerald wires never cut behind crimson ghosts).
  const displayGraph = staged !== null ? staged.previewGraph : graph
  useEffect(() => {
    if (wasmHandle === null) return
    const ghostObstacles =
      staged !== null
        ? graph.nodes.filter((n) => staged.diff.removedNodes.includes(n.id))
        : []
    const res = routeGraphWithWasm(wasmHandle.engine, displayGraph, ghostObstacles)
    setRoutedWires(res.wires)
    setStrictCount(res.strictCount)
    setRouteMs(res.routeMs)
  }, [wasmHandle, displayGraph, graph.nodes, staged])

  // Escape exits ?cinematic=1 cleanly if launched interactively
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && cinematic) setCinematic(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cinematic])

  const dispatchRpc = useCallback(
    (spec: Omit<McpToolCallSpec, 'id'>, explicitId?: number | string) => {
      const id = explicitId ?? ++rpcIdRef.current
      const seq = ++rpcSeqRef.current
      const res = executeMcpRequest(
        { ...spec, id },
        seq,
        graph,
        rev,
        wasmHandle?.engine ?? null,
      )
      setRpcLog((prev) => [res.log, ...prev.slice(0, 39)])
      setExpandedSeq(seq)

      if (res.nextGraph !== undefined) setGraph(res.nextGraph)
      if (res.nextVn !== undefined) {
        setVnText(res.nextVn)
        prevValidVnRef.current = res.nextVn
        setParseState({ ok: true, ms: res.log.latencyMs, error: null, line: null })
      }
      if (res.nextRev !== undefined) setRev(res.nextRev)
      if (res.staged !== undefined) setStaged(res.staged)

      if (spec.toolName === 'graph_layout' && res.log.status === 'ok') {
        const matchCross = /(\d+) CROSS/.exec(res.log.statusLabel)
        if (matchCross !== null) setLastCrossings(Number(matchCross[1]))
        setLastLayoutMs(res.log.latencyMs)
      }
      return res
    },
    [graph, rev, wasmHandle],
  )

  const handleSelectMission = useCallback(
    (idx: number) => {
      const next = AGENT_MISSIONS[idx]
      if (next === undefined) return
      setMissionIdx(idx)
      setStepCursor(0)
      setStaged(null)
      setSelectedNodeId(null)
      setRpcLog([])
      setExpandedSeq(null)
      if (wasmHandle !== null) {
        const parsed = parseVnWithWasm(wasmHandle.engine, next.initialVn)
        if (parsed.ok) {
          const laid = layoutGraphWithWasm(wasmHandle.engine, parsed.graph)
          setGraph(laid.graph)
          setVnText(parsed.canonicalVn)
          prevValidVnRef.current = parsed.canonicalVn
          setParseState({ ok: true, ms: parsed.parseMs, error: null, line: null })
          setLastLayoutMs(laid.layoutMs)
          setLastCrossings(laid.crossings)
          setRev(1)
          return
        }
      }
      const p = parseVnAst(next.initialVn)
      if (p.ok) setGraph(p.graph)
      setVnText(next.initialVn)
      prevValidVnRef.current = next.initialVn
      setRev(1)
    },
    [wasmHandle],
  )

  const handleStepMission = useCallback(() => {
    const step = mission.steps[stepCursor]
    if (step === undefined) return
    dispatchRpc(step.rpc)
    setStepCursor((c) => c + 1)
  }, [dispatchRpc, mission.steps, stepCursor])

  const handleRunRemaining = useCallback(() => {
    let curGraph = graph
    let curRev = rev
    let curVn = vnText
    let curStaged = staged
    const newLogs: RpcLogEntry[] = []

    for (let i = stepCursor; i < mission.steps.length; i++) {
      const step = mission.steps[i]!
      const id = ++rpcIdRef.current
      const seq = ++rpcSeqRef.current
      const res = executeMcpRequest(
        { ...step.rpc, id },
        seq,
        curGraph,
        curRev,
        wasmHandle?.engine ?? null,
      )
      newLogs.unshift(res.log)
      if (res.nextGraph !== undefined) curGraph = res.nextGraph
      if (res.nextVn !== undefined) curVn = res.nextVn
      if (res.nextRev !== undefined) curRev = res.nextRev
      if (res.staged !== undefined) curStaged = res.staged
      if (step.rpc.toolName === 'graph_layout' && res.log.status === 'ok') {
        const matchCross = /(\d+) CROSS/.exec(res.log.statusLabel)
        if (matchCross !== null) setLastCrossings(Number(matchCross[1]))
        setLastLayoutMs(res.log.latencyMs)
      }
    }

    setGraph(curGraph)
    setVnText(curVn)
    prevValidVnRef.current = curVn
    setRev(curRev)
    setStaged(curStaged)
    setStepCursor(mission.steps.length)
    setRpcLog((prev) => [...newLogs, ...prev].slice(0, 40))
    if (newLogs[0] !== undefined) setExpandedSeq(newLogs[0].seq)
  }, [graph, mission.steps, rev, staged, stepCursor, vnText, wasmHandle])

  const handleApplyStaged = useCallback(() => {
    if (staged === null) return
    dispatchRpc({
      method: 'tools/call',
      toolName: 'graph_patch',
      args: { dry_run: false, ops: staged.ops },
    })
  }, [dispatchRpc, staged])

  const handleDiscardStaged = useCallback(() => {
    setStaged(null)
  }, [])

  const handleVnEditorChange = useCallback(
    (nextText: string) => {
      setVnText(nextText)
      setStaged(null)
      if (wasmHandle === null) {
        const p = parseVnAst(nextText)
        if (p.ok) {
          setGraph(p.graph)
          setParseState({ ok: true, ms: 0, error: null, line: null })
        } else {
          setParseState({ ok: false, ms: 0, error: p.message, line: p.line })
        }
        return
      }
      const parsed = parseVnWithWasm(wasmHandle.engine, nextText)
      if (parsed.ok) {
        setGraph(parsed.graph)
        prevValidVnRef.current = nextText
        setParseState({ ok: true, ms: parsed.parseMs, error: null, line: null })
      } else {
        setParseState({ ok: false, ms: parsed.parseMs, error: parsed.message, line: parsed.line })
      }
    },
    [wasmHandle],
  )

  const handleCanonicalFormat = useCallback(() => {
    if (wasmHandle === null) return
    const parsed = parseVnWithWasm(wasmHandle.engine, vnText)
    if (parsed.ok) {
      setVnText(parsed.canonicalVn)
      setGraph(parsed.graph)
      prevValidVnRef.current = parsed.canonicalVn
      setParseState({ ok: true, ms: parsed.parseMs, error: null, line: null })
    } else {
      setParseState({ ok: false, ms: parsed.parseMs, error: parsed.message, line: parsed.line })
    }
  }, [vnText, wasmHandle])

  const handleTestUnclosedBrace = useCallback(() => {
    handleVnEditorChange(`${vnText.trimEnd()}\nnode broken_syntax: test.bad @(10,10) { unclosed=1\n`)
  }, [handleVnEditorChange, vnText])

  const handleUndoSyntax = useCallback(() => {
    handleVnEditorChange(prevValidVnRef.current)
  }, [handleVnEditorChange])

  const handleFireHostileAttack = useCallback(() => {
    dispatchRpc(
      {
        method: 'tools/call',
        toolName: 'graph_patch',
        args: { dry_run: false, ops: [HOSTILE_INJECTION_OP] },
      },
      901,
    )
  }, [dispatchRpc])

  const selectedNode = useMemo(
    () => displayGraph.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [displayGraph.nodes, selectedNodeId],
  )

  const blockedGuardLog = useMemo(
    () => rpcLog.find((r) => r.status === 'error' && r.statusLabel.includes('-32602')) ?? null,
    [rpcLog],
  )

  const wasmKb = wasmHandle !== null ? `${(wasmHandle.wasmBytes / 1024).toFixed(0)} KB` : '—'

  return (
    <div className={`ide-shell theme-${theme} ${cinematic ? 'cinematic-mode' : ''}`}>
      {!cinematic && (
        <header className="ide-topbar">
          <div className="brand-block">
            <span className="brand-pulse" />
            <span className="brand-serif">Vein</span>
            <span className="brand-slash">//</span>
            <span className="brand-sub">.vn MCP Workbench</span>
          </div>

          <nav className="mission-tabs" aria-label="Agent Missions">
            {AGENT_MISSIONS.map((m, idx) => (
              <button
                key={m.id}
                type="button"
                className={`mission-tab ${idx === missionIdx ? 'active' : ''}`}
                onClick={() => handleSelectMission(idx)}
              >
                {m.shortName}
              </button>
            ))}
          </nav>

          <div className="topbar-right">
            <button type="button" className="cfg-btn" onClick={() => setConfigOpen(true)}>
              MCP Config
            </button>

            <div className="theme-switch" role="group" aria-label="Canvas Theme">
              <button
                type="button"
                data-theme="blackboard"
                className={`mini-toggle ${theme === 'blackboard' ? 'active' : ''}`}
                onClick={() => setTheme('blackboard')}
              >
                Blackboard
              </button>
              <button
                type="button"
                data-theme="paper"
                className={`mini-toggle ${theme === 'paper' ? 'active' : ''}`}
                onClick={() => setTheme('paper')}
              >
                Paper
              </button>
            </div>

            <button
              type="button"
              className="cfg-btn gold-pill"
              onClick={() => setCinematic(true)}
            >
              Cinematic
            </button>

            <div
              data-wasm-status={wasmStatus}
              className={`wasm-pill state-${wasmStatus}`}
              title={
                wasmHandle !== null
                  ? `Blood WASM ABI ${wasmHandle.abiVersionHex} · profile=${wasmHandle.profile} · ${wasmKb}`
                  : wasmError ?? 'Loading Blood WASM'
              }
            >
              <span className="wasm-dot" />
              {wasmStatus === 'ready'
                ? `Blood WASM · ${parseState.ms.toFixed(2)} ms`
                : wasmStatus === 'error'
                  ? 'WASM Error'
                  : 'Loading WASM…'}
            </div>
          </div>
        </header>
      )}

      <main className="ide-grid">
        {/* LEFT PANE (Studio mode only): Autonomous Agent Mission Deck & JSON-RPC 2.0 Stream */}
        {!cinematic && (
          <aside className="pane pane-left">
            <section className="section-card">
              <div className="section-head">
                <h2>{mission.title}</h2>
                <span className="mono-tag">
                  {stepCursor}/{mission.steps.length}
                </span>
              </div>
              <p className="mission-goal">{mission.goal}</p>

              <div className="mission-actions">
                <button
                  type="button"
                  className="btn-primary"
                  disabled={stepCursor >= mission.steps.length}
                  onClick={handleStepMission}
                >
                  {stepCursor < mission.steps.length
                    ? `Step ${stepCursor + 1}: ${mission.steps[stepCursor]?.title ?? ''}`
                    : 'Mission Complete ✓'}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={stepCursor >= mission.steps.length}
                  onClick={handleRunRemaining}
                  title="Run all remaining steps"
                >
                  Run All
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => handleSelectMission(missionIdx)}
                  title="Reset mission"
                >
                  Reset
                </button>
              </div>
            </section>

            <section className="section-card">
              <div className="section-head">
                <h2>Direct MCP Tools</h2>
                <span className="mono-tag">rev {rev}</span>
              </div>
              <div className="quick-tools">
                <button
                  type="button"
                  className="tool-action"
                  onClick={() =>
                    dispatchRpc({
                      method: 'tools/call',
                      toolName: 'graph_patch',
                      args: { dry_run: true, ops: mission.quickDryRunOps },
                      label: mission.quickDryRunLabel,
                    })
                  }
                >
                  Dry-Run Patch
                </button>
                <button
                  type="button"
                  className="tool-action"
                  onClick={() =>
                    dispatchRpc({
                      method: 'tools/call',
                      toolName: 'graph_layout',
                      args: { algorithm: 'layered' },
                    })
                  }
                >
                  WASM Layout
                </button>
                <button
                  type="button"
                  className="tool-action"
                  onClick={() =>
                    dispatchRpc({
                      method: 'tools/call',
                      toolName: 'graph_validate',
                      args: { check_acyclic: true },
                    })
                  }
                >
                  Validate DAG
                </button>
                <button
                  type="button"
                  className="tool-action danger"
                  onClick={handleFireHostileAttack}
                >
                  Inject Attack
                </button>
              </div>
            </section>

            <section className="section-card stream-card">
              <div className="section-head">
                <h2>JSON-RPC 2.0 Stream</h2>
                <span className="mono-tag">{rpcLog.length} calls</span>
              </div>

              <div className="rpc-stream">
                {rpcLog.length === 0 ? (
                  <div className="stream-empty">
                    Run <strong>Step 1</strong>, <strong>Dry-Run Patch</strong>, or <strong>Inject Attack</strong> to inspect live JSON-RPC 2.0 envelopes.
                  </div>
                ) : (
                  rpcLog.map((entry) => {
                    const isOpen = expandedSeq === entry.seq
                    return (
                      <div key={entry.seq} className={`rpc-item status-${entry.status}`}>
                        <button
                          type="button"
                          className="rpc-summary-btn"
                          onClick={() => setExpandedSeq(isOpen ? null : entry.seq)}
                        >
                          <div className="rpc-top">
                            <span className="rpc-id">id:{String(entry.id)}</span>
                            <span className="rpc-meth">
                              {entry.toolName !== null ? entry.toolName : entry.method}
                            </span>
                            <span className={`rpc-badge badge-${entry.status}`}>{entry.statusLabel}</span>
                            <span className="rpc-lat">{entry.latencyMs.toFixed(2)}ms</span>
                          </div>
                          <div className="rpc-note">{entry.summary}</div>
                        </button>
                        {isOpen && (
                          <div className="rpc-payloads">
                            <div className="rpc-code-lbl">Request</div>
                            <pre className="rpc-pre">{entry.requestJson}</pre>
                            <div className="rpc-code-lbl">Response</div>
                            <pre className="rpc-pre">{entry.responseJson}</pre>
                          </div>
                        )}
                      </div>
                    )
                  })
                )}
              </div>
            </section>
          </aside>
        )}

        {/* CENTER PANE: Live Obsidian Smoked-Glass Blood WASM Graph Canvas */}
        <section className="pane pane-center">
          <GraphCanvas
            committedGraph={graph}
            staged={staged}
            routedWires={routedWires}
            strictCount={strictCount}
            routeMs={routeMs}
            lastLayoutMs={lastLayoutMs}
            lastCrossings={lastCrossings}
            selectedNodeId={selectedNodeId}
            blockedGuardLog={blockedGuardLog}
            theme={theme}
            cinematic={cinematic}
            onSelectNode={setSelectedNodeId}
            onApplyStaged={handleApplyStaged}
            onDiscardStaged={handleDiscardStaged}
          />
        </section>

        {/* RIGHT PANE: Semantic-Highlighted Live .vn DSL + Inspector (or Cinematic JSON-RPC Feed) */}
        <aside className="pane pane-right">
          <section className="section-card editor-card">
            <div className="section-head">
              <h2>{staged !== null ? 'Staged .vn Patch Diff' : 'Live .vn Source'}</h2>
              <span className={`mono-tag ${parseState.ok ? 'tag-good' : 'tag-err'}`}>
                {parseState.ok ? `WASM OK · ${parseState.ms.toFixed(2)} ms` : 'Parse Error'}
              </span>
            </div>

            {!cinematic && (
              <div className="editor-toolbar">
                <span className="editor-stats">
                  {displayGraph.nodes.length} nodes · {displayGraph.wires.length} wires
                </span>
                <div className="editor-btns">
                  <button type="button" className="tiny-btn" onClick={handleCanonicalFormat}>
                    Format
                  </button>
                  <button type="button" className="tiny-btn warn" onClick={handleTestUnclosedBrace}>
                    Test {'{'} Err
                  </button>
                  {!parseState.ok && (
                    <button type="button" className="tiny-btn good" onClick={handleUndoSyntax}>
                      Undo
                    </button>
                  )}
                </div>
              </div>
            )}

            {!parseState.ok && parseState.error !== null && (
              <div className="parse-err-box" role="alert">
                <strong>
                  {parseState.line !== null ? `Line ${parseState.line}: ` : 'Syntax: '}
                </strong>
                {parseState.error}
              </div>
            )}

            <VnCodeEditor
              value={vnText}
              staged={staged}
              errorLine={parseState.line}
              readOnly={cinematic}
              onChange={handleVnEditorChange}
            />
          </section>

          {cinematic ? (
            <section className="section-card cinematic-rpc-card">
              <div className="section-head">
                <h2>JSON-RPC 2.0 MCP Stream</h2>
                <span className="mono-tag">rev {rev} · {rpcLog.length} calls</span>
              </div>
              <div className="rpc-stream">
                {rpcLog.slice(0, 4).map((entry) => (
                  <div key={entry.seq} className={`rpc-item status-${entry.status}`}>
                    <div className="rpc-summary-btn">
                      <div className="rpc-top">
                        <span className="rpc-id">id:{String(entry.id)}</span>
                        <span className="rpc-meth">
                          {entry.toolName !== null ? entry.toolName : entry.method}
                        </span>
                        <span className={`rpc-badge badge-${entry.status}`}>{entry.statusLabel}</span>
                        <span className="rpc-lat">{entry.latencyMs.toFixed(2)}ms</span>
                      </div>
                      <div className="rpc-note">{entry.summary}</div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : (
            <section className="section-card inspector-mini">
              <div className="section-head">
                <h2>Node Inspector</h2>
                <span className="mono-tag">{selectedNode?.id ?? 'None'}</span>
              </div>
              {selectedNode === null ? (
                <p className="mission-goal">
                  Select any node on the canvas to inspect its properties or stage a dry-run removal.
                </p>
              ) : (
                <div className="node-detail-box">
                  <div className="detail-row">
                    <span>Kind</span>
                    <code>{selectedNode.kind}</code>
                  </div>
                  <div className="detail-row">
                    <span>Position</span>
                    <code>
                      ({selectedNode.x}, {selectedNode.y})
                    </code>
                  </div>
                  <div className="detail-row">
                    <span>Props</span>
                    <code>
                      {selectedNode.props.length > 0
                        ? selectedNode.props.map((p) => `${p.key}=${p.value}`).join(', ')
                        : 'none'}
                    </code>
                  </div>
                  <button
                    type="button"
                    className="tool-action danger full-w"
                    onClick={() =>
                      dispatchRpc({
                        method: 'tools/call',
                        toolName: 'graph_patch',
                        args: { dry_run: true, ops: [{ op: 'remove_node', id: selectedNode.id }] },
                        label: `Remove ${selectedNode.id}`,
                      })
                    }
                  >
                    Stage Remove ‘{selectedNode.id}’
                  </button>
                </div>
              )}
            </section>
          )}
        </aside>
      </main>

      <McpConfigModal open={configOpen} onClose={() => setConfigOpen(false)} />
    </div>
  )
}
