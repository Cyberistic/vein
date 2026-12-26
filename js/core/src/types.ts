// Core headless graph, viewport, stats, and zero-copy DrawListView types.
// Zero runtime dependencies; zero Effect dependency; zero `any`.

import { NODE_INSTANCE_WORDS } from "../../wasm/dist/index.js";

export const NODE_FLAG_PROXY = 1 as const;
export const NODE_FLAG_SELECTED = 2 as const;
export const NODE_FLAG_FOCUSED = 4 as const;
export const NODE_FLAG_HOVERED = 8 as const;

export type VeinErrorCode =
  | "ENGINE_DISPOSED"
  | "INVALID_ARG"
  | "LOAD_FAILED"
  | "INVALID_NODE"
  | "INVALID_EDGE";

/** Programmer/configuration error with mandatory `vein:` prefix and typed code. */
export class VeinError extends Error {
  readonly code: VeinErrorCode;

  constructor(code: VeinErrorCode, detail: string, options?: ErrorOptions) {
    super(detail.startsWith("vein:") ? detail : `vein: ${detail}`, options);
    this.name = "VeinError";
    this.code = code;
  }
}

export interface VeinPoint {
  readonly x: number;
  readonly y: number;
}

/** Terminal arrowhead glyph kind (curve-chord rotated around tip). */
export type VeinArrowheadKind = "none" | "arrow" | "triangle" | "diamond" | "dot" | "bar";

/** High-level edge directionality controlling start/end arrowheads. */
export type VeinEdgeDirection = "directed" | "undirected" | "bidirectional" | "reverse";

/** Explicit typed input, output, or bidirectional port socket on a `VeinNode`. */
export interface VeinPortSpec {
  readonly id: string;
  readonly label?: string;
  readonly direction: "in" | "out" | "inout";
  readonly color?: string;
  /** Optional KiCad-style global net tag name attached to this port. */
  readonly tag?: string;
  /** Optional explicit KiCad tag role (`"bidirectional"` renders a double-pointed `◂ TAG ▸` bus flag). */
  readonly tagRole?: "output" | "input" | "bidirectional";
}

/** Standalone or port-bound KiCad-style wireless net tag portal. */
export interface VeinTagPortal {
  readonly id: string;
  readonly nodeId: string;
  readonly portId?: string;
  readonly role: "output" | "input" | "bidirectional";
  readonly tag: string;
  readonly color?: string;
}

export interface VeinNode<TData = Record<string, unknown>> {
  readonly id: string;
  readonly type?: string;
  readonly position: VeinPoint;
  readonly width?: number;
  readonly height?: number;
  readonly data: TData;
  readonly inputs?: readonly VeinPortSpec[];
  readonly outputs?: readonly VeinPortSpec[];
  readonly selected?: boolean;
  readonly dragging?: boolean;
  readonly zIndex?: number;
  readonly fillRgba?: number;
  readonly borderRgba?: number;
}

export interface VeinEdge<TData = Record<string, unknown>> {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  readonly sourceHandle?: string | null;
  readonly targetHandle?: string | null;
  readonly label?: string;
  readonly animated?: boolean;
  readonly selected?: boolean;
  readonly direction?: VeinEdgeDirection;
  readonly arrowheadStart?: VeinArrowheadKind;
  readonly arrowheadEnd?: VeinArrowheadKind;
  /** Optional KiCad-style net tag associated with this edge. */
  readonly tag?: string;
  readonly data?: TData;
}

export type VeinNodeChange =
  | {
      readonly type: "position";
      readonly id: string;
      readonly position: VeinPoint;
      readonly dragging: boolean;
    }
  | {
      readonly type: "select";
      readonly id: string;
      readonly selected: boolean;
    }
  | {
      readonly type: "remove";
      readonly id: string;
    };

export type VeinEdgeChange =
  | {
      readonly type: "select";
      readonly id: string;
      readonly selected: boolean;
    }
  | {
      readonly type: "remove";
      readonly id: string;
    };

export interface VeinConnection {
  readonly source: string;
  readonly target: string;
  readonly sourceHandle: string | null;
  readonly targetHandle: string | null;
}

export interface VeinViewport {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
  readonly width: number;
  readonly height: number;
  readonly dpr?: number;
}

export interface VeinStats {
  readonly abiVersion: number;
  readonly layoutHash: bigint;
  readonly frameSeq: bigint;
  readonly nodeCount: number;
  readonly edgeCount: number;
  readonly busCount: number;
  readonly labelCount: number;
  readonly totalLogicalNodes: number;
  readonly clusterCount: number;
  readonly wasmMemoryBytes: number;
  readonly lastFrameMs: number;
}

/**
 * Shared zero-copy display-list contract consumed by Canvas2D, WebGL2, WebGPU, and React adapters.
 * Every node record occupies `strideWords` (13) 32-bit words (52 bytes), matching Blood's `@repr(C) NodeInstance`.
 */
export interface DrawListView {
  readonly strideWords: number;
  readonly nodeCount: number;
  readonly nodesF32: Float32Array;
  readonly nodesU32: Uint32Array;
  readonly busCount: number;
  readonly labelCount: number;
  readonly frameSeq: bigint;
  readonly totalLogicalNodes: number;
  readonly isZeroCopyWasm: boolean;
}

export interface PackedNodeInstance {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly zElevation: number;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly cornerRadius: number;
  readonly fillRgba: number;
  readonly borderRgba: number;
  readonly flags: number;
  readonly lodAlpha: number;
  readonly nodeKey: number;
}

export type VeinWasmSource = BufferSource | WebAssembly.Module | Response | URL | string;

/** Read a single packed `NodeInstance` from a `DrawListView` with bounds checking. */
export function readNodeInstance(view: DrawListView, index: number): PackedNodeInstance {
  if (!Number.isInteger(index) || index < 0 || index >= view.nodeCount) {
    throw new VeinError(
      "INVALID_ARG",
      `readNodeInstance index=${index} out of bounds for nodeCount=${view.nodeCount}`,
    );
  }
  const base = index * view.strideWords;
  const f = view.nodesF32;
  const u = view.nodesU32;
  return {
    x: f[base] ?? 0,
    y: f[base + 1] ?? 0,
    w: f[base + 2] ?? 0,
    h: f[base + 3] ?? 0,
    zElevation: f[base + 4] ?? 0,
    tiltX: f[base + 5] ?? 0,
    tiltY: f[base + 6] ?? 0,
    cornerRadius: f[base + 7] ?? 0,
    fillRgba: u[base + 8] ?? 0,
    borderRgba: u[base + 9] ?? 0,
    flags: u[base + 10] ?? 0,
    lodAlpha: f[base + 11] ?? 1,
    nodeKey: u[base + 12] ?? 0,
  };
}

const DEFAULT_NODE_W = 180;
const DEFAULT_NODE_H = 68;
const DEFAULT_FILL_RGBA = 0x1e03_08ff;
const DEFAULT_BORDER_RGBA = 0xdc1f_3aff;
const SELECTED_BORDER_RGBA = 0xf75c_40ff;

/**
 * Pack user graph `VeinNode[]` into the identical 13-word `NodeInstance` `DrawListView` binary layout
 * so Canvas2D / WebGL2 / WebGPU renderers consume one contract for both user graphs and Blood LOD cuts.
 */
export function packNodesToDrawList<TData>(
  nodes: readonly VeinNode<TData>[],
  viewport: VeinViewport,
  options: {
    readonly selectedIds?: ReadonlySet<string>;
    readonly hoveredId?: string | null;
    readonly mode?: "2d" | "3d";
    readonly frameSeq?: bigint;
  } = {},
): DrawListView {
  const count = nodes.length;
  const buf = new ArrayBuffer(count * NODE_INSTANCE_WORDS * 4);
  const f32 = new Float32Array(buf);
  const u32 = new Uint32Array(buf);
  const is3d = options.mode === "3d";
  const selectedIds = options.selectedIds;
  const hoveredId = options.hoveredId ?? null;

  for (let i = 0; i < count; i++) {
    const node = nodes[i];
    if (node === undefined) {
      continue;
    }
    const base = i * NODE_INSTANCE_WORDS;
    const w = node.width ?? DEFAULT_NODE_W;
    const h = node.height ?? DEFAULT_NODE_H;
    const sx = node.position.x * viewport.zoom + viewport.x;
    const sy = node.position.y * viewport.zoom + viewport.y;
    const sw = w * viewport.zoom;
    const sh = h * viewport.zoom;
    const isSelected = Boolean(node.selected || selectedIds?.has(node.id));
    const isHovered = hoveredId === node.id;

    let flags = 0;
    if (isSelected) flags |= NODE_FLAG_SELECTED;
    if (isHovered) flags |= NODE_FLAG_HOVERED;

    f32[base] = sx;
    f32[base + 1] = sy;
    f32[base + 2] = sw;
    f32[base + 3] = sh;
    f32[base + 4] = is3d ? (node.zIndex ?? 0) * 6 + (isSelected ? 14 : isHovered ? 8 : 4) : 0;
    f32[base + 5] = is3d ? 0.14 : 0;
    f32[base + 6] = is3d ? -0.18 : 0;
    f32[base + 7] = Math.min(8 * viewport.zoom, Math.min(sw, sh) * 0.25);
    u32[base + 8] = (node.fillRgba ?? DEFAULT_FILL_RGBA) >>> 0;
    u32[base + 9] = (node.borderRgba ?? (isSelected ? SELECTED_BORDER_RGBA : DEFAULT_BORDER_RGBA)) >>> 0;
    u32[base + 10] = flags >>> 0;
    f32[base + 11] = 1.0;
    u32[base + 12] = i >>> 0;
  }

  return {
    strideWords: NODE_INSTANCE_WORDS,
    nodeCount: count,
    nodesF32: f32,
    nodesU32: u32,
    busCount: 0,
    labelCount: count,
    frameSeq: options.frameSeq ?? 1n,
    totalLogicalNodes: count,
    isZeroCopyWasm: false,
  };
}
