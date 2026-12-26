// Deterministic non-overlapping DAG node-card layout & O(log N) viewport spatial index
// over ALL 175,557 real Lean 4 modules & 909,821 real import edges.
// Every node receives an exact card rectangle + explicit incoming import port list,
// ordered so the culminating Riemann Hypothesis proof spine ascends diagonally to Main (d=203).

import type { LoadedRiemannGraph } from "./graphLoader.ts";

export const CARD_W = 314;
export const APEX_CARD_W = 398;
export const COL_STEP = 446; // 132px clean horizontal wire channel between columns!
export const ROW_GAP = 36;
export const SPINE_SLOPE_Y = -204; // Dramatic rising diagonal across 75% of hero viewport height!
export const MAX_VISIBLE_PORTS = 6;

export const CARD_HEADER_H = 58;
export const APEX_HEADER_H = 78;
export const PORT_ROW_H = 25;
export const PORT_OVERFLOW_H = 24;
export const CARD_PAD_B = 12;

export interface DagLayout {
  readonly nodeCount: number;
  readonly maxDepth: number;
  readonly cardX: Float32Array;
  readonly cardY: Float32Array;
  readonly cardW: Float32Array;
  readonly cardH: Float32Array;
  // Column index sorted ascending by cardY for O(log N + K) viewport queries
  readonly colOff: Uint32Array;
  readonly colIds: Uint32Array;
  // Full 175,557-node topological traversal order (depth 0 -> 203, spine-first per column)
  readonly topoOrder: Uint32Array;
  readonly rankById: Uint32Array;
  // Sorted incoming imports per node (nearest-depth upstream first so direct wires sit cleanly on top)
  readonly sortedInAdj: Uint32Array;
  // Critical-path spine membership (2 = primary culminating spine into Main.riemannHypothesis)
  readonly spinePriority: Uint8Array;
  readonly mainRhNodeId: number;
}

export interface HitTestResult {
  readonly kind: "card" | "input-port";
  readonly nodeId: number;
  readonly upstreamId?: number;
  readonly portIndex?: number;
}

export function computeCardHeight(inDeg: number, isApex: boolean): number {
  const headerH = isApex ? APEX_HEADER_H : CARD_HEADER_H;
  if (inDeg <= 0) {
    return headerH + 26 + CARD_PAD_B;
  }
  const shown = Math.min(inDeg, MAX_VISIBLE_PORTS);
  const overflow = inDeg > MAX_VISIBLE_PORTS ? PORT_OVERFLOW_H : 0;
  return headerH + shown * PORT_ROW_H + overflow + CARD_PAD_B;
}

export function getSpineCenterY(depth: number): number {
  return depth * SPINE_SLOPE_Y;
}

export function getOutputPortWorldPos(
  layout: DagLayout,
  nodeId: number,
): readonly [number, number] {
  const isApex = nodeId === layout.mainRhNodeId;
  const headerH = isApex ? APEX_HEADER_H : CARD_HEADER_H;
  return [
    layout.cardX[nodeId]! + layout.cardW[nodeId]!,
    layout.cardY[nodeId]! + headerH * 0.50,
  ] as const;
}

export function getInputPortWorldPos(
  layout: DagLayout,
  nodeId: number,
  portIndex: number,
): readonly [number, number] {
  const isApex = nodeId === layout.mainRhNodeId;
  const headerH = isApex ? APEX_HEADER_H : CARD_HEADER_H;
  return [
    layout.cardX[nodeId]!,
    layout.cardY[nodeId]! + headerH + 12.5 + portIndex * PORT_ROW_H,
  ] as const;
}

/** Format a long dotted Lean 4 symbol cleanly, keeping the actual theorem name instead of namespace boilerplate. */
export function formatShortSymbol(raw: string, maxChars = 25): string {
  if (!raw) return "theorem";
  if (raw.length <= maxChars) return raw;
  const parts = raw.split(".");
  const leaf = parts[parts.length - 1] ?? raw;
  if (leaf.length <= maxChars) return leaf;
  return `${leaf.slice(0, maxChars - 1)}…`;
}

/** Format a long dotted Lean 4 module path cleanly for a compact node-card port label. */
export function formatShortModule(raw: string, maxChars = 28): string {
  if (!raw) return "Lean.Module";
  if (raw.length <= maxChars) return raw;
  const parts = raw.split(".");
  if (parts.length <= 2) {
    return `${raw.slice(0, maxChars - 1)}…`;
  }
  const last = parts[parts.length - 1]!;
  const prev = parts[parts.length - 2]!;
  const tail2 = `${prev}.${last}`;
  if (tail2.length <= maxChars) {
    const first = parts[0]!;
    const withFirst = `${first}…${tail2}`;
    return withFirst.length <= maxChars ? withFirst : tail2;
  }
  return last.length <= maxChars ? last : `${last.slice(0, maxChars - 1)}…`;
}

/** Build deterministic non-overlapping card positions & O(log N) spatial index for ALL 175,557 nodes. */
export function buildDagLayout(graph: LoadedRiemannGraph): DagLayout {
  const N = graph.nodeCount;
  const maxDepth = graph.maxDepth;
  const numCols = maxDepth + 1;

  // 1. Mark direct ancestors on the main culminating spine so they sit dead-center on spineY!
  const spinePriority = new Uint8Array(N);
  const q: number[] = [graph.mainRhNodeId];
  spinePriority[graph.mainRhNodeId] = 2;
  for (let head = 0; head < q.length && head < 420; head++) {
    const u = q[head]!;
    const s = graph.inOff[u]!;
    const e = graph.inOff[u + 1]!;
    let bestParent = -1;
    let bestDepth = -1;
    for (let p = s; p < e; p++) {
      const dep = graph.inAdj[p]!;
      const dd = graph.depth[dep]!;
      if (dd > bestDepth) {
        bestDepth = dd;
        bestParent = dep;
      }
      if (spinePriority[dep] === 0 && dd >= graph.depth[u]! - 3) {
        spinePriority[dep] = 1;
        q.push(dep);
      }
    }
    if (bestParent >= 0 && spinePriority[bestParent] < 2) {
      spinePriority[bestParent] = 2;
      if (q.length < 420) q.push(bestParent);
    }
  }

  // 2. Bucket nodes by topological depth column
  const colCounts = new Uint32Array(numCols);
  for (let i = 0; i < N; i++) {
    const d = Math.min(maxDepth, graph.depth[i]!);
    colCounts[d]++;
  }
  const colOff = new Uint32Array(numCols + 1);
  for (let d = 0; d < numCols; d++) {
    colOff[d + 1] = colOff[d]! + colCounts[d]!;
  }
  const colIds = new Uint32Array(N);
  const colCur = new Uint32Array(colOff.subarray(0, numCols));
  for (let i = 0; i < N; i++) {
    const d = Math.min(maxDepth, graph.depth[i]!);
    colIds[colCur[d]!++] = i;
  }

  const cardX = new Float32Array(N);
  const cardY = new Float32Array(N);
  const cardW = new Float32Array(N);
  const cardH = new Float32Array(N);
  const topoOrder = new Uint32Array(N);
  const rankById = new Uint32Array(N);

  // 3. Within each column, prioritize spine/high-degree nodes nearest spineY(d),
  // pack vertically with zero overlap, record topoOrder, then sort column by cardY ascending.
  let topoWrite = 0;
  for (let d = 0; d < numCols; d++) {
    const start = colOff[d]!;
    const end = colOff[d + 1]!;
    const count = end - start;
    if (count === 0) continue;

    const slice = colIds.subarray(start, end);
    slice.sort((a, b) => {
      const pa = spinePriority[a]!;
      const pb = spinePriority[b]!;
      if (pa !== pb) return pb - pa;
      const da = graph.outDeg[a]! * 3 + graph.inDeg[a]! + graph.declCount[a]!;
      const db = graph.outDeg[b]! * 3 + graph.inDeg[b]! + graph.declCount[b]!;
      if (da !== db) return db - da;
      return a - b;
    });

    const xCol = d * COL_STEP;
    const centerY = getSpineCenterY(d);

    const firstId = slice[0]!;
    const firstApex = firstId === graph.mainRhNodeId;
    const firstW = firstApex ? APEX_CARD_W : CARD_W;
    const firstH = computeCardHeight(graph.inDeg[firstId]!, firstApex);
    cardX[firstId] = xCol;
    cardW[firstId] = firstW;
    cardH[firstId] = firstH;

    if (count === 2) {
      // Split 2-node column cleanly around centerY (e.g. d=199 MainConclusion + CorGKOf)
      const secondId = slice[1]!;
      const secondH = computeCardHeight(graph.inDeg[secondId]!, false);
      const gap = ROW_GAP + 36;
      const totalH = firstH + gap + secondH;
      cardY[firstId] = centerY - totalH * 0.5;
      cardX[secondId] = xCol;
      cardW[secondId] = CARD_W;
      cardH[secondId] = secondH;
      cardY[secondId] = cardY[firstId]! + firstH + gap;
    } else {
      cardY[firstId] = centerY - firstH * 0.5;
      let topEdge = cardY[firstId]! - ROW_GAP;
      let botEdge = cardY[firstId]! + firstH + ROW_GAP;

      for (let k = 1; k < count; k++) {
        const id = slice[k]!;
        const isApex = id === graph.mainRhNodeId;
        const w = isApex ? APEX_CARD_W : CARD_W;
        const h = computeCardHeight(graph.inDeg[id]!, isApex);
        cardX[id] = xCol;
        cardW[id] = w;
        cardH[id] = h;
        if (k % 2 === 1) {
          cardY[id] = botEdge;
          botEdge += h + ROW_GAP;
        } else {
          topEdge -= h;
          cardY[id] = topEdge;
          topEdge -= ROW_GAP;
        }
      }
    }

    // Re-sort colIds slice ascending by cardY for O(log N) binary-search viewport culling
    // AND smooth non-oscillating vertical adjacency during Fly Through All Nodes!
    slice.sort((a, b) => cardY[a]! - cardY[b]!);
    for (let k = 0; k < count; k++) {
      const id = slice[k]!;
      topoOrder[topoWrite] = id;
      rankById[id] = topoWrite + 1;
      topoWrite++;
    }
  }

  // 4. Sort each node's incoming imports so nearest-depth upstream parents sit in the top visible sockets!
  const sortedInAdj = new Uint32Array(graph.inAdj.length);
  sortedInAdj.set(graph.inAdj);
  for (let i = 0; i < N; i++) {
    const s = graph.inOff[i]!;
    const e = graph.inOff[i + 1]!;
    if (e - s > 1) {
      const sub = sortedInAdj.subarray(s, e);
      sub.sort((a, b) => {
        const da = graph.depth[a]!;
        const db = graph.depth[b]!;
        if (da !== db) return db - da;
        return b - a;
      });
    }
  }

  return {
    nodeCount: N,
    maxDepth,
    cardX,
    cardY,
    cardW,
    cardH,
    colOff,
    colIds,
    topoOrder,
    rankById,
    sortedInAdj,
    spinePriority,
    mainRhNodeId: graph.mainRhNodeId,
  };
}

/** O(log N + K) viewport spatial query returning all node IDs whose cards intersect [minX..maxX, minY..maxY]. */
export function queryVisibleCards(
  layout: DagLayout,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  maxResults = 96,
): readonly number[] {
  const out: number[] = [];
  const minCol = Math.max(0, Math.floor((minX - APEX_CARD_W) / COL_STEP));
  const maxCol = Math.min(layout.maxDepth, Math.ceil(maxX / COL_STEP));

  for (let d = minCol; d <= maxCol; d++) {
    const start = layout.colOff[d]!;
    const end = layout.colOff[d + 1]!;
    if (start >= end) continue;

    let lo = start;
    let hi = end;
    const searchY = minY - 280;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (layout.cardY[layout.colIds[mid]!]! < searchY) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }

    for (let p = lo; p < end; p++) {
      const id = layout.colIds[p]!;
      const y = layout.cardY[id]!;
      if (y > maxY) break;
      const h = layout.cardH[id]!;
      if (y + h >= minY) {
        out.push(id);
        if (out.length >= maxResults) return out;
      }
    }
  }
  return out;
}

/** O(log N) exact hit-test returning either a clicked left-side input port or a node card body. */
export function hitTestDagLayout(
  graph: LoadedRiemannGraph,
  layout: DagLayout,
  wx: number,
  wy: number,
): HitTestResult | null {
  const candidates = queryVisibleCards(layout, wx - 20, wx + 20, wy - 12, wy + 12, 12);
  for (let i = candidates.length - 1; i >= 0; i--) {
    const id = candidates[i]!;
    const x = layout.cardX[id]!;
    const y = layout.cardY[id]!;
    const w = layout.cardW[id]!;
    const h = layout.cardH[id]!;
    if (wx < x - 14 || wx > x + w + 10 || wy < y || wy > y + h) continue;

    const isApex = id === layout.mainRhNodeId;
    const headerH = isApex ? APEX_HEADER_H : CARD_HEADER_H;
    const inS = graph.inOff[id]!;
    const inE = graph.inOff[id + 1]!;
    const shown = Math.min(inE - inS, MAX_VISIBLE_PORTS);

    if (shown > 0 && wy >= y + headerH && wy <= y + headerH + shown * PORT_ROW_H) {
      const portIndex = Math.min(shown - 1, Math.max(0, Math.floor((wy - (y + headerH)) / PORT_ROW_H)));
      const upstreamId = layout.sortedInAdj[inS + portIndex]!;
      return { kind: "input-port", nodeId: id, upstreamId, portIndex };
    }
    return { kind: "card", nodeId: id };
  }
  return null;
}
