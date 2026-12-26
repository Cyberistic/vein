// Zero-copy WebAssembly runtime bridge for Vein Blood kernels.

import {
  CmosFaultKind,
  EXPECTED_LAYOUT_HASH,
  FrameHdrOff,
  LEGACY_V1_LAYOUT_HASH,
  NODE_INSTANCE_BYTES,
  NODE_INSTANCE_WORDS,
  VEIN_ABI_VERSION,
  VEIN_FRAME_HDR_BYTES,
  VeinStatus,
  narrowVeinExports,
  type CmosFaultKindCode,
  type CmosGateKindCode,
  type CmosLogicBitCode,
  type RoutePortSideCode,
  type VeinWasmExports,
} from "./abi.ts";
import { WasmArena, type ArenaSlot } from "./arena.ts";

export interface LodCutParams {
  readonly cx?: number;
  readonly cy?: number;
  readonly zoom?: number;
  readonly vw?: number;
  readonly vh?: number;
  readonly dpr?: number;
  readonly timeS?: number;
  readonly expandPx?: number;
  readonly fadeBandPx?: number;
  readonly maxPrimitives?: number;
}

export interface LodCutResult {
  readonly status: number;
  readonly flags: number;
  readonly frameSeq: bigint;
  readonly nodeCount: number;
  readonly busCount: number;
  readonly labelCount: number;
  readonly totalLogicalNodes: number;
  readonly clusterCount: number;
  /** Zero-copy Float32Array view over WASM linear memory (stride = 13 words / 52 B). */
  readonly nodesF32: Float32Array;
  /** Zero-copy Uint32Array view over the exact same WASM linear memory slice. */
  readonly nodesU32: Uint32Array;
}

export interface LifeStepResult {
  readonly grid: bigint;
  readonly gateCount: number;
  readonly generation: bigint;
}

export interface CnnPrediction {
  readonly digit: number;
  /** Zero-copy 10-element Float32Array view over WASM linear memory. */
  readonly probs: Float32Array;
}

export interface ShaderCompileOptions {
  readonly preset?: number;
  readonly density?: number;
  readonly rippleFreq?: number;
}

export interface FluidStepOptions {
  readonly size?: number;
  readonly dtS?: number;
  readonly impulse?: {
    readonly x: number;
    readonly y: number;
    readonly radius: number;
    readonly strength: number;
  };
}

export interface FluidStepResult {
  readonly width: number;
  readonly height: number;
  readonly count: number;
  readonly energy: number;
  /** Zero-copy Float32Array heightfield view over WASM linear memory. */
  readonly heights: Float32Array;
}

export interface LayeredLayoutParams {
  readonly widths: Float32Array | readonly number[];
  readonly heights: Float32Array | readonly number[];
  readonly src: Uint32Array | readonly number[];
  readonly dst: Uint32Array | readonly number[];
  readonly nodeGap?: number;
  readonly layerGap?: number;
  readonly sweeps?: number;
}

export interface LayeredLayoutResult {
  readonly crossings: number;
  readonly xs: Float32Array;
  readonly ys: Float32Array;
}

export interface StrictRouteParams {
  readonly srcX: number;
  readonly srcY: number;
  readonly srcSide: RoutePortSideCode;
  readonly dstX: number;
  readonly dstY: number;
  readonly dstSide: RoutePortSideCode;
  readonly stubLen?: number;
  readonly obstaclePad?: number;
  /** Flat [minX, minY, maxX, maxY, ...] obstacle rectangles. */
  readonly obstaclesXyxy?: Float32Array | readonly number[];
  readonly maxPoints?: number;
}

export type StrictRouteResult =
  | {
      readonly ok: true;
      readonly pointCount: number;
      readonly xs: Float32Array;
      readonly ys: Float32Array;
    }
  | {
      readonly ok: false;
      readonly status: number;
      readonly reason: string;
    };

export interface MarkovStepParams {
  readonly states: number;
  /** Row-major N*N transition probabilities. */
  readonly matrix: Float64Array | readonly number[];
  readonly startState?: number;
  readonly steps?: number;
  readonly seed?: bigint;
}

export interface MarkovStepResult {
  readonly states: number;
  readonly stationary: Float64Array;
  readonly visits: Uint32Array;
}

const textDecoder = new TextDecoder("utf-8", { fatal: true });
const textEncoder = new TextEncoder();

export class VeinWasmEngine {
  readonly #exports: VeinWasmExports;
  readonly #arena: WasmArena;

  #disposed = false;
  #lod1mHandle = 0n;
  #lifeHandle = 0n;
  #cnnHandle = 0n;
  #fluidHandle = 0n;
  #fluidSize = 0;

  #hdrSlot: ArenaSlot;
  #nodesSlot: ArenaSlot;
  #nodesCap: number;
  #cnnInSlot: ArenaSlot | null = null;
  #cnnProbsSlot: ArenaSlot | null = null;
  #textSlot: ArenaSlot | null = null;
  #rgbSlot: ArenaSlot | null = null;
  #fluidSlot: ArenaSlot | null = null;
  #fluidCap = 0;

  private constructor(exports: VeinWasmExports) {
    this.#exports = exports;
    this.#arena = new WasmArena(exports);

    // Lean initial scratch: only frame header + 512 nodes (~26.7 KB); other slots allocate lazily.
    this.#hdrSlot = this.#arena.alloc(VEIN_FRAME_HDR_BYTES, 16);
    this.#nodesCap = 512;
    this.#nodesSlot = this.#arena.alloc(this.#nodesCap * NODE_INSTANCE_BYTES, 16);
  }

  /** Compile & instantiate a freestanding `vein.wasm` binary with full ABI handshake. */
  static async fromBytes(bytes: BufferSource): Promise<VeinWasmEngine> {
    const mod = await WebAssembly.compile(bytes);
    return VeinWasmEngine.fromModule(mod);
  }

  /** Instantiate a precompiled `WebAssembly.Module` with strict zero-import & ABI handshake. */
  static fromModule(mod: WebAssembly.Module): VeinWasmEngine {
    const imports = WebAssembly.Module.imports(mod);
    if (imports.length !== 0) {
      const names = imports.map((imp) => `${imp.module}.${imp.name}`).join(", ");
      throw new Error(`vein: freestanding WASM module must have 0 host imports, found: ${names}`);
    }

    const instance = new WebAssembly.Instance(mod, {});
    const exports = narrowVeinExports(instance.exports);
    exports.__wasm_call_ctors?.();

    const actualVersion = exports.vein_abi_version() >>> 0;
    if (actualVersion !== VEIN_ABI_VERSION) {
      throw new Error(
        `vein: ABI version mismatch (expected 0x${VEIN_ABI_VERSION.toString(16)}, got 0x${actualVersion.toString(16)})`,
      );
    }

    const actualHash = BigInt.asUintN(64, exports.vein_layout_hash());
    if (actualHash !== EXPECTED_LAYOUT_HASH && actualHash !== LEGACY_V1_LAYOUT_HASH) {
      throw new Error(
        `vein: layout hash mismatch (expected 0x${EXPECTED_LAYOUT_HASH.toString(16)}, got 0x${actualHash.toString(16)})`,
      );
    }

    return new VeinWasmEngine(exports);
  }

  get memory(): WebAssembly.Memory {
    return this.#exports.memory;
  }

  /** Detect which WASM profile is loaded (`full` = 10 kernels, `core` = slim LOD/layout/route, `v1` = legacy). */
  get profile(): "full" | "core" | "v1" {
    if (this.#exports.vein_cmos_eval_gate !== undefined && this.#exports.vein_cnn_predict !== undefined) {
      return "full";
    }
    if (this.#exports.vein_layout_layered !== undefined && this.#exports.vein_route_strict !== undefined) {
      return "core";
    }
    return "v1";
  }

  #ensureTextSlot(minBytes = 4096): ArenaSlot {
    if (!Number.isInteger(minBytes) || minBytes <= 0) {
      throw new Error(`vein: invalid text scratch size minBytes=${minBytes}`);
    }
    if (this.#textSlot === null || this.#textSlot.byteLen < minBytes) {
      // Allocate replacement BEFORE freeing old slot so a throwing alloc never causes UAF.
      const nextSlot = this.#arena.alloc(minBytes, 16);
      if (this.#textSlot !== null) {
        this.#arena.free(this.#textSlot);
      }
      this.#textSlot = nextSlot;
    }
    return this.#textSlot;
  }

  #ensureCnnSlots(): { readonly inSlot: ArenaSlot; readonly probsSlot: ArenaSlot } {
    if (this.#cnnInSlot === null) {
      this.#cnnInSlot = this.#arena.alloc(64 * 4, 16);
    }
    if (this.#cnnProbsSlot === null) {
      this.#cnnProbsSlot = this.#arena.alloc(10 * 4, 16);
    }
    return { inSlot: this.#cnnInSlot, probsSlot: this.#cnnProbsSlot };
  }

  #ensureRgbSlot(): ArenaSlot {
    if (this.#rgbSlot === null) {
      this.#rgbSlot = this.#arena.alloc(3 * 4, 16);
    }
    return this.#rgbSlot;
  }

  #requireExport<T>(fn: T | undefined, name: string): T {
    if (fn === undefined) {
      throw new Error(`vein: ${name} is not exported by this WASM profile (load full vein.wasm)`);
    }
    return fn;
  }

  #assertAlive(): void {
    if (this.#disposed) {
      throw new Error("vein: VeinWasmEngine instance has been disposed");
    }
  }

  abiVersion(): number {
    this.#assertAlive();
    return this.#exports.vein_abi_version() >>> 0;
  }

  layoutHash(): bigint {
    this.#assertAlive();
    return BigInt.asUintN(64, this.#exports.vein_layout_hash());
  }

  statusText(code: number): string {
    this.#assertAlive();
    const slot = this.#ensureTextSlot(256);
    const needed = this.#exports.vein_status_text(code, slot.ptr, slot.byteLen) >>> 0;
    const len = Math.min(needed, slot.byteLen);
    return textDecoder.decode(this.#arena.u8View(slot, len));
  }

  /** Run the real 1M-node hierarchical `vein_lod` cut into zero-copy linear memory views. */
  runLodCut(params: LodCutParams = {}): LodCutResult {
    this.#assertAlive();
    if (this.#lod1mHandle === 0n) {
      this.#lod1mHandle = this.#exports.vein_lod_1m_create();
      if (this.#lod1mHandle === 0n) {
        throw new Error("vein: vein_lod_1m_create failed");
      }
    }

    const cx = params.cx ?? 500_000.0;
    const cy = params.cy ?? 500_000.0;
    const zoom = params.zoom ?? 0.008;
    const vw = params.vw ?? 1920.0;
    const vh = params.vh ?? 1080.0;
    const dpr = params.dpr ?? 1.0;
    const timeS = params.timeS ?? 0.0;
    const expandPx = params.expandPx ?? 48.0;
    const fadeBandPx = params.fadeBandPx ?? 24.0;
    const maxPrimitives = params.maxPrimitives ?? 2048;
    if (!Number.isInteger(maxPrimitives) || maxPrimitives <= 0) {
      throw new Error(`vein: invalid maxPrimitives=${maxPrimitives}`);
    }

    if (maxPrimitives > this.#nodesCap) {
      // Allocate replacement BEFORE freeing old slot so a throwing alloc never leaves a freed slot live.
      const nextSlot = this.#arena.alloc(maxPrimitives * NODE_INSTANCE_BYTES, 16);
      this.#arena.free(this.#nodesSlot);
      this.#nodesSlot = nextSlot;
      this.#nodesCap = maxPrimitives;
    }

    const hdr = this.#arena.dataView(this.#hdrSlot);
    hdr.setUint32(FrameHdrOff.ABI_VERSION, VEIN_ABI_VERSION, true);
    hdr.setInt32(FrameHdrOff.STATUS, VeinStatus.OK, true);
    hdr.setUint32(FrameHdrOff.FLAGS, 0, true);
    hdr.setUint32(FrameHdrOff.SCALE_BUCKET, 0, true);
    hdr.setBigUint64(FrameHdrOff.FRAME_SEQ, 0n, true);
    hdr.setBigUint64(FrameHdrOff.GRAPH_EPOCH, 0n, true);
    hdr.setFloat64(FrameHdrOff.CX, cx, true);
    hdr.setFloat64(FrameHdrOff.CY, cy, true);
    hdr.setFloat64(FrameHdrOff.ZOOM, zoom, true);
    hdr.setFloat32(FrameHdrOff.VW, vw, true);
    hdr.setFloat32(FrameHdrOff.VH, vh, true);
    hdr.setFloat32(FrameHdrOff.DPR, dpr, true);
    hdr.setFloat32(FrameHdrOff.TIME_S, timeS, true);
    hdr.setUint32(FrameHdrOff.NODE_COUNT, 0, true);
    hdr.setUint32(FrameHdrOff.EDGE_COUNT, 0, true);
    hdr.setUint32(FrameHdrOff.BUS_COUNT, 0, true);
    hdr.setUint32(FrameHdrOff.LABEL_COUNT, 0, true);
    hdr.setUint32(FrameHdrOff.TOTAL_LOGICAL_NODES, 0, true);
    hdr.setUint32(FrameHdrOff.HOVER_KEY, 0, true);
    hdr.setUint32(FrameHdrOff.SELECTED_KEY, 0, true);
    hdr.setUint32(FrameHdrOff.RESERVED, 0, true);

    const status = this.#exports.vein_lod_cut_1m(
      this.#lod1mHandle,
      this.#hdrSlot.ptr,
      expandPx,
      fadeBandPx,
      maxPrimitives,
      this.#nodesSlot.ptr,
      this.#nodesCap,
    );

    // Re-read header via a fresh DataView in case WASM memory grew during execution.
    const outHdr = this.#arena.dataView(this.#hdrSlot);
    const nodeCount = outHdr.getUint32(FrameHdrOff.NODE_COUNT, true);
    const written = Math.min(nodeCount, this.#nodesCap);
    const wordCount = written * NODE_INSTANCE_WORDS;

    return {
      status,
      flags: outHdr.getUint32(FrameHdrOff.FLAGS, true),
      frameSeq: outHdr.getBigUint64(FrameHdrOff.FRAME_SEQ, true),
      nodeCount,
      busCount: outHdr.getUint32(FrameHdrOff.BUS_COUNT, true),
      labelCount: outHdr.getUint32(FrameHdrOff.LABEL_COUNT, true),
      totalLogicalNodes: outHdr.getUint32(FrameHdrOff.TOTAL_LOGICAL_NODES, true),
      clusterCount: this.#exports.vein_lod_1m_cluster_count(this.#lod1mHandle) >>> 0,
      nodesF32: this.#arena.f32View(this.#nodesSlot, wordCount),
      nodesU32: this.#arena.u32View(this.#nodesSlot, wordCount),
    };
  }

  /** Create or reset the real 2,433-gate Game of Life hardware circuit (`0=Glider, 1=Blinker, 2=Toad, 3=RPentomino`). */
  resetLifeCircuit(pattern = 0): LifeStepResult {
    this.#assertAlive();
    const createFn = this.#requireExport(this.#exports.vein_life_create, "vein_life_create");
    const destroyFn = this.#requireExport(this.#exports.vein_life_destroy, "vein_life_destroy");
    if (this.#lifeHandle !== 0n) {
      destroyFn(this.#lifeHandle);
      this.#lifeHandle = 0n;
    }
    this.#lifeHandle = createFn(pattern >>> 0);
    if (this.#lifeHandle === 0n) {
      throw new Error(`vein: vein_life_create(${pattern}) failed`);
    }
    return this.#readLifeState();
  }

  loadLifeBits(bits: bigint): LifeStepResult {
    this.#assertAlive();
    const loadFn = this.#requireExport(this.#exports.vein_life_load_bits, "vein_life_load_bits");
    if (this.#lifeHandle === 0n) {
      this.resetLifeCircuit(4);
    }
    const rc = loadFn(this.#lifeHandle, BigInt.asUintN(64, bits));
    if (rc !== VeinStatus.OK) {
      throw new Error(`vein: vein_life_load_bits failed (${this.statusText(rc)})`);
    }
    return this.#readLifeState();
  }

  /** Step the real 2,433-gate `vein_demos.LifeCircuit` forward by `steps` clock ticks. */
  stepLifeCircuit(steps = 1): LifeStepResult {
    this.#assertAlive();
    const stepFn = this.#requireExport(this.#exports.vein_life_step, "vein_life_step");
    if (this.#lifeHandle === 0n) {
      this.resetLifeCircuit(0);
    }
    if (steps > 0) {
      const rc = stepFn(this.#lifeHandle, steps >>> 0);
      if (rc !== VeinStatus.OK) {
        throw new Error(`vein: vein_life_step(${steps}) failed (${this.statusText(rc)})`);
      }
    }
    return this.#readLifeState();
  }

  #readLifeState(): LifeStepResult {
    const gridFn = this.#requireExport(this.#exports.vein_life_grid, "vein_life_grid");
    const gatesFn = this.#requireExport(this.#exports.vein_life_gate_count, "vein_life_gate_count");
    const genFn = this.#requireExport(this.#exports.vein_life_generation, "vein_life_generation");
    return {
      grid: BigInt.asUintN(64, gridFn(this.#lifeHandle)),
      gateCount: gatesFn(this.#lifeHandle) >>> 0,
      generation: BigInt.asUintN(64, genFn(this.#lifeHandle)),
    };
  }

  /** Fetch the canonical 8x8 (64-float) bitmap for `digit` (`0..=9`) straight from Blood. */
  canonicalDigit(digit: number): Float32Array {
    this.#assertAlive();
    const fn = this.#requireExport(this.#exports.vein_cnn_canonical_digit, "vein_cnn_canonical_digit");
    const { inSlot } = this.#ensureCnnSlots();
    const rc = fn(digit >>> 0, inSlot.ptr, 64);
    if (rc !== VeinStatus.OK) {
      throw new Error(`vein: vein_cnn_canonical_digit(${digit}) failed (${this.statusText(rc)})`);
    }
    return this.#arena.f32View(inSlot, 64);
  }

  /** Run the real 5-layer `vein_cnn.DigitCnn` forward pass on 64 floats. */
  predictDigit(pixels: Float32Array | readonly number[]): CnnPrediction {
    this.#assertAlive();
    const createFn = this.#requireExport(this.#exports.vein_cnn_create, "vein_cnn_create");
    const predictFn = this.#requireExport(this.#exports.vein_cnn_predict, "vein_cnn_predict");
    if (pixels.length !== 64) {
      throw new Error(`vein: predictDigit expects 64 pixels, got ${pixels.length}`);
    }
    // Snapshot caller pixels if backed by WASM linear memory before any call that may grow memory
    // (vein_cnn_create or lazy scratch allocation) and detach `pixels.buffer`.
    const mayGrowMemory =
      this.#cnnHandle === 0n || this.#cnnInSlot === null || this.#cnnProbsSlot === null;
    const sourcePixels: Float32Array | readonly number[] =
      mayGrowMemory &&
      pixels instanceof Float32Array &&
      pixels.buffer === this.#exports.memory.buffer
        ? new Float32Array(pixels)
        : pixels;

    if (this.#cnnHandle === 0n) {
      this.#cnnHandle = createFn();
      if (this.#cnnHandle === 0n) {
        throw new Error("vein: vein_cnn_create failed");
      }
    }

    const { inSlot, probsSlot } = this.#ensureCnnSlots();
    const dst = this.#arena.f32View(inSlot, 64);
    if (sourcePixels !== dst) {
      dst.set(sourcePixels);
    }

    const pred = predictFn(this.#cnnHandle, inSlot.ptr, 64, probsSlot.ptr, 10);
    if (pred < 0) {
      throw new Error(`vein: vein_cnn_predict failed (${this.statusText(pred)})`);
    }
    return {
      digit: pred,
      probs: this.#arena.f32View(probsSlot, 10),
    };
  }

  /** Compile real WGSL surface evaluation code via `vein_demos.ShaderGraph.compile_wgsl`. */
  compileShaderWgsl(options: ShaderCompileOptions = {}): string {
    this.#assertAlive();
    const fn = this.#requireExport(this.#exports.vein_shader_compile_wgsl, "vein_shader_compile_wgsl");
    const preset = (options.preset ?? 0) >>> 0;
    const density = options.density ?? 1.8;
    const rippleFreq = options.rippleFreq ?? 14.0;

    let slot = this.#ensureTextSlot(4096);
    let written = fn(preset, density, rippleFreq, slot.ptr, slot.byteLen);
    if (written < 0) {
      throw new Error(`vein: vein_shader_compile_wgsl failed (${this.statusText(written)})`);
    }
    if (written > slot.byteLen) {
      slot = this.#ensureTextSlot(written);
      written = fn(preset, density, rippleFreq, slot.ptr, slot.byteLen);
      if (written < 0) {
        throw new Error(`vein: vein_shader_compile_wgsl retry failed (${this.statusText(written)})`);
      }
    }
    return textDecoder.decode(this.#arena.u8View(slot, written));
  }

  /** Evaluate the Blood shader graph on CPU for `(u, v, t)` returning `[r, g, b]`. */
  evalShaderPixel(
    u: number,
    v: number,
    t: number,
    options: Pick<ShaderCompileOptions, "density" | "rippleFreq"> = {},
  ): [number, number, number] {
    this.#assertAlive();
    const fn = this.#requireExport(this.#exports.vein_shader_eval_pixel, "vein_shader_eval_pixel");
    const slot = this.#ensureRgbSlot();
    const rc = fn(options.density ?? 1.8, options.rippleFreq ?? 14.0, u, v, t, slot.ptr, 3);
    if (rc !== VeinStatus.OK) {
      throw new Error(`vein: vein_shader_eval_pixel failed (${this.statusText(rc)})`);
    }
    const rgb = this.#arena.f32View(slot, 3);
    return [rgb[0] ?? 0, rgb[1] ?? 0, rgb[2] ?? 0];
  }

  /** Step the real viscous shallow-water `vein_fluid.BloodField` into zero-copy linear memory. */
  stepFluid(options: FluidStepOptions = {}): FluidStepResult {
    this.#assertAlive();
    const createFn = this.#requireExport(this.#exports.vein_fluid_create, "vein_fluid_create");
    const destroyFn = this.#requireExport(this.#exports.vein_fluid_destroy, "vein_fluid_destroy");
    const impulseFn = this.#requireExport(this.#exports.vein_fluid_impulse, "vein_fluid_impulse");
    const stepFn = this.#requireExport(this.#exports.vein_fluid_step, "vein_fluid_step");
    const energyFn = this.#requireExport(this.#exports.vein_fluid_energy, "vein_fluid_energy");

    const size = (options.size ?? (this.#fluidSize > 0 ? this.#fluidSize : 32)) >>> 0;
    if (this.#fluidHandle === 0n || this.#fluidSize !== size) {
      if (this.#fluidHandle !== 0n) {
        destroyFn(this.#fluidHandle);
        this.#fluidHandle = 0n;
      }
      this.#fluidHandle = createFn(size);
      if (this.#fluidHandle === 0n) {
        throw new Error(`vein: vein_fluid_create(${size}) failed (size must be power-of-two in 8..=512)`);
      }
      this.#fluidSize = size;
    }

    const cells = size * size;
    if (this.#fluidSlot === null || this.#fluidCap < cells) {
      // Allocate replacement BEFORE freeing old slot so a throwing alloc never leaves a freed slot live.
      const nextSlot = this.#arena.alloc(cells * 4, 16);
      if (this.#fluidSlot !== null) {
        this.#arena.free(this.#fluidSlot);
      }
      this.#fluidSlot = nextSlot;
      this.#fluidCap = cells;
    }

    if (options.impulse !== undefined) {
      const imp = options.impulse;
      const irc = impulseFn(this.#fluidHandle, imp.x, imp.y, imp.radius, imp.strength);
      if (irc !== VeinStatus.OK) {
        throw new Error(`vein: vein_fluid_impulse failed (${this.statusText(irc)})`);
      }
    }

    const dtS = options.dtS ?? 1.0 / 60.0;
    const count = stepFn(this.#fluidHandle, dtS, this.#fluidSlot.ptr, this.#fluidCap);
    if (count < 0) {
      throw new Error(`vein: vein_fluid_step failed (${this.statusText(count)})`);
    }

    const energy = energyFn(this.#fluidHandle);
    return {
      width: size,
      height: size,
      count,
      energy,
      heights: this.#arena.f32View(this.#fluidSlot, count),
    };
  }

  /** Evaluate a real PMOS/NMOS switch-level CMOS gate with optional physical fault injection. */
  evalCmosGate(
    gateKind: CmosGateKindCode,
    a: CmosLogicBitCode,
    b: CmosLogicBitCode,
    fault: CmosFaultKindCode = CmosFaultKind.NONE,
  ): CmosLogicBitCode {
    this.#assertAlive();
    const fn = this.#exports.vein_cmos_eval_gate;
    if (fn === undefined) {
      throw new Error("vein: vein_cmos_eval_gate requires vein.wasm v2");
    }
    const rc = fn(gateKind >>> 0, a >>> 0, b >>> 0, fault >>> 0);
    if (rc < 0) {
      throw new Error(`vein: vein_cmos_eval_gate failed (${this.statusText(rc)})`);
    }
    return rc as CmosLogicBitCode;
  }

  /** Run real `vein_layout.layout_layered` with crossing minimization over flat typed slices. */
  layoutLayered(params: LayeredLayoutParams): LayeredLayoutResult {
    this.#assertAlive();
    const fn = this.#exports.vein_layout_layered;
    if (fn === undefined) {
      throw new Error("vein: vein_layout_layered requires vein.wasm v2");
    }
    const n = params.widths.length;
    const e = params.src.length;
    if (params.heights.length !== n) {
      throw new Error(`vein: layoutLayered widths(${n}) != heights(${params.heights.length})`);
    }
    if (params.dst.length !== e) {
      throw new Error(`vein: layoutLayered src(${e}) != dst(${params.dst.length})`);
    }
    if (n === 0) {
      return { crossings: 0, xs: new Float32Array(0), ys: new Float32Array(0) };
    }

    const slots: ArenaSlot[] = [];
    const allocTmp = (bytes: number): ArenaSlot => {
      const s = this.#arena.alloc(Math.max(16, bytes), 16);
      slots.push(s);
      return s;
    };

    try {
      const wSlot = allocTmp(n * 4);
      const hSlot = allocTmp(n * 4);
      const sSlot = allocTmp(Math.max(1, e) * 4);
      const dSlot = allocTmp(Math.max(1, e) * 4);
      const oxSlot = allocTmp(n * 4);
      const oySlot = allocTmp(n * 4);

      this.#arena.f32View(wSlot, n).set(params.widths);
      this.#arena.f32View(hSlot, n).set(params.heights);
      if (e > 0) {
        this.#arena.u32View(sSlot, e).set(params.src);
        this.#arena.u32View(dSlot, e).set(params.dst);
      }

      const rc = fn(
        wSlot.ptr,
        n,
        hSlot.ptr,
        n,
        sSlot.ptr,
        e,
        dSlot.ptr,
        e,
        params.nodeGap ?? 24.0,
        params.layerGap ?? 48.0,
        (params.sweeps ?? 8) >>> 0,
        oxSlot.ptr,
        n,
        oySlot.ptr,
        n,
      );
      if (rc < 0) {
        throw new Error(`vein: vein_layout_layered failed (${this.statusText(rc)})`);
      }
      return {
        crossings: rc,
        xs: new Float32Array(this.#arena.f32View(oxSlot, n)),
        ys: new Float32Array(this.#arena.f32View(oySlot, n)),
      };
    } finally {
      for (const s of slots) {
        this.#arena.free(s);
      }
    }
  }

  /** Run strict zero-collision Manhattan routing (`vein_routing.route_manhattan_strict`). */
  routeStrict(params: StrictRouteParams): StrictRouteResult {
    this.#assertAlive();
    const fn = this.#exports.vein_route_strict;
    if (fn === undefined) {
      throw new Error("vein: vein_route_strict requires vein.wasm v2");
    }
    const obs = params.obstaclesXyxy ?? [];
    if (obs.length % 4 !== 0) {
      throw new Error(`vein: obstaclesXyxy length must be multiple of 4, got ${obs.length}`);
    }
    const maxPts = Math.max(8, params.maxPoints ?? 256);

    const slots: ArenaSlot[] = [];
    const allocTmp = (bytes: number): ArenaSlot => {
      const s = this.#arena.alloc(Math.max(16, bytes), 16);
      slots.push(s);
      return s;
    };

    try {
      const obsSlot = allocTmp(Math.max(4, obs.length) * 4);
      const oxSlot = allocTmp(maxPts * 4);
      const oySlot = allocTmp(maxPts * 4);
      if (obs.length > 0) {
        this.#arena.f32View(obsSlot, obs.length).set(obs);
      }

      const rc = fn(
        params.srcX,
        params.srcY,
        params.srcSide >>> 0,
        params.dstX,
        params.dstY,
        params.dstSide >>> 0,
        params.stubLen ?? 16.0,
        params.obstaclePad ?? 4.0,
        obsSlot.ptr,
        obs.length,
        oxSlot.ptr,
        maxPts,
        oySlot.ptr,
        maxPts,
      );
      if (rc < 0) {
        return { ok: false, status: rc, reason: this.statusText(rc) };
      }
      return {
        ok: true,
        pointCount: rc,
        xs: new Float32Array(this.#arena.f32View(oxSlot, rc)),
        ys: new Float32Array(this.#arena.f32View(oySlot, rc)),
      };
    } finally {
      for (const s of slots) {
        this.#arena.free(s);
      }
    }
  }

  /** Run exact Markov stationary solver + zero-alloc Monte Carlo path sampler (`vein_state`). */
  stepMarkov(params: MarkovStepParams): MarkovStepResult {
    this.#assertAlive();
    const fn = this.#exports.vein_markov_step;
    if (fn === undefined) {
      throw new Error("vein: vein_markov_step requires vein.wasm v2");
    }
    const n = params.states >>> 0;
    if (n === 0 || params.matrix.length !== n * n) {
      throw new Error(`vein: stepMarkov expected ${n * n} matrix entries, got ${params.matrix.length}`);
    }

    const slots: ArenaSlot[] = [];
    const allocTmp = (bytes: number): ArenaSlot => {
      const s = this.#arena.alloc(Math.max(16, bytes), 16);
      slots.push(s);
      return s;
    };

    try {
      const matSlot = allocTmp(n * n * 8);
      const piSlot = allocTmp(n * 8);
      const visSlot = allocTmp(n * 4);
      this.#arena.f64View(matSlot, n * n).set(params.matrix);

      const rc = fn(
        n,
        matSlot.ptr,
        n * n,
        (params.startState ?? 0) >>> 0,
        (params.steps ?? 10_000) >>> 0,
        BigInt.asUintN(64, params.seed ?? 1n),
        piSlot.ptr,
        n,
        visSlot.ptr,
        n,
      );
      if (rc < 0) {
        throw new Error(`vein: vein_markov_step failed (${this.statusText(rc)})`);
      }
      return {
        states: rc,
        stationary: new Float64Array(this.#arena.f64View(piSlot, rc)),
        visits: new Uint32Array(this.#arena.u32View(visSlot, rc)),
      };
    } finally {
      for (const s of slots) {
        this.#arena.free(s);
      }
    }
  }

  /** Parse, validate, and canonicalize a `.vn` Graph DSL string via `vein_schema`. */
  canonicalizeDsl(vnSource: string): string {
    this.#assertAlive();
    const fn = this.#exports.vein_dsl_canonicalize;
    if (fn === undefined) {
      throw new Error("vein: vein_dsl_canonicalize requires vein.wasm v2");
    }
    const encoded = textEncoder.encode(vnSource);
    const inSlot = this.#arena.alloc(Math.max(16, encoded.byteLength), 16);
    try {
      if (encoded.byteLength > 0) {
        this.#arena.u8View(inSlot, encoded.byteLength).set(encoded);
      }
      let slot = this.#ensureTextSlot(4096);
      let written = fn(inSlot.ptr, encoded.byteLength, slot.ptr, slot.byteLen);
      if (written < 0) {
        throw new Error(`vein: vein_dsl_canonicalize failed (${this.statusText(written)})`);
      }
      if (written > slot.byteLen) {
        slot = this.#ensureTextSlot(written);
        written = fn(inSlot.ptr, encoded.byteLength, slot.ptr, slot.byteLen);
        if (written < 0) {
          throw new Error(`vein: vein_dsl_canonicalize retry failed (${this.statusText(written)})`);
        }
      }
      return textDecoder.decode(this.#arena.u8View(slot, written));
    } finally {
      this.#arena.free(inSlot);
    }
  }

  /** Destroy all live Blood handles and release all host-owned scratch buffers. */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    if (this.#lod1mHandle !== 0n) {
      this.#exports.vein_lod_1m_destroy(this.#lod1mHandle);
      this.#lod1mHandle = 0n;
    }
    if (this.#lifeHandle !== 0n) {
      this.#exports.vein_life_destroy?.(this.#lifeHandle);
      this.#lifeHandle = 0n;
    }
    if (this.#cnnHandle !== 0n) {
      this.#exports.vein_cnn_destroy?.(this.#cnnHandle);
      this.#cnnHandle = 0n;
    }
    if (this.#fluidHandle !== 0n) {
      this.#exports.vein_fluid_destroy?.(this.#fluidHandle);
      this.#fluidHandle = 0n;
    }
    this.#arena.freeAll();
  }
}
