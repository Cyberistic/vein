// Built-in decoupled ConnectionDrivers:
// 1. bezier        — Manim smooth cubic Bezier
// 2. round-taxi    — Cytoscape-style rounded orthogonal bends
// 3. physics-rope  — Multi-link Verlet gravity rope with movable VeinWireTie cinch collars
// 4. organic-vine  — Procedural growing calligraphic/botanical tendril (progress in [0, 1])
// 5. art-draw      — Freehand chord-relative (u, v, width) encoder & endpoint-deforming evaluator

import type { VeinEdge } from "../../../core/dist/index.js";
import type {
  ArtStrokePoint,
  ConnectionDriver,
  ConnectionDriverContext,
  ConnectionPathResult,
  ConnectionPoint,
  ConnectionDriverRegistry,
  VeinWireTie,
  VerletRopeNode,
  VerletRopeState,
  WorldStrokePoint,
} from "./types.ts";

function hashString(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function pointsToSmoothPath(pts: readonly ConnectionPoint[]): string {
  const first = pts[0];
  if (first === undefined) return "";
  if (pts.length === 1) return `M ${first.x.toFixed(2)} ${first.y.toFixed(2)}`;
  if (pts.length === 2) {
    const second = pts[1]!;
    return `M ${first.x.toFixed(2)} ${first.y.toFixed(2)} L ${second.x.toFixed(2)} ${second.y.toFixed(2)}`;
  }
  let d = `M ${first.x.toFixed(2)} ${first.y.toFixed(2)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const cur = pts[i]!;
    const nxt = pts[i + 1]!;
    const mx = (cur.x + nxt.x) * 0.5;
    const my = (cur.y + nxt.y) * 0.5;
    d += ` Q ${cur.x.toFixed(2)} ${cur.y.toFixed(2)} ${mx.toFixed(2)} ${my.toFixed(2)}`;
  }
  const last = pts[pts.length - 1]!;
  d += ` L ${last.x.toFixed(2)} ${last.y.toFixed(2)}`;
  return d;
}

function midpointOf(pts: readonly ConnectionPoint[], fallback: ConnectionPoint): ConnectionPoint {
  if (pts.length === 0) return fallback;
  const mid = pts[Math.floor(pts.length / 2)];
  return mid !== undefined ? { x: mid.x, y: mid.y } : fallback;
}

// ============================================================================
// 1. Manim Cubic Bezier Driver
// ============================================================================

export const bezierDriver: ConnectionDriver = {
  id: "bezier",
  buildPath(
    _edge: VeinEdge,
    src: ConnectionPoint,
    dst: ConnectionPoint,
    ctx: ConnectionDriverContext,
  ): ConnectionPathResult {
    const spanX = dst.x - src.x;
    const z = Math.max(0.1, ctx.viewport.zoom);
    const dx =
      spanX > 0
        ? Math.min(spanX * 0.48, Math.max(24 * z, spanX * 0.42))
        : Math.max(44 * z, Math.abs(spanX) * 0.45);
    const c1: ConnectionPoint = { x: src.x + dx, y: src.y };
    const c2: ConnectionPoint = { x: dst.x - dx, y: dst.y };
    const d = `M ${src.x.toFixed(2)} ${src.y.toFixed(2)} C ${c1.x.toFixed(2)} ${c1.y.toFixed(2)}, ${c2.x.toFixed(2)} ${c2.y.toFixed(2)}, ${dst.x.toFixed(2)} ${dst.y.toFixed(2)}`;
    // Exact cubic Bezier evaluation at t = 0.5
    const labelPos: ConnectionPoint = {
      x: 0.125 * src.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * dst.x,
      y: 0.125 * src.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * dst.y,
    };
    return { d, labelPos, controlPoints: [c1, c2] };
  },
  strokeWidth(edge: VeinEdge): number {
    return edge.selected ? 2.4 : 1.75;
  },
};

// ============================================================================
// 2. Cytoscape-style Rounded Orthogonal (`round-taxi`) Driver
// ============================================================================

export const roundTaxiDriver: ConnectionDriver = {
  id: "round-taxi",
  buildPath(
    _edge: VeinEdge,
    src: ConnectionPoint,
    dst: ConnectionPoint,
    ctx: ConnectionDriverContext,
  ): ConnectionPathResult {
    const dy = dst.y - src.y;
    const dx = dst.x - src.x;
    const z = Math.max(0.15, ctx.viewport.zoom);
    if (Math.abs(dy) < 1.5 && dx >= 0) {
      return {
        d: `M ${src.x.toFixed(2)} ${src.y.toFixed(2)} L ${dst.x.toFixed(2)} ${dst.y.toFixed(2)}`,
        labelPos: { x: (src.x + dst.x) * 0.5, y: src.y },
        controlPoints: [src, dst],
      };
    }

    const midX = dx >= 24 * z ? (src.x + dst.x) * 0.5 : src.x + 28 * z;
    const r = Math.min(
      14 * z,
      Math.abs(dy) * 0.5,
      Math.max(2, Math.abs(midX - src.x) * 0.5),
      Math.max(2, Math.abs(dst.x - midX) * 0.5),
    );
    const sx = midX >= src.x ? 1 : -1;
    const sy = dy >= 0 ? 1 : -1;
    const ex = dst.x >= midX ? 1 : -1;

    const d =
      `M ${src.x.toFixed(2)} ${src.y.toFixed(2)} ` +
      `L ${(midX - sx * r).toFixed(2)} ${src.y.toFixed(2)} ` +
      `Q ${midX.toFixed(2)} ${src.y.toFixed(2)} ${midX.toFixed(2)} ${(src.y + sy * r).toFixed(2)} ` +
      `L ${midX.toFixed(2)} ${(dst.y - sy * r).toFixed(2)} ` +
      `Q ${midX.toFixed(2)} ${dst.y.toFixed(2)} ${(midX + ex * r).toFixed(2)} ${dst.y.toFixed(2)} ` +
      `L ${dst.x.toFixed(2)} ${dst.y.toFixed(2)}`;

    return {
      d,
      labelPos: { x: midX, y: (src.y + dst.y) * 0.5 },
      controlPoints: [
        { x: midX, y: src.y },
        { x: midX, y: dst.y },
      ],
    };
  },
  strokeWidth(edge: VeinEdge): number {
    return edge.selected ? 2.4 : 1.75;
  },
};

// ============================================================================
// 3. Multi-Link Verlet Gravity Rope + Movable `VeinWireTie` Cinch Collar Driver
// ============================================================================

export interface VerletRopeOptions {
  readonly segments?: number;
  readonly gravity?: number;
  readonly damping?: number;
  readonly slack?: number;
  readonly iterations?: number;
}

export function createVerletRope(
  edgeId: string,
  src: ConnectionPoint,
  dst: ConnectionPoint,
  segments = 12,
  slack = 1.14,
): VerletRopeState {
  const count = Math.max(3, segments);
  const points: VerletRopeNode[] = [];
  const chord = Math.hypot(dst.x - src.x, dst.y - src.y);
  const restLen = Math.max(4, (chord * slack) / count);
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const sag = Math.sin(t * Math.PI) * Math.min(48, chord * 0.14);
    const x = src.x + (dst.x - src.x) * t;
    const y = src.y + (dst.y - src.y) * t + sag;
    points.push({ x, y, prevX: x, prevY: y });
  }
  return { edgeId, points, restLen };
}

/**
 * Advance one Verlet gravity & constraint step on `state`.
 * Any matching `VeinWireTie` cinches the rope's midpoint cleanly to `(tie.x, tie.y)`;
 * removing the tie lets the rope fall naturally under gravity.
 */
export function stepVerletRope(
  state: VerletRopeState,
  src: ConnectionPoint,
  dst: ConnectionPoint,
  ties: readonly VeinWireTie[],
  dtMs = 16.67,
  options: VerletRopeOptions = {},
): VerletRopeState {
  const pts = state.points;
  const n = pts.length;
  if (n < 2) return state;

  const dtSec = Math.max(0.001, Math.min(0.033, dtMs * 0.001));
  const gravity = options.gravity ?? 980;
  const damping = options.damping ?? 0.985;
  const slack = options.slack ?? 1.14;
  const iterations = options.iterations ?? 6;

  const chord = Math.hypot(dst.x - src.x, dst.y - src.y);
  state.restLen = Math.max(4, (chord * slack) / (n - 1));

  // Verlet integration for interior links
  const gravStep = gravity * dtSec * dtSec;
  for (let i = 1; i < n - 1; i++) {
    const p = pts[i]!;
    const vx = (p.x - p.prevX) * damping;
    const vy = (p.y - p.prevY) * damping;
    p.prevX = p.x;
    p.prevY = p.y;
    p.x += vx;
    p.y += vy + gravStep;
  }

  // Locate active cinch ties bound to this edge
  const activeTies: VeinWireTie[] = [];
  for (const tie of ties) {
    if (tie.edgeIds.includes(state.edgeId)) {
      activeTies.push(tie);
    }
  }

  const midIdx = Math.floor(n / 2);

  // Relax distance + endpoint + tie collar constraints
  for (let iter = 0; iter < iterations; iter++) {
    const first = pts[0]!;
    const last = pts[n - 1]!;
    first.x = src.x;
    first.y = src.y;
    last.x = dst.x;
    last.y = dst.y;

    for (let t = 0; t < activeTies.length; t++) {
      const tie = activeTies[t]!;
      const anchorIdx =
        activeTies.length === 1
          ? midIdx
          : Math.max(1, Math.min(n - 2, Math.round(((t + 1) / (activeTies.length + 1)) * (n - 1))));
      const ap = pts[anchorIdx]!;
      ap.x = tie.x;
      ap.y = tie.y;
      ap.prevX = tie.x;
      ap.prevY = tie.y;
    }

    for (let i = 0; i < n - 1; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 1e-5) continue;
      const diff = (dist - state.restLen) / dist;
      const pinA = i === 0;
      const pinB = i + 1 === n - 1;
      if (pinA && !pinB) {
        b.x -= dx * diff;
        b.y -= dy * diff;
      } else if (!pinA && pinB) {
        a.x += dx * diff;
        a.y += dy * diff;
      } else if (!pinA && !pinB) {
        const half = diff * 0.5;
        a.x += dx * half;
        a.y += dy * half;
        b.x -= dx * half;
        b.y -= dy * half;
      }
    }
  }

  // Final hard clamp on endpoints & ties
  pts[0]!.x = src.x;
  pts[0]!.y = src.y;
  pts[n - 1]!.x = dst.x;
  pts[n - 1]!.y = dst.y;
  if (activeTies.length === 1) {
    const tie = activeTies[0]!;
    pts[midIdx]!.x = tie.x;
    pts[midIdx]!.y = tie.y;
  }

  return state;
}

/** Create a stateful `physics-rope` ConnectionDriver tracking per-edge Verlet chains. */
export function createPhysicsRopeDriver(options: VerletRopeOptions = {}): ConnectionDriver & {
  readonly getRopeState: (edgeId: string) => VerletRopeState | undefined;
  readonly reset: () => void;
} {
  const ropes = new Map<string, VerletRopeState>();
  let lastStepDtMs = 16.67;

  return {
    id: "physics-rope",
    animated: true,
    step(ctx: ConnectionDriverContext): void {
      lastStepDtMs = ctx.dtMs > 0 ? ctx.dtMs : 16.67;
    },
    buildPath(
      edge: VeinEdge,
      src: ConnectionPoint,
      dst: ConnectionPoint,
      ctx: ConnectionDriverContext,
    ): ConnectionPathResult {
      let state = ropes.get(edge.id);
      if (state === undefined) {
        state = createVerletRope(edge.id, src, dst, options.segments ?? 12, options.slack ?? 1.14);
        ropes.set(edge.id, state);
        // Settle initial catenary curve cleanly
        for (let k = 0; k < 10; k++) {
          stepVerletRope(state, src, dst, ctx.ties, 16.67, options);
        }
      } else {
        stepVerletRope(state, src, dst, ctx.ties, ctx.dtMs > 0 ? ctx.dtMs : lastStepDtMs, options);
      }
      const d = pointsToSmoothPath(state.points);
      const labelPos = midpointOf(state.points, {
        x: (src.x + dst.x) * 0.5,
        y: (src.y + dst.y) * 0.5,
      });
      return {
        d,
        labelPos,
        controlPoints: state.points.map((p) => ({ x: p.x, y: p.y })),
      };
    },
    strokeWidth(edge: VeinEdge): number {
      return edge.selected ? 2.6 : 2.0;
    },
    getRopeState(edgeId: string): VerletRopeState | undefined {
      return ropes.get(edgeId);
    },
    reset(): void {
      ropes.clear();
    },
  };
}

export const physicsRopeDriver: ConnectionDriver = createPhysicsRopeDriver();

// ============================================================================
// 4. Procedural Organic Growing Vine / Calligraphic Tendril (`organic-vine`)
// ============================================================================

export function evalOrganicVine(
  edgeId: string,
  src: ConnectionPoint,
  dst: ConnectionPoint,
  progress = 1,
  samples = 24,
): readonly ConnectionPoint[] {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 1));
  if (clamped <= 0) {
    return [{ x: src.x, y: src.y }];
  }
  const dx = dst.x - src.x;
  const dy = dst.y - src.y;
  const chord = Math.max(1, Math.hypot(dx, dy));
  const nx = -dy / chord;
  const ny = dx / chord;

  const seed = hashString(edgeId);
  const phase = ((seed & 0xff) / 255) * Math.PI * 2;
  const dir = (seed & 1) === 0 ? 1 : -1;
  const amp = Math.min(44, chord * 0.14) * dir;
  const curlAmp = Math.min(14, chord * 0.045);

  const count = Math.max(2, Math.round(samples * clamped));
  const pts: ConnectionPoint[] = [];
  for (let i = 0; i <= count; i++) {
    const t = (i / count) * clamped;
    const envelope = Math.sin(t * Math.PI);
    const wave =
      Math.sin(t * Math.PI * 2 + phase * 0.35) * amp * 0.65 +
      Math.sin(t * Math.PI * 4.5 + phase) * curlAmp;
    const offset = wave * envelope;
    pts.push({
      x: src.x + dx * t + nx * offset,
      y: src.y + dy * t + ny * offset,
    });
  }
  return pts;
}

export const organicVineDriver: ConnectionDriver = {
  id: "organic-vine",
  animated: true,
  buildPath(
    edge: VeinEdge,
    src: ConnectionPoint,
    dst: ConnectionPoint,
    ctx: ConnectionDriverContext,
  ): ConnectionPathResult {
    const dataProgress =
      typeof edge.data === "object" && edge.data !== null && "progress" in edge.data
        ? Number((edge.data as { readonly progress?: unknown }).progress)
        : undefined;
    const progress =
      dataProgress !== undefined && Number.isFinite(dataProgress)
        ? dataProgress
        : (ctx.progress ?? 1);
    const pts = evalOrganicVine(edge.id, src, dst, progress, 24);
    const d = pointsToSmoothPath(pts);
    const labelPos = midpointOf(pts, { x: (src.x + dst.x) * 0.5, y: (src.y + dst.y) * 0.5 });
    return {
      d,
      labelPos,
      controlPoints: pts,
      strokeWidth: 1.4 + 1.1 * Math.sin(Math.max(0.1, Math.min(1, progress)) * Math.PI * 0.5),
    };
  },
  strokeWidth(edge: VeinEdge): number {
    return edge.selected ? 2.8 : 2.1;
  },
};

// ============================================================================
// 5. Freehand Art-Draw Chord-Relative `(u, v, width)` Encoder & Deformer
// ============================================================================

/**
 * Encode a freehand world-space stroke into chord-relative `(u, v, width)` coordinates
 * so moving either node preserves and smoothly deforms the artist's drawn curve.
 */
export function encodeArtStroke(
  worldPoints: readonly { readonly x: number; readonly y: number; readonly width?: number }[],
  src: ConnectionPoint,
  dst: ConnectionPoint,
): readonly ArtStrokePoint[] {
  if (worldPoints.length === 0) {
    return [];
  }
  const cx = dst.x - src.x;
  const cy = dst.y - src.y;
  const len = Math.max(1e-4, Math.hypot(cx, cy));
  const tx = cx / len;
  const ty = cy / len;
  const nx = -ty;
  const ny = tx;

  const out: ArtStrokePoint[] = [];
  for (let i = 0; i < worldPoints.length; i++) {
    const p = worldPoints[i]!;
    const rx = p.x - src.x;
    const ry = p.y - src.y;
    const u = (rx * tx + ry * ty) / len;
    const v = (rx * nx + ry * ny) / len;
    const width =
      p.width !== undefined && Number.isFinite(p.width) && p.width > 0 ? p.width : 2.2;
    out.push({ u, v, width });
  }
  return out;
}

/**
 * Reconstruct world-space stroke points from chord-relative `(u, v, width)` samples
 * for any moved/rotated/stretched `(src, dst)` endpoints.
 */
export function evalArtStroke(
  stroke: readonly ArtStrokePoint[],
  src: ConnectionPoint,
  dst: ConnectionPoint,
): readonly WorldStrokePoint[] {
  if (stroke.length === 0) {
    return [
      { x: src.x, y: src.y, width: 2.0 },
      { x: dst.x, y: dst.y, width: 2.0 },
    ];
  }
  const cx = dst.x - src.x;
  const cy = dst.y - src.y;
  const len = Math.max(1e-4, Math.hypot(cx, cy));
  const nx = -cy / len;
  const ny = cx / len;

  const out: WorldStrokePoint[] = [];
  for (let i = 0; i < stroke.length; i++) {
    const pt = stroke[i]!;
    out.push({
      x: src.x + pt.u * cx + pt.v * len * nx,
      y: src.y + pt.u * cy + pt.v * len * ny,
      width: pt.width,
    });
  }
  return out;
}

const DEFAULT_ART_FLOURISH: readonly ArtStrokePoint[] = [
  { u: 0.0, v: 0.0, width: 1.6 },
  { u: 0.22, v: -0.14, width: 2.8 },
  { u: 0.5, v: 0.04, width: 2.2 },
  { u: 0.78, v: 0.14, width: 2.9 },
  { u: 1.0, v: 0.0, width: 1.5 },
];

function extractArtStroke(edge: VeinEdge): readonly ArtStrokePoint[] {
  if (typeof edge.data === "object" && edge.data !== null && "artStroke" in edge.data) {
    const raw = (edge.data as { readonly artStroke?: unknown }).artStroke;
    if (Array.isArray(raw) && raw.length >= 2) {
      return raw as readonly ArtStrokePoint[];
    }
  }
  return DEFAULT_ART_FLOURISH;
}

export const artDrawDriver: ConnectionDriver = {
  id: "art-draw",
  buildPath(
    edge: VeinEdge,
    src: ConnectionPoint,
    dst: ConnectionPoint,
  ): ConnectionPathResult {
    const stroke = extractArtStroke(edge);
    const worldPts = evalArtStroke(stroke, src, dst);
    const d = pointsToSmoothPath(worldPts);
    let widthSum = 0;
    for (const p of worldPts) widthSum += p.width;
    const avgWidth = worldPts.length > 0 ? widthSum / worldPts.length : 2.2;
    return {
      d,
      labelPos: midpointOf(worldPts, { x: (src.x + dst.x) * 0.5, y: (src.y + dst.y) * 0.5 }),
      controlPoints: worldPts.map((p) => ({ x: p.x, y: p.y })),
      strokeWidth: avgWidth,
    };
  },
  strokeWidth(edge: VeinEdge): number {
    const stroke = extractArtStroke(edge);
    if (stroke.length === 0) return edge.selected ? 2.8 : 2.2;
    let sum = 0;
    for (const p of stroke) sum += p.width;
    return sum / stroke.length;
  },
};

// ============================================================================
// Decoupled Connection Driver Registry
// ============================================================================

export const DEFAULT_CONNECTION_DRIVERS: ConnectionDriverRegistry = {
  bezier: bezierDriver,
  "round-taxi": roundTaxiDriver,
  "physics-rope": physicsRopeDriver,
  "organic-vine": organicVineDriver,
  "art-draw": artDrawDriver,
};

export function createConnectionRegistry(
  custom?: Readonly<Record<string, ConnectionDriver>>,
): ConnectionDriverRegistry {
  if (custom === undefined) {
    return DEFAULT_CONNECTION_DRIVERS;
  }
  return { ...DEFAULT_CONNECTION_DRIVERS, ...custom };
}

export function resolveConnectionDriver(
  edge: VeinEdge,
  registry: ConnectionDriverRegistry,
  fallbackId = "bezier",
): ConnectionDriver {
  if (typeof edge.data === "object" && edge.data !== null) {
    const rec = edge.data as { readonly driver?: unknown; readonly connectionType?: unknown };
    if (typeof rec.driver === "string" && rec.driver in registry) {
      return registry[rec.driver]!;
    }
    if (typeof rec.connectionType === "string" && rec.connectionType in registry) {
      return registry[rec.connectionType]!;
    }
  }
  return registry[fallbackId] ?? bezierDriver;
}
