// Strict data contracts for VEIN // 6502 Gate-Level CPU & 64-Universe Fault Lab.

export type ProgramId = 0 | 1 | 2;
export type BlockId = 0 | 1 | 2 | 3 | 4;
export type FaultKind = 0 | 1 | 2 | 3; // 0=NONE, 1=SA0, 2=SA1, 3=X-UNKNOWN
export type FourState = 0 | 1 | 2 | 3; // 0=LOW, 1=HIGH, 2=X, 3=Z
export type VisualTheme = "blackboard" | "paper";
export type SchematicLod = "L0_DIE" | "L1_BLOCKS" | "L2_GATES";

export const BLOCK_META: readonly {
  readonly id: BlockId;
  readonly code: string;
  readonly name: string;
  readonly subtitle: string;
  readonly accent: "gold" | "cyan" | "emerald";
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}[] = [
  {
    id: 0,
    code: "I",
    name: "Program Counter",
    subtitle: "8-bit PC · Branch Adder & Mux",
    accent: "cyan",
    x: -630,
    y: -315,
    w: 285,
    h: 220,
  },
  {
    id: 1,
    code: "II",
    name: "Instruction Decode",
    subtitle: "Combinational PLA · Control Lines",
    accent: "gold",
    x: -295,
    y: -315,
    w: 295,
    h: 220,
  },
  {
    id: 2,
    code: "III",
    name: "ALU (8-Bit)",
    subtitle: "Full-Adder Carry Chain · Logic · Shift",
    accent: "gold",
    x: 50,
    y: -315,
    w: 350,
    h: 220,
  },
  {
    id: 3,
    code: "IV",
    name: "Registers & Flags",
    subtitle: "DFF Banks · A / X / Y / SP · NVBDIZC",
    accent: "cyan",
    x: -630,
    y: -35,
    w: 485,
    h: 235,
  },
  {
    id: 4,
    code: "V",
    name: "Zero-Page RAM",
    subtitle: "16 × 8 DFF Array · ZP[$00..$07]",
    accent: "emerald",
    x: -95,
    y: -35,
    w: 495,
    h: 235,
  },
];

export const FAULT_KIND_LABEL: Record<FaultKind, string> = {
  0: "NONE",
  1: "SA0",
  2: "SA1",
  3: "X-HAZ",
};

export interface CpuSummary {
  readonly cycle: number;
  readonly programId: ProgramId;
  readonly gateCount: number;
  readonly siteCount: number;
  readonly detectedMask: bigint;
  readonly silentMask: bigint;
  readonly xCorruptedMask: bigint;
  readonly activeFaultCount: number;
  readonly detectedCount: number;
  readonly silentCount: number;
  readonly xCorruptedCount: number;
  readonly lastStepUs: number;
}

export interface LaneState {
  readonly lane: number; // 0 = Golden, 1..63 = fault universes
  readonly a: number;
  readonly x: number;
  readonly y: number;
  readonly pc: number;
  readonly flags: number; // bit0=Z, bit1=C, bit2=N
  readonly xMask: number; // bitmask of X-corrupted arch registers (0 = clean)
  readonly faultSite: number; // -1 if no fault injected
  readonly faultKind: FaultKind;
  readonly diverged: boolean;
  readonly xCorrupted: boolean;
  readonly zp: readonly number[]; // ZP[0..7] bytes (drives 8x8 LED matrix)
}

export interface FaultSiteInfo {
  readonly siteId: number;
  readonly blockId: BlockId;
  readonly bitIndex: number;
  readonly name: string;
  readonly gateKind: string;
  readonly valMask: bigint; // 64-lane logical value bits
  readonly unkMask: bigint; // 64-lane X-unknown bits
  readonly zMask: bigint; // 64-lane Z-high-Z bits
}

export interface CpuSnapshot {
  readonly summary: CpuSummary;
  readonly lanes: readonly LaneState[];
  readonly sites: readonly FaultSiteInfo[];
}

export interface CycleWaveSample {
  readonly cycle: number;
  readonly pc: number;
  readonly acc: number;
  readonly xReg: number;
  readonly aluCarry: number;
  readonly flags: number;
  readonly diverged: number;
  readonly xCorrupt: number;
}

export interface DisasmLine {
  readonly addr: number;
  readonly bytes: string;
  readonly mnemonic: string;
  readonly comment: string;
}

export interface RomProgramMeta {
  readonly id: ProgramId;
  readonly key: string;
  readonly name: string;
  readonly shortName: string;
  readonly description: string;
  readonly listing: readonly DisasmLine[];
}

export function laneSiteFourState(site: FaultSiteInfo, lane: number): FourState {
  const bit = 1n << BigInt(lane);
  if ((site.zMask & bit) !== 0n) return 3;
  if ((site.unkMask & bit) !== 0n) return 2;
  return (site.valMask & bit) !== 0n ? 1 : 0;
}

export function hex8(v: number): string {
  return `$${(v & 0xff).toString(16).toUpperCase().padStart(2, "0")}`;
}

export function popcount64(mask: bigint): number {
  let x = BigInt.asUintN(64, mask);
  let n = 0;
  while (x !== 0n) {
    x &= x - 1n;
    n += 1;
  }
  return n;
}
