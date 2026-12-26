// VEIN // 6502 Gate-Level CPU & 64-Universe Fault Lab
// 100% real Blood WASM execution via `vein-cpu6502.wasm` (2,998 real MOS 6502 gates × 64 parallel universes).

import React, { useCallback, useEffect, useRef, useState } from "react";
import { SchematicCanvas } from "./components/SchematicCanvas";
import { TelemetryDock } from "./components/TelemetryDock";
import { UniverseGrid } from "./components/UniverseGrid";
import { disassembleRom } from "./roms";
import type {
  CpuSnapshot,
  CycleWaveSample,
  DisasmLine,
  FaultKind,
  ProgramId,
  VisualTheme,
} from "./types";
import {
  bootCpu6502Wasm,
  type CpuWasmBootState,
  type Cpu6502WasmEngine,
} from "./wasm/cpuWasm";

function initialCinematicFromUrl(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("cinematic") === "1";
}

function sampleFromSnapshot(snap: CpuSnapshot, laneIdx: number): CycleWaveSample {
  const ln = snap.lanes[laneIdx] ?? snap.lanes[0];
  let carryBits = 0;
  for (let i = 48; i <= 55 && i < snap.sites.length; i += 1) {
    const s = snap.sites[i];
    if (s && ((s.valMask >> BigInt(laneIdx)) & 1n) !== 0n) {
      carryBits |= 1 << (i - 48);
    }
  }
  return {
    cycle: snap.summary.cycle,
    pc: ln?.pc ?? 0,
    acc: ln?.a ?? 0,
    xReg: ln?.x ?? 0,
    aluCarry: carryBits,
    flags: ln?.flags ?? 0,
    diverged: snap.summary.detectedCount,
    xCorrupt: snap.summary.xCorruptedCount,
  };
}

export function App(): React.JSX.Element {
  const [cinematic, setCinematic] = useState<boolean>(initialCinematicFromUrl);
  const [wasmState, setWasmState] = useState<CpuWasmBootState>({ status: "loading" });
  const [programId, setProgramId] = useState<ProgramId>(1); // PulseMatrix
  const [snapshot, setSnapshot] = useState<CpuSnapshot | null>(null);
  const [waveHistory, setWaveHistory] = useState<readonly CycleWaveSample[]>([]);
  const [romListing, setRomListing] = useState<readonly DisasmLine[]>([]);
  const [selectedLane, setSelectedLane] = useState<number>(0);
  const [selectedSite, setSelectedSite] = useState<number | null>(null);
  const [faultTool, setFaultTool] = useState<FaultKind>(1); // Default click tool: SA0
  const [running, setRunning] = useState<boolean>(true);
  const [theme, setTheme] = useState<VisualTheme>("blackboard");

  const engineRef = useRef<Cpu6502WasmEngine | null>(null);
  const runningRef = useRef<boolean>(running);
  const selectedLaneRef = useRef<number>(selectedLane);
  runningRef.current = running;
  selectedLaneRef.current = selectedLane;

  const pushWaveSample = useCallback((snap: CpuSnapshot, laneIdx: number): void => {
    const next = sampleFromSnapshot(snap, laneIdx);
    setWaveHistory((prev) => (prev.length >= 28 ? [...prev.slice(prev.length - 27), next] : [...prev, next]));
  }, []);

  const refreshSnapshot = useCallback((lastStepUs = 0): void => {
    const eng = engineRef.current;
    if (!eng) return;
    const snap = eng.readSnapshot(lastStepUs);
    setSnapshot(snap);
    pushWaveSample(snap, selectedLaneRef.current);
  }, [pushWaveSample]);

  // Boot freestanding zero-import Blood `vein-cpu6502.wasm`
  useEffect(() => {
    let cancelled = false;
    void bootCpu6502Wasm("./vein-cpu6502.wasm", 1).then((res) => {
      if (cancelled) {
        if (res.status === "ready") res.engine.dispose();
        return;
      }
      if (res.status === "ready") {
        engineRef.current = res.engine;
        setRomListing(disassembleRom(res.engine.readRomBytes()));
        // Arm all 63 live fault universes and clock 18 cycles step-by-step so the silicon buses,
        // live logic-analyzer waveforms, and 8x8 64-universe jewel matrix glow immediately on frame 1!
        res.engine.inject63Preset();
        const history: CycleWaveSample[] = [];
        let lastSnap: CpuSnapshot | null = null;
        for (let k = 0; k < 18; k += 1) {
          const us = res.engine.step(1);
          const snap = res.engine.readSnapshot(us);
          lastSnap = snap;
          history.push(sampleFromSnapshot(snap, 0));
        }
        if (lastSnap) {
          setSnapshot(lastSnap);
          setWaveHistory(history);
          const firstHit = lastSnap.lanes.find((l) => l.lane > 0 && (l.diverged || l.xCorrupted));
          if (firstHit) setSelectedLane(firstHit.lane);
        }
      }
      setWasmState(res);
    });
    return () => {
      cancelled = true;
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  // Live clock loop when RUN is active (real Blood WASM stepping across all 64 parallel universes!)
  useEffect(() => {
    if (!running || wasmState.status !== "ready") return;
    const intervalMs = cinematic ? 140 : 130;
    const timer = window.setInterval(() => {
      const eng = engineRef.current;
      if (!eng || !runningRef.current) return;
      const us = eng.step(1);
      const snap = eng.readSnapshot(us);
      setSnapshot(snap);
      pushWaveSample(snap, selectedLaneRef.current);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [running, wasmState.status, cinematic, pushWaveSample]);

  const handleSelectProgram = useCallback(
    (nextId: ProgramId): void => {
      setProgramId(nextId);
      const eng = engineRef.current;
      if (!eng) return;
      eng.reset(nextId);
      eng.inject63Preset();
      setRomListing(disassembleRom(eng.readRomBytes()));
      const history: CycleWaveSample[] = [];
      let snap: CpuSnapshot | null = null;
      for (let k = 0; k < 14; k += 1) {
        const us = eng.step(1);
        snap = eng.readSnapshot(us);
        history.push(sampleFromSnapshot(snap, selectedLaneRef.current));
      }
      if (snap) {
        setSnapshot(snap);
        setWaveHistory(history);
      }
    },
    [],
  );

  const handleStep = useCallback((): void => {
    const eng = engineRef.current;
    if (!eng) return;
    setRunning(false);
    const us = eng.step(1);
    const snap = eng.readSnapshot(us);
    setSnapshot(snap);
    pushWaveSample(snap, selectedLaneRef.current);
  }, [pushWaveSample]);

  const handleReset = useCallback((): void => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.reset(programId);
    setWaveHistory([]);
    refreshSnapshot(0);
  }, [programId, refreshSnapshot]);

  const handleInject63 = useCallback((): void => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.inject63Preset();
    const us = eng.step(6);
    const snap = eng.readSnapshot(us);
    setSnapshot(snap);
    pushWaveSample(snap, selectedLaneRef.current);
    const firstHit = snap.lanes.find((l) => l.lane > 0 && (l.xCorrupted || l.diverged));
    if (firstHit) setSelectedLane(firstHit.lane);
  }, [pushWaveSample]);

  const handleClearFaults = useCallback((): void => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.clearFaults();
    eng.reset(programId);
    const us = eng.step(4);
    const snap = eng.readSnapshot(us);
    setSnapshot(snap);
    setWaveHistory([sampleFromSnapshot(snap, 0)]);
    setSelectedLane(0);
  }, [programId]);

  const handleSetLaneFault = useCallback(
    (lane: number, siteId: number, kind: FaultKind): void => {
      const eng = engineRef.current;
      if (!eng || lane <= 0 || lane > 63) return;
      eng.injectFault(lane, siteId, kind);
      const us = eng.step(1);
      const snap = eng.readSnapshot(us);
      setSnapshot(snap);
      pushWaveSample(snap, lane);
    },
    [pushWaveSample],
  );

  const handleInjectAtSite = useCallback(
    (siteId: number): void => {
      const targetLane = selectedLane === 0 ? 1 : selectedLane;
      if (selectedLane === 0) setSelectedLane(1);
      handleSetLaneFault(targetLane, siteId, faultTool);
    },
    [selectedLane, faultTool, handleSetLaneFault],
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (ev: KeyboardEvent): void => {
      if (ev.target instanceof HTMLInputElement) return;
      if (ev.key === " ") {
        ev.preventDefault();
        setRunning((r) => !r);
      } else if (ev.key === "s" || ev.key === "S") {
        handleStep();
      } else if (ev.key === "r" || ev.key === "R") {
        handleReset();
      } else if (ev.key === "f" || ev.key === "F") {
        handleInject63();
      } else if (ev.key === "b" || ev.key === "B") {
        setTheme((t) => (t === "blackboard" ? "paper" : "blackboard"));
      } else if (ev.key === "Escape" && cinematic) {
        setCinematic(false);
      } else if (ev.key === "1") {
        handleSelectProgram(0);
      } else if (ev.key === "2") {
        handleSelectProgram(1);
      } else if (ev.key === "3") {
        handleSelectProgram(2);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleStep, handleReset, handleInject63, handleSelectProgram, cinematic]);

  const ready = wasmState.status === "ready";

  return (
    <div className={`lab-root theme-${theme} ${cinematic ? "cinematic-mode" : ""}`}>
      {!cinematic && (
        <header className="topbar">
          <div className="brand-block">
            <div className="brand-wordmark">
              Vein <span>//</span> 6502 Silicon Fault Lab
            </div>
            <div
              data-wasm-status={wasmState.status}
              data-testid="wasm-badge"
              className={`wasm-pill ${wasmState.status}`}
              title={
                wasmState.status === "ready"
                  ? `vein-cpu6502.wasm (${(wasmState.rawBytes / 1024).toFixed(1)} KB raw, 0 imports)`
                  : wasmState.status === "error"
                    ? wasmState.message
                    : "Loading /vein-cpu6502.wasm"
              }
            >
              <span className="wasm-dot" />
              {wasmState.status === "ready"
                ? `Blood WASM · ${wasmState.gateCount.toLocaleString()} gates · 64 lanes`
                : wasmState.status === "error"
                  ? "WASM Error"
                  : "Loading WASM…"}
            </div>
          </div>

          <nav className="cmd-group rom-pills" aria-label="6502 Demo ROMs">
            {(
              [
                [0, "Fibonacci"],
                [1, "Pulse Matrix"],
                [2, "Checksum"],
              ] as readonly [ProgramId, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                data-program={id}
                className={`cmd-btn pill ${programId === id ? "active" : ""}`}
                disabled={!ready}
                onClick={() => handleSelectProgram(id)}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="cmd-group">
            <button type="button" data-testid="btn-step" className="cmd-btn" disabled={!ready} onClick={handleStep}>
              Step
            </button>
            <button
              type="button"
              data-testid="btn-run"
              className={`cmd-btn ${running ? "active" : ""}`}
              disabled={!ready}
              onClick={() => setRunning((r) => !r)}
            >
              {running ? "Pause" : "Run"}
            </button>
            <button type="button" data-testid="btn-reset" className="cmd-btn" disabled={!ready} onClick={handleReset}>
              Reset
            </button>
            <button
              type="button"
              data-testid="btn-inject63"
              className="cmd-btn primary"
              disabled={!ready}
              onClick={handleInject63}
            >
              Inject 63 Faults
            </button>
            <button
              type="button"
              data-testid="btn-clear-faults"
              className="cmd-btn amber"
              disabled={!ready}
              onClick={handleClearFaults}
            >
              Clear
            </button>
            <button
              type="button"
              data-testid="btn-theme"
              className="cmd-btn"
              onClick={() => setTheme((t) => (t === "blackboard" ? "paper" : "blackboard"))}
            >
              {theme === "blackboard" ? "Blackboard" : "Paper"}
            </button>
            <button
              type="button"
              className="cmd-btn gold-btn"
              onClick={() => setCinematic(true)}
            >
              Cinematic
            </button>
          </div>
        </header>
      )}

      <main className="workspace-grid">
        {!cinematic && (
          <TelemetryDock
            snapshot={snapshot}
            programId={programId}
            selectedLane={selectedLane}
            romListing={romListing}
          />
        )}
        <SchematicCanvas
          snapshot={snapshot}
          waveHistory={waveHistory}
          romListing={romListing}
          selectedLane={selectedLane}
          selectedSite={selectedSite}
          faultTool={faultTool}
          theme={theme}
          cinematic={cinematic}
          onSelectLane={setSelectedLane}
          onSelectSite={setSelectedSite}
          onInjectAtSite={handleInjectAtSite}
          onChangeFaultTool={setFaultTool}
        />
        {!cinematic && (
          <UniverseGrid
            snapshot={snapshot}
            selectedLane={selectedLane}
            onSelectLane={setSelectedLane}
            onSetLaneFault={handleSetLaneFault}
          />
        )}
      </main>

      {wasmState.status === "error" && (
        <div className="error-overlay" role="alert">
          <div className="error-card">
            <strong>Failed to load freestanding Blood WASM (`/vein-cpu6502.wasm`)</strong>
            <p style={{ margin: "8px 0 0", opacity: 0.8 }}>{wasmState.message}</p>
          </div>
        </div>
      )}
    </div>
  );
}
