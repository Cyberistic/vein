// Core types for the @vein/react Transition Engine (rate funcs, springs, van Wijk camera flights, morphs).

import type { VeinNode } from "../../../core/dist/index.js";

export const VEIN_RATE_FUNCS = [
  "linear",
  "manim-smooth",
  "rush-into",
  "rush-from",
  "there-and-back",
  "double-smooth",
] as const;

export type VeinRateFunc = (typeof VEIN_RATE_FUNCS)[number];

export interface Spring1DState {
  readonly value: number;
  readonly velocity: number;
}

export interface CameraView {
  readonly cx: number;
  readonly cy: number;
  readonly width: number;
}

export type CameraFlightKind = "pure-zoom" | "pure-pan" | "hyperbolic";

export interface CameraFlightPlan {
  readonly from: CameraView;
  readonly to: CameraView;
  readonly rho: number;
  readonly kind: CameraFlightKind;
  readonly totalS: number;
  readonly u1: number;
  readonly r0: number;
  readonly r1: number;
}

export interface TransitionPoint {
  readonly x: number;
  readonly y: number;
}

export interface InterpolateNodesOptions {
  readonly rateFunc?: VeinRateFunc;
  readonly stagger?: number;
  readonly ranks?: ReadonlyMap<string, number>;
}

export interface TransitionedNode<TData = Record<string, unknown>> extends VeinNode<TData> {
  readonly transitionOpacity?: number;
}

export interface VeinTransitionConfig {
  readonly enabled?: boolean;
  readonly durationMs?: number;
  readonly rateFunc?: VeinRateFunc;
  readonly stagger?: number;
  readonly ranks?: ReadonlyMap<string, number>;
}
