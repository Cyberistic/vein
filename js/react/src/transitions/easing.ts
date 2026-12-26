// Manim rate functions, topological stagger math, and analytical critically-damped 1D spring.

import { VEIN_RATE_FUNCS, type Spring1DState, type VeinRateFunc } from "./types.ts";

export { VEIN_RATE_FUNCS };

export function clamp01(t: number): number {
  if (!Number.isFinite(t) || t <= 0) return 0;
  if (t >= 1) return 1;
  return t;
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

/** Exact Manim sigmoid-normalized smooth curve: f(0)=0, f(0.5)=0.5, f(1)=1, C-infinity monotonic. */
export function manimSmooth(t: number, inflection = 10): number {
  const u = clamp01(t);
  if (u === 0) return 0;
  if (u === 0.5) return 0.5;
  if (u === 1) return 1;
  const k = Math.max(0.5, Number.isFinite(inflection) ? inflection : 10);
  const lo = sigmoid(-0.5 * k);
  const hi = sigmoid(0.5 * k);
  return (sigmoid(k * (u - 0.5)) - lo) / (hi - lo);
}

/** Smoothly accelerates into the end (Manim `rush_into`). */
export function rushInto(t: number): number {
  const u = clamp01(t);
  if (u === 0) return 0;
  if (u === 1) return 1;
  return 2 * manimSmooth(0.5 * u);
}

/** Smoothly decelerates from the start (Manim `rush_from`). */
export function rushFrom(t: number): number {
  const u = clamp01(t);
  if (u === 0) return 0;
  if (u === 1) return 1;
  return 2 * manimSmooth(0.5 * (u + 1)) - 1;
}

/** Smoothly rises 0 -> 1 at t=0.5 then returns 1 -> 0 at t=1 (Manim `there_and_back`). */
export function thereAndBack(t: number): number {
  const u = clamp01(t);
  if (u === 0 || u === 1) return 0;
  if (u === 0.5) return 1;
  return u < 0.5 ? manimSmooth(2 * u) : manimSmooth(2 * (1 - u));
}

/** Two-stage smooth inflection pausing gently around t=0.5 (Manim `double_smooth`). */
export function doubleSmooth(t: number): number {
  const u = clamp01(t);
  if (u === 0) return 0;
  if (u === 0.5) return 0.5;
  if (u === 1) return 1;
  return u < 0.5 ? 0.5 * manimSmooth(2 * u) : 0.5 * (1 + manimSmooth(2 * u - 1));
}

/** Evaluate any named `VeinRateFunc` at `t` in `[0, 1]`. */
export function evalRateFunc(func: VeinRateFunc, t: number): number {
  switch (func) {
    case "linear":
      return clamp01(t);
    case "manim-smooth":
      return manimSmooth(t);
    case "rush-into":
      return rushInto(t);
    case "rush-from":
      return rushFrom(t);
    case "there-and-back":
      return thereAndBack(t);
    case "double-smooth":
      return doubleSmooth(t);
  }
}

/**
 * Compute staggered local progress in `[0, 1]` for item `index` of `total`
 * with stagger lag window `stagger` in `[0, 0.85]`.
 * Item 0 starts at globalT=0; the last item finishes cleanly at globalT=1.
 */
export function staggeredProgress(
  globalT: number,
  index: number,
  total: number,
  stagger = 0.35,
): number {
  const g = clamp01(globalT);
  if (total <= 1 || stagger <= 0) return g;
  const lag = Math.max(0, Math.min(0.85, Number.isFinite(stagger) ? stagger : 0));
  const clampedIdx = Math.max(0, Math.min(total - 1, index));
  const start = (clampedIdx / (total - 1)) * lag;
  const span = Math.max(1e-4, 1 - lag);
  return clamp01((g - start) / span);
}

/**
 * Exact analytical critically-damped (zeta = 1) 1D spring step.
 * Unconditionally stable for any non-negative `dtSec`, zero overshoot, exact convergence to `target`.
 */
export function stepSpring1D(
  state: Spring1DState,
  target: number,
  dtSec: number,
  omega = 12,
): Spring1DState {
  const safeTarget = Number.isFinite(target) ? target : 0;
  const safeVal = Number.isFinite(state.value) ? state.value : safeTarget;
  const safeVel = Number.isFinite(state.velocity) ? state.velocity : 0;
  if (!Number.isFinite(dtSec) || dtSec <= 0) {
    return { value: safeVal, velocity: safeVel };
  }
  const w = Math.max(0.1, Number.isFinite(omega) ? omega : 12);
  const x0 = safeVal - safeTarget;
  const v0 = safeVel;
  const e = Math.exp(-w * dtSec);
  const c2 = v0 + w * x0;
  const nextValue = safeTarget + (x0 + c2 * dtSec) * e;
  const nextVelocity = (v0 - w * c2 * dtSec) * e;
  return { value: nextValue, velocity: nextVelocity };
}

export const stepSpring = stepSpring1D;
