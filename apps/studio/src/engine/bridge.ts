// Zero-copy typed-array DrawListView matching packages/render/draw_list.blood & shapes.blood
// plus optional Blood WASM linear-memory bridge seam (packages/abi).

/** Packed NodeInstance stride in 32-bit words (52 B, mirrors packages/render/draw_list.blood). */
export const NODE_STRIDE = 13;
/** Packed EdgeInstance stride in 32-bit words (52 B, mirrors packages/render/draw_list.blood). */
export const EDGE_STRIDE = 13;
/** Packed SimCursor stride in 32-bit words (32 B, mirrors packages/demos/crowd_demo.blood). */
export const CURSOR_STRIDE = 8;

export const NODE_FLAG_PROXY = 1;
export const NODE_FLAG_SELECTED = 2;
export const NODE_FLAG_FOCUSED = 4;
export const NODE_FLAG_HOVERED = 8;
export const NODE_FLAG_GLASS = 16;
export const NODE_FLAG_CRIMSON = 32;

/** Universal node SDF shapes packed losslessly into bits [8..12] of NodeInstance.flags (mirrors shapes.blood). */
export const NodeShape = {
  Rect: 0,
  Circle: 1,
  Diamond: 2,
  Hexagon: 3,
  Pill: 4,
  GateAnd: 5,
  GateOr: 6,
  GateXor: 7,
  GateNot: 8,
  Chip: 9,
} as const;

export type NodeShapeId = (typeof NodeShape)[keyof typeof NodeShape];

export const SHAPE_LIST: readonly { id: NodeShapeId; short: string; label: string }[] = [
  { id: NodeShape.Rect, short: "RECT", label: "Rect" },
  { id: NodeShape.Circle, short: "CIRC", label: "Circle" },
  { id: NodeShape.Diamond, short: "DIAM", label: "Diamond" },
  { id: NodeShape.Hexagon, short: "HEX", label: "Hex" },
  { id: NodeShape.Pill, short: "PILL", label: "Pill" },
  { id: NodeShape.GateAnd, short: "AND", label: "AND" },
  { id: NodeShape.GateOr, short: "OR", label: "OR" },
  { id: NodeShape.GateXor, short: "XOR", label: "XOR" },
  { id: NodeShape.GateNot, short: "NOT", label: "NOT" },
  { id: NodeShape.Chip, short: "CHIP", label: "Chip" },
];

const SHAPE_SHIFT = 8;
const SHAPE_MASK = 0x0f << SHAPE_SHIFT;

export function packShapeFlag(shape: NodeShapeId): number {
  return ((shape & 0x0f) << SHAPE_SHIFT) >>> 0;
}

export function unpackShapeFlag(flags: number): NodeShapeId {
  const raw = (flags >>> SHAPE_SHIFT) & 0x0f;
  return (raw <= 9 ? raw : 0) as NodeShapeId;
}

export function withShapeFlag(flags: number, shape: NodeShapeId): number {
  return ((flags & ~SHAPE_MASK) | packShapeFlag(shape)) >>> 0;
}

export interface FluidImpulse {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly radius: number;
  readonly strength: number;
}

export interface NodeLabelMeta {
  readonly key: number;
  readonly title: string;
  readonly subtitle: string;
  readonly badge: string;
  readonly valueNorm: number; // 0..1 bar fill
  readonly accentHex: string;
  readonly isCompound: boolean;
}

export interface SpatialCellOverlay {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly label: string;
  readonly active: boolean;
}

export interface PinOverlay {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly high: boolean;
  readonly interactive: boolean;
  readonly label: string;
  readonly side: "left" | "right";
}

export interface PolyWireOverlay {
  readonly id: number;
  readonly xs: Float32Array;
  readonly ys: Float32Array;
  readonly count: number;
  readonly high: boolean;
  readonly width: number;
  readonly phase: number;
  readonly pinnedIndices: readonly number[];
}

export type NodeWidgetOverlay =
  | {
      readonly kind: "oscilloscope";
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
      readonly z: number;
      readonly hz: number;
      readonly phase: number;
      readonly high: boolean;
    }
  | {
      readonly kind: "led-matrix";
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
      readonly z: number;
      readonly cols: number;
      readonly rows: number;
      readonly pixels: Uint8Array;
      readonly selectedCell: number;
      readonly flippedMask?: bigint;
      readonly divergedMask?: bigint;
    };

export interface WorldExtent {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface DrawListView {
  readonly nodeCount: number;
  readonly totalLogicalNodes: number;
  readonly nodeF32: Float32Array;
  readonly nodeU32: Uint32Array;
  readonly nodeRect64: Float64Array; // exact f64 (x, y, w, h) per node for zero-wobble 10^12x rebasing
  readonly edgeCount: number;
  readonly edgeF32: Float32Array;
  readonly edgeU32: Uint32Array;
  readonly edgePts64: Float64Array; // exact f64 (p0x..p3y) per edge for zero-wobble 10^12x rebasing
  readonly cursorCount: number;
  readonly cursorF32: Float32Array;
  readonly cursorU32: Uint32Array;
  readonly labels: readonly NodeLabelMeta[];
  readonly cells: readonly SpatialCellOverlay[];
  readonly pins: readonly PinOverlay[];
  readonly polyWires: readonly PolyWireOverlay[];
  readonly widgets: readonly NodeWidgetOverlay[];
  readonly extent: WorldExtent;
}

/** Reusable zero-copy typed-array backing store for a frame's DrawList. */
export class DrawListBuffer {
  private nodeBuf: ArrayBuffer;
  public nodeF32: Float32Array;
  public nodeU32: Uint32Array;
  public nodeRect64: Float64Array;
  public nodeCount = 0;
  public totalLogicalNodes = 0;

  private edgeBuf: ArrayBuffer;
  public edgeF32: Float32Array;
  public edgeU32: Uint32Array;
  public edgePts64: Float64Array;
  public edgeCount = 0;

  private cursorBuf: ArrayBuffer;
  public cursorF32: Float32Array;
  public cursorU32: Uint32Array;
  public cursorCount = 0;

  public labels: NodeLabelMeta[] = [];
  public cells: SpatialCellOverlay[] = [];
  public pins: PinOverlay[] = [];
  public polyWires: PolyWireOverlay[] = [];
  public widgets: NodeWidgetOverlay[] = [];
  public extent: WorldExtent = { minX: -600, minY: -400, maxX: 600, maxY: 400 };

  constructor(nodeCap = 2048, edgeCap = 4096, cursorCap = 2500) {
    this.nodeBuf = new ArrayBuffer(nodeCap * NODE_STRIDE * 4);
    this.nodeF32 = new Float32Array(this.nodeBuf);
    this.nodeU32 = new Uint32Array(this.nodeBuf);
    this.nodeRect64 = new Float64Array(nodeCap * 4);

    this.edgeBuf = new ArrayBuffer(edgeCap * EDGE_STRIDE * 4);
    this.edgeF32 = new Float32Array(this.edgeBuf);
    this.edgeU32 = new Uint32Array(this.edgeBuf);
    this.edgePts64 = new Float64Array(edgeCap * 8);

    this.cursorBuf = new ArrayBuffer(cursorCap * CURSOR_STRIDE * 4);
    this.cursorF32 = new Float32Array(this.cursorBuf);
    this.cursorU32 = new Uint32Array(this.cursorBuf);
  }

  public clear(): void {
    this.nodeCount = 0;
    this.totalLogicalNodes = 0;
    this.edgeCount = 0;
    this.cursorCount = 0;
    this.labels.length = 0;
    this.cells.length = 0;
    this.pins.length = 0;
    this.polyWires.length = 0;
    this.widgets.length = 0;
  }

  private ensureNodes(cap: number): void {
    const cur = this.nodeF32.length / NODE_STRIDE;
    if (cap <= cur) return;
    const nextCap = Math.max(cap, cur * 2);
    const nextBuf = new ArrayBuffer(nextCap * NODE_STRIDE * 4);
    new Uint32Array(nextBuf).set(this.nodeU32);
    this.nodeBuf = nextBuf;
    this.nodeF32 = new Float32Array(this.nodeBuf);
    this.nodeU32 = new Uint32Array(this.nodeBuf);
    const next64 = new Float64Array(nextCap * 4);
    next64.set(this.nodeRect64);
    this.nodeRect64 = next64;
  }

  private ensureEdges(cap: number): void {
    const cur = this.edgeF32.length / EDGE_STRIDE;
    if (cap <= cur) return;
    const nextCap = Math.max(cap, cur * 2);
    const nextBuf = new ArrayBuffer(nextCap * EDGE_STRIDE * 4);
    new Uint32Array(nextBuf).set(this.edgeU32);
    this.edgeBuf = nextBuf;
    this.edgeF32 = new Float32Array(this.edgeBuf);
    this.edgeU32 = new Uint32Array(this.edgeBuf);
    const next64 = new Float64Array(nextCap * 8);
    next64.set(this.edgePts64);
    this.edgePts64 = next64;
  }

  public pushNode(
    x: number,
    y: number,
    w: number,
    h: number,
    zElevation: number,
    tiltX: number,
    tiltY: number,
    cornerRadius: number,
    fillRgba: number,
    borderRgba: number,
    flags: number,
    lodAlpha: number,
    nodeKey: number,
    meta?: NodeLabelMeta,
  ): void {
    this.ensureNodes(this.nodeCount + 1);
    const o = this.nodeCount * NODE_STRIDE;
    const o64 = this.nodeCount * 4;
    this.nodeRect64[o64 + 0] = x;
    this.nodeRect64[o64 + 1] = y;
    this.nodeRect64[o64 + 2] = w;
    this.nodeRect64[o64 + 3] = h;
    this.nodeF32[o + 0] = x;
    this.nodeF32[o + 1] = y;
    this.nodeF32[o + 2] = w;
    this.nodeF32[o + 3] = h;
    this.nodeF32[o + 4] = zElevation;
    this.nodeF32[o + 5] = tiltX;
    this.nodeF32[o + 6] = tiltY;
    this.nodeF32[o + 7] = cornerRadius;
    this.nodeU32[o + 8] = fillRgba >>> 0;
    this.nodeU32[o + 9] = borderRgba >>> 0;
    this.nodeU32[o + 10] = flags >>> 0;
    this.nodeF32[o + 11] = lodAlpha;
    this.nodeU32[o + 12] = nodeKey >>> 0;
    this.nodeCount += 1;
    if (meta) this.labels.push(meta);
  }

  public pushEdge(
    p0x: number,
    p0y: number,
    p1x: number,
    p1y: number,
    p2x: number,
    p2y: number,
    p3x: number,
    p3y: number,
    width: number,
    dashPhase: number,
    colorRgba: number,
    signalState: number,
    flags: number,
  ): void {
    this.ensureEdges(this.edgeCount + 1);
    const o = this.edgeCount * EDGE_STRIDE;
    const o64 = this.edgeCount * 8;
    this.edgePts64[o64 + 0] = p0x;
    this.edgePts64[o64 + 1] = p0y;
    this.edgePts64[o64 + 2] = p1x;
    this.edgePts64[o64 + 3] = p1y;
    this.edgePts64[o64 + 4] = p2x;
    this.edgePts64[o64 + 5] = p2y;
    this.edgePts64[o64 + 6] = p3x;
    this.edgePts64[o64 + 7] = p3y;
    this.edgeF32[o + 0] = p0x;
    this.edgeF32[o + 1] = p0y;
    this.edgeF32[o + 2] = p1x;
    this.edgeF32[o + 3] = p1y;
    this.edgeF32[o + 4] = p2x;
    this.edgeF32[o + 5] = p2y;
    this.edgeF32[o + 6] = p3x;
    this.edgeF32[o + 7] = p3y;
    this.edgeF32[o + 8] = width;
    this.edgeF32[o + 9] = dashPhase;
    this.edgeU32[o + 10] = colorRgba >>> 0;
    this.edgeU32[o + 11] = signalState >>> 0;
    this.edgeU32[o + 12] = flags >>> 0;
    this.edgeCount += 1;
  }

  public pushCursor(
    x: number,
    y: number,
    vx: number,
    vy: number,
    colorRgba: number,
    editorId: number,
    targetNode: number,
    activity: number,
  ): void {
    const cap = this.cursorF32.length / CURSOR_STRIDE;
    if (this.cursorCount >= cap) return;
    const o = this.cursorCount * CURSOR_STRIDE;
    this.cursorF32[o + 0] = x;
    this.cursorF32[o + 1] = y;
    this.cursorF32[o + 2] = vx;
    this.cursorF32[o + 3] = vy;
    this.cursorU32[o + 4] = colorRgba >>> 0;
    this.cursorU32[o + 5] = editorId >>> 0;
    this.cursorU32[o + 6] = targetNode >>> 0;
    this.cursorU32[o + 7] = activity >>> 0;
    this.cursorCount += 1;
  }

  public view(): DrawListView {
    return {
      nodeCount: this.nodeCount,
      totalLogicalNodes: this.totalLogicalNodes > 0 ? this.totalLogicalNodes : this.nodeCount,
      nodeF32: this.nodeF32,
      nodeU32: this.nodeU32,
      nodeRect64: this.nodeRect64,
      edgeCount: this.edgeCount,
      edgeF32: this.edgeF32,
      edgeU32: this.edgeU32,
      edgePts64: this.edgePts64,
      cursorCount: this.cursorCount,
      cursorF32: this.cursorF32,
      cursorU32: this.cursorU32,
      labels: this.labels,
      cells: this.cells,
      pins: this.pins,
      polyWires: this.polyWires,
      widgets: this.widgets,
      extent: this.extent,
    };
  }
}

export function packRgba(r: number, g: number, b: number, a = 255): number {
  return (((r & 255) << 24) | ((g & 255) << 16) | ((b & 255) << 8) | (a & 255)) >>> 0;
}
