// Vein C-ABI / WebAssembly wire layout constants, FNV-1a layout hash,
// status codes, and strict runtime export narrowing (zero `any`).

export const VEIN_ABI_VERSION = 0x0001_0000 as const;

export const VEIN_FRAME_HDR_BYTES = 104 as const;
export const VEIN_FRAME_HDR_ALIGN = 8 as const;

export const NODE_INSTANCE_BYTES = 52 as const;
export const NODE_INSTANCE_ALIGN = 4 as const;
export const NODE_INSTANCE_WORDS = 13 as const;

export const EDGE_INSTANCE_BYTES = 52 as const;
export const EDGE_INSTANCE_ALIGN = 4 as const;

export const BUS_INSTANCE_BYTES = 32 as const;
export const BUS_INSTANCE_ALIGN = 4 as const;

export const LABEL_INSTANCE_BYTES = 28 as const;
export const LABEL_INSTANCE_ALIGN = 4 as const;

export const SPATIAL_BOX_BYTES = 16 as const;
export const SPATIAL_BOX_ALIGN = 4 as const;
export const VEIN_ABI_SURFACE_REV = 2 as const;

export const CmosGateKind = {
  NOT: 0,
  NAND2: 1,
  NOR2: 2,
  XOR2: 3,
} as const;
export type CmosGateKindCode = (typeof CmosGateKind)[keyof typeof CmosGateKind];

export const CmosLogicBit = {
  ZERO: 0,
  ONE: 1,
  Z: 2,
  X: 3,
} as const;
export type CmosLogicBitCode = (typeof CmosLogicBit)[keyof typeof CmosLogicBit];

export const CmosFaultKind = {
  NONE: 0,
  SHORT_OUT_GND: 1,
  SHORT_OUT_VDD: 2,
  CUT_PMOS: 3,
} as const;
export type CmosFaultKindCode = (typeof CmosFaultKind)[keyof typeof CmosFaultKind];

export const RoutePortSide = {
  EAST: 0,
  WEST: 1,
  NORTH: 2,
  SOUTH: 3,
} as const;
export type RoutePortSideCode = (typeof RoutePortSide)[keyof typeof RoutePortSide];

export const FRAME_FLAG_VIEWPORT_ONLY = 1 as const;
export const FRAME_FLAG_FORCE_FULL = 2 as const;
export const FRAME_FLAG_TRUNCATED = 4 as const;
export const FRAME_FLAG_FULL_REDRAW = 8 as const;

export const VeinStatus = {
  OK: 0,
  E_HANDLE: -1,
  E_ARG: -2,
  E_CAPACITY: -3,
  E_NOTFOUND: -4,
  E_VERSION: -5,
  E_STATE: -6,
  E_RANGE: -7,
  E_MALFORMED: -8,
  E_NOMEM: -9,
  E_EXEC: -100,
  E_SHADER: -101,
  E_CNN: -102,
  E_FLUID: -103,
  E_LOD: -104,
  E_LAYOUT: -105,
  E_ROUTE_BLOCKED_START: -106,
  E_ROUTE_BLOCKED_GOAL: -107,
  E_ROUTE_BUDGET: -108,
  E_ROUTE_NO_PATH: -109,
  E_STATE_ERR: -110,
  E_DSL: -111,
  E_CMOS: -112,
} as const;

export type VeinStatusCode = (typeof VeinStatus)[keyof typeof VeinStatus];

// Byte offsets inside the 104-byte align-8 VeinFrameHdr struct.
export const FrameHdrOff = {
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

const MASK_U64 = 0xffff_ffff_ffff_ffffn;
const FNV_OFFSET_BASIS = 0xcbf2_9ce4_8422_2325n;
const FNV_PRIME = 0x0000_0100_0000_01b3n;

function fnv1aMixU64(hash: bigint, val: bigint): bigint {
  let h = hash;
  for (let shift = 0n; shift < 8n; shift++) {
    const byte = (val >> (shift * 8n)) & 0xffn;
    h = ((h ^ byte) * FNV_PRIME) & MASK_U64;
  }
  return h;
}

/** Compute the v1 structural layout hash (25 exports, before v2 surface additions). */
export function computeLegacyV1LayoutHash(): bigint {
  let h = FNV_OFFSET_BASIS;
  h = fnv1aMixU64(h, BigInt(VEIN_ABI_VERSION));
  h = fnv1aMixU64(h, BigInt(VEIN_FRAME_HDR_BYTES));
  h = fnv1aMixU64(h, BigInt(VEIN_FRAME_HDR_ALIGN));
  h = fnv1aMixU64(h, BigInt(NODE_INSTANCE_BYTES));
  h = fnv1aMixU64(h, BigInt(NODE_INSTANCE_ALIGN));
  h = fnv1aMixU64(h, BigInt(EDGE_INSTANCE_BYTES));
  h = fnv1aMixU64(h, BigInt(EDGE_INSTANCE_ALIGN));
  h = fnv1aMixU64(h, BigInt(BUS_INSTANCE_BYTES));
  h = fnv1aMixU64(h, BigInt(BUS_INSTANCE_ALIGN));
  h = fnv1aMixU64(h, BigInt(LABEL_INSTANCE_BYTES));
  h = fnv1aMixU64(h, BigInt(LABEL_INSTANCE_ALIGN));
  h = fnv1aMixU64(h, BigInt(NODE_INSTANCE_WORDS));
  return h;
}

/** Deterministic FNV-1a layout hash matching `packages/abi/layout.blood::vein_layout_hash` (v2). */
export function computeExpectedLayoutHash(): bigint {
  let h = computeLegacyV1LayoutHash();
  h = fnv1aMixU64(h, BigInt(SPATIAL_BOX_BYTES));
  h = fnv1aMixU64(h, BigInt(SPATIAL_BOX_ALIGN));
  h = fnv1aMixU64(h, BigInt(VEIN_ABI_SURFACE_REV));
  return h;
}

export const LEGACY_V1_LAYOUT_HASH: bigint = computeLegacyV1LayoutHash();
export const EXPECTED_LAYOUT_HASH: bigint = computeExpectedLayoutHash();

export interface VeinWasmExports {
  readonly memory: WebAssembly.Memory;
  readonly __wasm_call_ctors?: () => void;
  readonly blood_alloc: (len: number, align: number) => number;
  readonly blood_free: (ptr: number, len: number) => void;

  readonly vein_abi_version: () => number;
  readonly vein_layout_hash: () => bigint;
  readonly vein_status_text: (status: number, outPtr: number, outLen: number) => number;

  readonly vein_lod_1m_create: () => bigint;
  readonly vein_lod_1m_destroy: (handle: bigint) => number;
  readonly vein_lod_1m_cluster_count: (handle: bigint) => number;
  readonly vein_lod_cut_1m: (
    handle: bigint,
    hdrPtr: number,
    expandPx: number,
    fadeBandPx: number,
    maxPrimitives: number,
    outNodesPtr: number,
    outNodesLen: number,
  ) => number;

  readonly vein_life_create?: (pattern: number) => bigint;
  readonly vein_life_destroy?: (handle: bigint) => number;
  readonly vein_life_load_bits?: (handle: bigint, bits: bigint) => number;
  readonly vein_life_step?: (handle: bigint, steps: number) => number;
  readonly vein_life_grid?: (handle: bigint) => bigint;
  readonly vein_life_gate_count?: (handle: bigint) => number;
  readonly vein_life_generation?: (handle: bigint) => bigint;

  readonly vein_cnn_create?: () => bigint;
  readonly vein_cnn_destroy?: (handle: bigint) => number;
  readonly vein_cnn_canonical_digit?: (digit: number, outPixelsPtr: number, outPixelsLen: number) => number;
  readonly vein_cnn_predict?: (
    handle: bigint,
    inputPixelsPtr: number,
    inputPixelsLen: number,
    outProbsPtr: number,
    outProbsLen: number,
  ) => number;

  readonly vein_shader_compile_wgsl?: (
    preset: number,
    density: number,
    rippleFreq: number,
    outWgslPtr: number,
    outWgslLen: number,
  ) => number;
  readonly vein_shader_eval_pixel?: (
    density: number,
    rippleFreq: number,
    u: number,
    v: number,
    t: number,
    outRgbPtr: number,
    outRgbLen: number,
  ) => number;

  readonly vein_fluid_create?: (size: number) => bigint;
  readonly vein_fluid_destroy?: (handle: bigint) => number;
  readonly vein_fluid_impulse?: (
    handle: bigint,
    x: number,
    y: number,
    radius: number,
    strength: number,
  ) => number;
  readonly vein_fluid_step?: (
    handle: bigint,
    dtS: number,
    outHeightsPtr: number,
    outHeightsLen: number,
  ) => number;
  readonly vein_fluid_energy?: (handle: bigint) => number;

  // Additive v2 exports (optional only when loading legacy v1 binaries).
  readonly vein_cmos_eval_gate?: (gateKind: number, a: number, b: number, fault: number) => number;
  readonly vein_layout_layered?: (
    widthsPtr: number,
    widthsLen: number,
    heightsPtr: number,
    heightsLen: number,
    srcPtr: number,
    srcLen: number,
    dstPtr: number,
    dstLen: number,
    nodeGap: number,
    layerGap: number,
    sweeps: number,
    outXsPtr: number,
    outXsLen: number,
    outYsPtr: number,
    outYsLen: number,
  ) => number;
  readonly vein_route_strict?: (
    srcX: number,
    srcY: number,
    srcSide: number,
    dstX: number,
    dstY: number,
    dstSide: number,
    stubLen: number,
    obstaclePad: number,
    obstaclesPtr: number,
    obstaclesLen: number,
    outXsPtr: number,
    outXsLen: number,
    outYsPtr: number,
    outYsLen: number,
  ) => number;
  readonly vein_markov_step?: (
    nStates: number,
    matrixPtr: number,
    matrixLen: number,
    startState: number,
    steps: number,
    seed: bigint,
    outStationaryPtr: number,
    outStationaryLen: number,
    outVisitsPtr: number,
    outVisitsLen: number,
  ) => number;
  readonly vein_dsl_canonicalize?: (
    inputPtr: number,
    inputLen: number,
    outPtr: number,
    outLen: number,
  ) => number;
}

const REQUIRED_CORE_FUNCTIONS: readonly string[] = [
  "blood_alloc",
  "blood_free",
  "vein_abi_version",
  "vein_layout_hash",
  "vein_status_text",
  "vein_lod_1m_create",
  "vein_lod_1m_destroy",
  "vein_lod_1m_cluster_count",
  "vein_lod_cut_1m",
];

const OPTIONAL_PROFILE_FUNCTIONS: readonly string[] = [
  "vein_life_create",
  "vein_life_destroy",
  "vein_life_load_bits",
  "vein_life_step",
  "vein_life_grid",
  "vein_life_gate_count",
  "vein_life_generation",
  "vein_cnn_create",
  "vein_cnn_destroy",
  "vein_cnn_canonical_digit",
  "vein_cnn_predict",
  "vein_shader_compile_wgsl",
  "vein_shader_eval_pixel",
  "vein_fluid_create",
  "vein_fluid_destroy",
  "vein_fluid_impulse",
  "vein_fluid_step",
  "vein_fluid_energy",
  "vein_cmos_eval_gate",
  "vein_layout_layered",
  "vein_route_strict",
  "vein_markov_step",
  "vein_dsl_canonicalize",
];

/** Strictly validate and narrow raw `WebAssembly.Exports` to `VeinWasmExports`. */
export function narrowVeinExports(raw: WebAssembly.Exports): VeinWasmExports {
  if (!(raw["memory"] instanceof WebAssembly.Memory)) {
    throw new Error("vein: WASM module does not export linear memory");
  }
  for (const name of REQUIRED_CORE_FUNCTIONS) {
    if (typeof raw[name] !== "function") {
      throw new Error(`vein: WASM module missing required export function "${name}"`);
    }
  }
  for (const name of OPTIONAL_PROFILE_FUNCTIONS) {
    if (raw[name] !== undefined && typeof raw[name] !== "function") {
      throw new Error(`vein: WASM export "${name}" is not a function`);
    }
  }
  if (raw["__wasm_call_ctors"] !== undefined && typeof raw["__wasm_call_ctors"] !== "function") {
    throw new Error('vein: WASM export "__wasm_call_ctors" is not a function');
  }
  return raw as unknown as VeinWasmExports;
}
