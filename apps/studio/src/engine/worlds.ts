// All 5 Real Interactive Blood-Themed Vein Studio Worlds:
// 1) CPU: 8-bit gate-level Fibonacci CPU with 4-level semantic zoom (Die -> Blocks -> Gates -> Transistors)
// 2) CNN: Live 8x8 Digit Classifier Conv2d(1->6) -> MaxPool -> Dense(54->16) -> Dense(16->10) -> Softmax
// 3) Shader: Live Blood Shader Node Graph compiling WGSL + driving live WebGL2 blood parameters
// 4) Crowd: 2,000 simulated concurrent editors + Kleppmann cycle-free Move-Tree CRDT + viewport cells
// 5) Flow: Compound subgraph reactive flow with Dive-In nested expansion & leased inline controls

import {
  BroadcastChannelTransport,
  DeterministicChaosHub,
  fnv1a64,
  runChaosSimulation,
  type ChaosSimResult,
  type VeinPresenceFrame,
  type VeinTransport,
  type VeinWireEnvelope,
} from "../../../../js/sync/src/index.ts";
import {
  DrawListBuffer,
  FluidImpulse,
  NODE_FLAG_CRIMSON,
  NODE_FLAG_GLASS,
  NODE_FLAG_HOVERED,
  NODE_FLAG_PROXY,
  NODE_FLAG_SELECTED,
  NodeShape,
  NodeShapeId,
  packRgba,
  withShapeFlag,
} from "./bridge";
import type { ChaosWorkerRequest, ChaosWorkerResponse } from "./chaosWorker";
import {
  CellHardwareSignals,
  CircuitFault,
  CircuitProgram,
  LifeHardwareCircuit,
} from "./lifeCircuit";
import type { VeinWasmEngine } from "./wasmRuntime";

export type WorldMode = "million" | "gates" | "cpu" | "cnn" | "shader" | "crowd" | "flow";

export function applyShapeOverrides(buf: DrawListBuffer, overrides: ReadonlyMap<number, NodeShapeId>): void {
  if (overrides.size === 0) return;
  for (let i = 0; i < buf.nodeCount; i += 1) {
    const o = i * 13;
    const key = buf.nodeU32[o + 12]!;
    const shape = overrides.get(key);
    if (shape !== undefined) {
      buf.nodeU32[o + 10] = withShapeFlag(buf.nodeU32[o + 10]!, shape);
    }
  }
}

export interface BloodShaderParams {
  absorption: number;      // Beer-Lambert scale (0.4..2.2)
  viscosity: number;       // Non-Newtonian blood damping (0.2..1.6)
  rippleStrength: number;  // Impulse strength multiplier (0.2..2.5)
  specularBone: number;    // Warm bone #f7f2e8 highlight gain (0.2..2.0)
  grainDensity: number;    // Velocity-stretched ink grain opacity (0..1)
  pulseSpeed: number;      // Wire signal pulse velocity (0.2..3.0)
}

export const DEFAULT_BLOOD_PARAMS: BloodShaderParams = {
  absorption: 1.0,
  viscosity: 0.92,
  rippleStrength: 1.15,
  specularBone: 1.1,
  grainDensity: 0.65,
  pulseSpeed: 1.0,
};

const COL_OBSIDIAN_CARD = packRgba(17, 14, 16, 255);
const COL_ENAMEL_CRIMSON = packRgba(52, 8, 16, 255);
const COL_GLASS_CHASSIS = packRgba(24, 6, 11, 210);
const COL_BORDER_DIM = packRgba(110, 26, 40, 255);
const COL_BORDER_HOT = packRgba(247, 9, 29, 255);
const COL_BORDER_BONE = packRgba(247, 242, 232, 255);
const COL_WIRE_IDLE = packRgba(125, 22, 38, 220);
const COL_WIRE_ACTIVE = packRgba(247, 92, 64, 255);

interface DraggableNode {
  key: number;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  title: string;
  subtitle: string;
  badge: string;
  valueNorm: number;
  flags: number;
  isCompound?: boolean;
}

// ============================================================================
// WORLD 1: Real Gate-Level Hardware Circuit Computer (Game of Life + Silhouette ROM)
// Every hardware component is a first-class Vein node (Oscilloscope, Switch Bank,
// 2,433-Gate Silicon IC, Interactive 8x8 LED Matrix Display Screen) with 4-Level Zoom:
//   L0 BOARD -> L1 CELLS (64) -> L2 GATES (FA/HA/B3/S23/MUX/DFF) -> L3 TRANSISTORS (CMOS)
// ============================================================================

export type CpuLodLevel =
  | "L0 BOARD"
  | "L1 CELLS"
  | "L2 GATES"
  | "L3 CMOS"
  | "L4 SILICON"
  | "L5 ATOMIC";

export interface CpuTelemetry {
  readonly cycle: number;
  readonly program: CircuitProgram;
  readonly gateCount: number;
  readonly aliveCount: number;
  readonly romFrame: number;
  readonly lodLevel: CpuLodLevel;
  readonly selectedCell: number;
  readonly cellSig: CellHardwareSignals;
  readonly wasmBacked: boolean;
  readonly historyIndex: number;
  readonly maxHistoryGen: number;
  readonly fault: CircuitFault;
  readonly faultCell: number;
  readonly divergedCount: number;
  readonly flippedCount: number;
  readonly causalSummary: string;
}

const PROGRAMS: readonly CircuitProgram[] = ["GLIDER", "PULSAR", "R-PENT", "SILHOUETTE"];
const COL_GATE_XOR = packRgba(78, 26, 68, 255);
const COL_GATE_AND = packRgba(26, 46, 84, 255);
const COL_GATE_OR = packRgba(28, 66, 50, 255);
const COL_GATE_NOT = packRgba(82, 24, 28, 255);
const COL_MOS_P = packRgba(72, 18, 44, 255);
const COL_MOS_N = packRgba(24, 42, 72, 255);

export class CpuWorld {
  public readonly circuit = new LifeHardwareCircuit();
  public hz = 2.5;
  public selectedCell = 18; // Default active cell in Glider (row 2, col 2)
  public readonly blockOffsets: Record<number, { dx: number; dy: number }> = {
    10: { dx: 0, dy: 0 }, // Clock Oscillator
    11: { dx: 0, dy: 0 }, // Switch Bank
    12: { dx: 0, dy: 0 }, // 64-Cell Silicon Gate Array IC
    13: { dx: 0, dy: 0 }, // Live 8x8 LED Matrix Display Screen
  };
  private accum = 0;
  private clkHigh = false;

  public setProgram(prog: CircuitProgram): void {
    this.circuit.loadProgram(prog);
  }

  public stepClock(impulses: FluidImpulse[]): void {
    this.circuit.stepClock();
    this.clkHigh = !this.clkHigh;
    const o12 = this.blockOffsets[12]!;
    impulses.push({ x: -80 + o12.dx, y: 0 + o12.dy, vx: 70, vy: 0, radius: 62, strength: 1.35 });
  }

  public reset(): void {
    this.circuit.loadProgram(this.circuit.program);
  }

  public lodForZoom(zoom: number): CpuLodLevel {
    if (zoom < 0.85) return "L0 BOARD";
    if (zoom < 1.85) return "L1 CELLS";
    if (zoom < 3.3) return "L2 GATES";
    if (zoom < 250) return "L3 CMOS";
    if (zoom < 200_000) return "L4 SILICON";
    return "L5 ATOMIC";
  }

  public attachWasm(engine: VeinWasmEngine): void {
    this.circuit.attachWasm(engine);
  }

  public scrubTo(genIndex: number): void {
    this.circuit.scrubToGeneration(genIndex);
  }

  public injectFault(fault: CircuitFault, impulses: FluidImpulse[]): void {
    this.circuit.injectFault(fault, this.selectedCell);
    impulses.push({ x: 0, y: 0, vx: 0, vy: 0, radius: 95, strength: 2.0 });
  }

  public restoreCircuit(impulses: FluidImpulse[]): void {
    this.circuit.restoreCircuit();
    impulses.push({ x: 0, y: 0, vx: 0, vy: 0, radius: 85, strength: 1.4 });
  }

  public telemetry(zoom: number): CpuTelemetry {
    return {
      cycle: this.circuit.generation,
      program: this.circuit.program,
      gateCount: this.circuit.gateCount,
      aliveCount: this.circuit.aliveCount(),
      romFrame: this.circuit.romFrameIndex,
      lodLevel: this.lodForZoom(zoom),
      selectedCell: this.selectedCell,
      cellSig: this.circuit.cellSignals(this.selectedCell),
      wasmBacked: this.circuit.isWasmBacked,
      historyIndex: this.circuit.historyIndex,
      maxHistoryGen: this.circuit.maxHistoryGen,
      fault: this.circuit.fault,
      faultCell: this.circuit.faultCell,
      divergedCount: this.circuit.divergedCount,
      flippedCount: this.circuit.flippedCount,
      causalSummary: this.circuit.causalSummary(this.selectedCell),
    };
  }

  /** Interactive click handler: LED Matrix pixels (toggle hardware DFF!) + Switch Bank pins + L1 cells! */
  public tryClickBoard(wx: number, wy: number, zoom: number): boolean {
    const lod = this.lodForZoom(zoom);
    const o11 = this.blockOffsets[11]!;
    const o13 = this.blockOffsets[13]!;

    // 1. Direct click on any LED pixel inside the 8x8 LED Matrix Display Node (works in L0 & L1!)
    if (lod === "L0 BOARD" || lod === "L1 CELLS") {
      const lx = 224 + o13.dx;
      const ly = -140 + o13.dy;
      const lw = 322;
      const lh = 322;
      if (wx >= lx && wx <= lx + lw && wy >= ly && wy <= ly + lh) {
        const col = Math.min(7, Math.max(0, Math.floor(((wx - lx) / lw) * 8)));
        const row = Math.min(7, Math.max(0, Math.floor(((wy - ly) / lh) * 8)));
        const idx = row * 8 + col;
        this.selectedCell = idx;
        this.circuit.togglePixelDff(idx);
        return true;
      }
    }

    // 2. Clickable pattern pins on the Switch Bank Node (L0 & L1)
    if (lod === "L0 BOARD" || lod === "L1 CELLS") {
      const sx = -575 + o11.dx;
      const sy = 15 + o11.dy;
      for (let i = 0; i < PROGRAMS.length; i += 1) {
        const px = sx + 216;
        const py = sy + 74 + i * 31;
        if (Math.hypot(wx - px, wy - py) <= 18 || (wx >= sx + 12 && wx <= sx + 216 && Math.abs(wy - py) <= 13)) {
          this.setProgram(PROGRAMS[i]!);
          return true;
        }
      }
    }

    // 3. Clicking any Cell Subcircuit in L1 selects it for L2/L3 gate inspection & toggles its DFF
    if (lod === "L1 CELLS") {
      const o12 = this.blockOffsets[12]!;
      const ax = -275 + o12.dx;
      const ay = -150 + o12.dy;
      for (let r = 0; r < 8; r += 1) {
        for (let c = 0; c < 8; c += 1) {
          const cx = ax + c * 48;
          const cy = ay + r * 44;
          if (wx >= cx && wx <= cx + 42 && wy >= cy && wy <= cy + 38) {
            this.selectedCell = r * 8 + c;
            return true;
          }
        }
      }
    }
    return false;
  }

  public emit(
    dt: number,
    time: number,
    playing: boolean,
    zoom: number,
    hoveredKey: number,
    selectedKey: number,
    buf: DrawListBuffer,
    impulses: FluidImpulse[],
  ): void {
    if (playing) {
      this.accum += dt * this.hz;
      while (this.accum >= 1) {
        this.accum -= 1;
        this.stepClock(impulses);
      }
    }

    const lod = this.lodForZoom(zoom);
    const phase = (time * 1.4) % 1;
    const oscPhase = (time * this.hz * 0.5) % 1;
    const oscHigh = oscPhase < 0.5;
    buf.extent = { minX: -610, minY: -245, maxX: 600, maxY: 245 };

    // --- L2 GATES: Actual Hardware Logic Gates of the Selected Cell (FA/HA/B3/S23/MUX/DFF)! ---
    if (lod === "L2 GATES") {
      const sig = this.circuit.cellSignals(this.selectedCell);
      buf.extent = { minX: -245, minY: -135, maxX: 245, maxY: 135 };
      const mkGate = (
        key: number,
        x: number,
        y: number,
        w: number,
        h: number,
        shape: NodeShapeId,
        fill: number,
        title: string,
        sub: string,
        high: number,
      ): void => {
        let flags = withShapeFlag(high ? NODE_FLAG_CRIMSON : 0, shape);
        if (key === hoveredKey) flags |= NODE_FLAG_HOVERED;
        if (key === selectedKey) flags |= NODE_FLAG_SELECTED;
        buf.pushNode(
          x, y, w, h, high ? 12 : 8, 0, 0, 6,
          high ? fill : COL_OBSIDIAN_CARD,
          key === selectedKey ? COL_BORDER_BONE : high ? COL_BORDER_HOT : COL_BORDER_DIM,
          flags, 1, key,
          { key, title, subtitle: sub, badge: "", valueNorm: high, accentHex: high ? "#f75c40" : "#555a66", isCompound: false },
        );
      };

      // Stage 1: 8-neighbor Popcount Adders (FA0, FA1, HA0)
      mkGate(201, -235, -108, 66, 40, NodeShape.Chip, COL_ENAMEL_CRIMSON, "FA0", `S=${sig.fa0Sum} C=${sig.fa0Cout}`, sig.fa0Sum | sig.fa0Cout);
      mkGate(202, -235, -20, 66, 40, NodeShape.Chip, COL_ENAMEL_CRIMSON, "FA1", `S=${sig.fa1Sum} C=${sig.fa1Cout}`, sig.fa1Sum | sig.fa1Cout);
      mkGate(203, -235, 68, 66, 40, NodeShape.Chip, COL_ENAMEL_CRIMSON, "HA0", `S=${sig.ha0Sum} C=${sig.ha0Cout}`, sig.ha0Sum | sig.ha0Cout);

      // Stage 2: 4-bit Binary Popcount Output (s3..s0)
      mkGate(204, -142, -74, 72, 46, NodeShape.Chip, COL_GATE_XOR, "POPCNT", `N=${sig.neighborCount} (${sig.s3}${sig.s2}${sig.s1}${sig.s0})`, sig.neighborCount > 0 ? 1 : 0);
      mkGate(205, -138, 22, 64, 38, NodeShape.GateNot, COL_GATE_NOT, "NOT", `HI=0`, (sig.s3 === 0 && sig.s2 === 0) ? 1 : 0);

      // Stage 3: Exact Combinational B3/S23 Rule Gates
      mkGate(206, -42, -96, 62, 40, NodeShape.GateAnd, COL_GATE_AND, "IS_3", `=${sig.is3}`, sig.is3);
      mkGate(207, -42, -22, 62, 40, NodeShape.GateAnd, COL_GATE_AND, "IS_2", `=${sig.is2}`, sig.is2);
      mkGate(208, -42, 52, 62, 40, NodeShape.GateAnd, COL_GATE_AND, "SURV", `=${sig.survive}`, sig.survive);
      mkGate(209, 44, -42, 64, 42, NodeShape.GateOr, COL_GATE_OR, "NEXT", `=${sig.nextAlive}`, sig.nextAlive);

      // Stage 4: Mux2 Seed Loader -> Clocked DFF Flip-Flop
      mkGate(210, 124, -42, 52, 42, NodeShape.Hexagon, COL_GATE_XOR, "MUX2", `D=${sig.nextAlive}`, sig.nextAlive);
      mkGate(211, 192, -46, 62, 50, NodeShape.Chip, COL_ENAMEL_CRIMSON, `DFF ${sig.row},${sig.col}`, `Q=${sig.alive}`, sig.alive);

      // Live signal wires between real gates!
      emitBezierWire(buf, -169, -88, -142, -62, 2.2, phase, (sig.fa0Sum | sig.fa0Cout) === 1);
      emitBezierWire(buf, -169, 0, -142, -51, 2.2, phase, (sig.fa1Sum | sig.fa1Cout) === 1);
      emitBezierWire(buf, -169, 88, -142, -40, 2.2, phase, (sig.ha0Sum | sig.ha0Cout) === 1);
      emitBezierWire(buf, -70, -56, -42, -76, 2.4, phase, sig.s1 === 1);
      emitBezierWire(buf, -70, -44, -42, -2, 2.4, phase, sig.s1 === 1);
      emitBezierWire(buf, -74, 41, -42, -64, 2.0, phase, sig.s3 === 0 && sig.s2 === 0);
      emitBezierWire(buf, 20, -76, 44, -30, 2.5, phase, sig.is3 === 1);
      emitBezierWire(buf, 20, -2, -42, 64, 2.0, phase, sig.is2 === 1);
      emitBezierWire(buf, 20, 72, 44, -12, 2.5, phase, sig.survive === 1);
      emitBezierWire(buf, 108, -21, 124, -21, 2.6, phase, sig.nextAlive === 1);
      emitBezierWire(buf, 176, -21, 192, -21, 2.6, phase, sig.nextAlive === 1);
      // Feedback wire from DFF Q back to AND SURV
      buf.pushEdge(223, 4, 223, 118, -11, 118, -11, 92, 2.0, (phase + 0.5) % 1, sig.alive ? COL_WIRE_ACTIVE : COL_WIRE_IDLE, sig.alive, 1);
      return;
    }

    // --- L4 SILICON (250x..200,000x): Sub-micron MOSFET Gate Oxide & Channel Diffusion Wells (exact f64!) ---
    if (lod === "L4 SILICON") {
      const sig = this.circuit.cellSignals(this.selectedCell);
      const scale = 1e-3; // 1e-3 world units -> crisp at zoom 250..200,000!
      const s = (v: number): number => v * scale;
      buf.extent = { minX: s(-320), minY: s(-200), maxX: s(320), maxY: s(200) };
      const channelOn = sig.nextAlive === 1 && !sig.pmosCut && !sig.cmosContention;
      const emitWell = (
        key: number, x: number, y: number, w: number, h: number,
        shape: NodeShapeId, fill: number, title: string, sub: string, hot: number,
      ): void => {
        let flags = withShapeFlag(hot ? NODE_FLAG_CRIMSON : 0, shape);
        if (key === hoveredKey) flags |= NODE_FLAG_HOVERED;
        if (key === selectedKey) flags |= NODE_FLAG_SELECTED;
        buf.pushNode(
          s(x), s(y), s(w), s(h), s(12), 0, 0, s(8),
          hot ? fill : COL_OBSIDIAN_CARD,
          hot ? COL_BORDER_HOT : COL_BORDER_DIM,
          flags, 1, key,
          { key, title, subtitle: sub, badge: "14nm", valueNorm: hot, accentHex: hot ? "#f75c40" : "#555a66", isCompound: false },
        );
      };

      emitWell(401, -240, -140, 480, 56, NodeShape.Rect, COL_ENAMEL_CRIMSON, "POLYSILICON GATE", sig.pmosCut ? "CUT / OPEN (Hi-Z)" : `Vgs = ${channelOn ? "3.3V" : "0.0V"}`, sig.pmosCut ? 0 : 1);
      emitWell(402, -210, -76, 420, 34, NodeShape.Pill, COL_GATE_AND, "SiO2 GATE OXIDE", "1.4nm DIELECTRIC", 1);
      emitWell(403, -240, -28, 130, 110, NodeShape.Chip, COL_MOS_P, "p+ SOURCE", "VDD INJECTOR", 1);
      emitWell(404, -90, -18, 180, 90, NodeShape.Hexagon, sig.cmosContention ? COL_GATE_NOT : COL_GATE_XOR, "INVERSION CHANNEL", sig.cmosContention ? "SHORT CONTENTION X" : channelOn ? "CARRIER DRIFT" : "DEPLETION", channelOn || sig.cmosContention ? 1 : 0);
      emitWell(405, 110, -28, 130, 110, NodeShape.Chip, COL_MOS_N, "p+ DRAIN", `OUT=${sig.nextAlive}`, sig.nextAlive);
      emitWell(406, -240, 98, 480, 44, NodeShape.Rect, COL_OBSIDIAN_CARD, "n-WELL SUBSTRATE", `CELL [${sig.row},${sig.col}] · ZOOM TO L5 ATOMIC`, 0);

      emitBezierWire(buf, s(-110), s(27), s(-90), s(27), s(6), phase, channelOn);
      emitBezierWire(buf, s(90), s(27), s(110), s(27), s(6), (phase + 0.35) % 1, channelOn);
      return;
    }

    // --- L5 ATOMIC (200,000x -> 10^8x = 10^12x total zoom span!): Silicon <100> Diamond Lattice in f64! ---
    if (lod === "L5 ATOMIC") {
      const sig = this.circuit.cellSignals(this.selectedCell);
      const a0 = 1.6e-6; // 1.6 micro-world-units spacing -> razor-sharp at zoom = 1e8!
      buf.extent = { minX: -a0 * 4, minY: -a0 * 3, maxX: a0 * 4, maxY: a0 * 3 };
      const currentActive = sig.nextAlive === 1 || sig.cmosContention;
      let idx = 0;
      for (let r = -2; r <= 2; r += 1) {
        for (let c = -2; c <= 2; c += 1) {
          const ax = c * a0 + (r % 2 !== 0 ? a0 * 0.25 : 0);
          const ay = r * a0 * 0.85;
          const sz = a0 * 0.44;
          const key = 500 + idx;
          const hot = currentActive && ((r + c) & 1) === 0;
          const isFaultAtom = sig.cmosContention && r === 0 && c === 0;
          buf.pushNode(
            ax - sz * 0.5, ay - sz * 0.5, sz, sz, sz * 0.18, 0, 0, sz * 0.4,
            isFaultAtom ? COL_GATE_NOT : hot ? COL_ENAMEL_CRIMSON : COL_OBSIDIAN_CARD,
            isFaultAtom ? COL_BORDER_BONE : hot ? COL_BORDER_HOT : COL_BORDER_DIM,
            withShapeFlag(hot ? NODE_FLAG_CRIMSON : 0, NodeShape.Circle),
            1, key,
            {
              key,
              title: isFaultAtom ? "Si* X" : "Si-14",
              subtitle: isFaultAtom ? "SHORT!" : hot ? "e- DRIFT" : "5.43Å",
              badge: "",
              valueNorm: hot ? 1 : 0.25,
              accentHex: isFaultAtom ? "#f7f2e8" : "#f75c40",
              isCompound: false,
            },
          );
          if (c < 2) {
            const nx = (c + 1) * a0 + (r % 2 !== 0 ? a0 * 0.25 : 0);
            emitBezierWire(buf, ax + sz * 0.5, ay, nx - sz * 0.5, ay, sz * 0.14, (phase + idx * 0.09) % 1, currentActive);
          }
          if (r < 2) {
            const ny = (r + 1) * a0 * 0.85;
            const nx = c * a0 + ((r + 1) % 2 !== 0 ? a0 * 0.25 : 0);
            emitBezierWire(buf, ax, ay + sz * 0.5, nx, ny - sz * 0.5, sz * 0.12, (phase + idx * 0.13) % 1, hot);
          }
          idx += 1;
        }
      }
      return;
    }

    // --- L3 TRANSISTORS: Live CMOS PMOS Pull-Up / NMOS Pull-Down Switch Network of OR NEXT Gate! ---
    if (lod === "L3 CMOS") {
      const sig = this.circuit.cellSignals(this.selectedCell);
      buf.extent = { minX: -145, minY: -86, maxX: 145, maxY: 86 };
      const inA = sig.is3;
      const inB = sig.survive;
      const norOut = (inA | inB) ? 0 : 1;
      const outY = sig.nextAlive;

      const emitPart = (
        key: number, x: number, y: number, w: number, h: number, shape: NodeShapeId, fill: number, title: string, sub: string, on: number,
      ): void => {
        let flags = withShapeFlag(on ? NODE_FLAG_CRIMSON : 0, shape);
        if (key === hoveredKey) flags |= NODE_FLAG_HOVERED;
        if (key === selectedKey) flags |= NODE_FLAG_SELECTED;
        buf.pushNode(
          x, y, w, h, on ? 10 : 6, 0, 0, 5,
          on ? fill : COL_OBSIDIAN_CARD,
          key === selectedKey ? COL_BORDER_BONE : on ? COL_BORDER_HOT : COL_BORDER_DIM,
          flags, 1, key,
          { key, title, subtitle: sub, badge: "", valueNorm: on, accentHex: on ? "#f7f2e8" : "#555a66", isCompound: false },
        );
      };

      // VDD +3.3V top rail & GND 0V bottom rail
      emitPart(300, -136, -80, 272, 20, NodeShape.Rect, COL_ENAMEL_CRIMSON, "VDD +3.3V RAIL", `CELL [${sig.row},${sig.col}] CMOS`, 1);
      emitPart(301, -136, 58, 272, 20, NodeShape.Rect, sig.cmosContention ? COL_GATE_NOT : COL_OBSIDIAN_CARD, "GND 0.0V RAIL", sig.cmosContention ? "SHORT FAULT -> X!" : "STATIC CMOS OR-NEXT", sig.cmosContention ? 1 : 0);

      // PMOS pull-up series pair (ON when gate input == 0, or OPEN Hi-Z if CUT_PMOS injected!)
      emitPart(302, -120, -48, 52, 30, NodeShape.Diamond, sig.pmosCut ? COL_GATE_NOT : COL_MOS_P, "PMOS1", sig.pmosCut ? "CUT/Z" : inA === 0 ? "ON" : "OFF", sig.pmosCut ? 0 : inA === 0 ? 1 : 0);
      emitPart(303, -52, -48, 52, 30, NodeShape.Diamond, COL_MOS_P, "PMOS2", inB === 0 ? "ON" : "OFF", inB === 0 ? 1 : 0);
      // NMOS pull-down parallel pair (ON when gate input == 1)
      emitPart(304, -120, 18, 52, 30, NodeShape.Circle, COL_MOS_N, "NMOS3", inA === 1 ? "ON" : "OFF", inA);
      emitPart(305, -52, 18, 52, 30, NodeShape.Circle, COL_MOS_N, "NMOS4", inB === 1 ? "ON" : "OFF", inB);

      // Inverter stage PMOS/NMOS -> NEXT output node
      emitPart(306, 22, -44, 48, 30, NodeShape.Diamond, COL_MOS_P, "P-INV", norOut === 0 ? "ON" : "OFF", norOut === 0 ? 1 : 0);
      emitPart(307, 22, 14, 48, 30, NodeShape.Circle, COL_MOS_N, "N-INV", norOut === 1 ? "ON" : "OFF", norOut);
      emitPart(308, 86, -18, 52, 36, NodeShape.Hexagon, sig.cmosContention ? COL_GATE_NOT : COL_ENAMEL_CRIMSON, "NEXT", sig.cmosContention ? "CONT X" : outY ? "3.3V" : "0.0V", outY || (sig.cmosContention ? 1 : 0));

      // CMOS conduction paths
      emitBezierWire(buf, -94, -60, -94, -48, 1.8, phase, !sig.pmosCut);
      emitBezierWire(buf, -68, -33, -52, -33, 1.8, phase, !sig.pmosCut && inA === 0);
      emitBezierWire(buf, 0, -33, 22, -29, 1.8, phase, norOut === 1);
      emitBezierWire(buf, -94, 18, 22, 29, 1.6, phase, norOut === 1);
      emitBezierWire(buf, -26, 18, 22, 29, 1.6, phase, norOut === 1);
      emitBezierWire(buf, 46, -60, 46, -44, 1.8, phase, true);
      emitBezierWire(buf, 70, -29, 86, -4, 2.0, phase, outY === 1 || sig.cmosContention);
      emitBezierWire(buf, 70, 29, 86, 4, 1.8, phase, outY === 0);
      emitBezierWire(buf, -94, 48, -94, 60, 1.6, phase, inA === 1);
      emitBezierWire(buf, -26, 48, -26, 60, 1.6, phase, inB === 1);
      emitBezierWire(buf, 46, 44, 46, 60, 1.6, phase, norOut === 1);
      if (sig.cmosContention) {
        // Live red short-circuit arc from NEXT directly to GND rail!
        emitBezierWire(buf, 112, 18, 112, 58, 3.2, (phase * 2) % 1, true);
      }
      return;
    }

    // --- L0 BOARD & L1 CELLS: Heterogeneous Hardware Component Nodes on the System Board! ---
    const o10 = this.blockOffsets[10]!;
    const o11 = this.blockOffsets[11]!;
    const o12 = this.blockOffsets[12]!;
    const o13 = this.blockOffsets[13]!;

    // 1. Clock Oscillator Node (with custom live scrolling square-wave oscilloscope!)
    const clkX = -575 + o10.dx;
    const clkY = -215 + o10.dy;
    buf.pushNode(
      clkX, clkY, 210, 195, 16, 0, 0, 10,
      COL_OBSIDIAN_CARD,
      selectedKey === 10 ? COL_BORDER_BONE : oscHigh ? COL_BORDER_HOT : COL_BORDER_DIM,
      (hoveredKey === 10 ? NODE_FLAG_HOVERED : 0) | (selectedKey === 10 ? NODE_FLAG_SELECTED : 0),
      1, 10,
      {
        key: 10,
        title: "CLOCK OSC",
        subtitle: `${this.hz.toFixed(1)} Hz · CLK#${this.circuit.generation}`,
        badge: oscHigh ? "HI" : "LO",
        valueNorm: oscHigh ? 1 : 0,
        accentHex: "#f75c40",
        isCompound: true,
      },
    );
    buf.widgets.push({
      kind: "oscilloscope",
      x: clkX + 14,
      y: clkY + 62,
      w: 182,
      h: 118,
      z: 17,
      hz: this.hz,
      phase: oscPhase,
      high: oscHigh,
    });

    // 2. Pattern / Program Switch Bank Node (with 4 clickable protruding toggle pins!)
    const swX = -575 + o11.dx;
    const swY = 15 + o11.dy;
    buf.pushNode(
      swX, swY, 210, 200, 16, 0, 0, 10,
      COL_OBSIDIAN_CARD,
      selectedKey === 11 ? COL_BORDER_BONE : COL_BORDER_DIM,
      (hoveredKey === 11 ? NODE_FLAG_HOVERED : 0) | (selectedKey === 11 ? NODE_FLAG_SELECTED : 0),
      1, 11,
      {
        key: 11,
        title: "SWITCH BANK",
        subtitle: "CLICK PIN TO LOAD",
        badge: "4P DIP",
        valueNorm: 1,
        accentHex: "#dc1f3a",
        isCompound: true,
      },
    );
    for (let i = 0; i < PROGRAMS.length; i += 1) {
      const p = PROGRAMS[i]!;
      buf.pins.push({
        id: `cpu-sw-${p}`,
        x: swX + 216,
        y: swY + 74 + i * 31,
        radius: 6.5,
        high: this.circuit.program === p,
        interactive: true,
        label: p,
        side: "right",
      });
    }

    // 3. 64-Cell Silicon Gate Array IC Node (Solid Chip at L0, Glass Chassis showing 64 Cell nodes at L1!)
    const icX = -295 + o12.dx;
    const icY = -215 + o12.dy;
    const isExpanded = lod === "L1 CELLS";
    buf.pushNode(
      icX, icY, 420, 430, isExpanded ? 6 : 20, 0, 0, 12,
      isExpanded ? COL_GLASS_CHASSIS : COL_ENAMEL_CRIMSON,
      selectedKey === 12 ? COL_BORDER_BONE : COL_BORDER_HOT,
      withShapeFlag(
        (isExpanded ? NODE_FLAG_GLASS : NODE_FLAG_CRIMSON | NODE_FLAG_PROXY) |
          (hoveredKey === 12 ? NODE_FLAG_HOVERED : 0) |
          (selectedKey === 12 ? NODE_FLAG_SELECTED : 0),
        NodeShape.Chip,
      ),
      1, 12,
      {
        key: 12,
        title: this.circuit.program === "SILHOUETTE" ? "SILHOUETTE (TS ROM)" : "LIFE-64 WASM IC",
        subtitle: this.circuit.program === "SILHOUETTE"
          ? `TS 16-FRAME ROM · ${this.circuit.aliveCount()}/64 LEDS`
          : `${this.circuit.gateCount.toLocaleString()} BLOOD GATES · ${this.circuit.aliveCount()}/64 ALIVE`,
        badge: isExpanded ? "64 CELLS" : this.circuit.isWasmBacked ? "WASM" : "ROM",
        valueNorm: this.circuit.aliveCount() / 32,
        accentHex: "#f75c40",
        isCompound: true,
      },
    );

    // 4. Interactive Live 8x8 Crimson LED Matrix Display Screen Node!
    const ledX = 205 + o13.dx;
    const ledY = -215 + o13.dy;
    buf.pushNode(
      ledX, ledY, 360, 430, 18, 0, 0, 12,
      COL_OBSIDIAN_CARD,
      selectedKey === 13 ? COL_BORDER_BONE : COL_BORDER_HOT,
      (hoveredKey === 13 ? NODE_FLAG_HOVERED : 0) | (selectedKey === 13 ? NODE_FLAG_SELECTED : 0),
      1, 13,
      {
        key: 13,
        title: "LED MATRIX 8×8",
        subtitle: this.circuit.program === "SILHOUETTE"
          ? `ROM FRAME ${this.circuit.romFrameIndex + 1}/16 · CLICK LED`
          : `LIVE DFF DISPLAY · CLICK PIXEL`,
        badge: "SCREEN",
        valueNorm: this.circuit.aliveCount() / 32,
        accentHex: "#f7091d",
        isCompound: true,
      },
    );
    buf.widgets.push({
      kind: "led-matrix",
      x: ledX + 19,
      y: ledY + 75,
      w: 322,
      h: 322,
      z: 19,
      cols: 8,
      rows: 8,
      pixels: this.circuit.grid,
      selectedCell: this.selectedCell,
      flippedMask: this.circuit.flippedMask,
      divergedMask: this.circuit.divergedMask,
    });

    // Glowing inter-component board buses!
    emitBezierWire(buf, clkX + 210, clkY + 95, icX, icY + 115, 4.2, phase, oscHigh);
    emitBezierWire(buf, swX + 216, swY + 115, icX, icY + 305, 4.6, (phase + 0.3) % 1, true);
    // 64-bit parallel data bus from Silicon IC -> LED Matrix Screen (4 arterial lanes!)
    for (let lane = 0; lane < 4; lane += 1) {
      const ly = icY + 125 + lane * 62;
      const laneHot = this.circuit.aliveCount() > lane * 2;
      emitBezierWire(buf, icX + 420, ly, ledX, ly, 4.0, (phase + lane * 0.22) % 1, laneHot);
    }

    // At L1 CELLS: emit all 64 individual Cell Subcircuit nodes inside the translucent Silicon IC!
    if (isExpanded) {
      const ax = icX + 20;
      const ay = icY + 65;
      for (let r = 0; r < 8; r += 1) {
        for (let c = 0; c < 8; c += 1) {
          const idx = r * 8 + c;
          const alive = this.circuit.grid[idx]! === 1;
          const isSel = idx === this.selectedCell;
          const cx = ax + c * 48;
          const cy = ay + r * 44;
          const key = 100 + idx;
          let flags = withShapeFlag(alive ? NODE_FLAG_CRIMSON : 0, isSel ? NodeShape.Hexagon : NodeShape.Rect);
          if (key === hoveredKey) flags |= NODE_FLAG_HOVERED;
          if (isSel || key === selectedKey) flags |= NODE_FLAG_SELECTED;
          buf.pushNode(
            cx, cy, 42, 38, alive ? 15 : 10, 0, 0, 5,
            alive ? COL_ENAMEL_CRIMSON : COL_OBSIDIAN_CARD,
            isSel ? COL_BORDER_BONE : alive ? COL_BORDER_HOT : COL_BORDER_DIM,
            flags, 1, key,
            {
              key,
              title: `${r},${c}`,
              subtitle: alive ? "1" : "0",
              badge: "",
              valueNorm: alive ? 1 : 0,
              accentHex: alive ? "#f75c40" : "#555a66",
              isCompound: false,
            },
          );
          if (c < 7 && alive) {
            emitBezierWire(buf, cx + 42, cy + 19, cx + 48, cy + 19, 1.8, phase, true);
          }
        }
      }
    }
  }
}

// ============================================================================
// WORLD 2: Real 5-Layer Blood WASM Digit-Classifier CNN (`vein_cnn_predict`)
// ============================================================================

// Lightweight 6-channel 3x3 edge-feature visualization only; real inference & softmax
// run 100% inside Blood WASM (`vein_cnn.DigitCnn` via `vein_cnn_predict`).
const VISUAL_KERNELS: readonly (readonly number[])[] = [
  [-1, -1, -1, 2, 2, 2, -1, -1, -1],
  [-1, 2, -1, -1, 2, -1, -1, 2, -1],
  [2, -1, -1, -1, 2, -1, -1, -1, 2],
  [-1, -1, 2, -1, 2, -1, 2, -1, -1],
  [-1, -1, -1, -1, 8, -1, -1, -1, -1],
  [1, 1, 0, 1, -3, 0, 0, 0, 1],
];

export interface CnnTelemetry {
  readonly predicted: number;
  readonly confidence: number;
  readonly probs: readonly number[];
  readonly pixels: readonly number[];
  readonly wasmBacked: boolean;
}

export class CnnWorld {
  public readonly pixels = new Float32Array(64);
  public readonly poolOut = new Float32Array(6 * 3 * 3);
  public readonly probs = new Float32Array(10);
  public predicted = 0;
  public wasmBacked = false;
  private wasm: VeinWasmEngine | null = null;
  private pendingDigit = 7;

  public attachWasm(engine: VeinWasmEngine): void {
    this.wasm = engine;
    this.loadDigit(this.pendingDigit);
  }

  private updateVisualActivations(): void {
    const conv = new Float32Array(36);
    for (let c = 0; c < 6; c += 1) {
      const k = VISUAL_KERNELS[c]!;
      for (let y = 0; y < 6; y += 1) {
        for (let x = 0; x < 6; x += 1) {
          let sum = 0;
          for (let ky = 0; ky < 3; ky += 1) {
            for (let kx = 0; kx < 3; kx += 1) {
              sum += this.pixels[(y + ky) * 8 + (x + kx)]! * k[ky * 3 + kx]!;
            }
          }
          conv[y * 6 + x] = Math.max(0, sum * 0.25);
        }
      }
      for (let py = 0; py < 3; py += 1) {
        for (let px = 0; px < 3; px += 1) {
          this.poolOut[c * 9 + py * 3 + px] = Math.max(
            conv[py * 2 * 6 + px * 2]!,
            conv[py * 2 * 6 + px * 2 + 1]!,
            conv[(py * 2 + 1) * 6 + px * 2]!,
            conv[(py * 2 + 1) * 6 + px * 2 + 1]!,
          );
        }
      }
    }
  }

  public forward(): void {
    this.updateVisualActivations();
    if (this.wasm === null) {
      this.wasmBacked = false;
      return;
    }
    const pred = this.wasm.predictDigit(this.pixels);
    this.predicted = pred.digit;
    this.probs.set(pred.probs);
    this.wasmBacked = true;
  }

  public loadDigit(digit: number): void {
    this.pendingDigit = digit % 10;
    if (this.wasm === null) return;
    const canon = this.wasm.canonicalDigit(this.pendingDigit);
    this.pixels.set(canon);
    this.forward();
  }

  public clearPixels(): void {
    this.pixels.fill(0);
    this.forward();
  }

  public setPixel(idx: number, val: number): void {
    if (idx < 0 || idx >= 64) return;
    this.pixels[idx] = val;
    this.forward();
  }

  public telemetry(): CnnTelemetry {
    return {
      predicted: this.predicted,
      confidence: this.probs[this.predicted] ?? 0,
      probs: Array.from(this.probs),
      pixels: Array.from(this.pixels),
      wasmBacked: this.wasmBacked,
    };
  }

  public emit(time: number, hoveredKey: number, selectedKey: number, buf: DrawListBuffer): void {
    buf.extent = { minX: -540, minY: -340, maxX: 520, maxY: 360 };
    const phase = (time * 1.1) % 1;
    // Column 0: Input 8x8 grid node
    buf.pushNode(
      -520, -120, 210, 240, 20, 0, 0, 10,
      COL_ENAMEL_CRIMSON, COL_BORDER_HOT, NODE_FLAG_CRIMSON, 1, 1,
      {
        key: 1,
        title: "INPUT 8x8 RETINA",
        subtitle: `WASM PRED: ${this.predicted}  (${Math.round((this.probs[this.predicted] ?? 0) * 100)}%)`,
        badge: this.wasmBacked ? "BLOOD CNN" : "LOADING",
        valueNorm: this.probs[this.predicted] ?? 0,
        accentHex: "#f75c40",
        isCompound: false,
      },
    );

    // Column 1: 6 Conv2d + MaxPool Feature Maps
    const fmapNames = ["HORIZ", "VERT", "DIAG \\", "DIAG /", "CENTER", "LOOP"];
    for (let c = 0; c < 6; c += 1) {
      let meanAct = 0;
      for (let i = 0; i < 9; i += 1) meanAct += this.poolOut[c * 9 + i]!;
      meanAct = Math.min(1, meanAct / 6.0);
      const y = -275 + c * 96;
      const key = 10 + c;
      const hot = meanAct > 0.25;
      buf.pushNode(
        -210, y, 165, 76, 12 + meanAct * 14, 0, 0, 8,
        hot ? COL_ENAMEL_CRIMSON : COL_OBSIDIAN_CARD,
        key === selectedKey ? COL_BORDER_BONE : hot ? COL_BORDER_HOT : COL_BORDER_DIM,
        (hot ? NODE_FLAG_CRIMSON : 0) | (key === hoveredKey ? NODE_FLAG_HOVERED : 0),
        1, key,
        {
          key,
          title: `CONV[${c}] ${fmapNames[c]}`,
          subtitle: `ACT ${meanAct.toFixed(2)}`,
          badge: "3x3+POOL",
          valueNorm: meanAct,
          accentHex: "#f75c40",
          isCompound: false,
        },
      );
      emitBezierWire(buf, -310, 0, -210, y + 38, 1.8 + meanAct * 3.0, (phase + c * 0.12) % 1, hot);
    }

    // Column 2: 8 Representative Dense Hidden Neurons driven by real Blood softmax + pool channels
    for (let h = 0; h < 8; h += 1) {
      const srcC = h % 6;
      const pBoost = this.probs[h] ?? 0;
      const act = Math.min(1, (this.poolOut[srcC * 9 + 4]! * 0.4 + pBoost * 0.9));
      const y = -280 + h * 72;
      const key = 30 + h;
      const hot = act > 0.22;
      buf.pushNode(
        60, y, 130, 54, 10 + act * 14, 0, 0, 7,
        hot ? COL_ENAMEL_CRIMSON : COL_OBSIDIAN_CARD,
        hot ? COL_BORDER_HOT : COL_BORDER_DIM,
        hot ? NODE_FLAG_CRIMSON : 0,
        1, key,
        {
          key,
          title: `DENSE H${h * 2}`,
          subtitle: `ReLU ${act.toFixed(2)}`,
          badge: "",
          valueNorm: act,
          accentHex: "#f75c40",
          isCompound: false,
        },
      );
      emitBezierWire(buf, -45, -275 + srcC * 96 + 38, 60, y + 27, 1.4 + act * 2.4, (phase + h * 0.08) % 1, hot);
    }

    // Column 3: 10 Softmax Output Digit Nodes (0..9) from Blood WASM `vein_cnn_predict`!
    for (let d = 0; d < 10; d += 1) {
      const p = this.probs[d] ?? 0;
      const y = -310 + d * 64;
      const key = 60 + d;
      const isWinner = d === this.predicted;
      buf.pushNode(
        310, y, 175, 48, 12 + p * 22, 0, 0, 7,
        isWinner ? COL_ENAMEL_CRIMSON : COL_OBSIDIAN_CARD,
        isWinner ? COL_BORDER_BONE : p > 0.1 ? COL_BORDER_HOT : COL_BORDER_DIM,
        (isWinner ? NODE_FLAG_CRIMSON | NODE_FLAG_SELECTED : 0) | (key === hoveredKey ? NODE_FLAG_HOVERED : 0),
        1, key,
        {
          key,
          title: `DIGIT ${d}`,
          subtitle: `${(p * 100).toFixed(1)}%`,
          badge: isWinner ? "ARGMAX" : "",
          valueNorm: p,
          accentHex: isWinner ? "#f7f2e8" : "#dc1f3a",
          isCompound: false,
        },
      );
      if (p > 0.08 || isWinner) {
        for (let h = 0; h < 8; h += 2) {
          emitBezierWire(buf, 190, -280 + h * 72 + 27, 310, y + 24, 1.5 + p * 3.5, (phase + d * 0.07) % 1, isWinner);
        }
      }
    }
  }
}

// ============================================================================
// WORLD 3: Live Blood Shader Node Graph (Real WGSL Compiler + Live Modulation)
// ============================================================================

export interface ShaderNodeDef {
  readonly key: number;
  x: number;
  y: number;
  readonly w: number;
  readonly h: number;
  readonly title: string;
  readonly op: string;
  readonly paramKey?: keyof BloodShaderParams;
}

export interface ShaderEdgeDef {
  readonly id: number;
  readonly from: number;
  readonly to: number;
  enabled: boolean;
}

export class ShaderWorld {
  public revision = 0;
  public readonly nodes: ShaderNodeDef[] = [
    { key: 1, x: -460, y: -170, w: 165, h: 78, title: "UV + TIME", op: "Input" },
    { key: 2, x: -460, y: -40, w: 165, h: 78, title: "NOISE 2D", op: "fBM", paramKey: "grainDensity" },
    { key: 3, x: -460, y: 90, w: 165, h: 78, title: "RIPPLE FIELD", op: "SWE", paramKey: "rippleStrength" },
    { key: 4, x: -190, y: -140, w: 190, h: 86, title: "BEER-LAMBERT", op: "Absorb", paramKey: "absorption" },
    { key: 5, x: -190, y: 10, w: 190, h: 86, title: "VISCOSITY", op: "Casson", paramKey: "viscosity" },
    { key: 6, x: -190, y: 150, w: 190, h: 86, title: "FRESNEL BONE", op: "4-Lobe", paramKey: "specularBone" },
    { key: 7, x: 110, y: -30, w: 220, h: 120, title: "OUTPUT SURFACE", op: "BloodPBR", paramKey: "pulseSpeed" },
  ];

  public readonly edges: ShaderEdgeDef[] = [
    { id: 0, from: 1, to: 4, enabled: true },
    { id: 1, from: 2, to: 4, enabled: true },
    { id: 2, from: 3, to: 5, enabled: true },
    { id: 3, from: 2, to: 6, enabled: true },
    { id: 4, from: 4, to: 7, enabled: true },
    { id: 5, from: 5, to: 7, enabled: true },
    { id: 6, from: 6, to: 7, enabled: true },
  ];

  public effectiveParams(raw: BloodShaderParams): BloodShaderParams {
    const beerOn = this.edges[4]!.enabled;
    const viscOn = this.edges[5]!.enabled;
    const specOn = this.edges[6]!.enabled;
    const grainOn = this.edges[1]!.enabled;
    const rippleOn = this.edges[2]!.enabled;
    return {
      absorption: beerOn ? raw.absorption : 0.25,
      viscosity: viscOn ? raw.viscosity : 0.35,
      rippleStrength: rippleOn ? raw.rippleStrength : 0.15,
      specularBone: specOn ? raw.specularBone : 0.1,
      grainDensity: grainOn ? raw.grainDensity : 0.0,
      pulseSpeed: raw.pulseSpeed,
    };
  }

  public compileWgsl(raw: BloodShaderParams, wasm: VeinWasmEngine | null): string {
    if (wasm === null) {
      return "// Waiting for Blood WASM (vein_shader_compile_wgsl)...";
    }
    const p = this.effectiveParams(raw);
    return wasm.compileShaderWgsl({
      preset: 0,
      density: p.absorption * 1.8,
      rippleFreq: p.rippleStrength * 12.0,
    });
  }

  /**
   * D3 Real Live GLSL Dispatch: compiles the active wired ShaderWorld node topology
   * AND live dragged node offsets into an executable GLSL ES 3.00 surface expression
   * dispatched directly into BloodRenderer's WebGL2 surface fragment shader!
   */
  public compileSurfaceGlsl(raw: BloodShaderParams): {
    readonly snippet: string;
    readonly activeOps: readonly string[];
  } {
    const beerOn = this.edges[4]!.enabled;
    const viscOn = this.edges[5]!.enabled;
    const specOn = this.edges[6]!.enabled;
    const noiseOn = this.edges[1]!.enabled;
    const rippleOn = this.edges[2]!.enabled;
    const p = this.effectiveParams(raw);

    // Dragging nodes shifts live procedural frequency / phase / gain directly in compiled GLSL!
    const nNoise = this.nodes[1]!;
    const nRipple = this.nodes[2]!;
    const nBeer = this.nodes[3]!;
    const nFresnel = this.nodes[5]!;
    const noiseFreq = Math.max(0.6, Math.min(4.2, 1.45 + (nNoise.x + 460) * 0.004));
    const rippleFreq = Math.max(0.8, Math.min(6.0, 2.2 + (nRipple.y - 90) * 0.008));
    const beerBoost = Math.max(0.5, Math.min(2.4, p.absorption + (nBeer.y + 140) * 0.003));
    const rimBoost = Math.max(0.4, Math.min(2.2, p.specularBone + (nFresnel.x + 190) * 0.003));

    const ops: string[] = [];
    const lines: string[] = [
      "vec3 veinCustomSurface(",
      "  vec3 body, vec3 envRefl, vec2 wp, vec3 N, vec3 V,",
      "  float h, float meniscus, float ag, float fresnel, float uTime",
      ") {",
      "  vec3 col = body;",
    ];

    if (noiseOn) {
      ops.push("NOISE_FBM");
      lines.push(
        `  float veinFbm = fbm2(wp * ${noiseFreq.toFixed(3)} + vec2(uTime * 0.14, -uTime * 0.11));`,
        "  float veinMask = smoothstep(0.46, 0.78, veinFbm);",
        "  col = mix(col, COL_ART * 0.62 + COL_EMBER * 0.18, veinMask * 0.34);",
      );
    }

    if (rippleOn) {
      ops.push("RIPPLE_CAUSTIC");
      lines.push(
        `  float caustic = pow(0.5 + 0.5 * sin(length(wp) * ${rippleFreq.toFixed(3)} - uTime * ${(p.pulseSpeed * 2.4).toFixed(3)} + h * 4.5), 4.0);`,
        `  col += COL_RUBY * caustic * ${(0.18 * p.rippleStrength).toFixed(3)} * (0.4 + ag);`,
      );
    }

    if (beerOn) {
      ops.push("BEER_LAMBERT");
      lines.push(
        `  vec3 beerAtten = exp(-vec3(0.32, 2.90, 3.80) * ${(beerBoost * 0.42).toFixed(3)} * (1.0 - meniscus * 0.65));`,
        "  col = mix(col * beerAtten + COL_WINE_D * 0.25, col + COL_RUBY * meniscus * 0.28, 0.52);",
      );
    } else {
      lines.push("  col = mix(col, COL_OBS + vec3(0.08, 0.06, 0.09), 0.55);");
    }

    if (viscOn) {
      ops.push("CASSON_SHEEN");
      lines.push(
        `  float sheen = smoothstep(0.08, 0.72, abs(N.x) + abs(N.y)) * ${(p.viscosity * 0.22).toFixed(3)};`,
        "  col += COL_EMBER * sheen;",
      );
    }

    if (specOn) {
      ops.push("FRESNEL_BONE");
      lines.push(
        `  float reflMix = clamp(fresnel * ${(1.05 * rimBoost).toFixed(3)}, 0.0, 0.90);`,
        "  col = mix(col, envRefl, reflMix);",
      );
    } else {
      lines.push("  col = mix(col, envRefl, clamp(fresnel * 0.14, 0.0, 0.2));");
    }

    lines.push("  return col;", "}");
    return { snippet: lines.join("\n"), activeOps: ops };
  }

  public emit(
    time: number,
    raw: BloodShaderParams,
    hoveredKey: number,
    selectedKey: number,
    buf: DrawListBuffer,
  ): void {
    buf.extent = { minX: -500, minY: -220, maxX: 380, maxY: 280 };
    const p = this.effectiveParams(raw);
    const phase = (time * p.pulseSpeed) % 1;
    for (const nd of this.nodes) {
      const val = nd.paramKey ? raw[nd.paramKey] : 0.7;
      const norm = Math.max(0, Math.min(1, val / 2.2));
      const isOut = nd.key === 7;
      let flags = isOut ? NODE_FLAG_CRIMSON : 0;
      if (nd.key === hoveredKey) flags |= NODE_FLAG_HOVERED;
      if (nd.key === selectedKey) flags |= NODE_FLAG_SELECTED;
      buf.pushNode(
        nd.x, nd.y, nd.w, nd.h, isOut ? 22 : 16, 0, 0, 9,
        isOut ? COL_ENAMEL_CRIMSON : COL_OBSIDIAN_CARD,
        nd.key === selectedKey ? COL_BORDER_BONE : isOut ? COL_BORDER_HOT : COL_BORDER_DIM,
        flags, 1, nd.key,
        {
          key: nd.key,
          title: nd.title,
          subtitle: nd.paramKey ? `${nd.paramKey} = ${val.toFixed(2)}` : "WORLD SPACE",
          badge: nd.op,
          valueNorm: norm,
          accentHex: "#f75c40",
          isCompound: false,
        },
      );
    }

    for (const e of this.edges) {
      const a = this.nodes.find((n) => n.key === e.from);
      const b = this.nodes.find((n) => n.key === e.to);
      if (!a || !b) continue;
      emitBezierWire(buf, a.x + a.w, a.y + a.h * 0.5, b.x, b.y + b.h * 0.5, e.enabled ? 3.8 : 1.5, phase, e.enabled);
    }
  }
}

// ============================================================================
// WORLD 4: 2,000 Simulated Concurrent Editors + Real @vein/sync Multi-Tab & 1K Chaos
// ============================================================================

export interface CrowdTelemetry {
  readonly editorCount: number;
  readonly opsApplied: number;
  readonly opsPerSec: number;
  readonly cyclesDetected: number;
  readonly activeCells: number;
  readonly multiTabConnected: boolean;
  readonly remotePeerCount: number;
  readonly localPeerId: number;
  readonly dropRate: number;
  readonly partitioned: boolean;
  readonly liveHubDropped: number;
  readonly liveHubDelivered: number;
  readonly liveHubDuplicated: number;
  readonly chaosVerifying: boolean;
  readonly chaosReplicas: number;
  readonly chaosAllDigestsEqual: boolean;
  readonly chaosCycles: number;
  readonly chaosDropped: number;
  readonly chaosDuplicates: number;
  readonly chaosDigestHex: string;
  readonly chaosDurationMs: number;
}

interface RemoteTabPeer {
  x: number;
  y: number;
  vx: number;
  vy: number;
  selectedNode: number;
  color: number;
  lastSeenMs: number;
}

interface CardMovePayload {
  readonly key: number;
  readonly x: number;
  readonly y: number;
  readonly wallMs: number;
  readonly peerId: number;
}

const COL_REMOTE_BONE = packRgba(247, 242, 232, 255);
const MULTI_TAB_CHANNEL = "vein-studio-2k-sim";

export class CrowdWorld {
  public readonly editorCount = 2000;
  public opsApplied = 0;
  public opsPerSec = 0;
  public cyclesDetected = 0;

  public dropRate = 0.2;
  public partitioned = false;
  public readonly localPeerId: number;

  private readonly curX = new Float32Array(2000);
  private readonly curY = new Float32Array(2000);
  private readonly curVx = new Float32Array(2000);
  private readonly curVy = new Float32Array(2000);
  private readonly curTarget = new Uint16Array(2000);
  private readonly curColor = new Uint32Array(2000);

  private readonly boardNodes: DraggableNode[] = [];
  private readonly cardLwwMs = new Float64Array(48);
  private readonly parentOf = new Int32Array(48); // Kleppmann Move-Tree parent table (0 = root)
  private rng = 0x9e37_79b9;
  private opsWindow = 0;
  private opsTimer = 0;

  // Real @vein/sync BroadcastChannel multi-tab state
  private transport: BroadcastChannelTransport | null = null;
  private unsubPresence: (() => void) | null = null;
  private unsubEnvelope: (() => void) | null = null;
  private presenceKeepalive: ReturnType<typeof setInterval> | null = null;
  private readonly remotePeers = new Map<number, RemoteTabPeer>();
  private readonly pendingPeerImpulses: FluidImpulse[] = [];
  private presenceSeq = 0;
  private lastPresenceSentMs = 0;
  private localCursorX = 0;
  private localCursorY = 0;
  private localSelectedNode = 0;

  // Real @vein/sync DeterministicChaosHub live partition state
  private chaosHub: DeterministicChaosHub | null = null;
  private chaosEndpoints: VeinTransport[] = [];
  private chaosTickSeq = 0;

  // Real @vein/sync 1,000-replica off-thread chaos proof
  private chaosWorker: Worker | null = null;
  private chaosJobId = 0;
  private chaosVerifying = false;
  private chaosResult: ChaosSimResult | null = null;
  private chaosDigestHex = "pending";
  private chaosDurationMs = 0;
  private hasTriggeredInitialChaos = false;

  constructor() {
    this.localPeerId = 1 + (Math.floor(Math.random() * 0x7fff_fffe) >>> 0);

    // Build 48 board cards arranged across a 6x8 spatial grid (4x4 spatial viewport cells)
    for (let i = 0; i < 48; i += 1) {
      const col = i % 8;
      const row = Math.floor(i / 8);
      this.boardNodes.push({
        key: i + 1,
        x: -640 + col * 175,
        y: -440 + row * 150,
        w: 136,
        h: 82,
        z: 14,
        title: `CELL-${col}.${row}`,
        subtitle: "PARENT: ROOT",
        badge: `#${i + 1}`,
        valueNorm: ((i * 37) % 100) / 100,
        flags: 0,
      });
      this.parentOf[i] = 0;
    }

    const palette = [
      packRgba(247, 9, 29, 255),
      packRgba(247, 92, 64, 255),
      packRgba(247, 242, 232, 255),
      packRgba(220, 31, 58, 255),
    ];
    for (let i = 0; i < this.editorCount; i += 1) {
      const target = i % this.boardNodes.length;
      const nd = this.boardNodes[target]!;
      this.curX[i] = nd.x + this.rand() * 140;
      this.curY[i] = nd.y + this.rand() * 90;
      this.curVx[i] = (this.rand() - 0.5) * 80;
      this.curVy[i] = (this.rand() - 0.5) * 80;
      this.curTarget[i] = target;
      this.curColor[i] = palette[i % palette.length]!;
    }
  }

  public connectMultiTab(): void {
    if (this.transport === null && typeof BroadcastChannel !== "undefined") {
      const tr = new BroadcastChannelTransport({
        channelName: MULTI_TAB_CHANNEL,
        clientId: `tab-${this.localPeerId}`,
      });
      this.unsubPresence = tr.onPresence((frame: VeinPresenceFrame) => {
        if (frame.replicaId === this.localPeerId) return;
        const prev = this.remotePeers.get(frame.replicaId);
        const now = performance.now();
        this.remotePeers.set(frame.replicaId, {
          x: frame.x,
          y: frame.y,
          vx: frame.vx,
          vy: frame.vy,
          selectedNode: frame.selectedNode,
          color: COL_REMOTE_BONE,
          lastSeenMs: now,
        });
        const moved = !prev || Math.hypot(frame.x - prev.x, frame.y - prev.y) > 4;
        if (moved && this.pendingPeerImpulses.length < 12) {
          this.pendingPeerImpulses.push({
            x: frame.x,
            y: frame.y,
            vx: frame.vx * 0.4,
            vy: frame.vy * 0.4,
            radius: 54,
            strength: 1.5,
          });
        }
      });
      this.unsubEnvelope = tr.onEnvelope((env: VeinWireEnvelope) => {
        this.applyRemoteEnvelope(env);
      });
      void tr.connect().then(() => {
        if (this.transport === tr) {
          this.sendPresenceFrame(this.localCursorX, this.localCursorY, 0, 0, this.localSelectedNode);
        }
      });
      this.transport = tr;
      if (this.presenceKeepalive !== null) clearInterval(this.presenceKeepalive);
      this.presenceKeepalive = setInterval(() => {
        if (this.transport !== null && this.transport.state() === "connected") {
          this.sendPresenceFrame(this.localCursorX, this.localCursorY, 0, 0, this.localSelectedNode);
        }
      }, 1200);
    }

    if (!this.hasTriggeredInitialChaos) {
      this.hasTriggeredInitialChaos = true;
      this.triggerChaosVerification();
    }
  }

  public disconnectMultiTab(): void {
    if (this.presenceKeepalive !== null) {
      clearInterval(this.presenceKeepalive);
      this.presenceKeepalive = null;
    }
    this.unsubPresence?.();
    this.unsubPresence = null;
    this.unsubEnvelope?.();
    this.unsubEnvelope = null;
    this.transport?.disconnect();
    this.transport = null;
    this.remotePeers.clear();
  }

  public dispose(): void {
    this.disconnectMultiTab();
    if (this.chaosWorker !== null) {
      this.chaosWorker.terminate();
      this.chaosWorker = null;
    }
    this.chaosHub = null;
    this.chaosEndpoints = [];
  }

  private sendPresenceFrame(wx: number, wy: number, vx: number, vy: number, selectedNode: number): void {
    if (this.transport === null || this.transport.state() !== "connected") return;
    this.presenceSeq += 1;
    this.transport.sendPresence({
      replicaId: this.localPeerId,
      seq: this.presenceSeq,
      x: wx,
      y: wy,
      vx,
      vy,
      selectedNode: Math.max(0, selectedNode),
      cellLevel: 2,
      cellX: Math.floor((wx + 680) / 360),
      cellY: Math.floor((wy + 480) / 240),
      active: true,
    });
  }

  public broadcastLocalCursor(wx: number, wy: number, vx: number, vy: number, selectedNode: number): void {
    this.localCursorX = wx;
    this.localCursorY = wy;
    this.localSelectedNode = selectedNode;
    if (this.transport === null || this.transport.state() !== "connected") return;
    const now = performance.now();
    if (now - this.lastPresenceSentMs < 45) return;
    this.lastPresenceSentMs = now;
    this.sendPresenceFrame(wx, wy, vx, vy, selectedNode);
  }

  public dragBoardNode(key: number, dwx: number, dwy: number): void {
    const idx = key - 1;
    const nd = this.boardNodes[idx];
    if (!nd) return;
    nd.x += dwx;
    nd.y += dwy;
    const wallMs = Date.now();
    this.cardLwwMs[idx] = wallMs;
    if (this.transport !== null && this.transport.state() === "connected") {
      const payload: CardMovePayload = {
        key,
        x: nd.x,
        y: nd.y,
        wallMs,
        peerId: this.localPeerId,
      };
      this.transport.publish({ kind: "vein.card.move", payload });
    }
  }

  private applyRemoteEnvelope(env: VeinWireEnvelope): void {
    if (env.kind !== "vein.card.move" || typeof env.payload !== "object" || env.payload === null) return;
    const p = env.payload as Partial<CardMovePayload>;
    if (
      typeof p.key !== "number" ||
      typeof p.x !== "number" ||
      typeof p.y !== "number" ||
      typeof p.wallMs !== "number"
    ) {
      return;
    }
    const idx = p.key - 1;
    const nd = this.boardNodes[idx];
    if (!nd) return;
    if (p.wallMs >= (this.cardLwwMs[idx] ?? 0)) {
      this.cardLwwMs[idx] = p.wallMs;
      nd.x = p.x;
      nd.y = p.y;
      this.opsApplied += 1;
      if (this.pendingPeerImpulses.length < 12) {
        this.pendingPeerImpulses.push({
          x: nd.x + nd.w * 0.5,
          y: nd.y + nd.h * 0.5,
          vx: 0,
          vy: 0,
          radius: 62,
          strength: 1.5,
        });
      }
    }
  }

  public setDropRate(rate: number): void {
    this.dropRate = Math.max(0, Math.min(0.75, rate));
    if (this.partitioned) {
      this.rebuildPartitionHub();
    } else {
      this.triggerChaosVerification();
    }
  }

  public setPartitioned(next: boolean, impulses: FluidImpulse[]): void {
    if (next === this.partitioned) return;
    this.partitioned = next;
    if (next) {
      this.rebuildPartitionHub();
      impulses.push({ x: -240, y: 0, vx: -90, vy: 0, radius: 95, strength: 1.9 });
      impulses.push({ x: 240, y: 0, vx: 90, vy: 0, radius: 95, strength: 1.9 });
    } else {
      if (this.chaosHub !== null) {
        this.chaosHub.healAllPartitions();
        this.chaosHub.drainAll();
      }
      impulses.push({ x: 0, y: 0, vx: 0, vy: 0, radius: 130, strength: 2.3 });
      this.triggerChaosVerification();
    }
  }

  private rebuildPartitionHub(): void {
    const hub = new DeterministicChaosHub({
      seed: 0x51a7_c0de + this.chaosJobId,
      dropRate: this.dropRate,
      duplicateRate: 0.25,
      reorderWindow: 6,
    });
    const endpoints: VeinTransport[] = [];
    for (let id = 1; id <= 16; id += 1) {
      const ep = hub.createEndpoint(id);
      void ep.connect();
      hub.setPartition(id, id % 2); // Split-brain halves: group 0 vs group 1
      endpoints.push(ep);
    }
    // Seed an immediate split-brain burst so the user sees buffered drops right away!
    for (let k = 0; k < 6; k += 1) {
      endpoints[k % endpoints.length]!.publish({
        kind: "vein.chaos.reparent",
        payload: { child: (k % 48) + 1, parent: ((k + 7) % 48) + 1, seq: ++this.chaosTickSeq },
      });
    }
    hub.step();
    this.chaosHub = hub;
    this.chaosEndpoints = endpoints;
  }

  public triggerChaosVerification(): void {
    this.chaosJobId += 1;
    const req: ChaosWorkerRequest = {
      jobId: this.chaosJobId,
      replicaCount: 1000,
      seed: 0x51a7_c0de + this.chaosJobId * 97,
      dropRate: this.dropRate,
      duplicateRate: 0.25,
    };

    if (typeof Worker !== "undefined") {
      // Cancel any in-flight stale chaos run immediately so HEAL/slider changes never queue behind old work
      if (this.chaosVerifying && this.chaosWorker !== null) {
        this.chaosWorker.terminate();
        this.chaosWorker = null;
      }
      if (this.chaosWorker === null) {
        this.chaosWorker = new Worker(new URL("./chaosWorker.ts", import.meta.url), { type: "module" });
        this.chaosWorker.onmessage = (ev: MessageEvent<ChaosWorkerResponse>) => {
          const resp = ev.data;
          if (resp.jobId !== this.chaosJobId) return; // Discard stale slider drags
          this.chaosResult = resp.result;
          this.chaosDigestHex = resp.digestHex;
          this.chaosDurationMs = resp.durationMs;
          this.cyclesDetected = resp.result.cyclesDetected;
          this.chaosVerifying = false;
        };
      }
      this.chaosVerifying = true;
      this.chaosWorker.postMessage(req);
      return;
    }

    // Fallback when Worker is unavailable
    const t0 = performance.now();
    const res = runChaosSimulation({
      replicaCount: 250,
      seed: req.seed,
      dropRate: req.dropRate,
      duplicateRate: req.duplicateRate,
    });
    this.chaosDurationMs = performance.now() - t0;
    this.chaosResult = res;
    this.chaosDigestHex = fnv1a64(new TextEncoder().encode(res.convergedDigest))
      .toString(16)
      .padStart(16, "0")
      .slice(0, 12);
    this.cyclesDetected = res.cyclesDetected;
    this.chaosVerifying = false;
  }

  private rand(): number {
    this.rng ^= this.rng << 13;
    this.rng ^= this.rng >>> 17;
    this.rng ^= this.rng << 5;
    return (this.rng >>> 0) / 4294967296;
  }

  private isAncestor(ancestor: number, child: number): boolean {
    let cur = child;
    for (let step = 0; step < 50; step += 1) {
      if (cur === 0) return false;
      const p = this.parentOf[cur - 1] ?? 0;
      if (p === ancestor) return true;
      cur = p;
    }
    return false;
  }

  private applyKleppmannMove(child: number, newParent: number): void {
    if (child <= 0 || child > 48) return;
    if (child === newParent || this.isAncestor(child, newParent)) return; // Cycle-free rejection!
    this.parentOf[child - 1] = newParent;
    const nd = this.boardNodes[child - 1]!;
    nd.subtitle = newParent === 0 ? "PARENT: ROOT" : `PARENT: #${newParent}`;
  }

  public telemetry(): CrowdTelemetry {
    return {
      editorCount: this.editorCount + this.remotePeers.size,
      opsApplied: this.opsApplied,
      opsPerSec: this.opsPerSec,
      cyclesDetected: this.cyclesDetected,
      activeCells: 16,
      multiTabConnected: this.transport !== null && this.transport.state() === "connected",
      remotePeerCount: this.remotePeers.size,
      localPeerId: this.localPeerId,
      dropRate: this.dropRate,
      partitioned: this.partitioned,
      liveHubDropped: this.chaosHub?.droppedCount ?? 0,
      liveHubDelivered: this.chaosHub?.deliveredCount ?? 0,
      liveHubDuplicated: this.chaosHub?.duplicatedCount ?? 0,
      chaosVerifying: this.chaosVerifying,
      chaosReplicas: this.chaosResult?.replicaCount ?? 1000,
      chaosAllDigestsEqual: this.chaosResult?.allDigestsEqual ?? false,
      chaosCycles: this.chaosResult?.cyclesDetected ?? 0,
      chaosDropped: this.chaosResult?.droppedAndRetransmitted ?? 0,
      chaosDuplicates: this.chaosResult?.duplicatesSuppressed ?? 0,
      chaosDigestHex: this.chaosDigestHex,
      chaosDurationMs: this.chaosDurationMs,
    };
  }

  public emit(
    dt: number,
    time: number,
    playing: boolean,
    hoveredKey: number,
    selectedKey: number,
    buf: DrawListBuffer,
    impulses: FluidImpulse[],
  ): void {
    // Drain any real blood fluid impulses carved by remote BroadcastChannel browser tabs!
    while (this.pendingPeerImpulses.length > 0) {
      impulses.push(this.pendingPeerImpulses.shift()!);
    }

    // Prune stale remote peers (>6s silent)
    const nowMs = performance.now();
    for (const [peerId, peer] of this.remotePeers) {
      if (nowMs - peer.lastSeenMs > 6000) {
        this.remotePeers.delete(peerId);
      }
    }

    const stepDt = playing ? Math.min(dt, 0.033) : 0;
    if (stepDt > 0) {
      // Advance all 2,000 simulated editor cursors smoothly & fire concurrent CRDT ops
      for (let i = 0; i < this.editorCount; i += 1) {
        let tgt = this.curTarget[i]!;
        if (this.rand() < 0.015) {
          tgt = Math.floor(this.rand() * this.boardNodes.length);
          this.curTarget[i] = tgt;
        }
        const nd = this.boardNodes[tgt]!;
        const tx = nd.x + nd.w * 0.5 + Math.cos(time * 1.3 + i) * 52;
        const ty = nd.y + nd.h * 0.5 + Math.sin(time * 1.1 + i * 1.7) * 34;
        const ax = (tx - this.curX[i]!) * 4.2;
        const ay = (ty - this.curY[i]!) * 4.2;
        const vx = (this.curVx[i]! + ax * stepDt) * 0.91;
        const vy = (this.curVy[i]! + ay * stepDt) * 0.91;
        this.curVx[i] = vx;
        this.curVy[i] = vy;
        this.curX[i] = this.curX[i]! + vx * stepDt;
        this.curY[i] = this.curY[i]! + vy * stepDt;
      }

      // Tick live DeterministicChaosHub while network partition is active!
      if (this.partitioned && this.chaosHub !== null && this.chaosEndpoints.length > 0) {
        const sender = this.chaosEndpoints[this.chaosTickSeq % this.chaosEndpoints.length]!;
        sender.publish({
          kind: "vein.chaos.reparent",
          payload: {
            child: 1 + (this.chaosTickSeq % 48),
            parent: 1 + ((this.chaosTickSeq * 7) % 48),
            seq: ++this.chaosTickSeq,
          },
        });
        this.chaosHub.step();
      }

      // Emit 18 concurrent CRDT move/property ops per frame + fluid drag wakes
      for (let k = 0; k < 18; k += 1) {
        const child = 1 + Math.floor(this.rand() * 48);
        const newParent = this.rand() < 0.35 ? 0 : 1 + Math.floor(this.rand() * 48);
        this.applyKleppmannMove(child, newParent);
        const nd = this.boardNodes[child - 1]!;
        nd.valueNorm = (nd.valueNorm + 0.13) % 1;
        this.opsApplied += 1;
        this.opsWindow += 1;
        if (k < 4) {
          impulses.push({
            x: nd.x + nd.w * 0.5,
            y: nd.y + nd.h * 0.5,
            vx: (this.rand() - 0.5) * 90,
            vy: (this.rand() - 0.5) * 90,
            radius: 36,
            strength: 0.75,
          });
        }
      }

      this.opsTimer += stepDt;
      if (this.opsTimer >= 0.5) {
        this.opsPerSec = Math.round(this.opsWindow / this.opsTimer);
        this.opsWindow = 0;
        this.opsTimer = 0;
      }
    }

    // Spatial viewport cell grid overlay (4x4 quadkey cells)
    buf.extent = { minX: -700, minY: -500, maxX: 780, maxY: 500 };
    for (let cy = 0; cy < 4; cy += 1) {
      for (let cx = 0; cx < 4; cx += 1) {
        buf.cells.push({
          x0: -680 + cx * 360,
          y0: -480 + cy * 240,
          x1: -680 + (cx + 1) * 360,
          y1: -480 + (cy + 1) * 240,
          label: this.partitioned ? (cx < 2 ? `PART-A ${cx},${cy}` : `PART-B ${cx},${cy}`) : `L2:${cx},${cy}`,
          active: this.partitioned ? cx < 2 : cx >= 1 && cx <= 2 && cy >= 1 && cy <= 2,
        });
      }
    }

    // Emit board nodes + Kleppmann tree parent edges
    const phase = (time * 0.9) % 1;
    for (let i = 0; i < this.boardNodes.length; i += 1) {
      const nd = this.boardNodes[i]!;
      const p = this.parentOf[i]!;
      let flags = p !== 0 ? NODE_FLAG_CRIMSON : 0;
      if (nd.key === hoveredKey) flags |= NODE_FLAG_HOVERED;
      if (nd.key === selectedKey) flags |= NODE_FLAG_SELECTED;
      buf.pushNode(
        nd.x, nd.y, nd.w, nd.h, nd.z, 0, 0, 8,
        p !== 0 ? COL_ENAMEL_CRIMSON : COL_OBSIDIAN_CARD,
        nd.key === selectedKey ? COL_BORDER_BONE : p !== 0 ? COL_BORDER_HOT : COL_BORDER_DIM,
        flags, 1, nd.key,
        {
          key: nd.key,
          title: nd.title,
          subtitle: nd.subtitle,
          badge: nd.badge,
          valueNorm: nd.valueNorm,
          accentHex: "#f75c40",
          isCompound: false,
        },
      );
      if (p > 0) {
        const pNode = this.boardNodes[p - 1]!;
        emitBezierWire(buf, pNode.x + pNode.w * 0.5, pNode.y + pNode.h, nd.x + nd.w * 0.5, nd.y, 2.0, phase, true);
      }
    }

    // Push live remote BroadcastChannel browser tab peers first (bright warm-bone glow!)
    for (const [peerId, peer] of this.remotePeers) {
      buf.pushCursor(peer.x, peer.y, peer.vx, peer.vy, peer.color, peerId, peer.selectedNode, 1);
    }

    // Push all 2,000 simulated cursors into the zero-copy GPU cursor buffer
    for (let i = 0; i < this.editorCount; i += 1) {
      buf.pushCursor(
        this.curX[i]!,
        this.curY[i]!,
        this.curVx[i]!,
        this.curVy[i]!,
        this.curColor[i]!,
        i,
        this.curTarget[i]!,
        1,
      );
    }
  }
}

// ============================================================================
// WORLD 5: Live Compound Subgraph Reactive Flow
// ============================================================================

export interface FlowParams {
  amount: number;
  multiplier: number;
  threshold: number;
  divedIn: boolean;
}

export interface FlowTelemetry {
  readonly enriched: number;
  readonly riskScore: number;
  readonly routedBranch: "LEDGER" | "ALERT";
  readonly expanded: boolean;
}

export class FlowWorld {
  public params: FlowParams = {
    amount: 420,
    multiplier: 1.65,
    threshold: 500,
    divedIn: false,
  };

  public readonly nodes: DraggableNode[] = [
    { key: 1, x: -560, y: -55, w: 185, h: 110, z: 18, title: "WEBHOOK TRIGGER", subtitle: "", badge: "HTTP POST", valueNorm: 0.7, flags: 0 },
    { key: 2, x: -310, y: -55, w: 185, h: 110, z: 18, title: "AUTH & RATE GATE", subtitle: "", badge: "PASS", valueNorm: 0.9, flags: 0 },
    { key: 3, x: -60, y: -150, w: 340, h: 300, z: 10, title: "RISK SUBGRAPH", subtitle: "", badge: "COMPOUND", valueNorm: 0.6, flags: NODE_FLAG_GLASS, isCompound: true },
    { key: 4, x: 350, y: -55, w: 185, h: 110, z: 18, title: "DECISION ROUTER", subtitle: "", badge: "IF > THR", valueNorm: 0.5, flags: NODE_FLAG_CRIMSON },
    { key: 5, x: 600, y: -165, w: 195, h: 100, z: 18, title: "CRIMSON LEDGER", subtitle: "", badge: "COMMIT", valueNorm: 0.2, flags: 0 },
    { key: 6, x: 600, y: 65, w: 195, h: 100, z: 18, title: "ALERT DISPATCH", subtitle: "", badge: "PAGER", valueNorm: 0.8, flags: 0 },
  ];

  public evaluate(): FlowTelemetry {
    const enriched = this.params.amount * this.params.multiplier;
    const riskScore = Math.min(1000, Math.max(0, enriched));
    const routedBranch = riskScore >= this.params.threshold ? "ALERT" : "LEDGER";
    return { enriched, riskScore, routedBranch, expanded: this.params.divedIn };
  }

  public emit(
    time: number,
    zoom: number,
    hoveredKey: number,
    selectedKey: number,
    buf: DrawListBuffer,
  ): void {
    buf.extent = { minX: -600, minY: -210, maxX: 840, maxY: 220 };
    const evalRes = this.evaluate();
    const expanded = this.params.divedIn || zoom > 1.35;
    const phase = (time * 1.2) % 1;

    this.nodes[0]!.subtitle = `AMT = $${this.params.amount.toFixed(0)}`;
    this.nodes[0]!.valueNorm = Math.min(1, this.params.amount / 1000);
    this.nodes[1]!.subtitle = "TOKEN OK · 0.2ms";
    this.nodes[2]!.subtitle = expanded ? "NESTED FLOW LIVE" : `SCORE = ${evalRes.riskScore.toFixed(0)} (DIVE IN)`;
    this.nodes[2]!.valueNorm = evalRes.riskScore / 1000;
    this.nodes[3]!.subtitle = `${evalRes.riskScore.toFixed(0)} >= ${this.params.threshold.toFixed(0)} -> ${evalRes.routedBranch}`;
    this.nodes[3]!.valueNorm = evalRes.riskScore / 1000;
    this.nodes[4]!.subtitle = evalRes.routedBranch === "LEDGER" ? "ACTIVE SINK" : "IDLE";
    this.nodes[4]!.valueNorm = evalRes.routedBranch === "LEDGER" ? 1 : 0.1;
    this.nodes[5]!.subtitle = evalRes.routedBranch === "ALERT" ? "FIRING ALERT!" : "STANDBY";
    this.nodes[5]!.valueNorm = evalRes.routedBranch === "ALERT" ? 1 : 0.1;

    for (const nd of this.nodes) {
      const isCompound = nd.key === 3;
      const isActiveSink = (nd.key === 5 && evalRes.routedBranch === "LEDGER") || (nd.key === 6 && evalRes.routedBranch === "ALERT");
      let flags = isCompound && expanded ? NODE_FLAG_GLASS : isActiveSink || nd.key === 4 ? NODE_FLAG_CRIMSON : 0;
      if (nd.key === hoveredKey) flags |= NODE_FLAG_HOVERED;
      if (nd.key === selectedKey) flags |= NODE_FLAG_SELECTED;
      const z = isCompound && expanded ? 6 : 18;
      const fill = flags & NODE_FLAG_GLASS ? COL_GLASS_CHASSIS : flags & NODE_FLAG_CRIMSON ? COL_ENAMEL_CRIMSON : COL_OBSIDIAN_CARD;
      const border = nd.key === selectedKey ? COL_BORDER_BONE : isActiveSink ? COL_BORDER_HOT : COL_BORDER_DIM;
      buf.pushNode(nd.x, nd.y, nd.w, nd.h, z, 0, 0, 10, fill, border, flags, 1, nd.key, {
        key: nd.key,
        title: nd.title,
        subtitle: nd.subtitle,
        badge: nd.badge,
        valueNorm: nd.valueNorm,
        accentHex: isActiveSink ? "#f7f2e8" : "#f75c40",
        isCompound,
      });
    }

    const n0 = this.nodes[0]!;
    const n1 = this.nodes[1]!;
    const n2 = this.nodes[2]!;
    const n3 = this.nodes[3]!;
    const n4 = this.nodes[4]!;
    const n5 = this.nodes[5]!;

    emitBezierWire(buf, n0.x + n0.w, n0.y + n0.h * 0.5, n1.x, n1.y + n1.h * 0.5, 3.8, phase, true);
    emitBezierWire(buf, n1.x + n1.w, n1.y + n1.h * 0.5, n2.x, n2.y + n2.h * 0.5, 3.8, (phase + 0.2) % 1, true);
    emitBezierWire(buf, n2.x + n2.w, n2.y + n2.h * 0.5, n3.x, n3.y + n3.h * 0.5, 4.2, (phase + 0.4) % 1, true);
    emitBezierWire(buf, n3.x + n3.w, n3.y + n3.h * 0.5, n4.x, n4.y + n4.h * 0.5, evalRes.routedBranch === "LEDGER" ? 4.4 : 1.6, (phase + 0.6) % 1, evalRes.routedBranch === "LEDGER");
    emitBezierWire(buf, n3.x + n3.w, n3.y + n3.h * 0.5, n5.x, n5.y + n5.h * 0.5, evalRes.routedBranch === "ALERT" ? 4.4 : 1.6, (phase + 0.6) % 1, evalRes.routedBranch === "ALERT");

    if (expanded) {
      // Render nested subgraph children inside Risk Subgraph chassis!
      const subs = [
        { key: 301, x: n2.x + 24, y: n2.y + 58, w: 130, h: 78, title: "FETCH PROFILE", subtitle: `IN $${this.params.amount.toFixed(0)}`, v: 0.7 },
        { key: 302, x: n2.x + 186, y: n2.y + 58, w: 130, h: 78, title: "SCALE WEIGHT", subtitle: `x ${this.params.multiplier.toFixed(2)}`, v: this.params.multiplier / 3 },
        { key: 303, x: n2.x + 24, y: n2.y + 186, w: 130, h: 78, title: "CLAMP 0..1K", subtitle: `=${evalRes.riskScore.toFixed(0)}`, v: evalRes.riskScore / 1000 },
        { key: 304, x: n2.x + 186, y: n2.y + 186, w: 130, h: 78, title: "EMIT RISK", subtitle: evalRes.routedBranch, v: 1 },
      ];
      for (const s of subs) {
        buf.pushNode(
          s.x, s.y, s.w, s.h, 16, 0, 0, 7,
          COL_ENAMEL_CRIMSON, COL_BORDER_HOT, NODE_FLAG_CRIMSON, 1, s.key,
          { key: s.key, title: s.title, subtitle: s.subtitle, badge: "SUB", valueNorm: Math.min(1, s.v), accentHex: "#f7f2e8", isCompound: false },
        );
      }
      emitBezierWire(buf, subs[0]!.x + 130, subs[0]!.y + 39, subs[1]!.x, subs[1]!.y + 39, 2.5, phase, true);
      emitBezierWire(buf, subs[1]!.x + 65, subs[1]!.y + 78, subs[2]!.x + 65, subs[2]!.y, 2.5, (phase + 0.3) % 1, true);
      emitBezierWire(buf, subs[2]!.x + 130, subs[2]!.y + 39, subs[3]!.x, subs[3]!.y + 39, 2.5, (phase + 0.6) % 1, true);
    }
  }
}

function emitBezierWire(
  buf: DrawListBuffer,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  phase: number,
  active: boolean,
): void {
  const isVertical = Math.abs(x1 - x0) < 4;
  const dy = (y1 - y0) * 0.35;
  const dx = Math.max(18, Math.abs(x1 - x0) * 0.48);
  buf.pushEdge(
    x0, y0,
    isVertical ? x0 : x0 + dx, isVertical ? y0 + dy : y0,
    isVertical ? x1 : x1 - dx, isVertical ? y1 - dy : y1,
    x1, y1,
    width,
    phase,
    active ? COL_WIRE_ACTIVE : COL_WIRE_IDLE,
    active ? 1 : 0,
    active ? 1 : 0,
  );
}
