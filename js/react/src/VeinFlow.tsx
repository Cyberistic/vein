import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import type {
  VeinArrowheadKind,
  VeinConnection,
  VeinEdge,
  VeinEdgeChange,
  VeinNode,
  VeinNodeChange,
  VeinPoint,
  VeinTagPortal,
  VeinViewport,
  VeinWasmSource,
} from "../../core/dist/index.js";
import {
  collectTagPortals,
  computeBezierArrowhead,
  computeEdgeArrowheads,
  copySubgraphSelection,
  createGraphHistory,
  getNodePorts,
  getPortAnchorWorld,
  normalizeMarqueeRect,
  pasteSubgraphSelection,
  pushGraphHistory,
  redoGraphHistory,
  resolveTagLinks,
  selectNodesInMarquee,
  undoGraphHistory,
  type MarqueeRect,
  type VeinGraphClipboard,
  type VeinGraphHistory,
} from "./arrows.ts";
import { BackgroundLayer } from "./BackgroundLayer.tsx";
import {
  createConnectionRegistry,
  resolveConnectionDriver,
  type ConnectionDriver,
  type ConnectionDriverContext,
  type VeinWireTie,
} from "./connections/index.ts";
import {
  VeinContextBridge,
  useOptionalVeinContext,
  useVeinStateController,
} from "./context.tsx";
import {
  DEFAULT_PORTAL_ZOOM_THRESHOLD,
  computePortalOpacity,
  computeSubgraphBounds,
  computeSubgraphFitViewport,
  extractNodeSubgraph,
  isEditableEventTarget,
  resolvePortalKeyAction,
  resolvePortalPath,
  type VeinPortalBreadcrumbItem,
  type VeinSubgraphSpec,
} from "./portal.ts";
import {
  MAX_DOM_LEASES_HARD_CAP,
  computeDomLeases,
  formatPackedRgba,
  renderSvgShapePath,
  type PendingConnectionLine,
} from "./renderer.ts";
import {
  defaultBackgroundForTheme,
  resolveVeinTheme,
  type VeinBackgroundVariant,
  type VeinFlowTheme,
} from "./theme.ts";
import {
  useGraphTransition,
  type TransitionedNode,
  type VeinTransitionConfig,
} from "./transitions/index.ts";
import {
  WEBGL2_AUTO_THRESHOLD,
  WebGL2NodeLayer,
  resolveSdfShapeId,
  resolveVeinFlowRenderer,
  type ActiveVeinRenderer,
  type VeinFlowRendererMode,
  type VeinFlowRendererStats,
  type VeinSdfShape,
} from "./WebGL2NodeLayer.ts";

export {
  WEBGL2_AUTO_THRESHOLD,
  resolveVeinFlowRenderer,
  type ActiveVeinRenderer,
  type VeinFlowRendererMode,
  type VeinFlowRendererStats,
};

export interface VeinNodeComponentProps<TData = Record<string, unknown>> {
  readonly id: string;
  readonly data: TData;
  readonly selected: boolean;
  readonly hovered: boolean;
  readonly mode: "2d" | "3d";
}

export type VeinNodeTypes<TData = Record<string, unknown>> = Readonly<
  Record<string, ComponentType<VeinNodeComponentProps<TData>>>
>;

export interface VeinFlowProps<TData = Record<string, unknown>> {
  readonly nodes: readonly VeinNode<TData>[];
  readonly edges?: readonly VeinEdge[];
  readonly onNodesChange?: (changes: readonly VeinNodeChange[]) => void;
  readonly onEdgesChange?: (changes: readonly VeinEdgeChange[]) => void;
  readonly onConnect?: (connection: VeinConnection) => void;
  /** Optional full-graph callback enabling built-in Ctrl/Cmd+C/V/X/D, Ctrl/Cmd+Z/Y undo/redo, and Delete. */
  readonly onGraphChange?: (next: {
    readonly nodes: readonly VeinNode<TData>[];
    readonly edges: readonly VeinEdge[];
  }) => void;
  readonly onEdgeClick?: (edge: VeinEdge, additive: boolean) => void;
  /** Default drag-on-empty-canvas action: `"marquee"` draws blue box selection (`Space`/middle-drag pans); `"pan"` pans (`Shift+Drag` draws blue box). */
  readonly selectionMode?: "marquee" | "pan";
  /** Default arrowhead glyph for directed edges (`"arrow"` = tangent-rotated V-chevron). */
  readonly defaultArrowhead?: VeinArrowheadKind;
  /** Optional KiCad-style wireless net tag portals (in addition to `node.inputs[].tag` / `node.outputs[].tag`). */
  readonly tagPortals?: readonly VeinTagPortal[];
  /** Always show dashed virtual sightlines between matching output -> input Tag Portals (otherwise shown on tag hover/selection). */
  readonly showVirtualTagLinks?: boolean;
  readonly activeTag?: string | null;
  readonly onTagSelect?: (tag: string | null) => void;
  readonly mode?: "2d" | "3d";
  readonly theme?: VeinFlowTheme;
  readonly background?: VeinBackgroundVariant;
  readonly connectionDrivers?: Readonly<Record<string, ConnectionDriver>>;
  readonly defaultConnectionDriver?: string;
  readonly ties?: readonly VeinWireTie[];
  readonly onTiesChange?: (ties: readonly VeinWireTie[]) => void;
  readonly transition?: VeinTransitionConfig;
  readonly portalZoomThreshold?: number;
  readonly onPortalChange?: (path: readonly VeinPortalBreadcrumbItem[]) => void;
  readonly renderer?: VeinFlowRendererMode;
  readonly defaultShape?: VeinSdfShape;
  readonly onRendererStats?: (stats: VeinFlowRendererStats) => void;
  readonly wasmSource?: VeinWasmSource;
  readonly maxDomLeases?: number;
  readonly nodeTypes?: VeinNodeTypes<TData>;
  readonly defaultViewport?: Partial<VeinViewport>;
  readonly className?: string;
  readonly style?: CSSProperties;
  readonly children?: ReactNode;
}

const DEFAULT_NODE_W = 180;
const DEFAULT_NODE_H = 68;
const EMPTY_TIES: readonly VeinWireTie[] = [];

interface DragState {
  readonly kind: "pan" | "node" | "connect" | "tie" | "marquee";
  readonly startClientX: number;
  readonly startClientY: number;
  readonly originX: number;
  readonly originY: number;
  readonly nodeId?: string;
  readonly sourceHandle?: string;
  readonly groupOrigins?: ReadonlyMap<string, VeinPoint>;
  readonly additiveMarquee?: boolean;
  readonly tieId?: string;
  moved?: boolean;
}

function getLabel(data: unknown, fallback: string): string {
  if (typeof data === "object" && data !== null && "label" in data) {
    const val = (data as { readonly label?: unknown }).label;
    if (typeof val === "string" && val.length > 0) {
      return val;
    }
  }
  return fallback;
}

function getNodeShapeId<TData>(node: VeinNode<TData>, defaultShape: VeinSdfShape): number {
  if (typeof node.data === "object" && node.data !== null && "shape" in node.data) {
    const raw = (node.data as { readonly shape?: unknown }).shape;
    if (raw !== undefined) {
      return resolveSdfShapeId(raw, defaultShape);
    }
  }
  if (node.type !== undefined) {
    const byType = resolveSdfShapeId(node.type, defaultShape);
    if (
      node.type.toLowerCase() === defaultShape ||
      byType !== resolveSdfShapeId(defaultShape, defaultShape)
    ) {
      return byType;
    }
  }
  return resolveSdfShapeId(defaultShape, defaultShape);
}

function detectWebGL2Support(): boolean {
  if (typeof document === "undefined") {
    return false;
  }
  try {
    const probe = document.createElement("canvas");
    const gl = probe.getContext("webgl2");
    if (gl === null) {
      return false;
    }
    const ext = gl.getExtension("WEBGL_lose_context");
    ext?.loseContext();
    return true;
  } catch {
    return false;
  }
}

function countVisibleNodes<TData>(nodes: readonly VeinNode<TData>[], vp: VeinViewport): number {
  const zoom = vp.zoom;
  const vx = vp.x;
  const vy = vp.y;
  const vw = vp.width;
  const vh = vp.height;
  let visible = 0;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n === undefined) continue;
    const sw = (n.width ?? DEFAULT_NODE_W) * zoom;
    const sh = (n.height ?? DEFAULT_NODE_H) * zoom;
    const sx = n.position.x * zoom + vx;
    const sy = n.position.y * zoom + vy;
    if (sx + sw >= 0 && sy + sh >= 0 && sx <= vw && sy <= vh) {
      visible += 1;
    }
  }
  return visible;
}

/**
 * Drop-in React Flow-compatible canvas with Manim/Studio/Paper themes, zoom-synchronized
 * dotted/grid/numberplane backgrounds, pluggable decoupled `ConnectionDriver`s, hardware-accelerated
 * WebGL2 10-SDF instanced rendering (`WebGL2NodeLayer`), clean SVG fallback, and bounded DOM leases (`<= 32`).
 */
export function VeinFlow<TData = Record<string, unknown>>({
  nodes,
  edges = [],
  onNodesChange,
  onEdgesChange,
  onConnect,
  onGraphChange,
  onEdgeClick,
  selectionMode = "pan",
  defaultArrowhead = "arrow",
  tagPortals,
  showVirtualTagLinks = false,
  activeTag: controlledActiveTag,
  onTagSelect,
  mode = "2d",
  theme = "studio",
  background,
  connectionDrivers,
  defaultConnectionDriver = "bezier",
  ties = EMPTY_TIES,
  onTiesChange,
  transition,
  portalZoomThreshold = DEFAULT_PORTAL_ZOOM_THRESHOLD,
  onPortalChange,
  renderer = "auto",
  defaultShape = "rounded",
  onRendererStats,
  wasmSource,
  maxDomLeases = MAX_DOM_LEASES_HARD_CAP,
  nodeTypes,
  defaultViewport,
  className,
  style,
  children,
}: VeinFlowProps<TData>): ReactNode {
  const outerCtx = useOptionalVeinContext();
  const localCtx = useVeinStateController({
    ...(outerCtx === null && wasmSource !== undefined ? { wasmSource } : {}),
    ...(outerCtx === null && defaultViewport !== undefined ? { initialViewport: defaultViewport } : {}),
  });
  const ctx = outerCtx ?? localCtx;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const webglRef = useRef<WebGL2NodeLayer | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const lastUploadMsRef = useRef<number>(0);
  const spaceHeldRef = useRef<boolean>(false);
  const clipboardRef = useRef<VeinGraphClipboard<TData> | null>(null);
  const historyRef = useRef<VeinGraphHistory<TData>>(createGraphHistory<TData>());

  const [webgl2Available, setWebgl2Available] = useState<boolean>(() => detectWebGL2Support());
  const [pendingWire, setPendingWire] = useState<PendingConnectionLine | null>(null);
  const [marqueeRect, setMarqueeRect] = useState<MarqueeRect | null>(null);
  const [hoveredTag, setHoveredTag] = useState<string | null>(null);
  const [localActiveTag, setLocalActiveTag] = useState<string | null>(null);
  const [selectedEdgeIds, setSelectedEdgeIds] = useState<ReadonlySet<string>>(() => new Set());
  const effectiveActiveTag = controlledActiveTag !== undefined ? controlledActiveTag : localActiveTag;
  const highlightedTag = hoveredTag ?? effectiveActiveTag;

  const pushUndoSnapshot = useCallback(
    (snapNodes: readonly VeinNode<TData>[], snapEdges: readonly VeinEdge[]) => {
      historyRef.current = pushGraphHistory(historyRef.current, {
        nodes: snapNodes,
        edges: snapEdges,
      });
    },
    [],
  );

  const emitSelectionSync = useCallback(
    (nextSelectedNodeIds: ReadonlySet<string>, nextSelectedEdgeIds?: ReadonlySet<string>) => {
      const nodeChanges: VeinNodeChange[] = [];
      for (const n of nodes) {
        const shouldSel = nextSelectedNodeIds.has(n.id);
        if (Boolean(n.selected) !== shouldSel) {
          nodeChanges.push({ type: "select", id: n.id, selected: shouldSel });
        }
      }
      if (nodeChanges.length > 0) onNodesChange?.(nodeChanges);

      if (nextSelectedEdgeIds !== undefined) {
        setSelectedEdgeIds(nextSelectedEdgeIds);
        const edgeChanges: VeinEdgeChange[] = [];
        for (const e of edges) {
          const shouldSel = nextSelectedEdgeIds.has(e.id);
          if (Boolean(e.selected) !== shouldSel) {
            edgeChanges.push({ type: "select", id: e.id, selected: shouldSel });
          }
        }
        if (edgeChanges.length > 0) onEdgesChange?.(edgeChanges);
      }
    },
    [nodes, edges, onNodesChange, onEdgesChange],
  );
  const [portalPath, setPortalPath] = useState<readonly string[]>([]);
  const savedViewportsRef = useRef<VeinViewport[]>([]);
  const [simTick, setSimTick] = useState<{ readonly timeMs: number; readonly dtMs: number }>({
    timeMs: 0,
    dtMs: 16.67,
  });

  const themeTokens = useMemo(() => resolveVeinTheme(theme), [theme]);
  const bgVariant = background ?? defaultBackgroundForTheme(theme);
  const driverRegistry = useMemo(
    () => createConnectionRegistry(connectionDrivers),
    [connectionDrivers],
  );

  const portalView = useMemo(
    () => resolvePortalPath(nodes, edges, portalPath),
    [nodes, edges, portalPath],
  );
  const activeNodes = portalView.nodes;
  const activeEdges = portalView.edges;

  useEffect(() => {
    onPortalChange?.(portalView.breadcrumbs);
  }, [portalView.breadcrumbs, onPortalChange]);

  const enterPortal = useCallback(
    (nodeId: string, subgraph: VeinSubgraphSpec) => {
      savedViewportsRef.current.push(ctx.viewport);
      setPortalPath((prev) => [...prev, nodeId]);
      ctx.clearSelection();
      const fit = computeSubgraphFitViewport(
        subgraph,
        Math.max(320, ctx.viewport.width),
        Math.max(240, ctx.viewport.height),
        ctx.viewport.dpr ?? 1,
      );
      ctx.setViewport(fit);
    },
    [ctx],
  );

  const exitPortalToDepth = useCallback(
    (depth: number) => {
      setPortalPath((prev) => prev.slice(0, depth));
      ctx.clearSelection();
      let restored: VeinViewport | undefined;
      while (savedViewportsRef.current.length > depth) {
        restored = savedViewportsRef.current.pop();
      }
      if (restored !== undefined) {
        ctx.setViewport(restored);
      }
    },
    [ctx],
  );

  const renderedNodes = useGraphTransition(activeNodes, transition);

  const activeRenderer = useMemo(
    () => resolveVeinFlowRenderer(renderer, renderedNodes.length, webgl2Available),
    [renderer, renderedNodes.length, webgl2Available],
  );

  // Track container dimensions + DPR cleanly.
  useEffect(() => {
    const el = containerRef.current;
    if (el === null) {
      return;
    }
    const syncSize = (): void => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return;
      }
      const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      ctx.setViewport((prev) =>
        prev.width === rect.width && prev.height === rect.height && prev.dpr === dpr
          ? prev
          : { ...prev, width: rect.width, height: rect.height, dpr },
      );
    };
    syncSize();
    if (typeof ResizeObserver === "undefined") {
      return;
    }
    const ro = new ResizeObserver(syncSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ctx.setViewport]);

  // Bounded DOM leases (strictly <= 32 interactive nodes).
  const leasedNodes = useMemo(
    () => computeDomLeases(renderedNodes, ctx.viewport, ctx.selectedIds, ctx.hoveredId, maxDomLeases),
    [renderedNodes, ctx.viewport, ctx.selectedIds, ctx.hoveredId, maxDomLeases],
  );

  // Project ties into screen coordinates once so both step() and buildPath() share identical screen-space ties.
  const screenTies = useMemo<readonly VeinWireTie[]>(() => {
    if (ties.length === 0) return EMPTY_TIES;
    return ties.map((t) => ({
      ...t,
      x: t.x * ctx.viewport.zoom + ctx.viewport.x,
      y: t.y * ctx.viewport.zoom + ctx.viewport.y,
      radius: t.radius * ctx.viewport.zoom,
    }));
  }, [ties, ctx.viewport.x, ctx.viewport.y, ctx.viewport.zoom]);

  const viewportRef = useRef<VeinViewport>(ctx.viewport);
  viewportRef.current = ctx.viewport;
  const screenTiesRef = useRef<readonly VeinWireTie[]>(screenTies);
  screenTiesRef.current = screenTies;

  // Step animated connection drivers (e.g. physics-rope) only when SVG mode has active steppable drivers.
  const hasSteppableDriver = useMemo(() => {
    if (activeRenderer !== "svg" || activeEdges.length === 0) return false;
    for (const edge of activeEdges) {
      const drv = resolveConnectionDriver(edge, driverRegistry, defaultConnectionDriver);
      if (drv.step !== undefined) return true;
    }
    return false;
  }, [activeRenderer, activeEdges, driverRegistry, defaultConnectionDriver]);

  useEffect(() => {
    if (!hasSteppableDriver || typeof requestAnimationFrame === "undefined") {
      return;
    }
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number): void => {
      const dtMs = Math.min(33, Math.max(4, now - last));
      last = now;
      const stepCtx: ConnectionDriverContext = {
        viewport: viewportRef.current,
        timeMs: now,
        dtMs,
        ties: screenTiesRef.current,
      };
      for (const drv of Object.values(driverRegistry)) {
        drv.step?.(stepCtx);
      }
      setSimTick({ timeMs: now, dtMs });
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [hasSteppableDriver, driverRegistry]);

  // Initialize & dispose WebGL2NodeLayer cleanly whenever activeRenderer enters/leaves "webgl2".
  useEffect(() => {
    if (activeRenderer !== "webgl2") {
      if (webglRef.current !== null) {
        webglRef.current.dispose();
        webglRef.current = null;
      }
      return;
    }
    const canvas = canvasRef.current;
    if (canvas === null) {
      return;
    }
    const layer = WebGL2NodeLayer.tryCreate(canvas);
    if (layer === null) {
      setWebgl2Available(false);
      return;
    }
    webglRef.current = layer;
    return () => {
      layer.dispose();
      if (webglRef.current === layer) {
        webglRef.current = null;
      }
    };
  }, [activeRenderer]);

  // Upload graph buffers ONLY when nodes/edges/selection/mode/shape/theme change (NOT on pan/zoom!).
  useEffect(() => {
    if (activeRenderer !== "webgl2") {
      return;
    }
    const layer = webglRef.current;
    if (layer === null || layer.disposed) {
      return;
    }
    lastUploadMsRef.current = layer.uploadGraph(
      renderedNodes,
      activeEdges,
      ctx.selectedIds,
      ctx.hoveredId,
      mode,
      defaultShape,
      themeTokens,
    );
  }, [activeRenderer, renderedNodes, activeEdges, ctx.selectedIds, ctx.hoveredId, mode, defaultShape, themeTokens]);

  // Render WebGL2 frame on viewport / graph / theme / background / pending wire updates.
  useEffect(() => {
    if (activeRenderer !== "webgl2") {
      if (onRendererStats !== undefined) {
        onRendererStats({
          activeRenderer: "svg",
          totalNodes: renderedNodes.length,
          visibleNodes: countVisibleNodes(renderedNodes, ctx.viewport),
          edgeCount: activeEdges.length,
          leasedDomNodes: leasedNodes.length,
          drawMs: 0,
          gpuUploadMs: 0,
        });
      }
      return;
    }

    const canvas = canvasRef.current;
    const layer = webglRef.current;
    if (canvas === null || layer === null || layer.disposed) {
      return;
    }
    const dpr = ctx.viewport.dpr ?? 1;
    const pixelW = Math.max(1, Math.round(ctx.viewport.width * dpr));
    const pixelH = Math.max(1, Math.round(ctx.viewport.height * dpr));
    if (canvas.width !== pixelW || canvas.height !== pixelH) {
      canvas.width = pixelW;
      canvas.height = pixelH;
    }

    const metrics = layer.render(ctx.viewport, mode, pendingWire, themeTokens, bgVariant);
    if (onRendererStats !== undefined) {
      onRendererStats({
        activeRenderer: "webgl2",
        totalNodes: renderedNodes.length,
        visibleNodes: countVisibleNodes(renderedNodes, ctx.viewport),
        edgeCount: metrics.edgeCount,
        leasedDomNodes: leasedNodes.length,
        drawMs: metrics.drawMs,
        gpuUploadMs: lastUploadMsRef.current,
      });
    }
  }, [
    activeRenderer,
    ctx.viewport,
    mode,
    pendingWire,
    renderedNodes,
    activeEdges,
    ctx.selectedIds,
    ctx.hoveredId,
    defaultShape,
    themeTokens,
    bgVariant,
    leasedNodes.length,
    onRendererStats,
  ]);

  const hitTestNode = useCallback(
    (localX: number, localY: number): VeinNode<TData> | null => {
      const worldX = (localX - ctx.viewport.x) / ctx.viewport.zoom;
      const worldY = (localY - ctx.viewport.y) / ctx.viewport.zoom;
      for (let i = activeNodes.length - 1; i >= 0; i--) {
        const n = activeNodes[i];
        if (n === undefined) {
          continue;
        }
        const w = n.width ?? DEFAULT_NODE_W;
        const h = n.height ?? DEFAULT_NODE_H;
        if (
          worldX >= n.position.x &&
          worldX <= n.position.x + w &&
          worldY >= n.position.y &&
          worldY <= n.position.y + h
        ) {
          return n;
        }
      }
      return null;
    },
    [activeNodes, ctx.viewport],
  );

  const hitTestNodePort = useCallback(
    (localX: number, localY: number, side: "in" | "out", radiusPx = 16): { readonly node: VeinNode<TData>; readonly portId: string } | null => {
      const worldX = (localX - ctx.viewport.x) / ctx.viewport.zoom;
      const worldY = (localY - ctx.viewport.y) / ctx.viewport.zoom;
      const radiusWorld = radiusPx / Math.max(0.25, ctx.viewport.zoom);
      let best: { readonly node: VeinNode<TData>; readonly portId: string; readonly d: number } | null = null;
      for (let i = activeNodes.length - 1; i >= 0; i -= 1) {
        const n = activeNodes[i];
        if (n === undefined) continue;
        const ports = getNodePorts(n);
        const list = side === "in" ? ports.inputs : ports.outputs;
        for (const a of list) {
          const d = Math.hypot(worldX - a.worldX, worldY - a.worldY);
          if (d <= radiusWorld && (best === null || d < best.d)) {
            best = { node: n, portId: a.port.id, d };
          }
        }
      }
      return best !== null ? { node: best.node, portId: best.portId } : null;
    },
    [activeNodes, ctx.viewport],
  );

  const beginNodeGroupDrag = useCallback(
    (hit: VeinNode<TData>, clientX: number, clientY: number, additive: boolean) => {
      const currentSelected = new Set<string>(ctx.selectedIds);
      for (const n of activeNodes) {
        if (n.selected) currentSelected.add(n.id);
      }
      let nextSelected: Set<string>;
      if (additive) {
        nextSelected = new Set(currentSelected);
        if (nextSelected.has(hit.id)) nextSelected.delete(hit.id);
        else nextSelected.add(hit.id);
      } else if (currentSelected.has(hit.id) && currentSelected.size > 1) {
        nextSelected = currentSelected;
      } else {
        nextSelected = new Set([hit.id]);
      }

      ctx.selectNodes(Array.from(nextSelected), false);
      emitSelectionSync(nextSelected, new Set());

      const groupOrigins = new Map<string, VeinPoint>();
      for (const n of activeNodes) {
        if (nextSelected.has(n.id)) {
          groupOrigins.set(n.id, { x: n.position.x, y: n.position.y });
        }
      }
      if (!groupOrigins.has(hit.id)) {
        groupOrigins.set(hit.id, { x: hit.position.x, y: hit.position.y });
      }
      if (onGraphChange !== undefined) {
        pushUndoSnapshot(activeNodes, activeEdges);
      }
      dragRef.current = {
        kind: "node",
        startClientX: clientX,
        startClientY: clientY,
        originX: hit.position.x,
        originY: hit.position.y,
        nodeId: hit.id,
        groupOrigins,
        moved: false,
      };
    },
    [ctx, activeNodes, activeEdges, emitSelectionSync, onGraphChange, pushUndoSnapshot],
  );

  const handleSurfacePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement | SVGSVGElement>) => {
      const el = containerRef.current;
      if (el === null) return;
      const rect = el.getBoundingClientRect();
      const lx = e.clientX - rect.left;
      const ly = e.clientY - rect.top;
      const hit = hitTestNode(lx, ly);

      if (hit !== null && e.button === 0 && !spaceHeldRef.current) {
        beginNodeGroupDrag(hit, e.clientX, e.clientY, e.shiftKey || e.ctrlKey || e.metaKey);
      } else {
        const wantMarquee =
          e.button === 0 &&
          !spaceHeldRef.current &&
          (selectionMode === "marquee" || e.shiftKey);
        if (wantMarquee) {
          const additive = e.shiftKey || e.ctrlKey || e.metaKey;
          if (!additive) {
            ctx.clearSelection();
            emitSelectionSync(new Set(), new Set());
          }
          setMarqueeRect({ x: lx, y: ly, width: 0, height: 0 });
          dragRef.current = {
            kind: "marquee",
            startClientX: e.clientX,
            startClientY: e.clientY,
            originX: lx,
            originY: ly,
            additiveMarquee: additive,
            moved: false,
          };
        } else {
          if (e.button === 0 && !e.shiftKey) {
            ctx.clearSelection();
            emitSelectionSync(new Set(), new Set());
            setLocalActiveTag(null);
            onTagSelect?.(null);
          }
          dragRef.current = {
            kind: "pan",
            startClientX: e.clientX,
            startClientY: e.clientY,
            originX: ctx.viewport.x,
            originY: ctx.viewport.y,
          };
        }
      }
      el.setPointerCapture?.(e.pointerId);
    },
    [hitTestNode, beginNodeGroupDrag, selectionMode, ctx, emitSelectionSync, onTagSelect],
  );

  const handleContainerPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const lx = e.clientX - rect.left;
      const ly = e.clientY - rect.top;
      const drag = dragRef.current;

      if (drag === null) {
        if (activeNodes.length < 2000) {
          const hit = hitTestNode(lx, ly);
          ctx.setHoveredId(hit?.id ?? null);
        } else if (DEFAULT_NODE_W * ctx.viewport.zoom >= 14) {
          // O(<= 32) hit-test against bounded DOM leases when rendering ultra-scale graphs (>= 2,000 nodes)
          let leasedHitId: string | null = null;
          for (let i = leasedNodes.length - 1; i >= 0; i--) {
            const lease = leasedNodes[i];
            if (
              lease !== undefined &&
              lx >= lease.screenX &&
              lx <= lease.screenX + lease.screenW &&
              ly >= lease.screenY &&
              ly <= lease.screenY + lease.screenH
            ) {
              leasedHitId = lease.node.id;
              break;
            }
          }
          ctx.setHoveredId(leasedHitId);
        }
        return;
      }

      if (drag.kind === "pan") {
        const dx = e.clientX - drag.startClientX;
        const dy = e.clientY - drag.startClientY;
        ctx.setViewport((prev) => ({
          ...prev,
          x: drag.originX + dx,
          y: drag.originY + dy,
        }));
      } else if (drag.kind === "marquee") {
        const mRect = normalizeMarqueeRect(drag.originX, drag.originY, lx, ly);
        if (mRect.width > 3 || mRect.height > 3) drag.moved = true;
        setMarqueeRect(mRect);
        const worldRect: MarqueeRect = {
          x: (mRect.x - ctx.viewport.x) / ctx.viewport.zoom,
          y: (mRect.y - ctx.viewport.y) / ctx.viewport.zoom,
          width: mRect.width / ctx.viewport.zoom,
          height: mRect.height / ctx.viewport.zoom,
        };
        const hitIds = selectNodesInMarquee(activeNodes, worldRect);
        const nextSet = new Set<string>(drag.additiveMarquee ? ctx.selectedIds : []);
        for (const id of hitIds) nextSet.add(id);
        const nextEdgeSet = new Set<string>();
        for (const edge of activeEdges) {
          if (nextSet.has(edge.source) && nextSet.has(edge.target)) {
            nextEdgeSet.add(edge.id);
          }
        }
        ctx.selectNodes(Array.from(nextSet), false);
        emitSelectionSync(nextSet, nextEdgeSet);
      } else if (drag.kind === "node" && drag.nodeId !== undefined) {
        const dx = (e.clientX - drag.startClientX) / ctx.viewport.zoom;
        const dy = (e.clientY - drag.startClientY) / ctx.viewport.zoom;
        if (Math.hypot(dx, dy) > 1.5) drag.moved = true;
        const origins = drag.groupOrigins;
        if (origins && origins.size > 1) {
          const changes: VeinNodeChange[] = [];
          for (const [id, orig] of origins) {
            changes.push({
              type: "position",
              id,
              position: { x: orig.x + dx, y: orig.y + dy },
              dragging: true,
            });
          }
          onNodesChange?.(changes);
        } else {
          onNodesChange?.([
            {
              type: "position",
              id: drag.nodeId,
              position: { x: drag.originX + dx, y: drag.originY + dy },
              dragging: true,
            },
          ]);
        }
      } else if (drag.kind === "tie" && drag.tieId !== undefined && onTiesChange !== undefined) {
        const dx = (e.clientX - drag.startClientX) / ctx.viewport.zoom;
        const dy = (e.clientY - drag.startClientY) / ctx.viewport.zoom;
        onTiesChange(
          ties.map((t) =>
            t.id === drag.tieId ? { ...t, x: drag.originX + dx, y: drag.originY + dy } : t,
          ),
        );
      } else if (drag.kind === "connect") {
        setPendingWire({
          fromX: drag.originX,
          fromY: drag.originY,
          toX: lx,
          toY: ly,
        });
      }
    },
    [hitTestNode, ctx, activeNodes, activeEdges, leasedNodes, emitSelectionSync, onNodesChange, ties, onTiesChange],
  );

  const finishDrag = useCallback(
    (clientX: number, clientY: number) => {
      const drag = dragRef.current;
      dragRef.current = null;
      if (drag === null) {
        return;
      }
      if (drag.kind === "marquee") {
        setMarqueeRect(null);
      } else if (drag.kind === "node" && drag.nodeId !== undefined) {
        if (!drag.moved) return;
        const dx = (clientX - drag.startClientX) / ctx.viewport.zoom;
        const dy = (clientY - drag.startClientY) / ctx.viewport.zoom;
        const origins = drag.groupOrigins;
        if (origins && origins.size > 1) {
          const changes: VeinNodeChange[] = [];
          for (const [id, orig] of origins) {
            changes.push({
              type: "position",
              id,
              position: { x: orig.x + dx, y: orig.y + dy },
              dragging: false,
            });
          }
          onNodesChange?.(changes);
        } else {
          onNodesChange?.([
            {
              type: "position",
              id: drag.nodeId,
              position: { x: drag.originX + dx, y: drag.originY + dy },
              dragging: false,
            },
          ]);
        }
      } else if (drag.kind === "connect" && drag.nodeId !== undefined) {
        const el = containerRef.current;
        if (el !== null) {
          const rect = el.getBoundingClientRect();
          const lx = clientX - rect.left;
          const ly = clientY - rect.top;
          const portHit = hitTestNodePort(lx, ly, "in", 20);
          const targetNode = portHit?.node ?? hitTestNode(lx, ly);
          if (targetNode !== null && targetNode.id !== drag.nodeId) {
            if (onGraphChange !== undefined) {
              pushUndoSnapshot(activeNodes, activeEdges);
            }
            const fallbackIn = getNodePorts(targetNode).inputs[0]?.port.id ?? "in";
            onConnect?.({
              source: drag.nodeId,
              target: targetNode.id,
              sourceHandle: drag.sourceHandle ?? "out",
              targetHandle: portHit?.portId ?? fallbackIn,
            });
          }
        }
        setPendingWire(null);
      }
    },
    [ctx.viewport.zoom, hitTestNode, hitTestNodePort, activeNodes, activeEdges, onConnect, onNodesChange, onGraphChange, pushUndoSnapshot],
  );

  const handleContainerPointerUp = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      finishDrag(e.clientX, e.clientY);
    },
    [finishDrag],
  );

  // Native non-passive wheel zoom so preventDefault() never triggers passive-listener warnings.
  useEffect(() => {
    const el = containerRef.current;
    if (el === null) {
      return;
    }
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const lx = e.clientX - rect.left;
      const ly = e.clientY - rect.top;
      const factor = Math.exp(-e.deltaY * 0.0015);
      ctx.setViewport((prev) => {
        const nextZoom = Math.max(1e-4, Math.min(1e4, prev.zoom * factor));
        const ratio = nextZoom / prev.zoom;
        return {
          ...prev,
          zoom: nextZoom,
          x: lx - (lx - prev.x) * ratio,
          y: ly - (ly - prev.y) * ratio,
        };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [ctx.setViewport]);

  // Safety net: clear active drags/pending wires if released or cancelled outside the container.
  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const onWindowPointerUp = (e: PointerEvent): void => {
      if (dragRef.current !== null) {
        finishDrag(e.clientX, e.clientY);
      }
    };
    const onWindowPointerCancel = (): void => {
      if (dragRef.current !== null) {
        dragRef.current = null;
        setPendingWire(null);
      }
    };
    window.addEventListener("pointerup", onWindowPointerUp);
    window.addEventListener("pointercancel", onWindowPointerCancel);
    return () => {
      window.removeEventListener("pointerup", onWindowPointerUp);
      window.removeEventListener("pointercancel", onWindowPointerCancel);
    };
  }, [finishDrag]);

  // Keyboard shortcuts: Space pan hold, Ctrl/Cmd+C/V/X/D clipboard (nodes + internal edges),
  // Ctrl/Cmd+Z/Y undo/redo, Ctrl/Cmd+A select all, Delete/Backspace, and portal Escape ascend.
  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const onKeyUp = (e: KeyboardEvent): void => {
      if (e.code === "Space") spaceHeldRef.current = false;
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (isEditableEventTarget(e.target)) return;
      if (e.code === "Space") {
        spaceHeldRef.current = true;
        return;
      }

      if (portalView.breadcrumbs.length > 0) {
        const action = resolvePortalKeyAction(e.key, {
          isEditableTarget: false,
          focusedPortalNodeId: null,
          portalDepth: portalView.breadcrumbs.length,
        });
        if (action?.kind === "ascend") {
          e.preventDefault();
          exitPortalToDepth(action.nextDepth);
          return;
        }
      }

      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      const gatherSelectedNodeIds = (): Set<string> => {
        const s = new Set<string>(ctx.selectedIds);
        for (const n of activeNodes) {
          if (n.selected) s.add(n.id);
        }
        return s;
      };

      const gatherSelectedEdgeIds = (): Set<string> => {
        const s = new Set<string>(selectedEdgeIds);
        for (const edge of activeEdges) {
          if (edge.selected) s.add(edge.id);
        }
        return s;
      };

      if (mod && key === "a") {
        e.preventDefault();
        const allNodes = new Set(activeNodes.map((n) => n.id));
        const allEdges = new Set(activeEdges.map((ed) => ed.id));
        ctx.selectNodes(Array.from(allNodes), false);
        emitSelectionSync(allNodes, allEdges);
        return;
      }

      if (mod && key === "c") {
        const sel = gatherSelectedNodeIds();
        const clip = copySubgraphSelection(activeNodes, activeEdges, sel);
        if (clip !== null) {
          clipboardRef.current = clip;
          e.preventDefault();
        }
        return;
      }

      if (mod && key === "v" && onGraphChange !== undefined && clipboardRef.current !== null) {
        e.preventDefault();
        pushUndoSnapshot(activeNodes, activeEdges);
        const res = pasteSubgraphSelection(clipboardRef.current, activeNodes, activeEdges, 36);
        clipboardRef.current = res.nextClipboard;
        const pastedEdgeSet = new Set(res.pastedEdgeIds);
        ctx.selectNodes(res.pastedNodeIds, false);
        setSelectedEdgeIds(pastedEdgeSet);
        onGraphChange({ nodes: res.nodes, edges: res.edges });
        return;
      }

      if (mod && key === "d" && onGraphChange !== undefined) {
        const sel = gatherSelectedNodeIds();
        const clip = copySubgraphSelection(activeNodes, activeEdges, sel);
        if (clip !== null) {
          e.preventDefault();
          pushUndoSnapshot(activeNodes, activeEdges);
          const res = pasteSubgraphSelection(clip, activeNodes, activeEdges, 36);
          clipboardRef.current = res.nextClipboard;
          ctx.selectNodes(res.pastedNodeIds, false);
          setSelectedEdgeIds(new Set(res.pastedEdgeIds));
          onGraphChange({ nodes: res.nodes, edges: res.edges });
        }
        return;
      }

      if (mod && key === "x" && onGraphChange !== undefined) {
        const sel = gatherSelectedNodeIds();
        const clip = copySubgraphSelection(activeNodes, activeEdges, sel);
        if (clip !== null) {
          e.preventDefault();
          clipboardRef.current = clip;
          pushUndoSnapshot(activeNodes, activeEdges);
          const nextNodes = activeNodes.filter((n) => !sel.has(n.id));
          const nextEdges = activeEdges.filter((ed) => !sel.has(ed.source) && !sel.has(ed.target));
          ctx.clearSelection();
          setSelectedEdgeIds(new Set());
          onGraphChange({ nodes: nextNodes, edges: nextEdges });
        }
        return;
      }

      if (mod && key === "z" && !e.shiftKey && onGraphChange !== undefined) {
        const res = undoGraphHistory(historyRef.current, { nodes: activeNodes, edges: activeEdges });
        if (res.snapshot !== null) {
          e.preventDefault();
          historyRef.current = res.history;
          ctx.clearSelection();
          setSelectedEdgeIds(new Set());
          onGraphChange(res.snapshot);
        }
        return;
      }

      if (mod && ((key === "z" && e.shiftKey) || key === "y") && onGraphChange !== undefined) {
        const res = redoGraphHistory(historyRef.current, { nodes: activeNodes, edges: activeEdges });
        if (res.snapshot !== null) {
          e.preventDefault();
          historyRef.current = res.history;
          ctx.clearSelection();
          setSelectedEdgeIds(new Set());
          onGraphChange(res.snapshot);
        }
        return;
      }

      if (e.key === "Delete" || e.key === "Backspace") {
        const selNodes = gatherSelectedNodeIds();
        const selEdges = gatherSelectedEdgeIds();
        if (selNodes.size === 0 && selEdges.size === 0) return;
        e.preventDefault();
        if (onGraphChange !== undefined) {
          pushUndoSnapshot(activeNodes, activeEdges);
          const nextNodes = activeNodes.filter((n) => !selNodes.has(n.id));
          const nextEdges = activeEdges.filter(
            (ed) => !selEdges.has(ed.id) && !selNodes.has(ed.source) && !selNodes.has(ed.target),
          );
          ctx.clearSelection();
          setSelectedEdgeIds(new Set());
          onGraphChange({ nodes: nextNodes, edges: nextEdges });
        } else {
          if (selNodes.size > 0) {
            onNodesChange?.(Array.from(selNodes).map((id) => ({ type: "remove", id })));
          }
          if (selEdges.size > 0) {
            onEdgesChange?.(Array.from(selEdges).map((id) => ({ type: "remove", id })));
          }
          ctx.clearSelection();
          setSelectedEdgeIds(new Set());
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [
    portalView.breadcrumbs.length,
    exitPortalToDepth,
    activeNodes,
    activeEdges,
    ctx,
    selectedEdgeIds,
    emitSelectionSync,
    onGraphChange,
    onNodesChange,
    onEdgesChange,
    pushUndoSnapshot,
  ]);

  // SVG vector fallback lookup (only built when SVG renderer is active).
  const svgNodeMap = useMemo(() => {
    if (activeRenderer !== "svg") return null;
    const m = new Map<string, TransitionedNode<TData>>();
    for (const n of renderedNodes) m.set(n.id, n);
    return m;
  }, [activeRenderer, renderedNodes]);

  const driverCtx: ConnectionDriverContext = {
    viewport: ctx.viewport,
    timeMs: simTick.timeMs,
    dtMs: simTick.dtMs,
    ties: screenTies,
  };

  const resolvedTagPortals = useMemo(
    () => collectTagPortals(renderedNodes, tagPortals),
    [renderedNodes, tagPortals],
  );
  const resolvedTagLinks = useMemo(
    () => resolveTagLinks(resolvedTagPortals),
    [resolvedTagPortals],
  );

  const defaultEdgeColor = formatPackedRgba(themeTokens.defaultEdgeRgba);
  const selectedEdgeColor = formatPackedRgba(themeTokens.selectedEdgeRgba);

  const content = (
    <div
      ref={containerRef}
      data-vein-renderer={activeRenderer}
      data-vein-theme={themeTokens.id}
      data-vein-background={bgVariant}
      className={className}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        overflow: "hidden",
        userSelect: "none",
        background: themeTokens.bg,
        color: themeTokens.text,
        ...style,
      }}
      onPointerMove={handleContainerPointerMove}
      onPointerUp={handleContainerPointerUp}
    >
      {activeRenderer === "webgl2" ? (
        <canvas
          ref={canvasRef}
          data-vein-webgl2="true"
          style={{ display: "block", width: "100%", height: "100%", cursor: "grab" }}
          onPointerDown={handleSurfacePointerDown}
        />
      ) : (
        <svg
          data-vein-svg="true"
          width="100%"
          height="100%"
          style={{ display: "block", width: "100%", height: "100%", cursor: "grab" }}
          onPointerDown={handleSurfacePointerDown}
        >
          <BackgroundLayer variant={bgVariant} viewport={ctx.viewport} theme={themeTokens} />

          {/* Decoupled ConnectionDriver edges + Curve-Chord Rotated Arrowheads + Cytoscape knockout label pills */}
          <g>
            {svgNodeMap !== null &&
              activeEdges.map((edge) => {
                const src = svgNodeMap.get(edge.source);
                const dst = svgNodeMap.get(edge.target);
                if (src === undefined || dst === undefined) return null;
                const srcAnchor = getPortAnchorWorld(src, edge.sourceHandle, "out");
                const dstAnchor = getPortAnchorWorld(dst, edge.targetHandle, "in");
                const srcPt = {
                  x: srcAnchor.x * ctx.viewport.zoom + ctx.viewport.x,
                  y: srcAnchor.y * ctx.viewport.zoom + ctx.viewport.y,
                };
                const dstPt = {
                  x: dstAnchor.x * ctx.viewport.zoom + ctx.viewport.x,
                  y: dstAnchor.y * ctx.viewport.zoom + ctx.viewport.y,
                };
                const isEdgeSelected = Boolean(edge.selected || selectedEdgeIds.has(edge.id));
                const driver = resolveConnectionDriver(
                  edge,
                  driverRegistry,
                  defaultConnectionDriver,
                );
                const built = driver.buildPath(edge, srcPt, dstPt, driverCtx);
                const strokeW =
                  built.strokeWidth ??
                  driver.strokeWidth?.(edge, driverCtx) ??
                  (isEdgeSelected ? 2.5 : 1.8);
                const edgeColor = isEdgeSelected ? selectedEdgeColor : defaultEdgeColor;
                const heads = computeEdgeArrowheads(
                  edge,
                  driver.id,
                  srcPt,
                  dstPt,
                  built.controlPoints,
                  strokeW,
                  defaultArrowhead,
                );
                return (
                  <g
                    key={edge.id}
                    data-vein-edge={edge.id}
                    data-vein-edge-driver={driver.id}
                    data-vein-edge-direction={edge.direction ?? "directed"}
                    style={{ cursor: "pointer" }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      const additive = e.shiftKey || e.ctrlKey || e.metaKey;
                      const nextEdges = new Set<string>(additive ? selectedEdgeIds : []);
                      if (additive && nextEdges.has(edge.id)) nextEdges.delete(edge.id);
                      else nextEdges.add(edge.id);
                      if (!additive) ctx.clearSelection();
                      emitSelectionSync(additive ? ctx.selectedIds : new Set(), nextEdges);
                      onEdgeClick?.(edge, additive);
                    }}
                  >
                    <path
                      d={built.d}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={Math.max(14, strokeW * 6)}
                    />
                    <path
                      d={built.d}
                      fill="none"
                      stroke={edgeColor}
                      strokeWidth={strokeW}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray={edge.animated ? "6 4" : undefined}
                      strokeOpacity={isEdgeSelected ? 1 : 0.9}
                    />
                    {heads.start !== null && (
                      <path
                        data-vein-arrowhead-start={heads.start.kind}
                        d={heads.start.d}
                        fill={heads.start.filled ? edgeColor : "none"}
                        stroke={edgeColor}
                        strokeWidth={heads.start.filled ? 1 : strokeW}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                    {heads.end !== null && (
                      <path
                        data-vein-arrowhead-end={heads.end.kind}
                        d={heads.end.d}
                        fill={heads.end.filled ? edgeColor : "none"}
                        stroke={edgeColor}
                        strokeWidth={heads.end.filled ? 1 : strokeW}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                    {edge.label !== undefined && edge.label.length > 0 && (
                      <g transform={`translate(${built.labelPos.x}, ${built.labelPos.y})`}>
                        <rect
                          x={-Math.max(22, edge.label.length * 4.2 + 10)}
                          y={-10}
                          width={Math.max(44, edge.label.length * 8.4 + 20)}
                          height={20}
                          rx={10}
                          fill={themeTokens.pillBg}
                          stroke={isEdgeSelected ? selectedEdgeColor : themeTokens.stroke}
                          strokeOpacity={isEdgeSelected ? 0.85 : 0.35}
                          strokeWidth={1}
                        />
                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill={themeTokens.text}
                          fontSize={11}
                          fontFamily={themeTokens.fontMath}
                        >
                          {edge.label}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}

            {/* KiCad-Style Wireless Tag Portal Virtual Sightlines & Chevron Flags */}
            {resolvedTagLinks.map((link) => {
              const active = showVirtualTagLinks || highlightedTag === link.tag;
              if (!active) return null;
              const x1 = link.from.worldX * ctx.viewport.zoom + ctx.viewport.x;
              const y1 = link.from.worldY * ctx.viewport.zoom + ctx.viewport.y;
              const x2 = link.to.worldX * ctx.viewport.zoom + ctx.viewport.x;
              const y2 = link.to.worldY * ctx.viewport.zoom + ctx.viewport.y;
              const dir1 = link.from.side === "left" ? -1 : 1;
              const dir2 = link.to.side === "left" ? -1 : 1;
              const span = Math.max(48, Math.abs(x2 - x1) * 0.42);
              const c1 = { x: x1 + dir1 * span, y: y1 };
              const c2 = { x: x2 + dir2 * span, y: y2 };
              const headEnd = computeBezierArrowhead({ x: x1, y: y1 }, c1, c2, { x: x2, y: y2 }, true, "arrow", 1.8);
              const headStart = link.bidirectional
                ? computeBezierArrowhead({ x: x1, y: y1 }, c1, c2, { x: x2, y: y2 }, false, "arrow", 1.8)
                : null;
              return (
                <g
                  key={link.id}
                  data-vein-tag-link={link.tag}
                  data-vein-tag-bidirectional={link.bidirectional ? "true" : "false"}
                  style={{ pointerEvents: "none" }}
                >
                  <path
                    d={`M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${c1.x.toFixed(1)} ${c1.y.toFixed(1)}, ${c2.x.toFixed(1)} ${c2.y.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`}
                    fill="none"
                    stroke={link.color}
                    strokeWidth={highlightedTag === link.tag ? 2.1 : 1.3}
                    strokeDasharray="6 5"
                    strokeOpacity={highlightedTag === link.tag ? 0.85 : 0.42}
                  />
                  {headStart !== null && (
                    <path
                      data-vein-tag-arrowhead="start"
                      d={headStart.d}
                      fill="none"
                      stroke={link.color}
                      strokeWidth={1.8}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeOpacity={highlightedTag === link.tag ? 0.92 : 0.5}
                    />
                  )}
                  {headEnd !== null && (
                    <path
                      data-vein-tag-arrowhead="end"
                      d={headEnd.d}
                      fill="none"
                      stroke={link.color}
                      strokeWidth={1.8}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeOpacity={highlightedTag === link.tag ? 0.92 : 0.5}
                    />
                  )}
                </g>
              );
            })}

            {resolvedTagPortals.map((portal) => {
              const sx = portal.worldX * ctx.viewport.zoom + ctx.viewport.x;
              const sy = portal.worldY * ctx.viewport.zoom + ctx.viewport.y;
              const isHot = highlightedTag === portal.tag;
              const isRight = portal.side === "right";
              const isBidir = portal.role === "bidirectional";
              const flagW = Math.max(52, portal.tag.length * 6.8 + (isBidir ? 24 : 18));
              const flagH = 18;
              const stub = 14;
              const tip = 7;
              const col = portal.color ?? themeTokens.accentGold;
              let flagPath: string;
              let textX: number;
              if (isBidir) {
                // Double-pointed KiCad bidirectional bus tag flag (`◂ TAG ▸`)!
                const xStart = isRight ? sx + stub : sx - stub - flagW;
                const xEnd = xStart + flagW;
                flagPath =
                  `M ${sx} ${sy} L ${isRight ? xStart : xEnd} ${sy} ` +
                  `M ${xStart} ${sy} L ${xStart + tip} ${sy - flagH * 0.5} ` +
                  `L ${xEnd - tip} ${sy - flagH * 0.5} L ${xEnd} ${sy} ` +
                  `L ${xEnd - tip} ${sy + flagH * 0.5} L ${xStart + tip} ${sy + flagH * 0.5} Z`;
                textX = (xStart + xEnd) * 0.5;
              } else if (isRight) {
                flagPath = `M ${sx} ${sy} L ${sx + stub} ${sy} M ${sx + stub} ${sy - flagH * 0.5} L ${sx + stub + flagW - tip} ${sy - flagH * 0.5} L ${sx + stub + flagW} ${sy} L ${sx + stub + flagW - tip} ${sy + flagH * 0.5} L ${sx + stub} ${sy + flagH * 0.5} Z`;
                textX = sx + stub + (flagW - 4) * 0.5;
              } else {
                flagPath = `M ${sx} ${sy} L ${sx - stub} ${sy} M ${sx - stub} ${sy} L ${sx - stub - tip} ${sy - flagH * 0.5} L ${sx - stub - flagW} ${sy - flagH * 0.5} L ${sx - stub - flagW} ${sy + flagH * 0.5} L ${sx - stub - tip} ${sy + flagH * 0.5} Z`;
                textX = sx - stub - (flagW + 4) * 0.5;
              }
              return (
                <g
                  key={portal.id}
                  data-vein-tag-flag={portal.tag}
                  data-vein-tag-role={portal.role}
                  style={{ cursor: "pointer" }}
                  onPointerEnter={() => setHoveredTag(portal.tag)}
                  onPointerLeave={() => setHoveredTag((cur) => (cur === portal.tag ? null : cur))}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    const nextTag = effectiveActiveTag === portal.tag ? null : portal.tag;
                    setLocalActiveTag(nextTag);
                    onTagSelect?.(nextTag);
                  }}
                >
                  <path
                    d={flagPath}
                    fill={isHot ? col : themeTokens.pillBg}
                    fillOpacity={isHot ? 0.24 : 0.92}
                    stroke={col}
                    strokeWidth={isHot ? 2 : 1.35}
                    strokeLinejoin="round"
                  />
                  <text
                    x={textX}
                    y={sy}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={isHot ? themeTokens.text : col}
                    fontSize={9.5}
                    fontWeight={600}
                    fontFamily={themeTokens.fontMono}
                  >
                    {portal.tag}
                  </text>
                </g>
              );
            })}

            {pendingWire !== null && (() => {
              const span = Math.max(40, Math.abs(pendingWire.toX - pendingWire.fromX) * 0.45);
              const p0 = { x: pendingWire.fromX, y: pendingWire.fromY };
              const c1 = { x: pendingWire.fromX + span, y: pendingWire.fromY };
              const c2 = { x: pendingWire.toX - span, y: pendingWire.toY };
              const p3 = { x: pendingWire.toX, y: pendingWire.toY };
              const head = computeBezierArrowhead(p0, c1, c2, p3, true, defaultArrowhead === "none" ? "arrow" : defaultArrowhead, 2);
              return (
                <g style={{ pointerEvents: "none" }}>
                  <path
                    d={`M ${p0.x} ${p0.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${p3.x} ${p3.y}`}
                    fill="none"
                    stroke={themeTokens.accentGold}
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    strokeLinecap="round"
                  />
                  {head !== null && (
                    <path
                      d={head.d}
                      fill={head.filled ? themeTokens.accentGold : "none"}
                      stroke={themeTokens.accentGold}
                      strokeWidth={2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                </g>
              );
            })()}
          </g>

          {/* Draggable / snippable VeinWireTie cinch collars */}
          {screenTies.length > 0 && (
            <g data-vein-ties="true">
              {screenTies.map((st, idx) => {
                const rawTie = ties[idx]!;
                return (
                  <g
                    key={st.id}
                    transform={`translate(${st.x}, ${st.y})`}
                    style={{ cursor: "grab" }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      dragRef.current = {
                        kind: "tie",
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        originX: rawTie.x,
                        originY: rawTie.y,
                        tieId: rawTie.id,
                      };
                      containerRef.current?.setPointerCapture?.(e.pointerId);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      onTiesChange?.(ties.filter((t) => t.id !== rawTie.id));
                    }}
                  >
                    <circle
                      r={Math.max(8, Math.min(18, st.radius))}
                      fill={themeTokens.pillBg}
                      stroke={themeTokens.accentGold}
                      strokeWidth={2}
                    />
                    <circle r={3} fill={themeTokens.accentGold} />
                  </g>
                );
              })}
            </g>
          )}

          {/* SVG 10-SDF node silhouettes + Live Inline Subgraph Portal Borders */}
          <g>
            {renderedNodes.map((node) => {
              const sw = (node.width ?? DEFAULT_NODE_W) * ctx.viewport.zoom;
              const sh = (node.height ?? DEFAULT_NODE_H) * ctx.viewport.zoom;
              const sx = node.position.x * ctx.viewport.zoom + ctx.viewport.x;
              const sy = node.position.y * ctx.viewport.zoom + ctx.viewport.y;
              if (
                sx + sw < -24 ||
                sy + sh < -24 ||
                sx > ctx.viewport.width + 24 ||
                sy > ctx.viewport.height + 24
              ) {
                return null;
              }
              const selected = Boolean(node.selected || ctx.selectedIds.has(node.id));
              const hovered = ctx.hoveredId === node.id;
              const shapeId = getNodeShapeId(node, defaultShape);
              const d = renderSvgShapePath(shapeId, sx, sy, sw, sh);
              const opacity = node.transitionOpacity ?? 1;
              const subgraph = extractNodeSubgraph(node.data);
              const isPortalExpanded =
                subgraph !== null && ctx.viewport.zoom >= portalZoomThreshold;
              const portalAlpha =
                subgraph !== null
                  ? computePortalOpacity(ctx.viewport.zoom, portalZoomThreshold)
                  : 0;
              const fill = formatPackedRgba(node.fillRgba ?? themeTokens.defaultFillRgba, opacity);
              const stroke =
                subgraph !== null && isPortalExpanded
                  ? themeTokens.accentGold
                  : formatPackedRgba(
                      node.borderRgba ??
                        (selected
                          ? themeTokens.selectedBorderRgba
                          : hovered
                            ? themeTokens.hoveredBorderRgba
                            : themeTokens.defaultBorderRgba),
                      opacity,
                    );
              const depth =
                mode === "3d"
                  ? (selected ? 9 : 5) * Math.min(1.4, Math.max(0.5, ctx.viewport.zoom))
                  : 0;

              let portalInner: ReactNode = null;
              if (subgraph !== null && sw >= 72 && sh >= 42) {
                const headerH = Math.min(30, Math.max(18, 22 * ctx.viewport.zoom));
                const padX = Math.min(18, Math.max(8, 12 * ctx.viewport.zoom));
                const padY = Math.min(14, Math.max(6, 10 * ctx.viewport.zoom));
                const innerX = sx + padX;
                const innerY = sy + headerH + padY * 0.5;
                const innerW = Math.max(24, sw - padX * 2);
                const innerH = Math.max(18, sh - headerH - padY * 1.5);
                const bounds = computeSubgraphBounds(subgraph.nodes);
                const fitScale = Math.min(innerW / bounds.width, innerH / bounds.height);
                const offX = innerX + (innerW - bounds.width * fitScale) * 0.5 - bounds.minX * fitScale;
                const offY = innerY + (innerH - bounds.height * fitScale) * 0.5 - bounds.minY * fitScale;
                const childMap = new Map<string, VeinNode>();
                for (const cn of subgraph.nodes) childMap.set(cn.id, cn);

                portalInner = (
                  <g
                    data-vein-portal-inline={node.id}
                    data-vein-portal-expanded={isPortalExpanded ? "true" : "false"}
                    opacity={portalAlpha}
                  >
                    <rect
                      x={sx + 4}
                      y={sy + headerH}
                      width={Math.max(12, sw - 8)}
                      height={Math.max(10, sh - headerH - 4)}
                      rx={8}
                      fill={themeTokens.isLight ? "rgba(24, 28, 36, 0.035)" : "rgba(6, 9, 14, 0.52)"}
                      stroke={isPortalExpanded ? themeTokens.accentGold : themeTokens.accentBlue}
                      strokeOpacity={isPortalExpanded ? 0.5 : 0.24}
                      strokeDasharray={isPortalExpanded ? undefined : "4 3"}
                      strokeWidth={1}
                    />
                    {subgraph.edges.map((ce) => {
                      const cs = childMap.get(ce.source);
                      const cd = childMap.get(ce.target);
                      if (cs === undefined || cd === undefined) return null;
                      const x1 = (cs.position.x + (cs.width ?? 160)) * fitScale + offX;
                      const y1 = (cs.position.y + (cs.height ?? 56) * 0.5) * fitScale + offY;
                      const x2 = cd.position.x * fitScale + offX;
                      const y2 = (cd.position.y + (cd.height ?? 56) * 0.5) * fitScale + offY;
                      const cxSpan = Math.max(10, Math.abs(x2 - x1) * 0.45);
                      return (
                        <path
                          key={ce.id}
                          d={`M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + cxSpan).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - cxSpan).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`}
                          fill="none"
                          stroke={ce.animated ? themeTokens.accentGold : themeTokens.accentBlue}
                          strokeWidth={Math.max(1, Math.min(2.2, 1.5 * ctx.viewport.zoom))}
                          strokeOpacity={0.85}
                        />
                      );
                    })}
                    {subgraph.nodes.map((cn) => {
                      const cw = (cn.width ?? 160) * fitScale;
                      const ch = (cn.height ?? 56) * fitScale;
                      const cx = cn.position.x * fitScale + offX;
                      const cy = cn.position.y * fitScale + offY;
                      const cFill = formatPackedRgba(cn.fillRgba ?? themeTokens.defaultFillRgba);
                      const cStroke = formatPackedRgba(cn.borderRgba ?? themeTokens.selectedBorderRgba);
                      const cLabel = getLabel(cn.data, cn.id);
                      const childSub = extractNodeSubgraph(cn.data);
                      return (
                        <g key={cn.id}>
                          <rect
                            x={cx}
                            y={cy}
                            width={cw}
                            height={ch}
                            rx={Math.max(3, Math.min(9, ch * 0.22))}
                            fill={cFill}
                            stroke={childSub !== null ? themeTokens.accentGold : cStroke}
                            strokeWidth={childSub !== null ? 1.5 : 1.15}
                          />
                          {cw >= 32 && ch >= 12 && (
                            <text
                              x={cx + cw * 0.5}
                              y={cy + ch * 0.5}
                              textAnchor="middle"
                              dominantBaseline="central"
                              fill={themeTokens.text}
                              fontSize={Math.max(7.5, Math.min(12.5, ch * 0.34))}
                              fontFamily={themeTokens.fontMath}
                            >
                              {cLabel}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </g>
                );
              }

              return (
                <g key={node.id} opacity={opacity}>
                  {depth > 0 && (
                    <path
                      d={renderSvgShapePath(shapeId, sx + depth * 0.55, sy + depth * 0.85, sw, sh)}
                      fill={themeTokens.isLight ? "rgba(24, 28, 36, 0.14)" : "rgba(4, 6, 10, 0.65)"}
                    />
                  )}
                  {isPortalExpanded && (
                    <path
                      d={renderSvgShapePath(shapeId, sx - 3, sy - 3, sw + 6, sh + 6)}
                      fill="none"
                      stroke={themeTokens.accentGold}
                      strokeOpacity={0.34}
                      strokeWidth={3.5}
                    />
                  )}
                  <path
                    d={d}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={isPortalExpanded ? 2.1 : selected ? 2.2 : hovered ? 1.8 : 1.3}
                  />
                  {portalInner}
                </g>
              );
            })}
          </g>
        </svg>
      )}

      {/* Bounded interactive DOM lease layer (strictly <= 32 mounted nodes) */}
      <div
        data-vein-lease-layer="true"
        style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
      >
        {leasedNodes.map((lease) => {
          const CustomNode =
            lease.node.type !== undefined && nodeTypes !== undefined
              ? nodeTypes[lease.node.type]
              : undefined;
          const subgraph = extractNodeSubgraph(lease.node.data);
          const isPortal = subgraph !== null;
          const portalTitle = subgraph?.title ?? getLabel(lease.node.data, lease.node.id);
          return (
            <div
              key={lease.node.id}
              data-vein-node={lease.node.id}
              data-vein-portal={isPortal ? "true" : undefined}
              tabIndex={isPortal ? 0 : undefined}
              role={isPortal ? "button" : undefined}
              aria-label={
                isPortal
                  ? `${portalTitle} subgraph portal. Press Enter to dive in.`
                  : undefined
              }
              style={{
                position: "absolute",
                left: `${lease.screenX}px`,
                top: `${lease.screenY}px`,
                width: `${lease.screenW}px`,
                height: `${lease.screenH}px`,
                pointerEvents: "auto",
                boxSizing: "border-box",
                display: "flex",
                alignItems: isPortal ? "flex-start" : "center",
                justifyContent: "space-between",
                padding: isPortal ? "5px 12px 0" : "0 12px",
                fontSize: `${Math.max(11, Math.min(16, 13 * ctx.viewport.zoom))}px`,
                fontFamily:
                  themeTokens.id === "manim" || themeTokens.id === "manim-paper"
                    ? themeTokens.fontMath
                    : themeTokens.fontMono,
                color: themeTokens.text,
                cursor: "move",
                outlineOffset: 2,
              }}
              onPointerEnter={() => ctx.setHoveredId(lease.node.id)}
              onPointerLeave={() => ctx.setHoveredId(null)}
              onKeyDown={(e) => {
                if (subgraph === null) return;
                const action = resolvePortalKeyAction(e.key, {
                  isEditableTarget: isEditableEventTarget(e.target),
                  focusedPortalNodeId: lease.node.id,
                  portalDepth: portalView.breadcrumbs.length,
                });
                if (action?.kind === "enter") {
                  e.preventDefault();
                  e.stopPropagation();
                  enterPortal(lease.node.id, subgraph);
                }
              }}
              onDoubleClick={(e) => {
                if (subgraph !== null) {
                  e.stopPropagation();
                  enterPortal(lease.node.id, subgraph);
                }
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                beginNodeGroupDrag(lease.node, e.clientX, e.clientY, e.shiftKey || e.ctrlKey || e.metaKey);
                containerRef.current?.setPointerCapture?.(e.pointerId);
              }}
            >
              {/* Explicit Input Port Sockets (left edge) */}
              {getNodePorts(lease.node).inputs.map((anchor) => {
                const topPx = anchor.localY * ctx.viewport.zoom;
                const pColor = anchor.port.color ?? themeTokens.stroke;
                return (
                  <div
                    key={`in-${anchor.port.id}`}
                    data-vein-port={`${lease.node.id}:in:${anchor.port.id}`}
                    title={anchor.port.label ? `Input: ${anchor.port.label}${anchor.port.tag ? ` [${anchor.port.tag}]` : ""}` : "Input port"}
                    style={{
                      position: "absolute",
                      left: -5,
                      top: `${topPx - 5}px`,
                      display: "flex",
                      alignItems: "center",
                      gap: 4,
                      pointerEvents: "auto",
                    }}
                  >
                    <span
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: "50%",
                        background: themeTokens.surface,
                        border: `2px solid ${pColor}`,
                        boxSizing: "border-box",
                        flexShrink: 0,
                      }}
                    />
                    {anchor.port.label && ctx.viewport.zoom >= 0.65 && (
                      <span
                        style={{
                          fontFamily: themeTokens.fontMono,
                          fontSize: `${Math.max(8.5, Math.min(10.5, 9.5 * ctx.viewport.zoom))}px`,
                          color: themeTokens.text,
                          opacity: 0.72,
                          pointerEvents: "none",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {anchor.port.label}
                      </span>
                    )}
                  </div>
                );
              })}

              <div
                style={{
                  flex: 1,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: isPortal ? "space-between" : "center",
                  gap: 6,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  textAlign: isPortal ? "left" : "center",
                  padding: "0 10px",
                }}
              >
                {CustomNode !== undefined ? (
                  <CustomNode
                    id={lease.node.id}
                    data={lease.node.data}
                    selected={lease.selected}
                    hovered={lease.hovered}
                    mode={mode}
                  />
                ) : (
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                    {subgraph?.title ?? getLabel(lease.node.data, lease.node.id)}
                  </span>
                )}
                {subgraph !== null && (
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      flexShrink: 0,
                    }}
                  >
                    {subgraph.liveValue !== undefined && (
                      <span
                        data-vein-portal-value={lease.node.id}
                        style={{
                          fontFamily: themeTokens.fontMono,
                          fontSize: `${Math.max(9, Math.min(11.5, 9.5 * ctx.viewport.zoom))}px`,
                          color: themeTokens.accentGold,
                          background: themeTokens.pillBg,
                          border: `1px solid ${themeTokens.accentGold}`,
                          borderRadius: 999,
                          padding: "1px 6px",
                        }}
                      >
                        {subgraph.liveValue}
                      </span>
                    )}
                    <button
                      type="button"
                      data-vein-portal-enter={lease.node.id}
                      aria-label={`Enter ${portalTitle} subgraph`}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        enterPortal(lease.node.id, subgraph);
                      }}
                      style={{
                        appearance: "none",
                        border: `1px solid ${themeTokens.accentBlue}`,
                        background: themeTokens.pillBg,
                        color: themeTokens.accentBlue,
                        fontFamily: themeTokens.fontMono,
                        fontSize: `${Math.max(9, Math.min(11, 9.5 * ctx.viewport.zoom))}px`,
                        borderRadius: 999,
                        padding: "1px 7px",
                        cursor: "pointer",
                      }}
                    >
                      Portal ↗
                    </button>
                  </span>
                )}
              </div>

              {/* Explicit Output Port Sockets (right edge — drag to connect!) */}
              {getNodePorts(lease.node).outputs.map((anchor) => {
                const topPx = anchor.localY * ctx.viewport.zoom;
                const pColor = anchor.port.color ?? themeTokens.stroke;
                return (
                  <div
                    key={`out-${anchor.port.id}`}
                    data-vein-port={`${lease.node.id}:out:${anchor.port.id}`}
                    title={anchor.port.label ? `Output: ${anchor.port.label}${anchor.port.tag ? ` [${anchor.port.tag}]` : ""} (drag to wire)` : "Drag to connect"}
                    style={{
                      position: "absolute",
                      right: -5,
                      top: `${topPx - 5}px`,
                      display: "flex",
                      alignItems: "center",
                      gap: 4,
                      pointerEvents: "auto",
                    }}
                  >
                    {anchor.port.label && ctx.viewport.zoom >= 0.65 && (
                      <span
                        style={{
                          fontFamily: themeTokens.fontMono,
                          fontSize: `${Math.max(8.5, Math.min(10.5, 9.5 * ctx.viewport.zoom))}px`,
                          color: themeTokens.text,
                          opacity: 0.72,
                          pointerEvents: "none",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {anchor.port.label}
                      </span>
                    )}
                    <span
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: "50%",
                        background: pColor,
                        border: `2px solid ${themeTokens.bg}`,
                        boxSizing: "border-box",
                        flexShrink: 0,
                        cursor: "crosshair",
                      }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        const sx = lease.screenX + lease.screenW;
                        const sy = lease.screenY + topPx;
                        dragRef.current = {
                          kind: "connect",
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          originX: sx,
                          originY: sy,
                          nodeId: lease.node.id,
                          sourceHandle: anchor.port.id,
                        };
                        setPendingWire({ fromX: sx, fromY: sy, toX: sx, toY: sy });
                        containerRef.current?.setPointerCapture?.(e.pointerId);
                      }}
                    />
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      {/* Crisp Translucent Blue Marquee Multi-Selection Rectangle */}
      {marqueeRect !== null && (marqueeRect.width > 2 || marqueeRect.height > 2) && (
        <div
          data-vein-marquee="true"
          style={{
            position: "absolute",
            left: `${marqueeRect.x}px`,
            top: `${marqueeRect.y}px`,
            width: `${marqueeRect.width}px`,
            height: `${marqueeRect.height}px`,
            background: "rgba(59, 130, 246, 0.14)",
            border: "1.5px solid #3B82F6",
            borderRadius: 3,
            pointerEvents: "none",
            zIndex: 30,
          }}
        />
      )}

      {/* Whisper-quiet Portal Breadcrumb Exit Pill (`Root › Subgraph › ...`) */}
      {portalView.breadcrumbs.length > 0 && (
        <nav
          data-vein-portal-breadcrumb="true"
          aria-label="Subgraph Portal Breadcrumb"
          style={{
            position: "absolute",
            top: 16,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 25,
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "5px 12px",
            borderRadius: 999,
            background: themeTokens.pillBg,
            border: `1px solid ${themeTokens.accentGold}`,
            color: themeTokens.text,
            fontFamily: themeTokens.fontMono,
            fontSize: 11.5,
            backdropFilter: "blur(12px)",
            boxShadow: "0 10px 28px rgba(0, 0, 0, 0.35)",
          }}
        >
          <button
            type="button"
            data-vein-portal-root="true"
            aria-label="Return to root graph"
            onClick={() => exitPortalToDepth(0)}
            style={{
              appearance: "none",
              border: 0,
              background: "transparent",
              color: themeTokens.accentBlue,
              font: "inherit",
              cursor: "pointer",
              padding: "1px 4px",
            }}
          >
            Root
          </button>
          {portalView.breadcrumbs.map((crumb, idx) => {
            const isLast = idx === portalView.breadcrumbs.length - 1;
            return (
              <span key={crumb.nodeId} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <span aria-hidden="true" style={{ opacity: 0.45 }}>›</span>
                <button
                  type="button"
                  aria-current={isLast ? "page" : undefined}
                  aria-label={isLast ? `Current subgraph: ${crumb.title}` : `Return to ${crumb.title}`}
                  onClick={() => exitPortalToDepth(idx + 1)}
                  style={{
                    appearance: "none",
                    border: 0,
                    background: "transparent",
                    color: isLast ? themeTokens.accentGold : themeTokens.accentBlue,
                    font: "inherit",
                    fontWeight: isLast ? 600 : 400,
                    cursor: isLast ? "default" : "pointer",
                    padding: "1px 4px",
                  }}
                >
                  {crumb.title}
                </button>
              </span>
            );
          })}
          {portalView.activeSubgraph?.liveValue !== undefined && (
            <span style={{ color: themeTokens.accentGreen, marginLeft: 4 }}>
              · {portalView.activeSubgraph.liveValue}
            </span>
          )}
        </nav>
      )}

      {children}
    </div>
  );

  return outerCtx === null ? <VeinContextBridge value={ctx}>{content}</VeinContextBridge> : content;
}
