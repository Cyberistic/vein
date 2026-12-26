// Shared DrawListView canvas renderer, SVG 10-SDF path generator, and bounded DOM lease scheduler.

import {
  NODE_FLAG_HOVERED,
  NODE_FLAG_PROXY,
  NODE_FLAG_SELECTED,
  readNodeInstance,
  type DrawListView,
  type VeinEdge,
  type VeinNode,
  type VeinViewport,
} from "../../core/dist/index.js";

export const MAX_DOM_LEASES_HARD_CAP = 32 as const;
const DEFAULT_NODE_W = 180;
const DEFAULT_NODE_H = 68;

function rgbaHex(packed: number, alphaScale = 1): string {
  const r = (packed >>> 24) & 0xff;
  const g = (packed >>> 16) & 0xff;
  const b = (packed >>> 8) & 0xff;
  const a = (((packed & 0xff) / 255) * alphaScale).toFixed(3);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

export function formatPackedRgba(packed: number, alphaScale = 1): string {
  return rgbaHex(packed, alphaScale);
}

/** Generate an SVG path `d` string matching any of the 10 universal Vein SDF shapes (0..9). */
export function renderSvgShapePath(shapeId: number, x: number, y: number, w: number, h: number): string {
  const ww = Math.max(1, w);
  const hh = Math.max(1, h);
  const cx = x + ww * 0.5;
  const cy = y + hh * 0.5;
  const roundedPath = (rRaw: number): string => {
    const r = Math.max(0, Math.min(rRaw, Math.min(ww, hh) * 0.5));
    return (
      `M ${x + r} ${y} H ${x + ww - r} Q ${x + ww} ${y} ${x + ww} ${y + r} ` +
      `V ${y + hh - r} Q ${x + ww} ${y + hh} ${x + ww - r} ${y + hh} ` +
      `H ${x + r} Q ${x} ${y + hh} ${x} ${y + hh - r} ` +
      `V ${y + r} Q ${x} ${y} ${x + r} ${y} Z`
    );
  };

  switch (shapeId) {
    case 0: // rect
      return roundedPath(Math.min(1.5, Math.min(ww, hh) * 0.1));
    case 1: // rounded
      return roundedPath(Math.min(10, Math.min(ww, hh) * 0.32));
    case 2: { // circle / ellipse
      const rx = ww * 0.5;
      const ry = hh * 0.5;
      return `M ${cx - rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx + rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx - rx} ${cy} Z`;
    }
    case 3: // diamond
      return `M ${cx} ${y} L ${x + ww} ${cy} L ${cx} ${y + hh} L ${x} ${cy} Z`;
    case 4: { // hexagon
      const bv = Math.min(ww * 0.17, hh * 0.42);
      return (
        `M ${x + bv} ${y} L ${x + ww - bv} ${y} L ${x + ww} ${cy} ` +
        `L ${x + ww - bv} ${y + hh} L ${x + bv} ${y + hh} L ${x} ${cy} Z`
      );
    }
    case 5: // pill
      return roundedPath(Math.min(ww, hh) * 0.5);
    case 6: { // gate (D-shape)
      const r = Math.min(hh * 0.5, ww * 0.46);
      const bodyEnd = x + ww - r;
      return `M ${x} ${y} L ${bodyEnd} ${y} A ${r} ${hh * 0.5} 0 0 1 ${bodyEnd} ${y + hh} L ${x} ${y + hh} Z`;
    }
    case 7: { // ic (package with left pin-1 notch)
      const nr = Math.min(hh * 0.16, 7);
      const r = Math.min(3.5, Math.min(ww, hh) * 0.15);
      return (
        `M ${x + r} ${y} H ${x + ww - r} Q ${x + ww} ${y} ${x + ww} ${y + r} ` +
        `V ${y + hh - r} Q ${x + ww} ${y + hh} ${x + ww - r} ${y + hh} ` +
        `H ${x + r} Q ${x} ${y + hh} ${x} ${y + hh - r} ` +
        `V ${cy + nr} A ${nr} ${nr} 0 0 0 ${x} ${cy - nr} ` +
        `V ${y + r} Q ${x} ${y} ${x + r} ${y} Z`
      );
    }
    case 8: // cylinder
      return roundedPath(Math.min(hh * 0.34, ww * 0.3));
    case 9: // subflow
    default:
      return roundedPath(Math.min(12, Math.min(ww, hh) * 0.24));
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, Math.min(w, h) * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export interface PendingConnectionLine {
  readonly fromX: number;
  readonly fromY: number;
  readonly toX: number;
  readonly toY: number;
}

/** Render Blood WASM LOD DrawListView + user graph DrawListView + Bezier edges onto Canvas2D. */
export function renderVeinCanvas<TData>(
  ctx: CanvasRenderingContext2D,
  viewport: VeinViewport,
  mode: "2d" | "3d",
  userDrawList: DrawListView,
  nodes: readonly VeinNode<TData>[],
  edges: readonly VeinEdge[],
  wasmLodDrawList: DrawListView | null,
  pendingWire: PendingConnectionLine | null,
): void {
  const dpr = viewport.dpr ?? 1;
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Obsidian studio backdrop + subtle dot grid.
  ctx.fillStyle = "#0a0a0a";
  ctx.fillRect(0, 0, viewport.width, viewport.height);

  const gridStep = Math.max(16, Math.min(64, 28 * viewport.zoom));
  const offX = ((viewport.x % gridStep) + gridStep) % gridStep;
  const offY = ((viewport.y % gridStep) + gridStep) % gridStep;
  ctx.fillStyle = "rgba(220, 31, 58, 0.16)";
  for (let gx = offX; gx < viewport.width; gx += gridStep) {
    for (let gy = offY; gy < viewport.height; gy += gridStep) {
      ctx.fillRect(gx, gy, 1.5, 1.5);
    }
  }

  // Optional live Blood WASM LOD background display list (zero-copy WASM linear memory view).
  if (wasmLodDrawList !== null && wasmLodDrawList.nodeCount > 0) {
    const cx = viewport.width * 0.5;
    const cy = viewport.height * 0.5;
    for (let i = 0; i < wasmLodDrawList.nodeCount; i++) {
      const inst = readNodeInstance(wasmLodDrawList, i);
      const sx = cx + inst.x;
      const sy = cy + inst.y;
      if (sx + inst.w < 0 || sy + inst.h < 0 || sx > viewport.width || sy > viewport.height) {
        continue;
      }
      const isProxy = (inst.flags & NODE_FLAG_PROXY) !== 0;
      ctx.fillStyle = rgbaHex(inst.fillRgba, inst.lodAlpha * (isProxy ? 0.25 : 0.45));
      ctx.strokeStyle = rgbaHex(inst.borderRgba, inst.lodAlpha * 0.35);
      ctx.lineWidth = 1;
      drawRoundedRect(ctx, sx, sy, Math.max(2, inst.w), Math.max(2, inst.h), inst.cornerRadius);
      ctx.fill();
      ctx.stroke();
    }
  }

  // Build quick node lookup for cubic Bezier wires.
  const nodeMap = new Map<string, VeinNode<TData>>();
  for (const n of nodes) {
    nodeMap.set(n.id, n);
  }

  for (const edge of edges) {
    const src = nodeMap.get(edge.source);
    const dst = nodeMap.get(edge.target);
    if (src === undefined || dst === undefined) {
      continue;
    }
    const sw = src.width ?? DEFAULT_NODE_W;
    const sh = src.height ?? DEFAULT_NODE_H;
    const dh = dst.height ?? DEFAULT_NODE_H;

    const x0 = (src.position.x + sw) * viewport.zoom + viewport.x;
    const y0 = (src.position.y + sh * 0.5) * viewport.zoom + viewport.y;
    const x3 = dst.position.x * viewport.zoom + viewport.x;
    const y3 = (dst.position.y + dh * 0.5) * viewport.zoom + viewport.y;
    const dx = Math.max(40 * viewport.zoom, Math.abs(x3 - x0) * 0.45);

    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.bezierCurveTo(x0 + dx, y0, x3 - dx, y3, x3, y3);
    ctx.strokeStyle = edge.selected ? "#f75c40" : "#dc1f3a";
    ctx.lineWidth = edge.selected ? 2.5 : 1.75;
    if (edge.animated) {
      ctx.setLineDash([6, 4]);
    } else {
      ctx.setLineDash([]);
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);

  if (pendingWire !== null) {
    const dx = Math.max(40, Math.abs(pendingWire.toX - pendingWire.fromX) * 0.45);
    ctx.beginPath();
    ctx.moveTo(pendingWire.fromX, pendingWire.fromY);
    ctx.bezierCurveTo(
      pendingWire.fromX + dx,
      pendingWire.fromY,
      pendingWire.toX - dx,
      pendingWire.toY,
      pendingWire.toX,
      pendingWire.toY,
    );
    ctx.strokeStyle = "#f75c40";
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Render packed user nodes straight from DrawListView (2D flat or 3D extruded slab).
  for (let i = 0; i < userDrawList.nodeCount; i++) {
    const inst = readNodeInstance(userDrawList, i);
    if (
      inst.x + inst.w < -24 ||
      inst.y + inst.h < -24 ||
      inst.x > viewport.width + 24 ||
      inst.y > viewport.height + 24
    ) {
      continue;
    }

    const selected = (inst.flags & NODE_FLAG_SELECTED) !== 0;
    const hovered = (inst.flags & NODE_FLAG_HOVERED) !== 0;

    if (mode === "3d" && inst.zElevation > 0) {
      const depth = inst.zElevation * Math.min(1.5, Math.max(0.5, viewport.zoom));
      ctx.fillStyle = "rgba(30, 3, 8, 0.85)";
      drawRoundedRect(ctx, inst.x + depth * 0.65, inst.y + depth, inst.w, inst.h, inst.cornerRadius);
      ctx.fill();
    }

    ctx.fillStyle = rgbaHex(inst.fillRgba, inst.lodAlpha);
    ctx.strokeStyle = rgbaHex(inst.borderRgba, inst.lodAlpha);
    ctx.lineWidth = selected ? 2.2 : hovered ? 1.8 : 1.2;
    drawRoundedRect(ctx, inst.x, inst.y, inst.w, inst.h, inst.cornerRadius);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

export interface DomLeaseItem<TData> {
  readonly node: VeinNode<TData>;
  readonly screenX: number;
  readonly screenY: number;
  readonly screenW: number;
  readonly screenH: number;
  readonly selected: boolean;
  readonly hovered: boolean;
}

/**
 * Bounded DOM lease scheduler (strictly <= 32 active interactive DOM overlays)
 * prioritizing hovered, selected, and viewport-central visible nodes.
 * Uses a bounded top-K insertion buffer so 100,000+ node scans never allocate O(N) candidate arrays.
 */
export function computeDomLeases<TData>(
  nodes: readonly VeinNode<TData>[],
  viewport: VeinViewport,
  selectedIds: ReadonlySet<string>,
  hoveredId: string | null,
  requestedCap: number,
): readonly DomLeaseItem<TData>[] {
  const cap = Math.max(0, Math.min(MAX_DOM_LEASES_HARD_CAP, Math.floor(requestedCap)));
  if (cap === 0 || nodes.length === 0) {
    return [];
  }

  const cx = viewport.width * 0.5;
  const cy = viewport.height * 0.5;
  const zoom = viewport.zoom;
  const vx = viewport.x;
  const vy = viewport.y;
  const vw = viewport.width;
  const vh = viewport.height;

  // Bounded top-K buffer kept sorted descending by score (at most `cap` = 32 entries).
  const topItems: Array<{ readonly item: DomLeaseItem<TData>; readonly score: number }> = [];
  let minScore = -Infinity;

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node === undefined) continue;
    const w = node.width ?? DEFAULT_NODE_W;
    const h = node.height ?? DEFAULT_NODE_H;
    const screenW = w * zoom;
    const screenH = h * zoom;
    if (screenW < 28 || screenH < 18) {
      continue;
    }
    const screenX = node.position.x * zoom + vx;
    const screenY = node.position.y * zoom + vy;
    if (screenX + screenW < 0 || screenY + screenH < 0 || screenX > vw || screenY > vh) {
      continue;
    }

    const selected = Boolean(node.selected || selectedIds.has(node.id));
    const hovered = hoveredId === node.id;
    const dx = screenX + screenW * 0.5 - cx;
    const dy = screenY + screenH * 0.5 - cy;
    const score = (hovered ? 1_000_000 : 0) + (selected ? 500_000 : 0) - Math.hypot(dx, dy);

    if (topItems.length === cap && score <= minScore) {
      continue;
    }

    const entry = {
      item: { node, screenX, screenY, screenW, screenH, selected, hovered },
      score,
    };
    let pos = topItems.length;
    while (pos > 0 && topItems[pos - 1]!.score < score) {
      pos -= 1;
    }
    topItems.splice(pos, 0, entry);
    if (topItems.length > cap) {
      topItems.pop();
    }
    minScore = topItems[topItems.length - 1]!.score;
  }

  return topItems.map((entry) => entry.item);
}
