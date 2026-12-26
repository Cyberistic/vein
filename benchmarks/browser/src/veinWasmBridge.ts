// Thin strict-typed WebAssembly bridge loading the real freestanding Blood `vein.wasm`
// binary (`public/vein.wasm`) with zero host imports and zero-copy linear memory views.

export const VEIN_ABI_VERSION = 0x0001_0000;
const VEIN_FRAME_HDR_BYTES = 104;
const NODE_INSTANCE_BYTES = 52;
export const NODE_INSTANCE_WORDS = 13;

const FrameHdrOff = {
  ABI_VERSION: 0,
  STATUS: 4,
  FLAGS: 8,
  SCALE_BUCKET: 12,
  FRAME_SEQ: 16,
  GRAPH_EPOCH: 24,
  CX: 32,
  CY: 40,
  ZOOM: 48,
  VW: 56,
  VH: 60,
  DPR: 64,
  TIME_S: 68,
  NODE_COUNT: 72,
  EDGE_COUNT: 76,
  BUS_COUNT: 80,
  LABEL_COUNT: 84,
  TOTAL_LOGICAL_NODES: 88,
  HOVER_KEY: 92,
  SELECTED_KEY: 96,
  RESERVED: 100,
} as const;

interface RawVeinExports {
  readonly memory: WebAssembly.Memory;
  readonly __wasm_call_ctors?: () => void;
  readonly blood_alloc: (size: number, align: number) => number;
  readonly blood_free: (ptr: number, size: number) => void;
  readonly vein_abi_version: () => number;
  readonly vein_layout_hash: () => bigint;
  readonly vein_lod_1m_create: () => bigint;
  readonly vein_lod_1m_destroy: (handle: bigint) => number;
  readonly vein_lod_1m_cluster_count: (handle: bigint) => number;
  readonly vein_lod_cut_1m: (
    handle: bigint,
    hdrPtr: number,
    expandPx: number,
    fadeBandPx: number,
    maxPrimitives: number,
    outPtr: number,
    outCap: number,
  ) => number;
}

function isFn(v: unknown): v is (...args: never[]) => unknown {
  return typeof v === 'function';
}

function narrowExports(raw: WebAssembly.Exports): RawVeinExports {
  const mem = raw['memory'];
  if (!(mem instanceof WebAssembly.Memory)) {
    throw new Error('vein: missing WASM linear memory export');
  }
  const required = [
    'blood_alloc',
    'blood_free',
    'vein_abi_version',
    'vein_layout_hash',
    'vein_lod_1m_create',
    'vein_lod_1m_destroy',
    'vein_lod_1m_cluster_count',
    'vein_lod_cut_1m',
  ] as const;
  for (const name of required) {
    if (!isFn(raw[name])) {
      throw new Error(`vein: missing required WASM export '${name}'`);
    }
  }
  return raw as unknown as RawVeinExports;
}

export interface WasmCutView {
  readonly nodeCount: number;
  readonly clusterCount: number;
  readonly totalLogicalNodes: number;
  readonly nodesF32: Float32Array;
  readonly nodesU32: Uint32Array;
  readonly zeroCopyVerified: boolean;
}

export class BenchVeinWasm {
  readonly #ex: RawVeinExports;
  readonly #lodHandle: bigint;
  readonly #hdrPtr: number;
  readonly #nodesPtr: number;
  readonly #nodesCap: number;
  readonly byteLength: number;
  readonly abiVersion: number;
  readonly layoutHashHex: string;
  #disposed = false;

  private constructor(ex: RawVeinExports, byteLength: number) {
    this.#ex = ex;
    this.byteLength = byteLength;
    this.abiVersion = ex.vein_abi_version() >>> 0;
    if (this.abiVersion !== VEIN_ABI_VERSION) {
      throw new Error(`vein: unexpected ABI version 0x${this.abiVersion.toString(16)}`);
    }
    this.layoutHashHex = `0x${BigInt.asUintN(64, ex.vein_layout_hash()).toString(16)}`;
    this.#hdrPtr = ex.blood_alloc(VEIN_FRAME_HDR_BYTES, 16) >>> 0;
    this.#nodesCap = 2048;
    this.#nodesPtr = ex.blood_alloc(this.#nodesCap * NODE_INSTANCE_BYTES, 16) >>> 0;
    this.#lodHandle = ex.vein_lod_1m_create();
    if (this.#lodHandle === 0n) {
      throw new Error('vein: vein_lod_1m_create returned null handle');
    }
  }

  static async load(url = '/vein.wasm'): Promise<BenchVeinWasm> {
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`vein: failed to fetch ${url} (HTTP ${res.status})`);
    }
    const bytes = await res.arrayBuffer();
    const mod = await WebAssembly.compile(bytes);
    const imports = WebAssembly.Module.imports(mod);
    if (imports.length !== 0) {
      throw new Error(`vein: expected 0 WASM host imports, got ${imports.length}`);
    }
    const inst = new WebAssembly.Instance(mod, {});
    const ex = narrowExports(inst.exports);
    ex.__wasm_call_ctors?.();
    return new BenchVeinWasm(ex, bytes.byteLength);
  }

  cut(cx: number, cy: number, zoom: number, vw: number, vh: number, dpr: number, timeS: number): WasmCutView {
    if (this.#disposed) {
      throw new Error('vein: BenchVeinWasm disposed');
    }
    const hdr = new DataView(this.#ex.memory.buffer, this.#hdrPtr, VEIN_FRAME_HDR_BYTES);
    hdr.setUint32(FrameHdrOff.ABI_VERSION, VEIN_ABI_VERSION, true);
    hdr.setInt32(FrameHdrOff.STATUS, 0, true);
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

    const status = this.#ex.vein_lod_cut_1m(
      this.#lodHandle,
      this.#hdrPtr,
      48.0,
      24.0,
      this.#nodesCap,
      this.#nodesPtr,
      this.#nodesCap,
    );
    if (status !== 0) {
      throw new Error(`vein: vein_lod_cut_1m failed (status=${status})`);
    }

    const outHdr = new DataView(this.#ex.memory.buffer, this.#hdrPtr, VEIN_FRAME_HDR_BYTES);
    const nodeCount = Math.min(outHdr.getUint32(FrameHdrOff.NODE_COUNT, true), this.#nodesCap);
    const words = nodeCount * NODE_INSTANCE_WORDS;
    const nodesF32 = new Float32Array(this.#ex.memory.buffer, this.#nodesPtr, words);
    const nodesU32 = new Uint32Array(this.#ex.memory.buffer, this.#nodesPtr, words);

    return {
      nodeCount,
      clusterCount: this.#ex.vein_lod_1m_cluster_count(this.#lodHandle) >>> 0,
      totalLogicalNodes: outHdr.getUint32(FrameHdrOff.TOTAL_LOGICAL_NODES, true),
      nodesF32,
      nodesU32,
      zeroCopyVerified: nodesF32.buffer === this.#ex.memory.buffer,
    };
  }

  wasmMemoryBytes(): number {
    return this.#ex.memory.buffer.byteLength;
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#ex.vein_lod_1m_destroy(this.#lodHandle);
    this.#ex.blood_free(this.#nodesPtr, this.#nodesCap * NODE_INSTANCE_BYTES);
    this.#ex.blood_free(this.#hdrPtr, VEIN_FRAME_HDR_BYTES);
  }
}
