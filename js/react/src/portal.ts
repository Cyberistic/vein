// Declarative Infinite Subgraph Portal Zoom primitives for @vein/react.
// Pure, zero-dependency, SSR-safe helpers supporting arbitrary nesting depth.

import type { VeinEdge, VeinNode, VeinViewport } from "../../core/dist/index.js";
import { manimSmooth } from "./transitions/easing.ts";

export const DEFAULT_PORTAL_ZOOM_THRESHOLD = 1.35;

export interface VeinSubgraphSpec<TChildData = Record<string, unknown>> {
  readonly title?: string;
  readonly nodes: readonly VeinNode<TChildData>[];
  readonly edges: readonly VeinEdge[];
  readonly liveValue?: string;
}

export interface VeinPortalBreadcrumbItem {
  readonly nodeId: string;
  readonly title: string;
}

export interface SubgraphBounds {
  readonly minX: number;
  readonly minY: number;
  readonly width: number;
  readonly height: number;
}

export interface ResolvedPortalGraph<TData = Record<string, unknown>> {
  readonly nodes: readonly VeinNode<TData>[];
  readonly edges: readonly VeinEdge[];
  readonly breadcrumbs: readonly VeinPortalBreadcrumbItem[];
  readonly activeSubgraph: VeinSubgraphSpec | null;
}

export type PortalKeyAction =
  | { readonly kind: "enter"; readonly nodeId: string }
  | { readonly kind: "ascend"; readonly nextDepth: number };

export interface PortalKeyContext {
  readonly isEditableTarget: boolean;
  readonly focusedPortalNodeId: string | null;
  readonly portalDepth: number;
}

/**
 * Resolve keyboard accessibility actions for declarative portal zoom:
 * - `Enter` on a focused portal node enters its subgraph.
 * - `Escape` or `Backspace` (outside editable inputs) ascends one portal level.
 */
export function resolvePortalKeyAction(
  key: string,
  ctx: PortalKeyContext,
): PortalKeyAction | null {
  if (ctx.isEditableTarget) {
    return null;
  }
  if (key === "Enter" && ctx.focusedPortalNodeId !== null) {
    return { kind: "enter", nodeId: ctx.focusedPortalNodeId };
  }
  if ((key === "Escape" || key === "Backspace") && ctx.portalDepth > 0) {
    return { kind: "ascend", nextDepth: Math.max(0, ctx.portalDepth - 1) };
  }
  return null;
}

/** Return true when a DOM event target is an editable text input/control. */
export function isEditableEventTarget(target: EventTarget | null): boolean {
  if (target === null || typeof target !== "object") {
    return false;
  }
  const el = target as {
    readonly tagName?: unknown;
    readonly isContentEditable?: unknown;
  };
  if (el.isContentEditable === true) {
    return true;
  }
  if (typeof el.tagName === "string") {
    const tag = el.tagName.toUpperCase();
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
  }
  return false;
}

const DEFAULT_CHILD_W = 160;
const DEFAULT_CHILD_H = 56;

/** Safely extract `data.subgraph` if the node carries a declarative nested graph. */
export function extractNodeSubgraph(data: unknown): VeinSubgraphSpec | null {
  if (typeof data !== "object" || data === null || !("subgraph" in data)) {
    return null;
  }
  const raw = (data as { readonly subgraph?: unknown }).subgraph;
  if (typeof raw !== "object" || raw === null) {
    return null;
  }
  const candidate = raw as {
    readonly title?: unknown;
    readonly nodes?: unknown;
    readonly edges?: unknown;
    readonly liveValue?: unknown;
  };
  if (!Array.isArray(candidate.nodes) || !Array.isArray(candidate.edges)) {
    return null;
  }
  return {
    ...(typeof candidate.title === "string" ? { title: candidate.title } : {}),
    nodes: candidate.nodes as readonly VeinNode[],
    edges: candidate.edges as readonly VeinEdge[],
    ...(typeof candidate.liveValue === "string" ? { liveValue: candidate.liveValue } : {}),
  };
}

/**
 * Smooth Manim opacity ramp for live inline subgraph rendering inside a portal node border.
 * Returns a delicate preview floor (~0.32) at overview zoom and ramps smoothly to 1.0 past threshold.
 */
export function computePortalOpacity(
  zoom: number,
  threshold = DEFAULT_PORTAL_ZOOM_THRESHOLD,
): number {
  const safeThresh = Math.max(0.25, threshold);
  const start = safeThresh * 0.55;
  const full = safeThresh * 1.25;
  if (zoom <= start) {
    return 0.32;
  }
  if (zoom >= full) {
    return 1;
  }
  const t = (zoom - start) / (full - start);
  return 0.32 + 0.68 * manimSmooth(t);
}

/** Compute tight bounding box of a subgraph's child nodes for clean auto-fit inside a portal border. */
export function computeSubgraphBounds(
  nodes: readonly VeinNode<unknown>[],
): SubgraphBounds {
  if (nodes.length === 0) {
    return { minX: 0, minY: 0, width: DEFAULT_CHILD_W, height: DEFAULT_CHILD_H };
  }
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const n of nodes) {
    const w = n.width ?? DEFAULT_CHILD_W;
    const h = n.height ?? DEFAULT_CHILD_H;
    if (n.position.x < minX) minX = n.position.x;
    if (n.position.y < minY) minY = n.position.y;
    if (n.position.x + w > maxX) maxX = n.position.x + w;
    if (n.position.y + h > maxY) maxY = n.position.y + h;
  }
  return {
    minX,
    minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

/**
 * Resolve an arbitrary-depth stack of entered portal node IDs (`Root > Subgraph > ...`).
 * Gracefully truncates if a node ID disappears after an upstream graph update.
 */
export function resolvePortalPath<TData = Record<string, unknown>>(
  rootNodes: readonly VeinNode<TData>[],
  rootEdges: readonly VeinEdge[],
  portalPath: readonly string[],
): ResolvedPortalGraph<TData> {
  let curNodes: readonly VeinNode<TData>[] = rootNodes;
  let curEdges: readonly VeinEdge[] = rootEdges;
  let activeSubgraph: VeinSubgraphSpec | null = null;
  const breadcrumbs: VeinPortalBreadcrumbItem[] = [];

  for (const nodeId of portalPath) {
    const found = curNodes.find((n) => n.id === nodeId);
    if (found === undefined) {
      break;
    }
    const sub = extractNodeSubgraph(found.data);
    if (sub === null) {
      break;
    }
    const fallbackTitle =
      typeof found.data === "object" &&
      found.data !== null &&
      "label" in found.data &&
      typeof (found.data as { readonly label?: unknown }).label === "string"
        ? (found.data as { readonly label: string }).label
        : found.id;
    breadcrumbs.push({
      nodeId: found.id,
      title: sub.title ?? fallbackTitle,
    });
    activeSubgraph = sub;
    curNodes = sub.nodes as readonly VeinNode<TData>[];
    curEdges = sub.edges;
  }

  return {
    nodes: curNodes,
    edges: curEdges,
    breadcrumbs,
    activeSubgraph,
  };
}

/** Compute a clean fit viewport for an entered subgraph inside a container of `(width, height)`. */
export function computeSubgraphFitViewport(
  subgraph: VeinSubgraphSpec,
  viewportWidth: number,
  viewportHeight: number,
  dpr = 1,
): VeinViewport {
  const b = computeSubgraphBounds(subgraph.nodes);
  const padX = Math.min(140, viewportWidth * 0.14);
  const padY = Math.min(130, viewportHeight * 0.18);
  const availW = Math.max(120, viewportWidth - padX * 2);
  const availH = Math.max(100, viewportHeight - padY * 2);
  const zoom = Math.max(0.45, Math.min(1.45, Math.min(availW / b.width, availH / b.height)));
  const x = (viewportWidth - b.width * zoom) * 0.5 - b.minX * zoom;
  const y = (viewportHeight - b.height * zoom) * 0.5 - b.minY * zoom;
  return { x, y, zoom, width: viewportWidth, height: viewportHeight, dpr };
}
