import React, { useEffect, useRef, useState } from "react";
import {
  DrawListBuffer,
  FluidImpulse,
  NODE_STRIDE,
  NodeShape,
  NodeShapeId,
  SHAPE_LIST,
  unpackShapeFlag,
} from "./engine/bridge";
import {
  Camera3D,
  MAX_ZOOM,
  formatDynamicZoomSpan,
  formatZoomMagnitude,
} from "./engine/camera3d";
import type { CircuitFault } from "./engine/lifeCircuit";
import {
  GatesTelemetry,
  GatesWorld,
  MillionTelemetry,
  MillionWorld,
} from "./engine/extraWorlds";
import {
  applyShapeOverrides,
  BloodShaderParams,
  CnnTelemetry,
  CnnWorld,
  CpuTelemetry,
  CpuWorld,
  CrowdTelemetry,
  CrowdWorld,
  DEFAULT_BLOOD_PARAMS,
  FlowTelemetry,
  FlowWorld,
  ShaderWorld,
  WorldMode,
} from "./engine/worlds";
import { bootBloodWasm, type VeinWasmEngine, type WasmBootState } from "./engine/wasmRuntime";
import { BloodRenderer, type SurfaceCompileStatus } from "./renderer/BloodRenderer";
import { DEFAULT_SURFACE_GLSL_SNIPPET } from "./renderer/shaders";

type VisualTheme = "3d-blood" | "2d-normal";

interface HudSnapshot {
  fps: number;
  frameMs: number;
  nodes: number;
  totalLogicalNodes: number;
  edges: number;
  cursors: number;
  zoom: number;
  pitchDeg: number;
  selectedKey: number;
  selectedShape: NodeShapeId;
  million: MillionTelemetry;
  gates: GatesTelemetry;
  cpu: CpuTelemetry;
  cnn: CnnTelemetry;
  crowd: CrowdTelemetry;
  flow: FlowTelemetry;
}

type StudioTabId =
  | "million"
  | "cpu"
  | "shader"
  | "crowd"
  | "gates"
  | "cmos"
  | "cnn";

interface StudioQueryConfig {
  readonly cinematic: boolean;
  readonly initialTab: StudioTabId;
  readonly initialMode: WorldMode;
  readonly initialVisual: VisualTheme;
  readonly initialPitch: number;
  readonly customZoom: number | null;
}

function parseStudioQuery(): StudioQueryConfig {
  const params = new URLSearchParams(window.location.search);
  const cinematic =
    params.get("cinematic") === "1" || params.get("cinematic") === "true";
  const rawWorld = (params.get("world") ?? "").trim().toLowerCase();

  let initialTab: StudioTabId = "million";
  let initialMode: WorldMode = "million";
  let initialVisual: VisualTheme =
    params.get("visual") === "2d" ? "2d-normal" : "3d-blood";
  let initialPitch = initialVisual === "2d-normal" ? 0 : 38;

  if (rawWorld === "life" || rawWorld === "cpu") {
    initialTab = "cpu";
    initialMode = "cpu";
  } else if (rawWorld === "cmos") {
    initialTab = "cmos";
    initialMode = "cpu";
  } else if (rawWorld === "blood3d" || rawWorld === "gates") {
    initialTab = "gates";
    initialMode = "gates";
    initialVisual = "3d-blood";
    initialPitch = 42;
  } else if (rawWorld === "shader") {
    initialTab = "shader";
    initialMode = "shader";
  } else if (rawWorld === "crowd" || rawWorld === "crdt" || rawWorld === "2k") {
    initialTab = "crowd";
    initialMode = "crowd";
  } else if (rawWorld === "cnn" || rawWorld === "digit") {
    initialTab = "cnn";
    initialMode = "cnn";
  } else if (rawWorld === "flow" || rawWorld === "portal") {
    initialTab = "million";
    initialMode = "flow";
  } else if (rawWorld === "deepdive" || rawWorld === "million" || rawWorld === "1m") {
    initialTab = "million";
    initialMode = "million";
  }

  const pitchParam = params.get("pitch");
  if (pitchParam !== null && Number.isFinite(Number(pitchParam))) {
    initialPitch = Math.max(0, Math.min(62, Number(pitchParam)));
  }
  const zoomParam = params.get("zoom");
  const customZoom =
    zoomParam !== null && Number.isFinite(Number(zoomParam)) && Number(zoomParam) > 0
      ? Number(zoomParam)
      : null;

  return {
    cinematic,
    initialTab,
    initialMode,
    initialVisual,
    initialPitch,
    customZoom,
  };
}

const STUDIO_TABS: readonly {
  readonly id: StudioTabId;
  readonly world: WorldMode;
  readonly key: string;
  readonly label: string;
}[] = [
  { id: "million", world: "million", key: "1", label: "1M Deep Dive" },
  { id: "cpu", world: "cpu", key: "2", label: "Game of Life" },
  { id: "shader", world: "shader", key: "3", label: "GLSL Shader" },
  { id: "crowd", world: "crowd", key: "4", label: "2K CRDT" },
  { id: "gates", world: "gates", key: "5", label: "3D Blood" },
  { id: "cmos", world: "cpu", key: "6", label: "CMOS Break-It" },
  { id: "cnn", world: "cnn", key: "7", label: "CNN Digit" },
];

export function App(): React.JSX.Element {
  const queryRef = useRef<StudioQueryConfig | null>(null);
  if (queryRef.current === null) {
    queryRef.current = parseStudioQuery();
  }
  const initialQuery = queryRef.current;
  const isCinematic = initialQuery.cinematic;

  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const labelCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const minimapCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [activeTab, setActiveTab] = useState<StudioTabId>(initialQuery.initialTab);
  const [mode, setMode] = useState<WorldMode>(initialQuery.initialMode);
  const [visualMode, setVisualMode] = useState<VisualTheme>(initialQuery.initialVisual);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(!isCinematic);
  const [playing, setPlaying] = useState<boolean>(true);
  const [pitchSlider, setPitchSlider] = useState<number>(initialQuery.initialPitch);
  const [shaderParams, setShaderParams] = useState<BloodShaderParams>(DEFAULT_BLOOD_PARAMS);
  const [cpuHz, setCpuHz] = useState<number>(2.5);
  const [flowAmt, setFlowAmt] = useState<number>(420);
  const [flowMult, setFlowMult] = useState<number>(1.65);
  const [flowThr, setFlowThr] = useState<number>(500);
  const [divedIn, setDivedIn] = useState<boolean>(false);
  const [ropeTool, setRopeTool] = useState<boolean>(false);
  const [edgeToggles, setEdgeToggles] = useState<boolean[]>([true, true, true, true, true, true, true]);
  const [shaderCodeTab, setShaderCodeTab] = useState<"wgsl" | "glsl">("wgsl");
  const [chaosDropPct, setChaosDropPct] = useState<number>(20);
  const [surfaceCompile, setSurfaceCompile] = useState<SurfaceCompileStatus>({
    ok: true,
    compileMs: 0,
    error: null,
    compileCount: 1,
    recompiled: false,
  });
  const [glError, setGlError] = useState<string | null>(null);
  const [wasmState, setWasmState] = useState<WasmBootState>({ status: "loading" });

  // Mutable simulation engine refs (never trigger React re-renders per frame!)
  const wasmEngineRef = useRef<VeinWasmEngine | null>(null);
  const cameraRef = useRef<Camera3D>(new Camera3D());
  const drawBufRef = useRef<DrawListBuffer>(new DrawListBuffer(2048, 4096, 2500));
  const impulsesRef = useRef<FluidImpulse[]>([]);
  const millionRef = useRef<MillionWorld>(new MillionWorld());
  const gatesRef = useRef<GatesWorld>(new GatesWorld());
  const cpuRef = useRef<CpuWorld>(new CpuWorld());
  const cnnRef = useRef<CnnWorld>(new CnnWorld());
  const shaderRef = useRef<ShaderWorld>(new ShaderWorld());
  const crowdRef = useRef<CrowdWorld>(new CrowdWorld());
  const flowRef = useRef<FlowWorld>(new FlowWorld());

  const shapeOverridesRef = useRef<Map<number, NodeShapeId>>(new Map());
  const modeRef = useRef<WorldMode>(mode);
  const activeTabRef = useRef<StudioTabId>(activeTab);
  const inspectorOpenRef = useRef<boolean>(inspectorOpen);
  const visualModeRef = useRef<VisualTheme>(visualMode);
  const bloodBlendRef = useRef<number>(initialQuery.initialVisual === "3d-blood" ? 1.0 : 0.0);
  const playingRef = useRef<boolean>(playing);
  const ropeToolRef = useRef<boolean>(ropeTool);
  const shaderParamsRef = useRef<BloodShaderParams>(shaderParams);
  const hoveredKeyRef = useRef<number>(-1);
  const selectedKeyRef = useRef<number>(-1);
  const selectedShapeRef = useRef<NodeShapeId>(NodeShape.Rect);
  const paintStateRef = useRef<number | null>(null);
  const cinchLassoRef = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(() => ({
    fps: 120,
    frameMs: 4.0,
    nodes: 0,
    totalLogicalNodes: 0,
    edges: 0,
    cursors: 0,
    zoom: 1,
    pitchDeg: 38,
    selectedKey: -1,
    selectedShape: NodeShape.Rect,
    million: millionRef.current.telemetry(0.01),
    gates: gatesRef.current.telemetry(),
    cpu: cpuRef.current.telemetry(1),
    cnn: cnnRef.current.telemetry(),
    crowd: crowdRef.current.telemetry(),
    flow: flowRef.current.evaluate(),
  }));

  modeRef.current = mode;
  activeTabRef.current = activeTab;
  inspectorOpenRef.current = inspectorOpen;
  visualModeRef.current = visualMode;
  playingRef.current = playing;
  ropeToolRef.current = ropeTool;
  shaderParamsRef.current = shaderParams;

  const switchVisualMode = (next: VisualTheme): void => {
    setVisualMode(next);
    const nextPitch = next === "2d-normal" ? 0 : 38;
    setPitchSlider(nextPitch);
    cameraRef.current.setPitchTarget(nextPitch);
    if (next === "3d-blood") {
      impulsesRef.current.push({ x: cameraRef.current.cx, y: cameraRef.current.cy, vx: 0, vy: 0, radius: 120, strength: 1.8 });
    }
  };

  const applyShapeToSelected = (shape: NodeShapeId): void => {
    const key = selectedKeyRef.current;
    if (key < 0) return;
    selectedShapeRef.current = shape;
    if (modeRef.current === "million") {
      millionRef.current.setShape(key, shape);
    } else if (modeRef.current === "gates") {
      const g = gatesRef.current.gates.find((x) => x.key === key);
      if (g) g.shape = shape;
    } else {
      shapeOverridesRef.current.set(key, shape);
    }
    setHud((prev) => ({ ...prev, selectedShape: shape }));
  };

  const fitModeCamera = (m: WorldMode, tabOverride?: StudioTabId): void => {
    const cam = cameraRef.current;
    const showRightPad = !isCinematic && inspectorOpenRef.current && cam.viewportW > 960;
    const padRight = showRightPad ? 220 : 0;
    const tab = tabOverride ?? activeTabRef.current;
    if (m === "million") {
      // Frame the real 1,048,576-node (69,905-cluster) Blood WASM LOD hierarchy spanning 0..1,000,000!
      cam.targetCx = showRightPad ? 582_000 : 500_000;
      cam.targetCy = 500_000;
      cam.targetZoom = showRightPad ? 0.00072 : 0.00078;
    } else if (m === "cpu" && tab === "cmos") {
      // Jump straight into CMOS Break-It transistor zoom!
      cam.targetCx = showRightPad ? 58 : 34;
      cam.targetCy = 0;
      cam.targetZoom = 3.4;
    } else if (m === "gates") cam.fitBounds(-570, -280, 530 + padRight, 280, 1.16);
    else if (m === "cpu") cam.fitBounds(-600, -235, 595 + padRight, 235, 1.18);
    else if (m === "cnn") cam.fitBounds(-540, -330, 510 + padRight, 350, 1.18);
    else if (m === "shader") cam.fitBounds(-490, -200, 360 + padRight, 260, 1.3);
    else if (m === "crowd") cam.fitBounds(-700, -490, 760 + padRight, 480, 1.14);
    else cam.fitBounds(-590, -200, 820 + padRight, 210, 1.22);
  };

  const selectStudioTab = (tab: StudioTabId): void => {
    const entry = STUDIO_TABS.find((t) => t.id === tab);
    if (!entry) return;
    setActiveTab(tab);
    setMode(entry.world);
    if (tab === "gates") {
      setVisualMode("3d-blood");
      setPitchSlider(42);
      cameraRef.current.setPitchTarget(42);
    }
    fitModeCamera(entry.world, tab);
    if (visualModeRef.current === "3d-blood" || tab === "gates") {
      impulsesRef.current.push({ x: cameraRef.current.targetCx, y: cameraRef.current.targetCy, vx: 0, vy: 0, radius: 130, strength: 1.8 });
    }
  };

  useEffect(() => {
    let cancelled = false;
    void bootBloodWasm("./vein.wasm").then((result) => {
      if (cancelled) {
        if (result.status === "ready") result.engine.dispose();
        return;
      }
      if (result.status === "ready") {
        wasmEngineRef.current = result.engine;
        cpuRef.current.attachWasm(result.engine);
        cnnRef.current.attachWasm(result.engine);
      }
      setWasmState(result);
    });
    return () => {
      cancelled = true;
      wasmEngineRef.current?.dispose();
      wasmEngineRef.current = null;
    };
  }, []);

  useEffect(() => {
    selectedKeyRef.current = -1;
    shapeOverridesRef.current.clear();
    fitModeCamera(mode, activeTab);
    if (visualModeRef.current === "3d-blood") {
      impulsesRef.current.push({ x: 0, y: 0, vx: 0, vy: 0, radius: 110, strength: 1.6 });
    }
    if (mode === "crowd") {
      crowdRef.current.connectMultiTab();
    } else {
      crowdRef.current.disconnectMultiTab();
    }
  }, [mode, activeTab]);

  useEffect(() => {
    return () => {
      crowdRef.current.dispose();
    };
  }, []);

  // Keyboard shortcuts: 1-7 worlds, B 2D/3D visual toggle, I inspector, S cycle shape, W tidy wires, Space play, T tilt, R fit
  useEffect(() => {
    const onKey = (ev: KeyboardEvent): void => {
      if (ev.target instanceof HTMLInputElement) return;
      if (ev.key === "1") selectStudioTab("million");
      else if (ev.key === "2") selectStudioTab("cpu");
      else if (ev.key === "3") selectStudioTab("shader");
      else if (ev.key === "4") selectStudioTab("crowd");
      else if (ev.key === "5") selectStudioTab("gates");
      else if (ev.key === "6") selectStudioTab("cmos");
      else if (ev.key === "7") selectStudioTab("cnn");
      else if (ev.key === "8") setMode("flow");
      else if (ev.key === "i" || ev.key === "I") {
        if (!isCinematic) setInspectorOpen((v) => !v);
      } else if (ev.key === "b" || ev.key === "B") {
        switchVisualMode(visualModeRef.current === "3d-blood" ? "2d-normal" : "3d-blood");
      } else if (ev.key === "s" || ev.key === "S") {
        if (selectedKeyRef.current >= 0) {
          const next = ((selectedShapeRef.current + 1) % 10) as NodeShapeId;
          applyShapeToSelected(next);
        }
      } else if (ev.key === "w" || ev.key === "W") {
        if (modeRef.current === "gates") {
          gatesRef.current.tidyAllWires();
        }
      } else if (ev.key === " ") {
        ev.preventDefault();
        setPlaying((p) => !p);
      } else if (ev.key === "t" || ev.key === "T") {
        setPitchSlider((cur) => {
          const next = cur > 5 ? 0 : 38;
          cameraRef.current.setPitchTarget(next);
          return next;
        });
      } else if (ev.key === "r" || ev.key === "R") {
        fitModeCamera(modeRef.current);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Main WebGL2 + synchronized 2D overlay + interactive Minimap rAF loop
  useEffect(() => {
    const glCanvas = glCanvasRef.current;
    const labelCanvas = labelCanvasRef.current;
    if (!glCanvas || !labelCanvas) return;

    let renderer: BloodRenderer;
    try {
      renderer = new BloodRenderer(glCanvas, labelCanvas);
    } catch (err) {
      setGlError(err instanceof Error ? err.message : String(err));
      return;
    }

    const cam = cameraRef.current;
    const syncSize = (): void => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      cam.setViewport(window.innerWidth, window.innerHeight);
      renderer.resize(window.innerWidth, window.innerHeight, dpr);
    };
    syncSize();
    cam.setPitchTarget(initialQuery.initialPitch);
    fitModeCamera(modeRef.current, activeTabRef.current);
    if (initialQuery.customZoom !== null) {
      cam.targetZoom = initialQuery.customZoom;
    }
    cam.snapToTargets();
    if (initialQuery.initialVisual === "3d-blood") {
      impulsesRef.current.push({ x: cam.cx, y: cam.cy, vx: 30, vy: -18, radius: 145, strength: 2.0 });
    }
    window.addEventListener("resize", syncSize);

    const pickNode = (wx: number, wy: number): { key: number; shape: NodeShapeId } => {
      const buf = drawBufRef.current;
      for (let i = buf.nodeCount - 1; i >= 0; i -= 1) {
        const o = i * NODE_STRIDE;
        const o64 = i * 4;
        const x = buf.nodeRect64[o64 + 0]!;
        const y = buf.nodeRect64[o64 + 1]!;
        const w = buf.nodeRect64[o64 + 2]!;
        const h = buf.nodeRect64[o64 + 3]!;
        if (wx >= x && wx <= x + w && wy >= y && wy <= y + h) {
          return { key: buf.nodeU32[o + 12]!, shape: unpackShapeFlag(buf.nodeU32[o + 10]!) };
        }
      }
      return { key: -1, shape: NodeShape.Rect };
    };

    let draggingMode: "none" | "pan" | "node" | "cinch" = "none";
    let dragNodeKey = -1;
    let lastSx = 0;
    let lastSy = 0;
    let lastWx = 0;
    let lastWy = 0;
    let cinchStartWx = 0;
    let cinchStartWy = 0;

    const onPointerDown = (ev: PointerEvent): void => {
      glCanvas.setPointerCapture(ev.pointerId);
      lastSx = ev.clientX;
      lastSy = ev.clientY;
      const zPick = bloodBlendRef.current > 0.2 ? 10 : 0;
      const wp = cam.screenToWorld(ev.clientX, ev.clientY, zPick);
      lastWx = wp.x;
      lastWy = wp.y;

      const m = modeRef.current;

      // Rope-Cinch Lasso mode in GATES (Shift+drag OR Tidy Rope tool active)
      if (m === "gates" && (ev.shiftKey || ropeToolRef.current)) {
        draggingMode = "cinch";
        cinchStartWx = wp.x;
        cinchStartWy = wp.y;
        cinchLassoRef.current = { x0: ev.clientX, y0: ev.clientY, x1: ev.clientX, y1: ev.clientY };
        return;
      }

      // Clickable protruding circular I/O pins in GATES
      if (m === "gates" && gatesRef.current.tryClickPin(wp.x, wp.y)) {
        impulsesRef.current.push({ x: wp.x, y: wp.y, vx: 60, vy: 0, radius: 46, strength: 1.2 });
        setHud((prev) => ({ ...prev, gates: gatesRef.current.telemetry() }));
        return;
      }

      // Clickable LED Matrix Display pixels, Switch Bank pins & L1 cells in CPU Circuit
      if (m === "cpu" && cpuRef.current.tryClickBoard(wp.x, wp.y, cam.zoom)) {
        impulsesRef.current.push({ x: wp.x, y: wp.y, vx: 40, vy: 0, radius: 48, strength: 1.2 });
        setHud((prev) => ({ ...prev, cpu: cpuRef.current.telemetry(cam.zoom) }));
        return;
      }

      const hit = pickNode(wp.x, wp.y);
      selectedKeyRef.current = hit.key;
      selectedShapeRef.current = hit.shape;

      if (hit.key < 0 && m === "gates" && gatesRef.current.tryToggleWireWaypoint(wp.x, wp.y)) {
        setHud((prev) => ({ ...prev, gates: gatesRef.current.telemetry() }));
        return;
      }

      const canDragNode =
        hit.key > 0 &&
        (m === "shader" ||
          m === "flow" ||
          m === "gates" ||
          m === "crowd" ||
          (m === "million" && hit.key <= 1_000_000) ||
          (m === "cpu" && hit.key >= 10 && hit.key <= 13));

      if (canDragNode) {
        draggingMode = "node";
        dragNodeKey = hit.key;
      } else {
        draggingMode = "pan";
        if (bloodBlendRef.current > 0.1) {
          const w0 = cam.screenToWorld(ev.clientX, ev.clientY, 0);
          impulsesRef.current.push({ x: w0.x, y: w0.y, vx: 0, vy: 0, radius: 52, strength: 1.9 });
        }
      }
      setHud((prev) => ({ ...prev, selectedKey: hit.key, selectedShape: hit.shape }));
    };

    const onPointerMove = (ev: PointerEvent): void => {
      const dx = ev.clientX - lastSx;
      const dy = ev.clientY - lastSy;
      lastSx = ev.clientX;
      lastSy = ev.clientY;
      const zPick = bloodBlendRef.current > 0.2 ? 10 : 0;
      const wp = cam.screenToWorld(ev.clientX, ev.clientY, zPick);
      const dwx = wp.x - lastWx;
      const dwy = wp.y - lastWy;
      lastWx = wp.x;
      lastWy = wp.y;

      if (draggingMode === "cinch" && cinchLassoRef.current) {
        cinchLassoRef.current = { ...cinchLassoRef.current, x1: ev.clientX, y1: ev.clientY };
        return;
      }

      if (draggingMode === "pan") {
        cam.panByScreen(dx, dy);
        if (bloodBlendRef.current > 0.1) {
          impulsesRef.current.push({ x: wp.x, y: wp.y, vx: -dwx * 4, vy: -dwy * 4, radius: 42, strength: 0.55 });
        }
      } else if (draggingMode === "node") {
        const m = modeRef.current;
        if (m === "million") {
          millionRef.current.dragLeaf(dragNodeKey, dwx, dwy);
        } else if (m === "gates") {
          const g = gatesRef.current.gates.find((x) => x.key === dragNodeKey);
          if (g) {
            g.x += dwx;
            g.y += dwy;
          }
        } else if (m === "cpu") {
          const off = cpuRef.current.blockOffsets[dragNodeKey];
          if (off) {
            off.dx += dwx;
            off.dy += dwy;
          }
        } else if (m === "shader") {
          const nd = shaderRef.current.nodes.find((n) => n.key === dragNodeKey);
          if (nd) {
            nd.x += dwx;
            nd.y += dwy;
            shaderRef.current.revision += 1;
          }
        } else if (m === "crowd") {
          crowdRef.current.dragBoardNode(dragNodeKey, dwx, dwy);
        } else if (m === "flow") {
          const nd = flowRef.current.nodes.find((n) => n.key === dragNodeKey);
          if (nd) {
            nd.x += dwx;
            nd.y += dwy;
          }
        }
        if (bloodBlendRef.current > 0.1) {
          impulsesRef.current.push({ x: wp.x, y: wp.y, vx: dwx * 24, vy: dwy * 24, radius: 68, strength: 1.65 });
        }
      } else {
        hoveredKeyRef.current = pickNode(wp.x, wp.y).key;
        if (modeRef.current === "crowd") {
          crowdRef.current.broadcastLocalCursor(wp.x, wp.y, dwx * 16, dwy * 16, selectedKeyRef.current);
        }
        if (bloodBlendRef.current > 0.1 && Math.hypot(dx, dy) > 4) {
          const w0 = cam.screenToWorld(ev.clientX, ev.clientY, 0);
          impulsesRef.current.push({ x: w0.x, y: w0.y, vx: dwx * 8, vy: dwy * 8, radius: 28, strength: 0.35 });
        }
      }
    };

    const onPointerUp = (ev: PointerEvent): void => {
      if (draggingMode === "cinch") {
        const zPick = bloodBlendRef.current > 0.2 ? 10 : 0;
        const endW = cam.screenToWorld(ev.clientX, ev.clientY, zPick);
        const count = gatesRef.current.cinchCrossedWires(cinchStartWx, cinchStartWy, endW.x, endW.y);
        if (count > 0 && bloodBlendRef.current > 0.1) {
          impulsesRef.current.push({ x: (cinchStartWx + endW.x) * 0.5, y: (cinchStartWy + endW.y) * 0.5, vx: 0, vy: 0, radius: 80, strength: 1.6 });
        }
        cinchLassoRef.current = null;
      } else if (draggingMode === "node" && bloodBlendRef.current > 0.1) {
        impulsesRef.current.push({ x: lastWx, y: lastWy, vx: 0, vy: 0, radius: 60, strength: 1.6 });
      }
      draggingMode = "none";
      dragNodeKey = -1;
    };

    const onWheel = (ev: WheelEvent): void => {
      ev.preventDefault();
      // In 2D NORMAL mode: regular two-finger/wheel scroll PANS smoothly,
      // while Ctrl/Cmd+wheel (or trackpad pinch) ZOOMS to cursor.
      if (visualModeRef.current === "2d-normal" && !ev.ctrlKey && !ev.metaKey) {
        cam.panByScreen(-ev.deltaX, -ev.deltaY);
      } else {
        const factor = Math.exp(-ev.deltaY * 0.0022);
        cam.zoomToCursor(ev.clientX, ev.clientY, factor);
      }
    };

    glCanvas.addEventListener("pointerdown", onPointerDown);
    glCanvas.addEventListener("pointermove", onPointerMove);
    glCanvas.addEventListener("pointerup", onPointerUp);
    glCanvas.addEventListener("wheel", onWheel, { passive: false });

    const drawMinimap = (view: ReturnType<DrawListBuffer["view"]>): void => {
      const mCanvas = minimapCanvasRef.current;
      if (!mCanvas) return;
      const ctx = mCanvas.getContext("2d");
      if (!ctx) return;
      const mw = mCanvas.width;
      const mh = mCanvas.height;
      ctx.clearRect(0, 0, mw, mh);

      const ext = view.extent;
      const ew = Math.max(1, ext.maxX - ext.minX);
      const eh = Math.max(1, ext.maxY - ext.minY);
      const sx = (mw - 10) / ew;
      const sy = (mh - 10) / eh;
      const scale = Math.min(sx, sy);
      const ox = (mw - ew * scale) * 0.5;
      const oy = (mh - eh * scale) * 0.5;

      // Subtle world bounds frame
      ctx.strokeStyle = "rgba(247, 242, 232, 0.12)";
      ctx.lineWidth = 1;
      ctx.strokeRect(ox, oy, ew * scale, eh * scale);

      // Draw sampled nodes (or density grid in 1M overview)
      ctx.fillStyle = visualModeRef.current === "2d-normal" ? "rgba(130, 165, 230, 0.65)" : "rgba(220, 31, 58, 0.72)";
      if (modeRef.current === "million") {
        // Show 10x10 macro density lattice representing all 1,000,000 nodes
        const cellW = (ew * scale) / 10;
        const cellH = (eh * scale) / 10;
        for (let r = 0; r < 10; r += 1) {
          for (let c = 0; c < 10; c += 1) {
            ctx.fillRect(ox + c * cellW + 1, oy + r * cellH + 1, Math.max(2, cellW - 2), Math.max(2, cellH - 2));
          }
        }
      } else {
        const step = Math.max(1, Math.floor(view.nodeCount / 140));
        for (let i = 0; i < view.nodeCount; i += step) {
          const o = i * NODE_STRIDE;
          const nx = ox + (view.nodeF32[o + 0]! - ext.minX) * scale;
          const ny = oy + (view.nodeF32[o + 1]! - ext.minY) * scale;
          const nw = Math.max(2.5, view.nodeF32[o + 2]! * scale);
          const nh = Math.max(2, view.nodeF32[o + 3]! * scale);
          ctx.fillRect(nx, ny, nw, nh);
        }
      }

      // Draw current camera viewport rectangle
      const vr = cam.visibleWorldRect();
      const vx0 = Math.max(0, ox + (vr.minX - ext.minX) * scale);
      const vy0 = Math.max(0, oy + (vr.minY - ext.minY) * scale);
      const vx1 = Math.min(mw, ox + (vr.maxX - ext.minX) * scale);
      const vy1 = Math.min(mh, oy + (vr.maxY - ext.minY) * scale);
      ctx.fillStyle = "rgba(247, 92, 64, 0.14)";
      ctx.fillRect(vx0, vy0, Math.max(4, vx1 - vx0), Math.max(4, vy1 - vy0));
      ctx.strokeStyle = "#f7f2e8";
      ctx.lineWidth = 1.25;
      ctx.strokeRect(vx0, vy0, Math.max(4, vx1 - vx0), Math.max(4, vy1 - vy0));
    };

    let rafId = 0;
    let lastT = performance.now();
    let fpsFrames = 0;
    let fpsTimer = 0;
    let smoothedFps = 120;
    let smoothedMs = 2.0;
    let hudTimer = 0.12;
    let lastShaderMode: WorldMode | null = null;
    let lastShaderRev = -1;
    let lastShaderParams: BloodShaderParams | null = null;

    const tick = (now: number): void => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
      lastT = now;
      const tSec = now * 0.001;
      const frameStart = performance.now();

      cam.step(dt);
      const targetBlood = visualModeRef.current === "3d-blood" ? 1.0 : 0.0;
      bloodBlendRef.current += (targetBlood - bloodBlendRef.current) * (1 - Math.exp(-dt * 12));
      if (Math.abs(bloodBlendRef.current - targetBlood) < 0.004) bloodBlendRef.current = targetBlood;

      const buf = drawBufRef.current;
      buf.clear();
      const imps = impulsesRef.current;

      const curMode = modeRef.current;
      const isPlaying = playingRef.current;
      const hKey = hoveredKeyRef.current;
      const sKey = selectedKeyRef.current;

      if (curMode === "million") {
        millionRef.current.emit(wasmEngineRef.current, tSec, cam, hKey, sKey, buf);
      } else if (curMode === "gates") {
        gatesRef.current.emit(dt, tSec, hKey, sKey, buf, imps);
      } else if (curMode === "cpu") {
        cpuRef.current.emit(dt, tSec, isPlaying, cam.zoom, hKey, sKey, buf, imps);
      } else if (curMode === "cnn") {
        cnnRef.current.emit(tSec, hKey, sKey, buf);
      } else if (curMode === "shader") {
        shaderRef.current.emit(tSec, shaderParamsRef.current, hKey, sKey, buf);
      } else if (curMode === "crowd") {
        crowdRef.current.emit(dt, tSec, isPlaying, hKey, sKey, buf, imps);
      } else {
        flowRef.current.emit(tSec, cam.zoom, hKey, sKey, buf);
      }

      if (curMode !== "million" && curMode !== "gates") {
        applyShapeOverrides(buf, shapeOverridesRef.current);
      }

      // D3 Real Live GLSL Dispatch: dirty-gated so zero GLSL strings allocate at 120 Hz when unchanged!
      const curShaderRev = shaderRef.current.revision;
      const curShaderParams = shaderParamsRef.current;
      if (
        curMode !== lastShaderMode ||
        (curMode === "shader" && (curShaderRev !== lastShaderRev || curShaderParams !== lastShaderParams))
      ) {
        lastShaderMode = curMode;
        lastShaderRev = curShaderRev;
        lastShaderParams = curShaderParams;
        const targetSnippet =
          curMode === "shader"
            ? shaderRef.current.compileSurfaceGlsl(curShaderParams).snippet
            : DEFAULT_SURFACE_GLSL_SNIPPET;
        const compileRes = renderer.recompileSurfaceShader(targetSnippet);
        if (compileRes.recompiled || !compileRes.ok) {
          setSurfaceCompile(compileRes);
        }
      }

      const effParams =
        curMode === "shader"
          ? shaderRef.current.effectiveParams(shaderParamsRef.current)
          : shaderParamsRef.current;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const view = buf.view();
      renderer.renderFrame(dt, tSec, cam, view, imps, effParams, dpr, bloodBlendRef.current, cinchLassoRef.current);
      drawMinimap(view);
      imps.length = 0;

      const frameMs = performance.now() - frameStart;
      smoothedMs = smoothedMs * 0.9 + frameMs * 0.1;
      fpsFrames += 1;
      fpsTimer += dt;
      if (fpsTimer >= 0.35) {
        smoothedFps = Math.round(fpsFrames / fpsTimer);
        fpsFrames = 0;
        fpsTimer = 0;
      }

      hudTimer += dt;
      if (hudTimer >= 0.12) {
        hudTimer = 0;
        setHud({
          fps: smoothedFps,
          frameMs: smoothedMs,
          nodes: view.nodeCount,
          totalLogicalNodes: view.totalLogicalNodes,
          edges: view.edgeCount + view.polyWires.length,
          cursors: view.cursorCount,
          zoom: cam.zoom,
          pitchDeg: cam.pitchDeg,
          selectedKey: selectedKeyRef.current,
          selectedShape: selectedShapeRef.current,
          million: millionRef.current.telemetry(cam.zoom),
          gates: gatesRef.current.telemetry(),
          cpu: cpuRef.current.telemetry(cam.zoom),
          cnn: cnnRef.current.telemetry(),
          crowd: crowdRef.current.telemetry(),
          flow: flowRef.current.evaluate(),
        });
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", syncSize);
      glCanvas.removeEventListener("pointerdown", onPointerDown);
      glCanvas.removeEventListener("pointermove", onPointerMove);
      glCanvas.removeEventListener("pointerup", onPointerUp);
      glCanvas.removeEventListener("wheel", onWheel);
      renderer.dispose();
    };
  }, []);

  const jumpMinimap = (ev: React.PointerEvent<HTMLCanvasElement>): void => {
    const rect = ev.currentTarget.getBoundingClientRect();
    const mx = ev.clientX - rect.left;
    const my = ev.clientY - rect.top;
    const ext = drawBufRef.current.extent;
    const ew = Math.max(1, ext.maxX - ext.minX);
    const eh = Math.max(1, ext.maxY - ext.minY);
    const scale = Math.min((rect.width - 10) / ew, (rect.height - 10) / eh);
    const ox = (rect.width - ew * scale) * 0.5;
    const oy = (rect.height - eh * scale) * 0.5;
    cameraRef.current.targetCx = ext.minX + (mx - ox) / scale;
    cameraRef.current.targetCy = ext.minY + (my - oy) / scale;
  };

  const updateParam = <K extends keyof BloodShaderParams>(k: K, v: number): void => {
    setShaderParams((prev) => ({ ...prev, [k]: v }));
  };

  const paintCnnPixel = (idx: number, val: number): void => {
    cnnRef.current.setPixel(idx, val);
    impulsesRef.current.push({ x: -415, y: 0, vx: 30, vy: 0, radius: 48, strength: 0.9 });
    setHud((prev) => ({ ...prev, cnn: cnnRef.current.telemetry() }));
  };

  const toggleShaderEdge = (idx: number): void => {
    const edge = shaderRef.current.edges[idx];
    if (!edge) return;
    edge.enabled = !edge.enabled;
    shaderRef.current.revision += 1;
    setEdgeToggles(shaderRef.current.edges.map((e) => e.enabled));
  };

  const toggleDiveIn = (): void => {
    const next = !divedIn;
    setDivedIn(next);
    flowRef.current.params.divedIn = next;
    const n2 = flowRef.current.nodes[2]!;
    if (next) {
      cameraRef.current.fitBounds(n2.x - 40, n2.y - 40, n2.x + n2.w + 40, n2.y + n2.h + 40, 1.3);
    } else {
      fitModeCamera("flow");
    }
    impulsesRef.current.push({ x: n2.x + n2.w * 0.5, y: n2.y + n2.h * 0.5, vx: 0, vy: 0, radius: 90, strength: 1.8 });
  };

  return (
    <div
      className="studio-root"
      data-visual={visualMode}
      data-cinematic={isCinematic ? "1" : "0"}
      onPointerUp={() => { paintStateRef.current = null; }}
    >
      <canvas ref={glCanvasRef} className="viewport-layer" />
      <canvas ref={labelCanvasRef} className="viewport-layer label-layer" />

      {glError && <div className="error-banner">{glError}</div>}

      {!isCinematic && (
        <>
          {/* Top Navigation, 7-World Switcher & Leica Smoked-Glass Controls Dock */}
          <header className="top-bar">
            <div className="brand-pill">
              <svg viewBox="0 0 28 28" className="brand-mark" aria-hidden="true">
                <rect width="28" height="28" rx="7" fill="rgba(14, 19, 28, 0.9)" stroke="rgba(236, 239, 244, 0.16)" />
                <path
                  d="M 7.5 8.5 L 14 20.5 L 20.5 8.5"
                  fill="none"
                  stroke="#58c4dd"
                  strokeWidth="2.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="14" cy="20.5" r="2.2" fill="#f0ac5f" />
              </svg>
              <span className="brand-wordmark">Vein</span>
              <span className="brand-sub">{visualMode === "3d-blood" ? "Studio 3D" : "Studio 2D"}</span>
            </div>

            <nav className="mode-tabs" aria-label="Studio worlds">
              {STUDIO_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  data-mode={t.world}
                  data-tab={t.id}
                  className={`mode-btn ${activeTab === t.id && mode === t.world ? "active" : ""}`}
                  onClick={() => selectStudioTab(t.id)}
                >
                  <span className="keycap">{t.key}</span>
                  <span>{t.label}</span>
                </button>
              ))}
            </nav>

            <div className="controls-dock">
              <div className="visual-toggle" role="group" aria-label="Visual mode">
                <button
                  type="button"
                  data-visual="2d-normal"
                  className={`visual-btn ${visualMode === "2d-normal" ? "active-2d" : ""}`}
                  onClick={() => switchVisualMode("2d-normal")}
                >
                  2D
                </button>
                <button
                  type="button"
                  data-visual="3d-blood"
                  className={`visual-btn ${visualMode === "3d-blood" ? "active-3d" : ""}`}
                  onClick={() => switchVisualMode("3d-blood")}
                >
                  3D Blood
                </button>
              </div>

              <span className="dock-divider" aria-hidden="true" />

              <div className="view-actions">
                <button
                  type="button"
                  className="action-btn dock-btn"
                  onClick={() => cameraRef.current.zoomToCursor(cameraRef.current.viewportW * 0.45, cameraRef.current.viewportH * 0.5, 1.35)}
                  title="Zoom in"
                  aria-label="Zoom in"
                >
                  +
                </button>
                <button
                  type="button"
                  className="action-btn dock-btn"
                  onClick={() => cameraRef.current.zoomToCursor(cameraRef.current.viewportW * 0.45, cameraRef.current.viewportH * 0.5, 1 / 1.35)}
                  title="Zoom out"
                  aria-label="Zoom out"
                >
                  −
                </button>
                <button type="button" className="action-btn dock-btn" onClick={() => setPlaying((p) => !p)}>
                  {playing ? "Pause" : "Run"}
                </button>
                <button type="button" className="action-btn dock-btn" onClick={() => fitModeCamera(mode, activeTab)}>
                  Fit
                </button>
                <button
                  type="button"
                  className={`action-btn dock-btn ${inspectorOpen ? "is-open" : ""}`}
                  onClick={() => setInspectorOpen((v) => !v)}
                  title="Toggle inspector panel (I)"
                >
                  {inspectorOpen ? "Hide" : "Inspect"}
                </button>
              </div>
            </div>
          </header>

      {/* Interactive Minimap (click/drag to jump anywhere in 1M nodes or any world!) */}
      <div className="minimap-card">
        <div className="minimap-head">
          <span>MINIMAP</span>
          <span>{hud.totalLogicalNodes.toLocaleString()} NODES</span>
        </div>
        <canvas
          ref={minimapCanvasRef}
          width={162}
          height={102}
          className="minimap-canvas"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            jumpMinimap(e);
          }}
          onPointerMove={(e) => {
            if (e.buttons === 1) jumpMinimap(e);
          }}
        />
      </div>

      {/* Floating Universal Node Shape Picker (appears whenever any node is selected!) */}
      {hud.selectedKey >= 0 && (
        <div className="shape-bar" role="toolbar" aria-label="Change node shape">
          <span className="shape-bar-label">NODE #{hud.selectedKey.toLocaleString()} SHAPE (S)</span>
          {SHAPE_LIST.map((sh) => (
            <button
              key={sh.id}
              type="button"
              data-shape={sh.short}
              className={`shape-pill ${hud.selectedShape === sh.id ? "active" : ""}`}
              onClick={() => applyShapeToSelected(sh.id)}
            >
              {sh.short}
            </button>
          ))}
        </div>
      )}

      {/* Right Surgical Inspector */}
      {inspectorOpen && <aside className="inspector-card">
        {visualMode === "3d-blood" && (
          <>
            <div className="slider-row">
              <div className="slider-head">
                <span>CAMERA TILT</span>
                <strong>{Math.round(pitchSlider)}°</strong>
              </div>
              <input
                type="range"
                min={0}
                max={62}
                step={1}
                value={pitchSlider}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setPitchSlider(v);
                  cameraRef.current.setPitchTarget(v);
                }}
              />
            </div>

            <div className="slider-row">
              <div className="slider-head">
                <span>BLOOD VISCOSITY</span>
                <strong>{shaderParams.viscosity.toFixed(2)}</strong>
              </div>
              <input
                type="range"
                min={0.25}
                max={1.6}
                step={0.05}
                value={shaderParams.viscosity}
                onChange={(e) => updateParam("viscosity", Number(e.target.value))}
              />
            </div>
          </>
        )}

        {/* World 1: 1,048,576 Nodes Inspector (Real Blood WASM vein_lod_cut_1m) */}
        {mode === "million" && (
          <>
            <div className="inspector-header">
              <span className="inspector-title">1M-Node Blood LOD</span>
              <span className="inspector-tag">{hud.million.wasmBacked ? `${hud.million.wasmCutUs} µs WASM` : "LOADING"}</span>
            </div>
            <div className="stat-grid">
              <div className="stat-box">
                <div className="stat-label">LOGICAL NODES</div>
                <div className="stat-val hot">{hud.million.totalNodes.toLocaleString()}</div>
              </div>
              <div className="stat-box">
                <div className="stat-label">CLUSTERS / DRAWN</div>
                <div className="stat-val">
                  {hud.million.clusterCount.toLocaleString()} · {hud.million.visibleDrawn}
                </div>
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">ACTIVE HIERARCHY TIER</div>
              <div style={{ fontSize: 10.5, marginTop: 3, color: "var(--bone)" }}>{hud.million.lodTier}</div>
            </div>
            <div className="btn-row">
              {(
                [
                  ["1M OVERVIEW", 0.00062],
                  ["SECTORS", 0.003],
                  ["BLOCKS", 0.014],
                  ["LEAF 1:1", 0.045],
                ] as const
              ).map(([lbl, z]) => (
                <button
                  key={lbl}
                  type="button"
                  data-million-lod={lbl}
                  className="action-btn"
                  onClick={() => {
                    cameraRef.current.targetZoom = z;
                  }}
                >
                  {lbl}
                </button>
              ))}
              <button
                type="button"
                data-deep-dive="million"
                className="action-btn primary"
                onClick={() => {
                  cameraRef.current.targetCx = 500_000;
                  cameraRef.current.targetCy = 500_000;
                  cameraRef.current.targetZoom = MAX_ZOOM;
                }}
              >
                DEEP DIVE 10¹²×
              </button>
            </div>
            <div className="stat-box">
              <div className="stat-label">ZERO-COPY WASM LINEAR MEMORY</div>
              <div style={{ fontSize: 10, marginTop: 3, color: "var(--bone-dim)" }}>
                <code>vein_lod_cut_1m</code> writes packed 52B NodeInstances straight from Blood WASM ({hud.million.editedOverrides} edited).
              </div>
            </div>
          </>
        )}

        {/* World 2: Digital Logic Gates + Rope Wire Tidying */}
        {mode === "gates" && (
          <>
            <div className="inspector-header">
              <span className="inspector-title">Digital Logic + Ropes</span>
              <span className="inspector-tag">4-BIT ADDER</span>
            </div>
            <div className="stat-grid">
              <div className="stat-box">
                <div className="stat-label">A + B</div>
                <div className="stat-val">
                  {hud.gates.aVal} + {hud.gates.bVal}
                </div>
              </div>
              <div className="stat-box">
                <div className="stat-label">SUM LEDS</div>
                <div className="stat-val hot">
                  {hud.gates.sumVal} ({hud.gates.sumBits.slice().reverse().join("")})
                </div>
              </div>
            </div>

            <div className="bit-row">
              <span className="bit-label">IN A</span>
              <div className="bit-btns">
                {[3, 2, 1, 0].map((b) => (
                  <button
                    key={b}
                    type="button"
                    data-gate-a={b}
                    className={`bit-btn ${hud.gates.aBits[b] ? "high" : ""}`}
                    onClick={() => {
                      gatesRef.current.toggleInput("A", b);
                      setHud((prev) => ({ ...prev, gates: gatesRef.current.telemetry() }));
                    }}
                  >
                    {hud.gates.aBits[b]}
                  </button>
                ))}
              </div>
            </div>
            <div className="bit-row">
              <span className="bit-label">IN B</span>
              <div className="bit-btns">
                {[3, 2, 1, 0].map((b) => (
                  <button
                    key={b}
                    type="button"
                    data-gate-b={b}
                    className={`bit-btn ${hud.gates.bBits[b] ? "high" : ""}`}
                    onClick={() => {
                      gatesRef.current.toggleInput("B", b);
                      setHud((prev) => ({ ...prev, gates: gatesRef.current.telemetry() }));
                    }}
                  >
                    {hud.gates.bBits[b]}
                  </button>
                ))}
              </div>
            </div>

            <div className="btn-row">
              <button
                type="button"
                data-gates-action="tidy"
                className="action-btn primary"
                onClick={() => {
                  gatesRef.current.tidyAllWires();
                  setHud((prev) => ({ ...prev, gates: gatesRef.current.telemetry() }));
                }}
              >
                TIDY WIRES (W)
              </button>
              <button
                type="button"
                data-gates-action="scramble"
                className="action-btn"
                onClick={() => {
                  gatesRef.current.scramble();
                  setHud((prev) => ({ ...prev, gates: gatesRef.current.telemetry() }));
                }}
              >
                SCRAMBLE
              </button>
              <button
                type="button"
                data-gates-action="rope-tool"
                className={`action-btn ${ropeTool ? "primary" : ""}`}
                onClick={() => setRopeTool((v) => !v)}
              >
                {ropeTool ? "ROPE CINCH: ON" : "TIDY ROPE"}
              </button>
              <button
                type="button"
                className="action-btn"
                onClick={() => {
                  gatesRef.current.clearPins();
                  setHud((prev) => ({ ...prev, gates: gatesRef.current.telemetry() }));
                }}
              >
                UNPIN
              </button>
            </div>
            <div className="stat-box">
              <div className="stat-label">CABLE PHYSICS</div>
              <div style={{ fontSize: 10, marginTop: 3, color: "var(--bone-dim)" }}>
                {hud.gates.tidiedCount}/{hud.gates.wireCount} bus-tidied · {hud.gates.pinnedWaypoints} pinned anchors.
                Hold Shift + drag across wires to cinch! Click any wire to drop a pin.
              </div>
            </div>
          </>
        )}

        {/* World 3: Real Gate-Level Hardware Circuit Computer (Game of Life + Silhouette ROM) */}
        {mode === "cpu" && (
          <>
            <div className="inspector-header">
              <span className="inspector-title">{activeTab === "cmos" ? "CMOS Break-It Lab" : "2,433-Gate Life Circuit"}</span>
              <span className="inspector-tag">{hud.cpu.lodLevel}</span>
            </div>
            <div className="stat-grid">
              <div className="stat-box">
                <div className="stat-label">REAL GATES</div>
                <div className="stat-val hot">{hud.cpu.gateCount.toLocaleString()}</div>
              </div>
              <div className="stat-box">
                <div className="stat-label">ALIVE / CLK</div>
                <div className="stat-val">
                  {hud.cpu.aliveCount} · #{hud.cpu.cycle}
                </div>
              </div>
            </div>

            <div className="btn-row">
              {(["GLIDER", "PULSAR", "R-PENT", "SILHOUETTE"] as const).map((prog) => (
                <button
                  key={prog}
                  type="button"
                  data-cpu-prog={prog}
                  className={`action-btn ${hud.cpu.program === prog ? "primary" : ""}`}
                  onClick={() => {
                    cpuRef.current.setProgram(prog);
                    setHud((prev) => ({ ...prev, cpu: cpuRef.current.telemetry(cameraRef.current.zoom) }));
                  }}
                >
                  {prog}
                </button>
              ))}
            </div>

            <div className="btn-row">
              <button
                type="button"
                className="action-btn primary"
                onClick={() => {
                  cpuRef.current.stepClock(impulsesRef.current);
                  setHud((prev) => ({ ...prev, cpu: cpuRef.current.telemetry(cameraRef.current.zoom) }));
                }}
              >
                STEP CLK
              </button>
              <button
                type="button"
                className="action-btn"
                onClick={() => {
                  cpuRef.current.reset();
                  setHud((prev) => ({ ...prev, cpu: cpuRef.current.telemetry(cameraRef.current.zoom) }));
                }}
              >
                RESET
              </button>
            </div>
            <div className="slider-row">
              <div className="slider-head">
                <span>CLOCK OSC</span>
                <strong>{cpuHz.toFixed(1)} Hz</strong>
              </div>
              <input
                type="range"
                min={0.5}
                max={12}
                step={0.5}
                value={cpuHz}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setCpuHz(v);
                  cpuRef.current.hz = v;
                }}
              />
            </div>
            <div className="btn-row">
              {(
                [
                  ["L0 BOARD", 0.72, 90, 0],
                  ["L1 CELLS", 1.02, 70, 0],
                  ["L2 GATES", 1.88, 72, 0],
                  ["L3 CMOS", 3.4, 34, 0],
                  ["L4 SILICON", 1200, 0, 0],
                  ["L5 ATOMIC", MAX_ZOOM, 0, 0],
                ] as const
              ).map(([lbl, z, tx, ty]) => (
                <button
                  key={lbl}
                  type="button"
                  data-cpu-lod={lbl}
                  className={`action-btn ${hud.cpu.lodLevel === lbl ? "primary" : ""}`}
                  onClick={() => {
                    cameraRef.current.targetZoom = z;
                    cameraRef.current.targetCx = tx;
                    cameraRef.current.targetCy = ty;
                  }}
                >
                  {lbl}
                </button>
              ))}
              <button
                type="button"
                data-deep-dive="cpu"
                className="action-btn primary"
                onClick={() => {
                  cameraRef.current.targetCx = 0;
                  cameraRef.current.targetCy = 0;
                  cameraRef.current.targetZoom = MAX_ZOOM;
                }}
              >
                DEEP DIVE 10¹²×
              </button>
            </div>

            {/* D11 Time-Travel Scrubber */}
            <div className="slider-row">
              <div className="slider-head">
                <span>TIME-TRAVEL SCRUB</span>
                <strong data-testid="cpu-gen-readout">
                  GEN {hud.cpu.historyIndex} / {hud.cpu.maxHistoryGen}
                </strong>
              </div>
              <input
                type="range"
                data-testid="cpu-time-scrub"
                min={0}
                max={Math.max(1, hud.cpu.maxHistoryGen)}
                step={1}
                value={hud.cpu.historyIndex}
                disabled={hud.cpu.maxHistoryGen === 0}
                onChange={(e) => {
                  const gen = Number(e.target.value);
                  setPlaying(false);
                  cpuRef.current.scrubTo(gen);
                  setHud((prev) => ({ ...prev, cpu: cpuRef.current.telemetry(cameraRef.current.zoom) }));
                }}
              />
            </div>

            {/* D11 Break-It Fault Injection */}
            <div className="stat-box">
              <div className="stat-label" style={{ display: "flex", justifyContent: "space-between" }}>
                <span>BREAK-IT FAULT INJECTION</span>
                <span
                  data-testid="cpu-divergence"
                  style={{ color: hud.cpu.divergedCount > 0 ? "var(--ember)" : "var(--bone-dim)" }}
                >
                  {hud.cpu.divergedCount}/64 DIVERGED
                </span>
              </div>
              <div className="btn-row" style={{ marginTop: 6 }}>
                {(
                  [
                    ["BIT_FAULT", "INJECT BIT FAULT"],
                    ["SHORT_GND", "SHORT CMOS TO GND"],
                    ["CUT_PMOS", "CUT PMOS GATE"],
                  ] as readonly [CircuitFault, string][]
                ).map(([faultId, lbl]) => (
                  <button
                    key={faultId}
                    type="button"
                    data-cpu-fault={faultId}
                    className={`action-btn ${hud.cpu.fault === faultId ? "primary" : ""}`}
                    onClick={() => {
                      cpuRef.current.injectFault(faultId, impulsesRef.current);
                      setHud((prev) => ({ ...prev, cpu: cpuRef.current.telemetry(cameraRef.current.zoom) }));
                    }}
                  >
                    {lbl}
                  </button>
                ))}
                <button
                  type="button"
                  data-cpu-fault="RESTORE"
                  className="action-btn"
                  onClick={() => {
                    cpuRef.current.restoreCircuit(impulsesRef.current);
                    setHud((prev) => ({ ...prev, cpu: cpuRef.current.telemetry(cameraRef.current.zoom) }));
                  }}
                >
                  RESTORE CIRCUIT
                </button>
              </div>
            </div>

            <div className="stat-box">
              <div className="stat-label">
                CELL [{hud.cpu.cellSig.row},{hud.cpu.cellSig.col}] CAUSAL PROBE · {hud.cpu.flippedCount} FLIPS
              </div>
              <div data-testid="cpu-causal-summary" style={{ fontSize: 10, marginTop: 3, color: "var(--bone)" }}>
                {hud.cpu.causalSummary}
              </div>
              <div style={{ fontSize: 9.5, marginTop: 3, color: "var(--bone-dim)" }}>
                POP={hud.cpu.cellSig.neighborCount} ({hud.cpu.cellSig.s3}
                {hud.cpu.cellSig.s2}
                {hud.cpu.cellSig.s1}
                {hud.cpu.cellSig.s0}) · IS2={hud.cpu.cellSig.is2} IS3={hud.cpu.cellSig.is3} · NEXT=
                {hud.cpu.cellSig.nextAlive}
              </div>
            </div>
          </>
        )}

        {/* World 4: Real CNN Inspector */}
        {mode === "cnn" && (
          <>
            <div className="inspector-header">
              <span className="inspector-title">Live 8×8 Digit CNN</span>
              <span className="inspector-tag">
                DIGIT {hud.cnn.predicted} · {Math.round(hud.cnn.confidence * 100)}%
              </span>
            </div>
            <div className="cnn-grid" role="grid" aria-label="Drawable 8x8 digit input">
              {hud.cnn.pixels.map((v, idx) => (
                <div
                  key={idx}
                  className={`cnn-cell ${v > 0.5 ? "on" : ""}`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    const next = v > 0.5 ? 0 : 1;
                    paintStateRef.current = next;
                    paintCnnPixel(idx, next);
                  }}
                  onPointerEnter={() => {
                    if (paintStateRef.current !== null) {
                      paintCnnPixel(idx, paintStateRef.current);
                    }
                  }}
                />
              ))}
            </div>
            <div className="btn-row">
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => (
                <button
                  key={d}
                  type="button"
                  data-cnn-digit={d}
                  className={`action-btn ${hud.cnn.predicted === d ? "primary" : ""}`}
                  onClick={() => {
                    cnnRef.current.loadDigit(d);
                    impulsesRef.current.push({ x: -415, y: 0, vx: 70, vy: 0, radius: 64, strength: 1.5 });
                    setHud((prev) => ({ ...prev, cnn: cnnRef.current.telemetry() }));
                  }}
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                className="action-btn"
                onClick={() => {
                  cnnRef.current.clearPixels();
                  setHud((prev) => ({ ...prev, cnn: cnnRef.current.telemetry() }));
                }}
              >
                CLR
              </button>
            </div>
            <div className="prob-list">
              {hud.cnn.probs.map((p, d) => (
                <div key={d} className={`prob-row ${d === hud.cnn.predicted ? "winner" : ""}`}>
                  <span>{d}</span>
                  <div className="prob-track">
                    <div className="prob-fill" style={{ width: `${Math.round(p * 100)}%` }} />
                  </div>
                  <span>{(p * 100).toFixed(0)}%</span>
                </div>
              ))}
            </div>
          </>
        )}

        {/* World 5: Live Blood Shader Editor (D3 Real Live GLSL GPU Dispatch + Blood WASM WGSL) */}
        {mode === "shader" && (
          <>
            <div className="inspector-header">
              <span className="inspector-title">Blood Shader Graph</span>
              <span className="inspector-tag" data-testid="shader-gpu-badge">
                {surfaceCompile.ok
                  ? `GPU #${surfaceCompile.compileCount} · ${surfaceCompile.compileMs.toFixed(1)}ms`
                  : "GLSL ERR"}
              </span>
            </div>
            {(
              [
                ["BEER-LAMBERT", "absorption", 0.35, 2.2, 0.05],
                ["RIPPLE GAIN", "rippleStrength", 0.2, 2.5, 0.05],
                ["BONE SPECULAR", "specularBone", 0.2, 2.0, 0.05],
                ["INK GRAINS", "grainDensity", 0.0, 1.0, 0.05],
                ["PULSE SPEED", "pulseSpeed", 0.2, 3.0, 0.1],
              ] as const
            ).map(([label, key, min, max, step]) => (
              <div key={key} className="slider-row">
                <div className="slider-head">
                  <span>{label}</span>
                  <strong>{shaderParams[key].toFixed(2)}</strong>
                </div>
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={shaderParams[key]}
                  onChange={(e) => updateParam(key, Number(e.target.value))}
                />
              </div>
            ))}
            <div className="btn-row">
              {(
                [
                  [4, "BeerLambert"],
                  [5, "Viscosity"],
                  [6, "BoneLobes"],
                  [1, "InkGrains"],
                  [2, "RippleSWE"],
                ] as const
              ).map(([idx, lbl]) => (
                <button
                  key={idx}
                  type="button"
                  data-shader-wire={lbl}
                  className={`wire-toggle ${edgeToggles[idx] ? "" : "off"}`}
                  onClick={() => toggleShaderEdge(idx)}
                >
                  <span>{lbl}</span>
                </button>
              ))}
            </div>
            <div className="btn-row">
              <button
                type="button"
                data-shader-tab="wgsl"
                className={`action-btn ${shaderCodeTab === "wgsl" ? "primary" : ""}`}
                onClick={() => setShaderCodeTab("wgsl")}
              >
                WGSL (BLOOD WASM)
              </button>
              <button
                type="button"
                data-shader-tab="glsl"
                className={`action-btn ${shaderCodeTab === "glsl" ? "primary" : ""}`}
                onClick={() => setShaderCodeTab("glsl")}
              >
                GLSL (LIVE GPU)
              </button>
            </div>
            {surfaceCompile.error && (
              <div className="stat-box" style={{ borderColor: "var(--ruby)", color: "var(--ember)", fontSize: 10 }}>
                {surfaceCompile.error}
              </div>
            )}
            <pre className="wgsl-box" data-testid="shader-code-box">
              {shaderCodeTab === "wgsl"
                ? shaderRef.current.compileWgsl(shaderParams, wasmEngineRef.current)
                : shaderRef.current.compileSurfaceGlsl(shaderParams).snippet}
            </pre>
          </>
        )}

        {/* World 6: 2,000 Sim People + Real @vein/sync Multi-Tab & 1,000-Replica Chaos */}
        {mode === "crowd" && (
          <>
            <div className="inspector-header">
              <span className="inspector-title">Multiplayer Swarm</span>
              <span className="inspector-tag" data-testid="crowd-sync-badge">
                {hud.crowd.remotePeerCount > 0
                  ? `LIVE · ${hud.crowd.remotePeerCount} TAB${hud.crowd.remotePeerCount === 1 ? "" : "S"}`
                  : hud.crowd.multiTabConnected
                    ? "@VEIN/SYNC"
                    : "CRDT SYNC"}
              </span>
            </div>
            <div className="stat-grid">
              <div className="stat-box">
                <div className="stat-label">EDITORS</div>
                <div className="stat-val hot">{hud.crowd.editorCount.toLocaleString()}</div>
              </div>
              <div className="stat-box">
                <div className="stat-label">OPS / SEC</div>
                <div className="stat-val">{hud.crowd.opsPerSec.toLocaleString()}</div>
              </div>
              <div className="stat-box">
                <div className="stat-label">TREE CYCLES</div>
                <div className="stat-val">{hud.crowd.chaosCycles}</div>
              </div>
              <div className="stat-box">
                <div className="stat-label">TAB PEERS</div>
                <div className="stat-val" data-testid="crowd-peer-count">
                  {hud.crowd.remotePeerCount}
                </div>
              </div>
            </div>

            <div className="slider-row">
              <div className="slider-head">
                <span>CHAOS DROP %</span>
                <strong data-testid="chaos-drop-readout">{chaosDropPct}%</strong>
              </div>
              <input
                type="range"
                data-testid="chaos-drop-slider"
                min={0}
                max={75}
                step={5}
                value={chaosDropPct}
                onChange={(e) => {
                  const pct = Number(e.target.value);
                  setChaosDropPct(pct);
                  crowdRef.current.setDropRate(pct / 100);
                  setHud((prev) => ({ ...prev, crowd: crowdRef.current.telemetry() }));
                }}
              />
            </div>

            <div className="btn-row">
              <button
                type="button"
                data-testid="chaos-partition-btn"
                className={`action-btn ${hud.crowd.partitioned ? "primary" : ""}`}
                onClick={() => {
                  crowdRef.current.setPartitioned(!hud.crowd.partitioned, impulsesRef.current);
                  setHud((prev) => ({ ...prev, crowd: crowdRef.current.telemetry() }));
                }}
              >
                {hud.crowd.partitioned ? "HEAL PARTITION" : "PARTITION"}
              </button>
              <button
                type="button"
                data-testid="chaos-run-btn"
                className="action-btn"
                onClick={() => {
                  crowdRef.current.triggerChaosVerification();
                  setHud((prev) => ({ ...prev, crowd: crowdRef.current.telemetry() }));
                }}
              >
                RUN 1K CHAOS
              </button>
            </div>

            <div className="stat-box">
              <div className="stat-label">1,000-REPLICA CHAOS PROOF (@VEIN/SYNC)</div>
              <div
                data-testid="chaos-status"
                style={{
                  fontSize: 10.5,
                  marginTop: 4,
                  fontWeight: 600,
                  color: hud.crowd.partitioned
                    ? "var(--ember)"
                    : hud.crowd.chaosVerifying
                      ? "var(--bone-dim)"
                      : hud.crowd.chaosAllDigestsEqual
                        ? "#8ce99a"
                        : "var(--ruby)",
                }}
              >
                {hud.crowd.partitioned
                  ? `PARTITIONED · ${hud.crowd.liveHubDropped.toLocaleString()} BUFFERED`
                  : hud.crowd.chaosVerifying || hud.crowd.chaosDigestHex === "pending"
                    ? "VERIFYING 1,000 REPLICAS…"
                    : `CONVERGED · ${hud.crowd.chaosCycles} CYCLES · allDigestsEqual: ${String(hud.crowd.chaosAllDigestsEqual)}`}
              </div>
              <div
                data-testid="chaos-digest"
                style={{ fontSize: 9.5, marginTop: 4, color: "var(--bone-dim)", lineHeight: 1.4 }}
              >
                {hud.crowd.partitioned
                  ? `Split-brain PART-A ∥ PART-B active (delivered: ${hud.crowd.liveHubDelivered}, dups: ${hud.crowd.liveHubDuplicated}). Click HEAL to retransmit & prove 1K convergence.`
                  : `fnv64: 0x${hud.crowd.chaosDigestHex} · re-tx ${hud.crowd.chaosDropped.toLocaleString()} · dedup ${hud.crowd.chaosDuplicates.toLocaleString()}`}
              </div>
            </div>

            <div className="stat-box">
              <div className="stat-label">LIVE MULTI-TAB BROADCASTCHANNEL</div>
              <div style={{ fontSize: 9.5, marginTop: 3, color: "var(--bone-dim)" }}>
                Open 2 tabs in 2K SIM to share 32B binary cursors, blood ripples & card drags (peer #{hud.crowd.localPeerId % 10000}).
              </div>
            </div>

            <button
              type="button"
              className="action-btn primary"
              onClick={() => {
                for (let k = 0; k < 6; k += 1) {
                  impulsesRef.current.push({
                    x: (k - 2.5) * 210,
                    y: (k % 2 === 0 ? -1 : 1) * 120,
                    vx: 0,
                    vy: 0,
                    radius: 85,
                    strength: 2.2,
                  });
                }
              }}
            >
              SHOCKWAVE SPLASH
            </button>
          </>
        )}

        {/* World 7: Live Compound Subgraph Flow */}
        {mode === "flow" && (
          <>
            <div className="inspector-header">
              <span className="inspector-title">Compound Flow</span>
              <span className="inspector-tag">{hud.flow.routedBranch}</span>
            </div>
            <button type="button" className="action-btn primary" onClick={toggleDiveIn}>
              {divedIn ? "SURFACE FROM SUBGRAPH" : "DIVE INTO RISK SUBGRAPH"}
            </button>
            <div className="stat-grid">
              <div className="stat-box">
                <div className="stat-label">RISK SCORE</div>
                <div className="stat-val hot">{hud.flow.riskScore.toFixed(0)}</div>
              </div>
              <div className="stat-box">
                <div className="stat-label">ROUTE</div>
                <div className="stat-val">{hud.flow.routedBranch}</div>
              </div>
            </div>
            <div className="slider-row">
              <div className="slider-head">
                <span>WEBHOOK AMOUNT</span>
                <strong>${flowAmt}</strong>
              </div>
              <input
                type="range"
                min={50}
                max={800}
                step={10}
                value={flowAmt}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setFlowAmt(v);
                  flowRef.current.params.amount = v;
                  impulsesRef.current.push({ x: -460, y: 0, vx: 90, vy: 0, radius: 55, strength: 1.2 });
                }}
              />
            </div>
            <div className="slider-row">
              <div className="slider-head">
                <span>RISK MULTIPLIER</span>
                <strong>{flowMult.toFixed(2)}×</strong>
              </div>
              <input
                type="range"
                min={0.5}
                max={3.0}
                step={0.05}
                value={flowMult}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setFlowMult(v);
                  flowRef.current.params.multiplier = v;
                  impulsesRef.current.push({ x: 110, y: 0, vx: 90, vy: 0, radius: 55, strength: 1.2 });
                }}
              />
            </div>
            <div className="slider-row">
              <div className="slider-head">
                <span>ALERT THRESHOLD</span>
                <strong>{flowThr}</strong>
              </div>
              <input
                type="range"
                min={100}
                max={950}
                step={10}
                value={flowThr}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setFlowThr(v);
                  flowRef.current.params.threshold = v;
                  impulsesRef.current.push({ x: 440, y: 0, vx: 90, vy: 0, radius: 55, strength: 1.2 });
                }}
              />
            </div>
          </>
        )}
      </aside>}

      {/* Bottom Surgical Telemetry + Non-Faked Blood WASM Runtime Badge */}
      <footer className="telemetry-bar">
        <span className="telemetry-dot" />
        <span
          data-wasm-status={wasmState.status}
          className={`wasm-badge ${wasmState.status}`}
          title={
            wasmState.status === "ready"
              ? `vein.wasm (${(wasmState.rawBytes / 1024).toFixed(1)} KB raw, 0 imports, layout ${wasmState.layoutHashHex})`
              : wasmState.status === "error"
                ? wasmState.message
                : "Fetching /vein.wasm"
          }
        >
          {wasmState.status === "ready"
            ? `BLOOD WASM · ${wasmState.sizeLabel} · ABI ${wasmState.abiVersionLabel}`
            : wasmState.status === "error"
              ? `WASM ERR · ${wasmState.message}`
              : "BOOTING WASM…"}
        </span>
        <span className="telemetry-sep" aria-hidden="true" />
        <span>
          <strong>{hud.fps}</strong> FPS ({hud.frameMs.toFixed(1)} ms)
        </span>
        <span className="telemetry-sep" aria-hidden="true" />
        {hud.totalLogicalNodes > hud.nodes ? (
          <span>
            <strong>{hud.totalLogicalNodes.toLocaleString()}</strong> NODES · <strong>{hud.nodes}</strong> DRAWN
          </span>
        ) : (
          <span>
            NODES <strong>{hud.nodes}</strong>
          </span>
        )}
        <span className="telemetry-sep" aria-hidden="true" />
        <span>
          WIRES <strong>{hud.edges}</strong>
        </span>
        {hud.cursors > 0 && (
          <>
            <span className="telemetry-sep" aria-hidden="true" />
            <span>
              CURSORS <strong>{hud.cursors.toLocaleString()}</strong>
            </span>
          </>
        )}
        <span className="telemetry-sep" aria-hidden="true" />
        <span>
          ZOOM{" "}
          <strong data-testid="hud-zoom-readout">
            {formatZoomMagnitude(hud.zoom)}
            {hud.zoom >= 1000 ? ` (${formatDynamicZoomSpan(hud.zoom)} span)` : ""}
          </strong>
        </span>
        <span className="telemetry-sep" aria-hidden="true" />
        <span>
          {visualMode === "2d-normal" ? "2D" : `3D ${Math.round(hud.pitchDeg)}°`}
        </span>
      </footer>

      <div className="hint-bar">
        1–7 Worlds · B 2D/3D · I Inspector · S Shape · R Fit
      </div>
        </>
      )}
    </div>
  );
}
