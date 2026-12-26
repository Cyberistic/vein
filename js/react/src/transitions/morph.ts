// Uniform arc-length polyline morphing & staggered node interpolation (positions, sizes, colors, enter/exit).

import type { VeinNode } from "../../../core/dist/index.js";
import { clamp01, evalRateFunc, staggeredProgress } from "./easing.ts";
import type {
  InterpolateNodesOptions,
  TransitionPoint,
  TransitionedNode,
} from "./types.ts";

/** Resample any polyline to `count` (>= 2) vertices spaced uniformly by Euclidean arc length. */
export function resamplePolyline(
  pts: readonly TransitionPoint[],
  count: number,
): readonly TransitionPoint[] {
  const n = Math.max(2, Math.floor(Number.isFinite(count) ? count : 2));
  if (pts.length === 0) {
    return Array.from({ length: n }, () => ({ x: 0, y: 0 }));
  }
  const first = pts[0]!;
  if (pts.length === 1) {
    return Array.from({ length: n }, () => ({ x: first.x, y: first.y }));
  }

  const cum: number[] = new Array<number>(pts.length);
  cum[0] = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    cum[i] = cum[i - 1]! + Math.hypot(b.x - a.x, b.y - a.y);
  }

  const totalLen = cum[pts.length - 1]!;
  const last = pts[pts.length - 1]!;
  if (totalLen < 1e-6) {
    return Array.from({ length: n }, (_, i) => {
      const f = i / (n - 1);
      return {
        x: first.x + (last.x - first.x) * f,
        y: first.y + (last.y - first.y) * f,
      };
    });
  }

  const out: TransitionPoint[] = new Array<TransitionPoint>(n);
  out[0] = { x: first.x, y: first.y };
  out[n - 1] = { x: last.x, y: last.y };

  let seg = 1;
  for (let i = 1; i < n - 1; i++) {
    const targetDist = (i / (n - 1)) * totalLen;
    while (seg < pts.length - 1 && cum[seg]! < targetDist) {
      seg += 1;
    }
    const d0 = cum[seg - 1]!;
    const d1 = cum[seg]!;
    const span = Math.max(1e-6, d1 - d0);
    const localT = Math.max(0, Math.min(1, (targetDist - d0) / span));
    const p0 = pts[seg - 1]!;
    const p1 = pts[seg]!;
    out[i] = {
      x: p0.x + (p1.x - p0.x) * localT,
      y: p0.y + (p1.y - p0.y) * localT,
    };
  }
  return out;
}

/** Morph smoothly between any two polylines via uniform arc-length resampling at `t` in `[0, 1]`. */
export function morphPolylines(
  a: readonly TransitionPoint[],
  b: readonly TransitionPoint[],
  t: number,
  samples = 32,
): readonly TransitionPoint[] {
  const u = clamp01(t);
  const n = Math.max(2, Math.floor(samples));
  const ra = resamplePolyline(a, n);
  const rb = resamplePolyline(b, n);
  if (u <= 0) return ra;
  if (u >= 1) return rb;

  const out: TransitionPoint[] = new Array<TransitionPoint>(n);
  for (let i = 0; i < n; i++) {
    const pa = ra[i]!;
    const pb = rb[i]!;
    out[i] = {
      x: pa.x + (pb.x - pa.x) * u,
      y: pa.y + (pb.y - pa.y) * u,
    };
  }
  return out;
}

/** Serialize a polyline into a crisp SVG path `d` string. */
export function polylinesToSvgPath(pts: readonly TransitionPoint[]): string {
  const first = pts[0];
  if (first === undefined) return "";
  let d = `M ${first.x.toFixed(2)} ${first.y.toFixed(2)}`;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i]!;
    d += ` L ${p.x.toFixed(2)} ${p.y.toFixed(2)}`;
  }
  return d;
}

/** Linearly blend two packed `0xRRGGBBAA` 32-bit colors at `t` in `[0, 1]`. */
export function interpolatePackedRgba(a: number, b: number, t: number): number {
  const u = clamp01(t);
  const r = Math.round(((a >>> 24) & 0xff) + (((b >>> 24) & 0xff) - ((a >>> 24) & 0xff)) * u);
  const g = Math.round(((a >>> 16) & 0xff) + (((b >>> 16) & 0xff) - ((a >>> 16) & 0xff)) * u);
  const bl = Math.round(((a >>> 8) & 0xff) + (((b >>> 8) & 0xff) - ((a >>> 8) & 0xff)) * u);
  const al = Math.round((a & 0xff) + ((b & 0xff) - (a & 0xff)) * u);
  return (((r & 0xff) << 24) | ((g & 0xff) << 16) | ((bl & 0xff) << 8) | (al & 0xff)) >>> 0;
}

function scalePackedAlpha(rgba: number, opacity: number): number {
  const al = Math.round((rgba & 0xff) * clamp01(opacity));
  return ((rgba & 0xffff_ff00) | (al & 0xff)) >>> 0;
}

/**
 * Interpolate between `fromNodes` and `toNodes` with topological-rank or index staggering,
 * smooth position/size/color blending, and graceful opacity fade-in / fade-out for added/removed nodes.
 */
export function interpolateNodes<TData>(
  fromNodes: readonly VeinNode<TData>[],
  toNodes: readonly VeinNode<TData>[],
  globalT: number,
  opts: InterpolateNodesOptions = {},
): readonly TransitionedNode<TData>[] {
  const g = clamp01(globalT);
  if (g >= 1) {
    return toNodes;
  }

  const rateFunc = opts.rateFunc ?? "manim-smooth";
  const stagger = opts.stagger ?? 0.25;
  const ranks = opts.ranks;

  const fromMap = new Map<string, VeinNode<TData>>();
  for (let i = 0; i < fromNodes.length; i++) {
    const n = fromNodes[i];
    if (n !== undefined) fromMap.set(n.id, n);
  }
  const toIds = new Set<string>();
  for (let i = 0; i < toNodes.length; i++) {
    const n = toNodes[i];
    if (n !== undefined) toIds.add(n.id);
  }

  // Compute rank normalization bounds if topological ranks were provided.
  let minRank = Infinity;
  let maxRank = -Infinity;
  if (ranks !== undefined && ranks.size > 0) {
    for (const r of ranks.values()) {
      if (r < minRank) minRank = r;
      if (r > maxRank) maxRank = r;
    }
  }
  const hasRankSpan = Number.isFinite(minRank) && Number.isFinite(maxRank) && maxRank > minRank;
  const rankLevels = hasRankSpan ? Math.max(2, Math.round(maxRank - minRank) + 1) : 1;

  const totalItems = Math.max(1, toNodes.length + fromNodes.length);
  const progressFor = (id: string, fallbackIdx: number): number => {
    let raw: number;
    if (hasRankSpan && ranks !== undefined && ranks.has(id)) {
      const rIdx = (ranks.get(id) ?? minRank) - minRank;
      raw = staggeredProgress(g, rIdx, rankLevels, stagger);
    } else {
      raw = staggeredProgress(g, fallbackIdx, Math.max(1, toNodes.length), stagger);
    }
    return evalRateFunc(rateFunc, raw);
  };

  const out: TransitionedNode<TData>[] = [];

  // 1. Shared (morphing) and entering nodes
  for (let i = 0; i < toNodes.length; i++) {
    const target = toNodes[i];
    if (target === undefined) continue;
    const prev = fromMap.get(target.id);
    const u = progressFor(target.id, i);

    if (prev !== undefined) {
      const w0 = prev.width;
      const w1 = target.width;
      const h0 = prev.height;
      const h1 = target.height;
      const width =
        w0 !== undefined && w1 !== undefined ? w0 + (w1 - w0) * u : (w1 ?? w0);
      const height =
        h0 !== undefined && h1 !== undefined ? h0 + (h1 - h0) * u : (h1 ?? h0);
      const fillRgba =
        prev.fillRgba !== undefined && target.fillRgba !== undefined
          ? interpolatePackedRgba(prev.fillRgba, target.fillRgba, u)
          : (target.fillRgba ?? prev.fillRgba);
      const borderRgba =
        prev.borderRgba !== undefined && target.borderRgba !== undefined
          ? interpolatePackedRgba(prev.borderRgba, target.borderRgba, u)
          : (target.borderRgba ?? prev.borderRgba);

      out.push({
        ...target,
        position: {
          x: prev.position.x + (target.position.x - prev.position.x) * u,
          y: prev.position.y + (target.position.y - prev.position.y) * u,
        },
        ...(width !== undefined ? { width } : {}),
        ...(height !== undefined ? { height } : {}),
        ...(fillRgba !== undefined ? { fillRgba } : {}),
        ...(borderRgba !== undefined ? { borderRgba } : {}),
        transitionOpacity: 1,
      });
    } else {
      out.push({
        ...target,
        ...(target.fillRgba !== undefined
          ? { fillRgba: scalePackedAlpha(target.fillRgba, u) }
          : {}),
        ...(target.borderRgba !== undefined
          ? { borderRgba: scalePackedAlpha(target.borderRgba, u) }
          : {}),
        transitionOpacity: u,
      });
    }
  }

  // 2. Exiting nodes (fade out gracefully while globalT < 1)
  for (let i = 0; i < fromNodes.length; i++) {
    const oldNode = fromNodes[i];
    if (oldNode === undefined || toIds.has(oldNode.id)) continue;
    const u = evalRateFunc(rateFunc, staggeredProgress(g, i, totalItems, stagger));
    const opacity = 1 - u;
    if (opacity <= 0.005) continue;
    out.push({
      ...oldNode,
      ...(oldNode.fillRgba !== undefined
        ? { fillRgba: scalePackedAlpha(oldNode.fillRgba, opacity) }
        : {}),
      ...(oldNode.borderRgba !== undefined
        ? { borderRgba: scalePackedAlpha(oldNode.borderRgba, opacity) }
        : {}),
      transitionOpacity: opacity,
    });
  }

  return out;
}
