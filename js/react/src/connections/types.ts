// Decoupled ConnectionDriver architecture: wires are pluggable strategies independent of nodes.

import type { VeinEdge, VeinViewport } from "../../../core/dist/index.js";

export interface ConnectionPoint {
  readonly x: number;
  readonly y: number;
}

/** Movable cinch collar gathering multiple physics-rope wires to `(x, y)`. */
export interface VeinWireTie {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly edgeIds: readonly string[];
}

/** Freehand stroke point encoded in chord-relative `(u, v)` coordinates with calligraphic width. */
export interface ArtStrokePoint {
  readonly u: number;
  readonly v: number;
  readonly width: number;
}

export interface WorldStrokePoint {
  readonly x: number;
  readonly y: number;
  readonly width: number;
}

export interface ConnectionDriverContext {
  readonly viewport: VeinViewport;
  readonly timeMs: number;
  readonly dtMs: number;
  readonly ties: readonly VeinWireTie[];
  readonly progress?: number;
}

export interface ConnectionPathResult {
  readonly d: string;
  readonly labelPos: ConnectionPoint;
  readonly controlPoints?: readonly ConnectionPoint[];
  readonly strokeWidth?: number;
}

export interface ConnectionDriver {
  readonly id: string;
  readonly animated?: boolean;
  step?(ctx: ConnectionDriverContext): void;
  buildPath(
    edge: VeinEdge,
    src: ConnectionPoint,
    dst: ConnectionPoint,
    ctx: ConnectionDriverContext,
  ): ConnectionPathResult;
  strokeWidth?(edge: VeinEdge, ctx: ConnectionDriverContext): number;
}

export type ConnectionDriverRegistry = Readonly<Record<string, ConnectionDriver>>;

export interface VerletRopeNode {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
}

export interface VerletRopeState {
  readonly edgeId: string;
  readonly points: VerletRopeNode[];
  restLen: number;
}
