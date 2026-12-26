import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  formatShortModule,
  formatShortSymbol,
  hitTestDagLayout,
  type HitTestResult,
} from "./data/dagLayout.ts";
import {
  KIND_LABELS,
  computeProofCone,
  loadRiemannGraph,
  type LoadedRiemannGraph,
  type ProofCone,
} from "./data/graphLoader.ts";
import {
  BlackboardWebGL2Renderer,
  getKindColorCss,
  type ThemeMode,
} from "./renderer/BlackboardWebGL2.ts";
import { renderRealLeanNodeGraph } from "./renderer/NodeGraphRenderer.ts";
import {
  MAX_SPAN_W,
  MIN_SPAN_W,
  OVERVIEW_SPAN_W,
  SPEED_NODES_PER_SEC,
  getApexHeroCamera,
  getFullGraphOverviewCamera,
  getNodeFocusCamera,
  interpolateDirectDive,
  interpolateVanWijk,
  manimSmooth,
  stepFlyCamera,
  type CameraState,
  type TourSpeed,
} from "./tour/flyThrough.ts";

interface SearchHit {
  readonly id: number;
  readonly symbol: string;
  readonly module: string;
  readonly kind: number;
  readonly depth: number;
  readonly inDeg: number;
}

interface TickerState {
  readonly nodeId: number;
  readonly kind: number;
  readonly symbol: string;
  readonly module: string;
  readonly depth: number;
  readonly inDeg: number;
  readonly visitedRank: number;
  readonly progress01: number;
}

function screenToWorld(
  sx: number,
  sy: number,
  cam: CameraState,
  cssW: number,
  cssH: number,
): readonly [number, number] {
  const halfW = cam.spanW * 0.5;
  const halfH = halfW * (cssH / Math.max(1, cssW));
  const wx = cam.cx + ((sx - cssW * 0.5) / (cssW * 0.5)) * halfW;
  const wy = cam.cy + ((sy - cssH * 0.5) / (cssH * 0.5)) * halfH;
  return [wx, wy] as const;
}

export function App(): ReactNode {
  const urlParams = useMemo(() => {
    if (typeof window === "undefined") {
      return { cinematic: false, fly: false, startDepth: -1 };
    }
    const sp = new URLSearchParams(window.location.search);
    const depthParam = sp.get("depth");
    return {
      cinematic: sp.get("cinematic") === "1",
      fly: sp.get("fly") === "1",
      startDepth: depthParam !== null ? Number(depthParam) : -1,
    };
  }, []);

  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<BlackboardWebGL2Renderer | null>(null);
  const graphRef = useRef<LoadedRiemannGraph | null>(null);

  const camRef = useRef<CameraState>({ cx: 0, cy: 0, spanW: 2200 });
  const tweenRef = useRef<{
    readonly from: CameraState;
    readonly to: CameraState;
    readonly startMs: number;
    readonly durMs: number;
  } | null>(null);
  const dragRef = useRef<{
    readonly startX: number;
    readonly startY: number;
    readonly startCx: number;
    readonly startCy: number;
    moved: boolean;
  } | null>(null);

  const [graph, setGraph] = useState<LoadedRiemannGraph | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemeMode>("blackboard");
  const [tourPlaying, setTourPlaying] = useState<boolean>(urlParams.fly && !urlParams.cinematic);
  const [tourSpeed, setTourSpeed] = useState<TourSpeed>(urlParams.fly ? 5 : 1);
  const [selectedId, setSelectedId] = useState<number>(-1);
  const [hoveredHit, setHoveredHit] = useState<HitTestResult | null>(null);
  const [cone, setCone] = useState<ProofCone | null>(null);
  const [ticker, setTicker] = useState<TickerState | null>(null);
  const [searchText, setSearchText] = useState<string>("");

  const tourPlayingRef = useRef(tourPlaying);
  const tourSpeedRef = useRef(tourSpeed);
  const themeRef = useRef(theme);
  const selectedIdRef = useRef(selectedId);
  const hoveredHitRef = useRef<HitTestResult | null>(hoveredHit);
  const tourCursorRef = useRef<number>(0);
  const cinematicElapsedRef = useRef<number>(0);
  const cinematicActiveRef = useRef<boolean>(urlParams.cinematic);
  const manualRenderRef = useRef<boolean>(false);

  tourPlayingRef.current = tourPlaying;
  tourSpeedRef.current = tourSpeed;
  themeRef.current = theme;
  selectedIdRef.current = selectedId;
  hoveredHitRef.current = hoveredHit;

  // Load 100% unshortened 175,557-node Lean 4 DAG + all names + Blood vein.wasm on mount.
  useEffect(() => {
    let alive = true;
    loadRiemannGraph()
      .then((loaded) => {
        if (!alive) {
          loaded.wasmEngine?.dispose();
          return;
        }
        graphRef.current = loaded;

        if (urlParams.cinematic) {
          // Cinematic mode ALWAYS opens zoomed all the way out with ALL 175,557 nodes & 909,821 edges on screen!
          camRef.current = getFullGraphOverviewCamera(loaded.layout, OVERVIEW_SPAN_W);
          tourCursorRef.current = Math.max(0, loaded.nodeCount - 60);
          cinematicElapsedRef.current = 0;
          cinematicActiveRef.current = true;
        } else if (urlParams.startDepth >= 0 && urlParams.startDepth <= loaded.maxDepth) {
          const d = Math.floor(urlParams.startDepth);
          const colStart = loaded.layout.colOff[d]!;
          const colEnd = loaded.layout.colOff[d + 1]!;
          const targetId =
            colEnd > colStart
              ? loaded.layout.colIds[Math.floor((colStart + colEnd) * 0.5)]!
              : loaded.mainRhNodeId;
          const rank = loaded.layout.rankById[targetId] ?? 1;
          tourCursorRef.current = Math.max(0, rank - 1);
          camRef.current = getNodeFocusCamera(loaded.layout, targetId, 2060);
          if (!urlParams.fly) setSelectedId(targetId);
        } else if (urlParams.fly) {
          const startRank = Math.max(0, loaded.nodeCount - 60);
          tourCursorRef.current = startRank;
          const startId = loaded.layout.topoOrder[startRank]!;
          camRef.current = getNodeFocusCamera(loaded.layout, startId, 2060);
        } else {
          camRef.current = getApexHeroCamera(loaded.layout);
          tourCursorRef.current = 0;
        }

        setGraph(loaded);
      })
      .catch((err: unknown) => {
        if (alive) {
          setLoadError(err instanceof Error ? err.message : String(err));
        }
      });

    return () => {
      alive = false;
      graphRef.current?.wasmEngine?.dispose();
    };
  }, [urlParams]);

  // Initialize WebGL2 Blackboard + full 175,557-node / 909,821-edge GPU renderer once canvas mounts.
  useEffect(() => {
    const canvas = glCanvasRef.current;
    if (canvas === null || graph === null) return;
    const renderer = new BlackboardWebGL2Renderer(canvas);
    renderer.uploadGraph(graph);
    rendererRef.current = renderer;

    // Deterministic capture hooks for buttery-smooth 30fps frameless Bloodshot plate recording
    const win = window as unknown as {
      __VEIN_RIEMANN_READY?: boolean;
      __VEIN_RESET_CINEMATIC?: () => void;
      __VEIN_STEP_FRAME?: (dtSec: number, timeSec: number) => void;
    };
    win.__VEIN_RESET_CINEMATIC = () => {
      manualRenderRef.current = true;
      cinematicElapsedRef.current = 0;
      cinematicActiveRef.current = true;
      tourPlayingRef.current = false;
      setTourPlaying(false);
      tourCursorRef.current = Math.max(0, graph.nodeCount - 60);
      camRef.current = getFullGraphOverviewCamera(graph.layout, OVERVIEW_SPAN_W);
    };
    win.__VEIN_RIEMANN_READY = true;

    return () => {
      win.__VEIN_RIEMANN_READY = false;
      delete win.__VEIN_RESET_CINEMATIC;
      delete win.__VEIN_STEP_FRAME;
      renderer.dispose();
      rendererRef.current = null;
    };
  }, [graph]);

  // Recompute full upstream/downstream proof cone & live input-wires inspector on selection.
  useEffect(() => {
    const g = graphRef.current;
    if (g === null) return;
    if (selectedId >= 0) {
      setCone(computeProofCone(g, selectedId));
      const m = g.milestoneById.get(selectedId);
      const rank = g.layout.rankById[selectedId] ?? selectedId + 1;
      setTicker({
        nodeId: selectedId,
        kind: g.kind[selectedId] ?? 4,
        symbol: g.symbols[selectedId] || m?.symbol || `node_${selectedId}`,
        module: g.modules[selectedId] || m?.module || "",
        depth: g.depth[selectedId] ?? 0,
        inDeg: g.inDeg[selectedId] ?? 0,
        visitedRank: rank,
        progress01: rank / g.nodeCount,
      });
    } else if (!tourPlaying) {
      setCone(null);
      setTicker(null);
    }
  }, [selectedId, tourPlaying]);

  const flyToNode = useCallback((nodeId: number, spanW = 1660) => {
    const g = graphRef.current;
    if (g === null || nodeId < 0 || nodeId >= g.nodeCount) return;
    setTourPlaying(false);
    setSelectedId(nodeId);
    const rank = g.layout.rankById[nodeId] ?? 1;
    tourCursorRef.current = Math.max(0, rank - 1);
    tweenRef.current = {
      from: { ...camRef.current },
      to: getNodeFocusCamera(g.layout, nodeId, spanW),
      startMs: performance.now(),
      durMs: 760,
    };
  }, []);

  const flyToApex = useCallback(() => {
    const g = graphRef.current;
    if (g === null) return;
    setTourPlaying(false);
    cinematicActiveRef.current = false;
    setSelectedId(-1);
    tweenRef.current = {
      from: { ...camRef.current },
      to: getApexHeroCamera(g.layout),
      startMs: performance.now(),
      durMs: 1100,
    };
  }, []);

  const flyToOverview = useCallback(() => {
    const g = graphRef.current;
    if (g === null) return;
    setTourPlaying(false);
    cinematicActiveRef.current = false;
    setSelectedId(-1);
    tweenRef.current = {
      from: { ...camRef.current },
      to: getFullGraphOverviewCamera(g.layout, OVERVIEW_SPAN_W),
      startMs: performance.now(),
      durMs: 1150,
    };
  }, []);

  const jumpToStart = useCallback(() => {
    const g = graphRef.current;
    if (g === null) return;
    const firstId = g.layout.topoOrder[0]!;
    flyToNode(firstId, 1760);
  }, [flyToNode]);

  const toggleFlyThrough = useCallback(() => {
    const g = graphRef.current;
    if (g === null) return;
    tweenRef.current = null;
    setTourPlaying((prev) => {
      const next = !prev;
      if (next) {
        setSelectedId(-1);
        // If already at the end, restart cleanly from node 1 (depth 0)!
        if (tourCursorRef.current >= g.nodeCount - 2) {
          tourCursorRef.current = 0;
        }
      }
      return next;
    });
  }, []);

  const handleScrubRank = useCallback((rank1Based: number) => {
    const g = graphRef.current;
    if (g === null) return;
    const idx = Math.max(0, Math.min(g.nodeCount - 1, rank1Based - 1));
    tourCursorRef.current = idx;
    const nodeId = g.layout.topoOrder[idx]!;
    camRef.current = getNodeFocusCamera(g.layout, nodeId, 1780);
    if (!tourPlayingRef.current) {
      setSelectedId(nodeId);
    }
  }, []);

  // Main 60 FPS WebGL2 Blackboard + Real Lean 4 Node-Card & Input-Wire Render Loop.
  useEffect(() => {
    if (graph === null) return;
    let rafId = 0;
    let lastMs = performance.now();
    let lastTickerMs = 0;

    const stepAndDraw = (dtSec: number, timeSec: number, updateUi: boolean): void => {
      const renderer = rendererRef.current;
      const overlay = overlayCanvasRef.current;
      const g = graphRef.current;
      if (renderer === null || overlay === null || g === null) return;

      // 4-phase ?cinematic=1 choreography:
      // 0.00 -> 1.85s: Full 175,557-node / 909,821-edge overview with live tracking push-in (demos 60 FPS GPU perf!)
      // 1.85 -> 3.30s: Hyperbolic 40x dive-in straight into culminating golden proof spine (d197..d203)
      // 3.30 -> 3.95s: Brief luminous apex hero hold showing Main.riemannHypothesis & wired imports
      // 3.95s -> inf : Live wired node-by-node traversal across theorem cards!
      if (cinematicActiveRef.current) {
        cinematicElapsedRef.current += dtSec;
        const ct = cinematicElapsedRef.current;
        const ovStart = getFullGraphOverviewCamera(g.layout, OVERVIEW_SPAN_W);
        const ovEnd: CameraState = {
          cx: ovStart.cx + 5200,
          cy: ovStart.cy - 2400,
          spanW: OVERVIEW_SPAN_W * 0.84,
        };
        const apexCam = getApexHeroCamera(g.layout);

        if (ct < 1.85) {
          const u = manimSmooth(ct / 1.85);
          camRef.current = {
            cx: ovStart.cx + (ovEnd.cx - ovStart.cx) * u,
            cy: ovStart.cy + (ovEnd.cy - ovStart.cy) * u,
            spanW: ovStart.spanW * Math.pow(ovEnd.spanW / ovStart.spanW, u),
          };
        } else if (ct < 3.30) {
          const u = (ct - 1.85) / 1.45;
          camRef.current = interpolateDirectDive(ovEnd, apexCam, u);
        } else if (ct < 3.95) {
          const u = manimSmooth((ct - 3.30) / 0.65);
          const diveEnd = getNodeFocusCamera(g.layout, g.mainRhNodeId, 2600);
          camRef.current = {
            cx: apexCam.cx + (diveEnd.cx - apexCam.cx) * u * 0.18,
            cy: apexCam.cy + (diveEnd.cy - apexCam.cy) * u * 0.18,
            spanW: apexCam.spanW + (2800 - apexCam.spanW) * u,
          };
        } else {
          cinematicActiveRef.current = false;
          tourCursorRef.current = Math.max(0, g.nodeCount - 60);
          tourPlayingRef.current = true;
          if (updateUi) setTourPlaying(true);
        }
      }

      let activeNode = selectedIdRef.current;

      if (tourPlayingRef.current) {
        const rate = SPEED_NODES_PER_SEC[tourSpeedRef.current];
        tourCursorRef.current = (tourCursorRef.current + dtSec * rate) % g.nodeCount;
        const idx = Math.floor(tourCursorRef.current);
        activeNode = g.layout.topoOrder[idx]!;
        const targetSpan = tourSpeedRef.current >= 25 ? 2360 : 2060;
        const targetCam = getNodeFocusCamera(g.layout, activeNode, targetSpan);
        camRef.current = stepFlyCamera(camRef.current, targetCam, dtSec, tourSpeedRef.current);

        if (updateUi && timeSec * 1000 - lastTickerMs > 55) {
          lastTickerMs = timeSec * 1000;
          const m = g.milestoneById.get(activeNode);
          setTicker({
            nodeId: activeNode,
            kind: g.kind[activeNode] ?? 4,
            symbol: formatShortSymbol(g.symbols[activeNode] || m?.symbol || `node_${activeNode}`, 36),
            module: g.modules[activeNode] || m?.module || "",
            depth: g.depth[activeNode] ?? 0,
            inDeg: g.inDeg[activeNode] ?? 0,
            visitedRank: idx + 1,
            progress01: (idx + 1) / g.nodeCount,
          });
        }
      } else if (tweenRef.current !== null) {
        const tw = tweenRef.current;
        const p = (timeSec * 1000 - tw.startMs) / tw.durMs;
        if (p >= 1) {
          camRef.current = { ...tw.to };
          tweenRef.current = null;
        } else {
          camRef.current = interpolateVanWijk(tw.from, tw.to, p);
        }
      }

      const cssW = overlay.clientWidth || window.innerWidth;
      const cssH = overlay.clientHeight || window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      renderer.render(camRef.current, cssW, cssH, dpr, themeRef.current, timeSec);

      const pxW = Math.max(1, Math.round(cssW * dpr));
      const pxH = Math.max(1, Math.round(cssH * dpr));
      if (overlay.width !== pxW || overlay.height !== pxH) {
        overlay.width = pxW;
        overlay.height = pxH;
      }
      const ctx = overlay.getContext("2d");
      if (ctx !== null) {
        const hasFocus = tourPlayingRef.current || selectedIdRef.current >= 0;
        renderRealLeanNodeGraph(
          ctx,
          g,
          g.layout,
          camRef.current,
          cssW,
          cssH,
          dpr,
          themeRef.current,
          activeNode >= 0 ? activeNode : g.mainRhNodeId,
          hoveredHitRef.current,
          timeSec,
          hasFocus,
        );
      }
    };

    (window as unknown as { __VEIN_STEP_FRAME?: (dtSec: number, timeSec: number) => void }).__VEIN_STEP_FRAME = (
      dtSec: number,
      timeSec: number,
    ) => {
      stepAndDraw(dtSec, timeSec, false);
    };

    const frame = (nowMs: number): void => {
      const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
      lastMs = nowMs;
      if (!manualRenderRef.current) {
        stepAndDraw(dtSec, nowMs * 0.001, true);
      }
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [graph]);

  // Non-passive wheel zoom around cursor.
  useEffect(() => {
    const el = overlayCanvasRef.current;
    if (el === null) return;
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      setTourPlaying(false);
      cinematicActiveRef.current = false;
      tweenRef.current = null;
      const rect = el.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const cam = camRef.current;
      const [wxBefore, wyBefore] = screenToWorld(sx, sy, cam, rect.width, rect.height);
      const factor = Math.exp(e.deltaY * 0.0014);
      const nextSpan = Math.max(MIN_SPAN_W, Math.min(MAX_SPAN_W, cam.spanW * factor));
      const nextCam: CameraState = { cx: cam.cx, cy: cam.cy, spanW: nextSpan };
      const [wxAfter, wyAfter] = screenToWorld(sx, sy, nextCam, rect.width, rect.height);
      camRef.current = {
        cx: cam.cx + (wxBefore - wxAfter),
        cy: cam.cy + (wyBefore - wyAfter),
        spanW: nextSpan,
      };
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [graph]);

  const handlePointerDown = useCallback((e: ReactPointerEvent<HTMLCanvasElement>) => {
    setTourPlaying(false);
    cinematicActiveRef.current = false;
    tweenRef.current = null;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startCx: camRef.current.cx,
      startCy: camRef.current.cy,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }, []);

  const handlePointerMove = useCallback((e: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const drag = dragRef.current;
    if (drag !== null) {
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (Math.hypot(dx, dy) > 4) drag.moved = true;
      const scale = camRef.current.spanW / Math.max(1, rect.width);
      camRef.current = {
        ...camRef.current,
        cx: drag.startCx - dx * scale,
        cy: drag.startCy - dy * scale,
      };
      return;
    }

    const g = graphRef.current;
    if (g === null) return;
    const [wx, wy] = screenToWorld(
      e.clientX - rect.left,
      e.clientY - rect.top,
      camRef.current,
      rect.width,
      rect.height,
    );
    const hit = hitTestDagLayout(g, g.layout, wx, wy);
    setHoveredHit(hit);
  }, []);

  const handlePointerUp = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const drag = dragRef.current;
      dragRef.current = null;
      if (drag === null || drag.moved) return;
      const g = graphRef.current;
      if (g === null) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const [wx, wy] = screenToWorld(
        e.clientX - rect.left,
        e.clientY - rect.top,
        camRef.current,
        rect.width,
        rect.height,
      );
      const hit = hitTestDagLayout(g, g.layout, wx, wy);
      if (hit === null) {
        setSelectedId(-1);
      } else if (hit.kind === "input-port" && hit.upstreamId !== undefined) {
        // Clicking any input port wire flies straight to that upstream Lean 4 parent card!
        flyToNode(hit.upstreamId, 1660);
      } else {
        setSelectedId(hit.nodeId);
      }
    },
    [flyToNode],
  );

  // Instant symbol & module search across all 175,557 real Lean 4 nodes!
  const searchResults = useMemo<readonly SearchHit[]>(() => {
    const q = searchText.trim().toLowerCase();
    if (q.length < 2 || graph === null) return [];
    const hits: SearchHit[] = [];
    const seen = new Set<number>();
    for (const m of graph.meta.milestones) {
      if (m.symbol.toLowerCase().includes(q) || m.module.toLowerCase().includes(q)) {
        hits.push({
          id: m.id,
          symbol: m.symbol,
          module: m.module,
          kind: m.kind,
          depth: m.depth,
          inDeg: m.inDeg,
        });
        seen.add(m.id);
        if (hits.length >= 12) return hits;
      }
    }
    for (let i = graph.nodeCount - 1; i >= 0 && hits.length < 12; i--) {
      if (seen.has(i)) continue;
      const sym = graph.symbols[i];
      const mod = graph.modules[i];
      if ((sym && sym.toLowerCase().includes(q)) || (mod && mod.toLowerCase().includes(q))) {
        hits.push({
          id: i,
          symbol: sym || mod || `node_${i}`,
          module: mod || "",
          kind: graph.kind[i] ?? 4,
          depth: graph.depth[i] ?? 0,
          inDeg: graph.inDeg[i] ?? 0,
        });
      }
    }
    return hits;
  }, [searchText, graph]);

  const selectedInfo = useMemo(() => {
    if (graph === null || selectedId < 0) return null;
    const m = graph.milestoneById.get(selectedId);
    return {
      id: selectedId,
      rank: graph.layout.rankById[selectedId] ?? selectedId + 1,
      symbol: formatShortSymbol(graph.symbols[selectedId] || m?.symbol || `node_${selectedId}`, 42),
      module: graph.modules[selectedId] || m?.module || "",
      kind: graph.kind[selectedId] ?? 4,
      libName: graph.meta.libraries[graph.lib[selectedId] ?? 0]?.name ?? "Development",
      depth: graph.depth[selectedId] ?? 0,
      line: graph.lines[selectedId] || m?.line || 1,
      declCount: graph.declCount[selectedId] ?? 0,
      inDeg: graph.inDeg[selectedId] ?? 0,
      outDeg: graph.outDeg[selectedId] ?? 0,
    };
  }, [graph, selectedId]);

  const showTicker =
    ticker !== null &&
    graph !== null &&
    !urlParams.cinematic;

  const canvasCursor = hoveredHit !== null ? "pointer" : undefined;

  return (
    <div className={`vein-root ${theme === "paper" ? "theme-paper" : "theme-blackboard"}`}>
      <canvas ref={glCanvasRef} className="galaxy-canvas" />
      <canvas
        ref={overlayCanvasRef}
        className="overlay-canvas"
        style={canvasCursor !== undefined ? { cursor: canvasCursor } : undefined}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      />

      {loadError !== null && (
        <div className="loading-veil">
          <div className="loading-card">Failed to load proof graph: {loadError}</div>
        </div>
      )}

      {graph === null && loadError === null && (
        <div className="loading-veil">
          <div className="loading-card">
            Loading 175,557 Lean 4 nodes, 909,821 import wires &amp; Blood WASM…
          </div>
        </div>
      )}

      {/* Top-left whisper-quiet editorial masthead */}
      {!urlParams.cinematic && graph !== null && (
        <header className="masthead">
          <div className="masthead-title">
            <span className="math-serif">Riemann Hypothesis</span>
            <span className="masthead-sep">·</span>
            <span className="masthead-sub">Lean 4 Node Graph</span>
          </div>
          <div className="masthead-stats">
            <span>{graph.nodeCount.toLocaleString()} nodes</span>
            <span>·</span>
            <span>{graph.edgeCount.toLocaleString()} input wires</span>
            <span>·</span>
            <span>{graph.meta.totals.declarations.toLocaleString()} decls</span>
            <span>·</span>
            <span>depth 0–{graph.maxDepth}</span>
            <span>·</span>
            <span className={graph.wasmReady ? "wasm-ok" : "wasm-err"}>{graph.wasmAbiLabel}</span>
          </div>
        </header>
      )}

      {/* Top-center live topological traversal & input-wire ticker */}
      {showTicker && (
        <div className="theorem-ticker" data-testid="theorem-ticker">
          <span
            className="ticker-dot"
            style={{ backgroundColor: getKindColorCss(ticker.kind, theme) }}
          />
          <span className="ticker-kind">{KIND_LABELS[ticker.kind] ?? "Theorem"}</span>
          <span className="ticker-symbol">{ticker.symbol}</span>
          <span className="ticker-inputs">{ticker.inDeg} inputs</span>
          <span className="ticker-meta">
            d{ticker.depth}/{graph.maxDepth} · [{ticker.visitedRank.toLocaleString()} /{" "}
            {graph.nodeCount.toLocaleString()}]
          </span>
          <span className="ticker-bar">
            <span
              className="ticker-bar-fill"
              style={{ width: `${Math.max(1, Math.min(100, ticker.progress01 * 100)).toFixed(2)}%` }}
            />
          </span>
        </div>
      )}

      {/* Top-right compact symbol search */}
      {!urlParams.cinematic && graph !== null && (
        <div className="search-box">
          <input
            type="text"
            className="search-input"
            placeholder={`Search ${graph.nodeCount.toLocaleString()} Lean nodes…`}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
          {searchResults.length > 0 && (
            <div className="search-dropdown">
              {searchResults.map((hit) => (
                <button
                  key={hit.id}
                  type="button"
                  className="search-item"
                  onClick={() => {
                    flyToNode(hit.id, 1660);
                    setSearchText("");
                  }}
                >
                  <span
                    className="legend-dot"
                    style={{ backgroundColor: getKindColorCss(hit.kind, theme) }}
                  />
                  <span className="search-sym">{hit.symbol}</span>
                  <span className="search-depth">
                    {hit.inDeg} in · d{hit.depth}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Right-side Node & Live Input-Wires Inspector */}
      {!urlParams.cinematic && selectedInfo !== null && graph !== null && (
        <aside className="inspector-card">
          <div className="inspector-head">
            <span
              className="legend-dot"
              style={{ backgroundColor: getKindColorCss(selectedInfo.kind, theme) }}
            />
            <span className="inspector-kind">
              {KIND_LABELS[selectedInfo.kind]} · #{selectedInfo.rank.toLocaleString()}
            </span>
            <button
              type="button"
              className="inspector-close"
              onClick={() => setSelectedId(-1)}
              aria-label="Close inspector"
            >
              ×
            </button>
          </div>
          <div className="inspector-symbol">{selectedInfo.symbol}</div>
          <div className="inspector-module">
            {selectedInfo.module}:{selectedInfo.line}
          </div>
          <div className="inspector-grid">
            <div>
              <span className="k">Library</span>
              <span className="v">{selectedInfo.libName}</span>
            </div>
            <div>
              <span className="k">Proof Depth</span>
              <span className="v">
                d{selectedInfo.depth} / {graph.maxDepth}
              </span>
            </div>
            <div>
              <span className="k">Declarations</span>
              <span className="v">{selectedInfo.declCount.toLocaleString()}</span>
            </div>
            <div>
              <span className="k">Inputs / Outputs</span>
              <span className="v">
                {selectedInfo.inDeg} in / {selectedInfo.outDeg} out
              </span>
            </div>
            {cone !== null && (
              <>
                <div>
                  <span className="k">Upstream Cone</span>
                  <span className="v cyan">{cone.upstreamCount.toLocaleString()} nodes</span>
                </div>
                <div>
                  <span className="k">Downstream</span>
                  <span className="v emerald">{cone.downstreamCount.toLocaleString()} nodes</span>
                </div>
              </>
            )}
          </div>

          {cone !== null && cone.directInputs.length > 0 && (
            <div className="inspector-ports">
              <div className="inspector-ports-head">
                Incoming Input Wires ({cone.directInputs.length}) — click to follow
              </div>
              <div className="inspector-ports-list">
                {cone.directInputs.slice(0, 24).map((depId) => (
                  <button
                    key={depId}
                    type="button"
                    className="inspector-port-row"
                    onClick={() => flyToNode(depId, 1660)}
                  >
                    <span
                      className="legend-dot"
                      style={{ backgroundColor: getKindColorCss(graph.kind[depId] ?? 0, theme) }}
                    />
                    <span className="port-name">
                      {formatShortModule(graph.modules[depId] || graph.symbols[depId] || "", 32)}
                    </span>
                    <span className="port-depth">d{graph.depth[depId] ?? 0}</span>
                  </button>
                ))}
                {cone.directInputs.length > 24 && (
                  <div className="inspector-ports-more">
                    +{cone.directInputs.length - 24} more incoming imports
                  </div>
                )}
              </div>
            </div>
          )}
        </aside>
      )}

      {/* Bottom floating navigation & hyper-scroll dock */}
      {!urlParams.cinematic && graph !== null && (
        <nav className="floating-dock" aria-label="Graph navigation">
          <button
            type="button"
            className={`dock-btn primary ${tourPlaying ? "active" : ""}`}
            onClick={toggleFlyThrough}
            data-testid="flythrough-btn"
          >
            {tourPlaying ? "Pause Fly-Through" : "Fly Through All Nodes"}
          </button>

          <div className="dock-group" role="group" aria-label="Traversal speed">
            {([1, 5, 25, 100] as const).map((sp) => (
              <button
                key={sp}
                type="button"
                className={`dock-seg ${tourSpeed === sp ? "active" : ""}`}
                onClick={() => setTourSpeed(sp)}
              >
                {sp}×
              </button>
            ))}
          </div>

          <input
            type="range"
            className="dock-scrubber"
            min={1}
            max={graph.nodeCount}
            value={ticker?.visitedRank ?? graph.nodeCount}
            onChange={(e) => handleScrubRank(Number(e.target.value))}
            aria-label="Topological node index 1 to 175,557"
            title="Scrub all 175,557 Lean 4 nodes in topological order"
          />

          <span className="dock-readout">
            {ticker !== null
              ? `#${ticker.visitedRank.toLocaleString()} · d${ticker.depth}`
              : `#${graph.nodeCount.toLocaleString()} · d${graph.maxDepth}`}
          </span>

          <span className="dock-sep" />

          <button type="button" className="dock-btn" onClick={flyToOverview}>
            ◉ Full 175K
          </button>
          <button type="button" className="dock-btn" onClick={jumpToStart}>
            ↺ Start
          </button>
          <button type="button" className="dock-btn" onClick={flyToApex}>
            ★ Apex · RH
          </button>

          <span className="dock-sep" />

          <div className="dock-group" role="group" aria-label="Theme">
            <button
              type="button"
              className={`dock-seg ${theme === "blackboard" ? "active" : ""}`}
              onClick={() => setTheme("blackboard")}
            >
              Blackboard
            </button>
            <button
              type="button"
              className={`dock-seg ${theme === "paper" ? "active" : ""}`}
              onClick={() => setTheme("paper")}
            >
              Paper
            </button>
          </div>

          <span className="dock-sep" />

          <div className="dock-legend">
            {([0, 2, 3, 4, 5] as const).map((k) => (
              <span key={k} className="legend-item">
                <span
                  className="legend-dot"
                  style={{ backgroundColor: getKindColorCss(k, theme) }}
                />
                {KIND_LABELS[k]}
              </span>
            ))}
          </div>
        </nav>
      )}
    </div>
  );
}
