// New Showcase Worlds for Vein Studio:
// 1) MillionWorld: Real 1,000,000-node (1,000 x 1,000) hierarchical LOD scrollable/zoomable multi-shape canvas
// 2) GatesWorld: Interactive digital logic 4-bit adder + logic playground
//    with clickable circular I/O pins, Verlet rope cable physics, waypoint pins & Rope-Cinch wire tidying!

import {
  DrawListBuffer,
  FluidImpulse,
  NODE_FLAG_CRIMSON,
  NODE_FLAG_HOVERED,
  NODE_FLAG_SELECTED,
  NodeShape,
  NodeShapeId,
  packRgba,
  withShapeFlag,
} from "./bridge";
import { Camera3D } from "./camera3d";
import {
  computeOctilinearTargets,
  createVerletWire,
  hitTestWire,
  stepVerletWire,
  VerletWire,
  wireCrossesSegment,
} from "./rope";
import { NODE_INSTANCE_WORDS, VeinWasmEngine } from "./wasmRuntime";

const COL_OBSIDIAN = packRgba(17, 15, 19, 255);
const COL_CRIMSON_DARK = packRgba(52, 8, 16, 255);
const COL_BORDER_DIM = packRgba(110, 32, 46, 255);
const COL_BORDER_HOT = packRgba(247, 9, 29, 255);
const COL_BORDER_BONE = packRgba(247, 242, 232, 255);
const COL_WIRE_DIM = packRgba(120, 26, 44, 185);
const COL_WIRE_HOT = packRgba(247, 92, 64, 245);

// ============================================================================
// WORLD A: REAL 1,048,576-NODE HIERARCHICAL LOD CANVAS DRIVEN BY BLOOD WASM
// Executes `vein_lod_cut_1m` inside `vein.wasm` (69,905 clusters, zero-copy linear memory).
// ============================================================================

const WORLD_SPAN = 1_000_000;

const MILLION_SHAPES: readonly NodeShapeId[] = [
  NodeShape.Rect,
  NodeShape.Circle,
  NodeShape.Diamond,
  NodeShape.Hexagon,
  NodeShape.Pill,
  NodeShape.Chip,
];

export interface MillionTelemetry {
  readonly totalNodes: number;
  readonly clusterCount: number;
  readonly visibleDrawn: number;
  readonly lodTier:
    | "OVERVIEW (L1/L2)"
    | "SECTORS (L2/L3)"
    | "BLOCKS (L3/L4)"
    | "LEAF CLUSTERS (L4)"
    | "FRACTAL DEEP DIVE (10¹²×)";
  readonly editedOverrides: number;
  readonly wasmCutUs: number;
  readonly wasmBacked: boolean;
}

interface ClusterOverride {
  dx: number;
  dy: number;
  shape: NodeShapeId;
}

export class MillionWorld {
  public totalNodes = 1_048_576;
  public clusterCount = 69_905;
  public visibleDrawn = 0;
  public lastCutUs = 0;
  public wasmBacked = false;
  private readonly overrides = new Map<number, ClusterOverride>();

  public defaultShapeFor(key: number): NodeShapeId {
    return MILLION_SHAPES[(key * 2654435761 >>> 24) % MILLION_SHAPES.length]!;
  }

  public getShape(key: number): NodeShapeId {
    const ov = this.overrides.get(key);
    if (ov) return ov.shape;
    return this.defaultShapeFor(key);
  }

  public setShape(key: number, shape: NodeShapeId): void {
    if (key < 0) return;
    const prev = this.overrides.get(key);
    this.overrides.set(key, { dx: prev?.dx ?? 0, dy: prev?.dy ?? 0, shape });
  }

  public dragLeaf(key: number, dwx: number, dwy: number): void {
    if (key < 0) return;
    const prev = this.overrides.get(key);
    const shape = prev?.shape ?? this.getShape(key);
    this.overrides.set(key, { dx: (prev?.dx ?? 0) + dwx, dy: (prev?.dy ?? 0) + dwy, shape });
  }

  public lodTierForZoom(zoom: number): MillionTelemetry["lodTier"] {
    if (zoom < 0.002) return "OVERVIEW (L1/L2)";
    if (zoom < 0.009) return "SECTORS (L2/L3)";
    if (zoom < 0.032) return "BLOCKS (L3/L4)";
    if (zoom < 2.0) return "LEAF CLUSTERS (L4)";
    return "FRACTAL DEEP DIVE (10¹²×)";
  }

  public telemetry(zoom: number): MillionTelemetry {
    return {
      totalNodes: this.totalNodes,
      clusterCount: this.clusterCount,
      visibleDrawn: this.visibleDrawn,
      lodTier: this.lodTierForZoom(zoom),
      editedOverrides: this.overrides.size,
      wasmCutUs: this.lastCutUs,
      wasmBacked: this.wasmBacked,
    };
  }

  public emit(
    wasm: VeinWasmEngine | null,
    time: number,
    cam: Camera3D,
    hoveredKey: number,
    selectedKey: number,
    buf: DrawListBuffer,
  ): void {
    buf.extent = { minX: 0, minY: 0, maxX: WORLD_SPAN, maxY: WORLD_SPAN };
    if (wasm === null) {
      this.wasmBacked = false;
      this.visibleDrawn = 0;
      buf.totalLogicalNodes = this.totalNodes;
      return;
    }

    const t0 = performance.now();
    const cut = wasm.runLodCut({
      cx: cam.cx,
      cy: cam.cy,
      zoom: cam.zoom,
      vw: cam.viewportW,
      vh: cam.viewportH,
      dpr: 1,
      timeS: time,
      expandPx: 110,
      fadeBandPx: 28,
      maxPrimitives: 480,
    });
    this.lastCutUs = Math.round((performance.now() - t0) * 1000);
    this.wasmBacked = true;
    this.totalNodes = cut.totalLogicalNodes;
    this.clusterCount = cut.clusterCount;
    buf.totalLogicalNodes = cut.totalLogicalNodes;

    const count = Math.min(cut.nodeCount, Math.floor(cut.nodesF32.length / NODE_INSTANCE_WORDS));
    const phase = (time * 0.9) % 1;

    // D7 Unclamped 10^12x Continuous Deep Dive: past leaf-cluster zoom (> 2.0), emit exact f64
    // multi-decade fractal sub-tiles centered on the camera's f64 focus with zero vertex wobble!
    if (cam.zoom >= 2.0) {
      const decade = Math.floor(Math.log10(cam.zoom));
      const cellPitch = 160 / Math.pow(10, decade);
      const halfSpan = Math.max(cam.viewportW, cam.viewportH) / cam.zoom * 0.65;
      const baseCol = Math.floor(cam.cx / cellPitch);
      const baseRow = Math.floor(cam.cy / cellPitch);
      const rad = Math.min(4, Math.max(2, Math.ceil(halfSpan / cellPitch)));
      const nodeW = cellPitch * 0.72;
      const nodeH = cellPitch * 0.56;
      const spanScale = Math.max(1, cam.zoom / 1e-4);
      const spanExp = Math.round(Math.log10(spanScale));
      let emitted = 0;

      for (let dr = -rad; dr <= rad; dr += 1) {
        for (let dc = -rad; dc <= rad; dc += 1) {
          const gc = baseCol + dc;
          const gr = baseRow + dr;
          const wx = gc * cellPitch - nodeW * 0.5;
          const wy = gr * cellPitch - nodeH * 0.5;
          const hash = (((gc * 73856093) ^ (gr * 19349663) ^ (decade * 83492791)) >>> 0);
          const key = 2_000_000 + (hash % 900_000);
          const ov = this.overrides.get(key);
          const shape = ov?.shape ?? this.defaultShapeFor(key);
          const hot = (hash % 4) === 0;
          let flags = withShapeFlag(hot ? NODE_FLAG_CRIMSON : 0, shape);
          if (key === hoveredKey) flags |= NODE_FLAG_HOVERED;
          if (key === selectedKey) flags |= NODE_FLAG_SELECTED;

          buf.pushNode(
            wx + (ov?.dx ?? 0),
            wy + (ov?.dy ?? 0),
            nodeW,
            nodeH,
            nodeH * 0.16,
            0,
            0,
            nodeH * 0.08,
            hot ? COL_CRIMSON_DARK : COL_OBSIDIAN,
            key === selectedKey ? COL_BORDER_BONE : hot ? COL_BORDER_HOT : COL_BORDER_DIM,
            flags,
            1,
            key,
            {
              key,
              title: `SUB-L${decade + 4} [${dc >= 0 ? `+${dc}` : dc},${dr >= 0 ? `+${dr}` : dr}]`,
              subtitle: `f64 · 10^${spanExp}x SPAN`,
              badge: `D${decade}`,
              valueNorm: (hash % 100) / 100,
              accentHex: hot ? "#f75c40" : "#dc1f3a",
              isCompound: false,
            },
          );
          if (dc < rad) {
            buf.pushEdge(
              wx + nodeW,
              wy + nodeH * 0.5,
              wx + nodeW + cellPitch * 0.14,
              wy + nodeH * 0.5,
              wx + cellPitch - cellPitch * 0.14,
              wy + nodeH * 0.5,
              wx + cellPitch,
              wy + nodeH * 0.5,
              nodeH * 0.04,
              (phase + (hash % 11) * 0.08) % 1,
              hot ? COL_WIRE_HOT : COL_WIRE_DIM,
              hot ? 1 : 0,
              1,
            );
          }
          emitted += 1;
        }
      }
      this.visibleDrawn = emitted;
      return;
    }

    const invZoom = 1 / Math.max(cam.zoom, 1e-6);
    const f32 = cut.nodesF32;
    const u32 = cut.nodesU32;

    let prevCx = 0;
    let prevCy = 0;
    let hasPrev = false;

    for (let i = 0; i < count; i += 1) {
      const o = i * NODE_INSTANCE_WORDS;
      const key = u32[o + 12]!;
      const ov = this.overrides.get(key);
      // Blood `vein_lod_cut_1m` emits floating-origin screen-scaled bounds `(world - cam) * zoom`.
      const x = cam.cx + f32[o + 0]! * invZoom + (ov?.dx ?? 0);
      const y = cam.cy + f32[o + 1]! * invZoom + (ov?.dy ?? 0);
      const w = f32[o + 2]! * invZoom;
      const h = f32[o + 3]! * invZoom;
      const z = Math.max(12, f32[o + 4]!);
      const radius = f32[o + 7]!;
      const baseFlags = u32[o + 10]!;
      const alpha = f32[o + 11]!;
      const shape = ov?.shape ?? this.defaultShapeFor(key);
      const hot = (key % 5) === 0;
      let flags = withShapeFlag(baseFlags | (hot ? NODE_FLAG_CRIMSON : 0), shape);
      if (key === hoveredKey) flags |= NODE_FLAG_HOVERED;
      if (key === selectedKey) flags |= NODE_FLAG_SELECTED;

      const fill = hot ? COL_CRIMSON_DARK : COL_OBSIDIAN;
      const border = key === selectedKey ? COL_BORDER_BONE : hot ? COL_BORDER_HOT : COL_BORDER_DIM;

      // Label reflects actual cluster scale from Blood's hierarchical LOD tree!
      const nodesEst = w > 120_000 ? "65,536 NODES" : w > 30_000 ? "4,096 NODES" : w > 8_000 ? "256 NODES" : "16-NODE LEAF";
      const tierBadge = w > 120_000 ? "L1" : w > 30_000 ? "L2" : w > 8_000 ? "L3" : "L4";

      buf.pushNode(x, y, w, h, z, 0, 0, radius, fill, border, flags, alpha, key, {
        key,
        title: w > 8_000 ? nodesEst : `C#${key.toLocaleString()}`,
        subtitle: w > 8_000 ? `CLUSTER #${key}` : `16 NODES · WASM`,
        badge: tierBadge,
        valueNorm: ((key * 37) % 100) / 100,
        accentHex: hot ? "#f75c40" : "#dc1f3a",
        isCompound: false,
      });

      const cx = x + w * 0.5;
      const cy = y + h * 0.5;
      if (hasPrev && Math.abs(cy - prevCy) < h * 0.6 && cx > prevCx && (cx - prevCx) < w * 1.8) {
        buf.pushEdge(
          prevCx + w * 0.5, prevCy,
          prevCx + w * 0.65, prevCy,
          x - w * 0.15, cy,
          x, cy,
          Math.max(2.0, w * 0.025),
          (phase + (i % 7) * 0.12) % 1,
          hot ? COL_WIRE_HOT : COL_WIRE_DIM,
          hot ? 1 : 0,
          1,
        );
      }
      prevCx = cx;
      prevCy = cy;
      hasPrev = true;
    }

    this.visibleDrawn = count;
  }
}

// ============================================================================
// WORLD B: DIGITAL LOGIC GATES + VERLET ROPE WIRE TIDYING
// ============================================================================

export type GateKind = "INPUT" | "OUTPUT" | "AND" | "OR" | "XOR" | "NOT" | "FULL_ADDER";

export interface LogicGateNode {
  readonly key: number;
  readonly kind: GateKind;
  readonly title: string;
  readonly bitIndex?: number;
  readonly group?: "A" | "B" | "SUM";
  x: number;
  y: number;
  readonly baseX: number;
  readonly baseY: number;
  readonly w: number;
  readonly h: number;
  shape: NodeShapeId;
  colorRgba: number;
  inCount: number;
  outCount: number;
  inVals: number[];
  outVals: number[];
}

export interface GatesTelemetry {
  readonly aVal: number;
  readonly bVal: number;
  readonly sumVal: number;
  readonly wireCount: number;
  readonly tidiedCount: number;
  readonly pinnedWaypoints: number;
  readonly aBits: readonly number[];
  readonly bBits: readonly number[];
  readonly sumBits: readonly number[];
}

const COL_GATE_AND = packRgba(26, 48, 86, 255);
const COL_GATE_OR = packRgba(30, 68, 52, 255);
const COL_GATE_XOR = packRgba(82, 28, 72, 255);
const COL_GATE_NOT = packRgba(84, 24, 28, 255);
const COL_GATE_FA = packRgba(58, 12, 22, 255);
const COL_GATE_IO = packRgba(22, 20, 25, 255);

export class GatesWorld {
  public readonly gates: LogicGateNode[] = [];
  public readonly wires: VerletWire[] = [];
  public aBits: [number, number, number, number] = [1, 0, 1, 0]; // A = 5 (0101)
  public bBits: [number, number, number, number] = [1, 1, 0, 0]; // B = 3 (0011) -> SUM = 8!
  public sumBits: [number, number, number, number, number] = [0, 0, 0, 1, 0];

  private rng = 0x5eba_1a9e;

  constructor() {
    this.buildCircuit();
    this.evaluateLogic();
  }

  private addGate(
    key: number,
    kind: GateKind,
    title: string,
    x: number,
    y: number,
    w: number,
    h: number,
    shape: NodeShapeId,
    colorRgba: number,
    inCount: number,
    outCount: number,
    group?: "A" | "B" | "SUM",
    bitIndex?: number,
  ): void {
    this.gates.push({
      key, kind, title, x, y, baseX: x, baseY: y, w, h, shape, colorRgba,
      inCount, outCount,
      inVals: new Array<number>(inCount).fill(0),
      outVals: new Array<number>(outCount).fill(0),
      group, bitIndex,
    });
  }

  public pinWorldPos(gate: LogicGateNode, side: "left" | "right", pinIdx: number): { x: number; y: number } {
    const total = side === "left" ? gate.inCount : gate.outCount;
    const t = total <= 1 ? 0.5 : (pinIdx + 1) / (total + 1);
    return {
      x: side === "left" ? gate.x - 4 : gate.x + gate.w + 4,
      y: gate.y + gate.h * t,
    };
  }

  private connect(fromNode: number, fromPinIdx: number, toNode: number, toPinIdx: number): void {
    const a = this.gates.find((g) => g.key === fromNode)!;
    const b = this.gates.find((g) => g.key === toNode)!;
    const p0 = this.pinWorldPos(a, "right", fromPinIdx);
    const p1 = this.pinWorldPos(b, "left", toPinIdx);
    const w = createVerletWire(this.wires.length, fromNode, fromPinIdx, toNode, toPinIdx, p0.x, p0.y, p1.x, p1.y, 14, 1.18);
    w.laneOffset = ((this.wires.length % 7) - 3) * 10;
    this.wires.push(w);
  }

  private buildCircuit(): void {
    // Column 0: 4-bit Input A (keys 1..4) and 4-bit Input B (keys 5..8)
    for (let i = 0; i < 4; i += 1) {
      this.addGate(1 + i, "INPUT", `IN A${i}`, -540, -255 + i * 68, 92, 46, NodeShape.Pill, COL_GATE_IO, 0, 1, "A", i);
    }
    for (let i = 0; i < 4; i += 1) {
      this.addGate(5 + i, "INPUT", `IN B${i}`, -540, 35 + i * 68, 92, 46, NodeShape.Pill, COL_GATE_IO, 0, 1, "B", i);
    }

    // Column 1: Bit-0 Half-Adder built from real XOR + AND gates + NOT/OR showcase
    this.addGate(10, "XOR", "XOR", -235, -230, 108, 66, NodeShape.GateXor, COL_GATE_XOR, 2, 1);
    this.addGate(11, "AND", "AND", -235, -135, 108, 66, NodeShape.GateAnd, COL_GATE_AND, 2, 1);
    this.addGate(12, "FULL_ADDER", "FULL ADD 1", -235, -35, 132, 74, NodeShape.Chip, COL_GATE_FA, 3, 2);
    this.addGate(13, "FULL_ADDER", "FULL ADD 2", -235, 72, 132, 74, NodeShape.Chip, COL_GATE_FA, 3, 2);
    this.addGate(14, "FULL_ADDER", "FULL ADD 3", -235, 179, 132, 74, NodeShape.Chip, COL_GATE_FA, 3, 2);

    // Column 2: Status Logic Gates (OR non-zero detector + NOT zero flag)
    this.addGate(20, "OR", "OR NZ", 65, -210, 108, 66, NodeShape.GateOr, COL_GATE_OR, 2, 1);
    this.addGate(21, "NOT", "NOT Z", 230, -210, 96, 60, NodeShape.GateNot, COL_GATE_NOT, 1, 1);

    // Column 3: 5-bit SUM Output LEDs (S0..S3 + CARRY OUT)
    for (let i = 0; i < 5; i += 1) {
      const label = i < 4 ? `SUM S${i}` : "CARRY C4";
      this.addGate(30 + i, "OUTPUT", label, 395, -165 + i * 86, 108, 52, NodeShape.Circle, COL_GATE_IO, 1, 0, "SUM", i);
    }

    // Wire up the 4-bit ripple-carry adder + zero-flag detector!
    // Bit 0: A0, B0 -> XOR (S0) & AND (C1)
    this.connect(1, 0, 10, 0);
    this.connect(5, 0, 10, 1);
    this.connect(1, 0, 11, 0);
    this.connect(5, 0, 11, 1);
    this.connect(10, 0, 30, 0); // S0
    // Bit 1: A1, B1, C1 -> FA1
    this.connect(2, 0, 12, 0);
    this.connect(6, 0, 12, 1);
    this.connect(11, 0, 12, 2);
    this.connect(12, 0, 31, 0); // S1
    // Bit 2: A2, B2, C2 -> FA2
    this.connect(3, 0, 13, 0);
    this.connect(7, 0, 13, 1);
    this.connect(12, 1, 13, 2);
    this.connect(13, 0, 32, 0); // S2
    // Bit 3: A3, B3, C3 -> FA3
    this.connect(4, 0, 14, 0);
    this.connect(8, 0, 14, 1);
    this.connect(13, 1, 14, 2);
    this.connect(14, 0, 33, 0); // S3
    this.connect(14, 1, 34, 0); // Carry out C4
    // Non-zero / Zero flag chain: S0, S1 -> OR -> NOT
    this.connect(10, 0, 20, 0);
    this.connect(12, 0, 20, 1);
    this.connect(20, 0, 21, 0);
  }

  public evaluateLogic(): void {
    const byKey = new Map<number, LogicGateNode>();
    for (const g of this.gates) byKey.set(g.key, g);

    // Set input bits
    for (let i = 0; i < 4; i += 1) {
      byKey.get(1 + i)!.outVals[0] = this.aBits[i]!;
      byKey.get(5 + i)!.outVals[0] = this.bBits[i]!;
    }

    // 6 relaxation passes + final wire copy guarantee full convergence through 4-bit ripple carry + OR/NOT + SUM LEDs
    for (let pass = 0; pass < 6; pass += 1) {
      for (const w of this.wires) {
        const src = byKey.get(w.fromNode)!;
        const dst = byKey.get(w.toNode)!;
        dst.inVals[w.toPinIdx] = src.outVals[w.fromPinIdx] ?? 0;
      }
      for (const g of this.gates) {
        const a = g.inVals[0] ?? 0;
        const b = g.inVals[1] ?? 0;
        const c = g.inVals[2] ?? 0;
        if (g.kind === "AND") g.outVals[0] = a & b;
        else if (g.kind === "OR") g.outVals[0] = a | b;
        else if (g.kind === "XOR") g.outVals[0] = a ^ b;
        else if (g.kind === "NOT") g.outVals[0] = a ? 0 : 1;
        else if (g.kind === "FULL_ADDER") {
          const sum = a ^ b ^ c;
          const cout = (a & b) | ((a ^ b) & c);
          g.outVals[0] = sum;
          g.outVals[1] = cout;
        }
      }
    }
    for (const w of this.wires) {
      const src = byKey.get(w.fromNode)!;
      const dst = byKey.get(w.toNode)!;
      dst.inVals[w.toPinIdx] = src.outVals[w.fromPinIdx] ?? 0;
    }

    for (let i = 0; i < 5; i += 1) {
      this.sumBits[i] = byKey.get(30 + i)!.inVals[0] ?? 0;
    }
  }

  public toggleInput(group: "A" | "B", bit: number): void {
    if (bit < 0 || bit > 3) return;
    if (group === "A") this.aBits[bit] = this.aBits[bit] ? 0 : 1;
    else this.bBits[bit] = this.bBits[bit] ? 0 : 1;
    this.evaluateLogic();
  }

  public tryClickPin(wx: number, wy: number): boolean {
    for (const g of this.gates) {
      if (g.kind !== "INPUT") continue;
      // Clicking either the protruding output pin OR the pill toggle toggles the input bit!
      const p = this.pinWorldPos(g, "right", 0);
      const hitPin = Math.hypot(wx - p.x, wy - p.y) <= 18;
      const hitBody = wx >= g.x && wx <= g.x + g.w && wy >= g.y && wy <= g.y + g.h;
      if ((hitPin || hitBody) && g.group && g.bitIndex !== undefined && g.group !== "SUM") {
        this.toggleInput(g.group, g.bitIndex);
        return true;
      }
    }
    return false;
  }

  public tryToggleWireWaypoint(wx: number, wy: number): boolean {
    for (const w of this.wires) {
      const idx = hitTestWire(w, wx, wy, 13);
      if (idx > 0 && idx < w.count - 1) {
        if (w.pinned[idx]) {
          w.pinned[idx] = 0;
        } else {
          w.pinned[idx] = 1;
          w.xs[idx] = wx;
          w.ys[idx] = wy;
          w.prevXs[idx] = wx;
          w.prevYs[idx] = wy;
          w.targetTidy = 0;
        }
        return true;
      }
    }
    return false;
  }

  /** Cinch wires crossed by a user-drawn Rope-Cinch lasso into a neat parallel bus corridor! */
  public cinchCrossedWires(ax: number, ay: number, bx: number, by: number): number {
    const midY = (ay + by) * 0.5;
    const hitWires: VerletWire[] = [];
    for (const w of this.wires) {
      if (wireCrossesSegment(w, ax, ay, bx, by)) {
        hitWires.push(w);
      }
    }
    if (hitWires.length === 0) return 0;
    const busGap = 10;
    for (let i = 0; i < hitWires.length; i += 1) {
      const w = hitWires[i]!;
      // Release manual pins so the rope cinch pulls cleanly into the bundle
      for (let p = 1; p < w.count - 1; p += 1) w.pinned[p] = 0;
      const src = this.gates.find((g) => g.key === w.fromNode)!;
      const dst = this.gates.find((g) => g.key === w.toNode)!;
      const p0 = this.pinWorldPos(src, "right", w.fromPinIdx);
      const p1 = this.pinWorldPos(dst, "left", w.toPinIdx);
      const laneY = midY + (i - (hitWires.length - 1) * 0.5) * busGap;
      computeOctilinearTargets(w, p0.x, p0.y, p1.x, p1.y, laneY);
      w.targetTidy = 1;
    }
    return hitWires.length;
  }

  /** Tidy ALL wires cleanly into 45°/90° octilinear parallel bus lanes (and align gates). */
  public tidyAllWires(): void {
    for (const g of this.gates) {
      g.x = g.baseX;
      g.y = g.baseY;
    }
    for (let i = 0; i < this.wires.length; i += 1) {
      const w = this.wires[i]!;
      for (let p = 1; p < w.count - 1; p += 1) w.pinned[p] = 0;
      const src = this.gates.find((g) => g.key === w.fromNode)!;
      const dst = this.gates.find((g) => g.key === w.toNode)!;
      const p0 = this.pinWorldPos(src, "right", w.fromPinIdx);
      const p1 = this.pinWorldPos(dst, "left", w.toPinIdx);
      computeOctilinearTargets(w, p0.x, p0.y, p1.x, p1.y);
      w.targetTidy = 1;
    }
  }

  /** Scatter gates and loosen all wires into hanging Verlet ropes so you can test rope-tidying! */
  public scramble(): void {
    const rand = (): number => {
      this.rng ^= this.rng << 13;
      this.rng ^= this.rng >>> 17;
      this.rng ^= this.rng << 5;
      return (this.rng >>> 0) / 4294967296 - 0.5;
    };
    for (const g of this.gates) {
      if (g.kind === "INPUT" || g.kind === "OUTPUT") continue;
      g.x = g.baseX + rand() * 140;
      g.y = g.baseY + rand() * 110;
    }
    for (const w of this.wires) {
      w.targetTidy = 0;
      w.slackRatio = 1.24;
      for (let p = 1; p < w.count - 1; p += 1) {
        w.pinned[p] = 0;
        w.ys[p] = w.ys[p]! + 35 + rand() * 45;
        w.xs[p] = w.xs[p]! + rand() * 30;
      }
    }
  }

  public clearPins(): void {
    for (const w of this.wires) {
      for (let p = 1; p < w.count - 1; p += 1) w.pinned[p] = 0;
    }
  }

  public telemetry(): GatesTelemetry {
    const aVal = this.aBits[0]! + this.aBits[1]! * 2 + this.aBits[2]! * 4 + this.aBits[3]! * 8;
    const bVal = this.bBits[0]! + this.bBits[1]! * 2 + this.bBits[2]! * 4 + this.bBits[3]! * 8;
    const sumVal =
      this.sumBits[0]! +
      this.sumBits[1]! * 2 +
      this.sumBits[2]! * 4 +
      this.sumBits[3]! * 8 +
      this.sumBits[4]! * 16;
    let tidiedCount = 0;
    let pinnedWaypoints = 0;
    for (const w of this.wires) {
      if (w.targetTidy > 0.5) tidiedCount += 1;
      for (let p = 1; p < w.count - 1; p += 1) {
        if (w.pinned[p]) pinnedWaypoints += 1;
      }
    }
    return {
      aVal,
      bVal,
      sumVal,
      wireCount: this.wires.length,
      tidiedCount,
      pinnedWaypoints,
      aBits: [...this.aBits],
      bBits: [...this.bBits],
      sumBits: [...this.sumBits],
    };
  }

  public emit(
    dt: number,
    time: number,
    hoveredKey: number,
    selectedKey: number,
    buf: DrawListBuffer,
    impulses: FluidImpulse[],
  ): void {
    buf.extent = { minX: -580, minY: -290, maxX: 540, maxY: 290 };
    const phase = (time * 1.35) % 1;

    // Emit gate nodes + clickable circular I/O pins
    const byKey = new Map<number, LogicGateNode>();
    for (const g of this.gates) {
      byKey.set(g.key, g);
      const isHigh = g.kind === "OUTPUT" ? (g.inVals[0] ?? 0) === 1 : (g.outVals[0] ?? 0) === 1;
      let flags = withShapeFlag(isHigh ? NODE_FLAG_CRIMSON : 0, g.shape);
      if (g.key === hoveredKey) flags |= NODE_FLAG_HOVERED;
      if (g.key === selectedKey) flags |= NODE_FLAG_SELECTED;

      const fill = isHigh && (g.kind === "INPUT" || g.kind === "OUTPUT") ? COL_CRIMSON_DARK : g.colorRgba;
      const border = g.key === selectedKey ? COL_BORDER_BONE : isHigh ? COL_BORDER_HOT : COL_BORDER_DIM;

      buf.pushNode(
        g.x, g.y, g.w, g.h, isHigh ? 19 : 14, 0, 0, 10,
        fill, border, flags, 1, g.key,
        {
          key: g.key,
          title: g.title,
          subtitle: g.kind === "INPUT" || g.kind === "OUTPUT" ? (isHigh ? "HIGH (1)" : "LOW (0)") : g.kind === "FULL_ADDER" ? `S=${g.outVals[0]} C=${g.outVals[1]}` : `OUT=${g.outVals[0]}`,
          badge: "",
          valueNorm: isHigh ? 1 : 0,
          accentHex: isHigh ? "#f75c40" : "#555a66",
          isCompound: false,
        },
      );

      for (let p = 0; p < g.inCount; p += 1) {
        const pos = this.pinWorldPos(g, "left", p);
        buf.pins.push({
          id: `in-${g.key}-${p}`,
          x: pos.x,
          y: pos.y,
          radius: 5.5,
          high: (g.inVals[p] ?? 0) === 1,
          interactive: false,
          label: "",
          side: "left",
        });
      }
      for (let p = 0; p < g.outCount; p += 1) {
        const pos = this.pinWorldPos(g, "right", p);
        buf.pins.push({
          id: `out-${g.key}-${p}`,
          x: pos.x,
          y: pos.y,
          radius: g.kind === "INPUT" ? 7.5 : 5.5,
          high: (g.outVals[p] ?? 0) === 1,
          interactive: g.kind === "INPUT",
          label: "",
          side: "right",
        });
      }
    }

    // Step Verlet ropes and emit multi-point PolyWireOverlays
    for (const w of this.wires) {
      const src = byKey.get(w.fromNode)!;
      const dst = byKey.get(w.toNode)!;
      const p0 = this.pinWorldPos(src, "right", w.fromPinIdx);
      const p1 = this.pinWorldPos(dst, "left", w.toPinIdx);
      if (w.targetTidy > 0.5) {
        // Keep octilinear endpoints live if a gate was dragged while tidied
        const dx0 = Math.abs(w.targetXs[0]! - p0.x) + Math.abs(w.targetYs[0]! - p0.y);
        const dx1 = Math.abs(w.targetXs[w.count - 1]! - p1.x) + Math.abs(w.targetYs[w.count - 1]! - p1.y);
        if (dx0 + dx1 > 1.0) {
          computeOctilinearTargets(w, p0.x, p0.y, p1.x, p1.y);
        }
      }
      stepVerletWire(w, p0.x, p0.y, p1.x, p1.y, dt);

      const high = (src.outVals[w.fromPinIdx] ?? 0) === 1;
      const pinnedIndices: number[] = [];
      for (let i = 1; i < w.count - 1; i += 1) {
        if (w.pinned[i]) pinnedIndices.push(i);
      }
      buf.polyWires.push({
        id: w.id,
        xs: w.xs,
        ys: w.ys,
        count: w.count,
        high,
        width: high ? 3.2 : 2.1,
        phase: (phase + w.id * 0.09) % 1,
        pinnedIndices,
      });

      // Subtle blood ripple if a rope vertex swings rapidly
      const mid = Math.floor(w.count * 0.5);
      const svx = (w.xs[mid]! - w.prevXs[mid]!) / Math.max(dt, 0.008);
      const svy = (w.ys[mid]! - w.prevYs[mid]!) / Math.max(dt, 0.008);
      if (Math.hypot(svx, svy) > 220 && impulses.length < 12) {
        impulses.push({ x: w.xs[mid]!, y: w.ys[mid]!, vx: svx * 0.25, vy: svy * 0.25, radius: 28, strength: 0.45 });
      }
    }
  }
}
