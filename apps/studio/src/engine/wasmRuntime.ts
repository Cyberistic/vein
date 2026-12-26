// Browser bootstrap for the freestanding Blood WebAssembly engine (`vein.wasm`).
// Imports the shared zero-copy @vein/wasm runtime directly (zero copy-paste, zero `any`).

import {
  EXPECTED_LAYOUT_HASH,
  NODE_INSTANCE_WORDS,
  VEIN_ABI_VERSION,
  VeinStatus,
  VeinWasmEngine,
  type CnnPrediction,
  type LifeStepResult,
  type LodCutResult,
} from "../../../../js/wasm/src/index.ts";

export {
  EXPECTED_LAYOUT_HASH,
  NODE_INSTANCE_WORDS,
  VEIN_ABI_VERSION,
  VeinStatus,
  VeinWasmEngine,
  type CnnPrediction,
  type LifeStepResult,
  type LodCutResult,
};

export type WasmBootState =
  | { readonly status: "loading" }
  | {
      readonly status: "ready";
      readonly engine: VeinWasmEngine;
      readonly rawBytes: number;
      readonly sizeLabel: string;
      readonly abiVersionLabel: string;
      readonly layoutHashHex: string;
      readonly clusterCount: number;
    }
  | {
      readonly status: "error";
      readonly message: string;
    };

/** Fetch, compile, and handshake `/vein.wasm` (fail-closed: never silently falls back). */
export async function bootBloodWasm(url = "./vein.wasm"): Promise<WasmBootState> {
  try {
    const resp = await fetch(url);
    if (!resp.ok) {
      return {
        status: "error",
        message: `HTTP ${resp.status} fetching ${url}`,
      };
    }
    const bytes = await resp.arrayBuffer();
    const engine = await VeinWasmEngine.fromBytes(bytes);
    const abi = engine.abiVersion();
    const major = (abi >>> 16) & 0xffff;
    const minor = abi & 0xffff;
    const layoutHashHex = `0x${engine.layoutHash().toString(16)}`;
    // Warm up the 1M-node LOD tree once to verify handle allocation & report cluster count.
    const probe = engine.runLodCut({ cx: 500_000, cy: 500_000, zoom: 0.001, vw: 1280, vh: 720, maxPrimitives: 64 });
    if (probe.status !== VeinStatus.OK && probe.status !== VeinStatus.E_CAPACITY) {
      engine.dispose();
      return {
        status: "error",
        message: `vein_lod_cut_1m probe failed (${engine.statusText(probe.status)})`,
      };
    }
    return {
      status: "ready",
      engine,
      rawBytes: bytes.byteLength,
      sizeLabel: `${Math.round(bytes.byteLength / 1024)} KB`,
      abiVersionLabel: `${major}.${minor}`,
      layoutHashHex,
      clusterCount: probe.clusterCount,
    };
  } catch (err) {
    return {
      status: "error",
      message: err instanceof Error ? err.message : String(err),
    };
  }
}
