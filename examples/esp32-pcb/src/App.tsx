// Vein KiCad-Style Node Schematic Builder -> Pure-Blood WASM Capacity-Mesh PCB -> 3D KiCad Board.

import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  MODEL_FILES,
  getComponentNets,
  getNetColor,
  runDrc,
  type Esp32Board,
} from './esp32Board';
import {
  addComponentToBoard,
  connectPinsWithWire,
  createStarterBoard,
  deleteComponentFromBoard,
  disconnectNet,
  exportKicadSch,
  movePcbComponent,
  moveSchematicNode,
  rotateComponentNode,
  runErc,
  setPinNetLabel,
  updateComponentMeta,
  type PinRef,
  type StarterTemplateId,
} from './schematicBuilder';
import { SchematicView } from './views/SchematicView';
import { PcbView } from './views/PcbView';
import { Board3DView, type ModelLoadStats } from './views/Board3DView';
import {
  bootPcbWasm,
  type PcbTheme,
  type PcbWasmBootState,
  type PcbWasmEngine,
  type PcbWasmSnapshot,
} from './wasm/pcbWasm';

type ViewMode = 'schematic' | 'pcb' | '3d' | 'split';
type InspectorTab = 'inspect' | 'bom' | 'nets' | 'erc';

function initialCinematicFromUrl(): boolean {
  return new URLSearchParams(window.location.search).get('cinematic') === '1';
}

function initialViewFromUrl(): ViewMode {
  const params = new URLSearchParams(window.location.search);
  if (params.get('cinematic') === '1') return '3d';
  const v = params.get('view');
  if (v === 'schematic' || v === 'pcb' || v === '3d' || v === 'split') return v;
  return 'schematic';
}

function initialBloodFromUrl(): boolean {
  const params = new URLSearchParams(window.location.search);
  const b = params.get('blood');
  if (b === '0' || b === 'false') return false;
  return true;
}

export function App() {
  const [cinematic, setCinematic] = useState<boolean>(initialCinematicFromUrl);
  const [view, setView] = useState<ViewMode>(initialViewFromUrl);
  const [theme, setTheme] = useState<PcbTheme>('blackboard');
  const [template, setTemplate] = useState<StarterTemplateId>('esp32-devkit');
  const [board, setBoard] = useState<Esp32Board>(() => createStarterBoard('esp32-devkit'));
  const [undoStack, setUndoStack] = useState<readonly Esp32Board[]>([]);
  const [isCustomBoard, setIsCustomBoard] = useState<boolean>(false);
  const [pcbDirty, setPcbDirty] = useState<boolean>(false);

  const [selectedCompId, setSelectedCompId] = useState<string | null>(() => {
    const p = new URLSearchParams(window.location.search).get('select');
    return p ?? 'U1';
  });
  const [selectedNet, setSelectedNet] = useState<string | null>(null);
  const [bloodSurface, setBloodSurface] = useState<boolean>(initialBloodFromUrl);
  const [showMeshOverlay, setShowMeshOverlay] = useState<boolean>(true);
  const [tab, setTab] = useState<InspectorTab>('inspect');
  const [fitTrigger, setFitTrigger] = useState(0);
  const [exportToast, setExportToast] = useState<string | null>(null);
  const [modelStats, setModelStats] = useState<ModelLoadStats>({
    loaded: 0,
    total: Object.keys(MODEL_FILES).length,
    triangles: 0,
    failed: [],
  });

  // Real freestanding Blood WASM PCB Capacity-Mesh Autorouter state
  const [wasmState, setWasmState] = useState<PcbWasmBootState>({ status: 'loading' });
  const [wasmSnapshot, setWasmSnapshot] = useState<PcbWasmSnapshot | null>(null);
  const wasmEngineRef = useRef<PcbWasmEngine | null>(null);
  const boardRef = useRef<Esp32Board>(board);
  boardRef.current = board;

  useEffect(() => {
    let cancelled = false;
    void bootPcbWasm('./vein-pcb.wasm').then((res) => {
      if (cancelled) {
        if (res.status === 'ready') res.engine.dispose();
        return;
      }
      if (res.status === 'ready') {
        wasmEngineRef.current = res.engine;
        const b = boardRef.current;
        let snap = res.engine.autoroute(4, b.widthMm, b.heightMm);
        if (initialCinematicFromUrl()) {
          res.engine.optimize(b.widthMm, b.heightMm);
          snap = res.engine.matchUsb(b.widthMm, b.heightMm);
        }
        setWasmSnapshot(snap);
      }
      setWasmState(res);
    });
    return () => {
      cancelled = true;
      wasmEngineRef.current?.dispose();
      wasmEngineRef.current = null;
    };
  }, []);

  const commitBoardEdit = useCallback((next: Esp32Board, pushHistory = true) => {
    setBoard((prev) => {
      if (pushHistory) {
        setUndoStack((st) => [...st.slice(-24), prev]);
      }
      return next;
    });
    setIsCustomBoard(true);
    setPcbDirty(true);
  }, []);

  const syncCustomToWasm = useCallback((targetBoard: Esp32Board) => {
    const eng = wasmEngineRef.current;
    if (!eng) return;
    const snap = eng.compileCustomBoard(targetBoard, 4);
    setWasmSnapshot(snap);
    setPcbDirty(false);
  }, []);

  const handleLoadTemplate = useCallback((nextTpl: StarterTemplateId) => {
    const nextBoard = createStarterBoard(nextTpl);
    setTemplate(nextTpl);
    setUndoStack([]);
    setBoard(nextBoard);
    setSelectedCompId(nextBoard.components[0]?.id ?? null);
    setSelectedNet(null);
    setFitTrigger((n) => n + 1);
    const eng = wasmEngineRef.current;
    if (!eng) return;
    if (nextTpl === 'esp32-devkit') {
      setIsCustomBoard(false);
      setWasmSnapshot(eng.resetToEsp32Preset(4, nextBoard.widthMm, nextBoard.heightMm));
      setPcbDirty(false);
    } else {
      setIsCustomBoard(true);
      setWasmSnapshot(eng.compileCustomBoard(nextBoard, 4));
      setPcbDirty(false);
    }
  }, []);

  const handleUndo = useCallback(() => {
    setUndoStack((st) => {
      if (st.length === 0) return st;
      const prev = st[st.length - 1]!;
      setBoard(prev);
      setPcbDirty(true);
      return st.slice(0, -1);
    });
  }, []);

  const handleAddComponent = useCallback(
    (catalogKey: string, schX?: number, schY?: number) => {
      const res = addComponentToBoard(boardRef.current, catalogKey, schX, schY);
      if (!res.compId) return;
      commitBoardEdit(res.board, true);
      setSelectedCompId(res.compId);
      setSelectedNet(null);
      setTab('inspect');
    },
    [commitBoardEdit],
  );

  const handleMoveSchematicNode = useCallback((compId: string, schX: number, schY: number) => {
    setBoard((prev) => moveSchematicNode(prev, compId, schX, schY));
  }, []);

  const handleMovePcbComponent = useCallback((compId: string, pcbX: number, pcbY: number) => {
    setBoard((prev) => movePcbComponent(prev, compId, pcbX, pcbY));
    setIsCustomBoard(true);
    setPcbDirty(true);
  }, []);

  const handleCommitPcbMove = useCallback(() => {
    syncCustomToWasm(boardRef.current);
  }, [syncCustomToWasm]);

  const handleRotateComponent = useCallback(
    (compId: string) => {
      const next = rotateComponentNode(boardRef.current, compId);
      commitBoardEdit(next, true);
    },
    [commitBoardEdit],
  );

  const handleDeleteComponent = useCallback(
    (compId: string) => {
      const next = deleteComponentFromBoard(boardRef.current, compId);
      commitBoardEdit(next, true);
      setSelectedCompId((cur) => (cur === compId ? null : cur));
    },
    [commitBoardEdit],
  );

  const handleConnectPins = useCallback(
    (from: PinRef, to: PinRef, flipBend: boolean) => {
      const res = connectPinsWithWire(boardRef.current, from, to, flipBend);
      if (!res.net) return;
      commitBoardEdit(res.board, true);
      setSelectedNet(res.net);
    },
    [commitBoardEdit],
  );

  const handleDisconnectNet = useCallback(
    (net: string) => {
      const next = disconnectNet(boardRef.current, net);
      commitBoardEdit(next, true);
      setSelectedNet(null);
    },
    [commitBoardEdit],
  );

  const handleUpdatePcbFromSchematic = useCallback(() => {
    syncCustomToWasm(boardRef.current);
  }, [syncCustomToWasm]);

  const handleSwitchView = useCallback(
    (nextView: ViewMode) => {
      setView(nextView);
      if ((nextView === 'pcb' || nextView === '3d' || nextView === 'split') && pcbDirty && wasmEngineRef.current) {
        syncCustomToWasm(boardRef.current);
      }
    },
    [pcbDirty, syncCustomToWasm],
  );

  const handleAutoroute = useCallback(() => {
    const eng = wasmEngineRef.current;
    if (!eng) return;
    if (isCustomBoard || pcbDirty) {
      syncCustomToWasm(boardRef.current);
    } else {
      setWasmSnapshot(eng.autoroute(4, boardRef.current.widthMm, boardRef.current.heightMm));
    }
  }, [isCustomBoard, pcbDirty, syncCustomToWasm]);

  const handleOptimize = useCallback(() => {
    const eng = wasmEngineRef.current;
    if (!eng) return;
    setWasmSnapshot(eng.optimize(boardRef.current.widthMm, boardRef.current.heightMm));
  }, []);

  const handleMatchUsb = useCallback(() => {
    const eng = wasmEngineRef.current;
    if (!eng) return;
    setWasmSnapshot(eng.matchUsb(boardRef.current.widthMm, boardRef.current.heightMm));
  }, []);

  const handleExportKicad = useCallback(() => {
    const content = exportKicadSch(boardRef.current);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${boardRef.current.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.kicad_sch`;
    a.click();
    URL.revokeObjectURL(url);
    setExportToast(`Exported ${a.download} (${content.length} B)`);
    window.setTimeout(() => setExportToast(null), 2800);
  }, []);

  const liveTraces = wasmSnapshot ? wasmSnapshot.traces : board.traces;
  const liveVias = wasmSnapshot ? wasmSnapshot.vias : board.vias;
  const liveMeshCells = wasmSnapshot ? wasmSnapshot.meshCells : [];

  const fallbackDrc = useMemo(() => runDrc(board), [board]);
  const erc = useMemo(() => runErc(board), [board]);
  const drcViolationCount = wasmSnapshot ? wasmSnapshot.metrics.drcViolations : fallbackDrc.violations.length;

  const selectedComp = useMemo(
    () => board.components.find((c) => c.id === selectedCompId) ?? null,
    [board.components, selectedCompId],
  );

  const handleSelectComp = useCallback((id: string | null) => {
    setSelectedCompId(id);
    if (id !== null) {
      setSelectedNet(null);
      setTab('inspect');
    }
  }, []);

  const handleSelectNet = useCallback((net: string | null) => {
    setSelectedNet(net);
    if (net !== null) {
      setSelectedCompId(null);
      setTab('nets');
    }
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === '1') handleSwitchView('schematic');
      else if (e.key === '2') handleSwitchView('pcb');
      else if (e.key === '3') handleSwitchView('3d');
      else if (e.key === '4') handleSwitchView('split');
      else if (e.key.toLowerCase() === 'b') setBloodSurface((v) => !v);
      else if (e.key.toLowerCase() === 'f') setFitTrigger((n) => n + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleSwitchView]);

  const netComponents = useMemo(() => {
    if (!selectedNet) return [];
    return board.components.filter((c) => c.pins.some((p) => p.net === selectedNet));
  }, [board.components, selectedNet]);

  return (
    <div className={`app-shell theme-${theme} ${cinematic ? 'cinematic-mode' : ''}`}>
      {!cinematic && (
      <header className="topbar">
        <div className="brand">
          <span className="brand-dot" />
          <span className="brand-title">Vein</span>
          <span className="brand-sep">·</span>
          <select
            aria-label="Circuit template"
            data-testid="template-select"
            className="template-select"
            value={template}
            onChange={(e) => handleLoadTemplate(e.target.value as StarterTemplateId)}
          >
            <option value="esp32-devkit">ESP32-S3 DevKit</option>
            <option value="led-blinker">USB-C LED Circuit</option>
            <option value="blank">Blank Schematic Sheet</option>
          </select>
        </div>

        <nav className="mode-switch" aria-label="Board View Switcher">
          <button
            type="button"
            data-view="schematic"
            className={`mode-btn ${view === 'schematic' ? 'active' : ''}`}
            onClick={() => handleSwitchView('schematic')}
          >
            <span className="mode-num">1</span> Schematic
          </button>
          <button
            type="button"
            data-view="pcb"
            className={`mode-btn ${view === 'pcb' ? 'active' : ''}`}
            onClick={() => handleSwitchView('pcb')}
          >
            <span className="mode-num">2</span> PCB Layout
          </button>
          <button
            type="button"
            data-view="3d"
            className={`mode-btn ${view === '3d' ? 'active' : ''}`}
            onClick={() => handleSwitchView('3d')}
          >
            <span className="mode-num">3</span> 3D Board
          </button>
          <button
            type="button"
            data-view="split"
            className={`mode-btn ${view === 'split' ? 'active' : ''}`}
            onClick={() => handleSwitchView('split')}
          >
            <span className="mode-num">4</span> Split
          </button>
        </nav>

        <div className="topbar-right">
          <span
            data-wasm-status={wasmState.status}
            data-testid="pcb-wasm-badge"
            className={`badge ${wasmState.status === 'ready' ? 'badge-ok' : wasmState.status === 'error' ? 'badge-err' : 'badge-lib'}`}
            title={
              wasmState.status === 'ready'
                ? `vein-pcb.wasm (${(wasmState.rawBytes / 1024).toFixed(1)} KB raw, 0 imports)`
                : wasmState.status === 'error'
                  ? wasmState.message
                  : 'Loading /vein-pcb.wasm'
            }
          >
            {wasmState.status === 'ready'
              ? `Blood WASM · ${(wasmSnapshot?.metrics.elapsedMs ?? 0).toFixed(2)} ms · DRC ${drcViolationCount}`
              : wasmState.status === 'error'
                ? 'WASM Error'
                : 'Loading WASM…'}
          </span>

          <button
            type="button"
            data-testid="btn-export-kicad"
            className="action-btn"
            onClick={handleExportKicad}
            title="Download genuine KiCad 8 S-expression (.kicad_sch) schematic file"
          >
            .kicad_sch
          </button>

          {view === '3d' ? (
            <>
              <span className="badge badge-lib">
                {modelStats.loaded > 0
                  ? `${modelStats.loaded}/${modelStats.total} KiCad 3D`
                  : `${Object.keys(MODEL_FILES).length} KiCad WRL`}
              </span>
              <button
                type="button"
                className={`action-btn ${bloodSurface ? 'blood-on' : ''}`}
                onClick={() => setBloodSurface((v) => !v)}
              >
                Blood Surface
              </button>
              <button
                type="button"
                className="action-btn"
                onClick={() => {
                  const eng = wasmEngineRef.current;
                  if (eng) {
                    if (isCustomBoard || pcbDirty) {
                      eng.compileCustomBoard(boardRef.current, 4);
                    } else {
                      eng.autoroute(4, boardRef.current.widthMm, boardRef.current.heightMm);
                    }
                    eng.optimize(boardRef.current.widthMm, boardRef.current.heightMm);
                    setWasmSnapshot(eng.matchUsb(boardRef.current.widthMm, boardRef.current.heightMm));
                  }
                  setShowMeshOverlay(true);
                  setView('3d');
                  setCinematic(true);
                }}
              >
                Cinematic
              </button>
            </>
          ) : (
            <>
              <div className="theme-pills" role="group" aria-label="Canvas theme">
                <button
                  type="button"
                  data-theme="blackboard"
                  className={`theme-pill ${theme === 'blackboard' ? 'active' : ''}`}
                  onClick={() => setTheme('blackboard')}
                >
                  Blackboard
                </button>
                <button
                  type="button"
                  data-theme="paper"
                  className={`theme-pill ${theme === 'paper' ? 'active' : ''}`}
                  onClick={() => setTheme('paper')}
                >
                  Paper
                </button>
              </div>
              <button type="button" className="action-btn" onClick={() => setFitTrigger((n) => n + 1)}>
                Fit
              </button>
            </>
          )}
        </div>
      </header>
      )}

      {exportToast && <div className="export-toast">{exportToast}</div>}

      <main className="workspace">
        <section className={`viewport ${view === 'split' ? 'viewport-split' : ''}`}>
          {(view === 'schematic' || view === 'split') && (
            <div className="split-pane">
              <SchematicView
                board={board}
                theme={theme}
                erc={erc}
                canUndo={undoStack.length > 0}
                pcbDirty={pcbDirty}
                selectedCompId={selectedCompId}
                selectedNet={selectedNet}
                onSelectComponent={handleSelectComp}
                onSelectNet={handleSelectNet}
                onAddComponent={handleAddComponent}
                onMoveComponent={handleMoveSchematicNode}
                onRotateComponent={handleRotateComponent}
                onDeleteComponent={handleDeleteComponent}
                onConnectPins={handleConnectPins}
                onDisconnectNet={handleDisconnectNet}
                onUndo={handleUndo}
                onUpdatePcb={handleUpdatePcbFromSchematic}
                fitTrigger={fitTrigger}
              />
            </div>
          )}
          {view === 'pcb' && (
            <PcbView
              board={board}
              theme={theme}
              traces={liveTraces}
              vias={liveVias}
              meshCells={liveMeshCells}
              wasmSnapshot={wasmSnapshot}
              wasmReady={wasmState.status === 'ready'}
              selectedCompId={selectedCompId}
              selectedNet={selectedNet}
              onSelectComponent={handleSelectComp}
              onSelectNet={handleSelectNet}
              onMovePcbComponent={handleMovePcbComponent}
              onCommitPcbMove={handleCommitPcbMove}
              onAutoroute={handleAutoroute}
              onOptimize={handleOptimize}
              onMatchUsb={handleMatchUsb}
              fitTrigger={fitTrigger}
            />
          )}
          {(view === '3d' || view === 'split') && (
            <div className="split-pane">
              <Board3DView
                board={board}
                traces={liveTraces}
                vias={liveVias}
                meshCells={liveMeshCells}
                selectedCompId={selectedCompId}
                selectedNet={selectedNet}
                bloodSurface={bloodSurface}
                showMeshOverlay={showMeshOverlay}
                cinematic={cinematic}
                onToggleMeshOverlay={() => setShowMeshOverlay((v) => !v)}
                onSelectComponent={handleSelectComp}
                onStatsChange={setModelStats}
              />
            </div>
          )}
        </section>

        {!cinematic && (
        <aside className="inspector">
          <div className="insp-tabs insp-tabs-4">
            <button
              type="button"
              className={`insp-tab ${tab === 'inspect' ? 'active' : ''}`}
              onClick={() => setTab('inspect')}
            >
              Inspect
            </button>
            <button
              type="button"
              className={`insp-tab ${tab === 'bom' ? 'active' : ''}`}
              onClick={() => setTab('bom')}
            >
              BOM ({board.components.length})
            </button>
            <button
              type="button"
              className={`insp-tab ${tab === 'nets' ? 'active' : ''}`}
              onClick={() => setTab('nets')}
            >
              Nets ({board.nets.length})
            </button>
            <button
              type="button"
              className={`insp-tab ${tab === 'erc' ? 'active' : ''}`}
              onClick={() => setTab('erc')}
            >
              ERC ({erc.errors})
            </button>
          </div>

          <div className="insp-body">
            {tab === 'inspect' && selectedComp && (
              <div className="detail-stack">
                <div className="detail-head">
                  <input
                    aria-label="Component designator"
                    data-testid="edit-refdes"
                    className="designator-input"
                    value={selectedComp.id}
                    onChange={(e) => {
                      const res = updateComponentMeta(board, selectedComp.id, { id: e.target.value });
                      commitBoardEdit(res.board, false);
                      setSelectedCompId(res.nextId);
                    }}
                  />
                  <input
                    aria-label="Component value"
                    data-testid="edit-value"
                    className="value-input"
                    value={selectedComp.value}
                    onChange={(e) => {
                      const res = updateComponentMeta(board, selectedComp.id, { value: e.target.value });
                      commitBoardEdit(res.board, false);
                    }}
                  />
                </div>
                <p className="part-desc">{selectedComp.partName}</p>

                <div className="comp-actions">
                  <button
                    type="button"
                    className="action-btn"
                    onClick={() => handleRotateComponent(selectedComp.id)}
                  >
                    Rotate 90° (R)
                  </button>
                  <button
                    type="button"
                    className="action-btn danger-btn"
                    onClick={() => handleDeleteComponent(selectedComp.id)}
                  >
                    Delete
                  </button>
                </div>

                <div className="meta-grid">
                  <div className="meta-row">
                    <span>Footprint</span>
                    <strong>{selectedComp.footprint}</strong>
                  </div>
                  <div className="meta-row">
                    <span>PCB Coords</span>
                    <strong>
                      {selectedComp.pcbX.toFixed(1)}, {selectedComp.pcbY.toFixed(1)} mm · {selectedComp.rot3dDeg}°
                    </strong>
                  </div>
                  <div className="meta-row">
                    <span>LCSC Ref</span>
                    <strong className="accent-gold">{selectedComp.lcscId}</strong>
                  </div>
                  <div className="meta-row meta-col">
                    <span>3D Model Source</span>
                    <code className="lib-code">{selectedComp.kicadPath}</code>
                  </div>
                </div>

                <div className="section-label">Connected Nets ({getComponentNets(selectedComp).length})</div>
                <div className="net-chips">
                  {getComponentNets(selectedComp).map((net) => (
                    <button
                      key={net}
                      type="button"
                      className={`net-chip ${selectedNet === net ? 'active' : ''}`}
                      onClick={() => handleSelectNet(net)}
                    >
                      <i style={{ background: getNetColor(net) }} />
                      {net}
                    </button>
                  ))}
                </div>

                <div className="section-label">Pins &amp; Net Labels (editable)</div>
                <div className="pin-table">
                  {selectedComp.pins.map((p) => (
                    <div
                      key={`${p.num}-${p.name}`}
                      className={`pin-row pin-row-edit ${selectedNet === p.net && p.net ? 'active' : ''}`}
                    >
                      <span className="pin-num">#{p.num}</span>
                      <span className="pin-name">{p.name}</span>
                      <input
                        aria-label={`Net for ${selectedComp.id} pin ${p.num}`}
                        className="pin-net-input"
                        style={{ color: p.net ? getNetColor(p.net) : undefined }}
                        placeholder="NC"
                        value={p.net}
                        onChange={(e) => {
                          const next = setPinNetLabel(board, selectedComp.id, p.num, e.target.value);
                          commitBoardEdit(next, false);
                        }}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === 'inspect' && !selectedComp && (
              <div className="empty-state">
                <div className="section-label">Board Summary</div>
                <div className="meta-grid">
                  <div className="meta-row">
                    <span>Outline</span>
                    <strong>{board.widthMm.toFixed(1)} × {board.heightMm.toFixed(1)} × {board.thicknessMm} mm</strong>
                  </div>
                  <div className="meta-row">
                    <span>Nodes / Nets</span>
                    <strong>{board.components.length} parts · {board.nets.length} nets</strong>
                  </div>
                  <div className="meta-row">
                    <span>Traces / Vias</span>
                    <strong>{liveTraces.length} traces · {liveVias.length} vias</strong>
                  </div>
                  <div className="meta-row">
                    <span>ERC / DRC</span>
                    <strong>{erc.errors} ERC err · {drcViolationCount} DRC</strong>
                  </div>
                </div>
                <p className="hint-text">
                  Place components from the left Library, click any pin dot to wire orthogonal nets, edit pin labels,
                  and press <strong>F8</strong> to autoroute your live schematic in pure-Blood <code>vein-pcb.wasm</code> &amp; 3D.
                </p>
              </div>
            )}

            {tab === 'bom' && (
              <div className="list-stack">
                {board.components.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`list-row ${selectedCompId === c.id ? 'active' : ''}`}
                    onClick={() => handleSelectComp(c.id)}
                  >
                    <span className="row-id">{c.id}</span>
                    <span className="row-main">{c.value}</span>
                    <span className="row-sub">{c.lcscId}</span>
                  </button>
                ))}
              </div>
            )}

            {tab === 'nets' && (
              <div className="list-stack">
                {selectedNet && (
                  <div className="net-banner">
                    <div>
                      <span className="section-label">Cross-Probing Net</span>
                      <strong style={{ color: getNetColor(selectedNet) }}>{selectedNet}</strong>
                    </div>
                    <div className="net-parts">
                      {netComponents.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          className="mini-part"
                          onClick={() => handleSelectComp(c.id)}
                        >
                          {c.id}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {board.nets.map((n) => (
                  <button
                    key={n.name}
                    type="button"
                    className={`list-row ${selectedNet === n.name ? 'active' : ''}`}
                    onClick={() => handleSelectNet(selectedNet === n.name ? null : n.name)}
                  >
                    <span className="net-dot" style={{ background: n.color }} />
                    <span className="row-main">{n.name}</span>
                    <span className="row-sub">{n.category}</span>
                  </button>
                ))}
              </div>
            )}

            {tab === 'erc' && (
              <div className="list-stack">
                <div className="meta-grid">
                  <div className="meta-row">
                    <span>ERC Errors</span>
                    <strong style={{ color: erc.errors > 0 ? '#FC6255' : '#83C167' }}>{erc.errors}</strong>
                  </div>
                  <div className="meta-row">
                    <span>ERC Warnings</span>
                    <strong style={{ color: '#F0AC5F' }}>{erc.warnings}</strong>
                  </div>
                </div>
                {erc.issues.length === 0 ? (
                  <p className="hint-text">All pins wired and electrical rules clean.</p>
                ) : (
                  erc.issues.map((issue, i) => (
                    <button
                      key={`${issue.code}-${i}`}
                      type="button"
                      className={`list-row erc-row ${issue.severity}`}
                      onClick={() => {
                        if (issue.compId) handleSelectComp(issue.compId);
                        else if (issue.net) handleSelectNet(issue.net);
                      }}
                    >
                      <span className={`erc-dot ${issue.severity}`} />
                      <span className="row-main">{issue.message}</span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        </aside>
        )}
      </main>
    </div>
  );
}
