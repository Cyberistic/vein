// Tree-shakeable headless Vein engine wrapping `@vein/wasm`.

import {
  NODE_INSTANCE_WORDS,
  VeinWasmEngine,
  type CnnPrediction,
  type FluidStepOptions,
  type FluidStepResult,
  type LifeStepResult,
  type LodCutParams,
  type LodCutResult,
  type ShaderCompileOptions,
} from "../../wasm/dist/index.js";
import {
  VeinError,
  type DrawListView,
  type VeinStats,
  type VeinViewport,
  type VeinWasmSource,
} from "./types.ts";

export interface StepFrameOptions {
  readonly timeS?: number;
  readonly expandPx?: number;
  readonly fadeBandPx?: number;
  readonly maxPrimitives?: number;
}

export interface FrameStepResult {
  readonly drawList: DrawListView;
  readonly stats: VeinStats;
  readonly cut: LodCutResult;
}

export interface LifeCircuitStepOptions {
  readonly resetPattern?: number;
  readonly loadBits?: bigint;
}

export interface VeinEngine {
  readonly abiVersion: number;
  readonly layoutHash: bigint;
  readonly memory: WebAssembly.Memory;
  readonly disposed: boolean;
  stepFrame(viewport: VeinViewport, options?: StepFrameOptions): FrameStepResult;
  runLodCut(params?: LodCutParams): LodCutResult & { readonly drawList: DrawListView };
  canonicalDigit(digit: number): Float32Array;
  predictCnn(pixels: Float32Array | readonly number[]): CnnPrediction;
  stepLifeCircuit(steps?: number, options?: LifeCircuitStepOptions): LifeStepResult;
  compileWgsl(options?: ShaderCompileOptions): string;
  evalShaderPixel(
    u: number,
    v: number,
    t: number,
    options?: Pick<ShaderCompileOptions, "density" | "rippleFreq">,
  ): [number, number, number];
  stepFluid(options?: FluidStepOptions): FluidStepResult;
  getStats(): VeinStats;
  dispose(): void;
}

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

async function resolveWasmModule(source: VeinWasmSource): Promise<WebAssembly.Module> {
  if (source instanceof WebAssembly.Module) {
    return source;
  }
  if (source instanceof ArrayBuffer || ArrayBuffer.isView(source)) {
    return WebAssembly.compile(source);
  }
  if (typeof Response !== "undefined" && source instanceof Response) {
    if (!source.ok) {
      throw new VeinError(
        "LOAD_FAILED",
        `failed to load vein.wasm HTTP ${source.status} (${source.url || "response"})`,
      );
    }
    if (typeof WebAssembly.compileStreaming === "function") {
      try {
        return await WebAssembly.compileStreaming(source.clone());
      } catch {
        // Fallback when server omits application/wasm MIME header.
      }
    }
    return WebAssembly.compile(await source.arrayBuffer());
  }
  if (typeof source === "string" || source instanceof URL) {
    if (typeof fetch !== "function") {
      throw new VeinError(
        "LOAD_FAILED",
        `cannot fetch "${String(source)}" without global fetch; pass BufferSource or WebAssembly.Module`,
      );
    }
    const resp = await fetch(source);
    return resolveWasmModule(resp);
  }
  throw new VeinError("INVALID_ARG", `unsupported wasmSource value: ${String(source)}`);
}

class VeinCoreEngine implements VeinEngine {
  readonly #wasm: VeinWasmEngine;
  readonly #abiVersion: number;
  readonly #layoutHash: bigint;

  #disposed = false;
  #stats: VeinStats;

  constructor(wasm: VeinWasmEngine) {
    this.#wasm = wasm;
    this.#abiVersion = wasm.abiVersion();
    this.#layoutHash = wasm.layoutHash();
    this.#stats = {
      abiVersion: this.#abiVersion,
      layoutHash: this.#layoutHash,
      frameSeq: 0n,
      nodeCount: 0,
      edgeCount: 0,
      busCount: 0,
      labelCount: 0,
      totalLogicalNodes: 0,
      clusterCount: 0,
      wasmMemoryBytes: wasm.memory.buffer.byteLength,
      lastFrameMs: 0,
    };
  }

  get abiVersion(): number {
    return this.#abiVersion;
  }

  get layoutHash(): bigint {
    return this.#layoutHash;
  }

  get memory(): WebAssembly.Memory {
    this.#assertAlive();
    return this.#wasm.memory;
  }

  get disposed(): boolean {
    return this.#disposed;
  }

  #assertAlive(): void {
    if (this.#disposed) {
      throw new VeinError("ENGINE_DISPOSED", "engine instance has already been disposed");
    }
  }

  #toDrawList(cut: LodCutResult): DrawListView {
    return {
      strideWords: NODE_INSTANCE_WORDS,
      nodeCount: cut.nodeCount,
      nodesF32: cut.nodesF32,
      nodesU32: cut.nodesU32,
      busCount: cut.busCount,
      labelCount: cut.labelCount,
      frameSeq: cut.frameSeq,
      totalLogicalNodes: cut.totalLogicalNodes,
      isZeroCopyWasm: cut.nodesF32.buffer === this.#wasm.memory.buffer,
    };
  }

  stepFrame(viewport: VeinViewport, options: StepFrameOptions = {}): FrameStepResult {
    this.#assertAlive();
    if (!Number.isFinite(viewport.zoom) || viewport.zoom <= 0) {
      throw new VeinError("INVALID_ARG", `viewport.zoom must be finite > 0, got ${viewport.zoom}`);
    }
    if (!Number.isFinite(viewport.width) || viewport.width <= 0 || !Number.isFinite(viewport.height) || viewport.height <= 0) {
      throw new VeinError(
        "INVALID_ARG",
        `viewport dimensions must be finite > 0, got ${viewport.width}x${viewport.height}`,
      );
    }

    const t0 = nowMs();
    const cx = (viewport.width * 0.5 - viewport.x) / viewport.zoom;
    const cy = (viewport.height * 0.5 - viewport.y) / viewport.zoom;

    const cut = this.#wasm.runLodCut({
      cx,
      cy,
      zoom: viewport.zoom,
      vw: viewport.width,
      vh: viewport.height,
      ...(viewport.dpr !== undefined ? { dpr: viewport.dpr } : {}),
      ...(options.timeS !== undefined ? { timeS: options.timeS } : {}),
      ...(options.expandPx !== undefined ? { expandPx: options.expandPx } : {}),
      ...(options.fadeBandPx !== undefined ? { fadeBandPx: options.fadeBandPx } : {}),
      ...(options.maxPrimitives !== undefined ? { maxPrimitives: options.maxPrimitives } : {}),
    });
    const elapsed = nowMs() - t0;
    const drawList = this.#toDrawList(cut);

    this.#stats = {
      abiVersion: this.#abiVersion,
      layoutHash: this.#layoutHash,
      frameSeq: cut.frameSeq,
      nodeCount: cut.nodeCount,
      edgeCount: 0,
      busCount: cut.busCount,
      labelCount: cut.labelCount,
      totalLogicalNodes: cut.totalLogicalNodes,
      clusterCount: cut.clusterCount,
      wasmMemoryBytes: this.#wasm.memory.buffer.byteLength,
      lastFrameMs: elapsed,
    };

    return { drawList, stats: this.#stats, cut };
  }

  runLodCut(params: LodCutParams = {}): LodCutResult & { readonly drawList: DrawListView } {
    this.#assertAlive();
    const t0 = nowMs();
    const cut = this.#wasm.runLodCut(params);
    const elapsed = nowMs() - t0;
    const drawList = this.#toDrawList(cut);
    this.#stats = {
      abiVersion: this.#abiVersion,
      layoutHash: this.#layoutHash,
      frameSeq: cut.frameSeq,
      nodeCount: cut.nodeCount,
      edgeCount: 0,
      busCount: cut.busCount,
      labelCount: cut.labelCount,
      totalLogicalNodes: cut.totalLogicalNodes,
      clusterCount: cut.clusterCount,
      wasmMemoryBytes: this.#wasm.memory.buffer.byteLength,
      lastFrameMs: elapsed,
    };
    return { ...cut, drawList };
  }

  canonicalDigit(digit: number): Float32Array {
    this.#assertAlive();
    if (!Number.isInteger(digit) || digit < 0 || digit > 9) {
      throw new VeinError("INVALID_ARG", `canonicalDigit expects integer 0..9, got ${digit}`);
    }
    return this.#wasm.canonicalDigit(digit);
  }

  predictCnn(pixels: Float32Array | readonly number[]): CnnPrediction {
    this.#assertAlive();
    if (pixels.length !== 64) {
      throw new VeinError("INVALID_ARG", `predictCnn expects 64 pixels, got ${pixels.length}`);
    }
    return this.#wasm.predictDigit(pixels);
  }

  stepLifeCircuit(steps = 1, options: LifeCircuitStepOptions = {}): LifeStepResult {
    this.#assertAlive();
    if (!Number.isInteger(steps) || steps < 0) {
      throw new VeinError("INVALID_ARG", `stepLifeCircuit steps must be non-negative integer, got ${steps}`);
    }
    if (options.resetPattern !== undefined) {
      this.#wasm.resetLifeCircuit(options.resetPattern);
    }
    if (options.loadBits !== undefined) {
      this.#wasm.loadLifeBits(options.loadBits);
    }
    return this.#wasm.stepLifeCircuit(steps);
  }

  compileWgsl(options: ShaderCompileOptions = {}): string {
    this.#assertAlive();
    return this.#wasm.compileShaderWgsl(options);
  }

  evalShaderPixel(
    u: number,
    v: number,
    t: number,
    options: Pick<ShaderCompileOptions, "density" | "rippleFreq"> = {},
  ): [number, number, number] {
    this.#assertAlive();
    return this.#wasm.evalShaderPixel(u, v, t, options);
  }

  stepFluid(options: FluidStepOptions = {}): FluidStepResult {
    this.#assertAlive();
    return this.#wasm.stepFluid(options);
  }

  getStats(): VeinStats {
    this.#assertAlive();
    return {
      ...this.#stats,
      wasmMemoryBytes: this.#wasm.memory.buffer.byteLength,
    };
  }

  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    this.#wasm.dispose();
  }
}

/** Instantiate a headless `@vein/core` engine backed by freestanding Blood `vein.wasm`. */
export async function createVeinEngine(wasmSource: VeinWasmSource): Promise<VeinEngine> {
  const mod = await resolveWasmModule(wasmSource);
  const wasm = VeinWasmEngine.fromModule(mod);
  return new VeinCoreEngine(wasm);
}
