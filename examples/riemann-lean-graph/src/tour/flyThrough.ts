// Camera framing, van Wijk & Nuij (2003) smooth hyperbolic flight between wired Lean 4 nodes,
// and rapid topological traversal visiting EVERY SINGLE ONE of the 175,557 nodes at readable card scale!

import { COL_STEP, getSpineCenterY, type DagLayout } from "../data/dagLayout.ts";

export type TourSpeed = 1 | 5 | 25 | 100;

export const MIN_SPAN_W = 760;
export const MAX_SPAN_W = 138000;
export const OVERVIEW_SPAN_W = 112000;

/**
 * Spine-invariant vertical spread factor in [0.030, 1.0]:
 * - At card zoom (spanW <= 6000): exact 1.0 (zero card distortion, zero overlap).
 * - At full-graph overview (spanW >= 108000): 0.030 so all 175,557 nodes & 909,821 edges
 *   fill a breathtaking 16:9 widescreen proof funnel anchored on the invariant critical spine.
 */
export function computeYSpread(spanW: number): number {
  if (spanW <= 6000) return 1.0;
  const t = Math.max(0, Math.min(1, Math.log(spanW / 6000) / Math.log(108000 / 6000)));
  const s = t * t * (3 - 2 * t);
  return Math.pow(0.030, s);
}

export interface CameraState {
  /** World-space focal center X. */
  cx: number;
  /** World-space focal center Y. */
  cy: number;
  /** Visible world width across the viewport (smaller = closer magnification). */
  spanW: number;
}

/** Nodes visited per second along layout.topoOrder[0 .. 175556] for each speed preset. */
export const SPEED_NODES_PER_SEC: Record<TourSpeed, number> = {
  1: 1.4,
  5: 12,
  25: 180,
  100: 2400,
};

/** Smooth Manim quintic sigmoid easing. */
export function manimSmooth(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * c * (c * (c * 6 - 15) + 10);
}

/**
 * van Wijk & Nuij (2003) optimal hyperbolic zoom-and-pan interpolation
 * between two camera views `(cx0, cy0, w0) -> (cx1, cy1, w1)` at normalized progress `t in [0, 1]`.
 */
export function interpolateVanWijk(a: CameraState, b: CameraState, t: number): CameraState {
  const s = manimSmooth(t);
  const rho = 1.38;
  const u1 = Math.hypot(b.cx - a.cx, b.cy - a.cy);
  const w0 = Math.max(400, a.spanW);
  const w1 = Math.max(400, b.spanW);

  if (u1 < 1e-2) {
    return {
      cx: a.cx + (b.cx - a.cx) * s,
      cy: a.cy + (b.cy - a.cy) * s,
      spanW: w0 * Math.pow(w1 / w0, s),
    };
  }

  const rho2 = rho * rho;
  const b0 = (w1 * w1 - w0 * w0 + rho2 * rho2 * u1 * u1) / (2 * w0 * rho2 * u1);
  const b1 = (w1 * w1 - w0 * w0 - rho2 * rho2 * u1 * u1) / (2 * w1 * rho2 * u1);
  const r0 = Math.log(-b0 + Math.sqrt(b0 * b0 + 1));
  const r1 = Math.log(-b1 + Math.sqrt(b1 * b1 + 1));
  const S = (r1 - r0) / rho;

  if (!Number.isFinite(S) || Math.abs(S) < 1e-4) {
    return {
      cx: a.cx + (b.cx - a.cx) * s,
      cy: a.cy + (b.cy - a.cy) * s,
      spanW: w0 * Math.pow(w1 / w0, s),
    };
  }

  const tau = s * S;
  const coshR0 = Math.cosh(r0);
  const sinhR0 = Math.sinh(r0);
  const u = (w0 / rho2) * (coshR0 * Math.tanh(rho * tau + r0) - sinhR0);
  const w = w0 * (coshR0 / Math.cosh(rho * tau + r0));
  const frac = Math.max(0, Math.min(1, u / u1));

  return {
    cx: a.cx + (b.cx - a.cx) * frac,
    cy: a.cy + (b.cy - a.cy) * frac,
    spanW: Math.max(MIN_SPAN_W, Math.min(MAX_SPAN_W, w)),
  };
}

/**
 * Monotonic exponential zoom dive (scale-matched pan): zooms straight into `b` without
 * pulling back first and without end-of-dive whip, keeping the destination smoothly framed!
 */
export function interpolateDirectDive(a: CameraState, b: CameraState, t: number): CameraState {
  const s = manimSmooth(t);
  const w0 = Math.max(MIN_SPAN_W, a.spanW);
  const w1 = Math.max(MIN_SPAN_W, b.spanW);
  const spanW = w0 * Math.pow(w1 / w0, s);
  const panFrac = Math.abs(w0 - w1) > 1e-3 ? (w0 - spanW) / (w0 - w1) : s;
  return {
    cx: a.cx + (b.cx - a.cx) * panFrac,
    cy: a.cy + (b.cy - a.cy) * panFrac,
    spanW,
  };
}

/**
 * Full-graph establishing camera framing ALL 175,557 Lean 4 nodes & 909,821 import edges
 * across depths d=0..203 inside a 16:9 widescreen composition with generous breathing room.
 */
export function getFullGraphOverviewCamera(
  layout: DagLayout,
  spanW = OVERVIEW_SPAN_W,
): CameraState {
  const maxX = layout.maxDepth * COL_STEP + 398;
  const apexY = getSpineCenterY(layout.maxDepth);
  return {
    cx: maxX * 0.50,
    cy: apexY * 0.34,
    spanW,
  };
}

/**
 * Default establishing hero framing: captures ALL 8 culminating real Lean 4 theorem cards
 * (`d197 GaloisRepresentationsOfThetaLift` -> `d198 RowSrc` -> `d199 {MainConclusion, CorGKOf}`
 * -> `d200 allChi` -> `d201 MainTheoremsCritical` -> `d202 MainTheoremsAll` -> radiant `d203 riemannHypothesis`)
 * rising diagonally across ~75% of the viewport height with zero edge clipping!
 */
export function getApexHeroCamera(layout: DagLayout): CameraState {
  const apexId = layout.mainRhNodeId;
  const apexRight = layout.cardX[apexId]! + layout.cardW[apexId]!;
  const apexMidY = layout.cardY[apexId]! + layout.cardH[apexId]! * 0.5;
  return {
    cx: apexRight - COL_STEP * 3.24,
    cy: apexMidY + 575,
    spanW: 3440,
  };
}

/** Focus camera dead-center on any Lean 4 node card with its incoming upstream wires clearly framed. */
export function getNodeFocusCamera(
  layout: DagLayout,
  nodeId: number,
  spanW = 1980,
): CameraState {
  const cx = layout.cardX[nodeId]! + layout.cardW[nodeId]! * 0.5 - 40;
  const cy = layout.cardY[nodeId]! + layout.cardH[nodeId]! * 0.5;
  return { cx, cy, spanW };
}

/** Critically damped smooth camera tracking keeping the actively visited node strongly centered. */
export function stepFlyCamera(
  current: CameraState,
  target: CameraState,
  dtSec: number,
  speed: TourSpeed,
): CameraState {
  const responsiveness = speed >= 25 ? 20.0 : speed >= 5 ? 16.0 : 12.0;
  const k = 1 - Math.exp(-responsiveness * dtSec);
  return {
    cx: current.cx + (target.cx - current.cx) * k,
    cy: current.cy + (target.cy - current.cy) * k,
    spanW: current.spanW + (target.spanW - current.spanW) * k,
  };
}
