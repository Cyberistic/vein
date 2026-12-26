// Real freestanding Blood WebAssembly bridge for `vein-cpu6502.wasm` (zero fake JS CPU fallback).
// Exact ABI & byte layouts match `packages/cpu6502/README.md` & `packages/cpu6502/wasm_abi.blood`.

import {
  popcount64,
  type BlockId,
  type CpuSnapshot,
  type CpuSummary,
  type FaultKind,
  type FaultSiteInfo,
  type LaneState,
  type ProgramId,
} from "../types";

interface Cpu6502WasmExports {
  readonly memory: WebAssembly.Memory;
  readonly __wasm_call_ctors?: () => void;
  readonly blood_alloc: (byteLen: number, align: number) => number;
  readonly blood_free: (ptr: number, byteLen: number) => void;
  readonly vein_cpu6502_create: (programId: number) => bigint;
  readonly vein_cpu6502_destroy: (handle: bigint) => number;
  readonly vein_cpu6502_reset: (handle: bigint, programId: number) => number;
  readonly vein_cpu6502_inject_fault: (handle: bigint, lane: number, site: number, kind: number) => number;
  readonly vein_cpu6502_inject_63_preset: (handle: bigint) => number;
  readonly vein_cpu6502_clear_faults: (handle: bigint) => number;
  readonly vein_cpu6502_step: (handle: bigint, cycles: number) => number;
  readonly vein_cpu6502_gate_count: (handle: bigint) => number;
  readonly vein_cpu6502_site_count: (handle: bigint) => number;
  readonly vein_cpu6502_read_summary: (handle: bigint, outPtr: number, outLen: number) => number;
  readonly vein_cpu6502_read_lanes: (handle: bigint, outPtr: number, outLen: number) => number;
  readonly vein_cpu6502_read_sites: (handle: bigint, outPtr: number, outLen: number) => number;
  readonly vein_cpu6502_read_rom: (handle: bigint, outPtr: number, outLen: number) => number;
  readonly vein_cpu6502_verify_oracle?: (programId: number, cycles: number) => number;
}

export type CpuWasmBootState =
  | { readonly status: "loading" }
  | {
      readonly status: "ready";
      readonly engine: Cpu6502WasmEngine;
      readonly rawBytes: number;
      readonly gateCount: number;
    }
  | {
      readonly status: "error";
      readonly message: string;
    };

const SUMMARY_BYTES = 64;
const LANES_BYTES = 1024; // 64 lanes * 16 bytes
const SITES_BYTES = 1280; // 64 sites * 20 bytes
const ROM_BYTES = 64;

function siteMetadata(siteId: number): { readonly name: string; readonly gateKind: string } {
  if (siteId >= 0 && siteId <= 5) return { name: `PC_Q${siteId}`, gateKind: "DFF" };
  if (siteId >= 6 && siteId <= 13) return { name: `OP_B${siteId - 6}`, gateKind: "ROM" };
  if (siteId >= 14 && siteId <= 21) return { name: `REG_A${siteId - 14}`, gateKind: "DFF" };
  if (siteId >= 22 && siteId <= 23) return { name: `REG_X${siteId - 22}`, gateKind: "DFF" };
  if (siteId === 24) return { name: "FLAG_Z", gateKind: "DFF" };
  if (siteId === 25) return { name: "FLAG_C", gateKind: "DFF" };
  if (siteId === 26) return { name: "FLAG_N", gateKind: "DFF" };
  if (siteId === 27) return { name: "WE_A", gateKind: "PLA" };
  if (siteId === 28) return { name: "WE_X", gateKind: "PLA" };
  if (siteId === 29) return { name: "WE_ZP", gateKind: "PLA" };
  if (siteId === 30) return { name: "BR_TKN", gateKind: "AND" };
  if (siteId === 31) return { name: "IS_LEN2", gateKind: "OR" };
  if (siteId >= 32 && siteId <= 37) return { name: `PC_N${siteId - 32}`, gateKind: "MUX" };
  if (siteId >= 38 && siteId <= 39) return { name: `ZP_AD${siteId - 38}`, gateKind: "MUX" };
  if (siteId >= 40 && siteId <= 47) return { name: `ZP_RD${siteId - 40}`, gateKind: "MUX" };
  if (siteId >= 48 && siteId <= 55) return { name: `ALU_C${siteId - 48}`, gateKind: "FA-C" };
  if (siteId >= 56 && siteId <= 63) return { name: `ALU_R${siteId - 56}`, gateKind: "ALU" };
  return { name: `SITE_${siteId}`, gateKind: "GATE" };
}

export class Cpu6502WasmEngine {
  readonly #exports: Cpu6502WasmExports;
  #handle: bigint;
  #programId: ProgramId;
  readonly #summaryPtr: number;
  readonly #lanesPtr: number;
  readonly #sitesPtr: number;
  readonly #romPtr: number;
  #disposed = false;

  public constructor(exports: Cpu6502WasmExports, handle: bigint, programId: ProgramId) {
    this.#exports = exports;
    this.#handle = handle;
    this.#programId = programId;
    this.#summaryPtr = exports.blood_alloc(SUMMARY_BYTES, 8);
    this.#lanesPtr = exports.blood_alloc(LANES_BYTES, 8);
    this.#sitesPtr = exports.blood_alloc(SITES_BYTES, 8);
    this.#romPtr = exports.blood_alloc(ROM_BYTES, 4);
    if (this.#summaryPtr <= 0 || this.#lanesPtr <= 0 || this.#sitesPtr <= 0 || this.#romPtr <= 0) {
      throw new Error("vein: blood_alloc failed during vein-cpu6502 engine init");
    }
  }

  public gateCount(): number {
    this.#assertAlive();
    return this.#exports.vein_cpu6502_gate_count(this.#handle) >>> 0;
  }

  public readRomBytes(): Uint8Array {
    this.#assertAlive();
    const n = this.#exports.vein_cpu6502_read_rom(this.#handle, this.#romPtr, ROM_BYTES);
    if (n !== ROM_BYTES) throw new Error(`vein: vein_cpu6502_read_rom failed (${n})`);
    return new Uint8Array(this.#exports.memory.buffer, this.#romPtr, ROM_BYTES).slice();
  }

  public reset(programId: ProgramId): void {
    this.#assertAlive();
    this.#programId = programId;
    const rc = this.#exports.vein_cpu6502_reset(this.#handle, programId);
    if (rc < 0) throw new Error(`vein: vein_cpu6502_reset failed (${rc})`);
  }

  public injectFault(lane: number, site: number, kind: FaultKind): void {
    this.#assertAlive();
    const rc = this.#exports.vein_cpu6502_inject_fault(this.#handle, lane, site, kind);
    if (rc < 0) throw new Error(`vein: vein_cpu6502_inject_fault failed (${rc})`);
  }

  public inject63Preset(): void {
    this.#assertAlive();
    const rc = this.#exports.vein_cpu6502_inject_63_preset(this.#handle);
    if (rc < 0) throw new Error(`vein: vein_cpu6502_inject_63_preset failed (${rc})`);
  }

  public clearFaults(): void {
    this.#assertAlive();
    const rc = this.#exports.vein_cpu6502_clear_faults(this.#handle);
    if (rc < 0) throw new Error(`vein: vein_cpu6502_clear_faults failed (${rc})`);
  }

  /** Executes `cycles` across all 64 parallel universes in Blood WASM; returns elapsed µs per cycle. */
  public step(cycles = 1): number {
    this.#assertAlive();
    const t0 = performance.now();
    const rc = this.#exports.vein_cpu6502_step(this.#handle, cycles);
    const dtUs = ((performance.now() - t0) * 1000) / Math.max(1, cycles);
    if (rc < 0) throw new Error(`vein: vein_cpu6502_step failed (${rc})`);
    return dtUs;
  }

  public readSnapshot(lastStepUs = 0): CpuSnapshot {
    this.#assertAlive();
    const sumBytes = this.#exports.vein_cpu6502_read_summary(this.#handle, this.#summaryPtr, SUMMARY_BYTES);
    const laneBytes = this.#exports.vein_cpu6502_read_lanes(this.#handle, this.#lanesPtr, LANES_BYTES);
    const siteBytes = this.#exports.vein_cpu6502_read_sites(this.#handle, this.#sitesPtr, SITES_BYTES);
    if (sumBytes !== SUMMARY_BYTES || laneBytes !== LANES_BYTES || siteBytes !== SITES_BYTES) {
      throw new Error(`vein: unexpected cpu6502 telemetry bytes (${sumBytes}, ${laneBytes}, ${siteBytes})`);
    }

    const mem = this.#exports.memory.buffer;
    const sumView = new DataView(mem, this.#summaryPtr, SUMMARY_BYTES);
    const cycle = Number(sumView.getBigUint64(0, true));
    const detectedMask = sumView.getBigUint64(8, true);
    const silentMask = sumView.getBigUint64(16, true);
    const xCorruptedMask = sumView.getBigUint64(24, true);
    const gateCount = sumView.getUint32(32, true);
    const siteCount = sumView.getUint32(36, true);
    const programId = (sumView.getUint8(44) % 3) as ProgramId;
    const activeFaultCount = sumView.getUint8(60);
    const xCorruptedCount = sumView.getUint8(62);

    const lanesView = new DataView(mem, this.#lanesPtr, LANES_BYTES);
    const lanes: LaneState[] = [];
    for (let i = 0; i < 64; i += 1) {
      const o = i * 16;
      const a = lanesView.getUint8(o + 0);
      const x = lanesView.getUint8(o + 1);
      const y = lanesView.getUint8(o + 2);
      const pc = lanesView.getUint8(o + 3);
      const flags = lanesView.getUint8(o + 4);
      const status = lanesView.getUint8(o + 5); // 0=Golden/Clean, 1=Masked, 2=Detected, 3=XCorrupted
      const rawSite = lanesView.getUint8(o + 6);
      const faultSite = rawSite === 255 ? -1 : rawSite;
      const faultKind = (lanesView.getUint8(o + 7) & 3) as FaultKind;
      const zp: number[] = [];
      for (let z = 0; z < 8; z += 1) {
        zp.push(lanesView.getUint8(o + 8 + z));
      }
      const bit = 1n << BigInt(i);
      const xCorrupted = i > 0 && (status === 3 || (xCorruptedMask & bit) !== 0n);
      const diverged = i > 0 && (status === 2 || status === 3 || (detectedMask & bit) !== 0n);
      lanes.push({
        lane: i,
        a,
        x,
        y,
        pc,
        flags,
        xMask: xCorrupted ? 0xff : 0,
        faultSite,
        faultKind,
        diverged,
        xCorrupted,
        zp,
      });
    }

    const sitesView = new DataView(mem, this.#sitesPtr, SITES_BYTES);
    const actualSites = Math.min(64, siteCount);
    const sites: FaultSiteInfo[] = [];
    for (let i = 0; i < actualSites; i += 1) {
      const o = i * 20;
      const blockId = (sitesView.getUint8(o + 0) % 5) as BlockId;
      const bitIndex = sitesView.getUint8(o + 1);
      const rawVal = sitesView.getBigUint64(o + 4, true);
      const rawUnk = sitesView.getBigUint64(o + 12, true);
      // Val64 encoding: Z = (val=0, unk=1), X = (val=1, unk=1)
      const zMask = rawUnk & ~rawVal;
      const xMask = rawUnk & rawVal;
      const meta = siteMetadata(i);
      sites.push({
        siteId: i,
        blockId,
        bitIndex,
        name: meta.name,
        gateKind: meta.gateKind,
        valMask: rawVal,
        unkMask: xMask,
        zMask,
      });
    }

    // Separate pure logical divergences (Detected without X) from X-Corrupted for clear KPIs
    const detectedNonX = popcount64(detectedMask & ~xCorruptedMask);

    const summary: CpuSummary = {
      cycle,
      programId: programId ?? this.#programId,
      gateCount,
      siteCount: actualSites,
      detectedMask,
      silentMask,
      xCorruptedMask,
      activeFaultCount,
      detectedCount: detectedNonX,
      silentCount: popcount64(silentMask),
      xCorruptedCount,
      lastStepUs,
    };

    return { summary, lanes, sites };
  }

  public dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#exports.blood_free(this.#summaryPtr, SUMMARY_BYTES);
    this.#exports.blood_free(this.#lanesPtr, LANES_BYTES);
    this.#exports.blood_free(this.#sitesPtr, SITES_BYTES);
    this.#exports.blood_free(this.#romPtr, ROM_BYTES);
    this.#exports.vein_cpu6502_destroy(this.#handle);
    this.#handle = 0n;
  }

  #assertAlive(): void {
    if (this.#disposed || this.#handle === 0n) {
      throw new Error("vein: Cpu6502WasmEngine has been disposed");
    }
  }
}

export async function bootCpu6502Wasm(
  url = "./vein-cpu6502.wasm",
  initialProgram: ProgramId = 1,
): Promise<CpuWasmBootState> {
  try {
    const resp = await fetch(url);
    if (!resp.ok) {
      return { status: "error", message: `HTTP ${resp.status} fetching ${url}` };
    }
    const bytes = await resp.arrayBuffer();
    const instantiated = await WebAssembly.instantiate(bytes, {});
    const exports = instantiated.instance.exports as unknown as Cpu6502WasmExports;
    exports.__wasm_call_ctors?.();
    const handle = exports.vein_cpu6502_create(initialProgram);
    if (handle === 0n) {
      return { status: "error", message: "vein_cpu6502_create returned null handle (0n)" };
    }
    const engine = new Cpu6502WasmEngine(exports, handle, initialProgram);
    return {
      status: "ready",
      engine,
      rawBytes: bytes.byteLength,
      gateCount: engine.gateCount(),
    };
  } catch (err) {
    return {
      status: "error",
      message: err instanceof Error ? err.message : String(err),
    };
  }
}
