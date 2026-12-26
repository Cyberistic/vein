#!/bin/sh
# Deterministic builder for BOTH:
#   1. `js/wasm/dist/vein.wasm`      (full 10-kernel bundle from `vein_abi`, 30 exports)
#   2. `js/wasm/dist/vein-core.wasm` (slim core bundle from `vein_abi_core`, 9 exports, zero dead .rodata)
# Syncs `vein-core.wasm` -> `benchmarks/browser/public/vein.wasm` and writes `js/wasm/sizes.json`.
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/../.." && pwd)"
DIST_DIR="$SCRIPT_DIR/dist"
mkdir -p "$DIST_DIR"

export PATH="$HOME/.blood/bin:/opt/homebrew/opt/lld/bin:/opt/homebrew/bin:$PATH"
BLOOD_DB="${BLOOD_DB:-/tmp/vein-db-p14}"
export BLOOD_DB

command -v blood >/dev/null 2>&1 || { echo "vein: blood compiler not found on PATH" >&2; exit 1; }
command -v wasm-ld >/dev/null 2>&1 || { echo "vein: wasm-ld (LLVM 23 lld) not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "vein: node not found on PATH" >&2; exit 1; }

WASM_FEATURES="--enable-simd --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext --enable-mutable-globals --enable-multivalue --enable-reference-types"
WASM_OPT_FLAGS="-Oz --converge --low-memory-unused --strip-debug --strip-producers --dce --zero-filled-memory --merge-similar-functions"

trap 'rm -f "$DIST_DIR/vein.raw.wasm" "$DIST_DIR/vein-core.raw.wasm"' EXIT

cd "$REPO_ROOT"
blood load . >/dev/null

# 1. Full 10-kernel bundle (`packages/abi` -> `vein.wasm`)
blood build vein_abi --target wasm32-unknown-unknown --emit cdylib --opt z -o "$DIST_DIR/vein.raw.wasm"
if command -v wasm-opt >/dev/null 2>&1; then
  # shellcheck disable=SC2086
  wasm-opt $WASM_OPT_FLAGS $WASM_FEATURES "$DIST_DIR/vein.raw.wasm" -o "$DIST_DIR/vein.wasm"
else
  cp "$DIST_DIR/vein.raw.wasm" "$DIST_DIR/vein.wasm"
fi

# 2. Slim production core bundle (`packages/abi_core` -> `vein-core.wasm`, zero dead demo/CNN/DSL .rodata)
blood build vein_abi_core --target wasm32-unknown-unknown --emit cdylib --opt z -o "$DIST_DIR/vein-core.raw.wasm"
if command -v wasm-opt >/dev/null 2>&1; then
  # shellcheck disable=SC2086
  wasm-opt $WASM_OPT_FLAGS $WASM_FEATURES "$DIST_DIR/vein-core.raw.wasm" -o "$DIST_DIR/vein-core.wasm"
else
  cp "$DIST_DIR/vein-core.raw.wasm" "$DIST_DIR/vein-core.wasm"
fi

# 3. Sync slim core binary into browser benchmark public directory if present.
if [ -d "$REPO_ROOT/benchmarks/browser/public" ]; then
  cp "$DIST_DIR/vein-core.wasm" "$REPO_ROOT/benchmarks/browser/public/vein.wasm"
fi

# 4. Measure exact raw / gzip / brotli sizes and live 1M WASM linear memory footprint into js/wasm/sizes.json.
node --input-type=module -e '
import { readFileSync, writeFileSync } from "node:fs";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { VeinWasmEngine } from "./js/wasm/src/index.ts";

async function measureProfile(filePath) {
  const buf = readFileSync(filePath);
  const gz = gzipSync(buf, { level: 9 });
  const br = brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } });
  const mod = await WebAssembly.compile(buf);
  const exports = WebAssembly.Module.exports(mod).map((e) => e.name);
  const veinExports = exports.filter((n) => n.startsWith("vein_"));
  const engine = VeinWasmEngine.fromModule(mod);
  const initialMem = engine.memory.buffer.byteLength;
  const cut = engine.runLodCut({ cx: 500_000, cy: 500_000, zoom: 0.008, vw: 1920, vh: 1080, maxPrimitives: 512 });
  const after1mMem = engine.memory.buffer.byteLength;
  engine.dispose();
  return {
    file: filePath,
    profile: engine.profile,
    raw_bytes: buf.length,
    gzip_bytes: gz.length,
    brotli_bytes: br.length,
    export_count: veinExports.length,
    total_exports: exports.length,
    host_imports: WebAssembly.Module.imports(mod).length,
    custom_name_sections: WebAssembly.Module.customSections(mod, "name").length,
    initial_wasm_memory_bytes: initialMem,
    lod_1m_wasm_memory_bytes: after1mMem,
    lod_1m_clusters: cut.clusterCount,
    lod_1m_cut_nodes: cut.nodeCount,
  };
}

const full = await measureProfile("js/wasm/dist/vein.wasm");
const core = await measureProfile("js/wasm/dist/vein-core.wasm");
const report = {
  schema_version: 1,
  vein_wasm: full,
  vein_core_wasm: core,
};
writeFileSync("js/wasm/sizes.json", JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
'
