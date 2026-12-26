// Clean-room curve-chord rotated arrowhead geometry (mirroring `packages/routing/arrow.blood`),
// explicit node input/output port geometry, marquee selection, subgraph clipboard copy/paste,
// undo/redo history, and KiCad-style wireless Tag Portal resolution.
// Zero runtime dependencies; zero `any`.

import type {
  VeinArrowheadKind,
  VeinEdge,
  VeinEdgeDirection,
  VeinNode,
  VeinPoint,
  VeinPortSpec,
  VeinTagPortal,
} from "../../core/dist/index.js";

export interface ArrowheadRenderPath {
  readonly kind: VeinArrowheadKind;
  readonly d: string;
  readonly filled: boolean;
  readonly tip: VeinPoint;
  readonly base: VeinPoint;
  readonly angleRad: number;
}

export interface MarqueeRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface NodePortAnchor {
  readonly port: VeinPortSpec;
  readonly worldX: number;
  readonly worldY: number;
  readonly localX: number;
  readonly localY: number;
}

export interface ResolvedTagPortal extends VeinTagPortal {
  readonly worldX: number;
  readonly worldY: number;
  readonly side: "left" | "right";
}

export interface ResolvedTagLink {
  readonly id: string;
  readonly tag: string;
  readonly from: ResolvedTagPortal;
  readonly to: ResolvedTagPortal;
  readonly color: string;
  readonly bidirectional: boolean;
}

export interface VeinGraphClipboard<TData = Record<string, unknown>> {
  readonly nodes: readonly VeinNode<TData>[];
  readonly edges: readonly VeinEdge[];
  readonly pasteCount: number;
}

export interface VeinGraphSnapshot<TData = Record<string, unknown>> {
  readonly nodes: readonly VeinNode<TData>[];
  readonly edges: readonly VeinEdge[];
}

export interface VeinGraphHistory<TData = Record<string, unknown>> {
  readonly past: readonly VeinGraphSnapshot<TData>[];
  readonly future: readonly VeinGraphSnapshot<TData>[];
}

const DEFAULT_NODE_W = 180;
const DEFAULT_NODE_H = 68;
const MAX_HISTORY_DEPTH = 64;

const TAG_PALETTE = [
  "#58C4DD",
  "#F0AC5F",
  "#83C167",
  "#FC6255",
  "#C084FC",
  "#F8C854",
  "#38BDF8",
  "#FB7185",
];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function rotateAbout(px: number, py: number, cx: number, cy: number, angleRad: number): VeinPoint {
  const dx = px - cx;
  const dy = py - cy;
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return {
    x: cx + dx * c - dy * s,
    y: cy + dx * s + dy * c,
  };
}

function fmt(n: number): string {
  return n.toFixed(2);
}

/** Deterministic color for a KiCad-style net tag name. */
export function colorForTag(tag: string, override?: string): string {
  if (override && override.length > 0) return override;
  const up = tag.trim().toUpperCase();
  if (up === "VCC" || up === "5V" || up === "VBUS" || up === "VBUS_5V") return "#FC6255";
  if (up === "3V3" || up === "VDD" || up === "PWR") return "#F0AC5F";
  if (up === "GND" || up === "VSS") return "#94A3B8";
  if (up.includes("CLK")) return "#58C4DD";
  if (up.includes("RST") || up.includes("RESET")) return "#C084FC";
  let h = 2166136261 >>> 0;
  for (let i = 0; i < up.length; i += 1) {
    h ^= up.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return TAG_PALETTE[h % TAG_PALETTE.length]!;
}

/** Resolve an edge's effective start & end arrowheads (defaulting to directed V-arrow at target). */
export function resolveEdgeArrowheads(
  edge: VeinEdge,
  defaultGlyph: VeinArrowheadKind = "arrow",
): { readonly start: VeinArrowheadKind; readonly end: VeinArrowheadKind } {
  const active: VeinArrowheadKind = defaultGlyph === "none" ? "arrow" : defaultGlyph;
  let dirStart: VeinArrowheadKind = "none";
  let dirEnd: VeinArrowheadKind = active;

  switch (edge.direction) {
    case "undirected":
      dirStart = "none";
      dirEnd = "none";
      break;
    case "bidirectional":
      dirStart = active;
      dirEnd = active;
      break;
    case "reverse":
      dirStart = active;
      dirEnd = "none";
      break;
    case "directed":
    default:
      dirStart = "none";
      dirEnd = active;
      break;
  }

  return {
    start: edge.arrowheadStart ?? dirStart,
    end: edge.arrowheadEnd ?? dirEnd,
  };
}

/** Return a new edge with updated direction & matching arrowheads. */
export function setEdgeDirection(
  edge: VeinEdge,
  direction: VeinEdgeDirection,
  glyph: VeinArrowheadKind = "arrow",
): VeinEdge {
  const active: VeinArrowheadKind = glyph === "none" ? "arrow" : glyph;
  const arrowheadStart: VeinArrowheadKind =
    direction === "bidirectional" || direction === "reverse" ? active : "none";
  const arrowheadEnd: VeinArrowheadKind =
    direction === "directed" || direction === "bidirectional" ? active : "none";
  return {
    ...edge,
    direction,
    arrowheadStart,
    arrowheadEnd,
  };
}

/** Build SVG path geometry for an arrowhead from terminal `tip` and curve-chord `base`. */
export function buildArrowheadSvgFromBase(
  tip: VeinPoint,
  base: VeinPoint,
  kind: VeinArrowheadKind,
): ArrowheadRenderPath | null {
  if (kind === "none") return null;
  if (
    !Number.isFinite(tip.x) ||
    !Number.isFinite(tip.y) ||
    !Number.isFinite(base.x) ||
    !Number.isFinite(base.y)
  ) {
    return null;
  }
  const dx = base.x - tip.x;
  const dy = base.y - tip.y;
  const len = Math.hypot(dx, dy);
  if (len <= 1e-4) return null;
  const angleRad = Math.atan2(tip.y - base.y, tip.x - base.x);

  switch (kind) {
    case "arrow": {
      const left = rotateAbout(base.x, base.y, tip.x, tip.y, Math.PI / 6);
      const right = rotateAbout(base.x, base.y, tip.x, tip.y, -Math.PI / 6);
      return {
        kind,
        d: `M ${fmt(left.x)} ${fmt(left.y)} L ${fmt(tip.x)} ${fmt(tip.y)} L ${fmt(right.x)} ${fmt(right.y)}`,
        filled: false,
        tip,
        base,
        angleRad,
      };
    }
    case "triangle": {
      const left = rotateAbout(base.x, base.y, tip.x, tip.y, Math.PI / 6);
      const right = rotateAbout(base.x, base.y, tip.x, tip.y, -Math.PI / 6);
      return {
        kind,
        d: `M ${fmt(left.x)} ${fmt(left.y)} L ${fmt(tip.x)} ${fmt(tip.y)} L ${fmt(right.x)} ${fmt(right.y)} Z`,
        filled: true,
        tip,
        base,
        angleRad,
      };
    }
    case "diamond": {
      const mid = { x: tip.x + dx * 0.72, y: tip.y + dy * 0.72 };
      const left = rotateAbout(mid.x, mid.y, tip.x, tip.y, Math.PI / 4);
      const right = rotateAbout(mid.x, mid.y, tip.x, tip.y, -Math.PI / 4);
      const cx = (left.x + right.x) * 0.5;
      const cy = (left.y + right.y) * 0.5;
      const back = { x: cx + (cx - tip.x), y: cy + (cy - tip.y) };
      return {
        kind,
        d: `M ${fmt(back.x)} ${fmt(back.y)} L ${fmt(right.x)} ${fmt(right.y)} L ${fmt(tip.x)} ${fmt(tip.y)} L ${fmt(left.x)} ${fmt(left.y)} Z`,
        filled: true,
        tip,
        base,
        angleRad,
      };
    }
    case "bar": {
      const hx = -dy * 0.5;
      const hy = dx * 0.5;
      return {
        kind,
        d: `M ${fmt(tip.x + hx)} ${fmt(tip.y + hy)} L ${fmt(tip.x - hx)} ${fmt(tip.y - hy)}`,
        filled: false,
        tip,
        base,
        angleRad,
      };
    }
    case "dot": {
      const cx = tip.x + dx * 0.45;
      const cy = tip.y + dy * 0.45;
      const r = Math.hypot(cx - tip.x, cy - tip.y);
      return {
        kind,
        d: `M ${fmt(cx - r)} ${fmt(cy)} a ${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(r * 2)} 0 a ${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(-r * 2)} 0`,
        filled: true,
        tip,
        base,
        angleRad,
      };
    }
    default:
      return null;
  }
}

/** Compute curve-chord rotated arrowhead on any polyline at end (`atEnd=true`) or start. */
export function computePolylineArrowhead(
  pts: readonly VeinPoint[],
  atEnd: boolean,
  kind: VeinArrowheadKind,
  strokeWidth = 2,
): ArrowheadRenderPath | null {
  if (kind === "none" || pts.length < 2) return null;
  const sw = Number.isFinite(strokeWidth) && strokeWidth > 0.25 ? strokeWidth : 1.75;
  let totalLen = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    if (!Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(b.x) || !Number.isFinite(b.y)) {
      return null;
    }
    totalLen += Math.hypot(b.x - a.x, b.y - a.y);
  }
  if (totalLen <= 1e-4) return null;

  const tip = atEnd ? pts[pts.length - 1]! : pts[0]!;
  const maxHead = Math.min(sw * 5.2, totalLen * 0.42);
  const minHead = Math.min(sw * 2.6, totalLen * 0.42);
  const targetLen = clamp(totalLen / 5, minHead, maxHead);

  let acc = 0;
  let base: VeinPoint = tip;
  for (let step = 0; step < pts.length - 1; step += 1) {
    const i0 = atEnd ? pts.length - 1 - step : step;
    const i1 = atEnd ? i0 - 1 : i0 + 1;
    const a = pts[i0]!;
    const b = pts[i1]!;
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    if (seg <= 1e-5) continue;
    if (acc + seg >= targetLen) {
      const u = (targetLen - acc) / seg;
      base = { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
      break;
    }
    acc += seg;
    base = b;
  }
  return buildArrowheadSvgFromBase(tip, base, kind);
}

/** Sample a cubic Bezier curve into `steps + 1` points and compute its exact curve-chord arrowhead. */
export function computeBezierArrowhead(
  p0: VeinPoint,
  c1: VeinPoint,
  c2: VeinPoint,
  p3: VeinPoint,
  atEnd: boolean,
  kind: VeinArrowheadKind,
  strokeWidth = 2,
): ArrowheadRenderPath | null {
  if (kind === "none") return null;
  const pts: VeinPoint[] = [];
  const steps = 16;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const it = 1 - t;
    const x =
      it * it * it * p0.x + 3 * it * it * t * c1.x + 3 * it * t * t * c2.x + t * t * t * p3.x;
    const y =
      it * it * it * p0.y + 3 * it * it * t * c1.y + 3 * it * t * t * c2.y + t * t * t * p3.y;
    pts.push({ x, y });
  }
  return computePolylineArrowhead(pts, atEnd, kind, strokeWidth);
}

/** Compute both start & end arrowheads for any rendered `ConnectionDriver` path. */
export function computeEdgeArrowheads(
  edge: VeinEdge,
  driverId: string,
  src: VeinPoint,
  dst: VeinPoint,
  controlPoints: readonly VeinPoint[] | undefined,
  strokeWidth: number,
  defaultGlyph: VeinArrowheadKind = "arrow",
): { readonly start: ArrowheadRenderPath | null; readonly end: ArrowheadRenderPath | null } {
  const { start: startKind, end: endKind } = resolveEdgeArrowheads(edge, defaultGlyph);
  if (startKind === "none" && endKind === "none") {
    return { start: null, end: null };
  }

  if (driverId === "bezier" && controlPoints && controlPoints.length === 2) {
    return {
      start: computeBezierArrowhead(src, controlPoints[0]!, controlPoints[1]!, dst, false, startKind, strokeWidth),
      end: computeBezierArrowhead(src, controlPoints[0]!, controlPoints[1]!, dst, true, endKind, strokeWidth),
    };
  }

  // Orthogonal / rope / organic / art-draw polylines
  let poly: readonly VeinPoint[];
  if (controlPoints && controlPoints.length >= 2) {
    const first = controlPoints[0]!;
    const last = controlPoints[controlPoints.length - 1]!;
    const startsAtSrc = Math.hypot(first.x - src.x, first.y - src.y) < 1;
    const endsAtDst = Math.hypot(last.x - dst.x, last.y - dst.y) < 1;
    poly = startsAtSrc && endsAtDst ? controlPoints : [src, ...controlPoints, dst];
  } else {
    poly = [src, dst];
  }
  return {
    start: computePolylineArrowhead(poly, false, startKind, strokeWidth),
    end: computePolylineArrowhead(poly, true, endKind, strokeWidth),
  };
}

// ============================================================================
// Explicit Node Input & Output Port Anchors
// ============================================================================

export function getNodePorts<TData>(node: VeinNode<TData>): {
  readonly inputs: readonly NodePortAnchor[];
  readonly outputs: readonly NodePortAnchor[];
} {
  const w = node.width ?? DEFAULT_NODE_W;
  const h = node.height ?? DEFAULT_NODE_H;
  const inSpecs: readonly VeinPortSpec[] =
    node.inputs && node.inputs.length > 0
      ? node.inputs
      : [{ id: "in", direction: "in" }];
  const outSpecs: readonly VeinPortSpec[] =
    node.outputs && node.outputs.length > 0
      ? node.outputs
      : [{ id: "out", direction: "out" }];

  const mapSide = (specs: readonly VeinPortSpec[], localX: number): readonly NodePortAnchor[] => {
    const count = specs.length;
    return specs.map((port, idx) => {
      const frac = count === 1 ? 0.5 : (idx + 1) / (count + 1);
      const localY = h * frac;
      return {
        port,
        localX,
        localY,
        worldX: node.position.x + localX,
        worldY: node.position.y + localY,
      };
    });
  };

  return {
    inputs: mapSide(inSpecs, 0),
    outputs: mapSide(outSpecs, w),
  };
}

export function getPortAnchorWorld<TData>(
  node: VeinNode<TData>,
  portId: string | null | undefined,
  side: "in" | "out",
): VeinPoint {
  const ports = getNodePorts(node);
  const list = side === "in" ? ports.inputs : ports.outputs;
  if (portId) {
    const exact = list.find((a) => a.port.id === portId);
    if (exact) return { x: exact.worldX, y: exact.worldY };
  }
  const fallback = list[0];
  if (fallback) return { x: fallback.worldX, y: fallback.worldY };
  const w = node.width ?? DEFAULT_NODE_W;
  const h = node.height ?? DEFAULT_NODE_H;
  return { x: node.position.x + (side === "out" ? w : 0), y: node.position.y + h * 0.5 };
}

// ============================================================================
// Blue Marquee Box Selection Helpers
// ============================================================================

export function normalizeMarqueeRect(x0: number, y0: number, x1: number, y1: number): MarqueeRect {
  return {
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    width: Math.abs(x1 - x0),
    height: Math.abs(y1 - y0),
  };
}

export function selectNodesInMarquee<TData>(
  nodes: readonly VeinNode<TData>[],
  worldRect: MarqueeRect,
): readonly string[] {
  const rx1 = worldRect.x + worldRect.width;
  const ry1 = worldRect.y + worldRect.height;
  const hits: string[] = [];
  for (const n of nodes) {
    const w = n.width ?? DEFAULT_NODE_W;
    const h = n.height ?? DEFAULT_NODE_H;
    const nx0 = n.position.x;
    const ny0 = n.position.y;
    const nx1 = nx0 + w;
    const ny1 = ny0 + h;
    if (nx1 >= worldRect.x && nx0 <= rx1 && ny1 >= worldRect.y && ny0 <= ry1) {
      hits.push(n.id);
    }
  }
  return hits;
}

// ============================================================================
// Subgraph Clipboard Copy / Paste (Nodes + All Internal Connections!)
// ============================================================================

export function copySubgraphSelection<TData>(
  nodes: readonly VeinNode<TData>[],
  edges: readonly VeinEdge[],
  selectedNodeIds: ReadonlySet<string>,
): VeinGraphClipboard<TData> | null {
  if (selectedNodeIds.size === 0) return null;
  const copiedNodes = nodes.filter((n) => selectedNodeIds.has(n.id));
  if (copiedNodes.length === 0) return null;
  const copiedEdges = edges.filter(
    (e) => selectedNodeIds.has(e.source) && selectedNodeIds.has(e.target),
  );
  return {
    nodes: copiedNodes.map((n) => ({
      ...n,
      position: { ...n.position },
      ...(n.inputs ? { inputs: n.inputs.map((p) => ({ ...p })) } : {}),
      ...(n.outputs ? { outputs: n.outputs.map((p) => ({ ...p })) } : {}),
    })),
    edges: copiedEdges.map((e) => ({ ...e })),
    pasteCount: 0,
  };
}

export function pasteSubgraphSelection<TData>(
  clipboard: VeinGraphClipboard<TData>,
  existingNodes: readonly VeinNode<TData>[],
  existingEdges: readonly VeinEdge[],
  stepOffset = 36,
): {
  readonly nodes: readonly VeinNode<TData>[];
  readonly edges: readonly VeinEdge[];
  readonly pastedNodeIds: readonly string[];
  readonly pastedEdgeIds: readonly string[];
  readonly nextClipboard: VeinGraphClipboard<TData>;
} {
  const nextCount = clipboard.pasteCount + 1;
  const offset = stepOffset * nextCount;
  const usedNodeIds = new Set(existingNodes.map((n) => n.id));
  const usedEdgeIds = new Set(existingEdges.map((e) => e.id));
  const idMap = new Map<string, string>();
  const pastedNodes: VeinNode<TData>[] = [];
  const pastedNodeIds: string[] = [];

  for (const srcNode of clipboard.nodes) {
    let idx = 1;
    let nextId = `${srcNode.id}_copy_${idx}`;
    while (usedNodeIds.has(nextId)) {
      idx += 1;
      nextId = `${srcNode.id}_copy_${idx}`;
    }
    usedNodeIds.add(nextId);
    idMap.set(srcNode.id, nextId);
    pastedNodeIds.push(nextId);
    pastedNodes.push({
      ...srcNode,
      id: nextId,
      selected: true,
      position: {
        x: srcNode.position.x + offset,
        y: srcNode.position.y + offset,
      },
      ...(srcNode.inputs ? { inputs: srcNode.inputs.map((p) => ({ ...p })) } : {}),
      ...(srcNode.outputs ? { outputs: srcNode.outputs.map((p) => ({ ...p })) } : {}),
    });
  }

  const pastedEdges: VeinEdge[] = [];
  const pastedEdgeIds: string[] = [];
  for (const srcEdge of clipboard.edges) {
    const mappedSrc = idMap.get(srcEdge.source);
    const mappedDst = idMap.get(srcEdge.target);
    if (!mappedSrc || !mappedDst) continue;
    let idx = 1;
    let nextEdgeId = `${srcEdge.id}_copy_${idx}`;
    while (usedEdgeIds.has(nextEdgeId)) {
      idx += 1;
      nextEdgeId = `${srcEdge.id}_copy_${idx}`;
    }
    usedEdgeIds.add(nextEdgeId);
    pastedEdgeIds.push(nextEdgeId);
    pastedEdges.push({
      ...srcEdge,
      id: nextEdgeId,
      source: mappedSrc,
      target: mappedDst,
      selected: true,
    });
  }

  return {
    nodes: [
      ...existingNodes.map((n) => (n.selected ? { ...n, selected: false } : n)),
      ...pastedNodes,
    ],
    edges: [
      ...existingEdges.map((e) => (e.selected ? { ...e, selected: false } : e)),
      ...pastedEdges,
    ],
    pastedNodeIds,
    pastedEdgeIds,
    nextClipboard: { ...clipboard, pasteCount: nextCount },
  };
}

// ============================================================================
// Pure Immutable Undo / Redo History Stack
// ============================================================================

export function createGraphHistory<TData = Record<string, unknown>>(): VeinGraphHistory<TData> {
  return { past: [], future: [] };
}

export function pushGraphHistory<TData>(
  history: VeinGraphHistory<TData>,
  snapshot: VeinGraphSnapshot<TData>,
): VeinGraphHistory<TData> {
  const nextPast =
    history.past.length >= MAX_HISTORY_DEPTH
      ? [...history.past.slice(history.past.length - MAX_HISTORY_DEPTH + 1), snapshot]
      : [...history.past, snapshot];
  return { past: nextPast, future: [] };
}

export function undoGraphHistory<TData>(
  history: VeinGraphHistory<TData>,
  current: VeinGraphSnapshot<TData>,
): { readonly history: VeinGraphHistory<TData>; readonly snapshot: VeinGraphSnapshot<TData> | null } {
  if (history.past.length === 0) return { history, snapshot: null };
  const prev = history.past[history.past.length - 1]!;
  return {
    snapshot: prev,
    history: {
      past: history.past.slice(0, -1),
      future: [current, ...history.future].slice(0, MAX_HISTORY_DEPTH),
    },
  };
}

export function redoGraphHistory<TData>(
  history: VeinGraphHistory<TData>,
  current: VeinGraphSnapshot<TData>,
): { readonly history: VeinGraphHistory<TData>; readonly snapshot: VeinGraphSnapshot<TData> | null } {
  if (history.future.length === 0) return { history, snapshot: null };
  const next = history.future[0]!;
  return {
    snapshot: next,
    history: {
      past: [...history.past, current].slice(-MAX_HISTORY_DEPTH),
      future: history.future.slice(1),
    },
  };
}

// ============================================================================
// KiCad-Style Wireless Tag Portals (Output Tag -> Matching Input Tags)
// ============================================================================

export function collectTagPortals<TData>(
  nodes: readonly VeinNode<TData>[],
  extraPortals?: readonly VeinTagPortal[],
): readonly ResolvedTagPortal[] {
  const nodeById = new Map<string, VeinNode<TData>>();
  for (const n of nodes) nodeById.set(n.id, n);

  const out: ResolvedTagPortal[] = [];
  const seenKey = new Set<string>();

  for (const n of nodes) {
    const ports = getNodePorts(n);
    for (const a of ports.inputs) {
      const tag = a.port.tag?.trim();
      if (!tag) continue;
      const role = a.port.tagRole ?? (a.port.direction === "inout" ? "bidirectional" : "input");
      const key = `${n.id}:in:${a.port.id}:${tag}`;
      if (seenKey.has(key)) continue;
      seenKey.add(key);
      out.push({
        id: `tag_${key}`,
        nodeId: n.id,
        portId: a.port.id,
        role,
        tag,
        color: colorForTag(tag, a.port.color),
        worldX: a.worldX,
        worldY: a.worldY,
        side: "left",
      });
    }
    for (const a of ports.outputs) {
      const tag = a.port.tag?.trim();
      if (!tag) continue;
      const role = a.port.tagRole ?? (a.port.direction === "inout" ? "bidirectional" : "output");
      const key = `${n.id}:out:${a.port.id}:${tag}`;
      if (seenKey.has(key)) continue;
      seenKey.add(key);
      out.push({
        id: `tag_${key}`,
        nodeId: n.id,
        portId: a.port.id,
        role,
        tag,
        color: colorForTag(tag, a.port.color),
        worldX: a.worldX,
        worldY: a.worldY,
        side: "right",
      });
    }
  }

  if (extraPortals) {
    for (const p of extraPortals) {
      const tag = p.tag.trim();
      if (!tag) continue;
      const node = nodeById.get(p.nodeId);
      if (!node) continue;
      const side: "in" | "out" = p.role === "input" ? "in" : "out";
      const anchor = getPortAnchorWorld(node, p.portId, side);
      const key = `${p.nodeId}:${side}:${p.portId ?? ""}:${tag}`;
      if (seenKey.has(key)) continue;
      seenKey.add(key);
      out.push({
        ...p,
        tag,
        color: colorForTag(tag, p.color),
        worldX: anchor.x,
        worldY: anchor.y,
        side: side === "in" ? "left" : "right",
      });
    }
  }

  return out;
}

export function resolveTagLinks(portals: readonly ResolvedTagPortal[]): readonly ResolvedTagLink[] {
  const links: ResolvedTagLink[] = [];
  for (let i = 0; i < portals.length; i += 1) {
    const src = portals[i]!;
    if (src.role !== "output" && src.role !== "bidirectional") continue;
    for (let j = 0; j < portals.length; j += 1) {
      if (i === j) continue;
      const dst = portals[j]!;
      if (dst.tag !== src.tag) continue;
      if (dst.role !== "input" && dst.role !== "bidirectional") continue;
      if (src.nodeId === dst.nodeId && src.portId === dst.portId) continue;
      const bothBidir = src.role === "bidirectional" && dst.role === "bidirectional";
      if (bothBidir && i > j) continue;
      links.push({
        id: `tlink_${src.id}_${dst.id}`,
        tag: src.tag,
        from: src,
        to: dst,
        color: src.color ?? colorForTag(src.tag),
        bidirectional: bothBidir,
      });
    }
  }
  return links;
}
