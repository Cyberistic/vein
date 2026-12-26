// Verlet Rope Wire Physics & Octilinear Rope-Cinch Bundler
// Mirrors packages/routing/rope.blood semantics for interactive 120 FPS cable tidying.

export interface VerletWire {
  readonly id: number;
  readonly fromNode: number;
  readonly fromPinIdx: number;
  readonly toNode: number;
  readonly toPinIdx: number;
  readonly count: number;
  readonly xs: Float32Array;
  readonly ys: Float32Array;
  readonly prevXs: Float32Array;
  readonly prevYs: Float32Array;
  readonly pinned: Uint8Array;
  readonly targetXs: Float32Array;
  readonly targetYs: Float32Array;
  tidyBlend: number; // 0 = hanging Verlet rope, 1 = crisp 45°/90° octilinear bus
  targetTidy: number;
  slackRatio: number;
  laneOffset: number;
}

export function createVerletWire(
  id: number,
  fromNode: number,
  fromPinIdx: number,
  toNode: number,
  toPinIdx: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  segments = 14,
  slackRatio = 1.16,
): VerletWire {
  const count = segments + 1;
  const xs = new Float32Array(count);
  const ys = new Float32Array(count);
  const prevXs = new Float32Array(count);
  const prevYs = new Float32Array(count);
  const pinned = new Uint8Array(count);
  const targetXs = new Float32Array(count);
  const targetYs = new Float32Array(count);

  for (let i = 0; i < count; i += 1) {
    const t = i / segments;
    const sag = Math.sin(t * Math.PI) * 28;
    const px = x0 + (x1 - x0) * t;
    const py = y0 + (y1 - y0) * t + sag;
    xs[i] = px;
    ys[i] = py;
    prevXs[i] = px;
    prevYs[i] = py;
    targetXs[i] = px;
    targetYs[i] = py;
  }
  pinned[0] = 1;
  pinned[count - 1] = 1;

  return {
    id,
    fromNode,
    fromPinIdx,
    toNode,
    toPinIdx,
    count,
    xs,
    ys,
    prevXs,
    prevYs,
    pinned,
    targetXs,
    targetYs,
    tidyBlend: 0,
    targetTidy: 0,
    slackRatio,
    laneOffset: 0,
  };
}

/** Compute crisp 45°/90° octilinear path sampled evenly across `wire.count` points. */
export function computeOctilinearTargets(
  wire: VerletWire,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  corridorY?: number,
): void {
  const stub = 20;
  const sx = x0 + stub;
  const ex = x1 - stub;
  const pts: { x: number; y: number }[] = [{ x: x0, y: y0 }, { x: sx, y: y0 }];

  if (corridorY !== undefined) {
    // Cinch through a parallel horizontal bus corridor with 45° chamfers!
    const dy1 = corridorY - y0;
    const c1 = Math.min(Math.abs(dy1), 24);
    const dir1 = dy1 >= 0 ? 1 : -1;
    const tx1 = sx + c1;
    if (c1 > 2) pts.push({ x: tx1, y: y0 + dir1 * c1 });
    pts.push({ x: tx1, y: corridorY });

    const dy2 = y1 - corridorY;
    const c2 = Math.min(Math.abs(dy2), 24);
    const dir2 = dy2 >= 0 ? 1 : -1;
    const tx2 = Math.max(tx1 + 8, ex - c2);
    pts.push({ x: tx2, y: corridorY });
    if (c2 > 2) pts.push({ x: tx2 + c2, y: corridorY + dir2 * c2 });
    pts.push({ x: ex, y: y1 });
  } else if (ex > sx + 8) {
    // Direct octilinear 0° -> 45° -> 0° or 0° -> 45° -> 90° -> 45° -> 0°
    const dx = ex - sx;
    const dy = y1 - y0;
    const ady = Math.abs(dy);
    const dir = dy >= 0 ? 1 : -1;
    if (ady <= dx * 0.85) {
      const midX = sx + (dx - ady) * 0.5 + wire.laneOffset;
      const clampedMid = Math.max(sx + 4, Math.min(ex - ady - 4, midX));
      pts.push({ x: clampedMid, y: y0 });
      pts.push({ x: clampedMid + ady, y: y1 });
    } else {
      const diag = Math.min(dx * 0.45, 22);
      const midX = sx + dx * 0.5 + wire.laneOffset * 0.4;
      pts.push({ x: midX - diag, y: y0 });
      pts.push({ x: midX, y: y0 + dir * diag });
      pts.push({ x: midX, y: y1 - dir * diag });
      pts.push({ x: midX + diag, y: y1 });
    }
    pts.push({ x: ex, y: y1 });
  } else {
    // Wrap-around octilinear bus underneath
    const dropY = Math.max(y0, y1) + 48 + wire.laneOffset;
    pts.push({ x: sx + 14, y: y0 + 14 });
    pts.push({ x: sx + 14, y: dropY });
    pts.push({ x: ex - 14, y: dropY });
    pts.push({ x: ex - 14, y: y1 });
    pts.push({ x: ex, y: y1 });
  }
  pts.push({ x: x1, y: y1 });

  // Resample polyline uniformly by arc length into wire.targetXs/targetYs
  const segLens: number[] = [];
  let totalLen = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const l = Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
    segLens.push(l);
    totalLen += l;
  }
  const n = wire.count;
  if (totalLen < 1e-4) {
    for (let i = 0; i < n; i += 1) {
      wire.targetXs[i] = x0;
      wire.targetYs[i] = y0;
    }
    return;
  }

  for (let i = 0; i < n; i += 1) {
    const want = (i / (n - 1)) * totalLen;
    let acc = 0;
    let placed = false;
    for (let s = 0; s < segLens.length; s += 1) {
      const l = segLens[s]!;
      if (acc + l >= want || s === segLens.length - 1) {
        const u = l > 1e-5 ? Math.max(0, Math.min(1, (want - acc) / l)) : 0;
        const a = pts[s]!;
        const b = pts[s + 1]!;
        wire.targetXs[i] = a.x + (b.x - a.x) * u;
        wire.targetYs[i] = a.y + (b.y - a.y) * u;
        placed = true;
        break;
      }
      acc += l;
    }
    if (!placed) {
      wire.targetXs[i] = x1;
      wire.targetYs[i] = y1;
    }
  }
}

/** Step one Verlet rope frame with endpoint pinning, gravity sag, damping, and smooth tidy spring. */
export function stepVerletWire(
  wire: VerletWire,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  dt: number,
): void {
  const safeDt = Math.min(Math.max(dt, 0.001), 0.025);
  const n = wire.count;
  const last = n - 1;

  // Smooth spring blend toward tidy octilinear state
  const kBlend = 1 - Math.exp(-safeDt * 10);
  wire.tidyBlend += (wire.targetTidy - wire.tidyBlend) * kBlend;

  // Lock endpoints
  wire.xs[0] = x0;
  wire.ys[0] = y0;
  wire.prevXs[0] = x0;
  wire.prevYs[0] = y0;
  wire.xs[last] = x1;
  wire.ys[last] = y1;
  wire.prevXs[last] = x1;
  wire.prevYs[last] = y1;

  const damping = 0.94;
  const gravity = 480 * (1 - wire.tidyBlend * 0.92);
  const dt2 = safeDt * safeDt;

  // Verlet integration on interior unpinned vertices
  for (let i = 1; i < last; i += 1) {
    if (wire.pinned[i]) continue;
    const cx = wire.xs[i]!;
    const cy = wire.ys[i]!;
    const vx = (cx - wire.prevXs[i]!) * damping;
    const vy = (cy - wire.prevYs[i]!) * damping;
    wire.prevXs[i] = cx;
    wire.prevYs[i] = cy;
    let nx = cx + vx;
    let ny = cy + vy + gravity * dt2;

    // When tidied, pull cleanly toward octilinear corridor targets
    if (wire.tidyBlend > 0.01) {
      const pull = Math.min(1, safeDt * 18 * wire.tidyBlend);
      nx += (wire.targetXs[i]! - nx) * pull;
      ny += (wire.targetYs[i]! - ny) * pull;
    }
    wire.xs[i] = nx;
    wire.ys[i] = ny;
  }

  // Distance constraint relaxation (only dominant when rope is hanging freely)
  const chord = Math.hypot(x1 - x0, y1 - y0);
  const segLen = Math.max(6, (chord * wire.slackRatio) / (n - 1));
  const iters = wire.tidyBlend > 0.85 ? 2 : 7;
  const relaxScale = 1 - wire.tidyBlend * 0.85;

  for (let it = 0; it < iters; it += 1) {
    wire.xs[0] = x0;
    wire.ys[0] = y0;
    wire.xs[last] = x1;
    wire.ys[last] = y1;
    for (let i = 0; i < last; i += 1) {
      const ax = wire.xs[i]!;
      const ay = wire.ys[i]!;
      const bx = wire.xs[i + 1]!;
      const by = wire.ys[i + 1]!;
      const dx = bx - ax;
      const dy = by - ay;
      const dist = Math.hypot(dx, dy);
      if (dist < 1e-4) continue;
      const diff = ((dist - segLen) / dist) * relaxScale;
      const pinA = wire.pinned[i] === 1;
      const pinB = wire.pinned[i + 1] === 1;
      if (!pinA && !pinB) {
        wire.xs[i] = ax + dx * 0.5 * diff;
        wire.ys[i] = ay + dy * 0.5 * diff;
        wire.xs[i + 1] = bx - dx * 0.5 * diff;
        wire.ys[i + 1] = by - dy * 0.5 * diff;
      } else if (!pinA && pinB) {
        wire.xs[i] = ax + dx * diff;
        wire.ys[i] = ay + dy * diff;
      } else if (pinA && !pinB) {
        wire.xs[i + 1] = bx - dx * diff;
        wire.ys[i + 1] = by - dy * diff;
      }
    }
  }
}

/** Hit-test distance from world point `(wx, wy)` to a Verlet wire; returns closest interior index or -1. */
export function hitTestWire(wire: VerletWire, wx: number, wy: number, tol = 14): number {
  let bestIdx = -1;
  let bestD = tol;
  for (let i = 1; i < wire.count - 1; i += 1) {
    const d = Math.hypot(wire.xs[i]! - wx, wire.ys[i]! - wy);
    if (d < bestD) {
      bestD = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/** Segment-segment intersection helper for Shift-drag Rope-Cinch Lasso. */
export function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const cross = (ux: number, uy: number, vx: number, vy: number): number => ux * vy - uy * vx;
  const d1 = cross(dx - cx, dy - cy, ax - cx, ay - cy);
  const d2 = cross(dx - cx, dy - cy, bx - cx, by - cy);
  const d3 = cross(bx - ax, by - ay, cx - ax, cy - ay);
  const d4 = cross(bx - ax, by - ay, dx - ax, dy - ay);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

export function wireCrossesSegment(
  wire: VerletWire,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): boolean {
  for (let i = 0; i < wire.count - 1; i += 1) {
    if (segmentsIntersect(wire.xs[i]!, wire.ys[i]!, wire.xs[i + 1]!, wire.ys[i + 1]!, ax, ay, bx, by)) {
      return true;
    }
  }
  return false;
}
