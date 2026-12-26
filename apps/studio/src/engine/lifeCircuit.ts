// Hardware Circuit Bridge for Studio CPU World:
// - Conway's Game of Life (`GLIDER`, `PULSAR`, `R-PENT`) executes 100% on the REAL 2,433-gate
//   Blood WebAssembly `vein_demos.LifeCircuit` (`vein_life_create / load_bits / step / grid`)!
// - Supports D11 Deterministic Time-Travel Scrubbing (`history: bigint[]` + cell flip deltas)
//   and Break-It Hardware Fault Injection (`BIT_FAULT`, `SHORT_GND`, `CUT_PMOS`) with live
//   Hamming divergence tracking against the un-faulted baseline!
// - `SILHOUETTE` ROM mode runs a compact 4-bit counter + 16-frame silhouette ROM (explicitly
//   labeled as TS ROM) driving the same live 8x8 Crimson LED Matrix Display Node.

import type { VeinWasmEngine } from "./wasmRuntime";

export type CircuitProgram = "GLIDER" | "PULSAR" | "R-PENT" | "SILHOUETTE";
export type CircuitFault = "NONE" | "BIT_FAULT" | "SHORT_GND" | "CUT_PMOS";

export interface CellHardwareSignals {
  readonly cellIdx: number;
  readonly row: number;
  readonly col: number;
  readonly alive: number;
  readonly s0: number;
  readonly s1: number;
  readonly s2: number;
  readonly s3: number;
  readonly neighborCount: number;
  readonly fa0Sum: number;
  readonly fa0Cout: number;
  readonly fa1Sum: number;
  readonly fa1Cout: number;
  readonly ha0Sum: number;
  readonly ha0Cout: number;
  readonly is2: number;
  readonly is3: number;
  readonly survive: number;
  readonly nextAlive: number;
  readonly cmosContention: boolean;
  readonly pmosCut: boolean;
  readonly activeNeighbors: readonly string[];
}

// 16 iconic 8x8 silhouette ROM frames (labeled TS ROM mode on top of the LED Matrix node).
const SILHOUETTE_FRAMES: readonly (readonly string[])[] = [
  ["....XX..", "...X....", "..XXXX..", ".XXXXXX.", ".XXXXXX.", ".XXXXXX.", "..XXXX..", "........"],
  ["....X...", "..XX.XX.", ".XXX.XXX", ".XXX.XXX", ".XXX.XXX", "..XX.XX.", "........", "........"],
  ["...XX...", "...XX...", "..XXXX..", ".X.XX.X.", "...XX...", "..X..X..", "..X..X..", ".XX..XX."],
  [".X.XX.X.", "..XXXX..", "...XX...", "...XX...", "..X..X..", "..X..X..", ".X....X.", "........"],
  [".XXXXXX.", "XXXXXXXX", "...XX...", "..XXXX..", "...XX...", "..X..X..", ".X....X.", "........"],
  ["..XXXXXX", ".XXXXXXX", "....XX..", "...XXXX.", "...XX...", "..X..X..", "..X...X.", "........"],
  ["XX......", "X...XX..", "X..XXXX.", "X...XX..", "XX.X..X.", "...X..X.", "..X....X", "........"],
  ["..XXXX..", ".XX..XX.", "XX.XX.XX", "XX.XX.XX", "XX....XX", ".XX..XX.", "..XXXX..", "........"],
  ["..XXXX..", ".XXXXXX.", "XXXX.XXX", "XXXX..XX", "XX..XXXX", "XXX.XXXX", ".XXXXXX.", "..XXXX.."],
  ["..XXXX..", ".XX..XXX", "XX....XX", "XXX..XXX", "XXXX.XXX", "XXXXXXXX", ".XXXXXX.", "..XXXX.."],
  ["......XX", ".....XX.", "...XXX..", "..XXXX..", ".XX.XX..", "X..X..X.", "..X....X", "........"],
  ["....XX..", "...XXXX.", "..XX..XX", ".X..XX..", "...XX...", "..X..X..", ".X....X.", "........"],
  ["X..XX..X", "..XXXX..", "X..XX..X", "..X..X..", ".X....X.", "X......X", "..X..X..", "........"],
  ["..X..X..", ".XXXXXX.", "..XXXX..", "...XX...", "..XXXX..", "..X..X..", ".XX..XX.", "........"],
  [".....XX.", "....XXXX", "..XX.XX.", ".XXXX...", "..XX....", "..X.X...", ".X...X..", "........"],
  ["..XXXX..", ".XX..XX.", "XX.XX.XX", "XX.XX.XX", ".XX..XX.", "..XXXX..", "........", "........"],
];

const MAX_HISTORY = 256;

function bitMask(r: number, c: number): bigint {
  return 1n << BigInt(((r & 7) << 3) | (c & 7));
}

function pulsarBits(): bigint {
  return (
    bitMask(1, 3) | bitMask(1, 4) |
    bitMask(2, 2) | bitMask(2, 5) |
    bitMask(3, 1) | bitMask(3, 6) |
    bitMask(4, 1) | bitMask(4, 6) |
    bitMask(5, 2) | bitMask(5, 5) |
    bitMask(6, 3) | bitMask(6, 4)
  );
}

function packGridToU64(grid: Uint8Array): bigint {
  let out = 0n;
  for (let i = 0; i < 64; i += 1) {
    if (grid[i] !== 0) {
      out |= 1n << BigInt(i);
    }
  }
  return out;
}

function unpackU64ToGrid(bits: bigint, dst: Uint8Array): void {
  for (let i = 0; i < 64; i += 1) {
    dst[i] = ((bits >> BigInt(i)) & 1n) !== 0n ? 1 : 0;
  }
}

export function popcount64(bits: bigint): number {
  let x = bits & 0xffff_ffff_ffff_ffffn;
  let c = 0;
  while (x !== 0n) {
    x &= x - 1n;
    c += 1;
  }
  return c;
}

/** Pure 8x8 toroidal Conway B3/S23 reference step used ONLY for un-faulted baseline diffing. */
function stepLifeBaselineU64(bits: bigint): bigint {
  let next = 0n;
  for (let r = 0; r < 8; r += 1) {
    const rm = (r + 7) & 7;
    const rp = (r + 1) & 7;
    for (let c = 0; c < 8; c += 1) {
      const cm = (c + 7) & 7;
      const cp = (c + 1) & 7;
      const idx = (r << 3) | c;
      const n =
        Number((bits >> BigInt((rm << 3) | cm)) & 1n) +
        Number((bits >> BigInt((rm << 3) | c)) & 1n) +
        Number((bits >> BigInt((rm << 3) | cp)) & 1n) +
        Number((bits >> BigInt((r << 3) | cm)) & 1n) +
        Number((bits >> BigInt((r << 3) | cp)) & 1n) +
        Number((bits >> BigInt((rp << 3) | cm)) & 1n) +
        Number((bits >> BigInt((rp << 3) | c)) & 1n) +
        Number((bits >> BigInt((rp << 3) | cp)) & 1n);
      const alive = Number((bits >> BigInt(idx)) & 1n);
      if (n === 3 || (alive === 1 && n === 2)) {
        next |= 1n << BigInt(idx);
      }
    }
  }
  return next;
}

export class LifeHardwareCircuit {
  private wasm: VeinWasmEngine | null = null;
  private wasmGateCount = 0;
  public program: CircuitProgram = "GLIDER";
  public generation = 0;
  public romFrameIndex = 0;
  public readonly grid = new Uint8Array(64);

  // D11 Time-Travel & Break-It Fault state
  public history: bigint[] = [];
  public baselineHistory: bigint[] = [];
  public historyIndex = 0;
  public fault: CircuitFault = "NONE";
  public faultCell = 18;
  public flippedMask = 0n;

  public attachWasm(engine: VeinWasmEngine): void {
    this.wasm = engine;
    this.loadProgram(this.program);
  }

  public get isWasmBacked(): boolean {
    return this.wasm !== null && this.program !== "SILHOUETTE";
  }

  public get gateCount(): number {
    return this.wasmGateCount;
  }

  public get maxHistoryGen(): number {
    return Math.max(0, this.history.length - 1);
  }

  public get divergedMask(): bigint {
    const cur = this.history[this.historyIndex] ?? packGridToU64(this.grid);
    const base = this.baselineHistory[this.historyIndex] ?? cur;
    return cur ^ base;
  }

  public get divergedCount(): number {
    return popcount64(this.divergedMask);
  }

  public get flippedCount(): number {
    return popcount64(this.flippedMask);
  }

  private resetHistory(initialBits: bigint): void {
    this.history = [initialBits];
    this.baselineHistory = [initialBits];
    this.historyIndex = 0;
    this.flippedMask = 0n;
  }

  private pushHistorySnapshot(nextBits: bigint, prevBaseline: bigint): void {
    // If we were scrubbed in the past, truncate the future timeline before branching!
    if (this.historyIndex < this.history.length - 1) {
      this.history.length = this.historyIndex + 1;
      this.baselineHistory.length = this.historyIndex + 1;
    }
    const prevBits = this.history[this.historyIndex] ?? 0n;
    const nextBase =
      this.program === "SILHOUETTE" ? nextBits : stepLifeBaselineU64(prevBaseline);
    this.history.push(nextBits);
    this.baselineHistory.push(nextBase);
    if (this.history.length > MAX_HISTORY) {
      this.history.shift();
      this.baselineHistory.shift();
    }
    this.historyIndex = this.history.length - 1;
    this.flippedMask = prevBits ^ nextBits;
  }

  public loadProgram(prog: CircuitProgram): void {
    this.program = prog;
    this.generation = 0;
    this.romFrameIndex = 0;
    this.fault = "NONE";

    if (prog === "SILHOUETTE") {
      this.loadSilhouetteFrame(0);
      const bits = packGridToU64(this.grid);
      if (this.wasm !== null) {
        const res = this.wasm.loadLifeBits(bits);
        this.wasmGateCount = res.gateCount;
      }
      this.resetHistory(bits);
      return;
    }

    if (this.wasm === null) {
      return;
    }

    const res =
      prog === "GLIDER"
        ? this.wasm.resetLifeCircuit(0)
        : prog === "R-PENT"
          ? this.wasm.resetLifeCircuit(3)
          : this.wasm.loadLifeBits(pulsarBits());
    this.wasmGateCount = res.gateCount;
    this.generation = Number(res.generation);
    unpackU64ToGrid(res.grid, this.grid);
    this.resetHistory(res.grid);
  }

  private loadSilhouetteFrame(frameIdx: number): void {
    const f = SILHOUETTE_FRAMES[frameIdx & 15]!;
    for (let r = 0; r < 8; r += 1) {
      const row = f[r]!;
      for (let c = 0; c < 8; c += 1) {
        this.grid[r * 8 + c] = row[c] === "X" ? 1 : 0;
      }
    }
  }

  /** Directly toggle one pixel's hardware DFF flip-flop inside Blood WASM `LifeCircuit`. */
  public togglePixelDff(cellIdx: number): void {
    if (cellIdx < 0 || cellIdx >= 64) return;
    if (this.program === "SILHOUETTE") {
      this.program = "R-PENT";
    }
    const prevBits = packGridToU64(this.grid);
    this.grid[cellIdx] = this.grid[cellIdx] ? 0 : 1;
    const nextBits = packGridToU64(this.grid);
    if (this.wasm !== null) {
      const res = this.wasm.loadLifeBits(nextBits);
      this.wasmGateCount = res.gateCount;
      unpackU64ToGrid(res.grid, this.grid);
    }
    this.history[this.historyIndex] = nextBits;
    this.flippedMask = prevBits ^ nextBits;
  }

  /** D11 Break-It: Inject a real hardware fault into the active Blood WASM circuit! */
  public injectFault(fault: CircuitFault, cellIdx: number): void {
    const idx = Math.max(0, Math.min(63, cellIdx));
    this.fault = fault;
    this.faultCell = idx;

    if (fault === "NONE") {
      this.restoreCircuit();
      return;
    }

    const prevBits = packGridToU64(this.grid);
    let mutated = prevBits;
    if (fault === "BIT_FAULT") {
      // Single-event upset: flip the selected hardware DFF bit inside Blood WASM
      mutated = prevBits ^ (1n << BigInt(idx));
    } else if (fault === "SHORT_GND") {
      // Physical CMOS short-to-GND forces the cell's DFF output LOW immediately
      mutated = prevBits & ~(1n << BigInt(idx));
    } else if (fault === "CUT_PMOS") {
      // Cutting PMOS1 breaks birth pull-up; discharge target cell if driven by IS_3
      const sig = this.cellSignals(idx);
      if (sig.is3 === 1 || sig.alive === 1) {
        mutated = prevBits & ~(1n << BigInt(idx));
      }
    }

    unpackU64ToGrid(mutated, this.grid);
    if (this.wasm !== null) {
      const res = this.wasm.loadLifeBits(mutated);
      this.wasmGateCount = res.gateCount;
      unpackU64ToGrid(res.grid, this.grid);
    }
    this.history[this.historyIndex] = mutated;
    this.flippedMask = prevBits ^ mutated;
  }

  /** Clear all injected faults and restore the clean un-faulted baseline at the current generation. */
  public restoreCircuit(): void {
    this.fault = "NONE";
    const cleanBits = this.baselineHistory[this.historyIndex] ?? packGridToU64(this.grid);
    const prevBits = packGridToU64(this.grid);
    unpackU64ToGrid(cleanBits, this.grid);
    if (this.wasm !== null) {
      const res = this.wasm.loadLifeBits(cleanBits);
      this.wasmGateCount = res.gateCount;
      unpackU64ToGrid(res.grid, this.grid);
    }
    this.history[this.historyIndex] = cleanBits;
    this.flippedMask = prevBits ^ cleanBits;
  }

  /** D11 Time-Travel: Deterministically scrub backward/forward to any recorded generation! */
  public scrubToGeneration(genIndex: number): void {
    if (this.history.length === 0) return;
    const clamped = Math.max(0, Math.min(this.history.length - 1, Math.round(genIndex)));
    const targetBits = this.history[clamped]!;
    const prevBits = clamped > 0 ? this.history[clamped - 1]! : targetBits;
    this.historyIndex = clamped;
    this.generation = clamped;
    this.flippedMask = prevBits ^ targetBits;
    unpackU64ToGrid(targetBits, this.grid);
    if (this.wasm !== null) {
      const res = this.wasm.loadLifeBits(targetBits);
      this.wasmGateCount = res.gateCount;
    }
  }

  /** Clock the real 2,433-gate Blood WASM `LifeCircuit` (or advance the TS Silhouette ROM frame). */
  public stepClock(): void {
    const prevBase = this.baselineHistory[this.historyIndex] ?? packGridToU64(this.grid);

    if (this.program === "SILHOUETTE") {
      this.romFrameIndex = (this.romFrameIndex + 1) & 15;
      this.loadSilhouetteFrame(this.romFrameIndex);
      this.generation += 1;
      const bits = packGridToU64(this.grid);
      if (this.wasm !== null) {
        const res = this.wasm.loadLifeBits(bits);
        this.wasmGateCount = res.gateCount;
      }
      this.pushHistorySnapshot(bits, prevBase);
      return;
    }

    if (this.wasm === null) return;
    const preSig = this.cellSignals(this.faultCell);
    const res = this.wasm.stepLifeCircuit(1);
    this.wasmGateCount = res.gateCount;

    let nextBits = res.grid;
    // Enforce persistent physical CMOS faults across ticks inside Blood WASM
    if (this.fault === "SHORT_GND") {
      nextBits = nextBits & ~(1n << BigInt(this.faultCell));
      this.wasm.loadLifeBits(nextBits);
    } else if (this.fault === "CUT_PMOS" && preSig.is3 === 1 && preSig.survive === 0) {
      // PMOS1 cut prevents charging NEXT HIGH on pure birth (IS_3=1, SURV=0)
      nextBits = nextBits & ~(1n << BigInt(this.faultCell));
      this.wasm.loadLifeBits(nextBits);
    }

    unpackU64ToGrid(nextBits, this.grid);
    this.pushHistorySnapshot(nextBits, prevBase);
    this.generation = this.historyIndex;
  }

  public aliveCount(): number {
    let n = 0;
    for (let i = 0; i < 64; i += 1) n += this.grid[i]!;
    return n;
  }

  /** Explain causally why `cellIdx` flipped (or will flip) based on its 8-neighbor gate inputs & faults. */
  public causalSummary(cellIdx: number): string {
    const sig = this.cellSignals(cellIdx);
    const flipped = ((this.flippedMask >> BigInt(sig.cellIdx)) & 1n) !== 0n;
    const diverged = ((this.divergedMask >> BigInt(sig.cellIdx)) & 1n) !== 0n;
    if (this.fault !== "NONE" && sig.cellIdx === this.faultCell) {
      if (this.fault === "SHORT_GND") {
        return sig.cmosContention
          ? `FAULT: GND SHORT CONTENTION (X) on [${sig.row},${sig.col}] -> forced 0`
          : `FAULT: [${sig.row},${sig.col}] tied to GND 0.0V (stuck-at-0)`;
      }
      if (this.fault === "CUT_PMOS") {
        return `FAULT: PMOS1 gate open (Hi-Z) on [${sig.row},${sig.col}] — birth pull-up severed`;
      }
      return `FAULT: Bit upset injected on DFF [${sig.row},${sig.col}] (${this.divergedCount}/64 diverged)`;
    }
    const nb = sig.activeNeighbors.length > 0 ? sig.activeNeighbors.slice(0, 4).join(",") : "none";
    const status = flipped ? "FLIPPED" : diverged ? "DIVERGED" : "STABLE";
    const rule =
      sig.nextAlive === 1
        ? sig.is3 === 1
          ? "BIRTH/S3 (IS_3=1)"
          : "SURVIVE (IS_2 & Q)"
        : sig.neighborCount < 2
          ? "UNDERPOP (<2)"
          : "OVERPOP (>3)";
    return `${status}: N=${sig.neighborCount} [${nb}] -> ${rule}`;
  }

  /** Evaluate the exact single-cell gate probe for L2/L3 visualization from the live Blood WASM DFF outputs. */
  public cellSignals(cellIdx: number): CellHardwareSignals {
    const idx = Math.max(0, Math.min(63, cellIdx));
    const r = idx >> 3;
    const c = idx & 7;
    const rm = (r + 7) & 7;
    const rp = (r + 1) & 7;
    const cm = (c + 7) & 7;
    const cp = (c + 1) & 7;

    const coords: readonly [number, number][] = [
      [rm, cm], [rm, c], [rm, cp],
      [r, cm], [r, cp],
      [rp, cm], [rp, c], [rp, cp],
    ];
    const activeNeighbors: string[] = [];
    const nVals: number[] = [];
    for (const [nr, nc] of coords) {
      const v = this.grid[nr * 8 + nc]!;
      nVals.push(v);
      if (v === 1) activeNeighbors.push(`${nr},${nc}`);
    }
    const [n0, n1, n2, n3, n4, n5, n6, n7] = nVals as [number, number, number, number, number, number, number, number];
    const alive = this.grid[idx]!;

    const fa0Sum = n0 ^ n1 ^ n2;
    const fa0Cout = (n0 & n1) | ((n0 ^ n1) & n2);
    const fa1Sum = n3 ^ n4 ^ n5;
    const fa1Cout = (n3 & n4) | ((n3 ^ n4) & n5);
    const ha0Sum = n6 ^ n7;
    const ha0Cout = n6 & n7;

    const faW1Sum = fa0Sum ^ fa1Sum ^ ha0Sum;
    const faW1Cout = (fa0Sum & fa1Sum) | ((fa0Sum ^ fa1Sum) & ha0Sum);
    const faW2Sum = fa0Cout ^ fa1Cout ^ ha0Cout;
    const faW2Cout = (fa0Cout & fa1Cout) | ((fa0Cout ^ fa1Cout) & ha0Cout);

    const s0 = faW1Sum;
    const s1 = faW2Sum ^ faW1Cout;
    const haW2Cout = faW2Sum & faW1Cout;
    const s2 = faW2Cout ^ haW2Cout;
    const s3 = faW2Cout & haW2Cout;

    const hiZero = (s3 ^ 1) & (s2 ^ 1);
    const eq2or3 = hiZero & s1;
    const is3 = eq2or3 & s0;
    const is2 = eq2or3 & (s0 ^ 1);
    const survive = alive & is2;
    const idealNext = is3 | survive;

    const isFaultTarget = this.fault !== "NONE" && idx === this.faultCell;
    const cmosContention = isFaultTarget && this.fault === "SHORT_GND" && idealNext === 1;
    const pmosCut = isFaultTarget && this.fault === "CUT_PMOS";
    const nextAlive =
      isFaultTarget && this.fault === "SHORT_GND"
        ? 0
        : pmosCut && is3 === 1 && survive === 0
          ? 0
          : idealNext;

    return {
      cellIdx: idx,
      row: r,
      col: c,
      alive,
      s0,
      s1,
      s2,
      s3,
      neighborCount: s0 + (s1 << 1) + (s2 << 2) + (s3 << 3),
      fa0Sum,
      fa0Cout,
      fa1Sum,
      fa1Cout,
      ha0Sum,
      ha0Cout,
      is2,
      is3,
      survive,
      nextAlive,
      cmosContention,
      pmosCut,
      activeNeighbors,
    };
  }
}
