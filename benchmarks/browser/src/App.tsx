// Vein D10 Kill Screen — Live Interactive In-Browser Benchmark Dashboard & CDP Harness.
// Supports `1K / 10K / 100K / 1M` scales. `vein-wasm` uses O(1) SceneDims (zero per-node
// JS heap objects), while `react-flow-tuned` and `canvas2d-baseline` construct standard JS scenes.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type BenchScene,
  type BenchScale,
  type RunnerId,
  computeSceneDims,
  generateScene,
  trajectoryAt,
} from './scene';
import type { RunnerHandle, SingleRunMetrics } from './types';
import { VeinWasmRunner } from './runners/VeinWasmRunner';
import { ReactFlowRunner } from './runners/ReactFlowRunner';
import { Canvas2dRunner } from './runners/Canvas2dRunner';

declare global {
  interface Window {
    __VEIN_BENCH_RESULT__?: SingleRunMetrics;
    __VEIN_BENCH_DONE__?: boolean;
  }
}

interface PerformanceWithMemory extends Performance {
  readonly memory?: {
    readonly usedJSHeapSize: number;
  };
}

function nextFrame(): Promise<number> {
  return new Promise((resolve) => requestAnimationFrame((t) => resolve(t)));
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const k = (sorted.length - 1) * p;
  const lo = Math.floor(k);
  const hi = Math.ceil(k);
  const vLo = sorted[lo] ?? 0;
  const vHi = sorted[hi] ?? vLo;
  return vLo + (vHi - vLo) * (k - lo);
}

function parseQuery(): { runner: RunnerId; scale: BenchScale; autorun: boolean } {
  const sp = new URLSearchParams(window.location.search);
  const r = sp.get('runner');
  const runner: RunnerId =
    r === 'vein-wasm' || r === 'react-flow-tuned' || r === 'canvas2d-baseline'
      ? r
      : 'vein-wasm';
  const nRaw = Number(sp.get('n'));
  const scale: BenchScale =
    nRaw === 1000 || nRaw === 10000 || nRaw === 100000 || nRaw === 1000000 ? nRaw : 1000;
  const autorun = sp.get('autorun') === '1';
  return { runner, scale, autorun };
}

const RUNNER_LABELS: Readonly<Record<RunnerId, string>> = {
  'vein-wasm': 'VEIN BLOOD WASM',
  'react-flow-tuned': 'REACT FLOW 13 (TUNED)',
  'canvas2d-baseline': 'CANVAS2D BASELINE',
};

function formatScale(n: BenchScale): string {
  return n >= 1000000 ? `${n / 1000000}M` : `${n / 1000}K`;
}

export function App() {
  const initial = useMemo(() => parseQuery(), []);
  const [runner, setRunner] = useState<RunnerId>(initial.runner);
  const [scale, setScale] = useState<BenchScale>(initial.scale);
  const [runKey, setRunKey] = useState(0);
  const [running, setRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [results, setResults] = useState<readonly SingleRunMetrics[]>([]);

  const mountStartRef = useRef<number>(performance.now());
  const handleRef = useRef<RunnerHandle | null>(null);
  const autoTriggeredRef = useRef(false);

  const dims = useMemo(() => {
    mountStartRef.current = performance.now();
    return computeSceneDims(scale);
  }, [scale, runner, runKey]);

  // Only allocate JS SceneNode[] / SceneEdge[] objects for JS-scene runners.
  // `vein-wasm` runs strictly from Blood WASM linear memory with zero per-node JS objects!
  const jsScene = useMemo<BenchScene | null>(() => {
    if (runner === 'vein-wasm') return null;
    return generateScene(scale);
  }, [runner, scale, runKey]);

  const executeBenchmark = useCallback(
    async (targetRunner: RunnerId, targetScale: BenchScale, handle: RunnerHandle) => {
      await nextFrame();
      await nextFrame();
      const mountToPaintMs = performance.now() - mountStartRef.current;

      const deltas: number[] = [];
      const workTimes: number[] = [];
      let visibleSum = 0;
      let prevT = await nextFrame();

      for (let f = 0; f < 60; f++) {
        const cam = trajectoryAt(f, dims);
        const w0 = performance.now();
        const drawn = handle.setViewport(cam);
        const w1 = performance.now();
        workTimes.push(w1 - w0);
        visibleSum += drawn;
        const nowT = await nextFrame();
        deltas.push(nowT - prevT);
        prevT = nowT;
      }

      handle.setViewport({ x: 40, y: 40, zoom: 0.85 });
      await nextFrame();
      await nextFrame();

      const editSamples: number[] = [];
      let expectedVal = 7000;
      for (let e = 0; e < 5; e++) {
        expectedVal += 13;
        const e0 = performance.now();
        handle.editNodeZero(expectedVal);
        await nextFrame();
        await nextFrame();
        editSamples.push(performance.now() - e0);
      }
      const observedVal = handle.readNodeZeroValue();
      const validEdit = observedVal === expectedVal;

      const sortedDeltas = [...deltas].sort((a, b) => a - b);
      const sortedWork = [...workTimes].sort((a, b) => a - b);
      const sortedEdits = [...editSamples].sort((a, b) => a - b);
      const perfMem = (performance as PerformanceWithMemory).memory;
      const wasm = handle.wasmInfo?.();

      const metrics: SingleRunMetrics = {
        runner: targetRunner,
        scale: targetScale,
        status: validEdit ? 'ok' : 'error',
        error: validEdit ? undefined : `edit checksum mismatch: expected ${expectedVal}, got ${observedVal}`,
        mountToPaintMs: Number(mountToPaintMs.toFixed(2)),
        panP50Ms: Number(percentile(sortedDeltas, 0.5).toFixed(2)),
        panP95Ms: Number(percentile(sortedDeltas, 0.95).toFixed(2)),
        panP99Ms: Number(percentile(sortedDeltas, 0.99).toFixed(2)),
        panWorkP50Ms: Number(percentile(sortedWork, 0.5).toFixed(3)),
        panFrames: deltas.length,
        editToPaintMs: Number(percentile(sortedEdits, 0.5).toFixed(2)),
        domNodes: document.querySelectorAll('*').length,
        jsHeapMb: perfMem ? Number((perfMem.usedJSHeapSize / (1024 * 1024)).toFixed(2)) : null,
        wasmMemoryMb: wasm ? Number((wasm.memoryBytes / (1024 * 1024)).toFixed(2)) : null,
        wasmBytes: wasm ? wasm.byteLength : null,
        wasmZeroCopy: wasm ? wasm.zeroCopyVerified : null,
        checksum: Math.round(observedVal) ^ Math.round(visibleSum),
        visibleAvg: Math.round(visibleSum / deltas.length),
      };

      window.__VEIN_BENCH_RESULT__ = metrics;
      window.__VEIN_BENCH_DONE__ = true;
      setResults((prev) => [metrics, ...prev.slice(0, 11)]);
      setRunning(false);
    },
    [dims],
  );

  const handleRunnerReady = useCallback(
    (handle: RunnerHandle) => {
      handleRef.current = handle;
      if (initial.autorun && !autoTriggeredRef.current) {
        autoTriggeredRef.current = true;
        setRunning(true);
        void executeBenchmark(runner, scale, handle);
      }
    },
    [initial.autorun, executeBenchmark, runner, scale],
  );

  const handleRunnerError = useCallback(
    (msg: string) => {
      setErrorMsg(msg);
      const errResult: SingleRunMetrics = {
        runner,
        scale,
        status: 'error',
        error: msg,
        mountToPaintMs: 0,
        panP50Ms: 0,
        panP95Ms: 0,
        panP99Ms: 0,
        panWorkP50Ms: 0,
        panFrames: 0,
        editToPaintMs: 0,
        domNodes: document.querySelectorAll('*').length,
        jsHeapMb: null,
        wasmMemoryMb: null,
        wasmBytes: null,
        wasmZeroCopy: null,
        checksum: 0,
        visibleAvg: 0,
      };
      window.__VEIN_BENCH_RESULT__ = errResult;
      window.__VEIN_BENCH_DONE__ = true;
      setRunning(false);
    },
    [runner, scale],
  );

  const runInteractive = () => {
    if (!handleRef.current || running) return;
    setRunning(true);
    setErrorMsg(null);
    void executeBenchmark(runner, scale, handleRef.current);
  };

  useEffect(() => {
    if (!initial.autorun) {
      setErrorMsg(null);
    }
  }, [runner, scale, initial.autorun]);

  const latest = results[0] ?? null;

  return (
    <div className="kill-shell">
      <header className="kill-bar">
        <div className="kill-brand">
          <span className="kill-dot" />
          <span className="kill-title">VEIN · D10 KILL SCREEN</span>
          <span className="kill-sub">SAME-SCENE IN-BROWSER BENCHMARK (1K → 1M)</span>
        </div>

        <div className="kill-controls">
          <div className="seg-group">
            {(['vein-wasm', 'react-flow-tuned', 'canvas2d-baseline'] as const).map((id) => (
              <button
                key={id}
                type="button"
                disabled={running}
                className={`seg-btn ${runner === id ? 'active' : ''}`}
                onClick={() => {
                  setRunner(id);
                  setRunKey((k) => k + 1);
                }}
              >
                {RUNNER_LABELS[id]}
              </button>
            ))}
          </div>

          <div className="seg-group">
            {([1000, 10000, 100000, 1000000] as const).map((n) => (
              <button
                key={n}
                type="button"
                disabled={running}
                className={`seg-btn ${scale === n ? 'active' : ''}`}
                onClick={() => {
                  setScale(n);
                  setRunKey((k) => k + 1);
                }}
              >
                {formatScale(n)}
              </button>
            ))}
          </div>

          <button type="button" className="run-btn" disabled={running} onClick={runInteractive}>
            {running ? 'RUNNING…' : `RUN ${formatScale(scale)} BENCH`}
          </button>
        </div>
      </header>

      <main className="kill-main">
        <section className="stage-pane" key={`${runner}-${scale}-${runKey}`}>
          {runner === 'vein-wasm' && (
            <VeinWasmRunner dims={dims} onReady={handleRunnerReady} onError={handleRunnerError} />
          )}
          {runner === 'react-flow-tuned' && jsScene && (
            <ReactFlowRunner scene={jsScene} onReady={handleRunnerReady} />
          )}
          {runner === 'canvas2d-baseline' && jsScene && (
            <Canvas2dRunner scene={jsScene} onReady={handleRunnerReady} />
          )}
        </section>

        <aside className="receipt-pane">
          <div className="pane-title">LIVE TELEMETRY</div>
          {errorMsg && <div className="err-box">{errorMsg}</div>}
          {latest ? (
            <div className="metric-grid">
              <div className="metric-card">
                <span>MOUNT → PAINT</span>
                <strong>{latest.mountToPaintMs.toFixed(1)} ms</strong>
              </div>
              <div className="metric-card">
                <span>PAN/ZOOM p50 / p95</span>
                <strong>
                  {latest.panP50Ms.toFixed(2)} / {latest.panP95Ms.toFixed(2)} ms
                </strong>
              </div>
              <div className="metric-card">
                <span>EDIT → PAINT</span>
                <strong>{latest.editToPaintMs.toFixed(2)} ms</strong>
              </div>
              <div className="metric-card">
                <span>DOM NODES</span>
                <strong>{latest.domNodes.toLocaleString()}</strong>
              </div>
              <div className="metric-card">
                <span>JS HEAP</span>
                <strong>{latest.jsHeapMb !== null ? `${latest.jsHeapMb} MB` : 'n/a'}</strong>
              </div>
              <div className="metric-card">
                <span>WASM LINEAR MEM</span>
                <strong>{latest.wasmMemoryMb !== null ? `${latest.wasmMemoryMb} MB` : '—'}</strong>
              </div>
            </div>
          ) : (
            <p className="muted-copy">
              Click <strong>RUN {formatScale(scale)} BENCH</strong> to measure Cold Mount, 60-frame
              Pan/Zoom, Single-Node Edit → Paint, JS Heap, WASM Memory, and DOM count.
            </p>
          )}

          <div className="pane-title">RECENT RUNS ({results.length})</div>
          <div className="history-list">
            {results.map((r, i) => (
              <div key={`${r.runner}-${r.scale}-${i}`} className="hist-row">
                <span className="hist-tag">
                  {r.runner === 'vein-wasm' ? 'VEIN' : r.runner === 'react-flow-tuned' ? 'RF13' : 'C2D'}
                </span>
                <span>{formatScale(r.scale)}</span>
                <span>m:{r.mountToPaintMs}ms</span>
                <span>p95:{r.panP95Ms}ms</span>
                <span>h:{r.jsHeapMb ?? '?'}MB</span>
              </div>
            ))}
          </div>
        </aside>
      </main>
    </div>
  );
}
